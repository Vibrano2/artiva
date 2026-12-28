import React, { useState, useEffect } from 'react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { useApp } from '../context/AppContext';
import { ApiService, ALL_TRADES, LifeCampLocations, normalizeTrade } from '../services';
import { ArtisanCard } from '../components/ArtisanCard';
import { useFavoriteIds } from '../components/FavoriteButton';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { Search, MapPin, Wrench, Trophy } from 'lucide-react';
import { TIER_OPTIONS } from '../components/TrustBadges';
import { artisanMatchesLocation } from '../utils/artisanLocation';

export function FindArtisansPage() {
  const { navigateTo, t } = useApp();
  const { favoriteIds, toggleFavorite, favoritesEnabled } = useFavoriteIds();

  const [selectedTrade, setSelectedTrade] = useState('All');
  const [selectedLocation, setSelectedLocation] = useState('All');
  const [availableOnly, setAvailableOnly] = useState(true);
  const [selectedTier, setSelectedTier] = useState('All');
  const [sortBy, setSortBy] = useState('recommended');
  const [artisans, setArtisans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const trades = ['All', ...ALL_TRADES];
  const locations = ['All', ...LifeCampLocations];

  useEffect(() => {
    handleSearch();
  }, [selectedTrade, selectedLocation, availableOnly, selectedTier, sortBy]);

  const handleSearch = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const filter = { sort: sortBy };
      if (selectedTrade !== 'All') filter.trade = selectedTrade;
      if (selectedTier !== 'All') filter.tier = selectedTier;
      if (availableOnly) filter.available = true;

      let list = await ApiService.getArtisans(filter);
      if (!Array.isArray(list)) list = [];
      
      if (selectedLocation !== 'All') {
        list = list.filter(a => artisanMatchesLocation(a, selectedLocation));
      }

      setArtisans(list);
      setLoading(false);
    } catch (error) {
      setArtisans([]);
      setLoadError(error?.message || 'Artisans could not be loaded.');
      setLoading(false);
    }
  };

  const handleSelectArtisan = (artisan) => {
    navigateTo('post_job', { initialTrade: normalizeTrade(artisan.trade) || artisan.trade });
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] flex flex-col justify-between">
      <Navbar activeTab="find" />

      <main className="flex-1">
        <section className="bg-splash-radial text-white py-12 px-4 sm:px-6 lg:px-8 text-center space-y-3">
          <div className="max-w-4xl mx-auto space-y-2">
            <h1 className="text-2xl sm:text-4xl font-extrabold font-['Outfit',sans-serif]">
              {t('find.title')}
            </h1>
            <p className="text-sm sm:text-base text-slate-200 max-w-xl mx-auto">
              {t('find.subtitle')}
            </p>
          </div>
        </section>

        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 -mt-10 relative z-20">
          <div className="bg-white/90 backdrop-blur-2xl p-4 sm:p-5 rounded-[2rem] border border-white shadow-[0_20px_40px_-15px_rgba(22,133,143,0.15)] flex flex-col sm:flex-row gap-4 items-end">
              <div className="w-full sm:flex-1">
                <label htmlFor="find-trade" className="block text-xs font-bold text-slate-600 uppercase tracking-widest mb-1.5 ml-2">
                  Trade Category
                </label>
                <div className="relative">
                  <select
                    id="find-trade"
                    value={selectedTrade}
                    onChange={(e) => setSelectedTrade(e.target.value)}
                    className="w-full p-3.5 bg-slate-50/50 hover:bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:ring-4 focus:ring-[#147A84]/10 transition-all appearance-none cursor-pointer outline-hidden"
                  >
                    {trades.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                  <Wrench className="w-4 h-4 text-slate-500 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div className="w-full sm:flex-1">
                <label htmlFor="find-location" className="block text-xs font-bold text-slate-600 uppercase tracking-widest mb-1.5 ml-2">
                  {t('postJob.location')}
                </label>
                <div className="relative">
                  <select
                    id="find-location"
                    value={selectedLocation}
                    onChange={(e) => setSelectedLocation(e.target.value)}
                    className="w-full p-3.5 bg-slate-50/50 hover:bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:ring-4 focus:ring-[#147A84]/10 transition-all appearance-none cursor-pointer outline-hidden"
                  >
                    {locations.map((loc) => (
                      <option key={loc} value={loc}>{loc}</option>
                    ))}
                  </select>
                  <MapPin className="w-4 h-4 text-slate-500 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div className="w-full sm:flex-1">
                <label htmlFor="find-tier" className="block text-xs font-bold text-slate-600 uppercase tracking-widest mb-1.5 ml-2">
                  Trust Tier
                </label>
                <div className="relative">
                  <select
                    id="find-tier"
                    value={selectedTier}
                    onChange={(e) => setSelectedTier(e.target.value)}
                    className="w-full p-3.5 bg-slate-50/50 hover:bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:ring-4 focus:ring-[#147A84]/10 transition-all appearance-none cursor-pointer outline-hidden"
                  >
                    {TIER_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                  <Trophy className="w-4 h-4 text-slate-500 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div className="w-full sm:flex-1">
                <label htmlFor="find-sort" className="block text-xs font-bold text-slate-600 uppercase tracking-widest mb-1.5 ml-2">
                  Sort By
                </label>
                <select
                  id="find-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="w-full p-3.5 bg-slate-50/50 hover:bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:ring-4 focus:ring-[#147A84]/10 transition-all appearance-none cursor-pointer outline-hidden"
                >
                  <option value="recommended">{t('find.sortRecommended')}</option>
                  <option value="tier">Trust tier</option>
                  <option value="rating">{t('find.sortRating')}</option>
                  <option value="completed">{t('find.sortJobs')}</option>
                </select>
              </div>

              <div className="w-full sm:w-[160px]">
                <button
                  type="button"
                  onClick={() => setAvailableOnly(!availableOnly)}
                  aria-pressed={availableOnly}
                  className={`w-full h-[50px] rounded-2xl text-sm font-bold border transition-all flex items-center justify-center gap-1.5 ${
                    availableOnly
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 shadow-inner'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className={`w-2 h-2 rounded-full ${availableOnly ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></div>
                  <span>{availableOnly ? 'Available Now' : 'Show All'}</span>
                </button>
              </div>

              <div className="w-full sm:w-auto">
                <button
                  onClick={handleSearch}
                  className="w-full h-[50px] px-6 bg-gradient-to-r from-[#147A84] to-[#0E5C63] hover:from-[#0E5C63] hover:to-[#093e43] text-white font-bold text-sm rounded-2xl flex items-center justify-center gap-2 shadow-lg hover:shadow-xl hover:-translate-y-0.5 transition-all focus:ring-4 focus:ring-[#147A84]/30"
                >
                  <Search className="w-4 h-4 stroke-[2.5]" />
                  <span>{t('common.search')}</span>
                </button>
              </div>
          </div>
        </section>

        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[#0E3B40] font-['Outfit',sans-serif]">
              {t('find.title')} ({artisans.length})
            </h2>
            <span className="text-xs text-slate-500 font-medium">Profile Review Required</span>
          </div>

          {loading ? (
            <SkeletonLoader type="card" count={6} />
          ) : loadError ? (
            <div role="alert" className="bg-white p-12 rounded-3xl border border-red-200 text-center space-y-4 shadow-xs max-w-md mx-auto">
              <Wrench className="w-12 h-12 text-red-300 mx-auto" />
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[#0E3B40]">Couldn&apos;t load artisans</h3>
                <p className="text-sm text-slate-600">{loadError}</p>
              </div>
              <button
                onClick={handleSearch}
                className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press"
              >
                {t('common.retry')}
              </button>
            </div>
          ) : artisans.length === 0 ? (
            <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center space-y-4 shadow-xs max-w-md mx-auto">
              <Wrench className="w-12 h-12 text-slate-300 mx-auto" />
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[#0E3B40]">{t('find.noResults')}</h3>
                <p className="text-sm text-slate-600">Try selecting "All" categories or expanding your location search.</p>
              </div>
              <button
                onClick={() => { setSelectedTrade('All'); setSelectedLocation('All'); setAvailableOnly(false); setSelectedTier('All'); setSortBy('recommended'); }}
                className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(Array.isArray(artisans) ? artisans : []).map((artisan) => (
                <ArtisanCard
                  key={artisan.uid}
                  artisan={artisan}
                  onSelect={handleSelectArtisan}
                  isFavorite={favoriteIds.has(artisan.uid)}
                  onToggleFavorite={favoritesEnabled ? () => toggleFavorite(artisan) : undefined}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
