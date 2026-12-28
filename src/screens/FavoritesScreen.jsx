import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Header';
import { ArtisanCard } from '../components/ArtisanCard';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService, normalizeTrade } from '../services';
import { Heart } from 'lucide-react';

export function FavoritesScreen() {
  const { navigateTo, showToast, t } = useApp();
  const [favorites, setFavorites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setFavorites(await ApiService.getFavorites());
    } catch (err) {
      setError(err?.message || 'Favorites could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Optimistic remove with rollback if the server refuses.
  const removeFavorite = async (artisan) => {
    const previous = favorites;
    setFavorites((prev) => prev.filter((a) => a.uid !== artisan.uid));
    try {
      await ApiService.removeFavorite(artisan.uid);
      showToast('Removed from favorites.', 'success');
    } catch (err) {
      setFavorites(previous);
      showToast(err?.message || 'Could not remove favorite. Please try again.', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('dashboard.favorites')} backTo="client_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-4 list-stagger">
        {loading ? (
          <SkeletonLoader type="card" count={3} />
        ) : error ? (
          <div role="alert" className="bg-white p-6 rounded-2xl border border-red-200 text-center text-xs text-red-700 space-y-3">
            <p>Couldn&apos;t load your favorites: {error}</p>
            <button onClick={load} className="px-4 py-2 bg-[#147A84] text-white font-bold rounded-xl">Try Again</button>
          </div>
        ) : favorites.length === 0 ? (
          <div className="bg-white p-8 rounded-3xl border border-slate-200 text-center space-y-3">
            <Heart className="w-10 h-10 text-slate-300 mx-auto" />
            <h4 className="font-bold text-[#0E3B40]">No favorites yet</h4>
            <p className="text-xs text-slate-500">
              Tap the heart on any artisan to save them here for quick rebooking.
            </p>
            <button
              onClick={() => navigateTo('find_artisans')}
              className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl"
            >
              Find Artisans
            </button>
          </div>
        ) : (
          <>
            <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
              <Heart className="w-4 h-4 text-red-500 fill-current" />
              Saved Artisans ({favorites.length})
            </h3>
            <div className="space-y-3">
              {favorites.map((artisan) => (
                <ArtisanCard
                  key={artisan.uid}
                  artisan={artisan}
                  isFavorite
                  onToggleFavorite={() => removeFavorite(artisan)}
                  onSelect={() => navigateTo('post_job', { initialTrade: normalizeTrade(artisan.trade) || artisan.trade })}
                />
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
