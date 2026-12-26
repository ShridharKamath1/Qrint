import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { v4 as uuidv4 } from 'uuid';
import { PDFDocument } from 'pdf-lib';
import {
  db,
  initSchema,
  seedDemoData,
  UPLOADS_DIR,
  ensureUniqueSlug,
  getTodayDateString,
  getNextTokenNumber,
  serializeUser,
  serializeShop,
  serializeOrder,
} from './db.mjs';
import { DEFAULT_RATES, calculateItemPrice, normalizeRates, parsePageRange } from './pricing.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 3001);
const JWT_SECRET = process.env.JWT_SECRET || crypto.createHash('sha256').update('qrint-local-secret-v1').digest('hex');

initSchema();
await seedDemoData();

const app = express();
const server = http.createServer(app);
const io = new SocketIOServer(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  },
});

app.use(cors());
app.use(express.json({ limit: '2mb' }));

// File upload setup
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png', '.webp']);
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
    cb(null, `${Date.now()}-${uuidv4()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB per file
    files: 15,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error(`Unsupported file type: ${ext || 'unknown'}. Allowed: PDF, DOCX, DOC, JPG, PNG, WEBP.`));
      return;
    }
    cb(null, true);
  },
});

// Socket.io rooms for instant real-time updates
io.on('connection', (socket) => {
  socket.on('join:shop-owner', (token) => {
    try {
      const payload = jwt.verify(String(token || ''), JWT_SECRET);
      const shop = db.prepare('SELECT id FROM shops WHERE owner_id = ?').get(payload.sub);
      if (shop) {
        socket.join(`shop:${shop.id}`);
        socket.emit('joined', { room: `shop:${shop.id}` });
      }
    } catch {
      // Invalid token — ignore silently
    }
  });

  socket.on('join:shop-public', (slug) => {
    if (slug && typeof slug === 'string') {
      socket.join(`public:${slug.slice(0, 80)}`);
    }
  });

  socket.on('join:order', (orderId) => {
    if (orderId && typeof orderId === 'string') {
      socket.join(`order:${orderId.slice(0, 80)}`);
    }
  });
});

function signToken(user) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role || 'shop_owner' }, JWT_SECRET, {
    expiresIn: '7d',
  });
}

function getAuthPayload(req) {
  const header = req.headers.authorization || '';
  let token = '';
  if (header.startsWith('Bearer ')) {
    token = header.slice(7).trim();
  } else if (typeof req.query.token === 'string') {
    token = req.query.token;
  }
  if (!token) return null;
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const payload = getAuthPayload(req);
  if (!payload) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const userRow = db
    .prepare('SELECT id, email, owner_name, role, created_at FROM users WHERE id = ?')
    .get(payload.sub);
  if (!userRow) {
    res.status(401).json({ error: 'User not found' });
    return;
  }
  const shop = db.prepare('SELECT * FROM shops WHERE owner_id = ?').get(userRow.id);
  req.user = serializeUser(userRow);
  req.shop = shop;
  next();
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'super_admin') {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    next();
  });
}

function requireActiveShop(req, res, next) {
  if (!req.shop) {
    res.status(404).json({ error: 'Shop not found.' });
    return;
  }
  if (req.shop.account_status !== 'active') {
    const msg =
      req.shop.account_status === 'pending'
        ? 'Your shop is pending Super Admin approval. Editing and order processing are disabled until approved.'
        : 'Your shop has been suspended by Qrint administration. Please contact support.';
    res.status(403).json({ error: msg });
    return;
  }
  next();
}

function safeUnlinkStoredFile(storedName) {
  if (!storedName || typeof storedName !== 'string') return;
  const resolved = path.resolve(UPLOADS_DIR, path.basename(storedName));
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR))) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Best-effort cleanup
  }
}

function isStoredFileReferencedElsewhere(storedName, excludeItemId) {
  const row = db
    .prepare('SELECT id FROM order_items WHERE stored_name = ? AND id != ? AND file_deleted = 0 LIMIT 1')
    .get(storedName, excludeItemId);
  return Boolean(row);
}

function deleteOrderFiles(orderId) {
  const items = db
    .prepare('SELECT id, stored_name FROM order_items WHERE order_id = ? AND file_deleted = 0')
    .all(orderId);

  for (const item of items) {
    if (item.stored_name && !isStoredFileReferencedElsewhere(item.stored_name, item.id)) {
      safeUnlinkStoredFile(item.stored_name);
    }
    db.prepare('UPDATE order_items SET file_deleted = 1, file_url = NULL WHERE id = ?').run(item.id);
  }

  db.prepare(
    `UPDATE orders SET files_deleted = 1, updated_at = ? WHERE id = ?`
  ).run(new Date().toISOString(), orderId);

  return items.length;
}

function toPublicOrder(order) {
  if (!order) return null;
  return {
    ...order,
    items: (order.items || []).map(({ file_url: _u, ...rest }) => rest),
  };
}

function runAutoCleanup24h() {
  const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const staleOrders = db
    .prepare(
      `SELECT id, shop_id FROM orders
       WHERE files_deleted = 0
         AND (
           created_at <= ?
           OR (order_status IN ('completed', 'cancelled') AND updated_at <= ?)
         )`
    )
    .all(cutoffIso, cutoffIso);

  let cleanedOrders = 0;
  for (const o of staleOrders) {
    deleteOrderFiles(o.id);
    cleanedOrders += 1;
    const updated = serializeOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id));
    if (updated) {
      io.to(`shop:${o.shop_id}`).emit('order:updated', updated);
      io.to(`order:${o.id}`).emit('order:updated', toPublicOrder(updated));
    }
  }
  return cleanedOrders;
}

// Keep periodic automatic 24h cleanup running every 6 hours (not on immediate startup so
// Super Admin can inspect and manually purge expired files in /admin/maintenance).
setInterval(runAutoCleanup24h, 6 * 60 * 60 * 1000);

function getMaintenanceSnapshot() {
  const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  // Expired files (>24h old, still marked present in DB)
  const expiredRows = db
    .prepare(
      `SELECT oi.id, oi.order_id, oi.file_name, oi.stored_name, oi.file_type, oi.file_size,
              o.token_number, o.customer_name, o.order_status, o.created_at,
              s.id as shop_id, s.shop_name, s.slug as shop_slug
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN shops s ON s.id = o.shop_id
       WHERE oi.file_deleted = 0
         AND o.created_at <= ?
       ORDER BY o.created_at ASC`
    )
    .all(cutoffIso);

  const expiredFiles = expiredRows.map((r) => {
    const filePath = r.stored_name ? path.resolve(UPLOADS_DIR, path.basename(r.stored_name)) : '';
    let diskSize = Number(r.file_size || 0);
    let existsOnDisk = false;
    if (filePath && filePath.startsWith(path.resolve(UPLOADS_DIR)) && fs.existsSync(filePath)) {
      existsOnDisk = true;
      try {
        diskSize = fs.statSync(filePath).size;
      } catch {
        // ignore
      }
    }
    const ageHours = Math.max(24, Math.floor((Date.now() - new Date(r.created_at).getTime()) / 3_600_000));
    return {
      item_id: r.id,
      order_id: r.order_id,
      token_label: `#Q-${r.token_number}`,
      shop_id: r.shop_id,
      shop_name: r.shop_name,
      shop_slug: r.shop_slug,
      customer_name: r.customer_name,
      order_status: r.order_status,
      file_name: r.file_name,
      file_type: r.file_type,
      file_size: diskSize,
      exists_on_disk: existsOnDisk,
      created_at: r.created_at,
      age_hours: ageHours,
    };
  });

  // Active DB-referenced stored names
  const activeRefs = db
    .prepare('SELECT stored_name, file_size FROM order_items WHERE file_deleted = 0 AND stored_name IS NOT NULL')
    .all();
  const referencedSet = new Set(activeRefs.map((r) => path.basename(r.stored_name)));

  // Scan disk for orphaned files not referenced by any active order_item
  const orphanedFiles = [];
  let activeDiskBytes = 0;
  let activeDiskCount = 0;

  if (fs.existsSync(UPLOADS_DIR)) {
    const entries = fs.readdirSync(UPLOADS_DIR);
    for (const entry of entries) {
      if (entry === '.gitkeep') continue;
      const fullPath = path.resolve(UPLOADS_DIR, entry);
      if (!fullPath.startsWith(path.resolve(UPLOADS_DIR))) continue;
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        if (referencedSet.has(entry)) {
          activeDiskBytes += stat.size;
          activeDiskCount += 1;
        } else {
          orphanedFiles.push({
            stored_name: entry,
            file_size: stat.size,
            modified_at: stat.mtime.toISOString(),
            age_hours: Math.floor((Date.now() - stat.mtimeMs) / 3_600_000),
          });
        }
      } catch {
        // ignore unreadable entries
      }
    }
  }

  const expiredBytes = expiredFiles.reduce((sum, f) => sum + f.file_size, 0);
  const orphanedBytes = orphanedFiles.reduce((sum, f) => sum + f.file_size, 0);

  return {
    expired_files: expiredFiles,
    orphaned_files: orphanedFiles,
    summary: {
      active_files_count: activeDiskCount,
      active_storage_bytes: activeDiskBytes,
      expired_files_count: expiredFiles.length,
      expired_storage_bytes: expiredBytes,
      orphaned_files_count: orphanedFiles.length,
      orphaned_storage_bytes: orphanedBytes,
      reclaimable_bytes: expiredBytes + orphanedBytes,
    },
  };
}

async function detectPageCountServer(filePath, mimeType, originalName, clientPageCount) {
  const ext = path.extname(originalName || '').toLowerCase();
  const fallback = Math.max(1, Math.min(5000, Math.floor(Number(clientPageCount) || 1)));

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    try {
      const bytes = fs.readFileSync(filePath);
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const count = doc.getPageCount();
      if (count > 0) return count;
    } catch {
      return fallback;
    }
  }

  if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext) || String(mimeType).startsWith('image/')) {
    return 1;
  }

  return fallback;
}

// -------------------- Health & Demo --------------------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'qrint', timestamp: new Date().toISOString() });
});

app.get('/api/public/featured-shop', (_req, res) => {
  const shop = db.prepare('SELECT * FROM shops WHERE slug = ?').get('campus-express');
  if (!shop) {
    const anyShop = db.prepare('SELECT * FROM shops ORDER BY created_at ASC LIMIT 1').get();
    res.json({ shop: serializeShop(anyShop, false) });
    return;
  }
  res.json({ shop: serializeShop(shop, false) });
});

// -------------------- Auth Routes --------------------
app.post('/api/auth/signup', (req, res) => {
  const { email, password, owner_name, shop_name, location, slug } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');
  const cleanOwner = String(owner_name || '').trim();
  const cleanShop = String(shop_name || '').trim();
  const cleanLocation = String(location || '').trim();

  if (!cleanEmail || !cleanEmail.includes('@')) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (cleanPassword.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (!cleanOwner) {
    res.status(400).json({ error: 'Owner name is required.' });
    return;
  }
  if (!cleanShop) {
    res.status(400).json({ error: 'Shop name is required.' });
    return;
  }

  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (exists) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const userId = uuidv4();
  const shopId = uuidv4();
  const uniqueSlug = ensureUniqueSlug(slug || cleanShop);
  const hash = bcrypt.hashSync(cleanPassword, 10);

  const initialAccountStatus = process.env.REQUIRE_SHOP_APPROVAL === 'true' ? 'pending' : 'active';
  const initialIsOpen = initialAccountStatus === 'active' ? 1 : 0;

  db.prepare(
    `INSERT INTO users (id, email, password_hash, owner_name, role) VALUES (?, ?, ?, ?, 'shop_owner')`
  ).run(userId, cleanEmail, hash, cleanOwner);

  db.prepare(
    `INSERT INTO shops (id, owner_id, shop_name, slug, location, contact_email, is_open, account_status, currency, rates)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '₹', ?)`
  ).run(
    shopId,
    userId,
    cleanShop,
    uniqueSlug,
    cleanLocation,
    cleanEmail,
    initialIsOpen,
    initialAccountStatus,
    JSON.stringify(DEFAULT_RATES)
  );

  const user = serializeUser(
    db.prepare('SELECT id, email, owner_name, role, created_at FROM users WHERE id = ?').get(userId)
  );
  const shop = db.prepare('SELECT * FROM shops WHERE id = ?').get(shopId);
  const token = signToken(user);

  res.status(201).json({
    token,
    user,
    shop: serializeShop(shop, true),
  });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');

  const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
  if (!userRow || !bcrypt.compareSync(cleanPassword, userRow.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const shop = db.prepare('SELECT * FROM shops WHERE owner_id = ?').get(userRow.id);
  const user = serializeUser(userRow);
  const token = signToken(user);

  res.json({
    token,
    user,
    shop: serializeShop(shop, true),
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({
    user: req.user,
    shop: serializeShop(req.shop, true),
  });
});

// -------------------- Shop Owner Profile & Pricing --------------------
app.put('/api/shop', requireAuth, requireActiveShop, (req, res) => {
  const { shop_name, owner_name, location, contact_email, slug, is_open, currency } = req.body || {};
  const current = req.shop;
  if (!current) {
    res.status(404).json({ error: 'Shop not found.' });
    return;
  }

  const nextShopName = shop_name !== undefined ? String(shop_name).trim() : current.shop_name;
  if (!nextShopName) {
    res.status(400).json({ error: 'Shop name cannot be empty.' });
    return;
  }

  const nextLocation = location !== undefined ? String(location).trim() : current.location;
  const nextContact = contact_email !== undefined ? String(contact_email).trim() : current.contact_email;
  const nextIsOpen = is_open !== undefined ? (is_open ? 1 : 0) : current.is_open;
  const nextCurrency = currency !== undefined ? String(currency).trim().slice(0, 4) || '₹' : current.currency;
  const nextSlug =
    slug !== undefined && String(slug).trim() && String(slug).trim() !== current.slug
      ? ensureUniqueSlug(String(slug), current.id)
      : current.slug;

  if (owner_name !== undefined && String(owner_name).trim()) {
    db.prepare('UPDATE users SET owner_name = ? WHERE id = ?').run(String(owner_name).trim(), req.user.id);
  }

  db.prepare(
    `UPDATE shops SET shop_name = ?, slug = ?, location = ?, contact_email = ?, is_open = ?, currency = ? WHERE id = ?`
  ).run(nextShopName, nextSlug, nextLocation, nextContact, nextIsOpen, nextCurrency, current.id);

  const updatedShop = db.prepare('SELECT * FROM shops WHERE id = ?').get(current.id);
  const updatedUser = serializeUser(
    db.prepare('SELECT id, email, owner_name, role, created_at FROM users WHERE id = ?').get(req.user.id)
  );
  const publicShop = serializeShop(updatedShop, false);

  io.to(`shop:${current.id}`).emit('shop:updated', serializeShop(updatedShop, true));
  io.to(`public:${current.slug}`).emit('shop:updated', publicShop);
  if (nextSlug !== current.slug) {
    io.to(`public:${nextSlug}`).emit('shop:updated', publicShop);
  }

  res.json({
    user: updatedUser,
    shop: serializeShop(updatedShop, true),
  });
});

app.put('/api/shop/rates', requireAuth, requireActiveShop, (req, res) => {
  const current = req.shop;
  if (!current) {
    res.status(404).json({ error: 'Shop not found.' });
    return;
  }

  const nextRates = normalizeRates(req.body?.rates ?? req.body);
  const nextCurrency =
    req.body?.currency !== undefined
      ? String(req.body.currency).trim().slice(0, 4) || current.currency
      : current.currency;

  db.prepare('UPDATE shops SET rates = ?, currency = ? WHERE id = ?').run(
    JSON.stringify(nextRates),
    nextCurrency,
    current.id
  );

  const updatedShop = db.prepare('SELECT * FROM shops WHERE id = ?').get(current.id);
  io.to(`shop:${current.id}`).emit('shop:updated', serializeShop(updatedShop, true));
  io.to(`public:${current.slug}`).emit('shop:updated', serializeShop(updatedShop, false));

  res.json({ shop: serializeShop(updatedShop, true) });
});

// -------------------- Owner Order Management --------------------
app.get('/api/orders', requireAuth, (req, res) => {
  const shop = req.shop;
  if (!shop) {
    res.status(404).json({ error: 'Shop not found.' });
    return;
  }

  const statusFilter = String(req.query.status || '').trim();
  let rows;
  if (['pending', 'printing', 'completed', 'cancelled'].includes(statusFilter)) {
    rows = db
      .prepare('SELECT * FROM orders WHERE shop_id = ? AND order_status = ? ORDER BY created_at DESC')
      .all(shop.id, statusFilter);
  } else {
    rows = db
      .prepare('SELECT * FROM orders WHERE shop_id = ? ORDER BY created_at DESC')
      .all(shop.id);
  }

  const orders = rows.map((row) => serializeOrder(row));
  res.json({ orders });
});

app.patch('/api/orders/:orderId', requireAuth, requireActiveShop, (req, res) => {
  const order = db
    .prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ?')
    .get(req.params.orderId, req.shop.id);

  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  const { order_status, payment_status } = req.body || {};
  const nextOrderStatus = ['pending', 'printing', 'completed', 'cancelled'].includes(order_status)
    ? order_status
    : order.order_status;
  const nextPaymentStatus = ['unpaid', 'paid'].includes(payment_status)
    ? payment_status
    : order.payment_status;

  db.prepare(
    'UPDATE orders SET order_status = ?, payment_status = ?, updated_at = ? WHERE id = ?'
  ).run(nextOrderStatus, nextPaymentStatus, new Date().toISOString(), order.id);

  const updated = serializeOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id));
  io.to(`shop:${req.shop.id}`).emit('order:updated', updated);
  io.to(`order:${order.id}`).emit('order:updated', toPublicOrder(updated));

  res.json({ order: updated });
});

app.delete('/api/orders/:orderId/files', requireAuth, requireActiveShop, (req, res) => {
  const order = db
    .prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ?')
    .get(req.params.orderId, req.shop.id);

  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  const deletedCount = deleteOrderFiles(order.id);
  const updated = serializeOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id));

  io.to(`shop:${req.shop.id}`).emit('order:updated', updated);
  io.to(`order:${order.id}`).emit('order:updated', toPublicOrder(updated));

  res.json({ order: updated, deletedCount });
});

app.post('/api/orders/cleanup', requireAuth, requireActiveShop, (req, res) => {
  const targetOrders = db
    .prepare(
      `SELECT id FROM orders
       WHERE shop_id = ?
         AND files_deleted = 0
         AND order_status IN ('completed', 'cancelled')`
    )
    .all(req.shop.id);

  let cleanedOrders = 0;
  for (const o of targetOrders) {
    deleteOrderFiles(o.id);
    cleanedOrders += 1;
    const updated = serializeOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id));
    if (updated) {
      io.to(`shop:${req.shop.id}`).emit('order:updated', updated);
      io.to(`order:${o.id}`).emit('order:updated', toPublicOrder(updated));
    }
  }

  res.json({ cleanedOrders });
});

// -------------------- Authenticated File Preview / Download --------------------
app.get('/api/files/:itemId', requireAuth, (req, res) => {
  const row = db
    .prepare(
      `SELECT oi.*, o.shop_id
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE oi.id = ? AND o.shop_id = ?`
    )
    .get(req.params.itemId, req.shop.id);

  if (!row) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  if (row.file_deleted || !row.stored_name) {
    res.status(410).json({ error: 'This file was permanently deleted for customer privacy.' });
    return;
  }

  const filePath = path.resolve(UPLOADS_DIR, path.basename(row.stored_name));
  if (!filePath.startsWith(path.resolve(UPLOADS_DIR)) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File is no longer available on disk.' });
    return;
  }

  const download = req.query.download === '1';
  const safeName = String(row.file_name || 'document').replace(/["\r\n]/g, '');
  res.setHeader('Content-Type', row.file_type || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `${download ? 'attachment' : 'inline'}; filename="${safeName}"`
  );
  res.sendFile(filePath);
});

// -------------------- Public Customer Flow --------------------
app.get('/api/public/shops/:slug', (req, res) => {
  const shop = db.prepare('SELECT * FROM shops WHERE slug = ?').get(req.params.slug);
  if (!shop) {
    res.status(404).json({ error: 'Print shop not found.' });
    return;
  }
  res.json({ shop: serializeShop(shop, false) });
});

app.post(
  '/api/public/shops/:slug/orders',
  (req, res, next) => {
    upload.array('files', 15)(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'File upload failed.' });
        return;
      }
      next();
    });
  },
  async (req, res) => {
    const uploadedFiles = req.files || [];
    const cleanupUploaded = () => {
      for (const f of uploadedFiles) {
        try {
          if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
        } catch {
          // ignore
        }
      }
    };

    try {
      const shop = db.prepare('SELECT * FROM shops WHERE slug = ?').get(req.params.slug);
      if (!shop) {
        cleanupUploaded();
        res.status(404).json({ error: 'Print shop not found.' });
        return;
      }
      if (shop.account_status !== 'active') {
        cleanupUploaded();
        res.status(403).json({ error: 'This shop is currently unavailable on Qrint.' });
        return;
      }
      if (!shop.is_open) {
        cleanupUploaded();
        res.status(403).json({ error: 'This shop is currently closed and not accepting new orders.' });
        return;
      }
      if (uploadedFiles.length === 0) {
        res.status(400).json({ error: 'Please upload at least one file to print.' });
        return;
      }

      let payload;
      try {
        payload = JSON.parse(req.body.payload || '{}');
      } catch {
        cleanupUploaded();
        res.status(400).json({ error: 'Invalid order payload.' });
        return;
      }

      const customerName = String(payload.customer_name || '').trim().slice(0, 80);
      if (!customerName) {
        cleanupUploaded();
        res.status(400).json({ error: 'Customer name or nickname is required.' });
        return;
      }
      const customerPin = String(payload.customer_pin || '').trim().replace(/\D/g, '').slice(0, 6);
      const customerNote = String(payload.customer_note || '').trim().slice(0, 500);
      const specsList = Array.isArray(payload.items) ? payload.items : [];
      const rates = normalizeRates(shop.rates);

      const computedItems = [];
      for (let i = 0; i < uploadedFiles.length; i++) {
        const file = uploadedFiles[i];
        const rawSpec = specsList[i] || specsList[0] || {};
        const pageCount = await detectPageCountServer(
          file.path,
          file.mimetype,
          file.originalname,
          rawSpec.page_count
        );

        const rangeCheck = parsePageRange(rawSpec.page_range, pageCount);
        if (!rangeCheck.valid) {
          cleanupUploaded();
          res.status(400).json({
            error: `Invalid page range for "${file.originalname}": ${rangeCheck.error}`,
          });
          return;
        }

        const calc = calculateItemPrice(rates, {
          ...rawSpec,
          page_count: pageCount,
        });

        computedItems.push({
          id: uuidv4(),
          file_name: file.originalname,
          stored_name: file.filename,
          file_type: file.mimetype || 'application/octet-stream',
          file_size: file.size,
          ...calc,
        });
      }

      const totalPrice =
        Math.round(computedItems.reduce((sum, it) => sum + it.item_price, 0) * 100) / 100;
      const orderId = uuidv4();
      const orderDate = getTodayDateString();
      const tokenNumber = getNextTokenNumber(shop.id, orderDate);
      const nowIso = new Date().toISOString();

      db.prepare(
        `INSERT INTO orders (
          id, token_number, order_date, shop_id, customer_name, customer_pin, customer_note,
          total_price, payment_status, order_status, files_deleted, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', 'pending', 0, ?, ?)`
      ).run(
        orderId,
        tokenNumber,
        orderDate,
        shop.id,
        customerName,
        customerPin,
        customerNote,
        totalPrice,
        nowIso,
        nowIso
      );

      const insertItem = db.prepare(
        `INSERT INTO order_items (
          id, order_id, file_name, stored_name, file_url, file_type, file_size,
          page_count, effective_pages, copies, color_mode, sides, flip_edge,
          orientation, paper_size, page_range, item_price, file_deleted
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
      );

      for (const item of computedItems) {
        insertItem.run(
          item.id,
          orderId,
          item.file_name,
          item.stored_name,
          `/api/files/${item.id}`,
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

      const fullOrder = serializeOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
      io.to(`shop:${shop.id}`).emit('order:created', fullOrder);

      res.status(201).json({
        order: {
          ...fullOrder,
          shop: serializeShop(shop, false),
        },
      });
    } catch (err) {
      cleanupUploaded();
      console.error('Order creation error:', err);
      res.status(500).json({ error: 'Failed to submit print order. Please try again.' });
    }
  }
);

app.get('/api/public/orders/:orderId', (req, res) => {
  const orderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.orderId);
  if (!orderRow) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const shopRow = db.prepare('SELECT * FROM shops WHERE id = ?').get(orderRow.shop_id);
  const serialized = serializeOrder(orderRow);
  // Strip private owner file paths from public order tracking payload
  const publicItems = serialized.items.map(({ file_url: _u, ...rest }) => rest);

  res.json({
    order: {
      ...serialized,
      items: publicItems,
      shop: serializeShop(shopRow, false),
    },
  });
});

// -------------------- Super Admin Routes (RBAC: super_admin) --------------------
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const todayStr = getTodayDateString();
  const shopCounts = db
    .prepare(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN account_status = 'active' THEN 1 ELSE 0 END) as active,
         SUM(CASE WHEN account_status = 'pending' THEN 1 ELSE 0 END) as pending,
         SUM(CASE WHEN account_status = 'suspended' THEN 1 ELSE 0 END) as suspended
       FROM shops`
    )
    .get();

  const orderCounts = db
    .prepare(
      `SELECT
         COUNT(*) as all_time,
         SUM(CASE WHEN order_date = ? THEN 1 ELSE 0 END) as today,
         SUM(CASE WHEN order_status = 'completed' THEN total_price ELSE 0 END) as gmv_completed
       FROM orders`
    )
    .get(todayStr);

  const pagesRow = db
    .prepare(
      `SELECT COALESCE(SUM(oi.effective_pages * oi.copies), 0) as total_pages
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.order_status = 'completed'`
    )
    .get();

  const maintenance = getMaintenanceSnapshot();

  const recentShops = db
    .prepare(
      `SELECT s.*, u.owner_name, u.email as owner_email,
              (SELECT COUNT(*) FROM orders o WHERE o.shop_id = s.id) as total_orders
       FROM shops s
       JOIN users u ON u.id = s.owner_id
       ORDER BY s.created_at DESC
       LIMIT 5`
    )
    .all()
    .map((r) => ({
      ...serializeShop(r, true),
      owner_name: r.owner_name,
      owner_email: r.owner_email,
      total_orders: Number(r.total_orders || 0),
    }));

  const recentOrders = db
    .prepare(
      `SELECT o.*, s.shop_name, s.currency
       FROM orders o
       JOIN shops s ON s.id = o.shop_id
       ORDER BY o.created_at DESC
       LIMIT 6`
    )
    .all()
    .map((r) => ({
      id: r.id,
      token_label: `#Q-${r.token_number}`,
      shop_name: r.shop_name,
      currency: r.currency || '₹',
      customer_name: r.customer_name,
      total_price: Number(r.total_price || 0),
      order_status: r.order_status,
      payment_status: r.payment_status,
      created_at: r.created_at,
    }));

  res.json({
    kpis: {
      total_shops: Number(shopCounts.total || 0),
      active_shops: Number(shopCounts.active || 0),
      pending_shops: Number(shopCounts.pending || 0),
      suspended_shops: Number(shopCounts.suspended || 0),
      orders_today: Number(orderCounts.today || 0),
      orders_all_time: Number(orderCounts.all_time || 0),
      pages_printed: Number(pagesRow.total_pages || 0),
      platform_gmv: Math.round(Number(orderCounts.gmv_completed || 0) * 100) / 100,
      ...maintenance.summary,
    },
    recent_shops: recentShops,
    recent_orders: recentOrders,
  });
});

app.get('/api/admin/shops', requireAdmin, (req, res) => {
  const statusFilter = String(req.query.status || '').trim();
  const search = String(req.query.search || '').trim().toLowerCase();

  let rows = db
    .prepare(
      `SELECT s.*, u.owner_name, u.email as owner_email,
              (SELECT COUNT(*) FROM orders o WHERE o.shop_id = s.id) as total_orders,
              (SELECT COUNT(*) FROM orders o WHERE o.shop_id = s.id AND o.order_status = 'completed') as completed_orders,
              (SELECT COALESCE(SUM(o.total_price), 0) FROM orders o WHERE o.shop_id = s.id AND o.order_status = 'completed') as gmv_completed,
              (SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.shop_id = s.id AND oi.file_deleted = 0) as active_files
       FROM shops s
       JOIN users u ON u.id = s.owner_id
       ORDER BY s.created_at DESC`
    )
    .all();

  if (['pending', 'active', 'suspended'].includes(statusFilter)) {
    rows = rows.filter((r) => r.account_status === statusFilter);
  }
  if (search) {
    rows = rows.filter(
      (r) =>
        r.shop_name.toLowerCase().includes(search) ||
        r.owner_name.toLowerCase().includes(search) ||
        r.owner_email.toLowerCase().includes(search) ||
        String(r.location || '').toLowerCase().includes(search) ||
        r.slug.toLowerCase().includes(search)
    );
  }

  const shops = rows.map((r) => ({
    ...serializeShop(r, true),
    owner_name: r.owner_name,
    owner_email: r.owner_email,
    total_orders: Number(r.total_orders || 0),
    completed_orders: Number(r.completed_orders || 0),
    gmv_completed: Math.round(Number(r.gmv_completed || 0) * 100) / 100,
    active_files: Number(r.active_files || 0),
  }));

  res.json({ shops });
});

app.patch('/api/admin/shops/:shopId', requireAdmin, (req, res) => {
  const shop = db.prepare('SELECT * FROM shops WHERE id = ?').get(req.params.shopId);
  if (!shop) {
    res.status(404).json({ error: 'Shop not found.' });
    return;
  }

  const { account_status, is_open } = req.body || {};
  const nextStatus = ['pending', 'active', 'suspended'].includes(account_status)
    ? account_status
    : shop.account_status;
  let nextIsOpen = is_open !== undefined ? (is_open ? 1 : 0) : shop.is_open;
  if (nextStatus !== 'active') {
    nextIsOpen = 0; // Automatically close storefront when pending or suspended
  }

  db.prepare('UPDATE shops SET account_status = ?, is_open = ? WHERE id = ?').run(
    nextStatus,
    nextIsOpen,
    shop.id
  );

  const updated = db
    .prepare(
      `SELECT s.*, u.owner_name, u.email as owner_email,
              (SELECT COUNT(*) FROM orders o WHERE o.shop_id = s.id) as total_orders,
              (SELECT COUNT(*) FROM orders o WHERE o.shop_id = s.id AND o.order_status = 'completed') as completed_orders,
              (SELECT COALESCE(SUM(o.total_price), 0) FROM orders o WHERE o.shop_id = s.id AND o.order_status = 'completed') as gmv_completed,
              (SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.shop_id = s.id AND oi.file_deleted = 0) as active_files
       FROM shops s
       JOIN users u ON u.id = s.owner_id
       WHERE s.id = ?`
    )
    .get(shop.id);

  io.to(`shop:${shop.id}`).emit('shop:updated', serializeShop(updated, true));
  io.to(`public:${shop.slug}`).emit('shop:updated', serializeShop(updated, false));

  res.json({
    shop: {
      ...serializeShop(updated, true),
      owner_name: updated.owner_name,
      owner_email: updated.owner_email,
      total_orders: Number(updated.total_orders || 0),
      completed_orders: Number(updated.completed_orders || 0),
      gmv_completed: Math.round(Number(updated.gmv_completed || 0) * 100) / 100,
      active_files: Number(updated.active_files || 0),
    },
  });
});

app.delete('/api/admin/shops/:shopId', requireAdmin, (req, res) => {
  const shop = db.prepare('SELECT * FROM shops WHERE id = ?').get(req.params.shopId);
  if (!shop) {
    res.status(404).json({ error: 'Shop not found.' });
    return;
  }

  const owner = db.prepare('SELECT id, role FROM users WHERE id = ?').get(shop.owner_id);
  if (owner && owner.role === 'super_admin') {
    res.status(400).json({ error: 'Cannot delete a Super Admin account.' });
    return;
  }

  // Delete all uploaded files belonging to this shop's orders
  const orders = db.prepare('SELECT id FROM orders WHERE shop_id = ?').all(shop.id);
  for (const o of orders) {
    deleteOrderFiles(o.id);
  }

  // Delete shop & cascade orders/order_items, then delete owner user
  db.prepare('DELETE FROM shops WHERE id = ?').run(shop.id);
  if (owner) {
    db.prepare('DELETE FROM users WHERE id = ?').run(owner.id);
  }

  res.json({ deleted: true, shopId: shop.id });
});

app.get('/api/admin/maintenance', requireAdmin, (_req, res) => {
  res.json(getMaintenanceSnapshot());
});

app.post('/api/admin/maintenance/purge', requireAdmin, (_req, res) => {
  const snapshot = getMaintenanceSnapshot();
  let purgedExpiredCount = 0;
  let purgedOrphanedCount = 0;
  let reclaimedBytes = 0;
  const affectedOrders = new Set();

  for (const item of snapshot.expired_files) {
    const row = db.prepare('SELECT id, order_id, stored_name FROM order_items WHERE id = ?').get(item.item_id);
    if (row) {
      if (row.stored_name && !isStoredFileReferencedElsewhere(row.stored_name, row.id)) {
        safeUnlinkStoredFile(row.stored_name);
      }
      db.prepare('UPDATE order_items SET file_deleted = 1, file_url = NULL WHERE id = ?').run(row.id);
      purgedExpiredCount += 1;
      reclaimedBytes += item.file_size;
      affectedOrders.add(row.order_id);
    }
  }

  // Update parent orders if all their files are now deleted
  for (const orderId of affectedOrders) {
    const remaining = db
      .prepare('SELECT COUNT(*) as cnt FROM order_items WHERE order_id = ? AND file_deleted = 0')
      .get(orderId);
    if (remaining && Number(remaining.cnt) === 0) {
      db.prepare('UPDATE orders SET files_deleted = 1, updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        orderId
      );
    }
    const orderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (orderRow) {
      const serialized = serializeOrder(orderRow);
      io.to(`shop:${orderRow.shop_id}`).emit('order:updated', serialized);
      io.to(`order:${orderId}`).emit('order:updated', toPublicOrder(serialized));
    }
  }

  // Remove orphaned disk files
  for (const orphan of snapshot.orphaned_files) {
    safeUnlinkStoredFile(orphan.stored_name);
    purgedOrphanedCount += 1;
    reclaimedBytes += orphan.file_size;
  }

  res.json({
    purged_expired_count: purgedExpiredCount,
    purged_orphaned_count: purgedOrphanedCount,
    reclaimed_bytes: reclaimedBytes,
    maintenance: getMaintenanceSnapshot(),
  });
});

// Serve built frontend in production
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
      next();
      return;
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

server.listen(PORT, () => {
  console.log(`Qrint server listening on http://localhost:${PORT}`);
});
