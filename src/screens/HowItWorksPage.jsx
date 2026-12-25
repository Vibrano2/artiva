import React, { useState } from 'react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { PublicLinks } from '../components/PublicLinks';
import { useApp } from '../context/AppContext';
import { Lock, ArrowRight } from 'lucide-react';

export function HowItWorksPage() {
  const { navigateTo } = useApp();
  const [activeTab, setActiveTab] = useState('client');

  const clientSteps = [
    { num: 1, title: 'Create / Post a Job', desc: 'Describe your repair issue, trade category, location, and urgency level.' },
    { num: 2, title: 'Receive Matched Artisans', desc: 'Review proximity-ranked verified local artisans.' },
    { num: 3, title: 'Agree on the Job', desc: 'Review artisan profiles, services, and estimated match fee.' },
    { num: 4, title: 'Pay via Paystack', desc: 'Your payment is collected via Paystack and held by the platform for this job until completion is confirmed.' },
    { num: 5, title: 'Artisan Completes Work', desc: 'Artisan arrives on site and performs the service.' },
    { num: 6, title: 'Client Approves Completion', desc: 'Inspect the finished work in your home or premises and tap Confirm.' },
    { num: 7, title: 'Payout Submitted', desc: 'Artiva submits the payout after confirmation and records the final Paystack status.' },
  ];

  const artisanSteps = [
    { num: 1, title: 'Create an Artisan Account', desc: 'Sign up with your phone number and specify your core trade.' },
    { num: 2, title: 'Complete Verification', desc: 'Provide your ID and work portfolio photos for admin review.' },
    { num: 3, title: 'Build Your Profile', desc: 'Select specific service chips and set your availability in Life Camp Abuja.' },
    { num: 4, title: 'Receive Job Opportunities', desc: 'Get matched directly with client job requests in your local area.' },
    { num: 5, title: 'Accept & Agree on Job', desc: 'Confirm availability and communicate with the client.' },
    { num: 6, title: 'Complete the Work', desc: 'Deliver quality craftsmanship on site.' },
    { num: 7, title: 'Payout Processing', desc: 'Once the client confirms completion, Artiva submits the payout and confirms its final status through Paystack.' },
  ];

  return (
    <div className="min-h-screen bg-[#F4F8F8] flex flex-col justify-between">
      <Navbar activeTab="how" />

      <main className="flex-1">
        <section className="bg-splash-radial text-white py-14 px-4 sm:px-6 lg:px-8 text-center space-y-3">
          <div className="max-w-4xl mx-auto space-y-2">
            <h1 className="text-2xl sm:text-4xl font-extrabold font-['Outfit',sans-serif]">
              How Artiva Works
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 max-w-xl mx-auto">
              A transparent marketplace built on secure identity checks and pay-per-job escrow protection.
            </p>
          </div>
        </section>

        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
          <div className="flex justify-center">
            <div className="bg-white p-1.5 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-1">
              <button
                onClick={() => setActiveTab('client')}
                className={`px-6 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                  activeTab === 'client'
                    ? 'bg-[#147A84] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                For Clients
              </button>
              <button
                onClick={() => setActiveTab('artisan')}
                className={`px-6 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                  activeTab === 'artisan'
                    ? 'bg-[#147A84] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                For Artisans
              </button>
            </div>
          </div>

          <div className="space-y-4 max-w-3xl mx-auto">
            {(activeTab === 'client' ? clientSteps : artisanSteps).map((s, idx) => (
              <div 
                key={`${activeTab}-${s.num}`} 
                className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-start gap-4 animate-slide-up hover:shadow-md transition-shadow"
                style={{ animationDelay: `${idx * 100}ms` }}
              >
                <div className="w-10 h-10 rounded-xl bg-[#E8F5F6] text-[#147A84] font-extrabold text-sm flex items-center justify-center flex-shrink-0">
                  {s.num}
                </div>
                <div>
                  <h3 className="font-bold text-[#0E3B40] text-base font-['Outfit',sans-serif]">{s.title}</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{s.desc}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-card max-w-3xl mx-auto space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center flex-shrink-0">
                <Lock className="w-6 h-6 stroke-[2.5]" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#0E3B40] font-['Outfit',sans-serif]">
                  Pay-Per-Job Escrow Protection
                </h3>
                <p className="text-xs text-slate-500">Payment state is tracked for each job.</p>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              When you hire an artisan on Artiva, the payment is associated with that individual job. After you inspect and approve the completed work, Artiva submits the payout and records its final status from Paystack.
            </p>
          </div>

          <div className="text-center pt-4">
            <button
              onClick={() => navigateTo(activeTab === 'client' ? 'find_artisans' : 'become_artisan')}
              className="px-8 py-4 bg-[#FAB804] hover:bg-[#FDC80B] text-[#0E3B40] font-extrabold text-sm rounded-2xl inline-flex items-center gap-2 shadow-gold-glow transition-all btn-press touch-target"
            >
              <span>{activeTab === 'client' ? 'Find an Artisan Now' : 'Join as an Artisan'}</span>
              <ArrowRight className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </section>
      </main>

      <PublicLinks exclude="how_it_works" />
      <Footer />
    </div>
  );
}
