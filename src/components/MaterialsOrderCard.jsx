import React from 'react';
import { CheckCircle2, Clock, MapPin, Package, Truck } from 'lucide-react';
import { formatKobo } from '../services/walletService';
import { DemoBadge } from './DemoBadge';

export const MATERIALS_STATUS_LABELS = {
  pending_approval: 'Awaiting client approval',
  awaiting_payment: 'Approved, awaiting payment',
  paid: 'Paid, held in materials escrow',
  preparing: 'Preparing',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  completed: 'Completed',
  rejected: 'Rejected by client',
  expired: 'Expired',
  cancelled: 'Cancelled',
  refunding: 'Refund processing',
  refunded: 'Refunded',
  partially_refunded: 'Partially refunded',
};

const STATUS_STYLES = {
  pending_approval: 'bg-amber-100 text-amber-900',
  awaiting_payment: 'bg-amber-100 text-amber-900',
  paid: 'bg-sky-100 text-sky-900',
  preparing: 'bg-sky-100 text-sky-900',
  out_for_delivery: 'bg-indigo-100 text-indigo-900',
  delivered: 'bg-emerald-100 text-emerald-900',
  completed: 'bg-emerald-100 text-emerald-900',
  rejected: 'bg-red-100 text-red-900',
  expired: 'bg-slate-200 text-slate-700',
  cancelled: 'bg-slate-200 text-slate-700',
  refunding: 'bg-amber-100 text-amber-900',
  refunded: 'bg-slate-200 text-slate-700',
  partially_refunded: 'bg-amber-100 text-amber-900',
};

/** Shared materials order summary + tracking timeline (client/artisan/admin). */
export function MaterialsOrderCard({ order, children }) {
  if (!order) return null;
  return (
    <article className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-extrabold text-sm text-[#0E3B40] flex items-center gap-1.5">
            <Package className="w-4 h-4 text-[#147A84]" /> Materials order
            <DemoBadge show={order.demo_simulation === true} />
          </h3>
          <p className="text-[11px] text-slate-500">Job {order.job_id}</p>
        </div>
        <span className={`px-2 py-0.5 text-[11px] font-extrabold rounded-full ${STATUS_STYLES[order.status] || 'bg-slate-100 text-slate-700'}`}>
          {MATERIALS_STATUS_LABELS[order.status] || order.status}
        </span>
      </div>

      <ul className="space-y-1.5">
        {(order.lines || []).map((line, index) => (
          <li key={`${line.item_id || line.name}-${index}`} className="flex justify-between gap-2 text-xs">
            <span className="text-slate-700">
              {line.name}
              {line.custom && <span className="ml-1 px-1.5 py-0.5 bg-amber-50 text-amber-800 rounded text-[11px] font-bold">custom quote</span>}
              <span className="block text-[11px] text-slate-500">
                {line.quantity} {line.unit} × {formatKobo(line.unit_price_kobo)} · {line.supplier_name}
                {line.supplier_is_demo && ' (DEMO supplier)'}
              </span>
            </span>
            <strong className="text-[#0E3B40]">{formatKobo(line.line_total_kobo)}</strong>
          </li>
        ))}
      </ul>

      <dl className="text-xs space-y-1 border-t border-slate-100 pt-2">
        <div className="flex justify-between"><dt className="text-slate-500">Subtotal</dt><dd>{formatKobo(order.subtotal_kobo)}</dd></div>
        <div className="flex justify-between"><dt className="text-slate-500">Delivery fee</dt><dd>{formatKobo(order.delivery_fee_kobo)}</dd></div>
        <div className="flex justify-between">
          <dt className="text-slate-500">Artisan markup</dt>
          <dd>{order.markup_kobo > 0 ? formatKobo(order.markup_kobo) : 'None'}</dd>
        </div>
        <div className="flex justify-between font-extrabold text-[#0E3B40]">
          <dt>Total</dt><dd>{formatKobo(order.total_kobo)}</dd>
        </div>
        {order.refund_kobo > 0 && (
          <div className="flex justify-between text-slate-600">
            <dt>Refunded (cash {formatKobo(order.refund_cash_kobo)} · wallet {formatKobo(order.refund_wallet_kobo)})</dt>
            <dd>{formatKobo(order.refund_kobo)}</dd>
          </div>
        )}
      </dl>

      <p className="text-[11px] text-slate-500 flex gap-1">
        <MapPin className="w-3.5 h-3.5 shrink-0" /> Deliver to: {order.delivery_address}
      </p>
      {order.notes && <p className="text-[11px] text-slate-500">Notes: {order.notes}</p>}
      {order.delivery_code && (
        <p className="p-3 rounded-xl bg-[#E8F5F6] text-xs text-[#0E3B40]">
          <strong>Delivery code: {order.delivery_code}</strong>
          <span className="block text-[11px] mt-0.5">{order.delivery_code_note}</span>
        </p>
      )}
      {(order.payouts || []).length > 0 && (
        <div className="text-[11px] text-slate-600 space-y-1">
          <p className="font-bold text-[#0E3B40]">Manual payouts recorded by admin</p>
          {order.payouts.map((payout) => (
            <p key={payout.id}>
              {payout.kind === 'supplier' ? 'Supplier' : 'Artisan markup'}: {formatKobo(payout.amount_kobo)}
              {' '}· ref {payout.reference}
            </p>
          ))}
        </div>
      )}

      {(order.timeline || []).length > 0 && (
        <ol className="space-y-1.5 border-t border-slate-100 pt-2">
          {order.timeline.map((entry, index) => (
            <li key={`${entry.status}-${index}`} className="flex gap-2 text-[11px] text-slate-600">
              {entry.status === 'completed' || entry.status === 'delivered'
                ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                : entry.status === 'out_for_delivery'
                  ? <Truck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  : <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
              <span>
                <strong className="text-[#0E3B40]">{MATERIALS_STATUS_LABELS[entry.status] || entry.status}</strong>
                {entry.at && ` · ${new Date(entry.at).toLocaleString()}`}
                {entry.note && <span className="block">{entry.note}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
      {children}
    </article>
  );
}
