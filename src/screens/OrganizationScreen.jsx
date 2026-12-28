import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2, Users, Home, CheckCircle2, XCircle, Star, FileText,
  BarChart3, ShieldCheck, Plus, Printer, Download, Copy,
} from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

const inputCls = 'w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';
const labelCls = 'block text-xs font-bold text-slate-600 uppercase tracking-widest mb-1.5';
const cardCls = 'bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3';
const btnCls = 'min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-extrabold rounded-xl btn-press disabled:opacity-50';
const ghostCls = 'min-h-[44px] px-4 py-2 bg-slate-100 text-[#0E3B40] text-sm font-bold rounded-xl btn-press disabled:opacity-50';

const naira = (kobo) => `₦${(Number(kobo || 0) / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
const currentMonth = () => {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/**
 * B2B property-manager dashboard: organisation switcher (personal vs org),
 * team + invites + limits, properties, book-for-property entry points,
 * approvals queue, preferred pool, monthly statement (print/CSV) and
 * spend analytics. With `inviteToken`, this is the invite-accept page.
 */
export function OrganizationScreen({ inviteToken = null }) {
  const {
    currentUser, navigateTo, showToast, t, activeOrgId, setActiveOrgId,
  } = useApp();
  const [orgs, setOrgs] = useState([]);
  const [org, setOrg] = useState(null);
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [team, setTeam] = useState({ members: [], invites: [] });
  const [properties, setProperties] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [pool, setPool] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [statement, setStatement] = useState(null);
  const [month, setMonth] = useState(currentMonth());
  const [audit, setAudit] = useState([]);
  const [invitePreview, setInvitePreview] = useState(null);
  const [inviteError, setInviteError] = useState(null);
  const [createdInvite, setCreatedInvite] = useState(null);
  const [poolSearch, setPoolSearch] = useState('');
  const [poolResults, setPoolResults] = useState([]);
  const [orgForm, setOrgForm] = useState({ name: '', type: 'estate', contact_email: '', contact_phone: '', city: '' });
  const [inviteForm, setInviteForm] = useState({ contact: '', role: 'member' });
  const [propertyForm, setPropertyForm] = useState({
    name: '', address: '', city: '', area: '', units_count: '', notes: '', access_instructions: '',
  });
  const [editingProperty, setEditingProperty] = useState(null);
  const [limitDrafts, setLimitDrafts] = useState({});

  const orgId = org?.id || null;
  const perms = org?.permissions || {};

  const loadOrgs = useCallback(async () => {
    if (!currentUser) { setLoading(false); return; }
    try {
      const rows = await ApiService.getMyOrganizations();
      setOrgs(rows);
      const chosen = rows.find((o) => o.id === activeOrgId) || rows[0] || null;
      setOrg(chosen);
      if (chosen && chosen.id !== activeOrgId) setActiveOrgId(chosen.id);
    } catch (err) {
      showToast(err?.message || t('common.errorGeneric'), 'error');
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => { void loadOrgs(); }, [loadOrgs]);

  useEffect(() => {
    if (!inviteToken) return;
    ApiService.getOrgInvitePreview(inviteToken)
      .then(setInvitePreview)
      .catch((err) => setInviteError(err?.message || 'Invite not found.'));
  }, [inviteToken]);

  const loadOrgData = useCallback(async () => {
    if (!orgId) return;
    const [teamData, props, orgJobs, approvalRows, poolRows, analyticsData] = await Promise.all([
      ApiService.getOrgTeam(orgId).catch(() => ({ members: [], invites: [] })),
      ApiService.getOrgProperties(orgId, true).catch(() => []),
      ApiService.getOrgJobs(orgId).catch(() => []),
      ApiService.getOrgApprovals(orgId).catch(() => []),
      ApiService.getOrgPool(orgId).catch(() => []),
      ApiService.getOrgAnalytics(orgId).catch(() => null),
    ]);
    setTeam(teamData);
    setProperties(props);
    setJobs(orgJobs);
    setApprovals(approvalRows);
    setPool(poolRows);
    setAnalytics(analyticsData);
    if (perms.manage_team) {
      setAudit(await ApiService.getOrgAudit(orgId).catch(() => []));
    }
  }, [orgId]);

  useEffect(() => { void loadOrgData(); }, [loadOrgData]);

  useEffect(() => {
    if (!orgId || tab !== 'statement') return;
    ApiService.getOrgStatement(orgId, month)
      .then(setStatement)
      .catch((err) => showToast(err?.message || t('common.errorGeneric'), 'error'));
  }, [orgId, tab, month]);

  const run = async (fn, successMessage) => {
    setBusy(true);
    try {
      const result = await fn();
      if (successMessage) showToast(result?.message || successMessage, 'success');
      await loadOrgs();
      await loadOrgData();
      return result;
    } catch (err) {
      showToast(err?.message || t('common.errorGeneric'), 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const switchOrg = (nextId) => {
    if (!nextId) {
      setActiveOrgId(null);
      navigateTo('client_dash');
      return;
    }
    setActiveOrgId(nextId);
    setOrg(orgs.find((o) => o.id === nextId) || null);
    setTab('overview');
  };

  const acceptInvite = async () => {
    if (!currentUser) { navigateTo('login'); return; }
    const result = await run(() => ApiService.acceptOrgInvite(inviteToken), 'Welcome to the team.');
    if (result?.organisation) {
      setActiveOrgId(result.organisation.id);
      navigateTo('organizations');
    }
  };

  if (inviteToken) {
    return (
      <div className="min-h-screen bg-[#F4F8F8] pb-12">
        <Header title={t('org.title')} backTo="home" />
        <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-8 space-y-4">
          <div className={cardCls}>
            <Building2 className="w-8 h-8 text-[#147A84]" />
            {inviteError && <p className="text-sm text-red-600 font-semibold">{inviteError}</p>}
            {invitePreview && (
              <>
                <h1 className="text-lg font-extrabold text-[#0E3B40]">
                  {t('org.inviteTitle', { name: invitePreview.organisation_name || '' })}
                </h1>
                <p className="text-sm text-slate-600">
                  {t('org.inviteBody', { role: invitePreview.role })}
                </p>
                {invitePreview.expired || invitePreview.status !== 'pending' ? (
                  <p className="text-sm text-red-600 font-semibold">{t('org.inviteExpired')}</p>
                ) : (
                  <button type="button" disabled={busy} onClick={acceptInvite} className={`${btnCls} w-full py-3.5`}>
                    {currentUser ? t('org.acceptInvite') : t('org.signInToAccept')}
                  </button>
                )}
                {!currentUser && (
                  <button type="button" onClick={() => navigateTo('signup')} className={`${ghostCls} w-full py-3`}>
                    {t('common.signup')}
                  </button>
                )}
              </>
            )}
            {!invitePreview && !inviteError && <p className="text-sm text-slate-500">{t('common.loading')}</p>}
          </div>
        </main>
      </div>
    );
  }

  const createOrg = async (e) => {
    e.preventDefault();
    const result = await run(() => ApiService.createOrganization({
      name: orgForm.name.trim(), type: orgForm.type,
      contact_email: orgForm.contact_email.trim() || undefined,
      contact_phone: orgForm.contact_phone.trim() || undefined,
      city: orgForm.city.trim(),
    }), t('org.created'));
    if (result?.organisation) setActiveOrgId(result.organisation.id);
  };

  const tabs = [
    ['overview', t('org.overview'), BarChart3],
    ['properties', t('org.properties'), Home],
    ['team', t('org.team'), Users],
    ['approvals', `${t('org.approvals')}${approvals.filter((a) => a.status === 'pending').length ? ` (${approvals.filter((a) => a.status === 'pending').length})` : ''}`, ShieldCheck],
    ['pool', t('org.pool'), Star],
    ['statement', t('org.statement'), FileText],
  ];

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-16">
      <Header title={t('org.title')} backTo="client_dash" />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-4">
        <div className="flex items-center gap-3">
          <Building2 className="w-7 h-7 text-[#147A84]" />
          <div>
            <h1 className="text-xl font-extrabold text-[#0E3B40]">{t('org.title')}</h1>
            <p className="text-xs text-slate-500">{t('org.subtitle')}</p>
          </div>
        </div>

        {/* Personal vs organisation switcher */}
        <div className={cardCls}>
          <label className={labelCls} htmlFor="org-switcher">{t('org.context')}</label>
          <select
            id="org-switcher"
            className={inputCls}
            value={orgId || ''}
            onChange={(e) => switchOrg(e.target.value)}
          >
            <option value="">{t('org.personal')}</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>{o.name}, {o.my_role}</option>
            ))}
          </select>
          {org && (
            <p className="text-xs text-slate-500">
              {org.type} · {org.city} · {t('org.yourRole')}: <strong>{org.my_role}</strong>
              {org.per_job_limit_kobo != null && <> · {t('org.perJobLimit')}: {naira(org.per_job_limit_kobo)}</>}
              {org.monthly_limit_kobo != null && <> · {t('org.monthlyLimit')}: {naira(org.monthly_limit_kobo)}</>}
            </p>
          )}
        </div>

        {loading && <p className="text-sm text-slate-500">{t('common.loading')}</p>}

        {!loading && orgs.length === 0 && (
          <form onSubmit={createOrg} className={cardCls}>
            <h2 className="font-extrabold text-[#0E3B40]">{t('org.create')}</h2>
            <div>
              <label className={labelCls} htmlFor="org-name">{t('org.name')}</label>
              <input id="org-name" className={inputCls} required value={orgForm.name}
                onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls} htmlFor="org-type">{t('org.type')}</label>
                <select id="org-type" className={inputCls} value={orgForm.type}
                  onChange={(e) => setOrgForm({ ...orgForm, type: e.target.value })}>
                  <option value="estate">Estate</option>
                  <option value="agency">Agency</option>
                  <option value="company">Company</option>
                </select>
              </div>
              <div>
                <label className={labelCls} htmlFor="org-city">{t('org.city')}</label>
                <input id="org-city" className={inputCls} required value={orgForm.city}
                  onChange={(e) => setOrgForm({ ...orgForm, city: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls} htmlFor="org-email">{t('org.contactEmail')}</label>
                <input id="org-email" type="email" className={inputCls} value={orgForm.contact_email}
                  onChange={(e) => setOrgForm({ ...orgForm, contact_email: e.target.value })} />
              </div>
              <div>
                <label className={labelCls} htmlFor="org-phone">{t('org.contactPhone')}</label>
                <input id="org-phone" className={inputCls} value={orgForm.contact_phone}
                  onChange={(e) => setOrgForm({ ...orgForm, contact_phone: e.target.value })} />
              </div>
            </div>
            <button type="submit" disabled={busy} className={`${btnCls} w-full py-3.5`}>{t('org.create')}</button>
          </form>
        )}

        {org && (
          <>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {tabs.map(([key, label, Icon]) => (
                <button
                  key={key} type="button" onClick={() => setTab(key)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap ${tab === key ? 'bg-[#147A84] text-white' : 'bg-white text-slate-700 border border-slate-200'}`}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>

            {tab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    [t('org.properties'), analytics?.kpis.properties ?? properties.filter((p) => p.status === 'active').length],
                    [t('org.team'), analytics?.kpis.team_members ?? team.members.length],
                    [t('org.activeJobs'), analytics?.kpis.active_jobs ?? 0],
                    [t('org.pendingApprovals'), analytics?.kpis.pending_approvals ?? 0],
                    [t('org.paid'), naira(analytics?.kpis.paid_kobo)],
                    [t('org.held'), naira(analytics?.kpis.held_kobo)],
                    [t('org.released'), naira(analytics?.kpis.released_kobo)],
                    [t('org.fees'), naira(analytics?.kpis.fees_kobo)],
                  ].map(([label, value]) => (
                    <div key={label} className="bg-white p-3.5 rounded-2xl border border-slate-200/80">
                      <p className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{label}</p>
                      <p className="text-base font-extrabold text-[#0E3B40] mt-1">{value}</p>
                    </div>
                  ))}
                </div>
                {analytics && (
                  <div className="grid sm:grid-cols-2 gap-4">
                    {[
                      [t('org.byProperty'), analytics.by_property],
                      [t('org.byTrade'), analytics.by_trade],
                      [t('org.byMonth'), analytics.by_month],
                      [t('org.byStatus'), analytics.by_status],
                    ].map(([title, rows]) => (
                      <div key={title} className={cardCls}>
                        <h3 className="font-bold text-sm text-[#0E3B40]">{title}</h3>
                        {rows.length === 0 && <p className="text-xs text-slate-500">{t('org.noJobs')}</p>}
                        {rows.map((row) => (
                          <div key={row.key} className="flex justify-between text-xs text-slate-600">
                            <span className="font-semibold">{row.label} ({row.jobs})</span>
                            <span>{naira(row.job_value_kobo)}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
                <div className={cardCls}>
                  <h3 className="font-bold text-sm text-[#0E3B40]">{t('org.jobs')}</h3>
                  {jobs.length === 0 && <p className="text-xs text-slate-500">{t('org.noJobs')}</p>}
                  {jobs.slice(0, 20).map((job) => (
                    <button
                      key={job.id} type="button"
                      onClick={() => navigateTo('chat_screen', { job })}
                      className="w-full flex justify-between gap-3 text-left text-xs py-1.5 border-b border-slate-100 last:border-0"
                    >
                      <span className="font-semibold text-[#0E3B40]">
                        {job.trade} · {job.property_name || ''} · {job.status}
                      </span>
                      <span className="text-slate-500">{naira(job.budget_kobo ?? Math.round((job.budget || 0) * 100))}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === 'properties' && (
              <div className="space-y-4">
                {properties.map((property) => (
                  <div key={property.id} className={cardCls}>
                    <div className="flex justify-between gap-3">
                      <div>
                        <h3 className="font-extrabold text-[#0E3B40]">{property.name}</h3>
                        <p className="text-xs text-slate-500">
                          {property.address} · {property.area ? `${property.area}, ` : ''}{property.city}
                          {property.units_count != null && <> · {property.units_count} units</>}
                          {property.status === 'archived' && <> · archived</>}
                        </p>
                        {property.access_instructions && (
                          <p className="text-xs text-slate-500 mt-1">Access (org only): {property.access_instructions}</p>
                        )}
                        {property.notes && <p className="text-xs text-slate-500">Notes: {property.notes}</p>}
                      </div>
                    </div>
                    {property.status === 'active' && perms.book && (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={btnCls}
                          onClick={() => navigateTo('post_job', { routeParams: { org_id: orgId, property_id: property.id } })}>
                          {t('org.bookJob')}
                        </button>
                        <button type="button" className={ghostCls}
                          onClick={() => navigateTo('catalogue', { routeParams: { org_id: orgId, property_id: property.id } })}>
                          {t('org.bookCatalogue')}
                        </button>
                        <button type="button" className={ghostCls}
                          onClick={() => navigateTo('recurring_plans', { routeParams: { org_id: orgId, property_id: property.id } })}>
                          {t('org.bookRecurring')}
                        </button>
                        <button type="button" className={ghostCls}
                          onClick={() => navigateTo('public_directory')}>
                          {t('org.directHire')}
                        </button>
                      </div>
                    )}
                    {perms.manage_properties && property.status === 'active' && (
                      <div className="flex gap-2">
                        <button type="button" className={ghostCls} onClick={() => {
                          setEditingProperty(property.id);
                          setPropertyForm({
                            name: property.name, address: property.address, city: property.city,
                            area: property.area || '', units_count: property.units_count ?? '',
                            notes: property.notes || '', access_instructions: property.access_instructions || '',
                          });
                        }}>{t('org.edit')}</button>
                        <button type="button" className={ghostCls} disabled={busy}
                          onClick={() => run(() => ApiService.archiveOrgProperty(orgId, property.id), 'Property archived.')}>
                          {t('org.archive')}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {perms.manage_properties && (
                  <form
                    className={cardCls}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const payload = {
                        ...propertyForm,
                        units_count: propertyForm.units_count === '' ? null : Number(propertyForm.units_count),
                      };
                      const result = editingProperty
                        ? await run(() => ApiService.updateOrgProperty(orgId, editingProperty, payload), 'Property updated.')
                        : await run(() => ApiService.createOrgProperty(orgId, payload), 'Property added.');
                      if (result) {
                        setEditingProperty(null);
                        setPropertyForm({ name: '', address: '', city: '', area: '', units_count: '', notes: '', access_instructions: '' });
                      }
                    }}
                  >
                    <h3 className="font-extrabold text-[#0E3B40]">{editingProperty ? t('org.editProperty') : t('org.addProperty')}</h3>
                    {[['name', t('org.propertyName')], ['address', t('org.addressPrivate')], ['city', t('org.city')],
                      ['area', t('org.area')], ['units_count', t('org.units')], ['notes', t('org.notesPrivate')],
                      ['access_instructions', t('org.accessPrivate')]].map(([key, label]) => (
                      <div key={key}>
                        <label className={labelCls} htmlFor={`prop-${key}`}>{label}</label>
                        <input
                          id={`prop-${key}`} className={inputCls}
                          type={key === 'units_count' ? 'number' : 'text'}
                          required={['name', 'address', 'city'].includes(key)}
                          value={propertyForm[key]}
                          onChange={(e) => setPropertyForm({ ...propertyForm, [key]: e.target.value })}
                        />
                      </div>
                    ))}
                    <button type="submit" disabled={busy} className={`${btnCls} w-full py-3`}>
                      <Plus className="w-4 h-4 inline" /> {editingProperty ? t('common.save') : t('org.addProperty')}
                    </button>
                  </form>
                )}
              </div>
            )}

            {tab === 'team' && (
              <div className="space-y-4">
                <div className={cardCls}>
                  <h3 className="font-extrabold text-[#0E3B40]">{t('org.team')}</h3>
                  {team.members.map((member) => {
                    const draft = limitDrafts[member.uid] || {};
                    return (
                      <div key={member.uid} className="border-b border-slate-100 last:border-0 py-2.5 space-y-2">
                        <div className="flex justify-between gap-3 text-sm">
                          <span className="font-bold text-[#0E3B40]">{member.name || member.email || member.uid}</span>
                          <span className="text-xs font-bold uppercase text-[#147A84]">{member.role}</span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {member.email || ''} {member.phone || ''}
                          {' · '}{t('org.perJobLimit')}: {member.per_job_limit_kobo == null ? t('org.noLimit') : naira(member.per_job_limit_kobo)}
                          {' · '}{t('org.monthlyLimit')}: {member.monthly_limit_kobo == null ? t('org.noLimit') : naira(member.monthly_limit_kobo)}
                        </p>
                        {perms.manage_team && member.role !== 'owner' && (
                          <div className="flex flex-wrap items-end gap-2">
                            <label className="text-[11px] font-bold text-slate-500 uppercase">
                              {t('org.role')}
                              <select
                                className="block mt-1 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                                value={member.role}
                                disabled={busy || member.uid === currentUser.uid}
                                onChange={(e) => run(
                                  () => ApiService.updateOrgMember(orgId, member.uid, { role: e.target.value }),
                                  'Role updated.',
                                )}
                              >
                                {org.my_role === 'owner' && <option value="admin">admin</option>}
                                <option value="member">member</option>
                                <option value="viewer">viewer</option>
                              </select>
                            </label>
                            <label className="text-[11px] font-bold text-slate-500 uppercase">
                              {t('org.perJobLimit')} (₦)
                              <input
                                type="number" min="0" placeholder={t('org.noLimit')}
                                className="block mt-1 w-28 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                                value={draft.perJob ?? (member.per_job_limit_kobo == null ? '' : member.per_job_limit_kobo / 100)}
                                onChange={(e) => setLimitDrafts({ ...limitDrafts, [member.uid]: { ...draft, perJob: e.target.value } })}
                              />
                            </label>
                            <label className="text-[11px] font-bold text-slate-500 uppercase">
                              {t('org.monthlyLimit')} (₦)
                              <input
                                type="number" min="0" placeholder={t('org.noLimit')}
                                className="block mt-1 w-28 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                                value={draft.monthly ?? (member.monthly_limit_kobo == null ? '' : member.monthly_limit_kobo / 100)}
                                onChange={(e) => setLimitDrafts({ ...limitDrafts, [member.uid]: { ...draft, monthly: e.target.value } })}
                              />
                            </label>
                            <button
                              type="button" className={ghostCls} disabled={busy}
                              onClick={() => run(() => ApiService.updateOrgMember(orgId, member.uid, {
                                per_job_limit_kobo: draft.perJob === '' || draft.perJob === undefined
                                  ? (draft.perJob === '' ? null : member.per_job_limit_kobo)
                                  : Math.round(Number(draft.perJob) * 100),
                                monthly_limit_kobo: draft.monthly === '' || draft.monthly === undefined
                                  ? (draft.monthly === '' ? null : member.monthly_limit_kobo)
                                  : Math.round(Number(draft.monthly) * 100),
                              }), 'Limits updated.')}
                            >{t('common.save')}</button>
                            {member.uid !== currentUser.uid && (
                              <button type="button" className={ghostCls} disabled={busy}
                                onClick={() => run(() => ApiService.removeOrgMember(orgId, member.uid), 'Member removed.')}>
                                {t('org.remove')}
                              </button>
                            )}
                            {perms.transfer_ownership && (
                              <button type="button" className={ghostCls} disabled={busy}
                                onClick={() => run(() => ApiService.transferOrgOwnership(orgId, member.uid), 'Ownership transferred.')}>
                                {t('org.transfer')}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {perms.manage_team && (
                  <form
                    className={cardCls}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const contact = inviteForm.contact.trim();
                      const payload = contact.includes('@')
                        ? { email: contact, role: inviteForm.role }
                        : { phone: contact, role: inviteForm.role };
                      const result = await run(() => ApiService.inviteToOrganization(orgId, payload));
                      if (result) {
                        setCreatedInvite(result);
                        setInviteForm({ contact: '', role: 'member' });
                        showToast(result.message, 'success');
                      }
                    }}
                  >
                    <h3 className="font-extrabold text-[#0E3B40]">{t('org.invite')}</h3>
                    <p className="text-xs text-slate-500">{t('org.inviteNote')}</p>
                    <div className="flex gap-2">
                      <input
                        className={inputCls} required placeholder="email@example.com / 0803…"
                        value={inviteForm.contact}
                        onChange={(e) => setInviteForm({ ...inviteForm, contact: e.target.value })}
                      />
                      <select
                        className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-bold"
                        value={inviteForm.role}
                        onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value })}
                      >
                        {org.my_role === 'owner' && <option value="admin">admin</option>}
                        <option value="member">member</option>
                        <option value="viewer">viewer</option>
                      </select>
                    </div>
                    <button type="submit" disabled={busy} className={`${btnCls} w-full py-3`}>{t('org.invite')}</button>
                    {createdInvite?.invite_link && (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-2">
                        <p className="text-xs font-semibold text-emerald-900 break-all">{createdInvite.invite_link}</p>
                        <button
                          type="button" className={ghostCls}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(createdInvite.invite_link);
                              showToast(t('org.copied'), 'success');
                            } catch { showToast(createdInvite.invite_link, 'info'); }
                          }}
                        ><Copy className="w-3.5 h-3.5 inline" /> {t('org.copyLink')}</button>
                      </div>
                    )}
                    {team.invites.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-bold text-slate-500">{t('org.pendingInvites')}</p>
                        {team.invites.map((invite) => (
                          <div key={invite.id} className="flex justify-between text-xs text-slate-600">
                            <span>{invite.email || invite.phone} · {invite.role}</span>
                            <button type="button" className="font-bold text-red-600" disabled={busy}
                              onClick={() => run(() => ApiService.revokeOrgInvite(orgId, invite.id), 'Invite revoked.')}>
                              {t('org.revoke')}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </form>
                )}

                {perms.manage_team && audit.length > 0 && (
                  <div className={cardCls}>
                    <h3 className="font-extrabold text-[#0E3B40]">{t('org.audit')}</h3>
                    {audit.slice(0, 30).map((entry) => (
                      <p key={entry.id} className="text-xs text-slate-600">
                        {entry.created_at ? new Date(entry.created_at).toLocaleString() : ''} · {entry.action}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'approvals' && (
              <div className="space-y-3">
                {approvals.length === 0 && (
                  <div className={cardCls}><p className="text-sm text-slate-500">{t('org.noApprovals')}</p></div>
                )}
                {approvals.map((approval) => (
                  <div key={approval.id} className={cardCls}>
                    <div className="flex justify-between gap-3">
                      <p className="font-bold text-sm text-[#0E3B40]">
                        {approval.mode} · {naira(approval.amount_kobo)}
                      </p>
                      <span className="text-xs font-extrabold uppercase text-[#147A84]">{approval.status}</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {t('org.requestedBy')}: {approval.requested_by}
                      {approval.reasons?.map((r) => ` · ${r.type.replaceAll('_', ' ')}`).join('')}
                      {approval.decision_reason && <> · {approval.decision_reason}</>}
                    </p>
                    {approval.status === 'pending' && perms.decide_approvals
                      && approval.requested_by !== currentUser.uid && (
                      <div className="flex gap-2">
                        <button type="button" className={btnCls} disabled={busy}
                          onClick={() => run(() => ApiService.decideOrgApproval(orgId, approval.id, true), 'Approved.')}>
                          <CheckCircle2 className="w-4 h-4 inline" /> {t('org.approve')}
                        </button>
                        <button type="button" className={ghostCls} disabled={busy}
                          onClick={() => run(() => ApiService.decideOrgApproval(orgId, approval.id, false), 'Rejected.')}>
                          <XCircle className="w-4 h-4 inline" /> {t('org.reject')}
                        </button>
                      </div>
                    )}
                    {approval.status === 'approved' && approval.requested_by === currentUser.uid && (
                      <button
                        type="button" className={`${btnCls} w-full py-3`} disabled={busy}
                        onClick={async () => {
                          const result = await run(
                            () => ApiService.completeApprovedBooking(approval),
                            'Booking completed.',
                          );
                          if (result) setTab('overview');
                        }}
                      >{t('org.completeBooking')}</button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {tab === 'pool' && (
              <div className="space-y-4">
                <div className={cardCls}>
                  <h3 className="font-extrabold text-[#0E3B40]">{t('org.pool')}</h3>
                  <p className="text-xs text-slate-500">{t('org.poolNote')}</p>
                  {pool.length === 0 && <p className="text-sm text-slate-500">{t('org.poolEmpty')}</p>}
                  {pool.map((artisan) => (
                    <div key={artisan.id} className="flex justify-between items-center gap-3 text-sm">
                      <span className="font-bold text-[#0E3B40]">{artisan.name} · {artisan.trade}</span>
                      {perms.manage_pool && (
                        <button type="button" className={ghostCls} disabled={busy}
                          onClick={() => run(() => ApiService.removeFromOrgPool(orgId, artisan.id), 'Removed from pool.')}>
                          {t('org.remove')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {perms.manage_pool && (
                  <div className={cardCls}>
                    <label className={labelCls} htmlFor="pool-search">{t('org.addToPool')}</label>
                    <div className="flex gap-2">
                      <input
                        id="pool-search" className={inputCls} value={poolSearch}
                        placeholder={t('find.searchPlaceholder')}
                        onChange={(e) => setPoolSearch(e.target.value)}
                      />
                      <button
                        type="button" className={btnCls} disabled={busy}
                        onClick={async () => {
                          try {
                            const data = await ApiService.getPublicArtisans({ search: poolSearch });
                            setPoolResults(data.artisans || []);
                          } catch (err) {
                            showToast(err?.message || t('common.errorGeneric'), 'error');
                          }
                        }}
                      >{t('common.search')}</button>
                    </div>
                    {poolResults.map((artisan) => (
                      <div key={artisan.id} className="flex justify-between items-center gap-3 text-sm">
                        <span className="font-semibold text-[#0E3B40]">{artisan.name} · {artisan.trade}</span>
                        <button type="button" className={ghostCls} disabled={busy}
                          onClick={() => run(() => ApiService.addToOrgPool(orgId, artisan.id), 'Added to preferred pool.')}>
                          <Plus className="w-3.5 h-3.5 inline" /> {t('org.add')}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'statement' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2 items-end">
                  <label className="text-xs font-bold text-slate-500">
                    {t('org.month')}
                    <input
                      type="month" className="block mt-1 p-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold"
                      value={month} onChange={(e) => setMonth(e.target.value)}
                    />
                  </label>
                  <button type="button" className={btnCls} onClick={() => window.print()}>
                    <Printer className="w-4 h-4 inline" /> {t('org.print')}
                  </button>
                  {perms.export_statement && (
                    <button
                      type="button" className={ghostCls} disabled={busy}
                      onClick={async () => {
                        try { await ApiService.downloadOrgStatementCsv(orgId, month); }
                        catch (err) { showToast(err?.message || t('common.errorGeneric'), 'error'); }
                      }}
                    ><Download className="w-4 h-4 inline" /> CSV</button>
                  )}
                </div>
                {statement && (
                  <div id="org-statement" className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
                    <style>{'@media print { body * { visibility: hidden; } #org-statement, #org-statement * { visibility: visible; } #org-statement { position: absolute; inset: 0; border: none; } }'}</style>
                    <div>
                      <h2 className="text-lg font-extrabold text-[#0E3B40]">
                        {statement.organisation.name}, {t('org.statement')} {statement.month}
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">{statement.note}</p>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                      {[
                        [t('org.jobs'), statement.totals.jobs],
                        [t('org.jobValue'), naira(statement.totals.job_value_kobo)],
                        [t('org.paid'), naira(statement.totals.paid_kobo)],
                        [t('org.held'), naira(statement.totals.held_kobo)],
                        [t('org.released'), naira(statement.totals.released_kobo)],
                        [t('org.refunded'), naira(statement.totals.refunded_kobo)],
                        [t('org.platformFee'), naira(statement.totals.platform_fee_kobo)],
                        [t('org.commission'), naira(statement.totals.commission_kobo)],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{label}</p>
                          <p className="font-extrabold text-[#0E3B40]">{value}</p>
                        </div>
                      ))}
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-[#0E3B40] mb-2">{t('org.byProperty')}</h3>
                      {statement.by_property.map((row) => (
                        <div key={row.property_id || row.property_name} className="flex justify-between text-xs text-slate-600 py-1">
                          <span className="font-semibold">{row.property_name} ({row.jobs})</span>
                          <span>{t('org.paid')} {naira(row.paid_kobo)} · {t('org.fees')} {naira(row.fees_kobo)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead>
                          <tr className="text-slate-500 uppercase tracking-wider">
                            <th className="py-1.5 pr-2">{t('org.property')}</th>
                            <th className="py-1.5 pr-2">{t('org.trade')}</th>
                            <th className="py-1.5 pr-2">{t('org.status')}</th>
                            <th className="py-1.5 pr-2 text-right">{t('org.jobValue')}</th>
                            <th className="py-1.5 pr-2 text-right">{t('org.paid')}</th>
                            <th className="py-1.5 text-right">{t('org.fees')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {statement.lines.map((line) => (
                            <tr key={line.job_id} className="border-t border-slate-100 text-slate-700">
                              <td className="py-1.5 pr-2 font-semibold">{line.property_name || '-'}</td>
                              <td className="py-1.5 pr-2">{line.trade}</td>
                              <td className="py-1.5 pr-2">{line.status} / {line.escrow_status}</td>
                              <td className="py-1.5 pr-2 text-right">{naira(line.job_value_kobo)}</td>
                              <td className="py-1.5 pr-2 text-right">{naira(line.paid_kobo)}</td>
                              <td className="py-1.5 text-right">{naira(line.fees_kobo)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {statement.lines.length === 0 && (
                        <p className="text-xs text-slate-500 py-3">{t('org.noJobsMonth')}</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {!loading && orgs.length > 0 && (
          <details className={cardCls}>
            <summary className="font-bold text-sm text-[#0E3B40] cursor-pointer">{t('org.createAnother')}</summary>
            <form onSubmit={createOrg} className="space-y-3 pt-3">
              <input className={inputCls} required placeholder={t('org.name')} value={orgForm.name}
                onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} />
              <div className="grid grid-cols-2 gap-3">
                <select className={inputCls} value={orgForm.type}
                  onChange={(e) => setOrgForm({ ...orgForm, type: e.target.value })}>
                  <option value="estate">Estate</option>
                  <option value="agency">Agency</option>
                  <option value="company">Company</option>
                </select>
                <input className={inputCls} required placeholder={t('org.city')} value={orgForm.city}
                  onChange={(e) => setOrgForm({ ...orgForm, city: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="email" className={inputCls} placeholder={t('org.contactEmail')} value={orgForm.contact_email}
                  onChange={(e) => setOrgForm({ ...orgForm, contact_email: e.target.value })} />
                <input className={inputCls} placeholder={t('org.contactPhone')} value={orgForm.contact_phone}
                  onChange={(e) => setOrgForm({ ...orgForm, contact_phone: e.target.value })} />
              </div>
              <button type="submit" disabled={busy} className={`${btnCls} w-full py-3`}>{t('org.create')}</button>
            </form>
          </details>
        )}
      </main>
    </div>
  );
}
