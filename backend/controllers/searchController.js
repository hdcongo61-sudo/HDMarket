import asyncHandler from 'express-async-handler';
import Product from '../models/productModel.js';
import Category from '../models/categoryModel.js';
import User from '../models/userModel.js';
import Rating from '../models/ratingModel.js';
import SearchAnalytics from '../models/searchAnalyticsModel.js';
import Tag from '../models/tagModel.js';
import TagAssignment from '../models/tagAssignmentModel.js';
import { ensureModelSlugsForItems } from '../utils/slugUtils.js';
import { withVerifiedPublicProductFilter } from '../utils/publicProductVisibility.js';
import { buildCountryDataFilter } from '../services/countryService.js';
import { buildSearchRegex, MAX_SEARCH_LENGTH } from '../utils/searchText.js';
import { browseCollectionDefinitions, loadCatalogCategoryNodes, resolveCatalogCategoryFilter } from '../services/catalogCategoryService.js';

export const globalSearch = asyncHandler(async (req, res) => {
  if (req.countryContextError) throw req.countryContextError;
  const countryFilter = buildCountryDataFilter(req.countryContext);
  const { 
    q,
    category: categoryFilter,
    minPrice,
    maxPrice,
    city: cityFilter,
    shopVerified: shopVerifiedFilter,
    condition: conditionFilter
  } = req.query;

  if (!q || typeof q === 'string' && !q.trim()) {
    return res.json({ 
      products: [],
      shops: [],
      categories: [],
      totals: {
        products: 0,
        shops: 0,
        categories: 0,
        total: 0
      }
    });
  }

  if (typeof q !== 'string' || q.length > MAX_SEARCH_LENGTH || (categoryFilter && (typeof categoryFilter !== 'string' || categoryFilter.length > MAX_SEARCH_LENGTH))) return res.status(400).json({ message: 'Recherche invalide.' });
  const regex = buildSearchRegex(q);
  if (!regex) return res.status(400).json({ message: 'Recherche invalide.' });
  const query = q.trim();
  const catalogNodes = await loadCatalogCategoryNodes(req.countryContext?.code);
  const matchingTags = await Tag.find({
    status: 'active',
    visibility: 'public',
    deletedAt: null,
    $or: [{ name: regex }, { slug: regex }, { aliases: regex }]
  })
    .select('_id name slug color icon type')
    .sort({ popularityScore: -1, _id: -1 })
    .limit(50)
    .lean();
  const matchingTagIds = matchingTags.map((tag) => tag._id);
  const taggedAssignments = matchingTagIds.length
    ? await TagAssignment.find({
        tag: { $in: matchingTagIds },
        entityType: { $in: ['shop', 'campaign', 'collection'] }
      })
        .select('tag entityType entityId')
        .lean()
    : [];
  const taggedShopIds = taggedAssignments
    .filter((assignment) => assignment.entityType === 'shop')
    .map((assignment) => assignment.entityId);

  // Build base product filter
  const baseProductFilter = { status: 'approved', ...countryFilter };

  // Apply category filter
  if (categoryFilter && categoryFilter.trim()) {
    const categoryMatcher = buildSearchRegex(categoryFilter, { exact: true });
    if (!categoryMatcher) return res.status(400).json({ message: 'Recherche invalide.' });
    const catalogFilter = resolveCatalogCategoryFilter(catalogNodes, categoryFilter);
    if (catalogFilter) baseProductFilter.$and = [...(baseProductFilter.$and || []), catalogFilter];
  }

  // Apply city filter
  if (cityFilter && cityFilter.trim()) {
    baseProductFilter.city = cityFilter.trim();
  }

  // Apply condition filter
  if (conditionFilter && conditionFilter.trim()) {
    const normalizedCondition = conditionFilter.trim().toLowerCase();
    if (['new', 'used'].includes(normalizedCondition)) {
      baseProductFilter.condition = normalizedCondition;
    }
  }

  // Apply price range filter
  if (minPrice !== undefined || maxPrice !== undefined) {
    baseProductFilter.price = {};
    if (minPrice !== undefined) {
      const min = Number(minPrice);
      if (!Number.isNaN(min) && min >= 0) {
        baseProductFilter.price.$gte = min;
      }
    }
    if (maxPrice !== undefined) {
      const max = Number(maxPrice);
      if (!Number.isNaN(max) && max >= 0) {
        baseProductFilter.price.$lte = max;
      }
    }
  }

  // Find shops matching the search query
  let shopFilter = {
    accountType: 'shop',
    ...countryFilter,
    $or: [{ shopName: regex }, ...(taggedShopIds.length ? [{ _id: { $in: taggedShopIds } }] : [])]
  };

  // Apply shop verification filter
  if (shopVerifiedFilter === 'true' || shopVerifiedFilter === true) {
    shopFilter.shopVerified = true;
  }

  const shopUsers = await User.find(shopFilter)
    .select('_id name shopName shopLogo shopAddress shopVerified slug')
    .sort({ shopName: 1, _id: 1 })
    .lean();

  const shopUserIds = shopUsers.map((user) => user._id);

  // Find products matching the search query
  const orFilters = [
    { title: regex },
    { description: regex },
    { brand: regex }
  ];

  if (matchingTagIds.length) {
    orFilters.push({ tags: { $in: matchingTagIds } });
  }

  // Only add category to OR if not already filtered
  if (!categoryFilter || !categoryFilter.trim()) {
    orFilters.push({ category: regex });
  }

  if (shopUserIds.length) {
    orFilters.push({ user: { $in: shopUserIds } });
  }

  // Combine base filter with OR filters
  const visibleBaseProductFilter = await withVerifiedPublicProductFilter(baseProductFilter);
  const productFilter = {
    ...visibleBaseProductFilter,
    $or: orFilters
  };

  const [products, productCount] = await Promise.all([
    Product.find(productFilter)
      .populate('user', 'name shopName accountType shopVerified shopLogo shopAddress slug')
      .populate('tags', 'name slug color icon type visibility status')
      .sort({ createdAt: -1, _id: -1 })
      .limit(10)
      .lean(),
    Product.countDocuments(productFilter)
  ]);

  await ensureModelSlugsForItems({ Model: Product, items: products, sourceValueKey: 'title' });

  // Get product IDs for rating aggregation
  const productIds = products.map((p) => p._id);

  // Get ratings for products
  const ratingStats = productIds.length > 0 ? await Rating.aggregate([
    { $match: { product: { $in: productIds } } },
    {
      $group: {
        _id: '$product',
        average: { $avg: '$value' },
        count: { $sum: 1 }
      }
    }
  ]) : [];

  const ratingMap = new Map(
    ratingStats.map((stat) => [
      String(stat._id),
      { average: Number(stat.average?.toFixed(2) ?? 0), count: stat.count }
    ])
  );

  // Get product counts for shops
  const shopProductCounts = shopUserIds.length
    ? await Product.aggregate([
        {
          $match: await withVerifiedPublicProductFilter({
            user: { $in: shopUserIds },
            status: 'approved'
          })
        },
        {
          $group: {
            _id: '$user',
            count: { $sum: 1 }
          }
        }
      ])
    : [];

  const shopProductCountMap = new Map(
    shopProductCounts.map((stat) => [String(stat._id), stat.count])
  );

  // Filter products by shop verification if requested
  let filteredProducts = products;
  if (shopVerifiedFilter === 'true' || shopVerifiedFilter === true) {
    filteredProducts = products.filter((product) => product.user?.shopVerified === true);
  }

  // Format products with ratings
  const formattedProducts = filteredProducts
    .filter((product) => {
      // Separate actual products from category matches
      const isCategoryMatch = product.category && regex.test(product.category);
      return !isCategoryMatch;
    })
    .map((product) => {
      const rating = ratingMap.get(String(product._id)) || { average: 0, count: 0 };
      return {
        _id: product._id,
        slug: product.slug,
        title: product.title,
        description: product.description || '',
        category: product.category,
        brand: product.brand || '',
        tags: (product.tags || []).filter((tag) => tag?.status === 'active' && tag?.visibility === 'public'),
        price: product.price,
        discount: product.discount || 0,
        condition: product.condition || 'new',
        status: product.status,
        city: product.city,
        image: product.images?.[0] || null,
        shopName: product.user?.shopName || (product.user?.accountType === 'shop' ? product.user?.name : null),
        shopLogo: product.user?.shopLogo || null,
        shopAddress: product.user?.shopAddress || null,
        shopVerified: Boolean(product.user?.shopVerified),
        shopSlug: product.user?.slug || null,
        rating: rating.average,
        ratingCount: rating.count,
        type: 'product'
      };
    });

  // Format shops with product counts
  const formattedShops = shopUsers.map((shop) => ({
    _id: shop._id,
    slug: shop.slug,
    title: shop.shopName || shop.name,
    category: 'Boutique',
    image: shop.shopLogo || null,
    shopName: shop.shopName || shop.name,
    shopAddress: shop.shopAddress || null,
    shopVerified: Boolean(shop.shopVerified),
    productCount: shopProductCountMap.get(String(shop._id)) || 0,
    type: 'shop'
  }));

  const matchingTagMap = new Map(matchingTags.map((tag) => [String(tag._id), tag]));
  const formatTaggedEntities = (entityType) =>
    taggedAssignments
      .filter((assignment) => assignment.entityType === entityType)
      .slice(0, 10)
      .map((assignment) => ({
        _id: assignment.entityId,
        type: entityType,
        tag: matchingTagMap.get(String(assignment.tag)) || null
      }));
  const campaigns = formatTaggedEntities('campaign');
  const collections = formatTaggedEntities('collection');

  // Suggest live families, persisted leaves and browse collections by their
  // human-readable names, even when the product is still in a legacy parent.
  const categoriesBySlug = new Map();
  const addCategory = (slug, title) => {
    if (!slug || categoriesBySlug.has(slug)) return;
    categoriesBySlug.set(slug, { _id: `category-${slug}`, title, slug, type: 'category', query });
  };
  for (const node of catalogNodes) {
    if (regex.test(node.name || '') || regex.test(node.slug || '')) addCategory(node.slug, node.name);
  }
  for (const collection of browseCollectionDefinitions(catalogNodes)) {
    if (regex.test(collection.name) || regex.test(collection.slug)) addCategory(collection.slug, collection.name);
  }
  for (const product of products) {
    if (product.category && regex.test(product.category)) addCategory(product.category, product.category);
  }
  const categoryMatches = [...categoriesBySlug.values()].slice(0, 5);

  const totals = {
    products: formattedProducts.length,
    shops: formattedShops.length,
    categories: categoryMatches.length,
    campaigns: campaigns.length,
    collections: collections.length,
    total:
      formattedProducts.length +
      formattedShops.length +
      categoryMatches.length +
      campaigns.length +
      collections.length
  };

  // Track search analytics (async, don't wait for it)
  if (query && query.trim()) {
    SearchAnalytics.incrementSearch(query).catch((err) => {
      console.error('Error tracking search analytics:', err);
    });
    if (matchingTagIds.length) {
      Tag.updateMany(
        { _id: { $in: matchingTagIds } },
        { $inc: { searchCount: 1, popularityScore: 1.5 } }
      ).catch((err) => {
        console.error('Error tracking tag search analytics:', err);
      });
    }
  }

  res.json({
    products: formattedProducts,
    shops: formattedShops,
    categories: categoryMatches,
    campaigns,
    collections,
    tags: matchingTags.slice(0, 10),
    totals
  });
});

// Get available categories for filter dropdown
export const getSearchCategories = asyncHandler(async (req, res) => {
  const activeNodes = await Category.find({
    isDeleted: false,
    isActive: true,
    level: { $in: [0, 1] }
  })
    .select('slug level')
    .sort({ level: 1, order: 1, name: 1 })
    .lean();

  if (activeNodes.length) {
    const slugs = activeNodes
      .filter((node) => node.level === 1)
      .map((node) => node.slug)
      .filter(Boolean);
    const fallbackRoots = activeNodes
      .filter((node) => node.level === 0)
      .map((node) => node.slug)
      .filter(Boolean);
    const categories = slugs.length ? slugs : fallbackRoots;
    return res.json(Array.from(new Set(categories)).sort());
  }

  const legacyCategoriesFilter = await withVerifiedPublicProductFilter({ status: 'approved' });
  const legacyCategories = await Product.distinct('category', legacyCategoriesFilter);
  const sortedLegacyCategories = legacyCategories.filter(Boolean).sort();
  return res.json(sortedLegacyCategories);
});

/** Quick filters for search/nav (e.g. Nouveaux produits, Meilleures offres, Boutiques vérifiées, Tendances) */
export const getQuickFilters = asyncHandler(async (req, res) => {
  const filters = [
    { id: 'new_products', label: 'Nouveaux produits', path: '/products?sort=new', icon: 'sparkles', order: 1 },
    { id: 'top_deals', label: 'Meilleures offres', path: '/products?sort=price_asc', icon: 'flame', order: 2 },
    { id: 'verified_shops', label: 'Boutiques vérifiées', path: '/shops/verified', icon: 'shield-check', order: 3 },
    { id: 'trending', label: 'Tendances', path: '/products?sort=popular', icon: 'trending-up', order: 4 }
  ];
  res.json(filters);
});

// Get popular searches
export const getPopularSearches = asyncHandler(async (req, res) => {
  const { limit = 10, period = 'week' } = req.query;
  const limitNum = Math.min(50, Math.max(1, Number(limit) || 10));
  
  // Calculate date range based on period
  const now = new Date();
  let startDate;
  
  switch (period) {
    case 'day':
      startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      break;
    case 'week':
      startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      break;
    case 'month':
      startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      break;
    default:
      startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  }

  const popularSearches = await SearchAnalytics.find({
    lastSearchedAt: { $gte: startDate }
  })
    .sort({ count: -1, lastSearchedAt: -1 })
    .limit(limitNum)
    .select('query count lastSearchedAt resultClicks')
    .lean();

  const formatted = popularSearches.map((item) => ({
    query: item.query,
    count: item.count || 0,
    lastSearchedAt: item.lastSearchedAt,
    resultClicks: item.resultClicks || 0
  }));

  res.json(formatted);
});

// Track search analytics (for result clicks/views)
export const trackSearchAnalytics = asyncHandler(async (req, res) => {
  const { query, type, selectedResultId, action = 'click' } = req.body;

  if (!query || !query.trim()) {
    return res.status(400).json({ message: 'Search query is required' });
  }

  const normalizedQuery = query.trim().toLowerCase();

  try {
    if (action === 'click' && selectedResultId) {
      await SearchAnalytics.incrementResultClick(normalizedQuery);
    } else if (action === 'view') {
      await SearchAnalytics.incrementResultView(normalizedQuery);
    } else {
      // Just increment search count
      await SearchAnalytics.incrementSearch(normalizedQuery);
    }

    res.json({ message: 'Analytics tracked successfully' });
  } catch (error) {
    console.error('Error tracking search analytics:', error);
    res.status(500).json({ message: 'Error tracking analytics' });
  }
});
