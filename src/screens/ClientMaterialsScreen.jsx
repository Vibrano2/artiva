import React, { useCallback, useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { Header } from '../components/Header';
import { MaterialsOrderCard } from '../components/MaterialsOrderCard';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';

/**
 * Client materials orders: review the artisan's order (explicit delivery
 * fee/markup), approve + pay into the separate materials escrow (wallet
 * and/or Paystack; promo codes do not apply), reject/cancel per rules, see
 * the delivery code, and confirm delivery.
 */
export function ClientMaterialsScreen() {
  const { showToast, t } = useApp();
  const [orders, setOrders] = useState([]);
  const [wallet, setWallet] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyOrder, setBusyOrder] = useState(null);
  const [useWallet, setUseWallet] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [mine, myWallet] = await Promise.all([
        ApiService.getMyMaterialsOrders(),
        ApiService.getMyWallet().catch(() => null),
      ]);
      setOrders(mine);
      setWallet(myWallet);
    } catch (err) {
      showToast(err?.message || t('materials.loadError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast, t]);

  useEffect(() => { void load(); }, [load]);

  const approvePay = async (order) => {
    setBusyOrder(order.id);
    try {
      const result = await ApiService.approvePayMaterialsOrder(order.id, {
        use_wallet: useWallet[order.id] === true,
      });
      if (result.funded) {
        showToast(t('materials.paidFromWallet'), 'success');
        await load();
      } else if (result.authorizationUrl) {
        window.location.href = result.authorizationUrl;
      } else {
        showToast(result.message || t('materials.checkoutStarted'), 'info');
        await load();
      }
    } catch (err) {
      showToast(err?.message || t('materials.actionFailed'), 'error');
    } finally {
      setBusyOrder(null);
    }
  };

  const simpleAction = async (order, action) => {
    setBusyOrder(order.id);
    try {
      if (action === 'reject') {
        await ApiService.rejectMaterialsOrder(order.id, 'Rejected by client');
        showToast(t('materials.orderRejected'), 'success');
      } else if (action === 'cancel') {
        await ApiService.cancelMaterialsOrder(order.id, { reason: 'Cancelled by client' });
        showToast(t('materials.orderCancelled'), 'success');
      } else if (action === 'confirm') {
        await ApiService.confirmMaterialsDelivery(order.id, {});
        showToast(t('materials.deliveryConfirmed'), 'success');
      }
      await load();
    } catch (err) {
      showToast(err?.message || t('materials.actionFailed'), 'error');
    } finally {
      setBusyOrder(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('materials.title')} backTo="client_dash" />
      <main className="max-w-md mx-auto px-4 py-6 space-y-5">
        <section className="bg-white p-5 rounded-3xl border border-slate-200 space-y-2">
          <h1 className="font-extrabold text-lg text-[#0E3B40] flex items-center gap-2">
            <Package className="w-5 h-5 text-[#16858F]" /> {t('materials.title')}
          </h1>
          <p className="text-xs text-slate-500">{t('materials.clientIntro')}</p>
          {wallet && (
            <p className="text-xs text-slate-600">
              {t('materials.walletAvailable')}: <strong>{formatKobo(wallet.available_kobo)}</strong>
            </p>
          )}
        </section>

        {loading && <p className="text-xs text-slate-500">{t('materials.loading')}</p>}
        {!loading && orders.length === 0 && (
          <p className="text-xs text-slate-500">{t('materials.noOrders')}</p>
        )}
        <section className="space-y-3">
          {orders.map((order) => (
            <MaterialsOrderCard key={order.id} order={order}>
              {['pending_approval', 'awaiting_payment'].includes(order.status) && (
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={useWallet[order.id] === true}
                      onChange={(e) => setUseWallet((prev) => ({ ...prev, [order.id]: e.target.checked }))}
                    />
                    {t('materials.useWallet')}
                  </label>
                  <p className="text-[11px] text-slate-500">{t('materials.noPromo')}</p>
                  <button type="button" disabled={busyOrder === order.id}
                    onClick={() => approvePay(order)}
                    className="w-full py-3 bg-[#16858F] text-white text-sm font-extrabold rounded-2xl disabled:opacity-50">
                    {t('materials.approvePay')} · {formatKobo(order.total_kobo)}
                  </button>
                  <button type="button" disabled={busyOrder === order.id}
                    onClick={() => simpleAction(order, 'reject')}
                    className="w-full py-2.5 border border-red-200 text-red-700 text-xs font-bold rounded-xl disabled:opacity-50">
                    {t('materials.rejectOrder')}
                  </button>
                </div>
              )}
              {order.status === 'paid' && (
                <button type="button" disabled={busyOrder === order.id}
                  onClick={() => simpleAction(order, 'cancel')}
                  className="w-full py-2.5 border border-red-200 text-red-700 text-xs font-bold rounded-xl disabled:opacity-50">
                  {t('materials.cancelFullRefund')}
                </button>
              )}
              {order.status === 'out_for_delivery' && (
                <button type="button" disabled={busyOrder === order.id}
                  onClick={() => simpleAction(order, 'confirm')}
                  className="w-full py-3 bg-emerald-600 text-white text-sm font-extrabold rounded-2xl disabled:opacity-50">
                  {t('materials.confirmDelivery')}
                </button>
              )}
            </MaterialsOrderCard>
          ))}
        </section>
      </main>
    </div>
  );
}
