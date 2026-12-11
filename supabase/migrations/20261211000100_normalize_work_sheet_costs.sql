-- Keep each exchange rate and the normalized Work Sheet costs together.
alter table public.work_sheet_lines
  add column if not exists material_currency text check (material_currency ~ '^[A-Z]{3}$'),
  add column if not exists planned_material_fx_rate numeric check (planned_material_fx_rate > 0),
  add column if not exists actual_material_fx_rate numeric check (actual_material_fx_rate > 0),
  add column if not exists sales_fx_rate numeric check (sales_fx_rate > 0),
  add column if not exists planned_unit_cost_usd numeric,
  add column if not exists actual_unit_cost_usd numeric,
  add column if not exists cost_basis_version smallint;

notify pgrst, 'reload schema';
