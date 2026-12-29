import path from 'node:path';

export const ALLOWED_EXTENSIONS = new Set(['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png', '.webp']);
export const INLINE_SAFE_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);
export const ALLOWED_CURRENCIES = new Set(['₹', '$', '€', '£']);
export const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'login',
  'signup',
  'logout',
  'dashboard',
  'settings',
  'pricing',
  'shop',
  'shops',
  'order',
  'orders',
  'health',
  'socket',
  'socket-io',
  'assets',
  'static',
  'public',
  'qrint',
  'support',
  'help',
  'www',
]);

export const BCRYPT_ROUNDS = 12;
export const MAX_BCRYPT_BYTES = 72;

// Precomputed dummy bcrypt hash (cost 12) for constant-time user-not-found login checks
export const DUMMY_PASSWORD_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKcEeO2kQ9s9i0M4z4vL1kX9e1s8t6w4q2y0W';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/;
const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;

// Strip null bytes, C0/C1 control chars, and Unicode bidi override chars
const UNSAFE_CHARS_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

export function sanitizeText(value, maxLen = 200, { allowNewlines = false } = {}) {
  let str = String(value ?? '').replace(UNSAFE_CHARS_REGEX, '');
  if (!allowNewlines) {
    str = str.replace(/[\r\n\t]+/g, ' ');
  }
  return str.trim().slice(0, maxLen);
}

export function sanitizeFileName(rawName, maxLen = 120) {
  const base = path.basename(String(rawName ?? 'document').replace(/\\/g, '/'));
  const cleaned = base
    .replace(UNSAFE_CHARS_REGEX, '')
    .replace(/[\r\n\t"<>:|?*]/g, '_')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'document';
  }
  if (cleaned.length <= maxLen) return cleaned;
  const ext = path.extname(cleaned).toLowerCase().slice(0, 10);
  const stem = cleaned.slice(0, Math.max(1, maxLen - ext.length));
  return `${stem}${ext}`;
}

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const clean = email.trim().toLowerCase();
  return clean.length >= 5 && clean.length <= 254 && EMAIL_REGEX.test(clean);
}

export function isReservedSlug(slug) {
  return RESERVED_SLUGS.has(String(slug || '').toLowerCase().trim());
}

export function isValidSlug(slug) {
  if (typeof slug !== 'string') return false;
  const clean = slug.trim().toLowerCase();
  return SLUG_REGEX.test(clean) && !RESERVED_SLUGS.has(clean);
}

export function validatePassword(password, { minLength = 8 } = {}) {
  if (typeof password !== 'string') {
    return { valid: false, error: 'Password is required.' };
  }
  if (password.length < minLength) {
    return { valid: false, error: `Password must be at least ${minLength} characters.` };
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_BCRYPT_BYTES) {
    return { valid: false, error: `Password must be ${MAX_BCRYPT_BYTES} bytes or fewer.` };
  }
  return { valid: true, error: null };
}

export function normalizeCurrency(raw, fallback = '₹') {
  const str = String(raw ?? '').trim();
  return ALLOWED_CURRENCIES.has(str) ? str : fallback;
}

export function escapeLike(input) {
  return String(input ?? '').replace(/[\\%_]/g, '\\$&');
}

export function buildContentDisposition(fileName, mode = 'attachment') {
  const disposition = mode === 'inline' ? 'inline' : 'attachment';
  const safe = sanitizeFileName(fileName, 120);
  const asciiFallback = safe.replace(/[^\x20-\x7E]/g, '_').replace(/["\\;]/g, '_');
  const encoded = encodeURIComponent(safe).replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

const CANONICAL_MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function matchesMagicBytes(buffer, ext) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;

  switch (ext) {
    case '.pdf': {
      // PDF spec allows header within the first 1024 bytes
      const head = buffer.subarray(0, Math.min(1024, buffer.length)).toString('ascii');
      return head.includes('%PDF-');
    }
    case '.png':
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case '.jpg':
    case '.jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case '.webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case '.doc':
      // OLE Compound File Binary Format header
      return (
        buffer.length >= 8 &&
        buffer[0] === 0xd0 &&
        buffer[1] === 0xcf &&
        buffer[2] === 0x11 &&
        buffer[3] === 0xe0 &&
        buffer[4] === 0xa1 &&
        buffer[5] === 0xb1 &&
        buffer[6] === 0x1a &&
        buffer[7] === 0xe1
      );
    case '.docx':
      // OOXML ZIP container magic bytes
      return (
        buffer[0] === 0x50 &&
        buffer[1] === 0x4b &&
        (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
        (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
      );
    default:
      return false;
  }
}

/**
 * Validates an uploaded file strictly by extension allowlist AND file magic bytes.
 * Returns sanitized display name, canonical extension, safe MIME type, and inline eligibility.
 */
export function validateUploadedFile(buffer, originalName) {
  const safeName = sanitizeFileName(originalName);
  const ext = path.extname(safeName).toLowerCase();

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `Unsupported file type for "${safeName}". Allowed: PDF, DOCX, DOC, JPG, PNG, WEBP.`,
    };
  }

  if (!matchesMagicBytes(buffer, ext)) {
    return {
      valid: false,
      error: `File "${safeName}" contents do not match its ${ext.toUpperCase()} extension.`,
    };
  }

  return {
    valid: true,
    safeName,
    ext,
    mimeType: CANONICAL_MIME_BY_EXT[ext],
    inlineSafe: INLINE_SAFE_EXTENSIONS.has(ext),
  };
}
