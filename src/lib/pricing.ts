import type { ColorMode, PaperSize, PrintSpecConfig, ShopRates, SidesMode } from '../types';

export const DEFAULT_RATES: ShopRates = {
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

export interface PageRangeResult {
  valid: boolean;
  count: number;
  normalized: string;
  error: string | null;
}

export function parsePageRange(rangeInput: string, pageCount: number): PageRangeResult {
  const maxPages = Math.max(1, Math.floor(Number(pageCount) || 1));
  const raw = String(rangeInput ?? '').trim();

  if (!raw || raw.toLowerCase() === 'all' || raw.toLowerCase() === 'all pages') {
    return { valid: true, count: maxPages, normalized: 'All', error: null };
  }

  const selected = new Set<number>();
  const tokens = raw.split(',').map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) {
    return { valid: true, count: maxPages, normalized: 'All', error: null };
  }

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const p = Number(token);
      if (p < 1 || p > maxPages) {
        return { valid: false, count: 0, normalized: raw, error: `Page ${p} is out of range (1–${maxPages})` };
      }
      selected.add(p);
    } else if (/^(\d+)\s*-\s*(\d+)$/.test(token)) {
      const match = token.match(/^(\d+)\s*-\s*(\d+)$/)!;
      const start = Number(match[1]);
      const end = Number(match[2]);
      if (start < 1 || end < 1 || start > end || end > maxPages) {
        return { valid: false, count: 0, normalized: raw, error: `Range "${token}" is invalid (valid: 1–${maxPages})` };
      }
      for (let p = start; p <= end; p++) selected.add(p);
    } else {
      return { valid: false, count: 0, normalized: raw, error: `Invalid format "${token}". Example: 1-5, 8` };
    }
  }

  return {
    valid: selected.size > 0,
    count: selected.size,
    normalized: raw.replace(/\s+/g, ' '),
    error: selected.size > 0 ? null : 'Select at least one page',
  };
}

export function getRateForSpec(rates: ShopRates, colorMode: ColorMode, sides: SidesMode, paperSize: PaperSize) {
  const key =
    colorMode === 'color'
      ? sides === 'double'
        ? 'color_double'
        : 'color_single'
      : sides === 'double'
        ? 'bw_double'
        : 'bw_single';
  const baseRate = Number(rates[key] ?? DEFAULT_RATES[key]);
  const multiplier = Number(rates.size_multipliers?.[paperSize] ?? DEFAULT_RATES.size_multipliers[paperSize]);
  const unitRate = Math.round(baseRate * multiplier * 100) / 100;
  return { baseRate, multiplier, unitRate };
}

export function estimateItemCost(rates: ShopRates, pageCount: number, spec: PrintSpecConfig) {
  const safePages = Math.max(1, Math.floor(Number(pageCount) || 1));
  const copies = Math.max(1, Math.min(999, Math.floor(Number(spec.copies) || 1)));
  const rangeResult =
    spec.page_range_mode === 'custom'
      ? parsePageRange(spec.page_range_text, safePages)
      : { valid: true, count: safePages, normalized: 'All', error: null };

  const effectivePages = rangeResult.valid ? rangeResult.count : 0;
  const { unitRate, baseRate, multiplier } = getRateForSpec(rates, spec.color_mode, spec.sides, spec.paper_size);
  const total = Math.round(effectivePages * copies * baseRate * multiplier * 100) / 100;

  return {
    effectivePages,
    unitRate,
    baseRate,
    multiplier,
    total,
    rangeResult,
  };
}

export function formatCurrency(amount: number, currency = '₹'): string {
  const num = Number(amount || 0);
  const formatted = Number.isInteger(num) ? num.toString() : num.toFixed(2);
  return `${currency}${formatted}`;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeTime(isoDate: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export const DEFAULT_PRINT_SPEC: PrintSpecConfig = {
  copies: 1,
  color_mode: 'bw',
  sides: 'single',
  flip_edge: 'long',
  orientation: 'portrait',
  paper_size: 'A4',
  page_range_mode: 'all',
  page_range_text: '',
};
