create or replace function public.quotation_price_metrics(p_cost jsonb,p_price jsonb,p_policy jsonb)
returns jsonb language sql immutable set search_path=public,pg_temp as $$
  with input as (
    select case
      when p_price->>'cost_override' is not null then (p_price->>'cost_override')::numeric
      when p_price->>'pcs_per_pkg' is not null then
        (p_cost->>'unit')::numeric * (p_price->>'pcs_per_pkg')::numeric + coalesce((p_price->>'packaging_cost')::numeric,0)
        + coalesce((p_price->>'accessory_cost')::numeric,0)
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
