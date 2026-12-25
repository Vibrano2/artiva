import React from 'react';
import { Footer } from '../components/Footer';
import { Navbar } from '../components/Navbar';
import { useApp } from '../context/AppContext';
import { LockKeyhole, MessageCircle, ShieldCheck } from 'lucide-react';

const safeguards = [
  ['Reviewed profiles', 'Clients see artisans only after their submitted identity evidence and profile have been reviewed and approved. Trust tiers and badges are computed from real job history — never bought or faked.'],
  ['In-app communication', 'Keep job conversations inside Artiva after payment confirmation. You can report or block a user from any job chat; blocked pairs are never matched again.'],
  ['Pay-per-job protection', 'Payment is collected via Paystack and held by the platform for the specific job until completion is confirmed. Approval submits the payout, whose final status is confirmed by Paystack.'],
  ['Arrival code & check-out', 'Once payment is held, the client gets a 4-digit arrival code. The artisan enters it on arrival to confirm start; work-done and client confirmation are recorded on a safety timeline.'],
  ['Share job status & live location', 'Send a trusted person an expiring, limited status link (no exact address, phone, or amounts), and optionally share your live location for one job only — it expires an hour after the job ends and is then deleted.'],
  ['SOS alerts', 'Pressing SOS on an active job alerts the Artiva admin team and your saved emergency contacts on WhatsApp. The other party is not told you triggered it.'],
];

export function SafetyPage() {
  const { navigateTo } = useApp();

  return (
    <div className="min-h-screen bg-[#F4F8F8] flex flex-col justify-between">
      <Navbar />
      <main className="flex-1">
        <section className="bg-splash-radial text-white py-14 px-4 sm:px-6 lg:px-8 text-center">
          <ShieldCheck className="w-8 h-8 text-[#16D4C6] mx-auto mb-3" strokeWidth={1.6} />
          <h1 className="text-2xl sm:text-4xl font-extrabold font-['Outfit',sans-serif]">Safety & Security</h1>
          <p className="text-xs sm:text-sm text-slate-200 max-w-xl mx-auto mt-2">Designed to make every local-service job clearer and more secure.</p>
        </section>

        <section className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-4">
          {safeguards.map(([title, description], index) => (
            <article key={title} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex gap-4">
              <div className="w-10 h-10 rounded-xl bg-[#E8F5F6] text-[#147A84] flex items-center justify-center flex-shrink-0">
                {index === 1 ? <MessageCircle className="w-5 h-5" /> : index === 2 ? <LockKeyhole className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
              </div>
              <div>
                <h2 className="font-bold text-[#0E3B40] font-['Outfit',sans-serif]">{title}</h2>
                <p className="text-xs text-slate-600 leading-relaxed mt-1">{description}</p>
              </div>
            </article>
          ))}
          <article className="bg-amber-50 p-5 rounded-2xl border border-amber-200">
            <h2 className="font-bold text-amber-900 font-['Outfit',sans-serif]">In immediate danger, call 112</h2>
            <p className="text-xs text-amber-900 leading-relaxed mt-1">
              Artiva is <strong>not connected to police or emergency services</strong> and
              cannot send help itself. SOS alerts our admin team and your emergency
              contacts only. Nigeria&apos;s emergency number is{' '}
              <a href="tel:112" className="inline-flex items-center min-h-[44px] px-2 font-extrabold underline">112</a>.
            </p>
          </article>
          <button type="button" onClick={() => navigateTo('safety_centre')} className="w-full py-3.5 bg-[#147A84] text-white font-bold text-sm rounded-xl btn-press">
            Open Safety Centre (emergency contacts, blocks, reports)
          </button>
          <button type="button" onClick={() => navigateTo('how_it_works')} className="w-full py-3.5 border border-[#147A84] text-[#147A84] font-bold text-sm rounded-xl btn-press">
            See how Artiva works
          </button>
        </section>
      </main>
      <Footer />
    </div>
  );
}
