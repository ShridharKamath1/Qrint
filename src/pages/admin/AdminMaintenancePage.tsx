import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileWarning, HardDrive, Loader2, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import type { AdminMaintenanceResponse } from '../../types';
import { apiRequest } from '../../lib/api';
import { formatFileSize, formatRelativeTime } from '../../lib/pricing';
import { OrderStatusPill } from '../../components/StatusPill';
import { AdminLayout } from './AdminLayout';

export function AdminMaintenancePage() {
  const [data, setData] = useState<AdminMaintenanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [purging, setPurging] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'emerald' | 'rose' } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AdminMaintenanceResponse>('/api/admin/maintenance', { auth: true });
      setData(res);
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'Failed to load storage metrics', tone: 'rose' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePurge = async () => {
    if (!data) return;
    const totalCount = data.summary.expired_files_count + data.summary.orphaned_files_count;
    if (totalCount === 0) {
      setNotice({ text: 'Storage is already clean — no expired or orphaned files found.', tone: 'emerald' });
      return;
    }

    const ok = window.confirm(
      `Permanently purge ${totalCount} expired/orphaned file${totalCount === 1 ? '' : 's'} (${formatFileSize(data.summary.reclaimable_bytes)})?\n\nThis action cannot be undone.`
    );
    if (!ok) return;

    setPurging(true);
    try {
      const res = await apiRequest<{
        purged_expired_count: number;
        purged_orphaned_count: number;
        reclaimed_bytes: number;
        maintenance: AdminMaintenanceResponse;
      }>('/api/admin/maintenance/purge', {
        method: 'POST',
        auth: true,
      });
      setData(res.maintenance);
      setNotice({
        text: `Purged ${res.purged_expired_count} expired and ${res.purged_orphaned_count} orphaned files — reclaimed ${formatFileSize(res.reclaimed_bytes)}.`,
        tone: 'emerald',
      });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'Purge failed', tone: 'rose' });
    } finally {
      setPurging(false);
    }
  };

  const totalReclaimable = data ? data.summary.expired_files_count + data.summary.orphaned_files_count : 0;

  return (
    <AdminLayout
      title="Global Storage & Privacy Maintenance"
      subtitle="Audit and purge customer documents older than 24 hours and orphaned Supabase Storage objects"
      actions={
        <div className="flex items-center gap-2">
          <button
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Rescan
          </button>
          <button
            onClick={() => void handlePurge()}
            disabled={purging || loading || totalReclaimable === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-rose-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {purging ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            Purge Expired Files
          </button>
        </div>
      }
    >
      {loading && !data ? (
        <div className="flex items-center justify-center py-24 text-sm text-slate-500 gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Scanning cloud storage...
        </div>
      ) : data ? (
        <div className="space-y-6">
          {notice && (
            <div
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
                notice.tone === 'emerald'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {notice.text}
            </div>
          )}

          {/* Summary Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Active Storage</div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900">
                {formatFileSize(data.summary.active_storage_bytes)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">{data.summary.active_files_count} files tracked</div>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Expired (&gt;24h)</div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900">
                {data.summary.expired_files_count}
              </div>
              <div className="text-[11px] text-amber-700/80 mt-0.5">
                {formatFileSize(data.summary.expired_storage_bytes)} eligible
              </div>
            </div>
            <div className="rounded-2xl border border-rose-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Orphaned in Storage</div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900">
                {data.summary.orphaned_files_count}
              </div>
              <div className="text-[11px] text-rose-700/80 mt-0.5">
                {formatFileSize(data.summary.orphaned_storage_bytes)} unreferenced
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Reclaimable Total</div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-900">
                {formatFileSize(data.summary.reclaimable_bytes)}
              </div>
              <div className="text-[11px] text-emerald-700 mt-0.5">
                {totalReclaimable === 0
                  ? 'All clean'
                  : `${totalReclaimable} file${totalReclaimable === 1 ? '' : 's'} ready to purge`}
              </div>
            </div>
          </div>

          {/* Expired (>24h) Files Table */}
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <FileWarning className="h-4 w-4 text-amber-600" />
                <h2 className="text-sm font-extrabold text-slate-900">Expired Customer Files (&gt;24 Hours Old)</h2>
              </div>
              <span className="font-mono text-xs font-bold text-slate-500">
                {data.expired_files.length} file{data.expired_files.length === 1 ? '' : 's'}
              </span>
            </div>

            {data.expired_files.length === 0 ? (
              <div className="py-12 text-center">
                <ShieldCheck className="mx-auto h-9 w-9 text-emerald-500 mb-2" />
                <div className="text-sm font-bold text-slate-900">No expired customer files</div>
                <p className="text-xs text-slate-500 mt-0.5">All documents older than 24 hours have been cleared.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5 font-bold">Document</th>
                      <th className="px-4 py-2.5 font-bold">Shop</th>
                      <th className="px-4 py-2.5 font-bold">Order</th>
                      <th className="px-4 py-2.5 font-bold">Age</th>
                      <th className="px-4 py-2.5 font-bold text-right">Size</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.expired_files.map((f) => (
                      <tr key={f.item_id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <div className="font-bold text-slate-900">{f.file_name}</div>
                          <div className="text-[10px] text-slate-400">
                            {f.customer_name} • {f.exists_on_disk ? 'Stored in bucket' : 'DB reference only'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700 font-medium">{f.shop_name}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-900">{f.token_label}</span>
                            <OrderStatusPill status={f.order_status} />
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap font-mono text-amber-700 font-bold">
                          {f.age_hours}h ago
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-700">
                          {formatFileSize(f.file_size)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Orphaned Files Table */}
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-rose-600" />
                <h2 className="text-sm font-extrabold text-slate-900">Orphaned Storage Objects</h2>
              </div>
              <span className="font-mono text-xs font-bold text-slate-500">
                {data.orphaned_files.length} file{data.orphaned_files.length === 1 ? '' : 's'}
              </span>
            </div>

            {data.orphaned_files.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Zero unreferenced files found in storage.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5 font-bold">Stored Filename</th>
                      <th className="px-4 py-2.5 font-bold">Modified</th>
                      <th className="px-4 py-2.5 font-bold text-right">Size</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.orphaned_files.map((o) => (
                      <tr key={o.stored_name} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-mono font-semibold text-slate-800">{o.stored_name}</td>
                        <td className="px-4 py-3 text-slate-500">{formatRelativeTime(o.modified_at)}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-700">
                          {formatFileSize(o.file_size)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </AdminLayout>
  );
}
