import { expect, it } from 'vitest';
import { shopCatalogQuery } from './shopCatalog.js';

const base = { user: 'owner', status: 'approved', countryId: 'country' };
it('keeps shop restrictions and treats search text literally', () => {
  const { filter, sort, summary } = shopCatalogQuery(base, {
    q: 'Shoe (A)+', category: 'Mode', minPrice: '100', maxPrice: '500', sort: 'asc'
  }, []);
  expect(filter.$and[0]).toEqual(base);
  expect(filter.$and[1].title.test('shoe (A)+')).toBe(true);
  expect(filter.$and[1].title.test('shoe AAA')).toBe(false);
  expect(filter.$and).toContainEqual({ price: { $gte: 100, $lte: 500 } });
  expect(sort).toEqual({ price: 1, createdAt: -1, _id: -1 });
  expect(summary[0].$match).toEqual(base);
});

it('limits recent and featured items to this shop', () => {
  const id = 'a'.repeat(24);
  const recent = shopCatalogQuery(base, { feed: 'recent', ids: id + ',invalid' }, []);
  expect(recent.filter.$and).toEqual([base, { _id: { $in: [id] } }]);
  expect(shopCatalogQuery(base, { feed: 'featured' }, []).filter.$and).toEqual([base, { shopFeatured: true }]);
});

it('distinguishes shop-wide offers from product-only offers', () => {
  const query = { promo: '1', sort: 'popular' };
  expect(shopCatalogQuery(base, query, [{ appliesTo: 'boutique' }]).filter).toEqual(base);
  const result = shopCatalogQuery(base, query, [{ appliesTo: 'product', productId: 'item' }]);
  expect(result.filter.$and).toEqual([base, { _id: { $in: ['item'] } }]);
  expect(result.sort.salesCount).toBe(-1);
});
