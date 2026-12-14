alter table public.transactions
  add column if not exists hotspot_client_mac text,
  add column if not exists hotspot_client_ip inet;

alter table public.hotspot_access
  add column if not exists client_mac text,
  add column if not exists client_ip inet,
  add column if not exists active_mac text,
  add column if not exists active_ip inet,
  add column if not exists session_active boolean not null default false,
  add column if not exists session_checked_at timestamptz,
  add column if not exists router_user_ready_at timestamptz,
  add column if not exists claimed_at timestamptz,
  add column if not exists attempt_count integer not null default 0,
  add column if not exists last_error text;

alter table public.hotspot_access
  drop constraint if exists hotspot_access_status_check;

update public.hotspot_access
set status = 'payment_confirmed'
where status = 'pending';

update public.hotspot_access
set status = 'provisioning',
    router_user_ready_at = coalesce(router_user_ready_at, activated_at, created_at),
    activated_at = null,
    claimed_at = created_at - interval '1 minute'
where status = 'active';

alter table public.hotspot_access
  add constraint hotspot_access_status_check
    check (status in ('pending', 'payment_confirmed', 'provisioning', 'activated', 'provisioning_failed')),
  add constraint hotspot_access_attempt_count_check
    check (attempt_count >= 0),
  add constraint hotspot_access_client_mac_format_check
    check (client_mac is null or client_mac ~* '^[0-9a-f]{2}(:[0-9a-f]{2}){5}$'),
  add constraint hotspot_access_active_mac_format_check
    check (active_mac is null or active_mac ~* '^[0-9a-f]{2}(:[0-9a-f]{2}){5}$');

alter table public.transactions
  add constraint transactions_hotspot_client_mac_format_check
    check (hotspot_client_mac is null or hotspot_client_mac ~* '^[0-9a-f]{2}(:[0-9a-f]{2}){5}$');

drop index if exists public.hotspot_access_pending_idx;
create index hotspot_access_activation_queue_idx
  on public.hotspot_access (created_at)
  where status in ('payment_confirmed', 'provisioning', 'provisioning_failed');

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
      rate_limit,
      status,
      client_mac,
      client_ip
    ) values (
      new.id,
      new.receipt_code,
      encode(extensions.gen_random_bytes(9), 'hex'),
      new.plan_duration_hours,
      new.plan_device_limit,
      new.plan_uplink_mbps::text || 'M/' || new.plan_downlink_mbps::text || 'M',
      'payment_confirmed',
      new.hotspot_client_mac,
      new.hotspot_client_ip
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

create or replace function public.claim_hotspot_access()
returns setof public.hotspot_access
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidate as (
    select access.transaction_id
    from public.hotspot_access access
    join public.transactions transaction on transaction.id = access.transaction_id
    where transaction.status = 'completed'
      and (
        access.status in ('payment_confirmed', 'provisioning_failed')
        or (
          access.status = 'provisioning'
          and coalesce(access.claimed_at, access.created_at) <= now() - interval '25 seconds'
        )
      )
    order by
      case access.status
        when 'payment_confirmed' then 0
        when 'provisioning_failed' then 1
        else 2
      end,
      access.created_at
    limit 1
    for update of access skip locked
  )
  update public.hotspot_access access
  set status = 'provisioning',
      claimed_at = now(),
      attempt_count = access.attempt_count + 1,
      last_error = null
  from candidate
  where access.transaction_id = candidate.transaction_id
  returning access.*;
end;
$$;

revoke all on function public.claim_hotspot_access() from public;
grant execute on function public.claim_hotspot_access() to service_role;
