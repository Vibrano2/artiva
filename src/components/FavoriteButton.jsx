import React, { useCallback, useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

/**
 * Favorite heart state for a signed-in client: loads ids once, toggles
 * optimistically and rolls back (with a toast) if the server refuses.
 * Signed-out visitors are sent to login; artisans/admins get enabled=false.
 */
export function useFavoriteIds() {
  const { currentUser, navigateTo, showToast } = useApp();
  const [favoriteIds, setFavoriteIds] = useState(() => new Set());
  const enabled = !currentUser || currentUser.role === 'client';

  useEffect(() => {
    let cancelled = false;
    if (currentUser?.role !== 'client') {
      setFavoriteIds(new Set());
      return undefined;
    }
    ApiService.getFavoriteIds()
      .then((ids) => { if (!cancelled) setFavoriteIds(new Set(ids)); })
      .catch(() => { /* hearts start empty; toggling still works */ });
    return () => { cancelled = true; };
  }, [currentUser?.uid, currentUser?.role]);

  const toggleFavorite = useCallback(async (artisan) => {
    const artisanId = artisan?.uid || artisan?.id;
    if (!artisanId) return;
    if (!currentUser) {
      showToast('Sign in to save favorite artisans.', 'info');
      navigateTo('login');
      return;
    }
    const wasFavorite = favoriteIds.has(artisanId);
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (wasFavorite) next.delete(artisanId); else next.add(artisanId);
      return next;
    });
    try {
      if (wasFavorite) await ApiService.removeFavorite(artisanId);
      else await ApiService.addFavorite(artisanId);
    } catch (err) {
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (wasFavorite) next.add(artisanId); else next.delete(artisanId);
        return next;
      });
      showToast(err?.message || 'Could not update favorites. Please try again.', 'error');
    }
  }, [currentUser, favoriteIds, navigateTo, showToast]);

  return { favoriteIds, toggleFavorite, favoritesEnabled: enabled };
}

export function FavoriteButton({ isFavorite, onToggle, label = 'artisan' }) {
  return (
    <button
      type="button"
      aria-label={isFavorite ? `Remove ${label} from favorites` : `Save ${label} to favorites`}
      aria-pressed={Boolean(isFavorite)}
      onClick={(e) => { e.stopPropagation(); onToggle && onToggle(); }}
      className={`p-2 rounded-full border transition-all btn-press touch-target flex-shrink-0 ${
        isFavorite
          ? 'bg-red-50 border-red-200 text-red-500'
          : 'bg-white border-slate-200 text-slate-500 hover:text-red-500 hover:border-red-200'
      }`}
    >
      <span key={String(Boolean(isFavorite))} className={isFavorite ? 'heart-pop inline-flex' : 'inline-flex'}><Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} /></span>
    </button>
  );
}
