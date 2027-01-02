import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { Header } from '../components/Header';
import { AdminSecurityPanel } from '../components/AdminSecurityPanel';
import { useApp } from '../context/AppContext';
import { AdminMfaService, clearAdminMfaToken } from '../services/adminMfaService';
import { adminRolesOf, ADMIN_ROLE_LABELS } from '../utils/adminRoles';

export function AdminSecurityScreen() {
  const { currentUser, logout, showToast } = useApp();
  const roles = adminRolesOf(currentUser)
    .map((role) => ADMIN_ROLE_LABELS[role] || role)
    .join(' · ');

  const signOutEverywhere = async () => {
    await AdminMfaService.logoutAll();
    clearAdminMfaToken();
    showToast('Signed out everywhere. Sign in again to continue.', 'success');
    await logout();
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Security settings" backTo="admin_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-5">
        <div className="bg-slate-900 text-white p-6 rounded-3xl flex items-center gap-3">
          <ShieldCheck className="w-8 h-8 shrink-0 text-emerald-400" />
          <div className="min-w-0">
            <h1 className="text-xl font-bold">Security settings</h1>
            <p className="text-xs text-slate-300 break-words">
              Your account only{roles ? ` · ${roles}` : ''}
            </p>
          </div>
        </div>
        <AdminSecurityPanel onSignOutEverywhere={signOutEverywhere} />
      </main>
    </div>
  );
}
