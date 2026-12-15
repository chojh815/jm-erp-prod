begin;

alter table public.expected_margin_fx_rates
  add column if not exists vnd_per_usd numeric(18,6) check (vnd_per_usd > 0);

alter table public.po_headers add column if not exists planned_fx jsonb;

create table if not exists public.po_planned_fx_overrides (
  id uuid primary key default gen_random_uuid(),
  po_header_id uuid not null references public.po_headers(id),
  currency text not null check (currency in ('CNY', 'VND')),
  previous_rate jsonb,
  new_rate numeric(18,6) not null check (new_rate > 0),
  reason text not null check (length(btrim(reason)) between 1 and 500),
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);
alter table public.po_planned_fx_overrides enable row level security;
revoke all on public.po_planned_fx_overrides from anon, authenticated;

create or replace function public.resolve_planned_po_fx(p_order_date date)
returns jsonb language sql stable set search_path = public as $$
  with basis as (
    select date_trunc('month', coalesce(p_order_date, (now() at time zone 'Asia/Seoul')::date))::date as month
  )
  select jsonb_build_object(
    'order_month', basis.month,
    'CNY', coalesce(
      (select jsonb_build_object('rate', f.cny_per_usd, 'month', f.effective_month, 'source', 'monthly')
       from public.expected_margin_fx_rates f where f.effective_month <= basis.month
       order by f.effective_month desc limit 1),
      jsonb_build_object('rate', 6.8, 'source', 'default')
    ),
    'VND', (
      select jsonb_build_object('rate', f.vnd_per_usd, 'month', f.effective_month, 'source', 'monthly')
      from public.expected_margin_fx_rates f where f.effective_month <= basis.month and f.vnd_per_usd is not null
      order by f.effective_month desc limit 1
    )
  ) from basis;
$$;

create or replace function public.freeze_planned_po_fx()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.planned_fx is null and upper(new.status) = 'CONFIRMED' then
    new.planned_fx := public.resolve_planned_po_fx(new.order_date::date);
  end if;
  return new;
end;
$$;

drop trigger if exists freeze_planned_po_fx on public.po_headers;
create trigger freeze_planned_po_fx before insert or update of status on public.po_headers
for each row execute function public.freeze_planned_po_fx();

-- Preserve the earliest previously recorded CNY confirmation rate where available.
with existing_rates as (
  select distinct on (s.po_header_id) s.po_header_id, s.cny_per_usd
  from public.expected_margin_snapshots s
  where s.cny_per_usd > 0
  order by s.po_header_id, s.snapshot_at, s.po_line_id
)
update public.po_headers po
set planned_fx = public.resolve_planned_po_fx(po.order_date::date) ||
  jsonb_build_object('CNY', jsonb_build_object('rate', e.cny_per_usd, 'source', 'historical'))
from existing_rates e
where po.id = e.po_header_id and po.planned_fx is null and po.is_deleted is not true;

update public.po_headers
set planned_fx = public.resolve_planned_po_fx(order_date::date)
where planned_fx is null and is_deleted is not true
  and upper(status) in ('CONFIRMED', 'PARTIAL', 'ALLOCATED', 'SHIPPED', 'CLOSED', 'DELIVERED', 'COMPLETED', 'INVOICED');

create or replace function public.override_planned_po_fx(
  p_po_id uuid, p_currency text, p_rate numeric, p_reason text, p_actor uuid
)
returns jsonb language plpgsql set search_path = public as $$
declare
  po public.po_headers%rowtype;
  basis jsonb;
begin
  if p_actor is null or p_currency is null or p_currency not in ('CNY', 'VND')
     or p_rate is null or p_rate <= 0 or p_rate >= 1000000000000
     or coalesce(length(btrim(p_reason)), 0) not between 1 and 500 then
    raise exception 'Currency, positive rate, and change reason are required.' using errcode = '22023';
  end if;
  select * into po from public.po_headers where id = p_po_id and is_deleted is not true for update;
  if not found then raise exception 'PO not found.' using errcode = 'P0002'; end if;
  if po.planned_fx is null then
    raise exception 'Confirm the PO before applying a planned FX override.' using errcode = '22023';
  end if;

  insert into public.po_planned_fx_overrides(po_header_id, currency, previous_rate, new_rate, reason, changed_by)
  values (po.id, p_currency, po.planned_fx -> p_currency, p_rate, btrim(p_reason), p_actor);
  basis := jsonb_set(po.planned_fx, array[p_currency],
    jsonb_build_object('rate', round(p_rate, 6), 'source', 'override'));
  update public.po_headers set planned_fx = basis where id = po.id;
  return basis;
end;
$$;

revoke all on function public.resolve_planned_po_fx(date) from public, anon, authenticated;
revoke all on function public.override_planned_po_fx(uuid,text,numeric,text,uuid) from public, anon, authenticated;
grant execute on function public.resolve_planned_po_fx(date) to service_role;
grant execute on function public.override_planned_po_fx(uuid,text,numeric,text,uuid) to service_role;
-- PO writes through an authenticated DB client can still invoke the trigger safely.
alter function public.freeze_planned_po_fx() security definer;
notify pgrst, 'reload schema';
commit;
