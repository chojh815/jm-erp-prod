alter table public.po_headers
  add column if not exists courier_carrier text;

notify pgrst, 'reload schema';
