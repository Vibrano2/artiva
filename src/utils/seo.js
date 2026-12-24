/**
 * Client-side meta tags for public pages. Crawlers get the backend's
 * prerendered HTML (meta/OG/JSON-LD); this keeps the same tags correct
 * for users sharing links from inside the SPA.
 */
function setMeta(selector, attr, value) {
  if (!value) return;
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement('meta');
    const [, name] = /\[(\w+)="([^"]+)"\]/.exec(selector) || [];
    if (name) el.setAttribute(selector.includes('property=') ? 'property' : 'name', name);
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

export function setPageMeta({ title, description, canonicalPath, image } = {}) {
  if (title) document.title = title;
  setMeta('meta[name="description"]', 'content', description);
  const url = canonicalPath ? `${window.location.origin}${canonicalPath}` : window.location.href;
  setMeta('meta[property="og:title"]', 'content', title);
  setMeta('meta[property="og:description"]', 'content', description);
  setMeta('meta[property="og:url"]', 'content', url);
  setMeta('meta[property="og:type"]', 'content', 'website');
  setMeta('meta[name="twitter:card"]', 'content', image ? 'summary_large_image' : 'summary');
  setMeta('meta[name="twitter:title"]', 'content', title);
  setMeta('meta[name="twitter:description"]', 'content', description);
  if (image) {
    setMeta('meta[property="og:image"]', 'content', image);
    setMeta('meta[name="twitter:image"]', 'content', image);
  }
  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', url);
}
