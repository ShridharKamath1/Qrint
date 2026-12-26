import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { DEFAULT_RATES, calculateItemPrice, normalizeRates } from './pricing.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, 'data');
export const UPLOADS_DIR = path.join(__dirname, 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'qrint.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'shop_owner' CHECK (role IN ('shop_owner', 'super_admin')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shops (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL UNIQUE,
      shop_name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      location TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL,
      is_open INTEGER NOT NULL DEFAULT 1,
      account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('pending', 'active', 'suspended')),
      currency TEXT NOT NULL DEFAULT '₹',
      rates TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      token_number INTEGER NOT NULL,
      order_date TEXT NOT NULL,
      shop_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_pin TEXT NOT NULL DEFAULT '',
      customer_note TEXT NOT NULL DEFAULT '',
      total_price REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid')),
      order_status TEXT NOT NULL DEFAULT 'pending' CHECK (order_status IN ('pending', 'printing', 'completed', 'cancelled')),
      files_deleted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (shop_id, order_date, token_number),
      FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      stored_name TEXT,
      file_url TEXT,
      file_type TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      page_count INTEGER NOT NULL DEFAULT 1,
      effective_pages INTEGER NOT NULL DEFAULT 1,
      copies INTEGER NOT NULL DEFAULT 1,
      color_mode TEXT NOT NULL CHECK (color_mode IN ('bw', 'color')),
      sides TEXT NOT NULL CHECK (sides IN ('single', 'double')),
      flip_edge TEXT CHECK (flip_edge IN ('long', 'short') OR flip_edge IS NULL),
      orientation TEXT NOT NULL CHECK (orientation IN ('portrait', 'landscape')),
      paper_size TEXT NOT NULL DEFAULT 'A4' CHECK (paper_size IN ('A4', 'A3', 'Legal')),
      page_range TEXT NOT NULL DEFAULT 'All',
      item_price REAL NOT NULL DEFAULT 0,
      file_deleted INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_orders_shop_created ON orders(shop_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
  `);

  // Idempotent migrations for existing local SQLite DBs created before Super Admin module
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('role')) {
    db.exec(`ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'shop_owner'`);
  }

  const shopCols = db.prepare('PRAGMA table_info(shops)').all().map((c) => c.name);
  if (!shopCols.includes('account_status')) {
    db.exec(`ALTER TABLE shops ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'`);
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

export function ensureUniqueSlug(desired, excludeShopId = null) {
  const base = slugify(desired) || `shop-${Math.floor(1000 + Math.random() * 9000)}`;
  let candidate = base;
  let counter = 1;
  while (true) {
    const existing = excludeShopId
      ? db.prepare('SELECT id FROM shops WHERE slug = ? AND id != ?').get(candidate, excludeShopId)
      : db.prepare('SELECT id FROM shops WHERE slug = ?').get(candidate);
    if (!existing) return candidate;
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

export function getNextTokenNumber(shopId, orderDate = getTodayDateString()) {
  const row = db
    .prepare('SELECT MAX(token_number) as max_token FROM orders WHERE shop_id = ? AND order_date = ?')
    .get(shopId, orderDate);
  return row && row.max_token ? Number(row.max_token) + 1 : 101;
}

export function serializeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    owner_name: row.owner_name,
    role: row.role || 'shop_owner',
    created_at: row.created_at,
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
    created_at: row.created_at,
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

export function serializeOrder(orderRow, items = null) {
  if (!orderRow) return null;
  const orderItems =
    items ??
    db
      .prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY rowid ASC')
      .all(orderRow.id);

  return {
    id: orderRow.id,
    token_number: Number(orderRow.token_number),
    token_label: `#Q-${orderRow.token_number}`,
    order_date: orderRow.order_date,
    shop_id: orderRow.shop_id,
    customer_name: orderRow.customer_name,
    customer_pin: orderRow.customer_pin || '',
    customer_note: orderRow.customer_note || '',
    total_price: Number(orderRow.total_price),
    payment_status: orderRow.payment_status,
    order_status: orderRow.order_status,
    files_deleted: Boolean(orderRow.files_deleted),
    created_at: orderRow.created_at,
    updated_at: orderRow.updated_at,
    items: orderItems.map((item) => ({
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
    })),
  };
}

async function createSamplePdf(storedName, title, subtitle, pageCount = 3) {
  const fullPath = path.join(UPLOADS_DIR, storedName);
  if (fs.existsSync(fullPath)) {
    return fs.statSync(fullPath).size;
  }
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (let i = 1; i <= pageCount; i++) {
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawRectangle({ x: 36, y: 740, width: 523, height: 64, color: rgb(0.95, 0.96, 1) });
    page.drawRectangle({ x: 36, y: 740, width: 6, height: 64, color: rgb(0.31, 0.27, 0.9) });
    page.drawText('QRINT DEMO DOCUMENT', {
      x: 54,
      y: 780,
      size: 10,
      font: fontBold,
      color: rgb(0.31, 0.27, 0.9),
    });
    page.drawText(title, {
      x: 54,
      y: 756,
      size: 18,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    page.drawText(`${subtitle}  •  Page ${i} of ${pageCount}`, {
      x: 36,
      y: 708,
      size: 11,
      font: fontReg,
      color: rgb(0.39, 0.45, 0.55),
    });

    let y = 668;
    for (let line = 1; line <= 14; line++) {
      const width = 460 - ((line * 37 + i * 19) % 120);
      page.drawRectangle({
        x: 36,
        y,
        width,
        height: 8,
        color: line % 5 === 1 ? rgb(0.75, 0.78, 0.86) : rgb(0.9, 0.92, 0.95),
      });
      y -= 26;
    }

    page.drawText(`Sample preview generated by Qrint  |  Page ${i} / ${pageCount}`, {
      x: 36,
      y: 42,
      size: 9,
      font: fontReg,
      color: rgb(0.58, 0.64, 0.72),
    });
  }

  const bytes = await pdfDoc.save();
  fs.writeFileSync(fullPath, bytes);
  return bytes.length;
}

export function ensureSuperAdmin(
  email = process.env.SUPER_ADMIN_EMAIL || 'admin@qrint.demo',
  password = process.env.SUPER_ADMIN_PASSWORD || 'admin1234',
  name = process.env.SUPER_ADMIN_NAME || 'Qrint Super Admin'
) {
  const cleanEmail = String(email).trim().toLowerCase();
  const existing = db.prepare('SELECT id, role FROM users WHERE email = ?').get(cleanEmail);
  if (existing) {
    if (existing.role !== 'super_admin') {
      db.prepare("UPDATE users SET role = 'super_admin' WHERE id = ?").run(existing.id);
    }
    return existing.id;
  }
  const adminId = uuidv4();
  const hash = bcrypt.hashSync(String(password), 10);
  db.prepare(
    `INSERT INTO users (id, email, password_hash, owner_name, role) VALUES (?, ?, ?, ?, 'super_admin')`
  ).run(adminId, cleanEmail, hash, name);
  return adminId;
}

export async function seedDemoShopsForAdmin() {
  // Seed one pending shop and one suspended shop + one expired (>24h) demo file
  // so Super Admin moderation and maintenance tools are immediately demonstrable.
  const pendingEmail = 'pixelcraft@qrint.demo';
  if (!db.prepare('SELECT id FROM users WHERE email = ?').get(pendingEmail)) {
    const uid = uuidv4();
    const sid = uuidv4();
    const hash = bcrypt.hashSync('qrint1234', 10);
    db.prepare(
      `INSERT INTO users (id, email, password_hash, owner_name, role, created_at)
       VALUES (?, ?, ?, ?, 'shop_owner', ?)`
    ).run(uid, pendingEmail, hash, 'Sneha Kulkarni', new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString());

    db.prepare(
      `INSERT INTO shops (id, owner_id, shop_name, slug, location, contact_email, is_open, account_status, currency, rates, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'pending', '₹', ?, ?)`
    ).run(
      sid,
      uid,
      'PixelCraft Print Hub',
      'pixelcraft-hub',
      'Unit 4, Tech Park Annex, Pune',
      pendingEmail,
      JSON.stringify({
        bw_single: 2.5,
        bw_double: 2,
        color_single: 12,
        color_double: 10,
        size_multipliers: { A4: 1, Legal: 1.3, A3: 2.2 },
      }),
      new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString()
    );
  }

  const suspendedEmail = 'oldtown@qrint.demo';
  if (!db.prepare('SELECT id FROM users WHERE email = ?').get(suspendedEmail)) {
    const uid = uuidv4();
    const sid = uuidv4();
    const hash = bcrypt.hashSync('qrint1234', 10);
    const createdAt = new Date(Date.now() - 12 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare(
      `INSERT INTO users (id, email, password_hash, owner_name, role, created_at)
       VALUES (?, ?, ?, ?, 'shop_owner', ?)`
    ).run(uid, suspendedEmail, hash, 'Arjun Mehta', createdAt);

    db.prepare(
      `INSERT INTO shops (id, owner_id, shop_name, slug, location, contact_email, is_open, account_status, currency, rates, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'suspended', '₹', ?, ?)`
    ).run(
      sid,
      uid,
      'OldTown Copy Corner',
      'oldtown-copy',
      '22 Bazaar Lane, Jaipur',
      suspendedEmail,
      JSON.stringify(DEFAULT_RATES),
      createdAt
    );

    // Seed an expired completed order (>48h old) with a real file on disk for /admin/maintenance demo
    const expiredPdfSize = await createSamplePdf(
      'demo-expired-archive.pdf',
      'Archived Semester Project',
      'Completed >48h ago — eligible for purge',
      5
    );
    const oid = uuidv4();
    const iid = uuidv4();
    const oldDate = new Date(Date.now() - 52 * 60 * 60 * 1000);
    const oldDateStr = `${oldDate.getFullYear()}-${String(oldDate.getMonth() + 1).padStart(2, '0')}-${String(oldDate.getDate()).padStart(2, '0')}`;
    const calc = calculateItemPrice(DEFAULT_RATES, {
      page_count: 5,
      copies: 2,
      color_mode: 'bw',
      sides: 'single',
      orientation: 'portrait',
      paper_size: 'A4',
      page_range: 'All',
    });

    db.prepare(
      `INSERT INTO orders (
        id, token_number, order_date, shop_id, customer_name, customer_pin, customer_note,
        total_price, payment_status, order_status, files_deleted, created_at, updated_at
      ) VALUES (?, 101, ?, ?, 'Riya Deshmukh', '3310', 'Archive test', ?, 'paid', 'completed', 0, ?, ?)`
    ).run(oid, oldDateStr, sid, calc.item_price, oldDate.toISOString(), oldDate.toISOString());

    db.prepare(
      `INSERT INTO order_items (
        id, order_id, file_name, stored_name, file_url, file_type, file_size,
        page_count, effective_pages, copies, color_mode, sides, flip_edge,
        orientation, paper_size, page_range, item_price, file_deleted
      ) VALUES (?, ?, 'Old_Project_Report.pdf', 'demo-expired-archive.pdf', ?, 'application/pdf', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(
      iid,
      oid,
      `/api/files/${iid}`,
      expiredPdfSize,
      calc.page_count,
      calc.effective_pages,
      calc.copies,
      calc.color_mode,
      calc.sides,
      calc.flip_edge,
      calc.orientation,
      calc.paper_size,
      calc.page_range,
      calc.item_price
    );
  }
}

export async function seedDemoData() {
  ensureSuperAdmin();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get('owner@qrint.demo');
  if (!existing) {

  const ownerId = uuidv4();
  const shopId = uuidv4();
  const passwordHash = bcrypt.hashSync('qrint1234', 10);

  db.prepare(
    'INSERT INTO users (id, email, password_hash, owner_name) VALUES (?, ?, ?, ?)'
  ).run(ownerId, 'owner@qrint.demo', passwordHash, 'Rohan Verma');

  db.prepare(
    `INSERT INTO shops (id, owner_id, shop_name, slug, location, contact_email, is_open, currency, rates)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    shopId,
    ownerId,
    'Campus Express Xerox',
    'campus-express',
    'Shop 14, Engineering Block Arcade, Gate 2',
    'owner@qrint.demo',
    1,
    '₹',
    JSON.stringify(DEFAULT_RATES)
  );

  const today = getTodayDateString();
  const now = Date.now();
  const isoAgo = (minutes) => new Date(now - minutes * 60_000).toISOString();

  // Sample PDFs for demo orders
  const pdf1 = await createSamplePdf('demo-resume.pdf', 'Software Engineer Resume', 'Ananya Sharma — Final Year', 2);
  const pdf2 = await createSamplePdf('demo-lab-report.pdf', 'OS Lab Record — Experiment 5', 'Vikram Nair — CS304', 8);
  const pdf3 = await createSamplePdf('demo-poster.pdf', 'Annual Tech Fest Deck', 'Meera Patel — Color Print', 4);
  const pdf4 = await createSamplePdf('demo-notes.pdf', 'Discrete Math Revision Notes', 'Kabir Joshi — Exam Prep', 6);

  const seedOrders = [
    {
      token: 101,
      customer_name: 'Kabir Joshi',
      customer_pin: '4821',
      customer_note: 'Corner staple please',
      payment_status: 'paid',
      order_status: 'completed',
      created_at: isoAgo(52),
      items: [
        {
          file_name: 'Discrete_Math_Notes.pdf',
          stored_name: 'demo-notes.pdf',
          file_type: 'application/pdf',
          file_size: pdf4,
          page_count: 6,
          copies: 1,
          color_mode: 'bw',
          sides: 'double',
          flip_edge: 'long',
          orientation: 'portrait',
          paper_size: 'A4',
          page_range: 'All',
        },
      ],
    },
    {
      token: 102,
      customer_name: 'Meera Patel',
      customer_pin: '9032',
      customer_note: 'Thick glossy paper if available',
      payment_status: 'paid',
      order_status: 'printing',
      created_at: isoAgo(18),
      items: [
        {
          file_name: 'TechFest_Pitch_Deck.pdf',
          stored_name: 'demo-poster.pdf',
          file_type: 'application/pdf',
          file_size: pdf3,
          page_count: 4,
          copies: 3,
          color_mode: 'color',
          sides: 'double',
          flip_edge: 'short',
          orientation: 'landscape',
          paper_size: 'A3',
          page_range: 'All',
        },
      ],
    },
    {
      token: 103,
      customer_name: 'Vikram Nair',
      customer_pin: '1150',
      customer_note: 'Bind with transparent cover & spiral',
      payment_status: 'unpaid',
      order_status: 'pending',
      created_at: isoAgo(6),
      items: [
        {
          file_name: 'OS_Lab_Record_Exp5.pdf',
          stored_name: 'demo-lab-report.pdf',
          file_type: 'application/pdf',
          file_size: pdf2,
          page_count: 8,
          copies: 2,
          color_mode: 'bw',
          sides: 'double',
          flip_edge: 'long',
          orientation: 'portrait',
          paper_size: 'A4',
          page_range: '1-6, 8',
        },
      ],
    },
    {
      token: 104,
      customer_name: 'Ananya Sharma',
      customer_pin: '7740',
      customer_note: 'Interview tomorrow morning, crisp print!',
      payment_status: 'unpaid',
      order_status: 'pending',
      created_at: isoAgo(2),
      items: [
        {
          file_name: 'Ananya_Sharma_Resume.pdf',
          stored_name: 'demo-resume.pdf',
          file_type: 'application/pdf',
          file_size: pdf1,
          page_count: 2,
          copies: 5,
          color_mode: 'color',
          sides: 'single',
          flip_edge: null,
          orientation: 'portrait',
          paper_size: 'A4',
          page_range: 'All',
        },
      ],
    },
  ];

  const insertOrder = db.prepare(`
    INSERT INTO orders (
      id, token_number, order_date, shop_id, customer_name, customer_pin, customer_note,
      total_price, payment_status, order_status, files_deleted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `);

  const insertItem = db.prepare(`
    INSERT INTO order_items (
      id, order_id, file_name, stored_name, file_url, file_type, file_size,
      page_count, effective_pages, copies, color_mode, sides, flip_edge,
      orientation, paper_size, page_range, item_price, file_deleted
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);

  for (const o of seedOrders) {
    const orderId = uuidv4();
    const computedItems = o.items.map((item) => ({
      ...item,
      ...calculateItemPrice(DEFAULT_RATES, item),
    }));
    const total = Math.round(computedItems.reduce((sum, it) => sum + it.item_price, 0) * 100) / 100;

    insertOrder.run(
      orderId,
      o.token,
      today,
      shopId,
      o.customer_name,
      o.customer_pin,
      o.customer_note,
      total,
      o.payment_status,
      o.order_status,
      o.created_at,
      o.created_at
    );

    for (const item of computedItems) {
      const itemId = uuidv4();
      insertItem.run(
        itemId,
        orderId,
        item.file_name,
        item.stored_name,
        `/api/files/${itemId}`,
        item.file_type,
        item.file_size,
        item.page_count,
        item.effective_pages,
        item.copies,
        item.color_mode,
        item.sides,
        item.flip_edge,
        item.orientation,
        item.paper_size,
        item.page_range,
        item.item_price
      );
    }
  }
  }
  await seedDemoShopsForAdmin();
}
