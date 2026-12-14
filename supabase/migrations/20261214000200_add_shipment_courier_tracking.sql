alter table public.shipments
  add column if not exists carrier text,
  add column if not exists tracking_no text;

alter table public.shipment_lines
  add column if not exists carrier text,
  add column if not exists tracking_no text;

notify pgrst, 'reload schema';
