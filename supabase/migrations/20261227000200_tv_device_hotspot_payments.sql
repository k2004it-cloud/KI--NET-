alter table public.transactions
  add column if not exists hotspot_device_name text,
  add column if not exists hotspot_bind_mac boolean not null default false;

alter table public.hotspot_access
  add column if not exists device_name text,
  add column if not exists bind_mac boolean not null default false;

alter table public.transactions
  drop constraint if exists transactions_hotspot_device_name_check,
  drop constraint if exists transactions_hotspot_bind_mac_check;
alter table public.transactions
  add constraint transactions_hotspot_device_name_check
    check (
      hotspot_device_name is null
      or (
        length(trim(hotspot_device_name)) between 1 and 40
        and hotspot_device_name !~ '[[:cntrl:]|]'
      )
    ),
  add constraint transactions_hotspot_bind_mac_check
    check (not hotspot_bind_mac or hotspot_client_mac is not null);

alter table public.hotspot_access
  drop constraint if exists hotspot_access_device_name_check,
  drop constraint if exists hotspot_access_bind_mac_check;
alter table public.hotspot_access
  add constraint hotspot_access_device_name_check
    check (
      device_name is null
      or (
        length(trim(device_name)) between 1 and 40
        and device_name !~ '[[:cntrl:]|]'
      )
    ),
  add constraint hotspot_access_bind_mac_check
    check (not bind_mac or client_mac is not null);

create or replace function public.queue_hotspot_access_for_paid_transaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.purchase_type = 'wifi'
    and new.status = 'completed'
    and old.status is distinct from 'completed'
  then
    insert into public.hotspot_access (
      transaction_id,
      username,
      password,
      duration_hours,
      device_limit,
      rate_limit,
      status,
      client_mac,
      client_ip,
      device_name,
      bind_mac
    ) values (
      new.id,
      new.receipt_code,
      case
        when new.hotspot_bind_mac then ''
        else encode(extensions.gen_random_bytes(9), 'hex')
      end,
      new.plan_duration_hours,
      case when new.hotspot_bind_mac then 1 else new.plan_device_limit end,
      new.plan_uplink_mbps::text || 'M/' || new.plan_downlink_mbps::text || 'M',
      'payment_confirmed',
      new.hotspot_client_mac,
      new.hotspot_client_ip,
      new.hotspot_device_name,
      new.hotspot_bind_mac
    )
    on conflict (transaction_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.queue_hotspot_access_for_paid_transaction() from public;
