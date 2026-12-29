export const DEFAULT_RATES = {
  bw_single: 2,
  bw_double: 1.5,
  color_single: 10,
  color_double: 8,
  size_multipliers: {
    A4: 1,
    Legal: 1.25,
    A3: 2,
  },
};

export function normalizeRates(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      obj = {};
    }
  }
  const src = obj && typeof obj === 'object' ? obj : {};
  const mult = src.size_multipliers && typeof src.size_multipliers === 'object' ? src.size_multipliers : {};
  const posNum = (v, fallback, max = 100000) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return fallback;
    return Math.min(max, Math.round(n * 100) / 100);
  };
  return {
    bw_single: posNum(src.bw_single, DEFAULT_RATES.bw_single),
    bw_double: posNum(src.bw_double, DEFAULT_RATES.bw_double),
    color_single: posNum(src.color_single, DEFAULT_RATES.color_single),
    color_double: posNum(src.color_double, DEFAULT_RATES.color_double),
    size_multipliers: {
      A4: Math.max(0.1, posNum(mult.A4, DEFAULT_RATES.size_multipliers.A4, 100)),
      Legal: Math.max(0.1, posNum(mult.Legal, DEFAULT_RATES.size_multipliers.Legal, 100)),
      A3: Math.max(0.1, posNum(mult.A3, DEFAULT_RATES.size_multipliers.A3, 100)),
    },
  };
}

/**
 * Parses a custom page range like "1-5, 8, 11-12" against total pageCount.
 * Returns { valid, pages, count, normalized, error }
 */
export function parsePageRange(rangeInput, pageCount) {
  const maxPages = Math.max(1, Math.min(5000, Math.floor(Number(pageCount) || 1)));
  const raw = String(rangeInput ?? '').trim();

  if (!raw || raw.toLowerCase() === 'all' || raw.toLowerCase() === 'all pages') {
    return {
      valid: true,
      count: maxPages,
      normalized: 'All',
      error: null,
    };
  }

  if (raw.length > 500) {
    return {
      valid: false,
      count: 0,
      normalized: raw.slice(0, 60),
      error: 'Page range input is too long.',
    };
  }

  const selected = new Set();
  const tokens = raw.split(',').map((t) => t.trim()).filter(Boolean);

  if (tokens.length === 0) {
    return { valid: true, count: maxPages, normalized: 'All', error: null };
  }
  if (tokens.length > 100) {
    return {
      valid: false,
      count: 0,
      normalized: raw.slice(0, 60),
      error: 'Too many page range entries (max 100).',
    };
  }

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const p = Number(token);
      if (p < 1 || p > maxPages) {
        return {
          valid: false,
          count: 0,
          normalized: raw,
          error: `Page ${p} is out of range (1–${maxPages})`,
        };
      }
      selected.add(p);
    } else if (/^(\d+)\s*-\s*(\d+)$/.test(token)) {
      const [, startStr, endStr] = token.match(/^(\d+)\s*-\s*(\d+)$/);
      const start = Number(startStr);
      const end = Number(endStr);
      if (start < 1 || end < 1 || start > end || end > maxPages) {
        return {
          valid: false,
          count: 0,
          normalized: raw,
          error: `Range "${token}" is invalid (valid: 1–${maxPages})`,
        };
      }
      for (let p = start; p <= end; p++) {
        selected.add(p);
      }
    } else {
      return {
        valid: false,
        count: 0,
        normalized: raw,
        error: `Invalid token "${token}". Use format like 1-5, 8`,
      };
    }
  }

  return {
    valid: selected.size > 0,
    count: selected.size,
    normalized: raw.replace(/\s+/g, ' '),
    error: selected.size > 0 ? null : 'Select at least one page',
  };
}

export function getRateForSpec(rates, colorMode, sides, paperSize) {
  const safeRates = normalizeRates(rates);
  const key =
    colorMode === 'color'
      ? sides === 'double'
        ? 'color_double'
        : 'color_single'
      : sides === 'double'
        ? 'bw_double'
        : 'bw_single';
  const baseRate = safeRates[key];
  const multiplier = safeRates.size_multipliers[paperSize] ?? 1;
  return {
    baseRate,
    multiplier,
    unitRate: Math.round(baseRate * multiplier * 100) / 100,
  };
}

export function calculateItemPrice(rates, spec) {
  const pageCount = Math.max(1, Math.floor(Number(spec.page_count) || 1));
  const copies = Math.max(1, Math.min(999, Math.floor(Number(spec.copies) || 1)));
  const colorMode = spec.color_mode === 'color' ? 'color' : 'bw';
  const sides = spec.sides === 'double' ? 'double' : 'single';
  const flipEdge = sides === 'double' ? (spec.flip_edge === 'short' ? 'short' : 'long') : null;
  const orientation = spec.orientation === 'landscape' ? 'landscape' : 'portrait';
  const paperSize = ['A4', 'A3', 'Legal'].includes(spec.paper_size) ? spec.paper_size : 'A4';
  const rangeResult = parsePageRange(spec.page_range, pageCount);
  const effectivePages = rangeResult.valid ? rangeResult.count : pageCount;
  const { unitRate, baseRate, multiplier } = getRateForSpec(rates, colorMode, sides, paperSize);
  const itemPrice = Math.round(effectivePages * copies * baseRate * multiplier * 100) / 100;

  return {
    page_count: pageCount,
    effective_pages: effectivePages,
    copies,
    color_mode: colorMode,
    sides,
    flip_edge: flipEdge,
    orientation,
    paper_size: paperSize,
    page_range: rangeResult.valid ? rangeResult.normalized : 'All',
    unit_rate: unitRate,
    item_price: itemPrice,
  };
}
