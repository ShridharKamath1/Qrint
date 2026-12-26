import React, { useState } from 'react';
import { Check, Loader2, Save } from 'lucide-react';
import type { PaperSize, Shop, ShopRates } from '../types';
import { apiRequest } from '../lib/api';
import { formatCurrency, getRateForSpec } from '../lib/pricing';

const CURRENCIES = ['₹', '$', '€', '£'];

export function PricingPanel({ shop, onUpdated }: { shop: Shop; onUpdated: (shop: Shop) => void }) {
  const [rates, setRates] = useState<ShopRates>(shop.rates);
  const [currency, setCurrency] = useState(shop.currency || '₹');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const updateRate = (key: 'bw_single' | 'bw_double' | 'color_single' | 'color_double', value: string) => {
    setRates((prev) => ({
      ...prev,
      [key]: value === '' ? 0 : Math.max(0, Number(value)),
    }));
  };

  const updateMult = (size: PaperSize, value: string) => {
    setRates((prev) => ({
      ...prev,
      size_multipliers: {
        ...prev.size_multipliers,
        [size]: value === '' ? 1 : Math.max(0.1, Number(value)),
      },
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const res = await apiRequest<{ shop: Shop }>('/api/shop/rates', {
        method: 'PUT',
        auth: true,
        body: JSON.stringify({ rates, currency }),
      });
      onUpdated(res.shop);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save rates');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      <form onSubmit={handleSave} className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Pricing Configuration Engine</h2>
            <p className="text-sm text-slate-500">
              Updates sync live to customers scanning your QR code.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
            {CURRENCIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCurrency(c)}
                className={`h-8 w-8 rounded-lg text-sm font-bold transition ${
                  currency === c ? 'bg-white text-indigo-600 shadow-xs ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
            A4 Base Rate Per Printed Page Side
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { key: 'bw_single' as const, label: 'B&W — Single-Sided', badge: 'B&W', badgeClass: 'bg-slate-700 text-white' },
              { key: 'bw_double' as const, label: 'B&W — Double-Sided (Duplex)', badge: 'B&W 2S', badgeClass: 'bg-slate-200 text-slate-800' },
              { key: 'color_single' as const, label: 'Color — Single-Sided', badge: 'COLOR', badgeClass: 'bg-fuchsia-600 text-white' },
              { key: 'color_double' as const, label: 'Color — Double-Sided (Duplex)', badge: 'COLOR 2S', badgeClass: 'bg-fuchsia-100 text-fuchsia-800' },
            ].map((field) => (
              <label
                key={field.key}
                className="block rounded-xl border border-slate-200 bg-slate-50/50 p-4 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/15 transition"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-700">{field.label}</span>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${field.badgeClass}`}>
                    {field.badge}
                  </span>
                </div>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-slate-400">
                    {currency}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.25"
                    value={rates[field.key]}
                    onChange={(e) => updateRate(field.key, e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-12 py-2 font-mono text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                    / pg
                  </span>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
            Paper Size Multipliers
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            {(['A4', 'Legal', 'A3'] as PaperSize[]).map((size) => (
              <label key={size} className="block rounded-xl border border-slate-200 p-3.5 bg-slate-50/40">
                <div className="text-xs font-bold text-slate-700 mb-1.5">
                  {size} {size === 'A4' && <span className="text-slate-400 font-normal">(default)</span>}
                </div>
                <div className="relative">
                  <input
                    type="number"
                    min="0.1"
                    step="0.05"
                    value={rates.size_multipliers[size]}
                    onChange={(e) => updateMult(size, e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 pr-8 py-2 font-mono text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">
                    ×
                  </span>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <p className="text-xs text-slate-500">
            Formula: <span className="font-mono">selected pages × copies × base rate × size multiplier</span>
          </p>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 transition disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            {saved ? 'Rates Saved!' : 'Save Rates'}
          </button>
        </div>
      </form>

      {/* Live preview matrix */}
      <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-6">
        <h3 className="text-sm font-bold text-slate-900">Effective Rate Table (Per Page)</h3>
        <p className="text-xs text-slate-500 mt-0.5 mb-4">Exactly what customers will be charged by paper size.</p>

        <div className="overflow-hidden rounded-xl border border-slate-200">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 text-left font-semibold">Print Type</th>
                <th className="px-3 py-2.5 text-right font-semibold">A4</th>
                <th className="px-3 py-2.5 text-right font-semibold">Legal</th>
                <th className="px-3 py-2.5 text-right font-semibold">A3</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {[
                { label: 'B&W Single', c: 'bw' as const, s: 'single' as const },
                { label: 'B&W Double', c: 'bw' as const, s: 'double' as const },
                { label: 'Color Single', c: 'color' as const, s: 'single' as const },
                { label: 'Color Double', c: 'color' as const, s: 'double' as const },
              ].map((row) => (
                <tr key={row.label} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2.5 font-sans font-semibold text-slate-800">{row.label}</td>
                  {(['A4', 'Legal', 'A3'] as PaperSize[]).map((sz) => (
                    <td key={sz} className="px-3 py-2.5 text-right text-slate-700 font-semibold">
                      {formatCurrency(getRateForSpec(rates, row.c, row.s, sz).unitRate, currency)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-2 text-xs">
          <div className="font-bold text-slate-800">Sample Orders</div>
          <div className="flex justify-between text-slate-600">
            <span>10-page B&amp;W double-sided A4 × 1</span>
            <span className="font-mono font-bold text-slate-900">
              {formatCurrency(10 * getRateForSpec(rates, 'bw', 'double', 'A4').unitRate, currency)}
            </span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>2-page Color single-sided A4 × 5</span>
            <span className="font-mono font-bold text-slate-900">
              {formatCurrency(10 * getRateForSpec(rates, 'color', 'single', 'A4').unitRate, currency)}
            </span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>4-page Color double-sided A3 × 2</span>
            <span className="font-mono font-bold text-slate-900">
              {formatCurrency(8 * getRateForSpec(rates, 'color', 'double', 'A3').unitRate, currency)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
