import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { QRCodeCanvas } from 'qrcode.react';
import {
  Ban,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  Loader2,
  MapPin,
  QrCode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AdminShopRecord, PaperSize, ShopAccountStatus } from '../../types';
import { apiRequest } from '../../lib/api';
import { formatCurrency, getRateForSpec } from '../../lib/pricing';
import { downloadQrPosterPdf, downloadQrPosterPng } from '../../lib/pdf';
import { AdminLayout } from './AdminLayout';

function AccountBadge({ status }: { status: ShopAccountStatus }) {
  const styles: Record<ShopAccountStatus, string> = {
    active: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    pending: 'bg-amber-50 text-amber-800 ring-amber-300',
    suspended: 'bg-rose-50 text-rose-700 ring-rose-200',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ring-inset ${styles[status]}`}>
      {status}
    </span>
  );
}

function ShopDetailsModal({ shop, onClose }: { shop: AdminShopRecord; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-slate-100 bg-slate-50 px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-extrabold text-slate-900">{shop.shop_name}</h3>
              <AccountBadge status={shop.account_status} />
            </div>
            <p className="mt-0.5 font-mono text-xs text-slate-500">/shop/{shop.slug}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
              <div className="text-slate-400 font-semibold uppercase text-[10px]">Owner</div>
              <div className="font-bold text-slate-900 mt-0.5">{shop.owner_name}</div>
              <div className="text-slate-500 truncate">{shop.owner_email}</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
              <div className="text-slate-400 font-semibold uppercase text-[10px]">Performance</div>
              <div className="font-mono font-bold text-slate-900 mt-0.5">
                {shop.total_orders} orders ({shop.completed_orders} done)
              </div>
              <div className="font-mono text-emerald-700 font-semibold">
                {formatCurrency(shop.gmv_completed, shop.currency)} GMV
              </div>
            </div>
          </div>

          {shop.location && (
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <MapPin className="h-4 w-4 text-slate-400 shrink-0" />
              <span>{shop.location}</span>
            </div>
          )}

          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Current Rate Card</h4>
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Type</th>
                    <th className="px-3 py-2 text-right font-semibold">A4</th>
                    <th className="px-3 py-2 text-right font-semibold">Legal</th>
                    <th className="px-3 py-2 text-right font-semibold">A3</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {[
                    { label: 'B&W Single', c: 'bw' as const, s: 'single' as const },
                    { label: 'B&W Double', c: 'bw' as const, s: 'double' as const },
                    { label: 'Color Single', c: 'color' as const, s: 'single' as const },
                    { label: 'Color Double', c: 'color' as const, s: 'double' as const },
                  ].map((r) => (
                    <tr key={r.label}>
                      <td className="px-3 py-2 font-sans font-semibold text-slate-800">{r.label}</td>
                      {(['A4', 'Legal', 'A3'] as PaperSize[]).map((sz) => (
                        <td key={sz} className="px-3 py-2 text-right font-semibold text-slate-700">
                          {formatCurrency(getRateForSpec(shop.rates, r.c, r.s, sz).unitRate, shop.currency)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <a
              href={`/shop/${shop.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline"
            >
              Open public storefront <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              onClick={onClose}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ShopQrModal({ shop, onClose }: { shop: AdminShopRecord; onClose: () => void }) {
  const hiddenWrapRef = useRef<HTMLDivElement>(null);
  const shopUrl = `${window.location.origin}/shop/${shop.slug}`;
  const getCanvas = () => hiddenWrapRef.current?.querySelector('canvas') as HTMLCanvasElement | null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 bg-slate-50">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 truncate">{shop.shop_name}</h3>
            <p className="text-[11px] font-mono text-slate-500 truncate">/shop/{shop.slug}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 text-center space-y-4">
          <div className="inline-flex rounded-2xl border-2 border-slate-200 bg-slate-50 p-4">
            <div className="rounded-xl bg-white p-3">
              <QRCodeCanvas value={shopUrl} size={196} level="H" includeMargin={false} bgColor="#ffffff" fgColor="#0f172a" />
            </div>
          </div>
          <div ref={hiddenWrapRef} className="hidden" aria-hidden="true">
            <QRCodeCanvas value={shopUrl} size={600} level="H" includeMargin={false} bgColor="#ffffff" fgColor="#0f172a" />
          </div>

          <div className="font-mono text-[11px] text-indigo-700 bg-indigo-50 rounded-full px-3 py-1.5 truncate">
            {shopUrl.replace(/^https?:\/\//, '')}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2">
            <button
              onClick={() => {
                const c = getCanvas();
                if (c) void downloadQrPosterPdf(c, shop, shopUrl, 'A4');
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
            >
              <FileDown className="h-3.5 w-3.5" />
              A4 PDF
            </button>
            <button
              onClick={() => {
                const c = getCanvas();
                if (c) downloadQrPosterPng(c, shop, shopUrl);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              PNG Poster
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AdminShopsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialStatus = (searchParams.get('status') || 'all') as 'all' | ShopAccountStatus;

  const [shops, setShops] = useState<AdminShopRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ShopAccountStatus>(
    ['active', 'pending', 'suspended'].includes(initialStatus) ? initialStatus : 'all'
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'emerald' | 'rose' } | null>(null);
  const [detailsShop, setDetailsShop] = useState<AdminShopRecord | null>(null);
  const [qrShop, setQrShop] = useState<AdminShopRecord | null>(null);

  const loadShops = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiRequest<{ shops: AdminShopRecord[] }>(`/api/admin/shops?${qs.toString()}`, {
        auth: true,
      });
      setShops(res.shops);
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Failed to load shops', tone: 'rose' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => void loadShops(), 150);
    return () => clearTimeout(t);
  }, [loadShops]);

  const showNotice = (text: string, tone: 'emerald' | 'rose' = 'emerald') => {
    setMessage({ text, tone });
    setTimeout(() => setMessage(null), 4000);
  };

  const updateShop = async (shop: AdminShopRecord, patch: Partial<{ account_status: ShopAccountStatus; is_open: boolean }>) => {
    setBusyId(shop.id);
    try {
      const res = await apiRequest<{ shop: AdminShopRecord }>(`/api/admin/shops/${shop.id}`, {
        method: 'PATCH',
        auth: true,
        body: JSON.stringify(patch),
      });
      setShops((prev) => prev.map((s) => (s.id === shop.id ? res.shop : s)));
      if (patch.account_status) {
        showNotice(`"${shop.shop_name}" status updated to ${patch.account_status.toUpperCase()}.`);
      } else if (patch.is_open !== undefined) {
        showNotice(`"${shop.shop_name}" forced ${patch.is_open ? 'OPEN' : 'CLOSED'}.`);
      }
      if (statusFilter !== 'all' && patch.account_status && patch.account_status !== statusFilter) {
        void loadShops();
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Update failed', 'rose');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (shop: AdminShopRecord) => {
    const ok = window.confirm(
      `Permanently delete "${shop.shop_name}" (${shop.owner_email})?\n\nThis removes the shop, its owner account, all order records, and uploaded files.`
    );
    if (!ok) return;
    setBusyId(shop.id);
    try {
      await apiRequest(`/api/admin/shops/${shop.id}`, { method: 'DELETE', auth: true });
      setShops((prev) => prev.filter((s) => s.id !== shop.id));
      showNotice(`Deleted "${shop.shop_name}" and all associated files.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Delete failed', 'rose');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminLayout
      title="Shops Directory"
      subtitle="Approve, suspend, force open/close, inspect rate cards, or download QR posters"
    >
      <div className="space-y-4">
        {message && (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
              message.tone === 'emerald'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {message.text}
          </div>
        )}

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search shop name, owner, email, or city..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(['all', 'active', 'pending', 'suspended'] as const).map((st) => (
              <button
                key={st}
                onClick={() => {
                  setStatusFilter(st);
                  if (st === 'all') {
                    searchParams.delete('status');
                    setSearchParams(searchParams, { replace: true });
                  } else {
                    setSearchParams({ status: st }, { replace: true });
                  }
                }}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold capitalize transition ${
                  statusFilter === st
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3.5 py-3 font-bold">Shop &amp; Location</th>
                  <th className="px-3 py-3 font-bold">Owner &amp; Email</th>
                  <th className="px-3 py-3 font-bold hidden xl:table-cell">Registered</th>
                  <th className="px-2.5 py-3 font-bold text-center">Orders</th>
                  <th className="px-3 py-3 font-bold">Status</th>
                  <th className="px-3.5 py-3 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && shops.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-16 text-center text-slate-400">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin mb-2" />
                      Loading shops...
                    </td>
                  </tr>
                ) : shops.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-14 text-center text-slate-400">
                      No shops match your current filter.
                    </td>
                  </tr>
                ) : (
                  shops.map((shop) => {
                    const busy = busyId === shop.id;
                    return (
                      <tr key={shop.id} className="hover:bg-slate-50/70 align-middle">
                        <td className="px-3.5 py-3">
                          <div className="font-bold text-slate-900">{shop.shop_name}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[190px]">
                            {shop.location || 'No location provided'}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-slate-800">{shop.owner_name}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[180px]">{shop.owner_email}</div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-slate-500 font-mono text-[11px] hidden xl:table-cell">
                          {new Date(shop.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-2.5 py-3 text-center font-mono font-bold text-slate-900">
                          {shop.total_orders}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <AccountBadge status={shop.account_status} />
                            <button
                              disabled={busy || shop.account_status !== 'active'}
                              onClick={() => void updateShop(shop, { is_open: !shop.is_open })}
                              title={
                                shop.account_status !== 'active'
                                  ? 'Approve shop first to open storefront'
                                  : 'Force toggle Open / Closed'
                              }
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset transition disabled:opacity-50 ${
                                shop.is_open
                                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
                                  : 'bg-slate-100 text-slate-600 ring-slate-200 hover:bg-slate-200'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${shop.is_open ? 'bg-emerald-500' : 'bg-slate-400'}`}
                              />
                              {shop.is_open ? 'Open' : 'Closed'}
                            </button>
                          </div>
                        </td>
                        <td className="px-3.5 py-3 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => setDetailsShop(shop)}
                              title="View details & rate card"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => setQrShop(shop)}
                              title="Preview / Download QR Code"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600"
                            >
                              <QrCode className="h-3.5 w-3.5" />
                            </button>

                            {shop.account_status !== 'active' && (
                              <button
                                disabled={busy}
                                onClick={() => void updateShop(shop, { account_status: 'active', is_open: true })}
                                title="Approve / Activate shop"
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Approve
                              </button>
                            )}

                            {shop.account_status === 'active' && (
                              <button
                                disabled={busy}
                                onClick={() => void updateShop(shop, { account_status: 'suspended' })}
                                title="Suspend / Ban shop"
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                              >
                                <Ban className="h-3 w-3" />
                                Suspend
                              </button>
                            )}

                            <button
                              disabled={busy}
                              onClick={() => void handleDelete(shop)}
                              title="Delete shop"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 disabled:opacity-60"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {detailsShop && <ShopDetailsModal shop={detailsShop} onClose={() => setDetailsShop(null)} />}
      {qrShop && <ShopQrModal shop={qrShop} onClose={() => setQrShop(null)} />}
    </AdminLayout>
  );
}
