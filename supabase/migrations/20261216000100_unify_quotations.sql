begin;

create table if not exists public.quotation_pricing_settings (
  scope text primary key,
  fx numeric not null check (fx > 0),
  target numeric not null,
  floor numeric not null check (floor > 0 and floor < target)
);
alter table public.quotation_pricing_settings add column if not exists inherited boolean not null default false;
insert into public.quotation_pricing_settings(scope,fx,target,floor)
values ('default',6.5,1.5,1.35) on conflict do nothing;

create table if not exists public.quotation_cost_evidence (
  quotation_id uuid not null references public.quotation_headers(id),
  file_no integer not null check (file_no > 0),
  file_path text not null unique,
  file_name text not null,
  file_size bigint not null check (file_size between 1 and 52428800),
  received_date date not null,
  sender text not null,
  memo text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid not null,
  hidden_at timestamptz,
  hidden_by uuid,
  primary key (quotation_id,file_no)
);
alter table public.quotation_pricing_settings enable row level security;
alter table public.quotation_cost_evidence enable row level security;
revoke all on public.quotation_pricing_settings,public.quotation_cost_evidence from public,anon,authenticated,service_role;
grant select,insert,update on public.quotation_pricing_settings to service_role;
grant select on public.quotation_cost_evidence to service_role;

-- A dedicated bucket preserves larger factory workbooks and keeps them out of
-- the existing line attachment and test-purge paths.
insert into storage.buckets(id,name,public,file_size_limit)
values ('quotation-cost-evidence','quotation-cost-evidence',false,52428800)
on conflict(id) do nothing;
do $policy$
begin
if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='quotation_evidence_private') then
create policy quotation_evidence_private on storage.objects as restrictive for all
to anon,authenticated using(bucket_id<>'quotation-cost-evidence') with check(bucket_id<>'quotation-cost-evidence');
end if;
end $policy$;

create or replace function public.quotation_evidence_write(
  p_quote uuid,p_actor uuid,p_file jsonb,p_hide integer default null
) returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare new_no integer;
begin
  perform 1 from public.quotation_headers where id=p_quote and archived_at is null for update;
  if not found then raise exception '활성 견적을 확인해 주세요.' using errcode='P0002'; end if;
  if p_hide is not null then
    update public.quotation_cost_evidence set hidden_at=now(),hidden_by=p_actor
    where quotation_id=p_quote and file_no=p_hide and hidden_at is null;
    if not found then raise exception '원가표를 찾을 수 없습니다.' using errcode='P0002'; end if;
    return p_hide;
  end if;
  select file_no into new_no from public.quotation_cost_evidence
    where quotation_id=p_quote and file_path=p_file->>'path';
  if found then return new_no; end if;
  select coalesce(max(file_no),0)+1 into new_no from public.quotation_cost_evidence where quotation_id=p_quote;
  insert into public.quotation_cost_evidence
    (quotation_id,file_no,file_path,file_name,file_size,received_date,sender,memo,created_by)
  values (p_quote,new_no,p_file->>'path',p_file->>'name',(p_file->>'size')::bigint,
    (p_file->>'received_date')::date,p_file->>'sender',coalesce(p_file->>'memo',''),p_actor);
  return new_no;
end $$;
revoke all on function public.quotation_evidence_write(uuid,uuid,jsonb,integer) from public,anon,authenticated;
grant execute on function public.quotation_evidence_write(uuid,uuid,jsonb,integer) to service_role;

create or replace function public.quotation_price_metrics(p_cost jsonb,p_price jsonb,p_policy jsonb)
returns jsonb language sql immutable set search_path=public,pg_temp as $$
  with input as (
    select case
      when p_price->>'cost_override' is not null then (p_price->>'cost_override')::numeric
      when p_price->>'pcs_per_pkg' is not null then
        (p_cost->>'unit')::numeric * (p_price->>'pcs_per_pkg')::numeric + coalesce((p_price->>'packaging_cost')::numeric,0)
      else (p_cost->>'unit')::numeric end as cost,
      case when p_cost->>'currency'='CNY' then coalesce((p_policy->>'fx')::numeric,6.5) else 1 end as fx,
      (p_price->>'offer_price')::numeric as offer,
      coalesce((p_policy->>'target')::numeric,1.5) as target,
      coalesce((p_policy->>'floor')::numeric,1.35) as floor
  )
  select case when p_cost is null or cost is null or cost<=0 then null else jsonb_build_object(
    'target',(div(cost*target*100,fx) + case when mod(cost*target*100,fx)>0 then 1 else 0 end)/100,
    'markup',offer*fx/cost,
    'warning',case when offer*fx<=cost*floor then 'red' when offer*fx<cost*target then 'yellow' end
  ) end from input
$$;

create or replace function public.quotation_write_current(
  p_action text,p_quote uuid,p_version uuid,p_revision bigint,p_document jsonb,p_actor uuid,
  p_note text default '',p_file jsonb default null
) returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare q public.quotation_headers; v public.quotation_versions; d jsonb; result jsonb; line jsonb;
begin
  if p_action not in ('sent','revise') then
    return public.quotation_write(p_action,p_quote,p_version,p_revision,p_document,p_actor,p_note,p_file);
  end if;
  select * into q from public.quotation_headers where id=p_quote for update;
  if not found or q.archived_at is not null or q.is_deleted then
    raise exception '활성 견적을 확인해 주세요.' using errcode='P0002';
  end if;
  select * into v from public.quotation_versions where id=p_version and quotation_id=p_quote for update;
  if not found then raise exception '견적 버전을 확인해 주세요.' using errcode='P0002'; end if;
  if v.revision is distinct from p_revision then
    raise exception '다시 불러온 후 처리해 주세요.' using errcode='40001';
  end if;
  if p_action='revise' then
    if v.version_no<>(select max(version_no) from public.quotation_versions where quotation_id=p_quote) then
      raise exception '가장 최근 Rev에서 수정본을 만들어 주세요.' using errcode='55000';
    end if;
    if length(trim(p_note))=0 then raise exception '수정 사유를 입력해 주세요.' using errcode='55000'; end if;
    result:=public.quotation_write(p_action,p_quote,p_version,p_revision,p_document,p_actor,p_note,p_file);
    update public.quotation_versions set document=jsonb_set(document-'dispatch','{lines}',coalesce((
      select jsonb_agg(l.value-'discount_reason'-'metrics' order by l.ordinality)
      from jsonb_array_elements(document->'lines') with ordinality l
    ),'[]'::jsonb)) where id=(result->>'version_id')::uuid and document is not null;
    return result;
  end if;

  if v.status<>'DRAFT' then raise exception '작성 중인 버전만 발송 처리할 수 있습니다.' using errcode='55000'; end if;
  if p_file->>'method' is null or p_file->>'method' not in ('EMAIL','WECHAT') or p_file->>'date' is null then
    raise exception '발송일과 방법을 선택해 주세요.' using errcode='55000';
  end if;
  perform (p_file->>'date')::date;
  d:=v.document;
  if d is null or coalesce((d->>'requires_review')::boolean,true) or jsonb_array_length(d->'lines')=0 then
    raise exception '견적 저장 후 발송 처리해 주세요.' using errcode='55000';
  end if;
  if coalesce(d->'header'->>'buyer_name','')='' and coalesce(d->'header'->>'buyer_id','')='' then
    raise exception '바이어를 선택해 주세요.' using errcode='55000';
  end if;
  for line in select * from jsonb_array_elements(d->'lines') loop
    if (line->>'qty')::numeric<=0 or
       ((line->>'offer_price' is null and jsonb_array_length(line->'tiers')=0) or (line->>'offer_price')::numeric<=0) or
       exists(select 1 from jsonb_array_elements(line->'tiers') as t where t->>'offer_price' is null or (t->>'offer_price')::numeric<=0) then
      raise exception '견적 가격을 확인해 주세요.' using errcode='55000';
    end if;
  end loop;
  if exists (
    select 1 from jsonb_array_elements_text(coalesce(d->'evidence','[]')) n
    where not exists (select 1 from public.quotation_cost_evidence e where e.quotation_id=q.id and e.file_no=n::integer and e.hidden_at is null)
  ) then raise exception '원가표 선택을 확인해 주세요.' using errcode='55000'; end if;

  perform set_config('app.quotation_write','on',true);
  if d->'header'->>'currency'='USD' then
    d:=jsonb_set(d,'{lines}',(
      select jsonb_agg(l.value||jsonb_build_object(
        'metrics',public.quotation_price_metrics(l.value->'cost',l.value,d->'pricing'),
        'tiers',coalesce((
          select jsonb_agg(t.value||jsonb_build_object('metrics',public.quotation_price_metrics(l.value->'cost',t.value,d->'pricing')) order by t.ordinality)
          from jsonb_array_elements(l.value->'tiers') with ordinality t
        ),'[]'::jsonb)
      ) order by l.ordinality) from jsonb_array_elements(d->'lines') with ordinality l
    ));
  end if;
  d:=d||jsonb_build_object('dispatch',jsonb_build_object('date',p_file->>'date','method',p_file->>'method'));
  update public.quotation_versions set document=d,status='SENT',sent_at=now(),sent_by=p_actor,updated_at=now()
    where id=v.id returning * into v;
  if v.version_no=(select max(version_no) from public.quotation_versions where quotation_id=q.id) then
    update public.quotation_headers set status='SENT',is_sent=true,sent_at=v.sent_at,updated_at=now() where id=q.id;
  end if;
  return jsonb_build_object('id',q.id,'quotation_id',q.id,'quotation_no',q.quotation_no,
    'version_id',v.id,'version_no',v.version_no,'revision',v.revision,'status',v.status);
end $$;
revoke all on function public.quotation_write_current(text,uuid,uuid,bigint,jsonb,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.quotation_write_current(text,uuid,uuid,bigint,jsonb,uuid,text,jsonb) to service_role;

create or replace view public.quotation_offer_prices with (security_invoker=true) as
select q.id as quotation_id,q.quotation_no,v.id as version_id,v.version_no,
  coalesce(nullif(v.document->'dispatch'->>'date','')::date,(v.sent_at at time zone 'Asia/Seoul')::date) as sent_date,
  v.sent_at,v.document->'header'->>'buyer_id' as buyer_id,
  upper(trim(l->>'style_no')) as style_no,upper(trim(coalesce(l->>'buyer_item_no',''))) as buyer_item_no,
  l->>'id' as line_id,
  case when p ? 'pcs_per_pkg' then 'pkg' else l->>'unit' end as unit,
  (p->>'pcs_per_pkg')::numeric as pcs_per_pkg,p->>'pack_contents' as pack_contents,
  (coalesce(p->>'qty',l->>'qty'))::numeric as moq,p->>'ship_from' as ship_from,
  (p->>'offer_price')::numeric as offer_price,v.document->'header'->>'currency' as currency
from public.quotation_headers q join public.quotation_versions v on v.quotation_id=q.id
cross join lateral jsonb_array_elements(v.document->'lines') l
cross join lateral (
  select jsonb_build_object('offer_price',l->'offer_price') as p
  union all select * from jsonb_array_elements(l->'tiers')
) prices
where v.status in ('SENT','CONFIRMED') and v.sent_at is not null
  and not coalesce((v.document->>'requires_review')::boolean,true) and p->>'offer_price' is not null;
revoke all on public.quotation_offer_prices from public,anon,authenticated;
grant select on public.quotation_offer_prices to service_role;
create or replace view public.quotation_ranked_offer_prices with (security_invoker=true) as
select p.*,
  row_number() over jm as jm_rank,
  row_number() over buyer as buyer_item_rank
from public.quotation_offer_prices p
window
  jm as (partition by buyer_id,style_no,currency,unit,pcs_per_pkg,lower(trim(coalesce(pack_contents,''))),moq,coalesce(ship_from,'')
         order by sent_date desc,sent_at desc,version_no desc,version_id,line_id),
  buyer as (partition by buyer_id,buyer_item_no,currency,unit,pcs_per_pkg,lower(trim(coalesce(pack_contents,''))),moq,coalesce(ship_from,'')
            order by sent_date desc,sent_at desc,version_no desc,version_id,line_id);
revoke all on public.quotation_ranked_offer_prices from public,anon,authenticated;
grant select on public.quotation_ranked_offer_prices to service_role;

create table if not exists public.quotation_rollout (
  singleton boolean primary key default true check (singleton),
  red_read_only boolean not null default false
);
insert into public.quotation_rollout(singleton) values (true) on conflict do nothing;
alter table public.quotation_rollout enable row level security;
revoke all on public.quotation_rollout from public,anon,authenticated,service_role;
grant select on public.quotation_rollout to service_role;

create or replace function public.prevent_retired_red_quotation_write()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if (select red_read_only from public.quotation_rollout where singleton) then
    raise exception '기존 RED 견적은 조회 전용입니다. Quotations 메뉴를 사용해 주세요.' using errcode='55000';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
do $$
declare relation text;
begin
  foreach relation in array array[
    'red_quotations','red_quotation_versions','red_quotation_documents',
    'red_quotation_price_matrix','red_quotation_price_matrix_v2',
    'red_quotation_cost_inputs','red_quotation_packaging_costs','red_quotation_packaging_costs_v2',
    'red_quotation_images','red_quotation_number_reservations','red_quotation_file_cleanup_jobs'
  ] loop
    if to_regclass('public.'||relation) is not null and not exists (
      select 1 from pg_trigger where tgrelid=to_regclass('public.'||relation) and tgname='retired_red_quotation_read_only'
    ) then
      execute format('create trigger retired_red_quotation_read_only before insert or update or delete on public.%I for each row execute function public.prevent_retired_red_quotation_write()',relation);
    end if;
  end loop;
end $$;
notify pgrst,'reload schema';
commit;
