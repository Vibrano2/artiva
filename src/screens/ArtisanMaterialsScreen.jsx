import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Package, Plus, Search, Send, Trash2 } from 'lucide-react';
import { Header } from '../components/Header';
import { MaterialsOrderCard } from '../components/MaterialsOrderCard';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';

/**
 * Artisan materials: browse the active supplier catalogue, build an order
 * on the selected funded job (catalogue + custom quoted lines, explicit
 * delivery fee/markup), and track/confirm delivery. The client approves
 * and pays into a separate materials escrow; admin contacts the supplier
 * manually. Materials go through either this order or a proforma, not both.
 */
export function ArtisanMaterialsScreen({ job }) {
  const { activeJob, showToast, t } = useApp();
  const targetJob = job || activeJob;
  const jobId = targetJob?.job_id || targetJob?.id || null;
  const [items, setItems] = useState([]);
  const [orders, setOrders] = useState([]);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState({}); // itemId -> quantity string
  const [cartItems, setCartItems] = useState({}); // itemId -> item snapshot, survives search filtering
  const [loadError, setLoadError] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(id);
  }, [search]);
  const [customLines, setCustomLines] = useState([]);
  const [deliveryFee, setDeliveryFee] = useState('');
  const [markup, setMarkup] = useState('');
  const [notes, setNotes] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [codes, setCodes] = useState({});
  const [busyOrder, setBusyOrder] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [catalogue, mine] = await Promise.all([
        ApiService.getMaterialItems({ search: debouncedSearch || undefined }),
        ApiService.getMyMaterialsOrders(jobId ? { jobId } : {}),
      ]);
      setItems(catalogue);
      setOrders(mine);
    } catch (err) {
      setLoadError(err?.message || t('materials.loadError'));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, jobId, t]);

  useEffect(() => { void load(); }, [load]);

  const subtotalKobo = useMemo(() => {
    let total = 0;
    for (const item of Object.values(cartItems)) {
      const qty = Number(cart[item.id]);
      if (Number.isFinite(qty) && qty > 0) total += Math.round(item.price_kobo * qty);
    }
    for (const line of customLines) {
      const qty = Number(line.quantity);
      const price = Math.round(Number(line.priceNaira) * 100);
      if (Number.isFinite(qty) && qty > 0 && price > 0) total += Math.round(price * qty);
    }
    return total;
  }, [cartItems, cart, customLines]);

  const totalKobo = subtotalKobo
    + Math.round((Number(deliveryFee) || 0) * 100)
    + Math.round((Number(markup) || 0) * 100);

  const submit = async (event) => {
    event.preventDefault();
    if (!jobId) {
      showToast('Open this screen from a funded job to build a materials order.', 'error');
      return;
    }
    const lines = [];
    for (const item of Object.values(cartItems)) {
      const qty = Number(cart[item.id]);
      if (Number.isFinite(qty) && qty > 0) lines.push({ item_id: item.id, quantity: qty });
    }
    for (const line of customLines) {
      if (!line.name.trim()) continue;
      lines.push({
        custom: true,
        name: line.name.trim(),
        unit: line.unit.trim() || 'piece',
        quantity: Number(line.quantity) || 1,
        unit_price_kobo: Math.round(Number(line.priceNaira) * 100),
        supplier_name: line.supplierName.trim(),
      });
    }
    if (!lines.length) {
      showToast('Add at least one catalogue or custom item.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const result = await ApiService.createMaterialsOrder({
        job_id: jobId,
        items: lines,
        delivery_fee_kobo: Math.round((Number(deliveryFee) || 0) * 100),
        markup_kobo: Math.round((Number(markup) || 0) * 100),
        notes: notes.trim(),
        ...(deliveryAddress.trim() ? { delivery_address: deliveryAddress.trim() } : {}),
      });
      showToast(result.message || t('materials.orderCreated'), 'success');
      setCart({});
      setCartItems({});
      setCustomLines([]);
      await load();
    } catch (err) {
      showToast(err?.message || t('materials.orderFailed'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const orderAction = async (order, action) => {
    setBusyOrder(order.id);
    try {
      if (action === 'confirm-code') {
        await ApiService.confirmMaterialsDelivery(order.id, { code: codes[order.id] || '' });
        showToast(t('materials.deliveryConfirmed'), 'success');
      } else if (action === 'cancel') {
        await ApiService.cancelMaterialsOrder(order.id, { reason: 'Cancelled by artisan' });
        showToast(t('materials.orderCancelled'), 'success');
      }
      await load();
    } catch (err) {
      showToast(err?.message || t('materials.actionFailed'), 'error');
    } finally {
      setBusyOrder(null);
    }
  };

  const uploadProof = async (order, file) => {
    if (!file) return;
    setBusyOrder(order.id);
    try {
      const uploaded = await ApiService.uploadMaterialsDeliveryProof(order.id, file);
      await ApiService.confirmMaterialsDelivery(order.id, { proof_path: uploaded.path });
      showToast(t('materials.deliveryConfirmed'), 'success');
      await load();
    } catch (err) {
      showToast(err?.message || t('materials.actionFailed'), 'error');
    } finally {
      setBusyOrder(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('materials.title')} backTo="artisan_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-5">
        <section className="bg-white p-5 rounded-3xl border border-slate-200 space-y-2">
          <h1 className="font-extrabold text-lg text-[#0E3B40] flex items-center gap-2">
            <Package className="w-5 h-5 text-[#147A84]" /> {t('materials.title')}
          </h1>
          <p className="text-xs text-slate-600">{t('materials.artisanIntro')}</p>
          <p className="text-xs text-slate-600">
            {jobId
              ? `Job: ${targetJob?.title || targetJob?.trade || jobId}`
              : t('materials.noJobSelected')}
          </p>
        </section>

        <form onSubmit={submit} className="bg-white p-5 rounded-3xl border border-slate-200 space-y-4">
          <label className="flex items-center gap-2 border border-slate-200 rounded-xl px-3 py-2">
            <Search className="w-4 h-4 text-slate-600" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('materials.searchPlaceholder')}
              className="flex-1 text-sm outline-none"
            />
          </label>
          {loading && <p className="text-sm text-slate-600" role="status">{t('materials.loading')}</p>}
          {loadError && (
            <div role="alert" className="bg-white p-4 rounded-2xl border border-red-200 text-center space-y-2">
              <p className="text-sm font-bold text-red-700">{loadError}</p>
              <button type="button" onClick={() => load()} className="min-h-[44px] px-4 py-2 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press">Try again</button>
            </div>
          )}
          {!loading && !loadError && items.length === 0 && (
            <p className="text-xs text-slate-600">{t('materials.noItems')}</p>
          )}
          <ul className="space-y-2">
            {items.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-2 border border-slate-100 rounded-xl p-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0E3B40]">{item.name}</p>
                  <p className="text-xs text-slate-600">
                    {formatKobo(item.price_kobo)} / {item.unit} · {item.supplier_name}
                    {item.is_demo && ' · DEMO'}
                    {item.stock_status === 'low_stock' && ' · low stock'}
                    {item.stock_status === 'out_of_stock' && ' · out of stock'}
                  </p>
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  disabled={item.stock_status === 'out_of_stock'}
                  value={cart[item.id] || ''}
                  onChange={(e) => { setCart((prev) => ({ ...prev, [item.id]: e.target.value })); setCartItems((prev) => ({ ...prev, [item.id]: item })); }}
                  placeholder="Qty"
                  aria-label={`Quantity for ${item.name}`}
                  className="w-20 p-2 border border-slate-200 rounded-lg text-sm disabled:opacity-40"
                />
              </li>
            ))}
          </ul>

          <div className="space-y-2">
            <p className="text-xs font-bold text-[#0E3B40]">{t('materials.customItems')}</p>
            {customLines.map((line, index) => (
              <div key={index} className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2 border border-amber-100 bg-amber-50/50 rounded-xl p-3">
                <input value={line.name} placeholder="Item name" className="p-2 border border-slate-200 rounded-lg text-sm"
                  onChange={(e) => setCustomLines((prev) => prev.map((l, i) => (i === index ? { ...l, name: e.target.value } : l)))} />
                <input value={line.supplierName} placeholder="Supplier name" className="p-2 border border-slate-200 rounded-lg text-sm"
                  onChange={(e) => setCustomLines((prev) => prev.map((l, i) => (i === index ? { ...l, supplierName: e.target.value } : l)))} />
                <input value={line.unit} placeholder="Unit" className="p-2 border border-slate-200 rounded-lg text-sm"
                  onChange={(e) => setCustomLines((prev) => prev.map((l, i) => (i === index ? { ...l, unit: e.target.value } : l)))} />
                <div className="flex gap-2">
                  <input type="number" min="0" step="0.001" value={line.quantity} placeholder="Qty" className="w-full p-2 border border-slate-200 rounded-lg text-sm"
                    onChange={(e) => setCustomLines((prev) => prev.map((l, i) => (i === index ? { ...l, quantity: e.target.value } : l)))} />
                  <input type="number" min="0" step="0.01" value={line.priceNaira} placeholder="₦ each" className="w-full p-2 border border-slate-200 rounded-lg text-sm"
                    onChange={(e) => setCustomLines((prev) => prev.map((l, i) => (i === index ? { ...l, priceNaira: e.target.value } : l)))} />
                  <button type="button" aria-label="Remove custom item"
                    onClick={() => setCustomLines((prev) => prev.filter((_, i) => i !== index))}
                    className="p-2 text-red-600"><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            ))}
            <button type="button"
              onClick={() => setCustomLines((prev) => [...prev, { name: '', supplierName: '', unit: 'piece', quantity: '1', priceNaira: '' }])}
              className="min-h-[44px] text-sm font-bold text-[#147A84] flex items-center gap-1 btn-press">
              <Plus className="w-4 h-4" /> {t('materials.addCustom')}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-bold text-[#0E3B40]">
              {t('materials.deliveryFee')}
              <input type="number" min="0" step="0.01" value={deliveryFee}
                onChange={(e) => setDeliveryFee(e.target.value)}
                className="mt-1 w-full p-2.5 border border-slate-200 rounded-xl font-normal" />
            </label>
            <label className="text-xs font-bold text-[#0E3B40]">
              {t('materials.markup')}
              <input type="number" min="0" step="0.01" value={markup}
                onChange={(e) => setMarkup(e.target.value)}
                className="mt-1 w-full p-2.5 border border-slate-200 rounded-xl font-normal" />
            </label>
          </div>
          <p className="text-xs text-slate-600">{t('materials.markupNote')}</p>
          <label className="block text-xs font-bold text-[#0E3B40]">
            {t('materials.notes')}
            <textarea value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 1000))}
              className="mt-1 w-full p-2.5 border border-slate-200 rounded-xl font-normal" rows={2} />
          </label>
          <label className="block text-xs font-bold text-[#0E3B40]">
            {t('materials.deliveryAddressFallback')}
            <input value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)}
              className="mt-1 w-full p-2.5 border border-slate-200 rounded-xl font-normal" />
          </label>
          <p className="text-sm font-extrabold text-[#0E3B40]">
            {t('materials.total')}: {formatKobo(totalKobo)}
          </p>
          <button type="submit" disabled={submitting || !jobId}
            className="min-h-[44px] w-full py-3.5 bg-[#147A84] text-white font-extrabold rounded-2xl flex items-center justify-center gap-2 disabled:opacity-50">
            <Send className="w-4 h-4" /> {submitting ? t('materials.sending') : t('materials.createOrder')}
          </button>
        </form>

        <section className="space-y-3">
          <h2 className="font-extrabold text-[#0E3B40]">{t('materials.myOrders')}</h2>
          {!loading && !loadError && orders.length === 0 && <p className="text-sm text-slate-600">{t('materials.noOrders')}</p>}
          {orders.map((order) => (
            <MaterialsOrderCard key={order.id} order={order}>
              {order.status === 'out_for_delivery' && (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input value={codes[order.id] || ''} inputMode="numeric" maxLength={6}
                      onChange={(e) => setCodes((prev) => ({ ...prev, [order.id]: e.target.value }))}
                      placeholder={t('materials.deliveryCode')}
                      className="flex-1 p-2.5 border border-slate-200 rounded-xl text-sm" />
                    <button type="button" disabled={busyOrder === order.id}
                      onClick={() => orderAction(order, 'confirm-code')}
                      className="px-3 py-2.5 bg-[#147A84] text-white text-xs font-bold rounded-xl disabled:opacity-50">
                      {t('materials.confirmDelivery')}
                    </button>
                  </div>
                  <label className="flex items-center min-h-[44px] text-sm font-bold text-[#147A84] cursor-pointer">
                    {t('materials.uploadProof')}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                      onChange={(e) => uploadProof(order, e.target.files?.[0])} />
                  </label>
                </div>
              )}
              {['pending_approval', 'awaiting_payment', 'paid'].includes(order.status) && (
                <button type="button" disabled={busyOrder === order.id}
                  onClick={() => orderAction(order, 'cancel')}
                  className="w-full py-2.5 border border-red-200 text-red-700 text-xs font-bold rounded-xl disabled:opacity-50">
                  {t('materials.cancelOrder')}
                </button>
              )}
            </MaterialsOrderCard>
          ))}
        </section>
      </main>
    </div>
  );
}
