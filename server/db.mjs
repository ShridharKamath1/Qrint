import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { normalizeRates } from './pricing.mjs';
import { BCRYPT_ROUNDS, isReservedSlug, isValidEmail, validatePassword } from './security.mjs';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

const databaseUrl = process.env.DATABASE_URL?.trim();

function buildPoolConfig() {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required to connect to PostgreSQL.');
  }

  const isLocal =
    /localhost|127\.0\.0\.1|host\.docker\.internal/i.test(databaseUrl) ||
    process.env.PGSSLMODE === 'disable';

  const rejectUnauthorized = process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false';

  return {
    connectionString: databaseUrl,
    ssl: isLocal ? false : { rejectUnauthorized },
    max: Number(process.env.PG_POOL_MAX || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  };
}

let poolInstance = null;

export function getPool() {
  if (!poolInstance) {
    poolInstance = new Pool(buildPoolConfig());
    poolInstance.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err);
    });
  }
  return poolInstance;
}

export async function query(text, params = [], client = null) {
  const executor = client || getPool();
  return executor.query(text, params);
}

export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function runSchemaMigration() {
  const sql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  await query(sql);
}

export async function closePool() {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export async function ensureUniqueSlug(desired, excludeShopId = null, client = null) {
  let base = slugify(desired) || `shop-${Math.floor(1000 + Math.random() * 9000)}`;
  if (isReservedSlug(base)) {
    base = `${base}-shop`;
  }
  let candidate = base;
  let counter = 1;
  while (true) {
    if (isReservedSlug(candidate)) {
      counter += 1;
      candidate = `${base}-${counter}`;
      continue;
    }
    const res = excludeShopId
      ? await query('SELECT id FROM shops WHERE slug = $1 AND id != $2 LIMIT 1', [candidate, excludeShopId], client)
      : await query('SELECT id FROM shops WHERE slug = $1 LIMIT 1', [candidate], client);
    if (res.rowCount === 0) return candidate;
    counter += 1;
    candidate = `${base}-${counter}`;
  }
}

export function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateColumn(val) {
  if (!val) return getTodayDateString();
  if (typeof val === 'string') return val.slice(0, 10);
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val).slice(0, 10);
}

export function formatTimestamp(val) {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return new Date(val).toISOString();
}

/**
 * Generates a daily per-shop token number starting at 101.
 * Uses a transaction-scoped advisory lock so concurrent orders never collide.
 */
export async function getNextTokenNumber(shopId, orderDate, client) {
  await query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${shopId}:${orderDate}`], client);
  const res = await query(
    'SELECT COALESCE(MAX(token_number), 100) + 1 AS next_token FROM orders WHERE shop_id = $1 AND order_date = $2',
    [shopId, orderDate],
    client
  );
  return Number(res.rows[0]?.next_token || 101);
}

export function serializeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    owner_name: row.owner_name,
    role: row.role || 'shop_owner',
    created_at: formatTimestamp(row.created_at),
  };
}

export function serializeShop(row, includePrivate = false) {
  if (!row) return null;
  const base = {
    id: row.id,
    shop_name: row.shop_name,
    slug: row.slug,
    location: row.location || '',
    is_open: Boolean(row.is_open),
    account_status: row.account_status || 'active',
    currency: row.currency || '₹',
    rates: normalizeRates(row.rates),
    created_at: formatTimestamp(row.created_at),
  };
  if (includePrivate) {
    return {
      ...base,
      owner_id: row.owner_id,
      contact_email: row.contact_email,
    };
  }
  return base;
}

export function serializeOrderItem(item) {
  return {
    id: item.id,
    order_id: item.order_id,
    file_name: item.file_name,
    file_url: item.file_deleted ? null : `/api/files/${item.id}`,
    file_type: item.file_type,
    file_size: Number(item.file_size || 0),
    page_count: Number(item.page_count),
    effective_pages: Number(item.effective_pages),
    copies: Number(item.copies),
    color_mode: item.color_mode,
    sides: item.sides,
    flip_edge: item.flip_edge || null,
    orientation: item.orientation,
    paper_size: item.paper_size,
    page_range: item.page_range || 'All',
    item_price: Number(item.item_price),
    file_deleted: Boolean(item.file_deleted),
  };
}

export async function serializeOrder(orderRow, items = null, client = null) {
  if (!orderRow) return null;
  let orderItems = items;
  if (!orderItems) {
    const res = await query(
      'SELECT * FROM order_items WHERE order_id = $1 ORDER BY position ASC, id ASC',
      [orderRow.id],
      client
    );
    orderItems = res.rows;
  }

  return {
    id: orderRow.id,
    token_number: Number(orderRow.token_number),
    token_label: `#Q-${orderRow.token_number}`,
    order_date: formatDateColumn(orderRow.order_date),
    shop_id: orderRow.shop_id,
    customer_name: orderRow.customer_name,
    customer_pin: orderRow.customer_pin || '',
    customer_note: orderRow.customer_note || '',
    total_price: Number(orderRow.total_price),
    payment_status: orderRow.payment_status,
    order_status: orderRow.order_status,
    files_deleted: Boolean(orderRow.files_deleted),
    created_at: formatTimestamp(orderRow.created_at),
    updated_at: formatTimestamp(orderRow.updated_at),
    items: orderItems.map(serializeOrderItem),
  };
}

/**
 * Fetches multiple orders with their items in just 2 queries (no N+1).
 */
export async function serializeOrdersBatch(orderRows, client = null) {
  if (!orderRows || orderRows.length === 0) return [];
  const ids = orderRows.map((o) => o.id);
  const itemsRes = await query(
    'SELECT * FROM order_items WHERE order_id = ANY($1::text[]) ORDER BY position ASC, id ASC',
    [ids],
    client
  );
  const byOrderId = new Map();
  for (const item of itemsRes.rows) {
    if (!byOrderId.has(item.order_id)) byOrderId.set(item.order_id, []);
    byOrderId.get(item.order_id).push(item);
  }
  return Promise.all(orderRows.map((o) => serializeOrder(o, byOrderId.get(o.id) || [], client)));
}

/**
 * Creates or promotes a Super Admin account using explicit credentials.
 * Never supplies insecure default credentials.
 */
export async function upsertSuperAdmin({ email, password, name }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');
  const cleanName = String(name || 'Qrint Super Admin').trim().slice(0, 80);

  if (!isValidEmail(cleanEmail)) {
    throw new Error('A valid SUPER_ADMIN_EMAIL is required.');
  }

  const existing = await query('SELECT id, role FROM users WHERE email = $1', [cleanEmail]);
  if (existing.rowCount > 0) {
    const id = existing.rows[0].id;
    if (cleanPassword) {
      const check = validatePassword(cleanPassword, { minLength: 12 });
      if (!check.valid) {
        throw new Error(`SUPER_ADMIN_PASSWORD: ${check.error}`);
      }
      const hash = await bcrypt.hash(cleanPassword, BCRYPT_ROUNDS);
      await query(
        `UPDATE users
         SET role = 'super_admin', password_hash = $1, owner_name = $2, token_version = token_version + 1
         WHERE id = $3`,
        [hash, cleanName, id]
      );
    } else {
      await query(`UPDATE users SET role = 'super_admin', owner_name = $1 WHERE id = $2`, [
        cleanName,
        id,
      ]);
    }
    return id;
  }

  const check = validatePassword(cleanPassword, { minLength: 12 });
  if (!check.valid) {
    throw new Error(`SUPER_ADMIN_PASSWORD: ${check.error}`);
  }

  const adminId = uuidv4();
  const hash = await bcrypt.hash(cleanPassword, BCRYPT_ROUNDS);
  await query(
    `INSERT INTO users (id, email, password_hash, owner_name, role, token_version)
     VALUES ($1, $2, $3, $4, 'super_admin', 1)`,
    [adminId, cleanEmail, hash, cleanName]
  );
  return adminId;
}
