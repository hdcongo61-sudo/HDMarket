import { expect, it } from 'vitest';
import { mergeShopProducts, nextCatalogPage } from './shopCatalog';

it('continues after the prefetched pages, including on slow connections', () => {
  expect(nextCatalogPage({ pagination: { page: 1, loadedPages: 2, pages: 4 } })).toBe(3);
  expect(nextCatalogPage({ pagination: { page: 1, loadedPages: 1, pages: 4 } })).toBe(2);
  expect(nextCatalogPage({ pagination: { page: 4, pages: 4 } })).toBeUndefined();
  expect(nextCatalogPage({})).toBeUndefined();
});
it('preserves the first page and skips overlap or missing IDs', () => {
  const first = [{ _id: 'a', title: 'First' }];
  const pages = [{ products: [{ _id: 'a' }, { _id: 'b' }, {}] }, { products: [{ _id: 'c' }] }];
  expect(mergeShopProducts(first, pages)).toEqual([...first, { _id: 'b' }, { _id: 'c' }]);
  expect(first).toHaveLength(1);
});
