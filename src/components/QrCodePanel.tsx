import { useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Check, Copy, Download, ExternalLink, FileDown, Printer } from 'lucide-react';
import type { Shop } from '../types';
import { downloadQrPosterPdf, downloadQrPosterPng } from '../lib/pdf';
import { formatCurrency } from '../lib/pricing';

export function QrCodePanel({ shop }: { shop: Shop }) {
  const qrWrapRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState<'A4' | 'A5' | null>(null);

  const shopUrl = `${window.location.origin}/shop/${shop.slug}`;

  const getCanvas = () => qrWrapRef.current?.querySelector('canvas') as HTMLCanvasElement | null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shopUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handlePng = () => {
    const canvas = getCanvas();
    if (!canvas) return;
    downloadQrPosterPng(canvas, shop, shopUrl);
  };

  const handlePdf = async (size: 'A4' | 'A5') => {
    const canvas = getCanvas();
    if (!canvas) return;
    setDownloadingPdf(size);
    try {
      await downloadQrPosterPdf(canvas, shop, shopUrl, size);
    } finally {
      setDownloadingPdf(null);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      {/* Controls */}
      <div className="lg:col-span-5 space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-bold text-slate-900">Your Unique Shop QR Code</h2>
          <p className="mt-1 text-sm text-slate-500">
            Print and stick this poster at your counter. Any customer who scans it can upload files and submit orders directly to your live dashboard.
          </p>

          <div className="mt-5">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              Customer Ordering Link
            </label>
            <div className="flex items-center gap-2">
              <div className="flex-1 truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-xs text-slate-700">
                {shopUrl}
              </div>
              <button
                onClick={handleCopy}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <a
              href={`/shop/${shop.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Open Customer View
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="mt-6 space-y-2.5 pt-5 border-t border-slate-100">
            <button
              onClick={() => void handlePdf('A4')}
              disabled={downloadingPdf !== null}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 transition disabled:opacity-60"
            >
              <FileDown className="h-4 w-4" />
              {downloadingPdf === 'A4' ? 'Generating A4 PDF...' : 'Download Printable QR Poster (A4 PDF)'}
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => void handlePdf('A5')}
                disabled={downloadingPdf !== null}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition disabled:opacity-60"
              >
                <Printer className="h-3.5 w-3.5" />
                {downloadingPdf === 'A5' ? 'Saving...' : 'A5 Desk Stand PDF'}
              </button>
              <button
                onClick={handlePng}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
              >
                <Download className="h-3.5 w-3.5" />
                High-Res PNG Poster
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-5">
          <h3 className="text-sm font-bold text-indigo-950">Poster Tips</h3>
          <ul className="mt-2 space-y-1.5 text-xs text-indigo-900/80 list-disc pl-4">
            <li>Print the A4 poster in color for best contrast and laminate it at eye level.</li>
            <li>Use the A5 PDF for a compact acrylic stand next to your payment QR.</li>
            <li>Current rates are printed automatically on the poster — re-download if you update prices.</li>
          </ul>
        </div>
      </div>

      {/* Live Poster Preview */}
      <div className="lg:col-span-7 flex justify-center">
        <div className="w-full max-w-[440px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg">
          <div className="bg-indigo-600 px-6 py-5 text-white">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-bold tracking-wider uppercase mb-2">
              Qrint
            </div>
            <h3 className="text-xl font-extrabold tracking-tight">{shop.shop_name}</h3>
            {shop.location && <p className="text-xs text-indigo-100 mt-0.5 truncate">{shop.location}</p>}
          </div>

          <div className="p-6 text-center">
            <div className="text-2xl font-extrabold tracking-tight text-slate-900">Scan to Print</div>
            <p className="mt-1 text-xs text-slate-500">No app, no login, no WhatsApp or USB drive needed</p>

            <div className="mx-auto mt-5 inline-flex flex-col items-center rounded-2xl border-2 border-slate-200 bg-slate-50 p-5">
              <div className="rounded-xl bg-white p-3 shadow-xs">
                <QRCodeCanvas
                  value={shopUrl}
                  size={220}
                  level="H"
                  includeMargin={false}
                  bgColor="#ffffff"
                  fgColor="#0f172a"
                />
              </div>
            </div>
            {/* High-res offscreen QR canvas for razor-sharp A4/A5 PDF & PNG poster export */}
            <div ref={qrWrapRef} className="hidden" aria-hidden="true">
              <QRCodeCanvas
                value={shopUrl}
                size={600}
                level="H"
                includeMargin={false}
                bgColor="#ffffff"
                fgColor="#0f172a"
              />
            </div>

            <div className="mt-4 inline-block max-w-full truncate rounded-full bg-indigo-50 px-3.5 py-1.5 font-mono text-[11px] font-semibold text-indigo-700">
              {shopUrl.replace(/^https?:\/\//, '')}
            </div>

            <div className="mt-5 grid grid-cols-3 gap-2 text-left">
              {[
                { n: '1', t: 'Scan QR', s: 'Open camera' },
                { n: '2', t: 'Upload', s: 'Pick specs' },
                { n: '3', t: 'Token', s: 'Pay & collect' },
              ].map((s) => (
                <div key={s.n} className="rounded-xl bg-slate-100 px-2.5 py-2">
                  <div className="flex items-center gap-1.5">
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-600 text-[9px] font-bold text-white">
                      {s.n}
                    </span>
                    <span className="text-[11px] font-bold text-slate-800">{s.t}</span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500 pl-5">{s.s}</div>
                </div>
              ))}
            </div>

            <div className="mt-5 rounded-xl bg-slate-900 px-4 py-3 text-white">
              <div className="text-[9px] font-bold uppercase tracking-widest text-slate-400">
                A4 Standard Rates
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-[10px] font-bold">
                <span>B&amp;W 1S: {formatCurrency(shop.rates.bw_single, shop.currency)}</span>
                <span>B&amp;W 2S: {formatCurrency(shop.rates.bw_double, shop.currency)}</span>
                <span>Color 1S: {formatCurrency(shop.rates.color_single, shop.currency)}</span>
                <span>Color 2S: {formatCurrency(shop.rates.color_double, shop.currency)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
