/** Artisan location may be a string or an object ({area, city, ...}). */
export function artisanLocationText(artisan) {
  const loc = artisan?.location_details ?? artisan?.location ?? null;
  if (!loc) return '';
  if (typeof loc === 'string') return loc;
  if (typeof loc === 'object') {
    return [loc.area, loc.city, loc.state, loc.address, loc.name]
      .filter((v) => typeof v === 'string' && v.trim())
      .join(', ');
  }
  return String(loc);
}

export function artisanMatchesLocation(artisan, selectedLocation) {
  if (!selectedLocation || selectedLocation === 'All') return true;
  const text = artisanLocationText(artisan).toLowerCase();
  const areas = Array.isArray(artisan?.service_areas) ? artisan.service_areas.join(' ') : '';
  const needle = String(selectedLocation).toLowerCase().split('(')[0].trim();
  return text.includes(needle) || areas.toLowerCase().includes(needle);
}
