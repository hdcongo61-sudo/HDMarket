import { buildSearchRegex } from './searchText.js';
const newest = { createdAt: -1, _id: -1 };
const sorts = new Map([
  ['asc', { price: 1, ...newest }],
  ['desc', { price: -1, ...newest }],
  ['popular', { salesCount: -1, ...newest }]
]);

// Required selections must each have at least one available option.
export const publicProductAvailableExpression = {
  $and: [
    { $gt: [{ $convert: { input: { $ifNull: ['$stock', '$quantity', '$availableStock', 1] }, to: 'double', onError: 0, onNull: 0 } }, 0] },
    { $allElementsTrue: [{ $map: {
      input: { $ifNull: ['$attributes', []] }, as: 'attr',
      in: { $or: [
        { $and: [{ $ne: ['$$attr.required', true] }, { $ne: [{ $ifNull: ['$$attr.type', 'select'] }, 'select'] }] },
        { $eq: [{ $size: { $ifNull: ['$$attr.options', []] } }, 0] },
        { $anyElementTrue: [{ $map: {
          input: { $ifNull: ['$$attr.options', []] }, as: 'option',
          in: { $not: [{ $in: [
            { $toLower: '$$option' },
            { $map: {
              input: { $filter: { input: { $objectToArray: { $ifNull: ['$$attr.optionOutOfStock', {}] } }, as: 'entry', cond: { $in: ['$$entry.v', [true, 1, 'true', '1']] } } },
              as: 'optionState', in: { $toLower: '$$optionState.k' }
            } }
          ] }] }
        } }] }
      ] }
    } }] }
  ]
};

export function shopCatalogQuery(base, query, promos) {
  const filters = [base];
  const promoIds = promos.filter(p => p.appliesTo === 'product' && p.productId).map(p => p.productId);
  const allPromo = promos.some(p => p.appliesTo === 'boutique');
  const term = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
  const matcher = buildSearchRegex(term);
  if (matcher) filters.push({ title: matcher });
  else if (term) filters.push({ _id: { $exists: false } });
  const categoryMatcher = buildSearchRegex(query.category, { exact: true });
  if (categoryMatcher) filters.push({ category: categoryMatcher });
  else if (typeof query.category === 'string' && query.category.trim()) filters.push({ _id: { $exists: false } });
  // The public Promos tab includes seller codes, actual markdowns and online
  // exclusives. Keep the summary and filter predicates in sync.
  const promotedFilter = { $or: [{ _id: { $in: promoIds } }, { discount: { $gt: 0 } }, { onlineExclusive: true }] };
  const promotedExpr = { $or: [{ $in: ['$_id', promoIds] }, { $gt: [{ $ifNull: ['$discount', 0] }, 0] }, { $eq: ['$onlineExclusive', true] }] };
  if (query.promo === '1' && !allPromo) filters.push(promotedFilter);
  if (query.feed === 'featured') filters.push({ shopFeatured: true });
  if (query.feed === 'recent') {
    const ids = typeof query.ids === 'string' ? query.ids.split(',').slice(0, 30) : [];
    filters.push({ _id: { $in: ids.filter(id => /^[a-f0-9]{24}$/i.test(id)) } });
  }
  if (query.feed === 'popular') filters.push({ salesCount: { $gt: 0 } });
  if (query.available === '1') filters.push({ $expr: publicProductAvailableExpression });
  const price = {};
  for (const [key, op] of [['minPrice', '$gte'], ['maxPrice', '$lte']]) {
    if (typeof query[key] === 'string' && /^\d{1,12}$/.test(query[key])) price[op] = Number(query[key]);
  }
  if (Object.keys(price).length) filters.push({ price });
  return {
    filter: filters.length === 1 ? base : { $and: filters },
    sort: sorts.get(query.sort) || sorts.get(query.feed) || newest,
    summary: [
      { $match: base },
      { $group: {
        _id: '$category', count: { $sum: 1 }, sold: { $sum: '$salesCount' },
        promoted: { $sum: allPromo ? 1 : { $cond: [promotedExpr, 1, 0] } },
        pickup: { $max: { $ifNull: ['$pickupAvailable', true] } },
        delivery: { $max: { $ifNull: ['$deliveryAvailable', true] } },
        featured: { $sum: { $cond: ['$shopFeatured', 1, 0] } }
      } }
    ]
  };
}
