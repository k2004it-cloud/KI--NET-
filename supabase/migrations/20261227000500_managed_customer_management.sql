alter table public.profiles
  add column if not exists customer_name text,
  add column if not exists phone_number text,
  add column if not exists customer_reference text,
  add column if not exists account_status text not null default 'active'
    check (account_status in ('active', 'suspended')),
  add column if not exists assigned_package text not null default '10 Mbps Managed Wi-Fi';

create unique index if not exists profiles_customer_reference_uidx
  on public.profiles (customer_reference)
  where customer_reference is not null;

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
    'pppoe_account_renewed',
    'managed_customer_created',
    'managed_customer_updated',
    'managed_customer_password_reset',
    'managed_customer_suspended',
    'managed_customer_reactivated',
    'managed_customer_wifi_revoked',
    'managed_customer_wifi_restored',
    'managed_customer_deleted'
  ));
