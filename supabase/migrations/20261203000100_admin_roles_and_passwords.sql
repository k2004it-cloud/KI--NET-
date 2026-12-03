alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('customer', 'staff', 'admin', 'superadmin'));

create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users (id) on delete set null,
  action text not null check (action in ('admin_created', 'admin_password_reset', 'admin_password_changed')),
  target_user_id uuid references auth.users (id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_created_idx
  on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_log_target_idx
  on public.admin_audit_log (target_user_id, created_at desc);

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = (select auth.uid())
      and p.role in ('staff', 'admin', 'superadmin')
      and not p.must_change_password
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = (select auth.uid())
      and p.role in ('admin', 'superadmin')
      and not p.must_change_password
  );
$$;

create or replace function public.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = (select auth.uid())
      and p.role = 'superadmin'
      and not p.must_change_password
  );
$$;

revoke all on function public.is_superadmin() from public;
grant execute on function public.is_superadmin() to authenticated;

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read authorized profiles"
  on public.profiles for select to authenticated
  using (
    user_id = (select auth.uid())
    or (public.is_staff() and role = 'customer')
    or public.is_superadmin()
  );

drop policy if exists "Admins can update profiles" on public.profiles;
revoke update on public.profiles from authenticated;

alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from anon, authenticated;
grant select on public.admin_audit_log to authenticated;
create policy "Superadmins can read admin audit log"
  on public.admin_audit_log for select to authenticated
  using (public.is_superadmin());
