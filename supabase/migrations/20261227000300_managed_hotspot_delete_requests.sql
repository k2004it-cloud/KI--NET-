alter table public.managed_hotspot_access
  add column if not exists delete_requested boolean not null default false;
