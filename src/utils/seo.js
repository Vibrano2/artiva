/**
 * Client-side meta tags for the SPA. Crawlers get the backend's
 * prerendered HTML (meta/OG/JSON-LD) for dynamic public pages; this
 * keeps the same tags correct per route inside the SPA and ensures
 * private/admin screens are noindex. Exactly one canonical and one
 * robots meta are maintained (duplicates are removed).
 */
import { INDEXABLE_SCREENS, SITE_ORIGIN, screenMetadata, screenPaths } from './siteRoutes';
import { currentAdminHostKind, ADMIN_HOST_LABELS } from './adminHost';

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

function dedupe(selector) {
  const all = document.head.querySelectorAll(selector);
  all.forEach((el, i) => { if (i > 0) el.remove(); });
  return all[0] || null;
}

export function setRobotsMeta(indexable) {
  let el = dedupe('meta[name="robots"]');
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute('name', 'robots');
    document.head.appendChild(el);
  }
  el.setAttribute('content', indexable ? 'index, follow' : 'noindex, nofollow');
}

export function setCanonical(url) {
  let canonical = dedupe('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', url);
}

export function setPageMeta({ title, description, canonicalPath, image, indexable = true } = {}) {
  if (title) document.title = title;
  setMeta('meta[name="description"]', 'content', description);
  const url = canonicalPath
    ? `${window.location.origin}${canonicalPath}`
    : `${window.location.origin}${window.location.pathname}`;
  setMeta('meta[property="og:title"]', 'content', title);
  setMeta('meta[property="og:description"]', 'content', description);
  setMeta('meta[property="og:url"]', 'content', url);
  setMeta('meta[property="og:type"]', 'content', 'website');
  setMeta('meta[property="og:site_name"]', 'content', 'Artiva');
  setMeta('meta[name="twitter:card"]', 'content', image ? 'summary_large_image' : 'summary');
  setMeta('meta[name="twitter:title"]', 'content', title);
  setMeta('meta[name="twitter:description"]', 'content', description);
  if (image) {
    setMeta('meta[property="og:image"]', 'content', image);
    setMeta('meta[name="twitter:image"]', 'content', image);
  }
  setCanonical(url);
  setRobotsMeta(indexable);
}

/**
 * Per-route title/description/canonical/robots for every screen.
 * Dynamic public pages (artisan profile, service landing, catalogue
 * detail, help article) refine this from loaded data via setPageMeta;
 * this still runs first so a stale canonical/noindex never lingers.
 */
export function applyRouteMeta(screen, routeParams = {}) {
  const meta = screenMetadata[screen] || screenMetadata.home;
  let canonicalPath = screenPaths[screen] || window.location.pathname;
  if (screen === 'public_artisan_profile' && routeParams.slug) {
    canonicalPath = `/artisan/${routeParams.slug}`;
  } else if (screen === 'service_landing' && routeParams.trade && routeParams.city) {
    canonicalPath = `/services/${routeParams.trade}/${routeParams.city}`;
  } else if (screen === 'catalogue' && routeParams.slug) {
    canonicalPath = `/catalogue/${routeParams.slug}`;
  } else if (screen === 'help_center' && routeParams.slug) {
    canonicalPath = `/help-center/${routeParams.slug}`;
  }
  const adminKind = currentAdminHostKind();
  setPageMeta({
    title: adminKind ? `${ADMIN_HOST_LABELS[adminKind]} | Artiva` : meta.title,
    description: meta.description,
    canonicalPath,
    indexable: !adminKind && INDEXABLE_SCREENS.has(screen),
  });
  // FAQ schema belongs to the visible help article only; drop it on
  // every other route so it never describes content not on the page.
  if (screen !== 'help_center') removeJsonLd('faq');
}

/** Insert/replace a JSON-LD block by id. Pass null to remove. */
export function setJsonLd(id, data) {
  const existing = document.head.querySelector(`script[data-jsonld="${id}"]`);
  if (!data) {
    existing?.remove();
    return;
  }
  const el = existing || document.createElement('script');
  el.setAttribute('type', 'application/ld+json');
  el.setAttribute('data-jsonld', id);
  el.textContent = JSON.stringify(data).replaceAll('<', '\\u003c');
  if (!existing) document.head.appendChild(el);
}

export function removeJsonLd(id) {
  setJsonLd(id, null);
}

/**
 * FAQPage schema built ONLY from a help article whose title and body
 * are both visible verbatim on the page (item 20). No article, no
 * schema — never invent Q&A.
 */
export function setFaqJsonLd(article) {
  if (!article?.title || !article?.body) {
    removeJsonLd('faq');
    return;
  }
  setJsonLd('faq', {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [{
      '@type': 'Question',
      name: article.title,
      acceptedAnswer: { '@type': 'Answer', text: article.body },
    }],
  });
}

export { SITE_ORIGIN };
