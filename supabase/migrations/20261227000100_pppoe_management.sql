create table if not exists public.pppoe_profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  router_profile_name text not null unique,
  upload_mbps integer not null check (upload_mbps between 1 and 1000),
  download_mbps integer not null check (download_mbps between 1 and 1000),
  package_type text not null check (package_type in ('monthly', 'unlimited')),
  monthly_price_ksh integer check (monthly_price_ksh between 1 and 250000),
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'provisioning', 'provisioning_failed', 'synced')),
  claimed_at timestamptz,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pppoe_accounts (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  username text not null unique,
  phone_number text,
  password text not null,
  profile_id uuid not null references public.pppoe_profiles(id) on delete restrict,
  expires_at timestamptz,
  enabled boolean not null default true,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'provisioning', 'provisioning_failed', 'synced')),
  claimed_at timestamptz,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.pppoe_profiles
  add column if not exists monthly_price_ksh integer;
alter table public.pppoe_accounts
  add column if not exists phone_number text;

alter table public.pppoe_profiles
  drop constraint if exists pppoe_profiles_monthly_price_ksh_check;
alter table public.pppoe_profiles
  add constraint pppoe_profiles_monthly_price_ksh_check
  check (monthly_price_ksh is null or monthly_price_ksh between 1 and 250000);

alter table public.pppoe_accounts
  drop constraint if exists pppoe_accounts_phone_number_check;
alter table public.pppoe_accounts
  add constraint pppoe_accounts_phone_number_check
  check (phone_number is null or phone_number ~ '^\+254[17][0-9]{8}$');

create unique index if not exists pppoe_accounts_phone_number_uidx
  on public.pppoe_accounts(phone_number)
  where phone_number is not null;

alter table public.transactions
  add column if not exists purchase_type text not null default 'wifi',
  add column if not exists pppoe_account_id uuid references public.pppoe_accounts(id) on delete restrict,
  add column if not exists pppoe_profile_id uuid references public.pppoe_profiles(id) on delete restrict,
  add column if not exists pppoe_renewal_status text;

alter table public.transactions
  drop constraint if exists transactions_purchase_type_check,
  drop constraint if exists transactions_pppoe_renewal_status_check,
  drop constraint if exists transactions_pppoe_purchase_fields_check;
alter table public.transactions
  add constraint transactions_purchase_type_check
    check (purchase_type in ('wifi', 'pppoe_renewal')),
  add constraint transactions_pppoe_renewal_status_check
    check (pppoe_renewal_status is null or pppoe_renewal_status in ('renewed', 'account_unavailable')),
  add constraint transactions_pppoe_purchase_fields_check
    check (
      (purchase_type = 'wifi' and pppoe_account_id is null and pppoe_profile_id is null)
      or (purchase_type = 'pppoe_renewal' and pppoe_account_id is not null and pppoe_profile_id is not null)
    );

create unique index if not exists transactions_pppoe_processing_account_uidx
  on public.transactions(pppoe_account_id)
  where purchase_type = 'pppoe_renewal' and status = 'processing';

create index if not exists pppoe_profiles_sync_queue_idx
  on public.pppoe_profiles(created_at)
  where sync_status in ('pending', 'provisioning_failed', 'provisioning');
create index if not exists pppoe_accounts_sync_queue_idx
  on public.pppoe_accounts(created_at)
  where sync_status in ('pending', 'provisioning_failed', 'provisioning');
create index if not exists pppoe_accounts_profile_idx
  on public.pppoe_accounts(profile_id, created_at desc);

alter table public.admin_audit_log
  drop constraint if exists admin_audit_log_action_check;
alter table public.admin_audit_log
  add constraint admin_audit_log_action_check
  check (action in (
    'admin_created',
    'superadmin_created',
    'admin_password_reset',
    'admin_password_changed',
    'pppoe_profile_created',
    'pppoe_profile_price_updated',
    'pppoe_account_created',
    'pppoe_account_updated',
    'pppoe_account_enabled',
    'pppoe_account_suspended',
    'pppoe_account_renewed'
  ));

drop trigger if exists pppoe_profiles_set_updated_at on public.pppoe_profiles;
create trigger pppoe_profiles_set_updated_at
  before update on public.pppoe_profiles
  for each row execute function public.set_updated_at();

drop trigger if exists pppoe_accounts_set_updated_at on public.pppoe_accounts;
create trigger pppoe_accounts_set_updated_at
  before update on public.pppoe_accounts
  for each row execute function public.set_updated_at();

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

create or replace function public.apply_paid_pppoe_renewal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_package_type text;
begin
  if new.purchase_type <> 'pppoe_renewal'
    or new.status <> 'completed'
    or old.status is not distinct from 'completed'
  then
    return new;
  end if;

  select account.profile_id, profile.package_type
    into v_profile_id, v_package_type
  from public.pppoe_accounts account
  join public.pppoe_profiles profile on profile.id = account.profile_id
  where account.id = new.pppoe_account_id
  for update of account;

  if not found or v_profile_id <> new.pppoe_profile_id or v_package_type <> 'monthly' then
    update public.transactions
    set pppoe_renewal_status = 'account_unavailable'
    where id = new.id;
    return new;
  end if;

  update public.pppoe_accounts
  set expires_at = greatest(coalesce(expires_at, now()), now()) + interval '30 days',
      enabled = true,
      sync_status = 'pending',
      claimed_at = null,
      last_error = null
  where id = new.pppoe_account_id;

  update public.transactions
  set pppoe_renewal_status = 'renewed'
  where id = new.id;
  return new;
end;
$$;

revoke all on function public.queue_hotspot_access_for_paid_transaction() from public;
revoke all on function public.apply_paid_pppoe_renewal() from public;

drop trigger if exists transactions_apply_paid_pppoe_renewal on public.transactions;
create trigger transactions_apply_paid_pppoe_renewal
  after update of status on public.transactions
  for each row execute function public.apply_paid_pppoe_renewal();

create or replace function public.prevent_pppoe_billing_identity_change_during_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (
    new.profile_id is distinct from old.profile_id
    or new.phone_number is distinct from old.phone_number
    or new.expires_at is distinct from old.expires_at
  ) and exists (
    select 1
    from public.transactions transaction
    where transaction.pppoe_account_id = old.id
      and transaction.purchase_type = 'pppoe_renewal'
      and transaction.status = 'processing'
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'Wait for the pending PPPoE renewal payment to finish before changing this account profile or phone.';
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_pppoe_billing_identity_change_during_payment() from public;

drop trigger if exists pppoe_accounts_protect_billing_identity on public.pppoe_accounts;
create trigger pppoe_accounts_protect_billing_identity
  before update of profile_id, phone_number, expires_at on public.pppoe_accounts
  for each row execute function public.prevent_pppoe_billing_identity_change_during_payment();

alter table public.pppoe_profiles enable row level security;
alter table public.pppoe_accounts enable row level security;
revoke all on public.pppoe_profiles, public.pppoe_accounts from anon, authenticated;
grant all on public.pppoe_profiles, public.pppoe_accounts to service_role;

create or replace function public.claim_pppoe_profile_sync()
returns table (id uuid, router_profile_name text, rate_limit text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidate as (
    select profile.id
    from public.pppoe_profiles profile
    where profile.sync_status in ('pending', 'provisioning_failed')
      or (
        profile.sync_status = 'provisioning'
        and coalesce(profile.claimed_at, profile.created_at) <= now() - interval '25 seconds'
      )
    order by profile.created_at
    limit 1
    for update skip locked
  )
  update public.pppoe_profiles profile
  set sync_status = 'provisioning',
      claimed_at = now(),
      attempt_count = profile.attempt_count + 1,
      last_error = null
  from candidate
  where profile.id = candidate.id
  returning profile.id, profile.router_profile_name,
    profile.upload_mbps::text || 'M/' || profile.download_mbps::text || 'M';
end;
$$;

create or replace function public.claim_pppoe_account_sync()
returns table (id uuid, username text, password text, router_profile_name text, enabled boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidate as (
    select account.id
    from public.pppoe_accounts account
    join public.pppoe_profiles profile on profile.id = account.profile_id
    where profile.sync_status = 'synced'
      and (
        account.sync_status in ('pending', 'provisioning_failed')
        or (
          profile.package_type = 'monthly'
          and account.enabled
          and account.expires_at <= now()
        )
        or (
          account.sync_status = 'provisioning'
          and coalesce(account.claimed_at, account.created_at) <= now() - interval '25 seconds'
        )
      )
    order by account.created_at
    limit 1
    for update of account skip locked
  )
  update public.pppoe_accounts account
  set enabled = case
        when profile.package_type = 'monthly' and account.expires_at <= now() then false
        else account.enabled
      end,
      sync_status = 'provisioning',
      claimed_at = now(),
      attempt_count = account.attempt_count + 1,
      last_error = null
  from candidate, public.pppoe_profiles profile
  where account.id = candidate.id
    and profile.id = account.profile_id
  returning account.id, account.username, account.password, profile.router_profile_name, account.enabled;
end;
$$;

revoke all on function public.claim_pppoe_profile_sync() from public;
revoke all on function public.claim_pppoe_account_sync() from public;
grant execute on function public.claim_pppoe_profile_sync() to service_role;
grant execute on function public.claim_pppoe_account_sync() to service_role;
