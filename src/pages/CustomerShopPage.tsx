import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileImage,
  FileText,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Send,
  ShieldCheck,
  Store,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { PaperSize, PrintSpecConfig, Shop } from '../types';
import { apiRequest } from '../lib/api';
import { DEFAULT_PRINT_SPEC, estimateItemCost, formatCurrency, formatFileSize } from '../lib/pricing';
import { detectFilePageCount } from '../lib/pdf';
import { getSocket } from '../lib/socket';
import { QrintLogo } from '../components/QrintLogo';

interface QueuedFile {
  id: string;
  file: File;
  pageCount: number;
  detected: boolean;
  note?: string;
  spec: PrintSpecConfig;
}

const LAST_ORDER_KEY_PREFIX = 'qrint_last_order_';

function FlipEdgeDiagram({ mode }: { mode: 'long' | 'short' }) {
  return (
    <svg viewBox="0 0 48 36" className="h-7 w-9 shrink-0" fill="none">
      {mode === 'long' ? (
        <>
          <rect x="6" y="4" width="16" height="28" rx="2" fill="#e0e7ff" stroke="#4f46e5" strokeWidth="1.5" />
          <rect x="26" y="4" width="16" height="28" rx="2" fill="#ffffff" stroke="#4f46e5" strokeWidth="1.5" />
          <line x1="24" y1="2" x2="24" y2="34" stroke="#4f46e5" strokeDasharray="2 2" strokeWidth="1.5" />
          <path d="M18 14 C22 10, 26 10, 30 14" stroke="#4f46e5" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M28 11 L30.5 14 L27.5 15.5" stroke="#4f46e5" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <rect x="10" y="3" width="28" height="13" rx="2" fill="#ede9fe" stroke="#7c3aed" strokeWidth="1.5" />
          <rect x="10" y="20" width="28" height="13" rx="2" fill="#ffffff" stroke="#7c3aed" strokeWidth="1.5" />
          <line x1="6" y1="18" x2="42" y2="18" stroke="#7c3aed" strokeDasharray="2 2" strokeWidth="1.5" />
          <path d="M32 10 C36 14, 36 22, 32 26" stroke="#7c3aed" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M34.5 24 L32 26.5 L30 23.5" stroke="#7c3aed" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

function PrintSpecEditor({
  spec,
  pageCount,
  onChange,
  compact = false,
}: {
  spec: PrintSpecConfig;
  pageCount: number;
  onChange: (next: PrintSpecConfig) => void;
  compact?: boolean;
}) {
  const flipGroupId = useId();
  const update = <K extends keyof PrintSpecConfig>(key: K, val: PrintSpecConfig[K]) => {
    onChange({ ...spec, [key]: val });
  };

  return (
    <div className={compact ? 'space-y-3.5' : 'space-y-4'}>
      {/* Copies + Paper Size */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Copies</label>
          <div className="inline-flex w-full items-center rounded-xl border border-slate-300 bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => update('copies', Math.max(1, spec.copies - 1))}
              className="flex h-10 w-11 items-center justify-center text-slate-600 hover:bg-slate-100 transition"
              aria-label="Decrease copies"
            >
              <Minus className="h-4 w-4" />
            </button>
            <input
              type="number"
              min={1}
              max={999}
              value={spec.copies}
              onChange={(e) => update('copies', Math.max(1, Math.min(999, Number(e.target.value) || 1)))}
              className="h-10 w-full border-x border-slate-200 text-center font-mono text-sm font-bold text-slate-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => update('copies', Math.min(999, spec.copies + 1))}
              className="flex h-10 w-11 items-center justify-center text-slate-600 hover:bg-slate-100 transition"
              aria-label="Increase copies"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Paper Size</label>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
            {(['A4', 'A3', 'Legal'] as PaperSize[]).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => update('paper_size', sz)}
                className={`h-8 rounded-lg text-xs font-bold transition ${
                  spec.paper_size === sz
                    ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Color Mode + Orientation */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Color Mode</label>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => update('color_mode', 'bw')}
              className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                spec.color_mode === 'bw'
                  ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              Black &amp; White
            </button>
            <button
              type="button"
              onClick={() => update('color_mode', 'color')}
              className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                spec.color_mode === 'color'
                  ? 'border-fuchsia-600 bg-fuchsia-600 text-white shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-fuchsia-300'
              }`}
            >
              Full Color
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Orientation</label>
          <div className="grid grid-cols-2 gap-1.5">
            {(['portrait', 'landscape'] as const).map((ori) => (
              <button
                key={ori}
                type="button"
                onClick={() => update('orientation', ori)}
                className={`rounded-xl border px-3 py-2.5 text-xs font-bold capitalize transition ${
                  spec.orientation === ori
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                {ori}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Sides */}
      <div>
        <label className="block text-xs font-bold text-slate-700 mb-1.5">Print Sides</label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => update('sides', 'single')}
            className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
              spec.sides === 'single'
                ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
            }`}
          >
            Single-Sided
          </button>
          <button
            type="button"
            onClick={() => update('sides', 'double')}
            className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
              spec.sides === 'double'
                ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
            }`}
          >
            Double-Sided (Duplex)
          </button>
        </div>

        {/* Conditional Flip Edge */}
        {spec.sides === 'double' && (
          <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-2.5">
            {(
              [
                { value: 'long' as const, title: 'Flip on Long Edge', sub: 'Standard book style' },
                { value: 'short' as const, title: 'Flip on Short Edge', sub: 'Notepad / calendar style' },
              ]
            ).map((opt) => {
              const selected = spec.flip_edge === opt.value;
              return (
                <label
                  key={opt.value}
                  className={`flex items-center gap-2.5 rounded-xl border p-2.5 cursor-pointer transition ${
                    selected
                      ? opt.value === 'short'
                        ? 'border-violet-500 bg-white shadow-xs ring-1 ring-violet-200'
                        : 'border-indigo-500 bg-white shadow-xs ring-1 ring-indigo-200'
                      : 'border-transparent bg-white/60 hover:bg-white'
                  }`}
                >
                  <input
                    type="radio"
                    name={`flip-edge-${flipGroupId}`}
                    checked={selected}
                    onChange={() => update('flip_edge', opt.value)}
                    className="accent-indigo-600 shrink-0"
                  />
                  <FlipEdgeDiagram mode={opt.value} />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900">{opt.title}</div>
                    <div className="text-[10px] text-slate-500">{opt.sub}</div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Page Range */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-xs font-bold text-slate-700">Page Range</label>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => update('page_range_mode', 'all')}
              className={`rounded-md px-2.5 py-1 transition ${
                spec.page_range_mode === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              All Pages
            </button>
            <button
              type="button"
              onClick={() => update('page_range_mode', 'custom')}
              className={`rounded-md px-2.5 py-1 transition ${
                spec.page_range_mode === 'custom' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              Custom
            </button>
          </div>
        </div>
        {spec.page_range_mode === 'custom' && (
          <input
            type="text"
            value={spec.page_range_text}
            onChange={(e) => update('page_range_text', e.target.value)}
            placeholder={`e.g. 1-5, 8 (max ${pageCount})`}
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        )}
      </div>
    </div>
  );
}

export function CustomerShopPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [shop, setShop] = useState<Shop | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [showRates, setShowRates] = useState(true);

  const [files, setFiles] = useState<QueuedFile[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [applyMode, setApplyMode] = useState<'batch' | 'per-file'>('batch');
  const [batchSpec, setBatchSpec] = useState<PrintSpecConfig>(DEFAULT_PRINT_SPEC);

  const [customerName, setCustomerName] = useState('');
  const [customerPin, setCustomerPin] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const lastOrder = useMemo(() => {
    if (!slug) return null;
    try {
      const raw = localStorage.getItem(`${LAST_ORDER_KEY_PREFIX}${slug}`);
      return raw ? (JSON.parse(raw) as { id: string; token_label: string }) : null;
    } catch {
      return null;
    }
  }, [slug]);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    apiRequest<{ shop: Shop }>(`/api/public/shops/${slug}`)
      .then((res) => {
        setShop(res.shop);
        setNotFound(false);
      })
      .catch(() => {
        setNotFound(true);
      })
      .finally(() => setLoading(false));
  }, [slug]);

  // Live updates if owner toggles Closed/Open or changes pricing rates
  useEffect(() => {
    if (!slug) return;
    const socket = getSocket();
    const join = () => socket.emit('join:shop-public', slug);
    const onShopUpdated = (updated: Shop) => setShop(updated);

    if (socket.connected) join();
    socket.on('connect', join);
    socket.on('shop:updated', onShopUpdated);
    return () => {
      socket.off('connect', join);
      socket.off('shop:updated', onShopUpdated);
    };
  }, [slug]);

  const handleFilesSelected = async (incoming: FileList | File[]) => {
    const arr = Array.from(incoming);
    if (arr.length === 0) return;
    setError('');
    setDetecting(true);
    try {
      const additions: QueuedFile[] = [];
      for (const file of arr) {
        const res = await detectFilePageCount(file);
        additions.push({
          id: `${Date.now()}-${Math.random()}`,
          file,
          pageCount: res.pageCount,
          detected: res.detected,
          note: res.note,
          spec: { ...batchSpec },
        });
      }
      setFiles((prev) => [...prev, ...additions].slice(0, 15));
    } finally {
      setDetecting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const removeFile = (id: string) => setFiles((prev) => prev.filter((f) => f.id !== id));

  const updateFilePageCount = (id: string, count: number) => {
    setFiles((prev) =>
      prev.map((f) => (f.id === id ? { ...f, pageCount: Math.max(1, Math.min(5000, count || 1)) } : f))
    );
  };

  const updateFileSpec = (id: string, spec: PrintSpecConfig) => {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, spec } : f)));
  };

  const estimate = useMemo(() => {
    if (!shop) return { total: 0, totalPages: 0, hasError: false, errorMsg: '' };
    let total = 0;
    let totalPages = 0;
    let hasError = false;
    let errorMsg = '';

    for (const f of files) {
      const activeSpec = applyMode === 'batch' ? batchSpec : f.spec;
      const calc = estimateItemCost(shop.rates, f.pageCount, activeSpec);
      if (!calc.rangeResult.valid) {
        hasError = true;
        errorMsg = `${f.file.name}: ${calc.rangeResult.error}`;
      }
      total += calc.total;
      totalPages += calc.effectivePages * activeSpec.copies;
    }

    return {
      total: Math.round(total * 100) / 100,
      totalPages,
      hasError,
      errorMsg,
    };
  }, [shop, files, applyMode, batchSpec]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !shop.is_open) return;
    if (files.length === 0) {
      setError('Please upload at least one file to print.');
      return;
    }
    if (!customerName.trim()) {
      setError('Please enter your name or nickname so the shop can call you.');
      return;
    }
    if (estimate.hasError) {
      setError(estimate.errorMsg);
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      const formData = new FormData();
      const itemsPayload = files.map((f) => {
        const spec = applyMode === 'batch' ? batchSpec : f.spec;
        return {
          page_count: f.pageCount,
          copies: spec.copies,
          color_mode: spec.color_mode,
          sides: spec.sides,
          flip_edge: spec.sides === 'double' ? spec.flip_edge : null,
          orientation: spec.orientation,
          paper_size: spec.paper_size,
          page_range: spec.page_range_mode === 'custom' ? spec.page_range_text.trim() || 'All' : 'All',
        };
      });

      formData.append(
        'payload',
        JSON.stringify({
          customer_name: customerName.trim(),
          customer_pin: customerPin.trim(),
          customer_note: customerNote.trim(),
          items: itemsPayload,
        })
      );

      for (const f of files) {
        formData.append('files', f.file, f.file.name);
      }

      const res = await apiRequest<{ order: { id: string; token_label: string } }>(
        `/api/public/shops/${shop.slug}/orders`,
        {
          method: 'POST',
          body: formData,
        }
      );

      try {
        localStorage.setItem(
          `${LAST_ORDER_KEY_PREFIX}${shop.slug}`,
          JSON.stringify({ id: res.order.id, token_label: res.order.token_label })
        );
      } catch {
        // ignore
      }

      navigate(`/order/${res.order.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit order. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500 gap-2 text-sm">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading print shop...
      </div>
    );
  }

  if (notFound || !shop) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
        <Store className="h-12 w-12 text-slate-300 mb-3" />
        <h1 className="text-xl font-extrabold text-slate-900">Print shop not found</h1>
        <p className="mt-1 text-sm text-slate-500 max-w-sm">
          Double-check the QR code or URL. This print shop link doesn&apos;t exist.
        </p>
        <Link to="/" className="mt-5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
          Go to Qrint Home
        </Link>
      </div>
    );
  }

  if (shop.account_status !== 'active') {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
            <span className="text-base font-extrabold text-slate-900 truncate">{shop.shop_name}</span>
            <Link to="/">
              <QrintLogo size="sm" />
            </Link>
          </div>
        </header>
        <main className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-xs">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <AlertCircle className="h-7 w-7" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900">
              This shop is currently unavailable on Qrint
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              {shop.account_status === 'pending'
                ? 'This print shop is still awaiting verification from Qrint administration.'
                : 'New print orders and file uploads for this shop have been temporarily paused.'}
            </p>
            <Link
              to="/"
              className="mt-6 inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition"
            >
              Back to Qrint
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const maxFilePages = files.reduce((m, f) => Math.max(m, f.pageCount), 1);

  return (
    <div className="min-h-screen bg-slate-50 pb-36">
      {/* Top Shop Banner */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-extrabold text-slate-900 truncate">{shop.shop_name}</h1>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ring-inset ${
                  shop.is_open
                    ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                    : 'bg-rose-50 text-rose-700 ring-rose-200'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${shop.is_open ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                {shop.is_open ? 'Open' : 'Closed'}
              </span>
            </div>
            {shop.location && (
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500 truncate">
                <MapPin className="h-3 w-3 shrink-0" />
                {shop.location}
              </p>
            )}
          </div>
          <Link to="/" className="shrink-0 opacity-80 hover:opacity-100">
            <QrintLogo size="sm" />
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pt-5 space-y-4">
        {/* Recent active order pill */}
        {lastOrder && (
          <Link
            to={`/order/${lastOrder.id}`}
            className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 transition"
          >
            <span>
              Track your last order: <strong className="font-mono">{lastOrder.token_label}</strong>
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}

        {/* Closed banner */}
        {!shop.is_open && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-rose-900">Shop is currently closed</h2>
              <p className="mt-0.5 text-xs text-rose-700">
                {shop.shop_name} is not accepting print orders right now. Please check back once they reopen.
              </p>
            </div>
          </div>
        )}

        {/* Transparent Pricing Card */}
        <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setShowRates((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-slate-50 transition"
          >
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Transparent Print Rates (A4 Base)
            </span>
            {showRates ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
          </button>
          {showRates && (
            <div className="border-t border-slate-100 px-4 py-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                {[
                  { label: 'B&W Single', price: shop.rates.bw_single, tone: 'bg-slate-50 border-slate-200' },
                  { label: 'B&W Duplex', price: shop.rates.bw_double, tone: 'bg-slate-50 border-slate-200' },
                  { label: 'Color Single', price: shop.rates.color_single, tone: 'bg-fuchsia-50/60 border-fuchsia-200' },
                  { label: 'Color Duplex', price: shop.rates.color_double, tone: 'bg-fuchsia-50/60 border-fuchsia-200' },
                ].map((r) => (
                  <div key={r.label} className={`rounded-xl border px-2 py-2 ${r.tone}`}>
                    <div className="text-[10px] font-semibold text-slate-500">{r.label}</div>
                    <div className="font-mono text-sm font-extrabold text-slate-900 mt-0.5">
                      {formatCurrency(r.price, shop.currency)}
                      <span className="text-[10px] font-normal text-slate-400">/pg</span>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[10px] text-slate-400 text-center">
                Size multipliers — A4: {shop.rates.size_multipliers.A4}× • Legal: {shop.rates.size_multipliers.Legal}× • A3:{' '}
                {shop.rates.size_multipliers.A3}×
              </p>
            </div>
          )}
        </section>

        <form onSubmit={handleSubmit} className={`space-y-4 ${!shop.is_open ? 'opacity-50 pointer-events-none' : ''}`}>
          {/* Step 1: Upload Files */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-extrabold text-slate-900">1. Upload Documents</h2>
              <span className="text-[11px] font-medium text-slate-400">PDF, DOCX, JPG, PNG</span>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void handleFilesSelected(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed px-4 py-8 text-center cursor-pointer transition ${
                dragging
                  ? 'border-indigo-500 bg-indigo-50'
                  : 'border-slate-300 bg-slate-50/70 hover:border-indigo-400 hover:bg-indigo-50/30'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp"
                onChange={(e) => e.target.files && void handleFilesSelected(e.target.files)}
                className="hidden"
              />
              {detecting ? (
                <div className="flex flex-col items-center gap-2 text-indigo-600">
                  <Loader2 className="h-7 w-7 animate-spin" />
                  <span className="text-xs font-semibold">Reading page counts...</span>
                </div>
              ) : (
                <>
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600 mb-2.5">
                    <UploadCloud className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-bold text-slate-900">Tap to choose files or drag &amp; drop</div>
                  <div className="mt-1 text-xs text-slate-500">
                    PDF page counts are detected automatically • Up to 15 files (25 MB each, 50 MB total)
                  </div>
                </>
              )}
            </div>

            {/* Uploaded file list */}
            {files.length > 0 && (
              <div className="mt-4 space-y-2.5">
                {files.map((item) => {
                  const isImage = item.file.type.startsWith('image/');
                  const activeSpec = applyMode === 'batch' ? batchSpec : item.spec;
                  const calc = estimateItemCost(shop.rates, item.pageCount, activeSpec);

                  return (
                    <div key={item.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-3">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white border border-slate-200 text-indigo-600">
                            {isImage ? <FileImage className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-900 truncate">{item.file.name}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                              <span>{formatFileSize(item.file.size)}</span>
                              <span className="text-slate-300">•</span>
                              <span className="inline-flex items-center gap-1">
                                Pages:
                                {item.detected ? (
                                  <strong className="font-mono text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                    {item.pageCount}
                                  </strong>
                                ) : (
                                  <input
                                    type="number"
                                    min={1}
                                    max={5000}
                                    value={item.pageCount}
                                    onChange={(e) => updateFilePageCount(item.id, Number(e.target.value))}
                                    className="w-14 rounded border border-amber-300 bg-white px-1.5 py-0.5 font-mono text-xs font-bold text-slate-900 focus:outline-none focus:border-indigo-500"
                                  />
                                )}
                              </span>
                              <span className="font-mono font-bold text-slate-900 ml-auto">
                                {formatCurrency(calc.total, shop.currency)}
                              </span>
                            </div>
                            {item.note && (
                              <div className="mt-1 text-[10px] font-medium text-amber-700">{item.note}</div>
                            )}
                            {!calc.rangeResult.valid && (
                              <div className="mt-1 text-[10px] font-semibold text-rose-600">
                                {calc.rangeResult.error}
                              </div>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeFile(item.id)}
                          aria-label="Remove file"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition shrink-0"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      {applyMode === 'per-file' && (
                        <div className="border-t border-slate-200 pt-3">
                          <PrintSpecEditor
                            compact
                            spec={item.spec}
                            pageCount={item.pageCount}
                            onChange={(next) => updateFileSpec(item.id, next)}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Step 2: Print Options */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <h2 className="text-sm font-extrabold text-slate-900">2. Print Preferences</h2>
              {files.length > 1 && (
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setApplyMode('batch')}
                    className={`rounded-md px-2.5 py-1 transition ${
                      applyMode === 'batch' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Same for all
                  </button>
                  <button
                    type="button"
                    onClick={() => setApplyMode('per-file')}
                    className={`rounded-md px-2.5 py-1 transition ${
                      applyMode === 'per-file' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Per file
                  </button>
                </div>
              )}
            </div>

            {applyMode === 'batch' ? (
              <PrintSpecEditor spec={batchSpec} pageCount={maxFilePages} onChange={setBatchSpec} />
            ) : (
              <p className="text-xs text-slate-500">
                Customize copies, color, sides, and page range inside each uploaded file card above.
              </p>
            )}
          </section>

          {/* Step 3: Your Details */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5">
            <h2 className="text-sm font-extrabold text-slate-900">3. Your Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Name or Nickname <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  type="text"
                  maxLength={80}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="So the shop owner can call you"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">4-digit PIN (optional)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={customerPin}
                  onChange={(e) => setCustomerPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 4821"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Special Instructions (optional)</label>
              <input
                type="text"
                maxLength={500}
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder='e.g. "Bind with spiral", "Print on thick paper"'
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Your files are private to {shop.shop_name} and auto-deleted after completion or 24 hours.</span>
            </div>
          </section>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          {/* Sticky Live Cost Estimator & Submit Bar */}
          <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.12)]">
            <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">
                  {files.length === 0
                    ? 'Estimated Total'
                    : `${files.length} file${files.length === 1 ? '' : 's'} • ${estimate.totalPages} printed pg${estimate.totalPages === 1 ? '' : 's'}`}
                </div>
                <div className="font-mono text-2xl font-extrabold text-slate-900 leading-tight">
                  {formatCurrency(estimate.total, shop.currency)}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !shop.is_open || files.length === 0 || estimate.hasError}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3.5 text-sm font-bold text-white shadow-md shadow-indigo-600/25 hover:bg-indigo-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {submitting ? 'Sending...' : 'Send to Print'}
              </button>
            </div>
          </div>
        </form>
      </main>
    </div>
  );
}
