import React, { useEffect, useState } from 'react';
import { ShieldCheck, UserPlus } from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import { ADMIN_ROLE_LABELS } from '../utils/adminRoles';
import { AdminMfaService } from '../services/adminMfaService';
import { AdminMfaManage } from '../components/AdminMfaGate';

const ALL_ROLES = Object.keys(ADMIN_ROLE_LABELS);

function RolePicker({ value, onChange }) {
  const toggle = (role) => {
    if (role === 'super_admin') return onChange(value.includes(role) ? [] : ['super_admin']);
    const next = value.filter((r) => r !== 'super_admin');
    return onChange(next.includes(role) ? next.filter((r) => r !== role) : [...next, role]);
  };
  return (
    <div className="flex flex-wrap gap-2">
      {ALL_ROLES.map((role) => (
        <button key={role} type="button" onClick={() => toggle(role)}
          className={`min-h-[44px] px-4 py-1.5 rounded-full text-sm font-bold border ${value.includes(role) ? 'bg-[#147A84] text-white border-[#147A84]' : 'bg-white text-slate-600 border-slate-200'}`}>
          {ADMIN_ROLE_LABELS[role]}
        </button>
      ))}
    </div>
  );
}

export function AdminAdminsScreen() {
  const { showToast, currentUser } = useApp();
  const [data, setData] = useState({ admins: [], invites: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState(['support']);
  const [editing, setEditing] = useState({});
  const [resetting, setResetting] = useState(null);
  const [resetCode, setResetCode] = useState('');

  const load = async () => {
    setLoading(true);
    setLoadError('');
    try { setData(await ApiService.listAdmins()); }
    catch (error) { setLoadError(error.message || 'Admins could not be loaded.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const assign = async () => {
    try {
      const result = await ApiService.assignAdminRoles({ email: email.trim(), roles });
      showToast(result.status === 'invited'
        ? 'Invite recorded, roles apply when this email first signs in.'
        : 'Admin roles assigned, they apply on next sign-in.', 'success');
      setEmail(''); await load();
    } catch (error) { showToast(error.message || 'Could not assign roles.', 'error'); }
  };
  const save = async (admin) => {
    try {
      await ApiService.assignAdminRoles({ uid: admin.uid, roles: editing[admin.uid] || admin.roles });
      showToast('Roles updated.', 'success'); await load();
    } catch (error) { showToast(error.message || 'Could not update roles.', 'error'); }
  };
  const resetMfa = async (admin) => {
    try {
      await AdminMfaService.resetMfa(admin.uid, resetCode.trim());
      showToast('MFA reset. That admin must set it up again at next sign-in.', 'success');
      setResetting(null); setResetCode('');
    } catch (error) { showToast(error.message || 'Could not reset MFA.', 'error'); }
  };
  const revoke = async (admin) => {
    try {
      await ApiService.revokeAdmin(admin.uid);
      showToast('Admin access revoked and sessions invalidated.', 'success'); await load();
    } catch (error) { showToast(error.message || 'Could not revoke.', 'error'); }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Admins & roles" backTo="admin_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-5">
        <h1 className="text-xl font-bold text-[#0E3B40]">Admins and roles</h1>
        <AdminMfaManage />
        {loadError && (
          <div role="alert" className="bg-white p-5 rounded-2xl border border-red-200 text-center space-y-3">
            <p className="text-sm font-bold text-red-700">{loadError}</p>
            <button type="button" onClick={load} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press">Try again</button>
          </div>
        )}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
          <h2 className="font-extrabold text-[#0E3B40] flex items-center gap-2"><UserPlus className="w-5 h-5 text-[#147A84]" /> Add admin</h2>
          <p className="text-xs text-slate-600">By email. If they have no account yet, the invite applies automatically at first sign-in with that email.</p>
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" type="email"
            className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm" />
          <RolePicker value={roles} onChange={setRoles} />
          <button type="button" onClick={assign} disabled={!email.trim() || !roles.length}
            className="min-h-[44px] w-full bg-[#147A84] text-white font-bold py-2.5 rounded-xl disabled:opacity-40">Assign roles</button>
        </div>

        {loading ? <p className="text-sm text-slate-600">Loading…</p> : (
          <>
            {data.admins.map((admin) => (
              <div key={admin.uid} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#147A84]" />
                  <div className="min-w-0">
                    <p className="font-bold text-[#0E3B40] truncate">{admin.email || admin.uid}</p>
                    <p className="text-xs text-slate-600">{admin.status}{admin.source === 'env' ? ' · configured super admin' : ''}</p>
                  </div>
                </div>
                <RolePicker value={editing[admin.uid] || admin.roles}
                  onChange={(next) => setEditing((prev) => ({ ...prev, [admin.uid]: next }))} />
                {admin.uid !== currentUser?.uid && admin.source !== 'env' && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => save(admin)} className="flex-1 bg-slate-900 text-white font-bold py-2 rounded-xl text-sm">Save roles</button>
                    {admin.status === 'active' && (
                      <button type="button" onClick={() => revoke(admin)} className="flex-1 bg-red-50 text-red-700 font-bold py-2 rounded-xl text-sm border border-red-200">Revoke</button>
                    )}
                  </div>
                )}
                {admin.uid === currentUser?.uid && <p className="text-xs text-slate-600">You cannot change your own roles.</p>}
                {resetting === admin.uid ? (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-600">Enter your own two-factor code to reset this admin&apos;s MFA. They must set it up again at next sign-in.</p>
                    <input value={resetCode} onChange={(e) => setResetCode(e.target.value)} placeholder="123456" inputMode="numeric" autoComplete="one-time-code"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-center font-bold tracking-[0.3em]" />
                    <div className="flex gap-2">
                      <button type="button" onClick={() => resetMfa(admin)} disabled={resetCode.trim().length < 6} className="flex-1 bg-[#147A84] text-white font-bold py-2 rounded-xl text-sm disabled:opacity-40">Confirm reset</button>
                      <button type="button" onClick={() => { setResetting(null); setResetCode(''); }} className="flex-1 bg-white border border-slate-200 text-[#0E3B40] font-bold py-2 rounded-xl text-sm">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => { setResetting(admin.uid); setResetCode(''); }} className="min-h-[44px] w-full bg-white border border-slate-200 text-[#0E3B40] font-bold py-2 rounded-xl text-sm">Reset two-factor authentication</button>
                )}
              </div>
            ))}
            {data.invites.map((invite) => (
              <div key={invite.email} className="bg-amber-50 p-4 rounded-2xl border border-amber-200">
                <p className="font-bold text-[#0E3B40] text-sm break-all">{invite.email}</p>
                <p className="text-xs text-slate-600">Invited · {invite.roles.map((r) => ADMIN_ROLE_LABELS[r]).join(', ')} · applies at first sign-in</p>
              </div>
            ))}
          </>
        )}
      </main>
    </div>
  );
}
