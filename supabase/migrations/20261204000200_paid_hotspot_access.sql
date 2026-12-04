alter table public.transactions
  add column if not exists plan_duration_hours integer not null default 1 check (plan_duration_hours > 0),
  add column if not exists plan_device_limit integer not null default 1 check (plan_device_limit > 0),
  add column if not exists plan_downlink_mbps integer not null default 30 check (plan_downlink_mbps > 0),
  add column if not exists plan_uplink_mbps integer not null default 15 check (plan_uplink_mbps > 0);

create table if not exists public.hotspot_access (
  transaction_id uuid primary key references public.transactions (id) on delete cascade,
  username text not null unique,
  password text not null,
  duration_hours integer not null check (duration_hours > 0),
  device_limit integer not null check (device_limit > 0),
  rate_limit text not null,
  status text not null default 'pending' check (status in ('pending', 'active')),
  created_at timestamptz not null default now(),
  activated_at timestamptz
);

create index if not exists hotspot_access_pending_idx
  on public.hotspot_access (created_at)
  where status = 'pending';

alter table public.hotspot_access enable row level security;
revoke all on public.hotspot_access from anon, authenticated;
grant all on public.hotspot_access to service_role;

create or replace function public.queue_hotspot_access_for_paid_transaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    insert into public.hotspot_access (
      transaction_id,
      username,
      password,
      duration_hours,
      device_limit,
      rate_limit
    ) values (
      new.id,
      new.receipt_code,
      encode(extensions.gen_random_bytes(9), 'hex'),
      new.plan_duration_hours,
      new.plan_device_limit,
      new.plan_uplink_mbps::text || 'M/' || new.plan_downlink_mbps::text || 'M'
    )
    on conflict (transaction_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.queue_hotspot_access_for_paid_transaction() from public;

drop trigger if exists transactions_queue_hotspot_access on public.transactions;
create trigger transactions_queue_hotspot_access
  after update of status on public.transactions
  for each row
  execute function public.queue_hotspot_access_for_paid_transaction();
