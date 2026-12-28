import { SELLER_CACHE_RETENTION_MS, SELLER_LISTING_PREVIEW_KEY, sellerPreviewGeneration } from './sellerSessionMemory';

// The /products response includes populated payment records. Never persist it.
// A tab-local, read-only preview contains just the first visible catalog rows,
// not credentials, payment proofs, descriptions, customer records or actions.
const LIMIT = 12;
const str = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
function previewImage(value) {
  if (typeof value !== 'string' || value.length > 700 || /[?#]/.test(value)) return '';
  if (/^https?:\/\//i.test(value)) {
    try { const url = new URL(value); return url.username || url.password ? '' : value; }
    catch { return ''; }
  }
  if (/^\/(?![\/\\])/.test(value)) return value;
  return '';
}
export function projectSellerListings(items) {
  if (!Array.isArray(items)) return null;
  return {
    total: items.length,
    rows: items.slice(0, LIMIT).map(p => ({
      title: str(p?.title, 200),
      price: Number.isFinite(Number(p?.price)) ? Number(p.price) : null,
      status: str(p?.status, 24),
      image: previewImage(p?.images?.[0]),
      category: str(p?.category, 80)
    }))
  };
}

// Use a digest, not the bearer token, to bind the tab snapshot to the exact
// login. If Web Crypto or storage isn't available, use the normal memory cache.
export async function sellerPreviewIdentity(scope) {
  if (!scope.id || !scope.token || !scope.key || !(scope.countryId || scope.countryCode)) return null;
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope.token));
    return scope.key + ':' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
  } catch { return null; }
}

export function readSellerListingPreview(identity, now = Date.now()) {
  if (!identity) return null;
  try {
    const entry = JSON.parse(window.sessionStorage.getItem(SELLER_LISTING_PREVIEW_KEY));
    const age = now - Number(entry?.savedAt);
    if (entry?.identity !== identity || !Number.isFinite(age) || age < 0 ||
        age > SELLER_CACHE_RETENTION_MS || !Array.isArray(entry?.view?.rows) ||
        (!Number.isInteger(entry.view.total) || entry.view.total < 0)) return null;
    // Only the original allowlisted fields are read, even if storage was modified.
    const rows = entry.view.rows.slice(0,LIMIT).map(row => ({
      title: str(row?.title,200), price: Number.isFinite(row?.price) ? row.price : null,
      status: str(row?.status,24), image: previewImage(row?.image), category: str(row?.category,80)
    }));
    return { total: entry.view.total, rows };
  } catch { return null; }
}

export function writeSellerListingPreview(identity, items, savedAt, generation) {
  const view = projectSellerListings(items);
  if (!identity || !view || !Number.isFinite(savedAt) || savedAt <= 0 ||
      generation !== sellerPreviewGeneration()) return;
  try { window.sessionStorage.setItem(SELLER_LISTING_PREVIEW_KEY, JSON.stringify({identity, savedAt, view})); }
  catch { /* quota/private browsing must never block the actual catalog */ }
}
