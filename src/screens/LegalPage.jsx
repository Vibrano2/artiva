import React from 'react';
import { Footer } from '../components/Footer';
import { Navbar } from '../components/Navbar';

const content = {
  terms: {
    title: 'Terms of Service',
    intro: 'These terms describe how clients and artisans use the Artiva marketplace.',
    sections: [
      ['Using Artiva', 'Use Artiva only for legitimate local-service requests and professional artisan services.'],
      ['Job payments', 'Artiva uses pay-per-job escrow. Funds are associated with a specific job, not a stored wallet balance.'],
      ['Fees', 'The client pays the agreed job budget plus a flat ₦500 platform fee and a 1% guarantee levy into escrow. The guarantee levy funds the Artiva guarantee fund and is shown as its own checkout line. When the job is completed and released, Artiva deducts a 10% commission from the artisan payout (7% for artisans on Artiva Pro). Example: on a ₦20,000 job the client pays ₦20,700 (₦20,000 budget + ₦500 fee + ₦200 guarantee levy) and the artisan receives ₦18,000.'],
      ['Artiva Pro', 'Artiva Pro is an optional artisan subscription at ₦4,900 per 30 days. While Pro is active the artisan commission is 7% instead of 10%, with ranking and analytics benefits described on the Pro screen. Cancelling stops renewal at the period end and never deletes the artisan profile, jobs or history.'],
      ['Guarantee fund', 'For a job whose receipt shows the 1% guarantee levy, the client may claim for eligible damage, incomplete work or theft connected to that job, up to ₦50,000 per job and no more than the job value, within 30 days after completion and with photo evidence. Each claim is reviewed by Artiva; approval and payout are not automatic. Jobs without a levy line on their receipt have no guarantee coverage. If a job is fully refunded and no guarantee claim has been made, the levy is refunded with the job.'],
      ['Referrals', 'When someone you invite completes their first paid job, ₦1,000 is credited to your Artiva wallet automatically. Wallet credit can be used toward future Artiva job totals as described in the wallet.'],
      ['Accounts', 'Keep your account information accurate and do not share verification codes with anyone.'],
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    intro: 'This policy explains the information Artiva needs to operate its marketplace experience.',
    sections: [
      ['Information we collect', 'Account details, job information, and verification information needed to support your use of Artiva.'],
      ['How information is used', 'Information is used to match jobs, protect users, process the frontend workflow, and improve the service.'],
      ['Verification information', 'Sensitive identity information is never displayed publicly to clients.'],
    ],
  },
};

export function LegalPage({ type }) {
  const page = content[type];

  return (
    <div className="min-h-screen bg-[#F4F8F8] flex flex-col justify-between">
      <Navbar />
      <main className="flex-1">
        <section className="bg-splash-radial text-white py-14 px-4 sm:px-6 lg:px-8 text-center">
          <h1 className="text-2xl sm:text-4xl font-extrabold font-['Outfit',sans-serif]">{page.title}</h1>
          <p className="text-xs sm:text-sm text-slate-200 max-w-xl mx-auto mt-2">{page.intro}</p>
        </section>
        <section className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-4">
          {page.sections.map(([title, description]) => (
            <article key={title} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
              <h2 className="font-bold text-[#0E3B40] font-['Outfit',sans-serif]">{title}</h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed mt-2">{description}</p>
            </article>
          ))}
          <p className="text-xs text-slate-500 text-center pt-2">
            For legal inquiries, terms compliance, or NDPR data protection requests, please contact{' '}
            <a href="mailto:legal@artiva.ng" className="inline-flex items-center min-h-[44px] text-[#0E5C63] font-semibold underline">
              legal@artiva.ng
            </a>.
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
