import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Clock, FileText, Loader2, Printer, ShieldCheck, XCircle } from 'lucide-react';
import type { PrintOrder } from '../types';
import { apiRequest } from '../lib/api';
import { formatCurrency } from '../lib/pricing';
import { getSocket } from '../lib/socket';
import { QrintLogo } from '../components/QrintLogo';
import { PrintSpecBadges } from '../components/PrintSpecBadges';
import { PaymentStatusPill } from '../components/StatusPill';

export function OrderTrackingPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const [order, setOrder] = useState<PrintOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!orderId) return;
    apiRequest<{ order: PrintOrder }>(`/api/public/orders/${orderId}`)
      .then((res) => setOrder(res.order))
      .catch((err) => setError(err instanceof Error ? err.message : 'Order not found'))
      .finally(() => setLoading(false));
  }, [orderId]);

  useEffect(() => {
    if (!orderId) return;
    const socket = getSocket();
    const join = () => socket.emit('join:order', orderId);
    const onUpdated = (updated: PrintOrder) => {
      setOrder((prev) => (prev ? { ...prev, ...updated, shop: prev.shop } : updated));
    };

    if (socket.connected) join();
    socket.on('connect', join);
    socket.on('order:updated', onUpdated);
    return () => {
      socket.off('connect', join);
      socket.off('order:updated', onUpdated);
    };
  }, [orderId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500 gap-2 text-sm">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading your order...
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
        <XCircle className="h-12 w-12 text-rose-400 mb-3" />
        <h1 className="text-xl font-extrabold text-slate-900">Order not found</h1>
        <p className="mt-1 text-sm text-slate-500">{error || 'This tracking link is invalid.'}</p>
        <Link to="/" className="mt-5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
          Back to Qrint
        </Link>
      </div>
    );
  }

  const currency = order.shop?.currency || '₹';
  const isCancelled = order.order_status === 'cancelled';

  const steps = [
    {
      key: 'pending',
      title: 'Waiting for Shop Approval',
      desc: 'Show your token number and pay at the counter.',
      icon: Clock,
    },
    {
      key: 'printing',
      title: 'Approved & Printing',
      desc: 'Your documents are printing right now.',
      icon: Printer,
    },
    {
      key: 'completed',
      title: 'Ready for Pickup',
      desc: 'Please collect your prints at the counter.',
      icon: CheckCircle2,
    },
  ];

  const activeIdx =
    order.order_status === 'pending' ? 0 : order.order_status === 'printing' ? 1 : order.order_status === 'completed' ? 2 : -1;

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-3">
          <QrintLogo size="sm" />
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Live Tracking
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 pt-6 space-y-4">
        {/* Token Hero Card */}
        <div
          className={`rounded-3xl p-6 text-center text-white shadow-lg ${
            order.order_status === 'completed'
              ? 'bg-emerald-600'
              : order.order_status === 'printing'
                ? 'bg-blue-600'
                : order.order_status === 'cancelled'
                  ? 'bg-rose-600'
                  : 'bg-slate-900'
          }`}
        >
          <div className="text-xs font-semibold uppercase tracking-widest text-white/75">
            {order.shop?.shop_name || 'Qrint Print Order'}
          </div>
          <div className="mt-2 font-mono text-5xl sm:text-6xl font-extrabold tracking-tight">
            {order.token_label}
          </div>
          <div className="mt-2 text-sm font-medium text-white/90">
            {order.customer_name}
            {order.customer_pin ? ` • Pickup PIN: ${order.customer_pin}` : ''}
          </div>

          <div className="mt-5 inline-flex items-center gap-3 rounded-2xl bg-white/15 px-5 py-3 backdrop-blur-xs">
            <div className="text-left">
              <div className="text-[10px] font-bold uppercase tracking-wider text-white/75">Amount at Counter</div>
              <div className="font-mono text-2xl font-extrabold">{formatCurrency(order.total_price, currency)}</div>
            </div>
            <PaymentStatusPill status={order.payment_status} />
          </div>
        </div>

        {/* Live Status Stepper */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-4">Order Status</h2>

          {isCancelled ? (
            <div className="flex items-start gap-3 rounded-xl bg-rose-50 border border-rose-200 p-4 text-rose-800">
              <XCircle className="h-5 w-5 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-bold">Order Cancelled / Rejected</div>
                <div className="text-xs text-rose-700 mt-0.5">Please check with the print shop counter for details.</div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {steps.map((step, idx) => {
                const done = idx < activeIdx || (idx === 2 && activeIdx === 2);
                const current = idx === activeIdx && activeIdx < 2;
                const Icon = step.icon;
                return (
                  <div key={step.key} className="flex items-start gap-3.5">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 transition ${
                        done
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : current
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-600 ring-4 ring-indigo-100'
                            : 'border-slate-200 bg-slate-50 text-slate-400'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="pt-0.5">
                      <div
                        className={`text-sm font-bold ${
                          done || current ? 'text-slate-900' : 'text-slate-400'
                        }`}
                      >
                        {step.title}
                      </div>
                      <div className={`text-xs ${done || current ? 'text-slate-500' : 'text-slate-400'}`}>
                        {step.desc}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Order Files Summary */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Submitted Files</h2>
            {order.files_deleted && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                <ShieldCheck className="h-3 w-3" /> Files deleted for privacy
              </span>
            )}
          </div>

          {order.items.map((item) => (
            <div key={item.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="h-4 w-4 text-indigo-500 shrink-0" />
                  <span className="text-xs font-bold text-slate-900 truncate">{item.file_name}</span>
                </div>
                <span className="font-mono text-xs font-bold text-slate-700 shrink-0">
                  {formatCurrency(item.item_price, currency)}
                </span>
              </div>
              <PrintSpecBadges item={item} compact />
            </div>
          ))}

          {order.customer_note && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
              <strong className="uppercase text-[10px] mr-1">Note:</strong>
              {order.customer_note}
            </div>
          )}
        </section>

        {order.shop && (
          <Link
            to={`/shop/${order.shop.slug}`}
            className="block w-full rounded-xl border border-slate-300 bg-white py-3 text-center text-sm font-bold text-slate-700 hover:bg-slate-50 transition"
          >
            Submit Another Print Job
          </Link>
        )}
      </main>
    </div>
  );
}
