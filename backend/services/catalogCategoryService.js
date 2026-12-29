import Category from '../models/categoryModel.js';
import Product from '../models/productModel.js';
import { buildSearchRegex, normalizeSearchText } from '../utils/searchText.js';
import { HOME_BROWSE_COLLECTIONS, HOME_COLLECTION_BY_SLUG } from '../data/homeBrowseCollections.js';
import DEFAULT_CATEGORY_TREE from '../data/defaultCategoryTree.js';
import { buildCountryDataFilter } from './countryService.js';
import { getBlockedSellerObjectIds, withVerifiedPublicProductFilter } from '../utils/publicProductVisibility.js';

const key = v => String(v || '');
const fold = v => normalizeSearchText(key(v));
const legacyAliases = {
  'pret-porter': 'fashion', 'bijoux': 'bijoux-montres', 'sacs': 'sacs-accessoires',
  'audio': 'audio-video', 'sports,-loisirs': 'sports-loisirs',
  'entretien': 'entretien-reparation', 'bus': 'bus-minibus', 'outils': 'outils-professionnels'
};
const isRoot = node => Number(node.level) === 0 && !node.parentId;
const findSlug = (nodes, slug) => nodes.find(node => fold(node.slug) === fold(slug));
const childrenOf = (nodes, parent) => nodes.filter(node => key(node.parentId) === key(parent._id));
const home = nodes => findSlug(nodes, 'home');
const homeChild = (nodes, slug) => {
  const root = home(nodes);
  return root && childrenOf(nodes, root).find(node => fold(node.slug) === slug);
};

const exactRegex = v => buildSearchRegex(key(v), { exact: true });
const wordRegex = term => {
  const escaped = buildSearchRegex(term);
  // Require title-word boundaries so e.g. "table" never matches "tableau".
  return new RegExp('(?:^|[\\s\\-–—/(),:\'’«»])' + escaped.source + '(?=$|[\\s\\-–—/(),:\'’«»])', 'i');
};
const collectionRegex = new Map(HOME_BROWSE_COLLECTIONS.map(c => [c.slug, c.terms.map(wordRegex)]));
export const matchHomeCollectionTitle = (slug, title) =>
  (collectionRegex.get(slug) || []).some(regex => regex.test(key(title)));

function storedCategoryFilter(nodes, value) {
  const values = new Set([key(value)]);
  const ids = [];
  for (const node of nodes) {
    if (node.slug) values.add(node.slug);
    if (node.name) values.add(node.name);
    if (node._id) ids.push(node._id);
  }
  const aliases = Object.entries(legacyAliases).filter(([, canonical]) => values.has(canonical)).map(([old]) => old);
  aliases.forEach(alias => values.add(alias));
  const matches = [...values].map(exactRegex).filter(Boolean);
  if (!matches.length) return null;
  const alternatives = [{ category: { $in: matches } }];
  if (ids.length) alternatives.push({ categoryId: { $in: ids } }, { subcategoryId: { $in: ids } });
  return { $or: alternatives };
}

export function resolveCatalogCategoryFilter(nodes, requested) {
  const value = fold(requested);
  if (!value) return null;
  // Existing active slugs always win over legacy aliases, even in another market.
  const selected = findSlug(nodes, value) || nodes.find(n => key(n._id) === value);
  const collection = HOME_COLLECTION_BY_SLUG.get(value);
  const root = home(nodes);
  if (collection && root && (!selected || key(selected.parentId) === key(root._id))) {
    const broad = homeChild(nodes, collection.parent);
    if (broad) {
      const generic = storedCategoryFilter([broad], broad.slug);
      const detailed = storedCategoryFilter(selected ? [selected] : [], value);
      return { $or: [detailed, { $and: [generic, { title: { $in: collectionRegex.get(value) } }] }] };
    }
  }

  const node = selected || findSlug(nodes, legacyAliases[value]);
  if (!node) {
    const fallback = !nodes.length && DEFAULT_CATEGORY_TREE.find(root => root.slug === value);
    return storedCategoryFilter(fallback ? [fallback, ...fallback.children] : [], value);
  }
  const include = [node];
  if (isRoot(node)) include.push(...childrenOf(nodes, node));
  else if (root && key(node.parentId) === key(root._id) && ['meubles', 'decoration'].includes(node.slug)) {
    HOME_BROWSE_COLLECTIONS.filter(c => c.parent === node.slug).forEach(c => {
      const detail = homeChild(nodes, c.slug);
      if (detail) include.push(detail);
    });
  }
  return storedCategoryFilter(include, node.slug);
}

export async function loadCatalogCategoryNodes(countryCode) {
  const filter = { isActive: true, isDeleted: false };
  if (countryCode) filter.$or = [{ country: '' }, { country: key(countryCode).toUpperCase() }];
  return Category.find(filter).select('_id slug name parentId level country').lean();
}

export async function buildCatalogCategoryFilter(requested, countryCode) {
  if (!fold(requested)) return null;
  return resolveCatalogCategoryFilter(await loadCatalogCategoryNodes(countryCode), requested);
}

export function browseCollectionDefinitions(nodes) {
  const root = home(nodes);
  return root ? HOME_BROWSE_COLLECTIONS.filter(c => {
    const existing = findSlug(nodes, c.slug);
    return homeChild(nodes, c.parent) && (!existing || key(existing.parentId) === key(root._id));
  }).map(({ slug, name, parent }) => ({ slug, name, parent, rootSlug: 'home', productCount: null })) : [];
}

// The published catalog count is computed with the same approved, paid,
// seller-visibility and market conditions as /products/public.
export async function catalogBrowseCounts(nodes, countryContext, city) {
  const blocked = await getBlockedSellerObjectIds();
  const filter = await withVerifiedPublicProductFilter({
    status: 'approved', ...buildCountryDataFilter(countryContext),
    ...(city ? { city } : {}),
    ...(blocked.length ? { user: { $nin: blocked } } : {})
  });
  const collections = browseCollectionDefinitions(nodes);
  // One aggregation; group category assignments once, count detailed
  // overlapping browse collections independently. Do not expose product titles.
  const facets = {
    assigned: [{ $group: { _id: { category: '$category', categoryId: '$categoryId', subcategoryId: '$subcategoryId' }, count: { $sum: 1 } } }]
  };
  for (const collection of collections) {
    facets[collection.slug] = [{ $match: resolveCatalogCategoryFilter(nodes, collection.slug) }, { $count: 'count' }];
  }
  const [result = {}] = await Product.aggregate([{ $match: filter }, { $facet: facets }]);
  const counts = countAssignedCatalogProducts(nodes, result.assigned || []);
  return {
    counts,
    collections: collections.map(collection => ({ ...collection, productCount: result[collection.slug]?.[0]?.count || 0 }))
  };
}

export function countAssignedCatalogProducts(nodes, rows) {
  const counts = Object.fromEntries(nodes.map(n => [key(n._id), 0]));
  const byId = new Map(nodes.map(n => [key(n._id), n]));
  const byLabel = new Map(nodes.flatMap(n => [[fold(n.slug), n], [fold(n.name), n]]));
  const bump = (node, amount) => { if (node) counts[key(node._id)] += amount; };
  for (const row of rows) {
    const ref = row._id || {};
    const category = byId.get(key(ref.subcategoryId)) || byLabel.get(fold(ref.category)) ||
      byLabel.get(legacyAliases[fold(ref.category)]) || byId.get(key(ref.categoryId));
    if (!category) continue;
    const n = Number(row.count || 0);
    bump(category, n);
    if (!isRoot(category)) {
      const parent = byId.get(key(category.parentId));
      bump(parent, n);
      const detail = HOME_COLLECTION_BY_SLUG.get(category.slug);
      if (detail && parent?.slug === 'home') bump(homeChild(nodes, detail.parent), n);
    }
  }
  return counts;
}
