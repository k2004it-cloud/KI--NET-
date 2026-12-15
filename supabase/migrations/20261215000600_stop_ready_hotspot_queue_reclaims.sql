-- A provisioned HotSpot user must not be reclaimed every scheduler cycle while
-- it waits for the customer to sign in; doing so starves the next queued grant.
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
          and access.router_user_ready_at is null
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

create or replace function public.claim_managed_hotspot_access()
returns setof public.managed_hotspot_access
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidate as (
    select access.id
    from public.managed_hotspot_access access
    join public.profiles profile on profile.user_id = access.user_id
    where profile.role = 'customer'
      and profile.account_type = 'managed'
      and (
        access.status in ('payment_confirmed', 'provisioning_failed')
        or (
          access.status = 'provisioning'
          and access.router_user_ready_at is null
          and coalesce(access.claimed_at, access.created_at) <= now() - interval '25 seconds'
        )
      )
    order by access.created_at
    limit 1
    for update of access skip locked
  )
  update public.managed_hotspot_access access
  set status = 'provisioning',
      claimed_at = now(),
      attempt_count = access.attempt_count + 1,
      last_error = null,
      updated_at = now()
  from candidate
  where access.id = candidate.id
  returning access.*;
end;
$$;

revoke all on function public.claim_hotspot_access() from public;
grant execute on function public.claim_hotspot_access() to service_role;
revoke all on function public.claim_managed_hotspot_access() from public;
grant execute on function public.claim_managed_hotspot_access() to service_role;
