-- Qrint PostgreSQL Schema (Neon PostgreSQL)
-- Safe and idempotent to run repeatedly via: npm run db:migrate

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'shop_owner' CHECK (role IN ('shop_owner', 'super_admin')),
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent migration for existing deployments
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  shop_name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  location TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('pending', 'active', 'suspended')),
  currency TEXT NOT NULL DEFAULT '₹',
  rates JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  token_number INTEGER NOT NULL,
  order_date DATE NOT NULL,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  customer_pin TEXT NOT NULL DEFAULT '',
  customer_note TEXT NOT NULL DEFAULT '',
  total_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid')),
  order_status TEXT NOT NULL DEFAULT 'pending' CHECK (order_status IN ('pending', 'printing', 'completed', 'cancelled')),
  files_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shop_id, order_date, token_number)
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  file_name TEXT NOT NULL,
  stored_name TEXT,
  file_url TEXT,
  file_type TEXT NOT NULL,
  file_size BIGINT NOT NULL DEFAULT 0,
  page_count INTEGER NOT NULL DEFAULT 1,
  effective_pages INTEGER NOT NULL DEFAULT 1,
  copies INTEGER NOT NULL DEFAULT 1 CHECK (copies >= 1),
  color_mode TEXT NOT NULL CHECK (color_mode IN ('bw', 'color')),
  sides TEXT NOT NULL CHECK (sides IN ('single', 'double')),
  flip_edge TEXT CHECK (flip_edge IN ('long', 'short') OR flip_edge IS NULL),
  orientation TEXT NOT NULL CHECK (orientation IN ('portrait', 'landscape')),
  paper_size TEXT NOT NULL DEFAULT 'A4' CHECK (paper_size IN ('A4', 'A3', 'Legal')),
  page_range TEXT NOT NULL DEFAULT 'All',
  item_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  file_deleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_orders_shop_created ON orders(shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_shop_date ON orders(shop_id, order_date);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id, position ASC);
CREATE INDEX IF NOT EXISTS idx_order_items_stored_name ON order_items(stored_name) WHERE file_deleted = FALSE AND stored_name IS NOT NULL;
