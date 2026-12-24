import React, { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

/**
 * Personal vs organisation booking context picker for booking forms.
 * value: { org_id, property_id } or null for personal. Renders nothing
 * when the user has no organisations (personal flow unchanged).
 */
export function OrgBookingPicker({ value, onChange }) {
  const { currentUser, activeOrgId, t } = useApp();
  const [orgs, setOrgs] = useState([]);
  const [properties, setProperties] = useState([]);

  useEffect(() => {
    if (!currentUser) return;
    ApiService.getMyOrganizations()
      .then((rows) => setOrgs(rows.filter((o) => o.permissions?.book)))
      .catch(() => setOrgs([]));
  }, [currentUser]);

  const orgId = value?.org_id || '';
  useEffect(() => {
    if (!orgId) { setProperties([]); return; }
    ApiService.getOrgProperties(orgId)
      .then(setProperties)
      .catch(() => setProperties([]));
  }, [orgId]);

  if (orgs.length === 0) return null;

  const selectClass = 'w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#16858F] focus:outline-hidden';

  return (
    <div className="bg-[#E8F5F6] border border-[#16858F]/20 rounded-2xl p-3.5 space-y-2.5">
      <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#0E3B40]">
        <Building2 className="w-4 h-4 text-[#16858F]" /> {t('org.bookFor')}
      </p>
      <select
        aria-label={t('org.bookFor')}
        className={selectClass}
        value={orgId}
        onChange={(e) => {
          const next = e.target.value;
          onChange(next ? { org_id: next, property_id: '' } : null);
        }}
      >
        <option value="">{t('org.personal')}</option>
        {orgs.map((org) => (
          <option key={org.id} value={org.id}>{org.name} ({org.my_role})</option>
        ))}
      </select>
      {orgId && (
        <select
          aria-label={t('org.property')}
          className={selectClass}
          value={value?.property_id || ''}
          onChange={(e) => onChange({ org_id: orgId, property_id: e.target.value })}
        >
          <option value="">{t('org.selectProperty')}</option>
          {properties.map((property) => (
            <option key={property.id} value={property.id}>
              {property.name} — {property.area || property.city}
            </option>
          ))}
        </select>
      )}
      {orgId && properties.length === 0 && (
        <p className="text-[11px] text-slate-500">{t('org.noProperties')}</p>
      )}
      {orgId && activeOrgId && orgId !== activeOrgId && (
        <p className="text-[11px] text-slate-500">{t('org.switchNote')}</p>
      )}
    </div>
  );
}

/** Initial picker value from route params (book-for-property entry points). */
export function orgPickerInitial(routeParams) {
  if (routeParams?.org_id && routeParams?.property_id) {
    return { org_id: routeParams.org_id, property_id: routeParams.property_id };
  }
  if (routeParams?.org_id) return { org_id: routeParams.org_id, property_id: '' };
  return null;
}
