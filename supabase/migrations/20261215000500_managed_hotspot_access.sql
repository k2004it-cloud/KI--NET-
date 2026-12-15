create table if not exists public.managed_hotspot_access (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(user_id) on delete cascade,
  username text not null unique,
  password text not null,
  rate_limit text not null default '10M/10M',
  device_limit integer not null default 1 check (device_limit > 0),
  status text not null default 'payment_confirmed'
    check (status in ('payment_confirmed','provisioning','provisioning_failed','activated','revocation_pending','revoked')),
  router_user_ready_at timestamptz,
  claimed_at timestamptz,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error text,
  active_mac text,
  active_ip inet,
  session_active boolean not null default false,
  session_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (active_mac is null or active_mac ~* '^[0-9a-f]{2}(:[0-9a-f]{2}){5}$')
);

create index if not exists managed_hotspot_access_queue_idx
  on public.managed_hotspot_access(created_at)
  where status in ('payment_confirmed','provisioning_failed');
alter table public.managed_hotspot_access enable row level security;
revoke all on public.managed_hotspot_access from anon, authenticated;
grant all on public.managed_hotspot_access to service_role;

-- Existing managed accounts also receive router credentials and an unlimited grant.
insert into public.managed_hotspot_access (user_id, username, password)
select p.user_id,
       'mc' || replace(p.user_id::text, '-', ''),
       encode(extensions.gen_random_bytes(18), 'hex')
from public.profiles p
where p.role = 'customer' and p.account_type = 'managed'
on conflict (user_id) do nothing;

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
    where profile.role = 'customer' and profile.account_type = 'managed'
      and access.status in ('payment_confirmed','provisioning_failed')
      or (
        profile.role = 'customer' and profile.account_type = 'managed'
        and access.status = 'provisioning'
        and coalesce(access.claimed_at, access.created_at) <= now() - interval '25 seconds'
      )
    order by access.created_at
    limit 1
    for update of access skip locked
  )
  update public.managed_hotspot_access access
  set status = 'provisioning', claimed_at = now(),
      attempt_count = access.attempt_count + 1, last_error = null,
      updated_at = now()
  from candidate
  where access.id = candidate.id
  returning access.*;
end;
$$;
revoke all on function public.claim_managed_hotspot_access() from public;
grant execute on function public.claim_managed_hotspot_access() to service_role;
