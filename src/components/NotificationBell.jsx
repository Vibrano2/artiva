import React, { useEffect, useRef, useState } from 'react';
import {
  Bell, Briefcase, CheckCircle2, Clock, FileText, Inbox, Lock, MapPin, Navigation, Receipt,
  RotateCcw, Scale, ShieldCheck, ShieldX, Timer, Wallet, MessageSquare, Gift, Repeat, XCircle, Tag, LifeBuoy } from 'lucide-react';
import { ApiService } from '../services';
import { useApp } from '../context/AppContext';

const TYPE_META = {
  job_matched: { labelKey: 'notifications.jobMatched', Icon: Briefcase },
  job_assigned: { labelKey: 'notifications.jobMatched', Icon: Briefcase },
  payment_held_client: { labelKey: 'notifications.paymentHeld', Icon: Lock },
  payment_held_artisan: { labelKey: 'notifications.paymentHeld', Icon: Lock },
  job_accepted: { labelKey: 'notifications.jobAccepted', Icon: CheckCircle2 },
  artisan_en_route: { labelKey: 'notifications.enRoute', Icon: Navigation },
  artisan_arrived: { labelKey: 'notifications.arrived', Icon: MapPin },
  job_completed_awaiting_confirmation: { labelKey: 'notifications.confirmCompletion', Icon: CheckCircle2 },
  payout_released: { labelKey: 'notifications.payout', Icon: Wallet },
  refund_issued: { labelKey: 'notifications.refund', Icon: RotateCcw },
  proforma_approved: { label: 'Proforma paid', Icon: Receipt },
  proforma_rejected: { label: 'Proforma rejected', Icon: Receipt },
  proforma_submitted: { label: 'Proforma submitted', Icon: Receipt },
  no_response_warning: { label: 'Response needed', Icon: Timer },
  no_response_flag: { label: 'Job auto-refunded', Icon: Timer },
  verification_approved: { labelKey: 'notifications.verificationApproved', Icon: ShieldCheck },
  verification_rejected: { label: 'Verification update', Icon: ShieldX },
  chat_message: { labelKey: 'notifications.chatMessage', Icon: MessageSquare },
  dispute_opened: { labelKey: 'notifications.disputeOpened', Icon: Scale },
  dispute_opened_admin: { label: 'New dispute to review', Icon: Scale },
  dispute_response: { label: 'Dispute response', Icon: Scale },
  dispute_resolved: { labelKey: 'notifications.disputeResolved', Icon: Scale },
  referral_qualified: { label: 'Referral qualified', Icon: Gift },
  job_reminder: { labelKey: 'notifications.reminder', Icon: Timer },
  reschedule_proposed: { label: 'Reschedule proposed', Icon: Timer },
  reschedule_accepted: { label: 'Job rescheduled', Icon: CheckCircle2 },
  reschedule_declined: { label: 'Reschedule declined', Icon: Timer },
  job_cancelled: { label: 'Job cancelled', Icon: Bell },
  recurring_plan_proposed: { label: 'Recurring plan proposed', Icon: Repeat },
  recurring_plan_accepted: { label: 'Recurring plan accepted', Icon: Repeat },
  recurring_plan_declined: { label: 'Recurring plan declined', Icon: Repeat },
  recurring_plan_cancelled: { label: 'Recurring plan cancelled', Icon: Repeat },
  recurring_visit_created: { labelKey: 'notifications.recurringVisit', Icon: Repeat },
  recurring_visit_skipped: { label: 'Recurring visit skipped', Icon: Repeat },
  recurring_visit_expired: { label: 'Recurring visit cancelled (unpaid)', Icon: Repeat },
  quote_invited: { labelKey: 'notifications.quoteInvited', Icon: Inbox },
  quote_received: { labelKey: 'notifications.quoteReceived', Icon: FileText },
  quote_received_update: { label: 'Quote updated', Icon: FileText },
  quote_accepted: { labelKey: 'notifications.quoteAccepted', Icon: CheckCircle2 },
  quote_declined: { label: 'Quote declined', Icon: XCircle },
  quote_closed: { label: 'Quote round closed', Icon: XCircle },
  quote_expired: { label: 'Quote expired', Icon: Timer },
  quote_round_expired: { label: 'Quote round expired', Icon: Timer },
  quote_deadline_reminder: { label: 'Quote deadline soon', Icon: Clock },
  catalogue_invited: { labelKey: 'notifications.catalogueInvited', Icon: Tag },
  catalogue_accepted: { label: 'Fixed-price booking accepted', Icon: CheckCircle2 },
  catalogue_filled: { label: 'Booking taken', Icon: XCircle },
  catalogue_expired: { label: 'Fixed-price booking expired', Icon: Timer },
  catalogue_closed: { label: 'Fixed-price booking closed', Icon: XCircle },
  safety_sos_admin: { labelKey: 'notifications.safetyAlert', Icon: ShieldX },
  safety_sos_cancelled_admin: { label: 'SOS cancelled (false alarm)', Icon: ShieldCheck },
  safety_report_admin: { label: 'New user report', Icon: ShieldX },
  safety_incident_resolved: { label: 'SOS incident resolved', Icon: ShieldCheck },
  support_reply: { labelKey: 'notifications.supportReply', Icon: LifeBuoy },
  support_ticket_admin: { label: 'New support ticket', Icon: LifeBuoy },
  support_reply_admin: { label: 'Support ticket reply', Icon: LifeBuoy },
};

function metaFor(type) {
  return TYPE_META[type] || { label: 'Notification', Icon: Bell };
}

/** In-app notification bell + dropdown, fed by the notifications collection. */
export function NotificationBell() {
  const { t } = useApp();
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(null);
  const rootRef = useRef(null);

  useEffect(() => {
    const unsubscribe = ApiService.subscribe(
      (values) => { setItems(values); setError(null); },
      (err) => setError(err?.message || 'Notifications could not be loaded.'),
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const unread = items.filter((n) => !n.read).length;

  const openPanel = async () => {
    const next = !open;
    setOpen(next);
    if (next && unread > 0) {
      try {
        await ApiService.markAllRead();
      } catch { /* list stays; read state retries next open */ }
    }
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={openPanel}
        aria-label={`${t('notifications.title')}${unread ? `, ${unread}` : ''}`}
        className="relative p-1.5 text-slate-500 hover:text-[#0E3B40] rounded-full hover:bg-slate-100 transition-colors"
      >
        <Bell className="w-5 h-5" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-0.5 rounded-full bg-red-500 text-white text-[11px] font-extrabold flex items-center justify-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl border border-slate-200 shadow-xl z-50 overflow-hidden">
          <p className="px-4 py-3 text-sm font-bold text-[#0E3B40] font-['Outfit',sans-serif] border-b border-slate-100">
            {t('notifications.title')}
          </p>
          <div className="max-h-96 overflow-y-auto">
            {error ? (
              <p className="px-4 py-6 text-xs text-red-600 text-center">{error}</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-xs text-slate-500 text-center">{t('common.noNotifications')}</p>
            ) : items.slice(0, 30).map((n) => {
              const { label, labelKey, Icon } = metaFor(n.type);
              return (
                <div key={n.id} className={`px-4 py-3 flex gap-3 border-b border-slate-50 ${n.read ? '' : 'bg-[#F4F8F8]'}`}>
                  <div className="w-8 h-8 rounded-lg bg-[#E8F5F6] text-[#147A84] flex items-center justify-center flex-shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#0E3B40]">{labelKey ? t(labelKey) : label}</p>
                    <p className="text-xs text-slate-600 leading-snug">{n.message}</p>
                  </div>
                  {!n.read && <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0 mt-1.5" />}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
