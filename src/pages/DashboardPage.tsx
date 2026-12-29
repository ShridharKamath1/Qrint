import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  BellOff,
  CheckCircle2,
  Columns3,
  Download,
  ExternalLink,
  Eye,
  FileText,
  IndianRupee,
  LayoutList,
  Loader2,
  LogOut,
  Printer,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type { OrderItem, OrderStatus, PrintOrder, Shop, User } from '../types';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { useAuth } from '../lib/auth';
import { getSocket } from '../lib/socket';
import { playNewOrderChime } from '../lib/sound';
import { formatCurrency, formatFileSize, formatRelativeTime } from '../lib/pricing';
import { QrintLogo } from '../components/QrintLogo';
import { PrintSpecBadges } from '../components/PrintSpecBadges';
import { OrderStatusPill, PaymentStatusPill } from '../components/StatusPill';
import { FilePreviewModal, triggerDirectPrint } from '../components/FilePreviewModal';
import { PricingPanel } from '../components/PricingPanel';
import { QrCodePanel } from '../components/QrCodePanel';
import { SettingsPanel } from '../components/SettingsPanel';

type TabKey = 'orders' | 'pricing' | 'qr' | 'settings';
type ViewMode = 'kanban' | 'table';

interface ToastMessage {
  id: string;
  title: string;
  subtitle: string;
  tone: 'indigo' | 'emerald' | 'rose';
}

export function DashboardPage() {
  const navigate = useNavigate();
  const { user, shop, token, logout, setShop, setUser } = useAuth();

  const [tab, setTab] = useState<TabKey>('orders');
  const [viewMode, setViewMode] = useState<ViewMode>('kanban');
  const [orders, setOrders] = useState<PrintOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [search, setSearch] = useState('');
  const [connected, setConnected] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [togglingShop, setTogglingShop] = useState(false);
  const [cleaningUp, setCleaningUp] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [freshOrderIds, setFreshOrderIds] = useState<Set<string>>(new Set());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [previewTarget, setPreviewTarget] = useState<{
    item: OrderItem;
    tokenLabel: string;
    customerName: string;
  } | null>(null);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      const res = await apiRequest<{ orders: PrintOrder[] }>('/api/orders', { auth: true });
      setOrders(res.orders);
    } catch (err) {
      pushToast({
        title: 'Could not load orders',
        subtitle: err instanceof Error ? err.message : 'Please refresh',
        tone: 'rose',
      });
    } finally {
      setLoadingOrders(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (!token) return;
    void fetchOrders();
  }, [token, fetchOrders]);

  // Real-time Socket.io subscriptions
  useEffect(() => {
    if (!token || !shop) return;
    const socket = getSocket();

    const joinRoom = () => {
      setConnected(true);
      socket.emit('join:shop-owner', token);
    };

    const onDisconnect = () => setConnected(false);

    const onOrderCreated = (order: PrintOrder) => {
      setOrders((prev) => {
        if (prev.some((o) => o.id === order.id)) return prev;
        return [order, ...prev];
      });
      setFreshOrderIds((prev) => new Set(prev).add(order.id));
      setTimeout(() => {
        setFreshOrderIds((prev) => {
          const next = new Set(prev);
          next.delete(order.id);
          return next;
        });
      }, 4500);

      if (soundRef.current) playNewOrderChime();
      pushToast({
        title: `New Print Order ${order.token_label}`,
        subtitle: `${order.customer_name} • ${order.items.length} file${order.items.length === 1 ? '' : 's'} • ${formatCurrency(order.total_price, shop.currency)}`,
        tone: 'indigo',
      });
    };

    const onOrderUpdated = (order: PrintOrder) => {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? order : o)));
    };

    const onShopUpdated = (updatedShop: Shop) => {
      setShop(updatedShop);
    };

    if (socket.connected) joinRoom();
    socket.on('connect', joinRoom);
    socket.on('disconnect', onDisconnect);
    socket.on('order:created', onOrderCreated);
    socket.on('order:updated', onOrderUpdated);
    socket.on('shop:updated', onShopUpdated);

    return () => {
      socket.off('connect', joinRoom);
      socket.off('disconnect', onDisconnect);
      socket.off('order:created', onOrderCreated);
      socket.off('order:updated', onOrderUpdated);
      socket.off('shop:updated', onShopUpdated);
    };
  }, [token, shop?.id, pushToast, setShop]);

  const isRestricted = shop ? shop.account_status !== 'active' : false;

  const handleToggleShopOpen = async () => {
    if (!shop || togglingShop || isRestricted) return;
    setTogglingShop(true);
    try {
      const res = await apiRequest<{ user: User; shop: Shop }>('/api/shop', {
        method: 'PUT',
        auth: true,
        body: JSON.stringify({ is_open: !shop.is_open }),
      });
      setShop(res.shop);
      pushToast({
        title: res.shop.is_open ? 'Shop is now OPEN' : 'Shop is now CLOSED',
        subtitle: res.shop.is_open
          ? 'Customers can upload files and submit orders.'
          : 'New uploads are paused until you reopen.',
        tone: res.shop.is_open ? 'emerald' : 'rose',
      });
    } finally {
      setTogglingShop(false);
    }
  };

  const updateOrder = async (
    orderId: string,
    patch: Partial<{ order_status: OrderStatus; payment_status: 'paid' | 'unpaid' }>
  ) => {
    setBusyOrderId(orderId);
    try {
      const res = await apiRequest<{ order: PrintOrder }>(`/api/orders/${orderId}`, {
        method: 'PATCH',
        auth: true,
        body: JSON.stringify(patch),
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
    } catch (err) {
      pushToast({
        title: 'Update failed',
        subtitle: err instanceof Error ? err.message : 'Please try again',
        tone: 'rose',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleDeleteOrderFiles = async (order: PrintOrder) => {
    const ok = window.confirm(
      `Permanently delete uploaded files for ${order.token_label} (${order.customer_name})?\n\nBilling record and token history will remain.`
    );
    if (!ok) return;
    setBusyOrderId(order.id);
    try {
      const res = await apiRequest<{ order: PrintOrder }>(`/api/orders/${order.id}/files`, {
        method: 'DELETE',
        auth: true,
      });
      setOrders((prev) => prev.map((o) => (o.id === order.id ? res.order : o)));
      pushToast({
        title: `Files wiped for ${order.token_label}`,
        subtitle: 'Customer documents permanently removed from storage.',
        tone: 'emerald',
      });
    } catch (err) {
      pushToast({
        title: 'Delete failed',
        subtitle: err instanceof Error ? err.message : 'Please try again',
        tone: 'rose',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleBulkCleanup = async () => {
    const eligible = orders.filter(
      (o) => !o.files_deleted && (o.order_status === 'completed' || o.order_status === 'cancelled')
    ).length;
    if (eligible === 0) {
      pushToast({ title: 'Already clean', subtitle: 'No completed/cancelled files waiting to be deleted.', tone: 'emerald' });
      return;
    }
    const ok = window.confirm(
      `Permanently delete uploaded files from ${eligible} completed/cancelled order${eligible === 1 ? '' : 's'}?`
    );
    if (!ok) return;
    setCleaningUp(true);
    try {
      const res = await apiRequest<{ cleanedOrders: number }>('/api/orders/cleanup', {
        method: 'POST',
        auth: true,
      });
      await fetchOrders();
      pushToast({
        title: 'Privacy cleanup complete',
        subtitle: `Deleted files from ${res.cleanedOrders} order${res.cleanedOrders === 1 ? '' : 's'}.`,
        tone: 'emerald',
      });
    } finally {
      setCleaningUp(false);
    }
  };

  const stats = useMemo(() => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const pending = orders.filter((o) => o.order_status === 'pending').length;
    const printing = orders.filter((o) => o.order_status === 'printing').length;
    const completed = orders.filter((o) => o.order_status === 'completed').length;
    const revenue = orders
      .filter((o) => o.order_status !== 'cancelled' && (o.order_date === todayStr || o.payment_status === 'paid'))
      .reduce((sum, o) => sum + o.total_price, 0);
    const cleanableFiles = orders.filter(
      (o) => !o.files_deleted && (o.order_status === 'completed' || o.order_status === 'cancelled')
    ).length;
    return { pending, printing, completed, revenue, cleanableFiles };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.order_status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.token_label.toLowerCase().includes(q) ||
        String(o.token_number).includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.customer_note.toLowerCase().includes(q) ||
        o.items.some((i) => i.file_name.toLowerCase().includes(q))
      );
    });
  }, [orders, statusFilter, search]);

  if (!user || !shop) return null;

  const renderOrderCard = (order: PrintOrder) => {
    const isFresh = freshOrderIds.has(order.id);
    const isBusy = busyOrderId === order.id;

    return (
      <div
        key={order.id}
        className={`rounded-2xl border bg-white p-4 shadow-xs transition ${
          isFresh
            ? 'border-indigo-400 animate-new-order ring-1 ring-indigo-200'
            : order.order_status === 'pending'
              ? 'border-amber-200/90'
              : order.order_status === 'printing'
                ? 'border-blue-200/90'
                : 'border-slate-200'
        }`}
      >
        {/* Top Row: Token, Name, Price */}
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-1.5">
              <span className="font-mono text-base font-extrabold text-slate-900 tracking-tight">
                {order.token_label}
              </span>
              {order.customer_pin && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                  PIN {order.customer_pin}
                </span>
              )}
              <button
                onClick={() =>
                  void updateOrder(order.id, {
                    payment_status: order.payment_status === 'paid' ? 'unpaid' : 'paid',
                  })
                }
                disabled={isBusy}
                title="Click to toggle payment status"
                className="hover:opacity-80 transition"
              >
                <PaymentStatusPill status={order.payment_status} />
              </button>
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-800 truncate">{order.customer_name}</span>
              <span className="text-slate-300">•</span>
              <span className="text-slate-400 shrink-0">{formatRelativeTime(order.created_at)}</span>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="font-mono text-lg font-extrabold text-slate-900 leading-none">
              {formatCurrency(order.total_price, shop.currency)}
            </div>
            <div className="mt-1 text-[10px] font-medium text-slate-400">
              {order.items.length} file{order.items.length === 1 ? '' : 's'}
            </div>
          </div>
        </div>

        {/* Customer Special Note */}
        {order.customer_note && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
            <span className="font-bold uppercase tracking-wide text-[10px] mr-1.5">Note:</span>
            {order.customer_note}
          </div>
        )}

        {/* Files */}
        <div className="mt-3 space-y-2.5">
          {order.items.map((item) => (
            <div key={item.id} className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <FileText className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate" title={item.file_name}>
                      {item.file_name}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      {item.effective_pages} pg × {item.copies} {item.copies === 1 ? 'copy' : 'copies'} ={' '}
                      <span className="font-bold text-slate-700">
                        {formatCurrency(item.item_price, shop.currency)}
                      </span>
                      {!item.file_deleted && ` • ${formatFileSize(item.file_size)}`}
                    </div>
                  </div>
                </div>

                {!item.file_deleted && item.file_url ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() =>
                        setPreviewTarget({
                          item,
                          tokenLabel: order.token_label,
                          customerName: order.customer_name,
                        })
                      }
                      title="Preview file"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600 transition"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!item.file_url) return;
                        void downloadAuthenticatedFile(item.file_url, item.file_name).catch((err) => {
                          pushToast({
                            title: 'Download failed',
                            subtitle: err instanceof Error ? err.message : 'Please try again',
                            tone: 'rose',
                          });
                        });
                      }}
                      title="Download file"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600 transition"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void triggerDirectPrint(item).catch((err) => {
                          pushToast({
                            title: 'Print failed',
                            subtitle: err instanceof Error ? err.message : 'Please try again',
                            tone: 'rose',
                          });
                        });
                      }}
                      title="Direct Browser Print"
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-slate-900 px-2 text-[10px] font-bold text-white hover:bg-indigo-600 transition"
                    >
                      <Printer className="h-3 w-3" />
                      Print
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                    <ShieldCheck className="h-3 w-3" /> Wiped
                  </span>
                )}
              </div>

              <div className="mt-2">
                <PrintSpecBadges item={item} compact />
              </div>
            </div>
          ))}
        </div>

        {/* Actions */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
          {order.order_status === 'pending' && (
            <>
              <button
                disabled={isBusy || isRestricted}
                onClick={() => void updateOrder(order.id, { order_status: 'printing', payment_status: 'paid' })}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition disabled:opacity-60"
              >
                <Printer className="h-3.5 w-3.5" />
                Paid &amp; Print
              </button>
              <button
                disabled={isBusy || isRestricted}
                onClick={() => void updateOrder(order.id, { order_status: 'cancelled' })}
                className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition disabled:opacity-60"
                title="Reject / Cancel order"
              >
                <XCircle className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          {order.order_status === 'printing' && (
            <button
              disabled={isBusy || isRestricted}
              onClick={() => void updateOrder(order.id, { order_status: 'completed' })}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Mark Ready / Completed
            </button>
          )}

          {(order.order_status === 'completed' || order.order_status === 'cancelled') && (
            <div className="flex w-full items-center justify-between gap-2">
              <OrderStatusPill status={order.order_status} />
              {!order.files_deleted ? (
                <button
                  disabled={isBusy || isRestricted}
                  onClick={() => void handleDeleteOrderFiles(order)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 transition disabled:opacity-60"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete Files
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                  <ShieldCheck className="h-3.5 w-3.5" /> Files Deleted
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Live Toast Stack */}
      <div className="fixed bottom-4 right-4 z-40 flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto animate-slide-in rounded-xl border bg-white p-3.5 shadow-lg flex items-start gap-3 ${
              t.tone === 'indigo'
                ? 'border-indigo-200 ring-1 ring-indigo-100'
                : t.tone === 'emerald'
                  ? 'border-emerald-200'
                  : 'border-rose-200'
            }`}
          >
            <div
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                t.tone === 'indigo'
                  ? 'bg-indigo-100 text-indigo-600'
                  : t.tone === 'emerald'
                    ? 'bg-emerald-100 text-emerald-600'
                    : 'bg-rose-100 text-rose-600'
              }`}
            >
              {t.tone === 'indigo' ? (
                <Sparkles className="h-4 w-4" />
              ) : t.tone === 'emerald' ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <XCircle className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900">{t.title}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{t.subtitle}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/" className="shrink-0">
              <QrintLogo size="sm" />
            </Link>
            <span className="hidden sm:block h-5 w-px bg-slate-200" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-extrabold text-slate-900 truncate">{shop.shop_name}</h1>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    connected
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                  title={connected ? 'Real-time order updates active' : 'Reconnecting...'}
                >
                  {connected ? <Wifi className="h-2.5 w-2.5" /> : <WifiOff className="h-2.5 w-2.5" />}
                  {connected ? 'LIVE' : 'SYNC'}
                </span>
              </div>
              <a
                href={`/shop/${shop.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-indigo-600 hover:underline truncate max-w-[220px]"
              >
                /shop/{shop.slug}
                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
              </a>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Open / Closed Live Toggle */}
            <button
              onClick={() => void handleToggleShopOpen()}
              disabled={togglingShop || isRestricted}
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold transition ring-1 ring-inset disabled:opacity-60 ${
                shop.is_open
                  ? 'bg-emerald-50 text-emerald-800 ring-emerald-300 hover:bg-emerald-100'
                  : 'bg-rose-50 text-rose-800 ring-rose-300 hover:bg-rose-100'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${shop.is_open ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}
              />
              {shop.is_open ? 'Shop Open' : 'Shop Closed'}
            </button>

            {/* Sound Alert Toggle */}
            <button
              onClick={() => setSoundEnabled((v) => !v)}
              title={soundEnabled ? 'Mute new order chime' : 'Enable new order chime'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                soundEnabled
                  ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
                  : 'border-slate-200 bg-white text-slate-400'
              }`}
            >
              {soundEnabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>

            <button
              onClick={() => {
                logout();
                navigate('/');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 flex items-center gap-1 overflow-x-auto">
          {[
            { key: 'orders' as TabKey, label: 'Live Orders', icon: Printer, badge: stats.pending },
            { key: 'qr' as TabKey, label: 'QR Code & Poster', icon: QrCode },
            { key: 'pricing' as TabKey, label: 'Pricing Engine', icon: IndianRupee },
            { key: 'settings' as TabKey, label: 'Shop Settings', icon: Settings },
          ].map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={`relative inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-bold transition ${
                  active
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <item.icon className="h-3.5 w-3.5" />
                {item.label}
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white leading-none">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {isRestricted && (
          <div className="mb-5 flex items-start gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3.5 text-rose-900">
            <XCircle className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
            <div>
              <div className="text-sm font-extrabold">
                {shop.account_status === 'pending'
                  ? 'Shop Pending Approval'
                  : 'Shop Suspended by Qrint Administration'}
              </div>
              <p className="mt-0.5 text-xs text-rose-800">
                {shop.account_status === 'pending'
                  ? 'Your public QR page is unavailable to customers and order/settings actions are restricted until a Super Admin approves your shop.'
                  : 'Your public QR ordering page is blocked and dashboard actions are restricted. Contact Qrint support for reinstatement.'}
              </p>
            </div>
          </div>
        )}
        {tab === 'orders' && (
          <div className="space-y-5">
            {/* KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="rounded-2xl border border-amber-200/80 bg-white p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Pending Approval</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900">{stats.pending}</div>
              </div>
              <div className="rounded-2xl border border-blue-200/80 bg-white p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Approved &amp; Printing</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900">{stats.printing}</div>
              </div>
              <div className="rounded-2xl border border-emerald-200/80 bg-white p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Completed Jobs</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900">{stats.completed}</div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Revenue Today</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900">
                  {formatCurrency(stats.revenue, shop.currency)}
                </div>
              </div>
            </div>

            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                <div className="relative flex-1 max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search #Q-104, name, file..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>

                {viewMode === 'table' && (
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {(['all', 'pending', 'printing', 'completed', 'cancelled'] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() => setStatusFilter(st)}
                        className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold capitalize transition ${
                          statusFilter === st
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {stats.cleanableFiles > 0 && !isRestricted && (
                  <button
                    onClick={() => void handleBulkCleanup()}
                    disabled={cleaningUp}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition disabled:opacity-60"
                  >
                    {cleaningUp ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    Wipe {stats.cleanableFiles} Done Files
                  </button>
                )}

                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                  <button
                    onClick={() => setViewMode('kanban')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                      viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <Columns3 className="h-3.5 w-3.5" />
                    Board
                  </button>
                  <button
                    onClick={() => setViewMode('table')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                      viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <LayoutList className="h-3.5 w-3.5" />
                    Table
                  </button>
                </div>
              </div>
            </div>

            {loadingOrders ? (
              <div className="flex items-center justify-center py-24 text-slate-500 text-sm gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading live queue...
              </div>
            ) : orders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center px-6">
                <QrCode className="mx-auto h-10 w-10 text-indigo-400 mb-3" />
                <h3 className="text-base font-bold text-slate-900">Waiting for your first QR order</h3>
                <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
                  Share your shop link or scan the QR poster to submit a test order — it will appear here instantaneously with a chime!
                </p>
                <div className="mt-5 flex justify-center gap-2">
                  <button
                    onClick={() => setTab('qr')}
                    className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    View QR Poster
                  </button>
                  <a
                    href={`/shop/${shop.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Open Customer View
                  </a>
                </div>
              </div>
            ) : viewMode === 'kanban' ? (
              <div className="grid gap-4 lg:grid-cols-3 items-start">
                {(
                  [
                    {
                      key: 'pending' as OrderStatus,
                      title: 'Pending Payment / Approval',
                      headerClass: 'bg-amber-50 border-amber-200 text-amber-900',
                      countClass: 'bg-amber-500 text-white',
                    },
                    {
                      key: 'printing' as OrderStatus,
                      title: 'Approved & Printing',
                      headerClass: 'bg-blue-50 border-blue-200 text-blue-900',
                      countClass: 'bg-blue-600 text-white',
                    },
                    {
                      key: 'completed' as OrderStatus,
                      title: 'Completed & Ready',
                      headerClass: 'bg-emerald-50 border-emerald-200 text-emerald-900',
                      countClass: 'bg-emerald-600 text-white',
                    },
                  ]
                ).map((col) => {
                  const colOrders = filteredOrders.filter((o) =>
                    col.key === 'completed'
                      ? o.order_status === 'completed' || o.order_status === 'cancelled'
                      : o.order_status === col.key
                  );
                  return (
                    <div key={col.key} className="space-y-3">
                      <div
                        className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${col.headerClass}`}
                      >
                        <span className="text-xs font-extrabold tracking-tight">{col.title}</span>
                        <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${col.countClass}`}>
                          {colOrders.length}
                        </span>
                      </div>
                      <div className="space-y-3">
                        {colOrders.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-100/50 py-10 text-center text-xs text-slate-400">
                            No orders in this column
                          </div>
                        ) : (
                          colOrders.map(renderOrderCard)
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* Dense Table View */
              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-bold">Token / Customer</th>
                      <th className="px-4 py-3 font-bold">Files &amp; Print Specs</th>
                      <th className="px-4 py-3 font-bold text-right">Total</th>
                      <th className="px-4 py-3 font-bold">Status</th>
                      <th className="px-4 py-3 font-bold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOrders.map((order) => (
                      <tr key={order.id} className="hover:bg-slate-50/70 align-top">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono text-sm font-extrabold text-slate-900">{order.token_label}</div>
                          <div className="font-semibold text-slate-700 mt-0.5">{order.customer_name}</div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {formatRelativeTime(order.created_at)}
                            {order.customer_pin ? ` • PIN ${order.customer_pin}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3 space-y-2 min-w-[360px]">
                          {order.items.map((item) => (
                            <div key={item.id} className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-800 truncate max-w-[240px]">
                                  {item.file_name}
                                </span>
                                {!item.file_deleted && item.file_url && (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      onClick={() =>
                                        setPreviewTarget({
                                          item,
                                          tokenLabel: order.token_label,
                                          customerName: order.customer_name,
                                        })
                                      }
                                      className="text-indigo-600 hover:underline font-semibold"
                                    >
                                      Preview
                                    </button>
                                    <span className="text-slate-300">|</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void triggerDirectPrint(item).catch((err) => {
                                          pushToast({
                                            title: 'Print failed',
                                            subtitle: err instanceof Error ? err.message : 'Please try again',
                                            tone: 'rose',
                                          });
                                        });
                                      }}
                                      className="text-slate-700 hover:text-indigo-600 font-semibold"
                                    >
                                      Print
                                    </button>
                                  </div>
                                )}
                              </div>
                              <PrintSpecBadges item={item} compact />
                            </div>
                          ))}
                          {order.customer_note && (
                            <div className="text-[11px] text-amber-800 bg-amber-50 px-2 py-1 rounded-md inline-block">
                              Note: {order.customer_note}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="font-mono text-sm font-extrabold text-slate-900">
                            {formatCurrency(order.total_price, shop.currency)}
                          </div>
                          <button
                            onClick={() =>
                              void updateOrder(order.id, {
                                payment_status: order.payment_status === 'paid' ? 'unpaid' : 'paid',
                              })
                            }
                            className="mt-1"
                          >
                            <PaymentStatusPill status={order.payment_status} />
                          </button>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <OrderStatusPill status={order.order_status} />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {order.order_status === 'pending' && (
                              <button
                                disabled={isRestricted}
                                onClick={() =>
                                  void updateOrder(order.id, { order_status: 'printing', payment_status: 'paid' })
                                }
                                className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                              >
                                Approve &amp; Print
                              </button>
                            )}
                            {order.order_status === 'printing' && (
                              <button
                                disabled={isRestricted}
                                onClick={() => void updateOrder(order.id, { order_status: 'completed' })}
                                className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                Complete
                              </button>
                            )}
                            {(order.order_status === 'completed' || order.order_status === 'cancelled') &&
                              !order.files_deleted && (
                                <button
                                  disabled={isRestricted}
                                  onClick={() => void handleDeleteOrderFiles(order)}
                                  className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                >
                                  Delete Files
                                </button>
                              )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'qr' && <QrCodePanel shop={shop} />}
        {tab === 'pricing' && <PricingPanel shop={shop} onUpdated={setShop} />}
        {tab === 'settings' && (
          <SettingsPanel
            user={user}
            shop={shop}
            onUpdated={(u, s) => {
              setUser(u);
              setShop(s);
            }}
          />
        )}
      </main>

      {previewTarget && (
        <FilePreviewModal
          item={previewTarget.item}
          tokenLabel={previewTarget.tokenLabel}
          customerName={previewTarget.customerName}
          onClose={() => setPreviewTarget(null)}
        />
      )}
    </div>
  );
}
