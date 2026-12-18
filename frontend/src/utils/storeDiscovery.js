// The input order is the visit's seeded shuffle. Keep it as the tie-breaker.
export function discoverProducts(products, views, categories, limit = 12) {
  const seen = new Set(views.map(view => String(view?.id)));
  const ids = new Set();
  const preferred = [];
  const fresh = [];
  const revisits = [];
  for (const product of products) {
    const id = String(product?._id || product?.slug || '');
    if (!id || ids.has(id)) continue;
    ids.add(id);
    if (seen.has(id) || (product.slug && seen.has(product.slug))) revisits.push(product);
    else if (categories.includes(product.category)) preferred.push(product);
    else fresh.push(product);
  }
  preferred.sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category));
  const personalized = preferred.length > 0;
  const items = [];
  while (items.length < limit && (preferred.length || fresh.length)) {
    const explore = fresh.length && (!preferred.length || items.length % 3 === 2);
    items.push(explore ? fresh.shift() : preferred.shift());
  }
  return { items: items.concat(revisits.slice(0, limit - items.length)), personalized };
}
