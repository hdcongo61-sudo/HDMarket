export const isGeneratedTimestampSlug = (value) => {
  const normalized = String(value || '').trim();
  return /^\d{10,}(?:-\d+)?$/.test(normalized);
};

const extractIdentifier = (value, slugKey = 'slug') => {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    const slug = value[slugKey] || value.slug;
    if (slug && !isGeneratedTimestampSlug(slug)) return slug;
    if (value._id) return value._id;
    if (value.id) return value.id;
    if (slug) return slug;
  }
  return null;
};

export const buildProductPath = (product) => {
  // Prefer a real slug, but fall back to the _id when the slug is a generated
  // timestamp placeholder (e.g. "1782162322025") — the backend can't resolve
  // those slugs, which results in a 404.
  const identifier = extractIdentifier(product, 'slug');
  return identifier ? `/product/${identifier}` : '/products';
};

// When a buyer opens a photo from a catalog card, show that same photo in
// the detail gallery. Keep existing campaign/filter parameters intact.
export const buildProductImagePath = (path, index) => {
  if (typeof path !== 'string' || !path.startsWith('/product/') ||
      !Number.isInteger(index) || index < 1 || index > 9) return path;
  const url = new URL(path, 'https://hdmarket.invalid');
  url.searchParams.set('image', String(index));
  return `${url.pathname}${url.search}${url.hash}`;
};

export const SHOP_PUBLIC_ORIGIN = 'https://www.hdmarket.store';

export const getCanonicalShopSlug = (shop) => {
  if (!shop || typeof shop !== 'object') return '';
  return [shop.slug, shop.shopSlug]
    .map(value => String(value || '').trim())
    .find(value => /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(value) &&
      !/^[a-f0-9]{24}$/i.test(value) && !isGeneratedTimestampSlug(value)) || '';
};

export const getShopLinkIdentifier = (shop) => {
  if (!shop) return '';
  if (typeof shop === 'string') return shop.trim();
  return getCanonicalShopSlug(shop) || String(shop._id || shop.id || shop.slug || shop.shopSlug || '').trim();
};

export const buildShopPath = (shop) => {
  const identifier = getShopLinkIdentifier(shop);
  return identifier ? `/shop/${encodeURIComponent(identifier)}` : '/shops/verified';
};

export const buildShopShareUrl = (shop) => {
  return new URL(buildShopPath(shop), SHOP_PUBLIC_ORIGIN).href;
};

export const buildProductShareUrl = (product, origin = '') => {
  const urlOrigin = origin || (typeof window !== 'undefined' ? window.location.origin : '');
  const identifier = extractIdentifier(product, 'slug');
  return identifier ? `${urlOrigin}/product/${identifier}` : urlOrigin;
};
