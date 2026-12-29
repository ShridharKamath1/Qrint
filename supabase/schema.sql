-- Qrint Supabase / PostgreSQL Migration Schema (Hardened RLS)
-- Note: In the Render + Neon + Supabase architecture, Qrint uses Neon PostgreSQL
-- via server/schema.sql and Supabase ONLY for private Storage (qrint-uploads).
-- If you ever deploy these tables inside Supabase with the Data API enabled,
-- these hardened Row Level Security (RLS) policies prevent unauthorized access
-- and privilege escalation.

create extension if not exists "pgcrypto";

-- User profiles with RBAC role
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  owner_name text not null,
  role text not null default 'shop_owner' check (role in ('shop_owner', 'super_admin')),
  token_version integer not null default 1,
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
  total_price numeric(10, 2) not null default 0 check (total_price >= 0),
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
  file_size integer not null default 0 check (file_size >= 0),
  page_count integer not null default 1 check (page_count >= 1),
  effective_pages integer not null default 1 check (effective_pages >= 1),
  copies integer not null default 1 check (copies >= 1 and copies <= 999),
  color_mode text not null check (color_mode in ('bw', 'color')),
  sides text not null check (sides in ('single', 'double')),
  flip_edge text check (flip_edge in ('long', 'short') or flip_edge is null),
  orientation text not null check (orientation in ('portrait', 'landscape')),
  paper_size text not null default 'A4' check (paper_size in ('A4', 'A3', 'Legal')),
  page_range text not null default 'All',
  item_price numeric(10, 2) not null default 0 check (item_price >= 0),
  file_deleted boolean not null default false
);

-- Safe public storefront view (excludes private contact_email and owner_id)
create or replace view public.shop_storefronts as
  select id, shop_name, slug, location, is_open, account_status, currency, rates, created_at
  from public.shops
  where account_status = 'active';

grant select on public.shop_storefronts to anon, authenticated;

-- Enable realtime updates on orders for instant dashboard sync
alter publication supabase_realtime add table public.orders;
alter publication supabase_realtime add table public.shops;

-- Helper function (avoids recursive RLS lookups on profiles)
create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'super_admin'
  );
$$;

-- Row Level Security (default-deny for every table)
alter table public.profiles enable row level security;
alter table public.shops enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- Profiles: users can only read their own profile and CANNOT escalate their role
create policy "Users view own profile" on public.profiles
  for select using (auth.uid() = id or public.is_super_admin());

create policy "Users update own non-role fields" on public.profiles
  for update using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select role from public.profiles where id = auth.uid())
  );

create policy "Super admins manage all profiles" on public.profiles
  for all using (public.is_super_admin())
  with check (public.is_super_admin());

-- Shops: private columns (contact_email, owner_id) are NOT exposed to anon users
create policy "Owners view own shop" on public.shops
  for select using (auth.uid() = owner_id or public.is_super_admin());

create policy "Owners update own active shop without changing status" on public.shops
  for update using (auth.uid() = owner_id and account_status = 'active')
  with check (
    auth.uid() = owner_id
    and account_status = (select account_status from public.shops where id = shops.id)
  );

create policy "Super admins manage all shops" on public.shops
  for all using (public.is_super_admin())
  with check (public.is_super_admin());

-- Orders: public insert forced to unpaid/pending/non-deleted; only shop owner or admin can read/update
create policy "Anyone can create pending order for active open shop" on public.orders
  for insert with check (
    payment_status = 'unpaid'
    and order_status = 'pending'
    and files_deleted = false
    and exists (
      select 1 from public.shops
      where shops.id = orders.shop_id
        and shops.account_status = 'active'
        and shops.is_open = true
    )
  );

create policy "Owners view and update own shop orders" on public.orders
  for select using (
    public.is_super_admin()
    or exists (
      select 1 from public.shops
      where shops.id = orders.shop_id and shops.owner_id = auth.uid()
    )
  );

create policy "Owners update own shop orders" on public.orders
  for update using (
    exists (
      select 1 from public.shops
      where shops.id = orders.shop_id
        and shops.owner_id = auth.uid()
        and shops.account_status = 'active'
    )
  )
  with check (
    exists (
      select 1 from public.shops
      where shops.id = orders.shop_id
        and shops.owner_id = auth.uid()
        and shops.account_status = 'active'
    )
  );

create policy "Super admins manage all orders" on public.orders
  for all using (public.is_super_admin())
  with check (public.is_super_admin());

-- Order items: only shop owner or super admin can read/update
create policy "Owners view own shop order items" on public.order_items
  for select using (
    public.is_super_admin()
    or exists (
      select 1 from public.orders
      join public.shops on shops.id = orders.shop_id
      where orders.id = order_items.order_id
        and shops.owner_id = auth.uid()
    )
  );

create policy "Owners update own shop order items" on public.order_items
  for update using (
    exists (
      select 1 from public.orders
      join public.shops on shops.id = orders.shop_id
      where orders.id = order_items.order_id
        and shops.owner_id = auth.uid()
        and shops.account_status = 'active'
    )
  );

create policy "Super admins manage all order items" on public.order_items
  for all using (public.is_super_admin())
  with check (public.is_super_admin());
