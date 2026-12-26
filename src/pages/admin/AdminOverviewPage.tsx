import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  FileStack,
  HardDrive,
  IndianRupee,
  Loader2,
  Printer,
  RefreshCw,
  Store,
} from 'lucide-react';
import type { AdminOverviewResponse } from '../../types';
import { apiRequest } from '../../lib/api';
import { formatCurrency, formatFileSize, formatRelativeTime } from '../../lib/pricing';
import { OrderStatusPill } from '../../components/StatusPill';
import { AdminLayout } from './AdminLayout';

function AccountStatusBadge({ status }: { status: 'active' | 'pending' | 'suspended' }) {
  const styles = {
    active: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    pending: 'bg-amber-50 text-amber-800 ring-amber-200',
    suspended: 'bg-rose-50 text-rose-700 ring-rose-200',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ring-inset ${styles[status]}`}>
      {status}
    </span>
  );
}

export function AdminOverviewPage() {
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<AdminOverviewResponse>('/api/admin/overview', { auth: true });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load platform overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminLayout
      title="Platform Overview"
      subtitle="Global metrics across all registered Qrint print shops"
      actions={
        <button
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      }
    >
      {loading && !data ? (
        <div className="flex items-center justify-center py-24 text-sm text-slate-500 gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading platform analytics...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">{error}</div>
      ) : data ? (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Registered Shops</span>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Store className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 font-mono text-3xl font-extrabold text-slate-900">{data.kpis.total_shops}</div>
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                  {data.kpis.active_shops} Active
                </span>
                <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-amber-800">
                  {data.kpis.pending_shops} Pending
                </span>
                <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-rose-700">
                  {data.kpis.suspended_shops} Suspended
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Orders Processed</span>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <Printer className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 font-mono text-3xl font-extrabold text-slate-900">{data.kpis.orders_all_time}</div>
              <div className="mt-2 text-xs text-slate-500">
                <strong className="font-mono text-slate-800">{data.kpis.orders_today}</strong> orders placed today
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Pages &amp; GMV</span>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <IndianRupee className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 font-mono text-3xl font-extrabold text-slate-900">
                {formatCurrency(data.kpis.platform_gmv, '₹')}
              </div>
              <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                <FileStack className="h-3.5 w-3.5 text-slate-400" />
                <strong className="font-mono text-slate-800">{data.kpis.pages_printed}</strong> completed pages printed
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Active Storage</span>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <HardDrive className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 font-mono text-3xl font-extrabold text-slate-900">
                {formatFileSize(data.kpis.active_storage_bytes)}
              </div>
              <div className="mt-2 text-xs text-slate-500">
                <strong className="font-mono text-slate-800">{data.kpis.active_files_count}</strong> active files
                {data.kpis.expired_files_count + data.kpis.orphaned_files_count > 0 && (
                  <span className="ml-1.5 font-semibold text-amber-700">
                    • {data.kpis.expired_files_count + data.kpis.orphaned_files_count} reclaimable
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Action Alerts */}
          {(data.kpis.pending_shops > 0 || data.kpis.expired_files_count > 0 || data.kpis.orphaned_files_count > 0) && (
            <div className="grid gap-3 md:grid-cols-2">
              {data.kpis.pending_shops > 0 && (
                <Link
                  to="/admin/shops?status=pending"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 hover:bg-amber-50 transition"
                >
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-amber-950">
                        {data.kpis.pending_shops} shop{data.kpis.pending_shops === 1 ? '' : 's'} awaiting approval
                      </div>
                      <div className="text-xs text-amber-800/80">
                        Review and verify pending shops so they can start accepting QR orders.
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-amber-700 shrink-0" />
                </Link>
              )}

              {(data.kpis.expired_files_count > 0 || data.kpis.orphaned_files_count > 0) && (
                <Link
                  to="/admin/maintenance"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 hover:bg-indigo-50 transition"
                >
                  <div className="flex items-start gap-3">
                    <HardDrive className="h-5 w-5 text-indigo-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-indigo-950">
                        {data.kpis.expired_files_count + data.kpis.orphaned_files_count} expired / orphaned file
                        {data.kpis.expired_files_count + data.kpis.orphaned_files_count === 1 ? '' : 's'} detected
                      </div>
                      <div className="text-xs text-indigo-800/80">
                        Reclaim {formatFileSize(data.kpis.reclaimable_bytes)} and enforce 24-hour customer privacy.
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-indigo-700 shrink-0" />
                </Link>
              )}
            </div>
          )}

          {/* Tables */}
          <div className="grid gap-6 xl:grid-cols-2">
            {/* Recent Shops */}
            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <h2 className="text-sm font-extrabold text-slate-900">Recently Registered Shops</h2>
                <Link to="/admin/shops" className="text-xs font-semibold text-indigo-600 hover:text-indigo-700">
                  View all →
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5 font-bold">Shop</th>
                      <th className="px-4 py-2.5 font-bold">Owner</th>
                      <th className="px-4 py-2.5 font-bold">Orders</th>
                      <th className="px-4 py-2.5 font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.recent_shops.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <div className="font-bold text-slate-900">{s.shop_name}</div>
                          <div className="font-mono text-[10px] text-slate-400">/shop/{s.slug}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{s.owner_name}</td>
                        <td className="px-4 py-3 font-mono font-bold text-slate-800">{s.total_orders}</td>
                        <td className="px-4 py-3">
                          <AccountStatusBadge status={s.account_status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Recent Orders */}
            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <h2 className="text-sm font-extrabold text-slate-900">Recent Platform Orders</h2>
                <span className="text-[11px] font-medium text-slate-400">Latest 6</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5 font-bold">Token</th>
                      <th className="px-4 py-2.5 font-bold">Shop</th>
                      <th className="px-4 py-2.5 font-bold text-right">Amount</th>
                      <th className="px-4 py-2.5 font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.recent_orders.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <div className="font-mono font-extrabold text-slate-900">{o.token_label}</div>
                          <div className="text-[10px] text-slate-400">
                            {o.customer_name} • {formatRelativeTime(o.created_at)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700 font-medium truncate max-w-[160px]">{o.shop_name}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                          {formatCurrency(o.total_price, o.currency)}
                        </td>
                        <td className="px-4 py-3">
                          <OrderStatusPill status={o.order_status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      ) : null}
    </AdminLayout>
  );
}
