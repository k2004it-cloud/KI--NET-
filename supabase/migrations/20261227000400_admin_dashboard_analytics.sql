create index if not exists transactions_completed_period_idx
  on public.transactions ((coalesce(confirmed_at, updated_at, created_at)) desc)
  where status = 'completed';

create index if not exists profiles_customer_created_idx
  on public.profiles (created_at desc)
  where role = 'customer';

create or replace function public.get_admin_dashboard_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_nairobi_now timestamp := now() at time zone 'Africa/Nairobi';
  v_total_customers bigint;
  v_active_customers bigint;
  v_suspended_customers bigint;
  v_pending_payments bigint;
  v_completed_payments bigint;
  v_revenue_ksh bigint;
  v_active_vouchers bigint;
  v_connected_sessions bigint;
  v_connected_customers bigint;
  v_hotspot_sessions bigint;
  v_managed_sessions bigint;
  v_pending_provisioning bigint;
  v_retry_required bigint;
  v_active_pppoe_accounts bigint;
  v_latest_session_check timestamptz;
  v_network_availability text;
  v_trends jsonb;
  v_payment_distribution jsonb;
  v_recent_activities jsonb;
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Administrator access is required.';
  end if;

  select count(*)::bigint
  into v_total_customers
  from public.profiles profile
  where profile.role = 'customer';

  select count(*)::bigint
  into v_suspended_customers
  from public.managed_hotspot_access access
  join public.profiles profile on profile.user_id = access.user_id
  where profile.role = 'customer'
    and profile.account_type = 'managed'
    and (
      access.status in ('revocation_pending', 'revoked')
      or access.delete_requested
    );

  v_active_customers := greatest(v_total_customers - v_suspended_customers, 0);

  select
    count(*) filter (where transaction.status = 'processing')::bigint,
    count(*) filter (where transaction.status = 'completed')::bigint,
    coalesce(sum(transaction.amount_ksh) filter (where transaction.status = 'completed'), 0)::bigint
  into v_pending_payments, v_completed_payments, v_revenue_ksh
  from public.transactions transaction;

  select count(*)::bigint
  into v_active_vouchers
  from public.voucher_codes voucher
  where voucher.status = 'available'
    and voucher.expires_at > v_now
    and voucher.used_devices < voucher.max_devices;

  with customer_sessions as (
    select
      access.active_mac,
      access.session_active,
      access.session_checked_at,
      access.status,
      'paid'::text as access_type
    from public.hotspot_access access
    join public.transactions transaction on transaction.id = access.transaction_id
    where transaction.status = 'completed'
    union all
    select
      access.active_mac,
      access.session_active,
      access.session_checked_at,
      access.status,
      'managed'::text as access_type
    from public.managed_hotspot_access access
    join public.profiles profile on profile.user_id = access.user_id
    where profile.role = 'customer'
      and profile.account_type = 'managed'
  )
  select
    count(*) filter (
      where session.session_active
        and session.session_checked_at >= v_now - interval '60 seconds'
    )::bigint,
    count(distinct session.active_mac) filter (
      where session.session_active
        and session.session_checked_at >= v_now - interval '60 seconds'
        and session.active_mac is not null
    )::bigint,
    count(*) filter (
      where session.access_type = 'paid'
        and session.session_active
        and session.session_checked_at >= v_now - interval '60 seconds'
    )::bigint,
    count(*) filter (
      where session.access_type = 'managed'
        and session.session_active
        and session.session_checked_at >= v_now - interval '60 seconds'
    )::bigint,
    max(session.session_checked_at)
  into
    v_connected_sessions,
    v_connected_customers,
    v_hotspot_sessions,
    v_managed_sessions,
    v_latest_session_check
  from customer_sessions session;

  select count(*)::bigint
  into v_pending_provisioning
  from (
    select access.status as sync_status
    from public.hotspot_access access
    join public.transactions transaction on transaction.id = access.transaction_id
    where transaction.status = 'completed'
      and access.status in ('pending', 'payment_confirmed', 'provisioning')
    union all
    select access.status
    from public.managed_hotspot_access access
    join public.profiles profile on profile.user_id = access.user_id
    where profile.role = 'customer'
      and profile.account_type = 'managed'
      and access.status in ('payment_confirmed', 'provisioning')
    union all
    select account.sync_status
    from public.pppoe_accounts account
    where account.sync_status in ('pending', 'provisioning')
    union all
    select profile.sync_status
    from public.pppoe_profiles profile
    where profile.sync_status in ('pending', 'provisioning')
  ) pending;

  select count(*)::bigint
  into v_retry_required
  from (
    select access.status as sync_status
    from public.hotspot_access access
    join public.transactions transaction on transaction.id = access.transaction_id
    where transaction.status = 'completed'
      and access.status = 'provisioning_failed'
    union all
    select access.status
    from public.managed_hotspot_access access
    join public.profiles profile on profile.user_id = access.user_id
    where profile.role = 'customer'
      and profile.account_type = 'managed'
      and access.status = 'provisioning_failed'
    union all
    select account.sync_status
    from public.pppoe_accounts account
    where account.sync_status = 'provisioning_failed'
    union all
    select profile.sync_status
    from public.pppoe_profiles profile
    where profile.sync_status = 'provisioning_failed'
  ) failed;

  select count(*)::bigint
  into v_active_pppoe_accounts
  from public.pppoe_accounts account
  where account.enabled
    and account.sync_status = 'synced'
    and (account.expires_at is null or account.expires_at > v_now);

  v_network_availability := case
    when v_connected_sessions > 0 then 'online'
    when v_latest_session_check >= v_now - interval '2 minutes' then 'idle'
    else 'unknown'
  end;

  with period_specs(period_key, date_part, bucket_count, bucket_step) as (
    values
      ('daily'::text, 'day'::text, 7, interval '1 day'),
      ('weekly'::text, 'week'::text, 12, interval '1 week'),
      ('monthly'::text, 'month'::text, 12, interval '1 month')
  ),
  buckets as (
    select spec.period_key, series.bucket_start
    from period_specs spec
    cross join lateral generate_series(
      date_trunc(spec.date_part, v_nairobi_now) - ((spec.bucket_count - 1) * spec.bucket_step),
      date_trunc(spec.date_part, v_nairobi_now),
      spec.bucket_step
    ) as series(bucket_start)
  ),
  revenue_by_bucket as (
    select
      spec.period_key,
      date_trunc(
        spec.date_part,
        coalesce(transaction.confirmed_at, transaction.updated_at, transaction.created_at) at time zone 'Africa/Nairobi'
      ) as bucket_start,
      sum(transaction.amount_ksh)::bigint as revenue_ksh
    from period_specs spec
    join public.transactions transaction
      on coalesce(transaction.confirmed_at, transaction.updated_at, transaction.created_at) >= (
        (date_trunc(spec.date_part, v_nairobi_now) - ((spec.bucket_count - 1) * spec.bucket_step))
        at time zone 'Africa/Nairobi'
      )
      and coalesce(transaction.confirmed_at, transaction.updated_at, transaction.created_at) < v_now
    where transaction.status = 'completed'
    group by spec.period_key, bucket_start
  ),
  registrations_by_bucket as (
    select
      spec.period_key,
      date_trunc(spec.date_part, profile.created_at at time zone 'Africa/Nairobi') as bucket_start,
      count(*)::bigint as registrations
    from period_specs spec
    join public.profiles profile
      on profile.created_at >= (
        (date_trunc(spec.date_part, v_nairobi_now) - ((spec.bucket_count - 1) * spec.bucket_step))
        at time zone 'Africa/Nairobi'
      )
      and profile.created_at < v_now
    where profile.role = 'customer'
    group by spec.period_key, bucket_start
  ),
  trend_series as (
    select
      bucket.period_key,
      jsonb_agg(
        jsonb_build_object(
          'bucket', to_char(bucket.bucket_start, 'YYYY-MM-DD'),
          'label', case bucket.period_key
            when 'daily' then to_char(bucket.bucket_start, 'DD Mon')
            when 'weekly' then to_char(bucket.bucket_start, 'IYYY-"W"IW')
            else to_char(bucket.bucket_start, 'Mon YY')
          end,
          'revenue_ksh', coalesce(revenue.revenue_ksh, 0),
          'registrations', coalesce(registration.registrations, 0)
        )
        order by bucket.bucket_start
      ) as points
    from buckets bucket
    left join revenue_by_bucket revenue
      on revenue.period_key = bucket.period_key
      and revenue.bucket_start = bucket.bucket_start
    left join registrations_by_bucket registration
      on registration.period_key = bucket.period_key
      and registration.bucket_start = bucket.bucket_start
    group by bucket.period_key
  )
  select jsonb_object_agg(trend.period_key, trend.points)
  into v_trends
  from trend_series trend;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'category', distribution.category,
        'transaction_count', distribution.transaction_count,
        'revenue_ksh', distribution.revenue_ksh
      )
      order by distribution.revenue_ksh desc, distribution.category
    ),
    '[]'::jsonb
  )
  into v_payment_distribution
  from (
    select
      case
        when transaction.purchase_type = 'pppoe_renewal' then 'PPPoE renewal'
        when transaction.hotspot_bind_mac then 'TV / device'
        else 'Wi-Fi'
      end as category,
      count(distinct transaction.id)::bigint as transaction_count,
      sum(transaction.amount_ksh)::bigint as revenue_ksh
    from public.transactions transaction
    where transaction.status = 'completed'
    group by category
  ) distribution;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', recent.id,
        'occurred_at', recent.occurred_at,
        'kind', recent.kind,
        'title', recent.title,
        'description', recent.description
      )
      order by recent.occurred_at desc
    ),
    '[]'::jsonb
  )
  into v_recent_activities
  from (
    select activity.id, activity.occurred_at, activity.kind, activity.title, activity.description
    from (
      select
        'transaction:' || transaction.id::text as id,
        coalesce(transaction.confirmed_at, transaction.updated_at, transaction.created_at) as occurred_at,
        'payment'::text as kind,
        case transaction.status
          when 'completed' then 'Payment completed'
          when 'processing' then 'Payment pending'
          else 'Payment failed'
        end as title,
        transaction.plan_name || ' · KSh ' || transaction.amount_ksh::text as description
      from public.transactions transaction

      union all

      select
        'customer:' || profile.user_id::text,
        profile.created_at,
        'customer'::text,
        'Customer account created'::text,
        coalesce(profile.username, 'Customer portal account')
      from public.profiles profile
      where profile.role = 'customer'

      union all

      select
        'voucher:' || redemption.id::text,
        redemption.redeemed_at,
        'voucher'::text,
        'Voucher redeemed'::text,
        voucher.code || ' · ' || voucher.plan_name
      from public.voucher_redemptions redemption
      join public.voucher_codes voucher on voucher.code = redemption.voucher_code

      union all

      select
        'pppoe:' || account.id::text,
        account.created_at,
        'pppoe'::text,
        'PPPoE account created'::text,
        account.customer_name || ' · ' || account.username
      from public.pppoe_accounts account
    ) activity
    order by activity.occurred_at desc
    limit 10
  ) recent;

  return jsonb_build_object(
    'generated_at', v_now,
    'metrics', jsonb_build_object(
      'total_customer_accounts', v_total_customers,
      'active_customer_accounts', v_active_customers,
      'suspended_or_revoked_accounts', v_suspended_customers,
      'connected_customers', v_connected_customers,
      'pending_mpesa_payments', v_pending_payments,
      'completed_payments', v_completed_payments,
      'revenue_collected_ksh', v_revenue_ksh,
      'active_vouchers', v_active_vouchers
    ),
    'network', jsonb_build_object(
      'availability', v_network_availability,
      'connected_sessions', v_connected_sessions,
      'connected_customers', v_connected_customers,
      'paid_hotspot_sessions', v_hotspot_sessions,
      'managed_hotspot_sessions', v_managed_sessions,
      'pending_provisioning', v_pending_provisioning,
      'retry_required', v_retry_required,
      'active_pppoe_accounts', v_active_pppoe_accounts,
      'latest_session_check', v_latest_session_check
    ),
    'trends', coalesce(v_trends, '{}'::jsonb),
    'payment_distribution', v_payment_distribution,
    'recent_activities', v_recent_activities
  );
end;
$$;

revoke all on function public.get_admin_dashboard_analytics() from public, anon;
grant execute on function public.get_admin_dashboard_analytics() to authenticated;
