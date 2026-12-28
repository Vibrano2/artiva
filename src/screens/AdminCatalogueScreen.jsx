import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown, ArrowUp, Pencil, Plus, Sparkles, Tag, Trash2, X,
} from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ALL_TRADES, ApiService, formatKobo } from '../services';

const emptyForm = {
  id: null,
  title: '',
  trade: ALL_TRADES[0],
  category: '',
  description: '',
  inclusions: '',
  exclusions: '',
  basePriceNaira: '',
  durationMinutes: 120,
  citiesServed: 'Abuja',
  areasServed: 'Life Camp',
  imageUrl: '',
  sortOrder: 0,
  active: false,
  isExample: false,
  addOns: [],
};

function formFromService(service) {
  return {
    id: service.id,
    title: service.title,
    trade: service.trade,
    category: service.category || '',
    description: service.description || '',
    inclusions: (service.inclusions || []).join('\n'),
    exclusions: (service.exclusions || []).join('\n'),
    basePriceNaira: String(service.base_price ?? ''),
    durationMinutes: service.duration_minutes || 120,
    citiesServed: (service.cities_served || []).join(', '),
    areasServed: (service.areas_served || []).join(', '),
    imageUrl: service.image_url || '',
    sortOrder: service.sort_order || 0,
    active: service.active === true,
    isExample: service.is_example === true,
    addOns: (service.add_ons || []).map((a) => ({
      label: a.label,
      priceNaira: String(a.price_delta ?? ''),
      durationDeltaMinutes: a.duration_delta_minutes ?? '',
      allowQuantity: a.allow_quantity !== false,
    })),
  };
}

const lines = (value) => String(value || '').split('\n').map((v) => v.trim()).filter(Boolean);
const commas = (value) => String(value || '').split(',').map((v) => v.trim()).filter(Boolean);

export function AdminCatalogueScreen() {
  const { showToast } = useApp();
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await ApiService.getAdminCatalogue();
      setServices(Array.isArray(list) ? list : []);
    } catch (err) {
      setLoadError(err?.message || 'Catalogue could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const setField = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));

  const handleSeed = async () => {
    setBusy('seed');
    try {
      const result = await ApiService.seedCatalogueExamples();
      showToast(result.message || 'Example drafts ready.', 'success');
      await load();
    } catch (err) {
      showToast(err?.message || 'Seeding failed.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleSave = async () => {
    const price = Number(form.basePriceNaira);
    if (!form.title.trim() || !Number.isFinite(price) || price <= 0) {
      showToast('Title and a positive base price are required.', 'error');
      return;
    }
    const payload = {
      title: form.title.trim(),
      trade: form.trade,
      category: form.category.trim() || form.trade,
      description: form.description.trim(),
      inclusions: lines(form.inclusions),
      exclusions: lines(form.exclusions),
      base_price_kobo: Math.round(price * 100),
      duration_minutes: Number(form.durationMinutes) || 120,
      cities_served: commas(form.citiesServed),
      areas_served: commas(form.areasServed),
      image_url: form.imageUrl.trim() || null,
      sort_order: Number(form.sortOrder) || 0,
      active: form.active,
      is_example: form.isExample,
      add_ons: form.addOns
        .filter((a) => a.label.trim())
        .map((a) => ({
          label: a.label.trim(),
          price_delta_kobo: Math.round((Number(a.priceNaira) || 0) * 100),
          ...(a.durationDeltaMinutes !== '' && a.durationDeltaMinutes !== null
            ? { duration_delta_minutes: Number(a.durationDeltaMinutes) } : {}),
          allow_quantity: a.allowQuantity !== false,
        })),
    };
    setSaving(true);
    try {
      const result = form.id
        ? await ApiService.updateCatalogueService(form.id, payload)
        : await ApiService.createCatalogueService(payload);
      showToast(result.message || 'Service saved.', 'success');
      setForm(null);
      await load();
    } catch (err) {
      showToast(err?.message || 'Service could not be saved.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (service) => {
    setBusy(service.id);
    try {
      await ApiService.updateCatalogueService(service.id, { active: !service.active });
      showToast(
        service.active ? `${service.title} is now hidden from clients.` : `${service.title} is live for booking.`,
        'success',
      );
      await load();
    } catch (err) {
      showToast(err?.message || 'That could not be done.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (service) => {
    if (!window.confirm(`Delete "${service.title}"? Existing bookings keep their frozen price.`)) return;
    setBusy(service.id);
    try {
      const result = await ApiService.deleteCatalogueService(service.id);
      showToast(result.message || 'Service deleted.', 'success');
      await load();
    } catch (err) {
      showToast(err?.message || 'Delete failed.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const move = async (index, direction) => {
    const next = [...services];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setServices(next);
    try {
      const updated = await ApiService.reorderCatalogue(next.map((s) => s.id));
      if (updated.length) setServices(updated);
    } catch (err) {
      showToast(err?.message || 'Reorder failed.', 'error');
      await load();
    }
  };

  const inputClass = 'w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';
  const labelClass = 'text-xs font-bold text-slate-600 uppercase tracking-widest';

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-24">
      <Header title="Service catalogue" backTo="admin_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-4">
        <div>
          <h1 className="text-xl font-extrabold text-[#0E3B40] flex items-center gap-2">
            <Tag className="w-5 h-5 text-[#147A84]" /> Fixed-price catalogue
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Services clients can book in one tap at a set price. Only active services are public;
            example drafts stay hidden until you review the price and activate them.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setForm({ ...emptyForm })}
            className="py-3 bg-[#147A84] text-white text-xs font-extrabold rounded-2xl flex items-center justify-center gap-1.5">
            <Plus className="w-4 h-4" /> New service
          </button>
          <button type="button" onClick={handleSeed} disabled={busy === 'seed'}
            className="min-h-[44px] py-3 bg-white border border-slate-200 text-[#0E3B40] text-xs font-extrabold rounded-2xl flex items-center justify-center gap-1.5 disabled:opacity-50">
            <Sparkles className="w-4 h-4 text-amber-500" /> {busy === 'seed' ? 'Loading…' : 'Load example drafts'}
          </button>
        </div>

        {form && (
          <section className="bg-white p-5 rounded-3xl border border-[#147A84]/40 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold text-[#0E3B40] text-sm">
                {form.id ? 'Edit service' : 'New service'}
                {form.isExample && <span className="ml-2 px-2 py-0.5 bg-amber-100 text-amber-900 text-xs font-extrabold rounded-full">EXAMPLE, review price</span>}
              </h2>
              <button type="button" aria-label="Close form" onClick={() => setForm(null)} className="p-1.5 text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="block space-y-1.5">
              <span className={labelClass}>Title</span>
              <input value={form.title} onChange={(e) => setField('title', e.target.value)}
                placeholder="e.g. AC servicing (split unit)" className={inputClass} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className={labelClass}>Trade</span>
                <select value={form.trade} onChange={(e) => setField('trade', e.target.value)} className={inputClass}>
                  {ALL_TRADES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className={labelClass}>Category</span>
                <input value={form.category} onChange={(e) => setField('category', e.target.value)}
                  placeholder="e.g. AC & cooling" className={inputClass} />
              </label>
            </div>
            <label className="block space-y-1.5">
              <span className={labelClass}>Description</span>
              <textarea value={form.description} onChange={(e) => setField('description', e.target.value)}
                rows={3} className={inputClass} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className={labelClass}>Base price (₦)</span>
                <input type="number" min="500" step="100" value={form.basePriceNaira}
                  onChange={(e) => setField('basePriceNaira', e.target.value)} className={inputClass} />
              </label>
              <label className="block space-y-1.5">
                <span className={labelClass}>Duration (minutes)</span>
                <input type="number" min="15" max="1440" step="15" value={form.durationMinutes}
                  onChange={(e) => setField('durationMinutes', e.target.value)} className={inputClass} />
              </label>
            </div>
            <label className="block space-y-1.5">
              <span className={labelClass}>Inclusions (one per line)</span>
              <textarea value={form.inclusions} onChange={(e) => setField('inclusions', e.target.value)}
                rows={4} className={inputClass} />
            </label>
            <label className="block space-y-1.5">
              <span className={labelClass}>Exclusions (one per line)</span>
              <textarea value={form.exclusions} onChange={(e) => setField('exclusions', e.target.value)}
                rows={3} className={inputClass} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className={labelClass}>Cities served (comma list)</span>
                <input value={form.citiesServed} onChange={(e) => setField('citiesServed', e.target.value)}
                  placeholder="Abuja" className={inputClass} />
              </label>
              <label className="block space-y-1.5">
                <span className={labelClass}>Areas served (comma list)</span>
                <input value={form.areasServed} onChange={(e) => setField('areasServed', e.target.value)}
                  placeholder="Life Camp" className={inputClass} />
              </label>
            </div>
            <label className="block space-y-1.5">
              <span className={labelClass}>Image URL (https, optional)</span>
              <input value={form.imageUrl} onChange={(e) => setField('imageUrl', e.target.value)}
                placeholder="https://…" className={inputClass} />
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0E3B40]">Add-ons</h3>
                <button type="button"
                  onClick={() => setField('addOns', [...form.addOns, { label: '', priceNaira: '', durationDeltaMinutes: '', allowQuantity: true }])}
                  className="text-xs font-bold text-[#147A84] flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> Add option
                </button>
              </div>
              {form.addOns.map((addOn, index) => (
                <div key={index} className="grid grid-cols-2 sm:grid-cols-[1fr_90px_80px_auto] gap-2 items-end">
                  <label className="block space-y-1 col-span-2 sm:col-span-1">
                    <span className={labelClass}>Label</span>
                    <input value={addOn.label} placeholder="Extra bedroom" className={inputClass}
                      onChange={(e) => {
                        const next = [...form.addOns];
                        next[index] = { ...next[index], label: e.target.value };
                        setField('addOns', next);
                      }} />
                  </label>
                  <label className="block space-y-1">
                    <span className={labelClass}>Price ₦</span>
                    <input type="number" step="100" value={addOn.priceNaira} className={inputClass}
                      onChange={(e) => {
                        const next = [...form.addOns];
                        next[index] = { ...next[index], priceNaira: e.target.value };
                        setField('addOns', next);
                      }} />
                  </label>
                  <label className="block space-y-1">
                    <span className={labelClass}>+ Mins</span>
                    <input type="number" step="15" value={addOn.durationDeltaMinutes} className={inputClass}
                      onChange={(e) => {
                        const next = [...form.addOns];
                        next[index] = { ...next[index], durationDeltaMinutes: e.target.value };
                        setField('addOns', next);
                      }} />
                  </label>
                  <button type="button" aria-label="Remove add-on"
                    onClick={() => setField('addOns', form.addOns.filter((_, i) => i !== index))}
                    className="p-3 text-red-500">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <label className="flex items-center justify-between gap-3 text-sm font-semibold text-[#0E3B40]">
              <span>Live for booking (active)</span>
              <input type="checkbox" checked={form.active}
                onChange={(e) => setField('active', e.target.checked)}
                className="w-5 h-5 accent-[#147A84]" />
            </label>
            <button type="button" onClick={handleSave} disabled={saving}
              className="min-h-[44px] w-full py-3.5 bg-[#147A84] text-white font-extrabold text-sm rounded-2xl disabled:opacity-50">
              {saving ? 'Saving…' : form.id ? 'Save changes' : 'Create service'}
            </button>
          </section>
        )}

        {loading ? (
          <div className="space-y-3" aria-label="Loading catalogue">
            {[1, 2, 3].map((i) => <div key={i} className="h-24 bg-white rounded-3xl border border-slate-200 animate-pulse" />)}
          </div>
        ) : loadError ? (
          <div role="alert" className="bg-white p-8 rounded-3xl border border-red-200 text-center space-y-3">
            <p className="font-bold text-[#0E3B40]">Couldn&apos;t load the catalogue</p>
            <p className="text-xs text-slate-600">{loadError}</p>
            <button type="button" onClick={load} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl">
              Try again
            </button>
          </div>
        ) : services.length === 0 ? (
          <div className="bg-white p-8 rounded-3xl border border-slate-200 text-center space-y-3">
            <Tag className="w-10 h-10 text-slate-300 mx-auto" />
            <h2 className="font-bold text-[#0E3B40]">No catalogue services yet</h2>
            <p className="text-xs text-slate-600">
              Load the example drafts to start from realistic services, review each price, then activate
              or create your first service from scratch.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {services.map((service, index) => (
              <div key={service.id} className="bg-white p-4 rounded-3xl border border-slate-200 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-extrabold text-sm text-[#0E3B40]">{service.title}</p>
                    <p className="text-xs text-slate-600">
                      {service.trade} · {service.duration_minutes} mins
                      {service.cities_served?.length ? ` · ${service.cities_served.join(', ')}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-extrabold ${
                        service.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {service.active ? 'LIVE' : 'INACTIVE'}
                      </span>
                      {service.is_example && (
                        <span className="px-2 py-0.5 rounded-full text-xs font-extrabold bg-amber-100 text-amber-900">
                          EXAMPLE PRICE, REVIEW
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="font-extrabold text-[#147A84] whitespace-nowrap">
                    {formatKobo(service.base_price_kobo)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setForm(formFromService(service))}
                    className="px-3 py-2 bg-[#E8F5F6] text-[#147A84] text-xs font-bold rounded-xl flex items-center gap-1">
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button type="button" disabled={busy === service.id} onClick={() => toggleActive(service)}
                    className={`px-3 py-2 text-xs font-bold rounded-xl disabled:opacity-50 ${
                      service.active ? 'bg-slate-100 text-slate-700' : 'bg-emerald-700 text-white'
                    }`}>
                    {service.active ? 'Deactivate' : 'Activate'}
                  </button>
                  <button type="button" aria-label={`Move ${service.title} up`}
                    onClick={() => move(index, -1)} disabled={index === 0}
                    className="p-2 bg-slate-100 rounded-xl disabled:opacity-40">
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button type="button" aria-label={`Move ${service.title} down`}
                    onClick={() => move(index, 1)} disabled={index === services.length - 1}
                    className="p-2 bg-slate-100 rounded-xl disabled:opacity-40">
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button type="button" disabled={busy === service.id} onClick={() => handleDelete(service)}
                    className="px-3 py-2 bg-red-50 text-red-700 text-xs font-bold rounded-xl disabled:opacity-50 flex items-center gap-1">
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
