create extension if not exists pgcrypto with schema extensions;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  username text unique,
  role text not null default 'customer' check (role in ('customer', 'staff', 'admin')),
  account_type text not null default 'standard' check (account_type in ('standard', 'managed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wifi_plans (
  id text primary key,
  name text not null,
  price_ksh integer not null check (price_ksh > 0),
  duration_label text not null,
  duration_hours integer not null check (duration_hours > 0),
  downlink_mbps integer not null check (downlink_mbps > 0),
  uplink_mbps integer not null check (uplink_mbps > 0),
  device_limit integer not null check (device_limit > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  receipt_code text not null unique,
  customer_id uuid references auth.users (id) on delete set null,
  phone_number text not null,
  subscriber_name text not null default 'Hotspot customer',
  plan_id text references public.wifi_plans (id) on delete restrict,
  plan_name text not null,
  amount_ksh integer not null check (amount_ksh > 0),
  status text not null default 'processing' check (status in ('processing', 'completed', 'failed')),
  provider_checkout_id text unique,
  provider_receipt_number text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.voucher_codes (
  code text primary key,
  plan_id text not null references public.wifi_plans (id) on delete restrict,
  plan_name text not null,
  value_ksh integer not null check (value_ksh > 0),
  duration_label text not null,
  max_devices integer not null check (max_devices > 0),
  used_devices integer not null default 0 check (used_devices >= 0),
  status text not null default 'available' check (status in ('available', 'redeemed', 'expired')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now(),
  check (used_devices <= max_devices)
);

create table if not exists public.voucher_redemptions (
  id uuid primary key default gen_random_uuid(),
  voucher_code text not null references public.voucher_codes (code) on delete restrict,
  customer_id uuid references auth.users (id) on delete set null,
  redeemed_at timestamptz not null default now()
);

create table if not exists public.voucher_redemption_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0)
);

create index if not exists transactions_customer_created_idx
  on public.transactions (customer_id, created_at desc);
create index if not exists transactions_phone_created_idx
  on public.transactions (phone_number, created_at desc);
create index if not exists transactions_status_created_idx
  on public.transactions (status, created_at desc);
create index if not exists voucher_codes_status_expiry_idx
  on public.voucher_codes (status, expires_at);
create index if not exists voucher_redemptions_code_idx
  on public.voucher_redemptions (voucher_code, redeemed_at desc);
create index if not exists managed_customer_accounts_idx
  on public.profiles (created_at desc) where role = 'customer' and account_type = 'managed';

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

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
      and p.role in ('staff', 'admin')
  );
$$;

revoke all on function public.is_staff() from public;
grant execute on function public.is_staff() to authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = (select auth.uid()) and p.role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, email)
  values (new.id, new.email)
  on conflict (user_id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert or update of email on auth.users
  for each row execute function public.handle_new_auth_user();

create or replace function public.redeem_voucher(p_code text)
returns table (
  code text,
  plan_id text,
  plan_name text,
  value_ksh integer,
  duration_label text,
  used_devices integer,
  max_devices integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.voucher_codes%rowtype;
begin
  select vc.* into v
  from public.voucher_codes vc
  where vc.code = upper(trim(p_code))
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'Voucher is invalid.';
  end if;

  if v.expires_at <= now() or v.status = 'expired' then
    update public.voucher_codes set status = 'expired' where public.voucher_codes.code = v.code;
    return;
  end if;

  if v.status <> 'available' or v.used_devices >= v.max_devices then
    raise exception using errcode = 'P0001', message = 'Voucher has already been fully redeemed.';
  end if;

  update public.voucher_codes
  set used_devices = used_devices + 1,
      status = case when used_devices + 1 >= max_devices then 'redeemed' else 'available' end
  where public.voucher_codes.code = v.code
  returning public.voucher_codes.* into v;

  insert into public.voucher_redemptions (voucher_code, customer_id)
  values (v.code, (select auth.uid()));

  return query select v.code, v.plan_id, v.plan_name, v.value_ksh,
                      v.duration_label, v.used_devices, v.max_devices;
end;
$$;

revoke all on function public.redeem_voucher(text) from public;
grant execute on function public.redeem_voucher(text) to service_role;

create or replace function public.consume_voucher_redemption_attempt(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempts integer;
begin
  insert into public.voucher_redemption_limits (ip_hash, window_started_at, attempts)
  values (p_ip_hash, now(), 1)
  on conflict (ip_hash) do update
    set window_started_at = case
          when public.voucher_redemption_limits.window_started_at < now() - interval '15 minutes' then now()
          else public.voucher_redemption_limits.window_started_at
        end,
        attempts = case
          when public.voucher_redemption_limits.window_started_at < now() - interval '15 minutes' then 1
          else public.voucher_redemption_limits.attempts + 1
        end
  returning attempts into v_attempts;

  return v_attempts <= 10;
end;
$$;

revoke all on function public.consume_voucher_redemption_attempt(text) from public;
grant execute on function public.consume_voucher_redemption_attempt(text) to service_role;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
drop trigger if exists wifi_plans_set_updated_at on public.wifi_plans;
create trigger wifi_plans_set_updated_at before update on public.wifi_plans
  for each row execute function public.set_updated_at();
drop trigger if exists transactions_set_updated_at on public.transactions;
create trigger transactions_set_updated_at before update on public.transactions
  for each row execute function public.set_updated_at();
drop trigger if exists voucher_codes_set_updated_at on public.voucher_codes;
create trigger voucher_codes_set_updated_at before update on public.voucher_codes
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.wifi_plans enable row level security;
alter table public.transactions enable row level security;
alter table public.voucher_codes enable row level security;
alter table public.voucher_redemptions enable row level security;
alter table public.voucher_redemption_limits enable row level security;

revoke all on public.profiles, public.wifi_plans, public.transactions,
  public.voucher_codes, public.voucher_redemptions, public.voucher_redemption_limits from anon, authenticated;
grant select on public.wifi_plans to anon, authenticated;
grant select on public.profiles, public.transactions, public.voucher_codes,
  public.voucher_redemptions to authenticated;
grant update on public.profiles to authenticated;
grant insert, update, delete on public.wifi_plans, public.transactions,
  public.voucher_codes to authenticated;

create policy "Anyone can read active plans"
  on public.wifi_plans for select to anon, authenticated
  using (is_active);
create policy "Staff can manage plans"
  on public.wifi_plans for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using (user_id = (select auth.uid()) or public.is_staff());
create policy "Admins can update profiles"
  on public.profiles for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "Customers and staff can read authorized transactions"
  on public.transactions for select to authenticated
  using (customer_id = (select auth.uid()) or public.is_staff());
create policy "Staff can manage transactions"
  on public.transactions for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy "Staff can manage vouchers"
  on public.voucher_codes for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
create policy "Staff can read voucher redemptions"
  on public.voucher_redemptions for select to authenticated
  using (public.is_staff() or customer_id = (select auth.uid()));

insert into public.wifi_plans
  (id, name, price_ksh, duration_label, duration_hours, downlink_mbps, uplink_mbps, device_limit)
values
  ('1-hour', '1 Hour', 5, '1 hour', 1, 30, 15, 1),
  ('2-hour', '2 Hours', 8, '2 hours', 2, 40, 20, 1),
  ('3-hour', '3 Hours', 10, '3 hours', 3, 45, 22, 1),
  ('4-hour', '4 Hours', 15, '4 hours', 4, 60, 30, 1),
  ('6-hour', '6 Hours', 18, '6 hours', 6, 70, 35, 1),
  ('8-hour', '8 Hours', 20, '8 hours', 8, 75, 38, 1),
  ('12-hour', '12 Hours', 29, '12 hours', 12, 80, 40, 2),
  ('daily', '24 Hours', 40, '24 hours', 24, 100, 50, 3),
  ('2-day', '2 Days', 70, '2 days', 48, 100, 50, 3),
  ('3-day', '3 Days', 90, '3 days', 72, 110, 55, 3),
  ('weekly', '7 Days', 150, '7 days', 168, 120, 60, 4),
  ('14-day', '14 Days', 280, '14 days', 336, 135, 68, 5),
  ('monthly', '30 Days', 500, '30 days', 720, 150, 75, 5)
on conflict (id) do update set
  name = excluded.name,
  price_ksh = excluded.price_ksh,
  duration_label = excluded.duration_label,
  duration_hours = excluded.duration_hours,
  downlink_mbps = excluded.downlink_mbps,
  uplink_mbps = excluded.uplink_mbps,
  device_limit = excluded.device_limit,
  is_active = true;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'transactions'
    ) then
      alter publication supabase_realtime add table public.transactions;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'voucher_codes'
    ) then
      alter publication supabase_realtime add table public.voucher_codes;
    end if;
  end if;
end;
$$;
