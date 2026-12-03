-- MetroFlow Pune — Supabase PostgreSQL Schema & Row Level Security
-- Run this migration in the Supabase SQL Editor.

create extension if not exists "pgcrypto";

-- 1. User Profiles & Role-Based Access Control
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Pune Commuter',
  role text not null default 'commuter' check (role in ('commuter', 'staff', 'admin')),
  preferred_lang text not null default 'en' check (preferred_lang in ('en', 'hi', 'mr')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

-- Trigger to auto-create profile row on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role, preferred_lang)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1), 'Commuter'),
    'commuter',
    'en'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Metro QR Tickets
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  source_station text not null,
  destination_station text not null,
  destination_landmark text,
  interchange_station text,
  passenger_count int not null default 1 check (passenger_count between 1 and 6),
  total_fare int not null check (total_fare > 0),
  qr_token text not null unique,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'USED')),
  created_at timestamptz not null default now()
);

alter table public.tickets enable row level security;

create policy "Commuters view own tickets"
  on public.tickets for select
  using (auth.uid() = user_id);

create policy "Commuters create own tickets"
  on public.tickets for insert
  with check (auth.uid() = user_id);

create policy "Staff can validate tickets"
  on public.tickets for update
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'staff'
    )
  );

-- 3. Lost & Found Inventory
create table if not exists public.found_items (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id) on delete cascade,
  image_url text not null,
  station_name text not null,
  category text not null,
  primary_color text not null,
  public_summary text not null,
  secret_verification_detail text not null,
  search_tags text[] not null default '{}',
  status text not null default 'UNCLAIMED' check (status in ('UNCLAIMED', 'VERIFIED', 'CLAIMED')),
  claim_otp text not null,
  created_at timestamptz not null default now()
);

alter table public.found_items enable row level security;

-- Only staff can read full found_items rows directly (commuters query via server API
-- so secret_verification_detail and claim_otp stay hidden until ownership is verified)
create policy "Staff can read all found_items"
  on public.found_items for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'staff'
    )
  );

create policy "Staff can insert found_items"
  on public.found_items for insert
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'staff'
    )
  );

create policy "Staff can update found_items"
  on public.found_items for update
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'staff'
    )
  );

-- 4. Public Storage Bucket for Found Item Photos
insert into storage.buckets (id, name, public)
values ('lost-items', 'lost-items', true)
on conflict (id) do nothing;

create policy "Public read access for lost-items bucket"
  on storage.objects for select
  using (bucket_id = 'lost-items');

create policy "Staff upload access for lost-items bucket"
  on storage.objects for insert
  with check (
    bucket_id = 'lost-items'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'staff'
    )
  );
