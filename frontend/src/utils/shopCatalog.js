export function mergeShopProducts(first, pages) {
  if (!pages?.length) return first;
  const products = new Map(first.map(product => [product._id, product]));
  for (const page of pages) {
    for (const product of page.products || []) {
      if (product?._id && !products.has(product._id)) products.set(product._id, product);
    }
  }
  return [...products.values()];
}

export function nextCatalogPage({ pagination }) {
  const current = Number(pagination?.loadedPages ?? pagination?.page);
  return current > 0 && current < Number(pagination?.pages) ? current + 1 : undefined;
}
