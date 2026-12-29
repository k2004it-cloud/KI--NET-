alter table public.pppoe_accounts
  add column if not exists deletion_requested_at timestamptz,
  add column if not exists deleted_at timestamptz;

create index if not exists pppoe_accounts_deletion_queue_idx
  on public.pppoe_accounts(created_at)
  where deletion_requested_at is not null and deleted_at is null;

alter table public.pppoe_accounts
  drop constraint if exists pppoe_accounts_username_key;
drop index if exists public.pppoe_accounts_phone_number_uidx;
create unique index if not exists pppoe_accounts_username_active_uidx
  on public.pppoe_accounts(username)
  where deleted_at is null;
create unique index if not exists pppoe_accounts_phone_number_uidx
  on public.pppoe_accounts(phone_number)
  where phone_number is not null and deleted_at is null;

alter table public.admin_audit_log
  drop constraint if exists admin_audit_log_action_check;
alter table public.admin_audit_log
  add constraint admin_audit_log_action_check
  check (action in (
    'admin_created','superadmin_created','admin_password_reset','admin_password_changed',
    'pppoe_profile_created','pppoe_profile_price_updated','pppoe_profile_updated',
    'pppoe_account_created','pppoe_account_updated','pppoe_account_enabled',
    'pppoe_account_suspended','pppoe_account_renewed','pppoe_account_deletion_requested',
    'managed_customer_created','managed_customer_updated','managed_customer_password_reset',
    'managed_customer_suspended','managed_customer_reactivated','managed_customer_wifi_revoked',
    'managed_customer_wifi_restored','managed_customer_deleted','customer_login','customer_logout',
    'customer_password_reset','payment_created','payment_confirmed','payment_failed',
    'voucher_redeemed','notification_sent','network_alert_created','network_alert_resolved',
    'pppoe_session_disconnected'
  ));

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
    where account.deletion_requested_at is null
      and account.deleted_at is null
      and profile.sync_status = 'synced'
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

create or replace function public.claim_pppoe_account_deletion_sync()
returns table (id uuid, username text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidate as (
    select account.id
    from public.pppoe_accounts account
    where account.deletion_requested_at is not null
      and account.deleted_at is null
      and (
        account.sync_status in ('pending', 'provisioning_failed')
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
  set enabled = false,
      sync_status = 'provisioning',
      claimed_at = now(),
      attempt_count = account.attempt_count + 1,
      last_error = null
  from candidate
  where account.id = candidate.id
  returning account.id, account.username;
end;
$$;

revoke all on function public.claim_pppoe_account_sync() from public;
revoke all on function public.claim_pppoe_account_deletion_sync() from public;
grant execute on function public.claim_pppoe_account_sync() to service_role;
grant execute on function public.claim_pppoe_account_deletion_sync() to service_role;

create or replace function public.apply_paid_pppoe_renewal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_package_type text;
  v_removal_requested boolean;
begin
  if new.purchase_type <> 'pppoe_renewal'
    or new.status <> 'completed'
    or old.status is not distinct from 'completed'
  then
    return new;
  end if;

  select account.profile_id,
         profile.package_type,
         account.deletion_requested_at is not null or account.deleted_at is not null
    into v_profile_id, v_package_type, v_removal_requested
  from public.pppoe_accounts account
  join public.pppoe_profiles profile on profile.id = account.profile_id
  where account.id = new.pppoe_account_id
  for update of account;

  if not found
    or v_profile_id <> new.pppoe_profile_id
    or v_package_type <> 'monthly'
    or v_removal_requested
  then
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
  where id = new.pppoe_account_id
    and deletion_requested_at is null
    and deleted_at is null;

  update public.transactions
  set pppoe_renewal_status = 'renewed'
  where id = new.id;
  return new;
end;
$$;

revoke all on function public.apply_paid_pppoe_renewal() from public;

create or replace function public.request_pppoe_account_deletion(p_account_id uuid)
returns table (
  result text,
  account_id uuid,
  username text,
  profile_id uuid,
  deletion_requested_at timestamptz,
  retried boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text;
  v_profile_id uuid;
  v_sync_status text;
  v_deletion_requested_at timestamptz;
  v_deleted_at timestamptz;
  v_retry boolean := false;
begin
  select account.username,
         account.profile_id,
         account.sync_status,
         account.deletion_requested_at,
         account.deleted_at
    into v_username, v_profile_id, v_sync_status, v_deletion_requested_at, v_deleted_at
  from public.pppoe_accounts account
  where account.id = p_account_id
  for update;

  if not found then
    return query select 'not_found'::text, p_account_id, null::text, null::uuid, null::timestamptz, false;
    return;
  end if;

  if v_deleted_at is not null then
    return query select 'already_removed'::text, p_account_id, v_username, v_profile_id, v_deletion_requested_at, false;
    return;
  end if;

  v_retry := v_deletion_requested_at is not null;
  if v_retry then
    if v_sync_status <> 'provisioning_failed' then
      return query select 'in_progress'::text, p_account_id, v_username, v_profile_id, v_deletion_requested_at, false;
      return;
    end if;
  else
    if v_sync_status not in ('synced', 'provisioning_failed') then
      return query select 'in_progress'::text, p_account_id, v_username, v_profile_id, null::timestamptz, false;
      return;
    end if;

    if exists (
      select 1
      from public.transactions tx
      where tx.pppoe_account_id = p_account_id
        and tx.purchase_type = 'pppoe_renewal'
        and tx.status = 'processing'
    ) then
      return query select 'pending_payment'::text, p_account_id, v_username, v_profile_id, null::timestamptz, false;
      return;
    end if;
  end if;

  v_deletion_requested_at := coalesce(v_deletion_requested_at, now());
  update public.pppoe_accounts
  set enabled = false,
      deletion_requested_at = v_deletion_requested_at,
      sync_status = 'pending',
      claimed_at = null,
      last_error = null
  where id = p_account_id;

  return query select 'queued'::text, p_account_id, v_username, v_profile_id, v_deletion_requested_at, v_retry;
end;
$$;

revoke all on function public.request_pppoe_account_deletion(uuid) from public;
grant execute on function public.request_pppoe_account_deletion(uuid) to service_role;

create or replace function public.guard_pppoe_payment_during_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_removal_requested boolean;
begin
  if new.purchase_type <> 'pppoe_renewal' then
    return new;
  end if;

  select account.deletion_requested_at is not null or account.deleted_at is not null
    into v_removal_requested
  from public.pppoe_accounts account
  where account.id = new.pppoe_account_id
  for update;

  if not found or v_removal_requested then
    raise exception 'PPPoE account is being removed or is unavailable.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_pppoe_payment_during_removal() from public;
drop trigger if exists transactions_guard_pppoe_removal on public.transactions;
create trigger transactions_guard_pppoe_removal
  before insert on public.transactions
  for each row execute function public.guard_pppoe_payment_during_removal();
