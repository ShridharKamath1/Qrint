import type { OrderStatus, PaymentStatus } from '../types';

const STATUS_STYLES: Record<OrderStatus, { label: string; classes: string; dot: string }> = {
  pending: {
    label: 'Pending Approval',
    classes: 'bg-amber-50 text-amber-800 ring-amber-300/80',
    dot: 'bg-amber-500',
  },
  printing: {
    label: 'Approved & Printing',
    classes: 'bg-blue-50 text-blue-800 ring-blue-300/80',
    dot: 'bg-blue-500 animate-pulse',
  },
  completed: {
    label: 'Completed',
    classes: 'bg-emerald-50 text-emerald-800 ring-emerald-300/80',
    dot: 'bg-emerald-500',
  },
  cancelled: {
    label: 'Cancelled',
    classes: 'bg-rose-50 text-rose-800 ring-rose-300/80',
    dot: 'bg-rose-500',
  },
};

export function OrderStatusPill({ status }: { status: OrderStatus }) {
  const cfg = STATUS_STYLES[status] || STATUS_STYLES.pending;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${cfg.classes}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

export function PaymentStatusPill({ status }: { status: PaymentStatus }) {
  const paid = status === 'paid';
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ring-1 ring-inset ${
        paid
          ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
          : 'bg-amber-50 text-amber-700 ring-amber-200'
      }`}
    >
      {paid ? 'Paid' : 'Unpaid'}
    </span>
  );
}
