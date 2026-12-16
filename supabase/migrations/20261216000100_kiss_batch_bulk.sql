begin;
-- One transaction per submission. Use the same lock order across overlapping selections.
create function public.create_kiss_batches_v4(
  p_skus text[], p_date date, p_vendor text, p_run integer,
  p_type text, p_po text, p_actor uuid
) returns setof public.production_batches_v4
language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  sku text;
begin
  if coalesce(cardinality(p_skus),0)=0 or nullif(btrim(p_po),'') is null then
    raise exception 'PO와 SKU를 선택해 주세요.' using errcode='22023';
  end if;
  for sku in select distinct upper(btrim(v)) from unnest(p_skus) as t(v) order by 1 loop
    return next public.create_kiss_batch_v4(sku,p_date,p_vendor,p_run,p_type,0,p_po,null,p_actor);
  end loop;
exception when unique_violation then
  raise exception '이미 등록된 생산 배치입니다.' using errcode='23505', detail=sku;
end;
$$;
revoke all on function public.create_kiss_batches_v4(text[],date,text,integer,text,text,uuid) from public,anon,authenticated;
grant execute on function public.create_kiss_batches_v4(text[],date,text,integer,text,text,uuid) to service_role;
notify pgrst,'reload schema';
commit;
