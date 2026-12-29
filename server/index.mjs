import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { v4 as uuidv4 } from 'uuid';
import { PDFDocument } from 'pdf-lib';
import {
  closePool,
  ensureUniqueSlug,
  getNextTokenNumber,
  getTodayDateString,
  query,
  runSchemaMigration,
  serializeOrder,
  serializeOrdersBatch,
  serializeShop,
  serializeUser,
  withTransaction,
} from './db.mjs';
import {
  deleteStorageObjects,
  downloadFileBuffer,
  isStorageConfigured,
  listAllStorageObjects,
  uploadFileBuffer,
} from './storage.mjs';
import { DEFAULT_RATES, calculateItemPrice, normalizeRates, parsePageRange } from './pricing.mjs';
import {
  ALLOWED_EXTENSIONS,
  BCRYPT_ROUNDS,
  DUMMY_PASSWORD_HASH,
  INLINE_SAFE_EXTENSIONS,
  buildContentDisposition,
  createHttpError,
  escapeLike,
  isValidEmail,
  isValidSlug,
  isValidUuid,
  normalizeCurrency,
  sanitizeText,
  validatePassword,
  validateUploadedFile,
} from './security.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 3001);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const JWT_ISSUER = 'qrint-api';
const JWT_AUDIENCE = 'qrint-app';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN?.trim() || '24h';
const MAX_UPLOAD_FILES = 15;
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per file
const MAX_TOTAL_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB total per order (protects 512MB RAM hosts)

// Validate required environment variables
if (!process.env.DATABASE_URL?.trim()) {
  console.error('FATAL: DATABASE_URL environment variable is required.');
  process.exit(1);
}

let JWT_SECRET = process.env.JWT_SECRET?.trim() || '';
if (IS_PRODUCTION) {
  if (!JWT_SECRET || JWT_SECRET.length < 32) {
    console.error('FATAL: JWT_SECRET (minimum 32 characters) is required when NODE_ENV=production.');
    process.exit(1);
  }
  if (!isStorageConfigured()) {
    console.error(
      'FATAL: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required when NODE_ENV=production.'
    );
    process.exit(1);
  }
} else if (!JWT_SECRET || JWT_SECRET.length < 16) {
  JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn(
    'WARN: JWT_SECRET is not set (or <16 chars). Using a temporary random secret for local development.'
  );
}

// Parse FRONTEND_URL (supports single origin or comma-separated origins; never allows '*')
const ALLOWED_ORIGINS = (process.env.FRONTEND_URL || (IS_PRODUCTION ? '' : 'http://localhost:5173'))
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter((o) => {
    if (!o) return false;
    if (o === '*') {
      console.error('FATAL: FRONTEND_URL must not contain wildcard "*" when credentials are enabled.');
      process.exit(1);
    }
    try {
      const parsed = new URL(o);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      console.warn(`WARN: Ignoring invalid FRONTEND_URL origin: ${o}`);
      return false;
    }
  });

if (IS_PRODUCTION && ALLOWED_ORIGINS.length === 0) {
  console.warn(
    'WARN: FRONTEND_URL is not set in production. Cross-origin browser requests will be blocked by CORS.'
  );
}

function isOriginAllowed(origin) {
  // Allow non-browser / same-origin requests with no Origin header (health checks, curl)
  if (!origin) return true;
  const normalized = String(origin).trim().replace(/\/+$/, '');
  if (!IS_PRODUCTION && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) {
    return true;
  }
  return ALLOWED_ORIGINS.includes(normalized);
}

const corsOptions = {
  origin(origin, callback) {
    if (isOriginAllowed(origin)) {
      callback(null, true);
      return;
    }
    callback(createHttpError(403, 'Origin not allowed by CORS policy.'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 600,
};

const app = express();
const server = http.createServer(app);
const io = new SocketIOServer(server, {
  maxHttpBufferSize: 10_000, // Clients only emit small tokens/IDs/slugs
  cors: {
    origin(origin, callback) {
      if (isOriginAllowed(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origin not allowed by Socket.io CORS policy.'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  },
});

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security headers (allow cross-origin resource loading so separate static frontend can fetch API blobs)
const connectSources = ["'self'", 'https:', 'wss:', 'blob:'];
if (!IS_PRODUCTION) {
  connectSources.push('http://localhost:3001', 'ws://localhost:3001', 'http://localhost:5173', 'ws://localhost:5173');
}

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: IS_PRODUCTION ? { maxAge: 31_536_000, includeSubDomains: true, preload: true } : false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: connectSources,
        frameSrc: ["'self'", 'blob:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  })
);

app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  next();
});

app.use(cors(corsOptions));

// Prevent caching of API responses containing user/order/admin data
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  next();
});

app.use(express.json({ limit: '100kb' }));

// Rate limiters
const makeRateLimiter = (windowMs, max, message) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: message },
  });

const globalApiLimiter = makeRateLimiter(
  15 * 60 * 1000,
  300,
  'Too many requests. Please slow down and try again shortly.'
);
const authLoginLimiter = makeRateLimiter(
  15 * 60 * 1000,
  15,
  'Too many sign-in attempts. Please wait 15 minutes and try again.'
);
const authSignupLimiter = makeRateLimiter(
  60 * 60 * 1000,
  10,
  'Too many accounts created from this IP. Please try again later.'
);
const passwordChangeLimiter = makeRateLimiter(
  15 * 60 * 1000,
  10,
  'Too many password change attempts. Please try again later.'
);
const orderUploadLimiter = makeRateLimiter(
  15 * 60 * 1000,
  15,
  'Too many print orders submitted recently. Please wait a few minutes and try again.'
);
const publicReadLimiter = makeRateLimiter(
  60 * 1000,
  60,
  'Too many requests. Please wait a moment and try again.'
);
const fileAccessLimiter = makeRateLimiter(
  15 * 60 * 1000,
  120,
  'Too many file requests. Please wait a moment and try again.'
);
const adminLimiter = makeRateLimiter(
  60 * 1000,
  60,
  'Too many admin requests. Please slow down.'
);

app.use('/api', globalApiLimiter);

// Helper to forward async route rejections to Express error middleware
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

// File upload setup (in-memory for stateless cloud hosting + private Supabase Storage)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_UPLOAD_FILES,
    fieldSize: 64 * 1024, // 64 KB for JSON metadata payload
    fields: 5,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(
        createHttpError(
          400,
          `Unsupported file type: ${ext || 'unknown'}. Allowed: PDF, DOCX, DOC, JPG, PNG, WEBP.`
        )
      );
      return;
    }
    cb(null, true);
  },
});

function buildStorageObjectPath(shopId, orderId, ext) {
  const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
  return `orders/${shopId}/${orderId}/${Date.now()}-${uuidv4()}${safeExt}`;
}

function signToken(user, tokenVersion = 1) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role || 'shop_owner',
      tv: Number(tokenVersion || 1),
    },
    JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: JWT_EXPIRES_IN,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    }
  );
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    return jwt.verify(token, JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
  } catch {
    return null;
  }
}

function getAuthPayload(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return verifyToken(token);
}

// Socket.io rooms with per-socket event throttling and strict JWT/format verification
io.on('connection', (socket) => {
  let eventCount = 0;
  let windowStart = Date.now();
  const allowSocketEvent = () => {
    const now = Date.now();
    if (now - windowStart > 10_000) {
      windowStart = now;
      eventCount = 0;
    }
    eventCount += 1;
    return eventCount <= 20;
  };

  socket.on('join:shop-owner', async (token) => {
    if (!allowSocketEvent()) return;
    try {
      const payload = verifyToken(typeof token === 'string' ? token : '');
      if (!payload || !isValidUuid(payload.sub)) return;

      const userRes = await query(
        'SELECT id, role, token_version FROM users WHERE id = $1 LIMIT 1',
        [payload.sub]
      );
      if (userRes.rowCount === 0) return;
      const userRow = userRes.rows[0];
      if (Number(payload.tv || 1) !== Number(userRow.token_version || 1)) return;
      if (userRow.role !== 'shop_owner') return;

      const shopRes = await query('SELECT id FROM shops WHERE owner_id = $1 LIMIT 1', [userRow.id]);
      if (shopRes.rowCount > 0) {
        const shopId = shopRes.rows[0].id;
        socket.join(`shop:${shopId}`);
        socket.emit('joined', { room: `shop:${shopId}` });
      }
    } catch {
      // Invalid token — ignore silently
    }
  });

  socket.on('join:shop-public', (slug) => {
    if (!allowSocketEvent()) return;
    if (typeof slug === 'string') {
      const clean = slug.trim().toLowerCase();
      if (isValidSlug(clean)) {
        socket.join(`public:${clean}`);
      }
    }
  });

  socket.on('join:order', (orderId) => {
    if (!allowSocketEvent()) return;
    if (typeof orderId === 'string' && isValidUuid(orderId)) {
      socket.join(`order:${orderId.trim()}`);
    }
  });
});

async function requireAuth(req, res, next) {
  try {
    const payload = getAuthPayload(req);
    if (!payload || !isValidUuid(payload.sub)) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const userRes = await query(
      'SELECT id, email, owner_name, role, token_version, created_at FROM users WHERE id = $1 LIMIT 1',
      [payload.sub]
    );
    if (userRes.rowCount === 0) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const userRow = userRes.rows[0];
    if (Number(payload.tv || 1) !== Number(userRow.token_version || 1)) {
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    const shopRes = await query('SELECT * FROM shops WHERE owner_id = $1 LIMIT 1', [userRow.id]);
    req.user = serializeUser(userRow);
    req.tokenVersion = Number(userRow.token_version || 1);
    req.shop = shopRes.rows[0] || null;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAdmin(req, res, next) {
  void requireAuth(req, res, (err) => {
    if (err) {
      next(err);
      return;
    }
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

function toPublicOrder(order) {
  if (!order) return null;
  return {
    ...order,
    items: (order.items || []).map(({ file_url: _u, ...rest }) => rest),
  };
}

async function markOrderFilesDeletedTx(orderId, client) {
  const itemsRes = await query(
    `SELECT id, stored_name
     FROM order_items
     WHERE order_id = $1 AND file_deleted = FALSE`,
    [orderId],
    client
  );

  const pathsToDelete = [];
  for (const item of itemsRes.rows) {
    await query('UPDATE order_items SET file_deleted = TRUE, file_url = NULL WHERE id = $1', [item.id], client);
    if (item.stored_name) {
      const refRes = await query(
        'SELECT 1 FROM order_items WHERE stored_name = $1 AND file_deleted = FALSE LIMIT 1',
        [item.stored_name],
        client
      );
      if (refRes.rowCount === 0) {
        pathsToDelete.push(item.stored_name);
      }
    }
  }

  await query('UPDATE orders SET files_deleted = TRUE, updated_at = NOW() WHERE id = $1', [orderId], client);

  return {
    deletedCount: itemsRes.rowCount,
    pathsToDelete,
  };
}

async function runAutoCleanup24h() {
  if (!isStorageConfigured()) return 0;

  try {
    const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const staleRes = await query(
      `SELECT id, shop_id FROM orders
       WHERE files_deleted = FALSE
         AND (
           created_at <= $1
           OR (order_status IN ('completed', 'cancelled') AND updated_at <= $1)
         )`,
      [cutoffIso]
    );

    let cleanedOrders = 0;
    for (const o of staleRes.rows) {
      const { pathsToDelete } = await withTransaction((client) => markOrderFilesDeletedTx(o.id, client));
      if (pathsToDelete.length > 0) {
        try {
          await deleteStorageObjects(pathsToDelete);
        } catch (storageErr) {
          console.error(`Auto-cleanup storage delete error for order ${o.id}:`, storageErr.message);
        }
      }
      cleanedOrders += 1;

      const updatedRes = await query('SELECT * FROM orders WHERE id = $1 LIMIT 1', [o.id]);
      if (updatedRes.rowCount > 0) {
        const updated = await serializeOrder(updatedRes.rows[0]);
        io.to(`shop:${o.shop_id}`).emit('order:updated', updated);
        io.to(`order:${o.id}`).emit('order:updated', toPublicOrder(updated));
      }
    }
    return cleanedOrders;
  } catch (err) {
    console.error('Auto-cleanup job failed:', err.message);
    return 0;
  }
}

async function getMaintenanceSnapshot() {
  const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const expiredRes = await query(
    `SELECT oi.id, oi.order_id, oi.file_name, oi.stored_name, oi.file_type, oi.file_size,
            o.token_number, o.customer_name, o.order_status, o.created_at,
            s.id AS shop_id, s.shop_name, s.slug AS shop_slug
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN shops s ON s.id = o.shop_id
     WHERE oi.file_deleted = FALSE
       AND o.created_at <= $1
     ORDER BY o.created_at ASC`,
    [cutoffIso]
  );

  const activeRefsRes = await query(
    'SELECT stored_name, file_size FROM order_items WHERE file_deleted = FALSE AND stored_name IS NOT NULL'
  );
  const referencedSet = new Set(activeRefsRes.rows.map((r) => r.stored_name));

  let storageObjects = [];
  const storageAvailable = isStorageConfigured();
  let storageObjectMap = new Map();

  if (storageAvailable) {
    storageObjects = await listAllStorageObjects('');
    storageObjectMap = new Map(storageObjects.map((obj) => [obj.stored_name, obj]));
  }

  const expiredFiles = expiredRes.rows.map((r) => {
    const bucketObj = r.stored_name ? storageObjectMap.get(r.stored_name) : null;
    const ageHours = Math.max(
      24,
      Math.floor((Date.now() - new Date(r.created_at).getTime()) / 3_600_000)
    );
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
      file_size: Number(bucketObj?.file_size ?? r.file_size ?? 0),
      exists_on_disk: Boolean(bucketObj),
      created_at: new Date(r.created_at).toISOString(),
      age_hours: ageHours,
    };
  });

  const orphanedFiles = [];
  let activeStorageBytes = 0;
  let activeFilesCount = 0;

  if (storageAvailable) {
    for (const obj of storageObjects) {
      if (referencedSet.has(obj.stored_name)) {
        activeStorageBytes += obj.file_size;
        activeFilesCount += 1;
      } else {
        const modMs = new Date(obj.modified_at).getTime();
        orphanedFiles.push({
          stored_name: obj.stored_name,
          file_size: obj.file_size,
          modified_at: obj.modified_at,
          age_hours: Math.max(0, Math.floor((Date.now() - modMs) / 3_600_000)),
        });
      }
    }
  } else {
    activeFilesCount = activeRefsRes.rowCount;
    activeStorageBytes = activeRefsRes.rows.reduce((sum, r) => sum + Number(r.file_size || 0), 0);
  }

  const expiredBytes = expiredFiles.reduce((sum, f) => sum + f.file_size, 0);
  const orphanedBytes = orphanedFiles.reduce((sum, f) => sum + f.file_size, 0);

  return {
    expired_files: expiredFiles,
    orphaned_files: orphanedFiles,
    summary: {
      active_files_count: activeFilesCount,
      active_storage_bytes: activeStorageBytes,
      expired_files_count: expiredFiles.length,
      expired_storage_bytes: expiredBytes,
      orphaned_files_count: orphanedFiles.length,
      orphaned_storage_bytes: orphanedBytes,
      reclaimable_bytes: expiredBytes + orphanedBytes,
    },
  };
}

async function detectPageCountFromBuffer(buffer, ext, clientPageCount) {
  const fallback = Math.max(1, Math.min(5000, Math.floor(Number(clientPageCount) || 1)));

  if (ext === '.pdf') {
    try {
      const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
      const count = doc.getPageCount();
      if (count > 0) return Math.min(5000, count);
    } catch {
      return fallback;
    }
  }

  if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    return 1;
  }

  return fallback;
}

// -------------------- Health & Featured Shop --------------------
app.get(
  '/api/health',
  asyncHandler(async (_req, res) => {
    await query('SELECT 1');
    res.json({
      ok: true,
      service: 'qrint',
      timestamp: new Date().toISOString(),
    });
  })
);

app.get(
  '/api/public/featured-shop',
  publicReadLimiter,
  asyncHandler(async (_req, res) => {
    const shopRes = await query(
      `SELECT * FROM shops
       WHERE account_status = 'active' AND is_open = TRUE
       ORDER BY created_at ASC
       LIMIT 1`
    );
    res.json({ shop: serializeShop(shopRes.rows[0] || null, false) });
  })
);

// -------------------- Auth Routes --------------------
app.post(
  '/api/auth/signup',
  authSignupLimiter,
  asyncHandler(async (req, res) => {
    const { email, password, owner_name, shop_name, location, slug } = req.body || {};
    const cleanEmail = sanitizeText(email, 254).toLowerCase();
    const cleanPassword = typeof password === 'string' ? password : '';
    const cleanOwner = sanitizeText(owner_name, 80);
    const cleanShop = sanitizeText(shop_name, 100);
    const cleanLocation = sanitizeText(location, 180);

    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const pwCheck = validatePassword(cleanPassword, { minLength: 8 });
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.error });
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

    const exists = await query('SELECT id FROM users WHERE email = $1 LIMIT 1', [cleanEmail]);
    if (exists.rowCount > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const userId = uuidv4();
    const shopId = uuidv4();
    const hash = await bcrypt.hash(cleanPassword, BCRYPT_ROUNDS);
    const initialAccountStatus = process.env.REQUIRE_SHOP_APPROVAL === 'true' ? 'pending' : 'active';
    const initialIsOpen = initialAccountStatus === 'active';

    const { userRow, shopRow } = await withTransaction(async (client) => {
      const uniqueSlug = await ensureUniqueSlug(sanitizeText(slug, 60) || cleanShop, null, client);

      const uRes = await query(
        `INSERT INTO users (id, email, password_hash, owner_name, role, token_version)
         VALUES ($1, $2, $3, $4, 'shop_owner', 1)
         RETURNING id, email, owner_name, role, token_version, created_at`,
        [userId, cleanEmail, hash, cleanOwner],
        client
      );

      const sRes = await query(
        `INSERT INTO shops (id, owner_id, shop_name, slug, location, contact_email, is_open, account_status, currency, rates)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '₹', $9::jsonb)
         RETURNING *`,
        [
          shopId,
          userId,
          cleanShop,
          uniqueSlug,
          cleanLocation,
          cleanEmail,
          initialIsOpen,
          initialAccountStatus,
          JSON.stringify(DEFAULT_RATES),
        ],
        client
      );

      return { userRow: uRes.rows[0], shopRow: sRes.rows[0] };
    });

    const user = serializeUser(userRow);
    const token = signToken(user, userRow.token_version);

    res.status(201).json({
      token,
      user,
      shop: serializeShop(shopRow, true),
    });
  })
);

app.post(
  '/api/auth/login',
  authLoginLimiter,
  asyncHandler(async (req, res) => {
    const { email, password } = req.body || {};
    const cleanEmail = sanitizeText(email, 254).toLowerCase();
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!cleanEmail || !cleanPassword || Buffer.byteLength(cleanPassword, 'utf8') > 72) {
      await bcrypt.compare('invalid', DUMMY_PASSWORD_HASH);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const userRes = await query('SELECT * FROM users WHERE email = $1 LIMIT 1', [cleanEmail]);
    const userRow = userRes.rows[0];
    const hashToCompare = userRow ? userRow.password_hash : DUMMY_PASSWORD_HASH;
    const match = await bcrypt.compare(cleanPassword, hashToCompare);

    if (!userRow || !match) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const shopRes = await query('SELECT * FROM shops WHERE owner_id = $1 LIMIT 1', [userRow.id]);
    const user = serializeUser(userRow);
    const token = signToken(user, userRow.token_version);

    res.json({
      token,
      user,
      shop: serializeShop(shopRes.rows[0] || null, true),
    });
  })
);

app.post(
  '/api/auth/change-password',
  passwordChangeLimiter,
  requireAuth,
  asyncHandler(async (req, res) => {
    const { current_password, new_password } = req.body || {};
    const currentPw = typeof current_password === 'string' ? current_password : '';
    const newPw = typeof new_password === 'string' ? new_password : '';

    if (!currentPw || Buffer.byteLength(currentPw, 'utf8') > 72) {
      res.status(400).json({ error: 'Current password is required.' });
      return;
    }

    const minLength = req.user.role === 'super_admin' ? 12 : 8;
    const pwCheck = validatePassword(newPw, { minLength });
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.error });
      return;
    }

    const userRes = await query('SELECT password_hash FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
    if (userRes.rowCount === 0) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const match = await bcrypt.compare(currentPw, userRes.rows[0].password_hash);
    if (!match) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const nextHash = await bcrypt.hash(newPw, BCRYPT_ROUNDS);
    const updatedRes = await query(
      `UPDATE users
       SET password_hash = $1, token_version = token_version + 1
       WHERE id = $2
       RETURNING token_version`,
      [nextHash, req.user.id]
    );

    const nextVersion = Number(updatedRes.rows[0]?.token_version || 2);
    const token = signToken(req.user, nextVersion);

    res.json({ ok: true, token });
  })
);

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({
    user: req.user,
    shop: serializeShop(req.shop, true),
  });
});

// -------------------- Shop Owner Profile & Pricing --------------------
app.put(
  '/api/shop',
  requireAuth,
  requireActiveShop,
  asyncHandler(async (req, res) => {
    const { shop_name, owner_name, location, contact_email, slug, is_open, currency } = req.body || {};
    const current = req.shop;

    const nextShopName = shop_name !== undefined ? sanitizeText(shop_name, 100) : current.shop_name;
    if (!nextShopName) {
      res.status(400).json({ error: 'Shop name cannot be empty.' });
      return;
    }

    const nextOwnerName = owner_name !== undefined ? sanitizeText(owner_name, 80) : null;
    const nextLocation = location !== undefined ? sanitizeText(location, 180) : current.location;
    const nextContact =
      contact_email !== undefined ? sanitizeText(contact_email, 254).toLowerCase() : current.contact_email;
    if (!isValidEmail(nextContact)) {
      res.status(400).json({ error: 'Please enter a valid contact email address.' });
      return;
    }
    const nextIsOpen = is_open !== undefined ? Boolean(is_open) : Boolean(current.is_open);
    const nextCurrency = currency !== undefined ? normalizeCurrency(currency, current.currency) : current.currency;

    const { updatedShop, updatedUser } = await withTransaction(async (client) => {
      const requestedSlug = slug !== undefined ? sanitizeText(slug, 60) : '';
      const nextSlug =
        requestedSlug && requestedSlug !== current.slug
          ? await ensureUniqueSlug(requestedSlug, current.id, client)
          : current.slug;

      if (nextOwnerName) {
        await query('UPDATE users SET owner_name = $1 WHERE id = $2', [nextOwnerName, req.user.id], client);
      }

      const sRes = await query(
        `UPDATE shops
         SET shop_name = $1, slug = $2, location = $3, contact_email = $4, is_open = $5, currency = $6
         WHERE id = $7
         RETURNING *`,
        [nextShopName, nextSlug, nextLocation, nextContact, nextIsOpen, nextCurrency, current.id],
        client
      );

      const uRes = await query(
        'SELECT id, email, owner_name, role, created_at FROM users WHERE id = $1 LIMIT 1',
        [req.user.id],
        client
      );

      return { updatedShop: sRes.rows[0], updatedUser: serializeUser(uRes.rows[0]) };
    });

    const publicShop = serializeShop(updatedShop, false);
    io.to(`shop:${current.id}`).emit('shop:updated', serializeShop(updatedShop, true));
    io.to(`public:${current.slug}`).emit('shop:updated', publicShop);
    if (updatedShop.slug !== current.slug) {
      io.to(`public:${updatedShop.slug}`).emit('shop:updated', publicShop);
    }

    res.json({
      user: updatedUser,
      shop: serializeShop(updatedShop, true),
    });
  })
);

app.put(
  '/api/shop/rates',
  requireAuth,
  requireActiveShop,
  asyncHandler(async (req, res) => {
    const current = req.shop;
    const nextRates = normalizeRates(req.body?.rates ?? req.body);
    const nextCurrency =
      req.body?.currency !== undefined ? normalizeCurrency(req.body.currency, current.currency) : current.currency;

    const updatedRes = await query(
      `UPDATE shops SET rates = $1::jsonb, currency = $2 WHERE id = $3 RETURNING *`,
      [JSON.stringify(nextRates), nextCurrency, current.id]
    );

    const updatedShop = updatedRes.rows[0];
    io.to(`shop:${current.id}`).emit('shop:updated', serializeShop(updatedShop, true));
    io.to(`public:${current.slug}`).emit('shop:updated', serializeShop(updatedShop, false));

    res.json({ shop: serializeShop(updatedShop, true) });
  })
);

// -------------------- Owner Order Management --------------------
app.get(
  '/api/orders',
  requireAuth,
  asyncHandler(async (req, res) => {
    const shop = req.shop;
    if (!shop) {
      res.status(404).json({ error: 'Shop not found.' });
      return;
    }

    const statusFilter = String(req.query.status || '').trim();
    const orderRes = ['pending', 'printing', 'completed', 'cancelled'].includes(statusFilter)
      ? await query(
          'SELECT * FROM orders WHERE shop_id = $1 AND order_status = $2 ORDER BY created_at DESC LIMIT 500',
          [shop.id, statusFilter]
        )
      : await query('SELECT * FROM orders WHERE shop_id = $1 ORDER BY created_at DESC LIMIT 500', [
          shop.id,
        ]);

    const orders = await serializeOrdersBatch(orderRes.rows);
    res.json({ orders });
  })
);

app.patch(
  '/api/orders/:orderId',
  requireAuth,
  requireActiveShop,
  asyncHandler(async (req, res) => {
    if (!isValidUuid(req.params.orderId)) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }

    const orderRes = await query('SELECT * FROM orders WHERE id = $1 AND shop_id = $2 LIMIT 1', [
      req.params.orderId,
      req.shop.id,
    ]);
    if (orderRes.rowCount === 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const order = orderRes.rows[0];
    const { order_status, payment_status } = req.body || {};
    const nextOrderStatus = ['pending', 'printing', 'completed', 'cancelled'].includes(order_status)
      ? order_status
      : order.order_status;
    const nextPaymentStatus = ['unpaid', 'paid'].includes(payment_status)
      ? payment_status
      : order.payment_status;

    const updatedRes = await query(
      `UPDATE orders
       SET order_status = $1, payment_status = $2, updated_at = NOW()
       WHERE id = $3 AND shop_id = $4
       RETURNING *`,
      [nextOrderStatus, nextPaymentStatus, order.id, req.shop.id]
    );

    const updated = await serializeOrder(updatedRes.rows[0]);
    io.to(`shop:${req.shop.id}`).emit('order:updated', updated);
    io.to(`order:${order.id}`).emit('order:updated', toPublicOrder(updated));

    res.json({ order: updated });
  })
);

app.delete(
  '/api/orders/:orderId/files',
  requireAuth,
  requireActiveShop,
  asyncHandler(async (req, res) => {
    if (!isValidUuid(req.params.orderId)) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }

    const orderRes = await query('SELECT id FROM orders WHERE id = $1 AND shop_id = $2 LIMIT 1', [
      req.params.orderId,
      req.shop.id,
    ]);
    if (orderRes.rowCount === 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const orderId = orderRes.rows[0].id;
    const { deletedCount, pathsToDelete } = await withTransaction((client) =>
      markOrderFilesDeletedTx(orderId, client)
    );

    if (pathsToDelete.length > 0) {
      await deleteStorageObjects(pathsToDelete);
    }

    const updatedRes = await query('SELECT * FROM orders WHERE id = $1 LIMIT 1', [orderId]);
    const updated = await serializeOrder(updatedRes.rows[0]);

    io.to(`shop:${req.shop.id}`).emit('order:updated', updated);
    io.to(`order:${orderId}`).emit('order:updated', toPublicOrder(updated));

    res.json({ order: updated, deletedCount });
  })
);

app.post(
  '/api/orders/cleanup',
  requireAuth,
  requireActiveShop,
  asyncHandler(async (req, res) => {
    const targetRes = await query(
      `SELECT id FROM orders
       WHERE shop_id = $1
         AND files_deleted = FALSE
         AND order_status IN ('completed', 'cancelled')`,
      [req.shop.id]
    );

    let cleanedOrders = 0;
    const allPaths = [];

    await withTransaction(async (client) => {
      for (const o of targetRes.rows) {
        const { pathsToDelete } = await markOrderFilesDeletedTx(o.id, client);
        allPaths.push(...pathsToDelete);
        cleanedOrders += 1;
      }
    });

    if (allPaths.length > 0) {
      await deleteStorageObjects(allPaths);
    }

    if (targetRes.rowCount > 0) {
      const updatedRows = await query('SELECT * FROM orders WHERE id = ANY($1::text[])', [
        targetRes.rows.map((r) => r.id),
      ]);
      const serialized = await serializeOrdersBatch(updatedRows.rows);
      for (const order of serialized) {
        io.to(`shop:${req.shop.id}`).emit('order:updated', order);
        io.to(`order:${order.id}`).emit('order:updated', toPublicOrder(order));
      }
    }

    res.json({ cleanedOrders });
  })
);

// -------------------- Authenticated File Preview / Download --------------------
app.get(
  '/api/files/:itemId',
  fileAccessLimiter,
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!isValidUuid(req.params.itemId)) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }

    const fileRes = await query(
      `SELECT oi.*, o.shop_id
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE oi.id = $1 AND o.shop_id = $2
       LIMIT 1`,
      [req.params.itemId, req.shop?.id]
    );

    if (fileRes.rowCount === 0) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const row = fileRes.rows[0];
    if (row.file_deleted || !row.stored_name) {
      res.status(410).json({ error: 'This file was permanently deleted for customer privacy.' });
      return;
    }

    let buffer;
    try {
      buffer = await downloadFileBuffer(row.stored_name);
    } catch (err) {
      if (err.code === 'STORAGE_NOT_FOUND') {
        res.status(404).json({ error: 'File is no longer available in storage.' });
        return;
      }
      throw err;
    }

    // Re-validate stored file MIME type strictly from extension allowlist (never serve HTML/SVG inline)
    const ext = path.extname(row.stored_name || row.file_name || '').toLowerCase();
    const isInlineAllowed = INLINE_SAFE_EXTENSIONS.has(ext);
    const forceDownload = req.query.download === '1' || !isInlineAllowed;
    const safeMimeMap = {
      '.pdf': 'application/pdf',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
    const contentType = safeMimeMap[ext] || 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      buildContentDisposition(row.file_name || 'document', forceDownload ? 'attachment' : 'inline')
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  })
);

// -------------------- Public Customer Flow --------------------
app.get(
  '/api/public/shops/:slug',
  publicReadLimiter,
  asyncHandler(async (req, res) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!isValidSlug(slug)) {
      res.status(404).json({ error: 'Print shop not found.' });
      return;
    }
    const shopRes = await query('SELECT * FROM shops WHERE slug = $1 LIMIT 1', [slug]);
    if (shopRes.rowCount === 0) {
      res.status(404).json({ error: 'Print shop not found.' });
      return;
    }
    res.json({ shop: serializeShop(shopRes.rows[0], false) });
  })
);

app.post(
  '/api/public/shops/:slug/orders',
  orderUploadLimiter,
  (req, res, next) => {
    upload.array('files', MAX_UPLOAD_FILES)(req, res, (err) => {
      if (err) {
        const message =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Each file must be 25 MB or smaller.'
            : err.code === 'LIMIT_FILE_COUNT'
              ? `Maximum ${MAX_UPLOAD_FILES} files per order.`
              : err.expose
                ? err.message
                : 'File upload failed.';
        res.status(400).json({ error: message });
        return;
      }
      next();
    });
  },
  asyncHandler(async (req, res) => {
    const uploadedFiles = req.files || [];
    const uploadedObjectPaths = [];

    try {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      if (!isValidSlug(slug)) {
        res.status(404).json({ error: 'Print shop not found.' });
        return;
      }

      const shopRes = await query('SELECT * FROM shops WHERE slug = $1 LIMIT 1', [slug]);
      if (shopRes.rowCount === 0) {
        res.status(404).json({ error: 'Print shop not found.' });
        return;
      }
      const shop = shopRes.rows[0];

      if (shop.account_status !== 'active') {
        res.status(403).json({ error: 'This shop is currently unavailable on Qrint.' });
        return;
      }
      if (!shop.is_open) {
        res.status(403).json({ error: 'This shop is currently closed and not accepting new orders.' });
        return;
      }
      if (uploadedFiles.length === 0) {
        res.status(400).json({ error: 'Please upload at least one file to print.' });
        return;
      }

      const totalUploadBytes = uploadedFiles.reduce((sum, f) => sum + Number(f.size || 0), 0);
      if (totalUploadBytes > MAX_TOTAL_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Combined upload size exceeds the 50 MB limit per order.' });
        return;
      }

      let payload;
      try {
        payload = JSON.parse(typeof req.body?.payload === 'string' ? req.body.payload : '{}');
      } catch {
        res.status(400).json({ error: 'Invalid order payload.' });
        return;
      }

      const customerName = sanitizeText(payload?.customer_name, 80);
      if (!customerName) {
        res.status(400).json({ error: 'Customer name or nickname is required.' });
        return;
      }
      const customerPin = String(payload?.customer_pin || '').trim().replace(/\D/g, '').slice(0, 6);
      const customerNote = sanitizeText(payload?.customer_note, 500);
      const specsList = Array.isArray(payload?.items) ? payload.items.slice(0, MAX_UPLOAD_FILES) : [];
      const rates = normalizeRates(shop.rates);
      const orderId = uuidv4();

      // Validate all files (extension + magic bytes) & compute pricing before uploading to Supabase Storage
      const preparedItems = [];
      for (let i = 0; i < uploadedFiles.length; i++) {
        const file = uploadedFiles[i];
        const validation = validateUploadedFile(file.buffer, file.originalname);
        if (!validation.valid) {
          res.status(400).json({ error: validation.error });
          return;
        }

        const rawSpec = specsList[i] || specsList[0] || {};
        const pageCount = await detectPageCountFromBuffer(file.buffer, validation.ext, rawSpec.page_count);

        const rangeCheck = parsePageRange(rawSpec.page_range, pageCount);
        if (!rangeCheck.valid) {
          res.status(400).json({
            error: `Invalid page range for "${validation.safeName}": ${rangeCheck.error}`,
          });
          return;
        }

        const calc = calculateItemPrice(rates, {
          ...rawSpec,
          page_count: pageCount,
        });

        preparedItems.push({
          id: uuidv4(),
          position: i,
          file_name: validation.safeName,
          file_type: validation.mimeType,
          file_size: file.size,
          buffer: file.buffer,
          stored_name: buildStorageObjectPath(shop.id, orderId, validation.ext),
          ...calc,
        });
      }

      // Upload files to private Supabase Storage bucket
      for (const item of preparedItems) {
        const uploadedPath = await uploadFileBuffer(item.stored_name, item.buffer, item.file_type);
        uploadedObjectPaths.push(uploadedPath);
        item.stored_name = uploadedPath;
      }

      const totalPrice =
        Math.round(preparedItems.reduce((sum, it) => sum + it.item_price, 0) * 100) / 100;
      const orderDate = getTodayDateString();

      // Commit order and items atomically with advisory lock on daily token sequence
      const { orderRow, itemRows } = await withTransaction(async (client) => {
        const tokenNumber = await getNextTokenNumber(shop.id, orderDate, client);

        const oRes = await query(
          `INSERT INTO orders (
            id, token_number, order_date, shop_id, customer_name, customer_pin, customer_note,
            total_price, payment_status, order_status, files_deleted
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'unpaid', 'pending', FALSE)
          RETURNING *`,
          [orderId, tokenNumber, orderDate, shop.id, customerName, customerPin, customerNote, totalPrice],
          client
        );

        const insertedItems = [];
        for (const item of preparedItems) {
          const iRes = await query(
            `INSERT INTO order_items (
              id, order_id, position, file_name, stored_name, file_url, file_type, file_size,
              page_count, effective_pages, copies, color_mode, sides, flip_edge,
              orientation, paper_size, page_range, item_price, file_deleted
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, FALSE)
            RETURNING *`,
            [
              item.id,
              orderId,
              item.position,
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
              item.item_price,
            ],
            client
          );
          insertedItems.push(iRes.rows[0]);
        }

        return { orderRow: oRes.rows[0], itemRows: insertedItems };
      });

      const fullOrder = await serializeOrder(orderRow, itemRows);
      io.to(`shop:${shop.id}`).emit('order:created', fullOrder);

      res.status(201).json({
        order: {
          ...toPublicOrder(fullOrder),
          shop: serializeShop(shop, false),
        },
      });
    } catch (err) {
      if (uploadedObjectPaths.length > 0) {
        try {
          await deleteStorageObjects(uploadedObjectPaths);
        } catch (cleanupErr) {
          console.error('Failed to roll back uploaded Supabase files:', cleanupErr.message);
        }
      }
      throw err;
    }
  })
);

app.get(
  '/api/public/orders/:orderId',
  publicReadLimiter,
  asyncHandler(async (req, res) => {
    if (!isValidUuid(req.params.orderId)) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const orderRes = await query('SELECT * FROM orders WHERE id = $1 LIMIT 1', [req.params.orderId]);
    if (orderRes.rowCount === 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const orderRow = orderRes.rows[0];
    const shopRes = await query('SELECT * FROM shops WHERE id = $1 LIMIT 1', [orderRow.shop_id]);
    const serialized = await serializeOrder(orderRow);

    res.json({
      order: {
        ...toPublicOrder(serialized),
        shop: serializeShop(shopRes.rows[0] || null, false),
      },
    });
  })
);

// -------------------- Super Admin Routes (RBAC: super_admin) --------------------
app.use('/api/admin', adminLimiter);

app.get(
  '/api/admin/overview',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const todayStr = getTodayDateString();

    const shopCountsRes = await query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE account_status = 'active')::int AS active,
         COUNT(*) FILTER (WHERE account_status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE account_status = 'suspended')::int AS suspended
       FROM shops`
    );

    const orderCountsRes = await query(
      `SELECT
         COUNT(*)::int AS all_time,
         COUNT(*) FILTER (WHERE order_date = $1)::int AS today,
         COALESCE(SUM(total_price) FILTER (WHERE order_status = 'completed'), 0) AS gmv_completed
       FROM orders`,
      [todayStr]
    );

    const pagesRes = await query(
      `SELECT COALESCE(SUM(oi.effective_pages * oi.copies), 0)::bigint AS total_pages
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.order_status = 'completed'`
    );

    const maintenance = await getMaintenanceSnapshot();

    const recentShopsRes = await query(
      `SELECT s.*, u.owner_name, u.email AS owner_email,
              (SELECT COUNT(*)::int FROM orders o WHERE o.shop_id = s.id) AS total_orders
       FROM shops s
       JOIN users u ON u.id = s.owner_id
       ORDER BY s.created_at DESC
       LIMIT 5`
    );

    const recentOrdersRes = await query(
      `SELECT o.*, s.shop_name, s.currency
       FROM orders o
       JOIN shops s ON s.id = o.shop_id
       ORDER BY o.created_at DESC
       LIMIT 6`
    );

    const shopCounts = shopCountsRes.rows[0];
    const orderCounts = orderCountsRes.rows[0];

    res.json({
      kpis: {
        total_shops: Number(shopCounts.total || 0),
        active_shops: Number(shopCounts.active || 0),
        pending_shops: Number(shopCounts.pending || 0),
        suspended_shops: Number(shopCounts.suspended || 0),
        orders_today: Number(orderCounts.today || 0),
        orders_all_time: Number(orderCounts.all_time || 0),
        pages_printed: Number(pagesRes.rows[0]?.total_pages || 0),
        platform_gmv: Math.round(Number(orderCounts.gmv_completed || 0) * 100) / 100,
        ...maintenance.summary,
      },
      recent_shops: recentShopsRes.rows.map((r) => ({
        ...serializeShop(r, true),
        owner_name: r.owner_name,
        owner_email: r.owner_email,
        total_orders: Number(r.total_orders || 0),
      })),
      recent_orders: recentOrdersRes.rows.map((r) => ({
        id: r.id,
        token_label: `#Q-${r.token_number}`,
        shop_name: r.shop_name,
        currency: r.currency || '₹',
        customer_name: r.customer_name,
        total_price: Number(r.total_price || 0),
        order_status: r.order_status,
        payment_status: r.payment_status,
        created_at: new Date(r.created_at).toISOString(),
      })),
    });
  })
);

app.get(
  '/api/admin/shops',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const statusFilter = String(req.query.status || '').trim();
    const search = sanitizeText(req.query.search, 100);
    const conditions = [];
    const params = [];

    if (['pending', 'active', 'suspended'].includes(statusFilter)) {
      params.push(statusFilter);
      conditions.push(`s.account_status = $${params.length}`);
    }
    if (search) {
      params.push(`%${escapeLike(search)}%`);
      const idx = params.length;
      conditions.push(
        `(s.shop_name ILIKE $${idx} ESCAPE '\\' OR u.owner_name ILIKE $${idx} ESCAPE '\\' OR u.email ILIKE $${idx} ESCAPE '\\' OR s.location ILIKE $${idx} ESCAPE '\\' OR s.slug ILIKE $${idx} ESCAPE '\\')`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const shopsRes = await query(
      `SELECT s.*, u.owner_name, u.email AS owner_email,
              (SELECT COUNT(*)::int FROM orders o WHERE o.shop_id = s.id) AS total_orders,
              (SELECT COUNT(*)::int FROM orders o WHERE o.shop_id = s.id AND o.order_status = 'completed') AS completed_orders,
              (SELECT COALESCE(SUM(o.total_price), 0) FROM orders o WHERE o.shop_id = s.id AND o.order_status = 'completed') AS gmv_completed,
              (SELECT COUNT(*)::int FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.shop_id = s.id AND oi.file_deleted = FALSE) AS active_files
       FROM shops s
       JOIN users u ON u.id = s.owner_id
       ${whereClause}
       ORDER BY s.created_at DESC
       LIMIT 500`,
      params
    );

    const shops = shopsRes.rows.map((r) => ({
      ...serializeShop(r, true),
      owner_name: r.owner_name,
      owner_email: r.owner_email,
      total_orders: Number(r.total_orders || 0),
      completed_orders: Number(r.completed_orders || 0),
      gmv_completed: Math.round(Number(r.gmv_completed || 0) * 100) / 100,
      active_files: Number(r.active_files || 0),
    }));

    res.json({ shops });
  })
);

app.patch(
  '/api/admin/shops/:shopId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidUuid(req.params.shopId)) {
      res.status(400).json({ error: 'Invalid shop ID.' });
      return;
    }

    const shopRes = await query('SELECT * FROM shops WHERE id = $1 LIMIT 1', [req.params.shopId]);
    if (shopRes.rowCount === 0) {
      res.status(404).json({ error: 'Shop not found.' });
      return;
    }

    const shop = shopRes.rows[0];
    const { account_status, is_open } = req.body || {};
    const nextStatus = ['pending', 'active', 'suspended'].includes(account_status)
      ? account_status
      : shop.account_status;
    let nextIsOpen = is_open !== undefined ? Boolean(is_open) : Boolean(shop.is_open);
    if (nextStatus !== 'active') {
      nextIsOpen = false;
    }

    await query('UPDATE shops SET account_status = $1, is_open = $2 WHERE id = $3', [
      nextStatus,
      nextIsOpen,
      shop.id,
    ]);

    const updatedRes = await query(
      `SELECT s.*, u.owner_name, u.email AS owner_email,
              (SELECT COUNT(*)::int FROM orders o WHERE o.shop_id = s.id) AS total_orders,
              (SELECT COUNT(*)::int FROM orders o WHERE o.shop_id = s.id AND o.order_status = 'completed') AS completed_orders,
              (SELECT COALESCE(SUM(o.total_price), 0) FROM orders o WHERE o.shop_id = s.id AND o.order_status = 'completed') AS gmv_completed,
              (SELECT COUNT(*)::int FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.shop_id = s.id AND oi.file_deleted = FALSE) AS active_files
       FROM shops s
       JOIN users u ON u.id = s.owner_id
       WHERE s.id = $1`,
      [shop.id]
    );

    const updated = updatedRes.rows[0];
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
  })
);

app.delete(
  '/api/admin/shops/:shopId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidUuid(req.params.shopId)) {
      res.status(400).json({ error: 'Invalid shop ID.' });
      return;
    }

    const { shopId, pathsToDelete } = await withTransaction(async (client) => {
      const shopRes = await query('SELECT * FROM shops WHERE id = $1 LIMIT 1', [req.params.shopId], client);
      if (shopRes.rowCount === 0) {
        throw createHttpError(404, 'Shop not found.');
      }
      const shop = shopRes.rows[0];

      const ownerRes = await query('SELECT id, role FROM users WHERE id = $1 LIMIT 1', [shop.owner_id], client);
      const owner = ownerRes.rows[0];
      if (owner && owner.role === 'super_admin') {
        throw createHttpError(400, 'Cannot delete a Super Admin account.');
      }

      const filesRes = await query(
        `SELECT DISTINCT oi.stored_name
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.shop_id = $1 AND oi.file_deleted = FALSE AND oi.stored_name IS NOT NULL`,
        [shop.id],
        client
      );
      const keys = filesRes.rows.map((r) => r.stored_name);

      await query('DELETE FROM shops WHERE id = $1', [shop.id], client);
      if (owner) {
        await query('DELETE FROM users WHERE id = $1', [owner.id], client);
      }

      return { shopId: shop.id, pathsToDelete: keys };
    });

    if (pathsToDelete.length > 0 && isStorageConfigured()) {
      try {
        await deleteStorageObjects(pathsToDelete);
      } catch (storageErr) {
        console.error(`Failed to delete storage objects for removed shop ${shopId}:`, storageErr.message);
      }
    }

    res.json({ deleted: true, shopId });
  })
);

app.get(
  '/api/admin/maintenance',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const snapshot = await getMaintenanceSnapshot();
    res.json(snapshot);
  })
);

app.post(
  '/api/admin/maintenance/purge',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const snapshot = await getMaintenanceSnapshot();
    const expiredItemIds = snapshot.expired_files.map((f) => f.item_id);
    const affectedOrderIds = [...new Set(snapshot.expired_files.map((f) => f.order_id))];
    const pathsToDelete = new Set(snapshot.orphaned_files.map((o) => o.stored_name));

    let purgedExpiredCount = 0;
    let reclaimedBytes = snapshot.orphaned_files.reduce((sum, o) => sum + o.file_size, 0);

    await withTransaction(async (client) => {
      if (expiredItemIds.length > 0) {
        const itemsRes = await query(
          'SELECT id, stored_name, file_size FROM order_items WHERE id = ANY($1::text[]) AND file_deleted = FALSE',
          [expiredItemIds],
          client
        );

        for (const item of itemsRes.rows) {
          await query(
            'UPDATE order_items SET file_deleted = TRUE, file_url = NULL WHERE id = $1',
            [item.id],
            client
          );
          if (item.stored_name) {
            const refRes = await query(
              'SELECT 1 FROM order_items WHERE stored_name = $1 AND file_deleted = FALSE LIMIT 1',
              [item.stored_name],
              client
            );
            if (refRes.rowCount === 0) {
              pathsToDelete.add(item.stored_name);
            }
          }
          purgedExpiredCount += 1;
          reclaimedBytes += Number(item.file_size || 0);
        }
      }

      for (const orderId of affectedOrderIds) {
        const remainingRes = await query(
          'SELECT COUNT(*)::int AS cnt FROM order_items WHERE order_id = $1 AND file_deleted = FALSE',
          [orderId],
          client
        );
        if (Number(remainingRes.rows[0]?.cnt || 0) === 0) {
          await query('UPDATE orders SET files_deleted = TRUE, updated_at = NOW() WHERE id = $1', [orderId], client);
        }
      }
    });

    const purgedOrphanedCount = snapshot.orphaned_files.length;
    if (pathsToDelete.size > 0) {
      await deleteStorageObjects([...pathsToDelete]);
    }

    if (affectedOrderIds.length > 0) {
      const updatedRows = await query('SELECT * FROM orders WHERE id = ANY($1::text[])', [
        affectedOrderIds,
      ]);
      const serialized = await serializeOrdersBatch(updatedRows.rows);
      for (const order of serialized) {
        io.to(`shop:${order.shop_id}`).emit('order:updated', order);
        io.to(`order:${order.id}`).emit('order:updated', toPublicOrder(order));
      }
    }

    const updatedSnapshot = await getMaintenanceSnapshot();
    res.json({
      purged_expired_count: purgedExpiredCount,
      purged_orphaned_count: purgedOrphanedCount,
      reclaimed_bytes: reclaimedBytes,
      maintenance: updatedSnapshot,
    });
  })
);

// Serve built frontend only if present (supports optional single-service hosting or local prod preview)
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, { dotfiles: 'deny' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
      next();
      return;
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// 404 handler for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Global error handler (never leaks stack traces or internal DB details in production)
app.use((err, _req, res, _next) => {
  const status = Number(err.status || err.statusCode || 500);
  if (status >= 500) {
    console.error('Server error:', err);
  }
  const safeMessage =
    status === 400 && err.type === 'entity.parse.failed'
      ? 'Invalid JSON request body.'
      : status === 413
        ? 'Request payload is too large.'
        : err.expose || !IS_PRODUCTION
          ? err.message || 'Server error'
          : status >= 500
            ? 'Internal server error. Please try again.'
            : 'Request could not be processed.';
  res.status(status).json({ error: safeMessage });
});

// Startup sequence
async function start() {
  await runSchemaMigration();

  // Periodic automatic 24-hour file cleanup every 6 hours
  const cleanupTimer = setInterval(() => {
    void runAutoCleanup24h();
  }, 6 * 60 * 60 * 1000);
  cleanupTimer.unref?.();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Qrint API listening on port ${PORT} (env: ${process.env.NODE_ENV || 'development'})`);
  });

  const shutdown = (signal) => {
    console.log(`Received ${signal}. Shutting down gracefully...`);
    clearInterval(cleanupTimer);
    io.close(() => {
      server.close(async () => {
        await closePool();
        process.exit(0);
      });
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  console.error('Failed to start Qrint server:', err);
  process.exit(1);
});
