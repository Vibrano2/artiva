import React from 'react';
import { Header } from '../components/Header';
import { DisputePanel } from '../components/DisputePanel';
import { useApp } from '../context/AppContext';

export function DisputeScreen({ job }) {
  const { currentUser } = useApp();
  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Dispute resolution" backTo={currentUser?.role === 'artisan' ? 'artisan_dash' : 'client_dash'} />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-4">
        {job ? (
          <>
            <p className="text-sm text-slate-600">
              {job.trade} job · budget ₦{Number(job.budget || 0).toLocaleString()}
              {' '}· escrow {String(job.escrow_status || job.escrowStatus || 'unfunded').replaceAll('_', ' ')}
            </p>
            <DisputePanel job={job} />
          </>
        ) : (
          <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-2xl p-5 text-center">
            Open a job from your dashboard or chat first, then raise or view its dispute here.
          </p>
        )}
      </main>
    </div>
  );
}
