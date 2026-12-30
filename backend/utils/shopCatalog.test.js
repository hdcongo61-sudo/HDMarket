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
  expect(result.filter.$and).toEqual([base, { $or: [{ _id: { $in: ['item'] } }, { discount: { $gt: 0 } }, { onlineExclusive: true }] }]);
  expect(result.summary[1].$group.promoted.$sum.$cond[0].$or).toEqual([
    { $in: ['$_id', ['item']] }, { $gt: [{ $ifNull: ['$discount', 0] }, 0] }, { $eq: ['$onlineExclusive', true] }
  ]);
  const noCoupons = shopCatalogQuery(base, query, []);
  expect(noCoupons.filter.$and[1].$or).toContainEqual({ discount: { $gt: 0 } });
  expect(noCoupons.filter.$and[1].$or).toContainEqual({ onlineExclusive: true });
  expect(result.sort.salesCount).toBe(-1);
});

it('finds the same shop listings for accented and unaccented search text', () => {
  const a=shopCatalogQuery(base,{q:'étagère'},[]).filter.$and[1].title;
  const b=shopCatalogQuery(base,{q:'etagere'},[]).filter.$and[1].title;
  expect(a.source).toBe(b.source);
  expect(a.test('ETAGERE MURALE')).toBe(true);
  expect(b.test('Étagère en bois')).toBe(true);
  expect(b.test('Canapé')).toBe(false);
});

it('uses the same selection-aware availability filter as related discovery', async () => {
  const { publicProductAvailableExpression } = await import('./shopCatalog.js');
  const available = shopCatalogQuery(base, { available:'1' }, []).filter;
  expect(available.$and).toContainEqual({ $expr:publicProductAvailableExpression });
  expect(available.$and[0]).toEqual(base);
});
