create or replace function public.get_admin_router_summary()
returns table (
  active_sessions bigint,
  pending_access bigint,
  retry_required bigint,
  latest_session_check timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    count(*) filter (
      where access.session_active
        and access.session_checked_at >= now() - interval '60 seconds'
    ),
    count(*) filter (
      where access.status in ('pending', 'payment_confirmed', 'provisioning')
    ),
    count(*) filter (where access.status = 'provisioning_failed'),
    max(access.session_checked_at)
  from public.hotspot_access access
  join public.transactions transaction on transaction.id = access.transaction_id
  where transaction.status = 'completed'
    and public.is_staff();
$$;

revoke all on function public.get_admin_router_summary() from public;
grant execute on function public.get_admin_router_summary() to authenticated;
