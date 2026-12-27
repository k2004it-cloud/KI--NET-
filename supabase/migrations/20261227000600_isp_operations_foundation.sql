alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('customer', 'staff', 'admin', 'superadmin', 'finance', 'technical_support'));

alter table public.admin_audit_log
  add column if not exists severity text not null default 'info'
  check (severity in ('info', 'warning', 'critical'));

alter table public.admin_audit_log
  drop constraint if exists admin_audit_log_action_check;
alter table public.admin_audit_log
  add constraint admin_audit_log_action_check
  check (action in (
    'admin_created','superadmin_created','admin_password_reset','admin_password_changed',
    'pppoe_profile_created','pppoe_profile_price_updated','pppoe_account_created',
    'pppoe_account_updated','pppoe_account_enabled','pppoe_account_suspended',
    'pppoe_account_renewed','managed_customer_created','managed_customer_updated',
    'managed_customer_password_reset','managed_customer_suspended','managed_customer_reactivated',
    'managed_customer_wifi_revoked','managed_customer_wifi_restored','managed_customer_deleted',
    'customer_login','customer_logout','customer_password_reset','payment_created',
    'payment_confirmed','payment_failed','voucher_redeemed','notification_sent',
    'network_alert_created','network_alert_resolved','pppoe_session_disconnected'
  ));

create table if not exists public.customer_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid references auth.users(id) on delete cascade,
  recipient_phone text,
  recipient_email text,
  channel text not null check (channel in ('in_app','sms','email','whatsapp')),
  notification_type text not null,
  title text not null,
  body text not null,
  delivery_status text not null default 'pending'
    check (delivery_status in ('pending','sent','failed','cancelled')),
  provider_reference text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  read_at timestamptz
);
create index if not exists customer_notifications_recipient_idx
  on public.customer_notifications(recipient_user_id, created_at desc);
alter table public.customer_notifications enable row level security;

create table if not exists public.network_alerts (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in (
    'router_connectivity','network_downtime','pppoe_interruption',
    'failed_synchronization','connection_failure','payment_integration','other'
  )),
  severity text not null check (severity in ('info','warning','critical')),
  title text not null,
  description text not null,
  source text not null default 'system',
  resolution_status text not null default 'open'
    check (resolution_status in ('open','investigating','resolved')),
  detected_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  details jsonb not null default '{}'::jsonb
);
create index if not exists network_alerts_status_idx
  on public.network_alerts(resolution_status, detected_at desc);
alter table public.network_alerts enable row level security;

create table if not exists public.pppoe_sessions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.pppoe_accounts(id) on delete cascade,
  username text not null,
  assigned_ip inet,
  router_session_id text,
  connected_at timestamptz,
  disconnected_at timestamptz,
  duration_seconds bigint,
  upload_bytes bigint not null default 0 check (upload_bytes >= 0),
  download_bytes bigint not null default 0 check (download_bytes >= 0),
  session_status text not null default 'offline'
    check (session_status in ('connected','offline','disconnected','disconnection_requested')),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pppoe_sessions_account_idx
  on public.pppoe_sessions(account_id, connected_at desc);
create index if not exists pppoe_sessions_active_idx
  on public.pppoe_sessions(session_status, last_seen_at desc);
alter table public.pppoe_sessions enable row level security;

create or replace function public.is_isp_finance()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.profiles p
  where p.user_id = (select auth.uid())
    and p.role in ('finance','admin','superadmin')
    and not p.must_change_password
) $$;

create or replace function public.is_isp_technical()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.profiles p
  where p.user_id = (select auth.uid())
    and p.role in ('technical_support','admin','superadmin')
    and not p.must_change_password
) $$;

revoke all on function public.is_isp_finance() from public, anon;
grant execute on function public.is_isp_finance() to authenticated;
revoke all on function public.is_isp_technical() from public, anon;
grant execute on function public.is_isp_technical() to authenticated;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.profiles p
  where p.user_id=(select auth.uid())
    and p.role in ('staff','admin','superadmin','finance','technical_support')
    and not p.must_change_password
) $$;
revoke all on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated;

create or replace function public.record_customer_activity(
  p_action text,
  p_target_user_id uuid default null,
  p_details jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare v_id uuid;
begin
  if p_action not in ('customer_login','customer_logout','customer_password_reset','payment_created','payment_confirmed','payment_failed','voucher_redeemed','notification_sent') then
    raise exception using errcode='22023', message='Unsupported customer activity.';
  end if;
  insert into public.admin_audit_log(actor_user_id,target_user_id,action,severity,details)
  values ((select auth.uid()),coalesce(p_target_user_id,(select auth.uid())),p_action,'info',p_details)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.record_customer_activity(text,uuid,jsonb) from public, anon;
grant execute on function public.record_customer_activity(text,uuid,jsonb) to authenticated;

create or replace function public.get_isp_operations()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_role text;
begin
  select role into v_role from public.profiles
  where user_id = (select auth.uid()) and not must_change_password;
  if v_role is null or v_role not in ('superadmin','admin','finance','technical_support') then
    raise exception using errcode='42501', message='ISP operations access is required.';
  end if;

  return jsonb_build_object(
    'generated_at', v_now,
    'reconciliation', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id,
        'receipt_code', t.receipt_code,
        'provider_receipt_number', t.provider_receipt_number,
        'phone_number', t.phone_number,
        'subscriber_name', t.subscriber_name,
        'plan_name', t.plan_name,
        'amount_ksh', t.amount_ksh,
        'status', t.status,
        'created_at', t.created_at,
        'confirmed_at', t.confirmed_at
      ) order by t.created_at desc), '[]'::jsonb)
      from (
        select * from public.transactions order by created_at desc limit 500
      ) t
    ),
    'voucher_analytics', (
      select jsonb_build_object(
        'generated', count(*),
        'redeemed', count(*) filter (where status='redeemed'),
        'unused', count(*) filter (where status='available' and expires_at > v_now and used_devices < max_devices),
        'expired', count(*) filter (where status='expired' or expires_at <= v_now),
        'revenue_ksh', coalesce(sum(value_ksh) filter (where status='redeemed'),0)
      ) from public.voucher_codes
    ),
    'voucher_usage', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'voucher_code', r.voucher_code, 'redeemed_at', r.redeemed_at
      ) order by r.redeemed_at desc), '[]'::jsonb)
      from (select * from public.voucher_redemptions order by redeemed_at desc limit 100) r
    ),
    'pppoe_sessions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'account_id', s.account_id, 'username', s.username,
        'assigned_ip', s.assigned_ip::text, 'connected_at', s.connected_at,
        'disconnected_at', s.disconnected_at, 'duration_seconds', s.duration_seconds,
        'upload_bytes', s.upload_bytes, 'download_bytes', s.download_bytes,
        'session_status', s.session_status, 'last_seen_at', s.last_seen_at
      ) order by s.updated_at desc), '[]'::jsonb)
      from (select * from public.pppoe_sessions order by updated_at desc limit 200) s
    ),
    'network_alerts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id, 'category', a.category, 'severity', a.severity,
        'title', a.title, 'description', a.description, 'source', a.source,
        'resolution_status', a.resolution_status, 'detected_at', a.detected_at,
        'resolved_at', a.resolved_at
      ) order by a.detected_at desc), '[]'::jsonb)
      from (select * from public.network_alerts order by detected_at desc limit 100) a
    ),
    'activity', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id, 'actor_user_id', l.actor_user_id, 'target_user_id', l.target_user_id,
        'action', l.action, 'severity', l.severity, 'details', l.details,
        'created_at', l.created_at
      ) order by l.created_at desc), '[]'::jsonb)
      from (select * from public.admin_audit_log order by created_at desc limit 200) l
    )
  );
end;
$$;

revoke all on function public.get_isp_operations() from public, anon;
grant execute on function public.get_isp_operations() to authenticated;

drop policy if exists "Users read own notifications" on public.customer_notifications;
create policy "Users read own notifications"
  on public.customer_notifications for select to authenticated
  using (recipient_user_id=(select auth.uid()) or public.is_staff());

drop policy if exists "Staff read network alerts" on public.network_alerts;
create policy "Staff read network alerts"
  on public.network_alerts for select to authenticated
  using (public.is_staff());

drop policy if exists "Technical or superadmin resolve alerts" on public.network_alerts;
create policy "Technical or superadmin resolve alerts"
  on public.network_alerts for update to authenticated
  using (public.is_isp_technical())
  with check (public.is_isp_technical());

drop policy if exists "Technical staff read PPPoE sessions" on public.pppoe_sessions;
create policy "Technical staff read PPPoE sessions"
  on public.pppoe_sessions for select to authenticated
  using (public.is_isp_technical());
