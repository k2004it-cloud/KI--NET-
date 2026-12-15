create table if not exists public.customer_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 1200),
  is_published boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_announcements_published_created_idx
  on public.customer_announcements (created_at desc)
  where is_published;

drop trigger if exists customer_announcements_set_updated_at on public.customer_announcements;
create trigger customer_announcements_set_updated_at before update on public.customer_announcements
  for each row execute function public.set_updated_at();

alter table public.customer_announcements enable row level security;
revoke all on public.customer_announcements from anon, authenticated;
grant select on public.customer_announcements to anon, authenticated;
grant insert, update, delete on public.customer_announcements to authenticated;

drop policy if exists "Customers can read published announcements" on public.customer_announcements;
create policy "Customers can read published announcements"
  on public.customer_announcements for select to anon, authenticated
  using (is_published);

drop policy if exists "Staff can read all announcements" on public.customer_announcements;
create policy "Staff can read all announcements"
  on public.customer_announcements for select to authenticated
  using (public.is_staff());

drop policy if exists "Staff can manage announcements" on public.customer_announcements;
create policy "Staff can manage announcements"
  on public.customer_announcements for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'customer_announcements'
    ) then
    alter publication supabase_realtime add table public.customer_announcements;
  end if;
end;
$$;
