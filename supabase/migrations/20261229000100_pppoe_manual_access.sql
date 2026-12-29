alter table public.pppoe_accounts
  add column if not exists manual_access boolean not null default false;
