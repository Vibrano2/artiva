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
        <section className="bg-[#08222B] text-white pt-10 pb-16 px-4 sm:px-6 lg:px-8 text-center">
          <div className="max-w-4xl mx-auto space-y-2">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              {t('find.title')}
            </h1>
            <p className="text-sm sm:text-base text-slate-200 max-w-xl mx-auto">
              {t('find.subtitle')}
            </p>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 -mt-10 relative z-20">
          <div className="card-surface p-4 sm:p-5 grid grid-cols-2 gap-3 lg:flex lg:items-end">
              <div className="min-w-0 lg:flex-1">
                <label htmlFor="find-trade" className="field-label">
                  Trade Category
                </label>
                <div className="relative">
                  <select
                    id="find-trade"
                    value={selectedTrade}
                    onChange={(e) => setSelectedTrade(e.target.value)}
                    className="input-field appearance-none cursor-pointer pr-9 truncate"
                  >
                    {trades.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                  <Wrench className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div className="min-w-0 lg:flex-1">
                <label htmlFor="find-location" className="field-label">
                  {t('postJob.location')}
                </label>
                <div className="relative">
                  <select
                    id="find-location"
                    value={selectedLocation}
                    onChange={(e) => setSelectedLocation(e.target.value)}
                    className="input-field appearance-none cursor-pointer pr-9 truncate"
                  >
                    {locations.map((loc) => (
                      <option key={loc} value={loc}>{loc}</option>
                    ))}
                  </select>
                  <MapPin className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div className="min-w-0 lg:flex-1">
                <label htmlFor="find-tier" className="field-label">
                  Trust Tier
                </label>
                <div className="relative">
                  <select
                    id="find-tier"
                    value={selectedTier}
                    onChange={(e) => setSelectedTier(e.target.value)}
                    className="input-field appearance-none cursor-pointer pr-9 truncate"
                  >
                    {TIER_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                  <Trophy className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div className="min-w-0 lg:flex-1">
                <label htmlFor="find-sort" className="field-label">
                  Sort By
                </label>
                <select
                  id="find-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="input-field appearance-none cursor-pointer pr-9 truncate"
                >
                  <option value="recommended">{t('find.sortRecommended')}</option>
                  <option value="tier">Trust tier</option>
                  <option value="rating">{t('find.sortRating')}</option>
                  <option value="completed">{t('find.sortJobs')}</option>
                </select>
              </div>

              <div className="min-w-0 lg:w-[170px]">
                <button
                  type="button"
                  onClick={() => setAvailableOnly(!availableOnly)}
                  aria-pressed={availableOnly}
                  className={`w-full min-h-[48px] rounded-xl text-sm font-semibold border transition-all flex items-center justify-center gap-1.5 ${
                    availableOnly
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 shadow-inner'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className={`w-2 h-2 rounded-full ${availableOnly ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></div>
                  <span>{availableOnly ? 'Available Now' : 'Show All'}</span>
                </button>
              </div>

              <div className="min-w-0 lg:w-auto">
                <button
                  onClick={handleSearch}
                  className="btn-primary w-full lg:w-auto"
                >
                  <Search className="w-4 h-4 stroke-[2.5]" />
                  <span>{t('common.search')}</span>
                </button>
              </div>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[#0E3B40] font-['Outfit',sans-serif]">
              {t('find.title')} ({artisans.length})
            </h2>
            <span className="text-xs text-slate-500 font-medium">Demo profiles are labelled</span>
          </div>

          {loading ? (
            <SkeletonLoader type="card" count={6} />
          ) : loadError ? (
            <div role="alert" className="card-surface p-10 border-red-200 text-center space-y-4 shadow-xs max-w-md mx-auto">
              <Wrench className="w-12 h-12 text-red-300 mx-auto" />
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[#0E3B40]">Couldn&apos;t load artisans</h3>
                <p className="text-sm text-slate-600">{loadError}</p>
              </div>
              <button
                onClick={handleSearch}
                className="btn-primary"
              >
                {t('common.retry')}
              </button>
            </div>
          ) : artisans.length === 0 ? (
            <div className="card-surface p-10 text-center space-y-4 shadow-xs max-w-md mx-auto">
              <Wrench className="w-12 h-12 text-slate-300 mx-auto" />
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[#0E3B40]">{t('find.noResults')}</h3>
                <p className="text-sm text-slate-600">Try selecting "All" categories or expanding your location search.</p>
              </div>
              <button
                onClick={() => { setSelectedTrade('All'); setSelectedLocation('All'); setAvailableOnly(false); setSelectedTier('All'); setSortBy('recommended'); }}
                className="btn-primary"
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
