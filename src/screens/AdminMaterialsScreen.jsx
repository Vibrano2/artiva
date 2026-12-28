import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Package, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Header } from '../components/Header';
import { MaterialsOrderCard } from '../components/MaterialsOrderCard';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';

const inputCls = 'w-full p-2.5 border border-slate-200 rounded-xl text-sm font-normal';
const labelCls = 'block text-xs font-bold text-[#0E3B40]';

/**
 * Admin materials: supplier/item catalogue CRUD (contact details private),
 * inactive example seed, order fulfilment (admin contacts the supplier
 * manually), manual payout recording (never automatic), admin-decided
 * partial refunds, and materials analytics.
 */
export function AdminMaterialsScreen() {
  const { showToast } = useApp();
  const [tab, setTab] = useState('orders');
  const [suppliers, setSuppliers] = useState([]);
  const [items, setItems] = useState([]);
  const [orders, setOrders] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(null);
  const [supplierForm, setSupplierForm] = useState(null);
  const [itemForm, setItemForm] = useState(null);
  const [payoutForms, setPayoutForms] = useState({});
  const [refundForms, setRefundForms] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [supplierList, itemList, orderList, stats] = await Promise.all([
        ApiService.getAdminMaterialSuppliers(),
        ApiService.getAdminMaterialItems(),
        ApiService.getAdminMaterialsOrders(),
        ApiService.getMaterialsAnalytics().catch(() => null),
      ]);
      setSuppliers(supplierList);
      setItems(itemList);
      setOrders(orderList);
      setAnalytics(stats);
    } catch (err) {
      setLoadError(err?.message || 'Materials could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { void load(); }, [load]);

  const run = async (key, fn, successMessage) => {
    setBusy(key);
    try {
      const result = await fn();
      showToast(result?.message || successMessage, 'success');
      await load();
      return result;
    } catch (err) {
      showToast(err?.message || 'Action failed.', 'error');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const saveSupplier = async (event) => {
    event.preventDefault();
    const f = supplierForm;
    const payload = {
      name: f.name.trim(), city: f.city.trim(),
      areas: f.areas.split(',').map((v) => v.trim()).filter(Boolean),
      contact: {
        contact_name: f.contactName.trim(), phone: f.phone.trim(),
        email: f.email.trim(), address: f.address.trim(),
      },
      notes: f.notes.trim(), active: f.active, is_example: f.isExample,
    };
    const result = await run('supplier-save', () => (f.id
      ? ApiService.updateMaterialSupplier(f.id, payload)
      : ApiService.createMaterialSupplier(payload)), 'Supplier saved.');
    if (result) setSupplierForm(null);
  };

  const saveItem = async (event) => {
    event.preventDefault();
    const f = itemForm;
    const payload = {
      name: f.name.trim(), category: f.category.trim(), trade: f.trade.trim(),
      unit: f.unit.trim(), description: f.description.trim(),
      price_kobo: Math.round(Number(f.priceNaira) * 100),
      supplier_id: f.supplierId, stock_status: f.stockStatus,
      active: f.active, is_example: f.isExample,
    };
    const result = await run('item-save', () => (f.id
      ? ApiService.updateMaterialItem(f.id, payload)
      : ApiService.createMaterialItem(payload)), 'Item saved.');
    if (result) setItemForm(null);
  };

  const payoutField = (orderId, field, value) => setPayoutForms((prev) => ({
    ...prev, [orderId]: { ...(prev[orderId] || {}), [field]: value },
  }));
  const refundField = (orderId, field, value) => setRefundForms((prev) => ({
    ...prev, [orderId]: { ...(prev[orderId] || {}), [field]: value },
  }));

  const recordPayout = (order) => {
    const f = payoutForms[order.id] || {};
    return run(`payout-${order.id}`, () => ApiService.recordMaterialsPayout(order.id, {
      kind: f.kind || 'supplier',
      amount_kobo: Math.round(Number(f.amountNaira) * 100),
      reference: (f.reference || '').trim(),
      paid_at: f.paidAt || undefined,
      note: (f.note || '').trim(),
    }), 'Manual payout recorded.');
  };

  const adminCancel = (order) => {
    const f = refundForms[order.id] || {};
    return run(`cancel-${order.id}`, () => ApiService.adminCancelMaterialsOrder(order.id, {
      refund_amount_kobo: Math.round(Number(f.amountNaira) * 100),
      reason: (f.reason || '').trim(),
    }), 'Materials order cancelled.');
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Materials & suppliers" backTo="admin_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-5">
        {loadError && (
          <div role="alert" className="bg-white p-5 rounded-2xl border border-red-200 text-center space-y-3">
            <p className="text-sm font-bold text-red-700">{loadError}</p>
            <button type="button" onClick={() => load()} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press">Try again</button>
          </div>
        )}
        <section className="bg-white p-5 rounded-3xl border border-slate-200 space-y-2">
          <h1 className="font-extrabold text-lg text-[#0E3B40] flex items-center gap-2">
            <Package className="w-5 h-5 text-[#147A84]" /> Materials &amp; supplier orders
          </h1>
          <p className="text-xs text-slate-600">
            Fulfilment is manual: contact the supplier outside Artiva, then record
            each transfer here. No automatic supplier notification or payment exists.
            Supplier contact details are private to admins.
          </p>
          <div className="flex gap-2 flex-wrap">
            {['orders', 'suppliers', 'items', 'analytics'].map((name) => (
              <button key={name} type="button" onClick={() => setTab(name)}
                className={`min-h-[44px] px-4 py-1.5 rounded-full text-sm font-bold ${tab === name ? 'bg-[#147A84] text-white' : 'bg-slate-100 text-slate-700'}`}>
                {name[0].toUpperCase() + name.slice(1)}
              </button>
            ))}
            <button type="button" disabled={busy === 'seed'}
              onClick={() => run('seed', () => ApiService.seedMaterialsExamples(), 'Example drafts ready.')}
              className="min-h-[44px] px-4 py-1.5 rounded-full text-sm font-bold bg-amber-100 text-amber-900 flex items-center gap-1 disabled:opacity-50">
              <Sparkles className="w-3.5 h-3.5" /> Seed examples (inactive)
            </button>
          </div>
        </section>

        {loading && <p className="text-xs text-slate-600">Loading…</p>}

        {tab === 'orders' && (
          <section className="space-y-3">
            {orders.length === 0 && !loading && !loadError && <p className="text-xs text-slate-600">No materials orders yet.</p>}
            {orders.map((order) => (
              <MaterialsOrderCard key={order.id} order={order}>
                {(order.supplier_contacts || []).map((supplier) => (
                  <p key={supplier.id} className="text-xs text-slate-600 bg-slate-50 rounded-xl p-2.5">
                    <strong>{supplier.name}</strong> (private contact)
                    {supplier.contact?.contact_name && ` · ${supplier.contact.contact_name}`}
                    {supplier.contact?.phone && ` · ${supplier.contact.phone}`}
                    {supplier.contact?.email && ` · ${supplier.contact.email}`}
                    {supplier.contact?.address && ` · ${supplier.contact.address}`}
                  </p>
                ))}
                {order.delivery_proof_url && (
                  <a href={order.delivery_proof_url} target="_blank" rel="noreferrer"
                    className="text-xs font-bold text-[#147A84] underline">View delivery photo proof</a>
                )}
                <div className="flex gap-2 flex-wrap">
                  {order.status === 'paid' && (
                    <button type="button" disabled={busy === `advance-${order.id}`}
                      onClick={() => run(`advance-${order.id}`, () => ApiService.advanceMaterialsOrder(order.id, {
                        to: 'preparing', supplier_contacted: true,
                        note: 'Admin contacted the supplier manually.',
                      }), 'Order preparing.')}
                      className="px-3 py-2 bg-[#147A84] text-white text-xs font-bold rounded-xl disabled:opacity-50">
                      I contacted the supplier, preparing
                    </button>
                  )}
                  {order.status === 'preparing' && (
                    <button type="button" disabled={busy === `advance-${order.id}`}
                      onClick={() => run(`advance-${order.id}`, () => ApiService.advanceMaterialsOrder(order.id, {
                        to: 'out_for_delivery',
                      }), 'Out for delivery.')}
                      className="px-3 py-2 bg-[#147A84] text-white text-xs font-bold rounded-xl disabled:opacity-50">
                      Out for delivery
                    </button>
                  )}
                  {order.status === 'delivered' && (
                    <button type="button" disabled={busy === `advance-${order.id}`}
                      onClick={() => run(`advance-${order.id}`, () => ApiService.advanceMaterialsOrder(order.id, {
                        to: 'completed',
                      }), 'Order completed.')}
                      className="px-3 py-2 bg-emerald-700 text-white text-xs font-bold rounded-xl disabled:opacity-50">
                      Complete (payouts recorded)
                    </button>
                  )}
                </div>

                {['paid', 'preparing', 'out_for_delivery', 'delivered', 'partially_refunded'].includes(order.status) && (
                  <div className="border border-slate-100 rounded-xl p-3 space-y-2">
                    <p className="text-xs font-bold text-[#0E3B40]">
                      Record manual payout
                      <span className="block font-normal text-slate-600">
                        Supplier payable {formatKobo(order.supplier_payable_kobo)}
                        {' '}(recorded {formatKobo(order.supplier_paid_kobo)})
                        {order.markup_kobo > 0 && ` · markup ${formatKobo(order.markup_kobo)} (recorded ${formatKobo(order.markup_paid_kobo)})`}
                      </span>
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <select value={payoutForms[order.id]?.kind || 'supplier'}
                        onChange={(e) => payoutField(order.id, 'kind', e.target.value)}
                        className={inputCls} aria-label="Payout kind">
                        <option value="supplier">Supplier</option>
                        <option value="markup">Artisan markup</option>
                      </select>
                      <input type="number" min="0" step="0.01" placeholder="Amount ₦"
                        value={payoutForms[order.id]?.amountNaira || ''}
                        onChange={(e) => payoutField(order.id, 'amountNaira', e.target.value)}
                        className={inputCls} />
                      <input placeholder="Transfer reference"
                        value={payoutForms[order.id]?.reference || ''}
                        onChange={(e) => payoutField(order.id, 'reference', e.target.value)}
                        className={inputCls} />
                      <input type="date"
                        value={payoutForms[order.id]?.paidAt || ''}
                        onChange={(e) => payoutField(order.id, 'paidAt', e.target.value)}
                        className={inputCls} aria-label="Payout date" />
                    </div>
                    <button type="button" disabled={busy === `payout-${order.id}`}
                      onClick={() => recordPayout(order)}
                      className="w-full py-2.5 bg-slate-900 text-white text-xs font-bold rounded-xl disabled:opacity-50">
                      Record manual transfer (no automatic payment)
                    </button>
                  </div>
                )}

                {['paid', 'preparing', 'out_for_delivery'].includes(order.status) && (
                  <div className="border border-red-100 rounded-xl p-3 space-y-2">
                    <p className="text-xs font-bold text-red-800">Admin cancel / partial refund</p>
                    <div className="grid grid-cols-2 gap-2">
                      <input type="number" min="0" step="0.01" placeholder="Refund ₦"
                        value={refundForms[order.id]?.amountNaira || ''}
                        onChange={(e) => refundField(order.id, 'amountNaira', e.target.value)}
                        className={inputCls} />
                      <input placeholder="Reason (required)"
                        value={refundForms[order.id]?.reason || ''}
                        onChange={(e) => refundField(order.id, 'reason', e.target.value)}
                        className={inputCls} />
                    </div>
                    <button type="button" disabled={busy === `cancel-${order.id}`}
                      onClick={() => adminCancel(order)}
                      className="w-full py-2.5 border border-red-200 text-red-700 text-xs font-bold rounded-xl disabled:opacity-50">
                      Cancel with this refund
                    </button>
                  </div>
                )}
              </MaterialsOrderCard>
            ))}
          </section>
        )}

        {tab === 'suppliers' && (
          <section className="space-y-3">
            <button type="button"
              onClick={() => setSupplierForm({
                id: null, name: '', city: 'Abuja', areas: '', contactName: '',
                phone: '', email: '', address: '', notes: '', active: false, isExample: false,
              })}
              className="w-full py-3 bg-[#147A84] text-white text-sm font-extrabold rounded-2xl flex items-center justify-center gap-2">
              <Plus className="w-4 h-4" /> Add supplier
            </button>
            {supplierForm && (
              <form onSubmit={saveSupplier} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
                <label className={labelCls}>Name<input required value={supplierForm.name}
                  onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} className={`${inputCls} mt-1`} /></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className={labelCls}>City<input value={supplierForm.city}
                    onChange={(e) => setSupplierForm({ ...supplierForm, city: e.target.value })} className={`${inputCls} mt-1`} /></label>
                  <label className={labelCls}>Areas (comma separated)<input value={supplierForm.areas}
                    onChange={(e) => setSupplierForm({ ...supplierForm, areas: e.target.value })} className={`${inputCls} mt-1`} /></label>
                </div>
                <p className="text-xs text-slate-600">Contact details are private, admins only, never shown to artisans or clients.</p>
                <div className="grid grid-cols-2 gap-2">
                  <label className={labelCls}>Contact name<input value={supplierForm.contactName}
                    onChange={(e) => setSupplierForm({ ...supplierForm, contactName: e.target.value })} className={`${inputCls} mt-1`} /></label>
                  <label className={labelCls}>Phone<input value={supplierForm.phone}
                    onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} className={`${inputCls} mt-1`} /></label>
                  <label className={labelCls}>Email<input value={supplierForm.email}
                    onChange={(e) => setSupplierForm({ ...supplierForm, email: e.target.value })} className={`${inputCls} mt-1`} /></label>
                  <label className={labelCls}>Address<input value={supplierForm.address}
                    onChange={(e) => setSupplierForm({ ...supplierForm, address: e.target.value })} className={`${inputCls} mt-1`} /></label>
                </div>
                <label className={labelCls}>Notes (admin only)<textarea value={supplierForm.notes} rows={2}
                  onChange={(e) => setSupplierForm({ ...supplierForm, notes: e.target.value })} className={`${inputCls} mt-1`} /></label>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={supplierForm.active}
                    onChange={(e) => setSupplierForm({ ...supplierForm, active: e.target.checked })} />
                  Active (visible for ordering)
                </label>
                <div className="flex gap-2">
                  <button type="submit" disabled={busy === 'supplier-save'}
                    className="min-h-[44px] flex-1 py-2.5 bg-[#147A84] text-white text-xs font-bold rounded-xl disabled:opacity-50">Save supplier</button>
                  <button type="button" onClick={() => setSupplierForm(null)}
                    className="px-4 py-2.5 border border-slate-200 text-xs font-bold rounded-xl">Cancel</button>
                </div>
              </form>
            )}
            {suppliers.map((supplier) => (
              <article key={supplier.id} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-1">
                <div className="flex justify-between gap-2">
                  <strong className="text-sm text-[#0E3B40]">{supplier.name}</strong>
                  <span className={`px-2 py-0.5 text-xs font-extrabold rounded-full ${supplier.active ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-700'}`}>
                    {supplier.active ? 'Active' : 'Inactive draft'}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  {supplier.city}{(supplier.areas || []).length > 0 && ` · ${supplier.areas.join(', ')}`}
                  {supplier.is_demo ? ' · DEMO supplier' : supplier.is_example && ' · example draft'}
                </p>
                <p className="text-xs text-slate-600">
                  Private contact: {supplier.contact?.contact_name || '-'} · {supplier.contact?.phone || '-'} · {supplier.contact?.email || '-'}
                </p>
                <div className="flex gap-2 pt-1">
                  <button type="button" className="min-h-[44px] text-xs font-bold text-[#147A84] flex items-center gap-1"
                    onClick={() => setSupplierForm({
                      id: supplier.id, name: supplier.name, city: supplier.city,
                      areas: (supplier.areas || []).join(', '),
                      contactName: supplier.contact?.contact_name || '',
                      phone: supplier.contact?.phone || '', email: supplier.contact?.email || '',
                      address: supplier.contact?.address || '', notes: supplier.notes || '',
                      active: supplier.active, isExample: supplier.is_example,
                    })}>
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button type="button" className="min-h-[44px] text-xs font-bold text-red-600 flex items-center gap-1"
                    onClick={() => run(`supplier-delete-${supplier.id}`,
                      () => ApiService.deleteMaterialSupplier(supplier.id), 'Supplier deleted.')}>
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </article>
            ))}
          </section>
        )}

        {tab === 'items' && (
          <section className="space-y-3">
            <button type="button"
              onClick={() => setItemForm({
                id: null, name: '', category: '', trade: '', unit: 'piece',
                description: '', priceNaira: '', supplierId: suppliers[0]?.id || '',
                stockStatus: 'unknown', active: false, isExample: false,
              })}
              className="w-full py-3 bg-[#147A84] text-white text-sm font-extrabold rounded-2xl flex items-center justify-center gap-2">
              <Plus className="w-4 h-4" /> Add material item
            </button>
            {itemForm && (
              <form onSubmit={saveItem} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
                <label className={labelCls}>Name<input required value={itemForm.name}
                  onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} className={`${inputCls} mt-1`} /></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className={labelCls}>Category<input required value={itemForm.category}
                    onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} className={`${inputCls} mt-1`} /></label>
                  <label className={labelCls}>Trade<input value={itemForm.trade}
                    onChange={(e) => setItemForm({ ...itemForm, trade: e.target.value })} className={`${inputCls} mt-1`} /></label>
                  <label className={labelCls}>Unit<input required value={itemForm.unit}
                    onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} className={`${inputCls} mt-1`} /></label>
                  <label className={labelCls}>Price ₦<input required type="number" min="0" step="0.01" value={itemForm.priceNaira}
                    onChange={(e) => setItemForm({ ...itemForm, priceNaira: e.target.value })} className={`${inputCls} mt-1`} /></label>
                  <label className={labelCls}>Supplier
                    <select required value={itemForm.supplierId}
                      onChange={(e) => setItemForm({ ...itemForm, supplierId: e.target.value })} className={`${inputCls} mt-1`}>
                      <option value="">Select supplier</option>
                      {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.active ? '' : ' (inactive)'}</option>)}
                    </select>
                  </label>
                  <label className={labelCls}>Stock status
                    <select value={itemForm.stockStatus}
                      onChange={(e) => setItemForm({ ...itemForm, stockStatus: e.target.value })} className={`${inputCls} mt-1`}>
                      <option value="in_stock">In stock</option>
                      <option value="low_stock">Low stock</option>
                      <option value="out_of_stock">Out of stock</option>
                      <option value="unknown">Unknown</option>
                    </select>
                  </label>
                </div>
                <label className={labelCls}>Description<textarea value={itemForm.description} rows={2}
                  onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })} className={`${inputCls} mt-1`} /></label>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={itemForm.active}
                    onChange={(e) => setItemForm({ ...itemForm, active: e.target.checked })} />
                  Active (orderable when supplier is active too)
                </label>
                <div className="flex gap-2">
                  <button type="submit" disabled={busy === 'item-save'}
                    className="min-h-[44px] flex-1 py-2.5 bg-[#147A84] text-white text-xs font-bold rounded-xl disabled:opacity-50">Save item</button>
                  <button type="button" onClick={() => setItemForm(null)}
                    className="px-4 py-2.5 border border-slate-200 text-xs font-bold rounded-xl">Cancel</button>
                </div>
              </form>
            )}
            {items.map((item) => (
              <article key={item.id} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-1">
                <div className="flex justify-between gap-2">
                  <strong className="text-sm text-[#0E3B40]">{item.name}</strong>
                  <span className={`px-2 py-0.5 text-xs font-extrabold rounded-full ${item.active ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-700'}`}>
                    {item.active ? 'Active' : 'Inactive draft'}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  {formatKobo(item.price_kobo)} / {item.unit} · {item.category} · {item.supplier_name}
                  {' '}· stock: {item.stock_status.replaceAll('_', ' ')}
                  {item.is_demo ? ' · DEMO item' : item.is_example && ' · example price, review before activating'}
                </p>
                <div className="flex gap-2 pt-1">
                  <button type="button" className="min-h-[44px] text-xs font-bold text-[#147A84] flex items-center gap-1"
                    onClick={() => setItemForm({
                      id: item.id, name: item.name, category: item.category, trade: item.trade,
                      unit: item.unit, description: item.description || '',
                      priceNaira: String(item.price ?? ''), supplierId: item.supplier_id || '',
                      stockStatus: item.stock_status, active: item.active, isExample: item.is_example,
                    })}>
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button type="button" className="min-h-[44px] text-xs font-bold text-red-600 flex items-center gap-1"
                    onClick={() => run(`item-delete-${item.id}`,
                      () => ApiService.deleteMaterialItem(item.id), 'Item deleted.')}>
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </article>
            ))}
          </section>
        )}

        {tab === 'analytics' && (
          <section className="bg-white p-5 rounded-3xl border border-slate-200 space-y-3">
            <h2 className="font-extrabold text-[#0E3B40] flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#147A84]" /> Materials analytics (last 30 days)
            </h2>
            {!analytics && <p className="text-xs text-slate-600">Analytics unavailable.</p>}
            {analytics && (
              <>
                <dl className="grid grid-cols-2 gap-3 text-xs">
                  <div><dt className="text-slate-600">Materials GMV</dt><dd className="font-extrabold text-[#0E3B40]">{formatKobo(analytics.gmv_kobo)}</dd></div>
                  <div><dt className="text-slate-600">Orders paid</dt><dd className="font-extrabold text-[#0E3B40]">{analytics.orders_paid}</dd></div>
                  <div><dt className="text-slate-600">Orders created</dt><dd className="font-extrabold text-[#0E3B40]">{analytics.orders_created}</dd></div>
                  <div><dt className="text-slate-600">Completed</dt><dd className="font-extrabold text-[#0E3B40]">{analytics.orders_completed}</dd></div>
                  <div><dt className="text-slate-600">Refunds</dt><dd className="font-extrabold text-[#0E3B40]">{formatKobo(analytics.refund_kobo)} ({analytics.refund_count})</dd></div>
                  <div><dt className="text-slate-600">Refund rate</dt><dd className="font-extrabold text-[#0E3B40]">{Math.round((analytics.refund_rate || 0) * 1000) / 10}%</dd></div>
                  <div><dt className="text-slate-600">Avg fulfilment</dt><dd className="font-extrabold text-[#0E3B40]">{analytics.avg_fulfilment_hours === null ? '-' : `${analytics.avg_fulfilment_hours}h`}</dd></div>
                  <div><dt className="text-slate-600">Escrow held now</dt><dd className="font-extrabold text-[#0E3B40]">{formatKobo(analytics.current?.escrow_held_kobo)}</dd></div>
                </dl>
                <div>
                  <p className="text-xs font-bold text-[#0E3B40]">Top items</p>
                  {(analytics.top_items || []).length === 0 && <p className="text-xs text-slate-600">No paid orders in period.</p>}
                  {(analytics.top_items || []).map((item) => (
                    <p key={item.item_id || item.name} className="text-xs text-slate-600">
                      {item.name} · qty {item.quantity} · {formatKobo(item.revenue_kobo)}
                    </p>
                  ))}
                </div>
                <div>
                  <p className="text-xs font-bold text-[#0E3B40]">Top suppliers</p>
                  {(analytics.top_suppliers || []).map((supplier) => (
                    <p key={supplier.supplier_id || supplier.supplier_name} className="text-xs text-slate-600">
                      {supplier.supplier_name} · {formatKobo(supplier.gmv_kobo)}
                    </p>
                  ))}
                </div>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
