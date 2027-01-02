import React, { useEffect, useState } from 'react';
import { Activity, BarChart3, Briefcase, Crown, DollarSign, FileText, GraduationCap, LifeBuoy, ListChecks, Mail, Scale, ShieldCheck, Package, Siren, Tag, Trophy, UserCheck, Users } from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService, formatNaira } from '../services';
import { canAccessAdminScreen, adminRolesOf, ADMIN_ROLE_LABELS } from '../utils/adminRoles';
import { currentAdminHostKind, ADMIN_HOST_LABELS } from '../utils/adminHost';

export function AdminDashboardScreen() {
  const { navigateTo, currentUser } = useApp();
  const hostKind = currentAdminHostKind();
  const can = (screen) => canAccessAdminScreen(currentUser, screen, hostKind);
  const canStats = can('admin_analytics');
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await ApiService.getAdminStats();
      setStats(response.data);
    } catch (error) {
      setLoadError(error.message || 'Admin metrics could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (canStats) void load(); else setLoading(false); }, []);

  const metrics = [
    ['Total artisans', stats?.total_artisans, Users],
    ['Active jobs', stats?.active_jobs, Briefcase],
    ['Escrow held', stats ? formatNaira(stats.total_escrow_held) : null, DollarSign],
    ['Revenue (30 days)', stats ? formatNaira(stats.revenue) : null, Activity],
  ];

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={hostKind ? ADMIN_HOST_LABELS[hostKind] : 'Admin dashboard'} backTo="home" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-5 motion-stagger">
        {loadError && (
          <div role="alert" className="bg-white p-5 rounded-2xl border border-red-200 text-center space-y-3">
            <p className="text-sm font-bold text-red-700">{loadError}</p>
            <button type="button" onClick={() => load()} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press">Try again</button>
          </div>
        )}
        <div className="bg-slate-900 text-white p-6 rounded-3xl flex items-center gap-3">
          <ShieldCheck className="w-8 h-8 text-emerald-400" />
          <div><h1 className="text-xl font-bold">{hostKind === 'superadmin' ? 'Super Admin Operations' : hostKind === 'admin' ? 'Admin Operations' : 'Operations'}</h1><p className="text-xs text-slate-300">{adminRolesOf(currentUser).map((r) => ADMIN_ROLE_LABELS[r]).join(' · ') || 'Server-authorized administrative access'}</p></div>
        </div>
        {canStats && (<div className="grid grid-cols-2 gap-3">
          {metrics.map(([label, value, Icon]) => (
            <div key={label} className="bg-white p-4 rounded-2xl border border-slate-200 min-h-24">
              <Icon className="w-5 h-5 text-[#147A84]" />
              <p className="text-xs text-slate-600 mt-2">{label}</p>
              <p className="font-extrabold text-[#0E3B40]">{loading ? 'Loading…' : value == null ? 'Unavailable' : value}</p>
            </div>
          ))}
        </div>)}
        {can('admin_analytics') && (<button type="button" onClick={() => navigateTo('admin_analytics')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <BarChart3 className="w-6 h-6 text-[#147A84]" /><span><strong className="block text-[#0E3B40]">Analytics</strong><small className="text-slate-600">GMV, revenue, jobs and growth by period, with CSV exports.</small></span>
        </button>)}
        {can('admin_ops') && (<button type="button" onClick={() => navigateTo('admin_ops')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <ListChecks className="w-6 h-6 text-amber-600" /><span><strong className="block text-[#0E3B40]">Ops queues</strong><small className="text-slate-600">Stuck escrows, failed executions and expiring items, with retries.</small></span>
        </button>)}
        {can('admin_promos') && (<button type="button" onClick={() => navigateTo('admin_promos')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <Tag className="w-6 h-6 text-emerald-600" /><span><strong className="block text-[#0E3B40]">Promos &amp; wallet</strong><small className="text-slate-600">Create promo codes and grant wallet credit.</small></span>
        </button>)}
        {can('admin_catalogue') && (<button type="button" onClick={() => navigateTo('admin_catalogue')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <Tag className="w-6 h-6 text-[#147A84]" /><span><strong className="block text-[#0E3B40]">Service catalogue</strong><small className="text-slate-600">Fixed-price services, example drafts, activation and ordering.</small></span>
        </button>)}
        {can('admin_trust') && (<button type="button" onClick={() => navigateTo('admin_trust')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <Trophy className="w-6 h-6 text-amber-600" /><span><strong className="block text-[#0E3B40]">Trust tiers</strong><small className="text-slate-600">Tier distribution, near promotion/demotion, background checks and overrides.</small></span>
        </button>)}
        {can('admin_safety') && (<button type="button" onClick={() => navigateTo('admin_safety')} className="w-full bg-white p-5 rounded-2xl border border-red-200 text-left flex gap-3">
          <Siren className="w-6 h-6 text-red-600" /><span><strong className="block text-[#0E3B40]">Safety queue</strong><small className="text-slate-600">SOS incidents and user reports, oldest first, with suspend shortcut.</small></span>
        </button>)}
        {can('admin_support') && (<button type="button" onClick={() => navigateTo('admin_support')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <LifeBuoy className="w-6 h-6 text-[#147A84]" /><span><strong className="block text-[#0E3B40]">Support queue &amp; help centre</strong><small className="text-slate-600">Tickets oldest first, internal notes, and help article manager.</small></span>
        </button>)}
        {can('admin_pro') && (<button type="button" onClick={() => navigateTo('admin_pro')} className="w-full bg-white p-5 rounded-2xl border border-amber-200 text-left flex gap-3">
          <Crown className="w-6 h-6 text-amber-600" /><span><strong className="block text-[#0E3B40]">Artiva Pro subscriptions</strong><small className="text-slate-600">Lifecycle counts, comped grants and revokes with audit reasons.</small></span>
        </button>)}
        {can('admin_queue') && (<button type="button" onClick={() => navigateTo('admin_queue')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <UserCheck className="w-6 h-6 text-purple-600" /><span><strong className="block text-[#0E3B40]">Verification queue</strong><small className="text-slate-600">Review submitted identity evidence.</small></span>
        </button>)}
        {can('admin_disputes') && (<button type="button" onClick={() => navigateTo('admin_disputes')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <Scale className="w-6 h-6 text-red-600" /><span><strong className="block text-[#0E3B40]">Dispute queue</strong><small className="text-slate-600">Frozen funds awaiting a decision, oldest first.</small></span>
        </button>)}
        {can('admin_materials') && (<button type="button" onClick={() => navigateTo('admin_materials')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <Package className="w-6 h-6 text-[#147A84]" /><span><strong className="block text-[#0E3B40]">Materials &amp; suppliers</strong><small className="text-slate-600">Supplier catalogue, order fulfilment, manual payout records and analytics.</small></span>
        </button>)}
        {can('admin_guarantee') && (<button type="button" onClick={() => navigateTo('admin_guarantee')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <ShieldCheck className="w-6 h-6 text-[#147A84]" /><span><strong className="block text-[#0E3B40]">Guarantee fund</strong><small className="text-slate-600">Fund balance, claims queue, payouts, adjustments and ledger. Levy 1%, cap ₦50,000, 30-day window (server config).</small></span>
        </button>)}
        {can('admin_academy') && (<button type="button" onClick={() => navigateTo('admin_academy')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <GraduationCap className="w-6 h-6 text-[#147A84]" /><span><strong className="block text-[#0E3B40]">Artisan Academy</strong><small className="text-slate-600">Training modules, quizzes, certification stats and core seed.</small></span>
        </button>)}
        {can('admin_proforma') && (<button type="button" onClick={() => navigateTo('admin_proforma')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <FileText className="w-6 h-6 text-amber-600" /><span><strong className="block text-[#0E3B40]">Proforma queue</strong><small className="text-slate-600">Review supplier invoices and payout recipients.</small></span>
        </button>)}
        {can('admin_email_campaigns') && (<button type="button" onClick={() => navigateTo('admin_email_campaigns')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <Mail className="w-6 h-6 text-[#147A84]" /><span><strong className="block text-[#0E3B40]">Email campaigns</strong><small className="text-slate-600">Marketing email to opted-in clients/artisans, with preview, test-send and suppression honoured.</small></span>
        </button>)}
        {can('admin_security') && (<button type="button" onClick={() => navigateTo('admin_security')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <ShieldCheck className="w-6 h-6 text-[#147A84]" /><span><strong className="block text-[#0E3B40]">Security settings</strong><small className="text-slate-600">Your two-factor authentication, recovery codes and sessions.</small></span>
        </button>)}
        {can('admin_admins') && (
        <button type="button" onClick={() => navigateTo('admin_admins')} className="w-full bg-white p-5 rounded-2xl border border-slate-200 text-left flex gap-3">
          <Users className="w-6 h-6 text-[#147A84]" /><span><strong className="block text-[#0E3B40]">Admins &amp; roles</strong><small className="text-slate-600">Allocate a separate account and service to another admin.</small></span>
        </button>)}
      </main>
    </div>
  );
}
