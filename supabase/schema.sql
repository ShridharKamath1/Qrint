-- Qrint Supabase / PostgreSQL Migration Schema
-- Use this if deploying Qrint on Supabase + Vercel.
-- Locally, Qrint uses the built-in SQLite schema with identical tables.

create extension if not exists "pgcrypto";

-- User profiles with RBAC role
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  owner_name text not null,
  role text not null default 'shop_owner' check (role in ('shop_owner', 'super_admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  shop_name text not null,
  slug text not null unique,
  location text default '',
  contact_email text not null,
  is_open boolean not null default true,
  account_status text not null default 'active' check (account_status in ('pending', 'active', 'suspended')),
  currency text not null default '₹',
  rates jsonb not null default '{
    "bw_single": 2,
    "bw_double": 1.5,
    "color_single": 10,
    "color_double": 8,
    "size_multipliers": { "A4": 1, "Legal": 1.25, "A3": 2 }
  }'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  token_number integer not null,
  order_date date not null default current_date,
  shop_id uuid not null references public.shops(id) on delete cascade,
  customer_name text not null,
  customer_pin text default '',
  customer_note text default '',
  total_price numeric(10, 2) not null default 0,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  order_status text not null default 'pending' check (order_status in ('pending', 'printing', 'completed', 'cancelled')),
  files_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, order_date, token_number)
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  file_name text not null,
  file_url text,
  file_type text not null,
  file_size integer not null default 0,
  page_count integer not null default 1,
  effective_pages integer not null default 1,
  copies integer not null default 1 check (copies >= 1),
  color_mode text not null check (color_mode in ('bw', 'color')),
  sides text not null check (sides in ('single', 'double')),
  flip_edge text check (flip_edge in ('long', 'short') or flip_edge is null),
  orientation text not null check (orientation in ('portrait', 'landscape')),
  paper_size text not null default 'A4' check (paper_size in ('A4', 'A3', 'Legal')),
  page_range text not null default 'All',
  item_price numeric(10, 2) not null default 0,
  file_deleted boolean not null default false
);

-- Enable realtime updates on orders for instant dashboard sync
alter publication supabase_realtime add table public.orders;
alter publication supabase_realtime add table public.shops;

-- Row Level Security
alter table public.shops enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

create policy "Public can view shop storefront" on public.shops
  for select using (true);

create policy "Owners manage own shop" on public.shops
  for all using (auth.uid() = owner_id);

create policy "Super admins manage all shops" on public.shops
  for all using (
    exists (
      select 1 from public.profiles
      where profiles.id = auth.uid() and profiles.role = 'super_admin'
    )
  );

create policy "Anyone can create an order for active shops" on public.orders
  for insert with check (
    exists (
      select 1 from public.shops
      where shops.id = orders.shop_id and shops.account_status = 'active' and shops.is_open = true
    )
  );

create policy "Owners view and update own shop orders" on public.orders
  for all using (
    exists (
      select 1 from public.shops
      where shops.id = orders.shop_id and shops.owner_id = auth.uid()
    )
  );
