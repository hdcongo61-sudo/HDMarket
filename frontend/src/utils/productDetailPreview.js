import { clearRouteViewCache, readRouteViewCache, writeRouteViewCache } from './routeViewCache';

const MAX_AGE_MS = 15 * 60 * 1000;

// Versioned separately from legacy slug-only snapshots, which could include
// private documents. A preview contains no payment, seller contact, account,
// price, availability or purchasable attributes.
export const productDetailPreviewKey = (scope, identifier) =>
  scope && identifier ? 'product-detail-preview:v2:' + JSON.stringify([scope, String(identifier)]) : '';

export const makeProductDetailPreview = (product) => {
  if (product?.status !== 'approved' || !product?._id || !product?.title) return null;
  const images = (Array.isArray(product.images) ? product.images : [])
    .filter(image => typeof image === 'string' && /^https?:\/\//i.test(image))
    .slice(0, 12);
  return {
    title: String(product.title).slice(0, 500),
    description: String(product.description || '').slice(0, 1200),
    images
  };
};

export function readProductDetailPreview(key) {
  if (!key) return null;
  const entry = readRouteViewCache(key, MAX_AGE_MS);
  if (!entry || !Number.isFinite(entry.verifiedAt) || Date.now() - entry.verifiedAt > MAX_AGE_MS || typeof entry.title !== 'string' || !entry.title || !Array.isArray(entry.images)) return null;
  return { title: entry.title, description: String(entry.description || ''), images: entry.images.filter(image => typeof image === 'string' && /^https?:\/\//i.test(image)) };
}

export function saveProductDetailPreview(key, product) {
  if (!key) return null;
  const preview = makeProductDetailPreview(product);
  if (preview) writeRouteViewCache(key, { ...preview, verifiedAt: Date.now() });
  return preview;
}

export const forgetProductDetailPreview = key => {
  if (key) clearRouteViewCache(key);
};

// Never display a stored preview after an explicit server-side refusal, even
// when a formerly public listing is now deleted, unpaid, blocked or private.
export function canRetainProductDetailPreview(error) {
  const status = Number(error?.response?.status || 0);
  return status === 0 || status === 408 || status === 429 || status >= 500;
}
