import BoostRequest from '../models/boostRequestModel.js';
import { buildSearchRegex, MAX_SEARCH_LENGTH } from '../utils/searchText.js';
import { invalidateShopCache, invalidateProductCache } from '../utils/cache.js';
import { MANUAL_BOOST_STATES, manualBoostStatus, manualBoostFilter, countManualBoosts, prepareManualBoostUpdate, paidBoostTargetFilter, protectedPaidBoostIds } from '../utils/adminBoostStatus.js';
import Order from '../models/orderModel.js';
import { qualifyingReviewPurchaseFilter, reviewCompletionDateExpression } from '../utils/reviewPurchaseEligibility.js';
import ProductVideo from '../models/productVideoModel.js';
import { destroyCloudinaryAsset, getCloudinaryFolder, uploadToCloudinary } from '../utils/cloudinaryUploader.js';
import { shopCatalogQuery } from '../utils/shopCatalog.js';
import asyncHandler from 'express-async-handler';
import mongoose from 'mongoose';
import User from '../models/userModel.js';
import Product from '../models/productModel.js';
import ProductView from '../models/productViewModel.js';
import Comment from '../models/commentModel.js';
import Rating from '../models/ratingModel.js';
import ShopReview from '../models/shopReviewModel.js';
import MarketplacePromoCode from '../models/marketplacePromoCodeModel.js';
import Commune from '../models/communeModel.js';
import { createNotification } from '../utils/notificationService.js';
import { sanitizeShopHours } from '../utils/shopHours.js';
import { ensureShopSlug } from '../utils/shopSlugUtils.js';
import { buildIdentifierQuery } from '../utils/idResolver.js';
import { ensureModelSlugsForItems } from '../utils/slugUtils.js';
import { withVerifiedPublicProductFilter } from '../utils/publicProductVisibility.js';
import { buildCountryDataFilter } from '../services/countryService.js';

const fulfilledStatuses = ['delivered', 'completed', 'picked_up_confirmed', 'confirmed_by_client'];

async function markVerifiedPurchases(reviews, shopId) {
  const customers = reviews.map(r => r.user?._id).filter(Boolean);
  if (!customers.length) return;
  const verified = await Order.aggregate([
    { $match: {
      customer: { $in: customers }, 'items.snapshot.shopId': shopId,
      ...qualifyingReviewPurchaseFilter()
    } },
    { $group: { _id: '$customer', firstPurchase: { $min: reviewCompletionDateExpression } } }
  ]);
  const dates = new Map(verified.map(row => [String(row._id), row.firstPurchase]));
  for (const review of reviews) {
    const purchase = dates.get(String(review.user?._id));
    review.verifiedPurchase = Boolean(purchase && new Date(purchase) <= new Date(review.createdAt));
  }
}

async function removeReviewMedia(media) {
  if (!media?.publicId) return;
  try {
    await destroyCloudinaryAsset(media.publicId, { resourceType: media.kind });
  } catch {
    console.warn('[shop] Could not remove previous review attachment');
  }
}

const formatShopReview = (review) => {
  if (!review) return null;
  const user = review.user || {};
  return {
    _id: review._id,
    verifiedPurchase: Boolean(review.verifiedPurchase),
    media: review.media?.url ? { kind: review.media.kind, url: review.media.url } : null,
    rating: review.rating,
    comment: review.comment || '',
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    user: {
      _id: user._id,
      name: user.name || 'Utilisateur',
      shopName: user.shopName || null,
      shopLogo: user.shopLogo || null
    }
  };
};

const clampPercent = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(100, Math.max(0, parsed));
};

const getPromoPercentForPrice = ({ promo, price }) => {
  if (!promo) return 0;
  if (promo.discountType === 'percentage') {
    return clampPercent(promo.discountValue);
  }
  const basePrice = Number(price || 0);
  const fixedDiscount = Number(promo.discountValue || 0);
  if (!Number.isFinite(basePrice) || basePrice <= 0 || !Number.isFinite(fixedDiscount) || fixedDiscount <= 0) {
    return 0;
  }
  return clampPercent((fixedDiscount / basePrice) * 100);
};

const loadShopByIdentifier = async (
  identifier,
  projection = 'shopName shopAddress shopLogo shopBanner shopBannerMobile shopColor name createdAt shopVerified followersCount slug accountType phone shopDescription shopHours freeDeliveryEnabled freeDeliveryNote shopLocation shopLocationVerified shopLocationUpdatedAt shopLocationTrustScore shopLocationNeedsReview shopLocationReviewStatus shopLocationReviewFlags isBlocked'
) => {
  const query = buildIdentifierQuery(identifier);
  if (!Object.keys(query).length) return null;
  const shop = await User.findOne(query).select(projection)
    || await User.findOne({ shopSlugAliases: identifier, accountType: 'shop' }).select(projection);
  if (!shop) return null;
  await ensureShopSlug(shop);
  return shop;
};

// Helper function to check if a shop is currently boosted based on date range
export const isShopCurrentlyBoosted = (shop) => {
  if (!shop.shopBoosted) return false;
  
  const now = new Date();
  const hasStartDate = shop.shopBoostStartDate !== null && shop.shopBoostStartDate !== undefined;
  const hasEndDate = shop.shopBoostEndDate !== null && shop.shopBoostEndDate !== undefined;
  
  // If no dates are set, consider it always boosted (backward compatibility)
  if (!hasStartDate && !hasEndDate) {
    return true;
  }
  
  // Check if current date is within the boost range
  if (hasStartDate && now < new Date(shop.shopBoostStartDate)) {
    return false; // Boost hasn't started yet
  }
  
  if (hasEndDate && now > new Date(shop.shopBoostEndDate)) {
    return false; // Boost has ended
  }
  
  return true;
};

const SHOP_CITIES = ['Brazzaville', 'Pointe-Noire', 'Ouesso', 'Oyo'];

export const listShops = asyncHandler(async (req, res) => {
  try {
    const filters = { accountType: 'shop', isActive: true };
    // Users only see shops from the country they are registered in.
    if (req.countryContext) Object.assign(filters, buildCountryDataFilter(req.countryContext));
    if (req.query?.verified === 'true') {
      filters.shopVerified = true;
    }
    const cityParam = typeof req.query?.city === 'string' ? req.query.city.trim() : '';
    if (cityParam && SHOP_CITIES.includes(cityParam)) {
      filters.city = cityParam;
    }
    const hasLimitParam =
      req.query?.limit !== undefined &&
      req.query?.limit !== null &&
      String(req.query.limit).trim() !== '';
    const page = hasLimitParam ? Math.max(1, Number(req.query?.page) || 1) : 1;
    const limit = hasLimitParam ? Math.max(1, Math.min(Number(req.query?.limit) || 20, 200)) : null;
    const skip = hasLimitParam ? (page - 1) * limit : 0;
    const includeImages = req.query?.withImages === 'true';
    const includeViews = req.query?.withViews !== 'false';
    const includeRatings = req.query?.withRatings !== 'false';
    const includeProductCounts = req.query?.withProductCounts !== 'false';
    const imageLimit = Math.max(1, Math.min(Number(req.query?.imageLimit) || 6, 12));
    let shopsQuery = User.find(filters)
      .select(
        'shopName shopAddress shopLogo shopBanner name createdAt shopVerified followersCount shopBoosted shopBoostScore shopBoostStartDate shopBoostEndDate city freeDeliveryEnabled freeDeliveryNote slug'
      )
      .sort({ shopBoosted: -1, shopBoostScore: -1, followersCount: -1, shopName: 1, createdAt: -1 });
    if (hasLimitParam) {
      shopsQuery = shopsQuery.skip(skip).limit(limit);
    }
    const shops = await shopsQuery.lean();

    if (!shops.length) {
      return res.json([]);
    }

    const shopIds = shops.map((shop) => shop._id);
    const productCounts = includeProductCounts
      ? await Product.aggregate([
          {
            $match: await withVerifiedPublicProductFilter({
              user: { $in: shopIds },
              status: 'approved'
            })
          },
          { $group: { _id: '$user', count: { $sum: 1 } } }
        ])
      : [];

    const productCountMap = new Map(productCounts.map((entry) => [String(entry._id), entry.count]));

    let totalViewsMap = new Map();
    if (includeViews && shopIds.length) {
      const shopProducts = await Product.find({ user: { $in: shopIds } })
        .select('_id user')
        .lean();
      if (shopProducts.length) {
        const productToShop = new Map(shopProducts.map((entry) => [String(entry._id), String(entry.user)]));
        const productIds = shopProducts.map((entry) => entry._id);
        const viewsByProduct = await ProductView.aggregate([
          { $match: { product: { $in: productIds } } },
          { $group: { _id: '$product', totalViews: { $sum: { $ifNull: ['$viewsCount', 0] } } } }
        ]);
        totalViewsMap = viewsByProduct.reduce((acc, entry) => {
          const shopId = productToShop.get(String(entry._id));
          if (!shopId) return acc;
          const current = Number(acc.get(shopId) || 0);
          acc.set(shopId, current + Number(entry.totalViews || 0));
          return acc;
        }, new Map());
      }
    }

    let ratingMap = new Map();

    if (includeRatings && shopIds.length) {
      const ratingSummaries = await ShopReview.aggregate([
        { $match: { shop: { $in: shopIds } } },
        { $group: { _id: '$shop', average: { $avg: '$rating' }, count: { $sum: 1 } } }
      ]);

      ratingMap = new Map(
        ratingSummaries.map((summary) => [
          String(summary._id),
          {
            average: Number(summary.average?.toFixed(2) || 0),
            count: summary.count || 0
          }
        ])
      );
    }

    let imageMap = new Map();
    if (includeImages && shopIds.length) {
      const imageAgg = await Product.aggregate([
        {
          $match: await withVerifiedPublicProductFilter({
            user: { $in: shopIds },
            status: 'approved',
            images: { $exists: true, $ne: [] }
          })
        },
        { $project: { user: 1, images: 1 } },
        { $unwind: '$images' },
        { $group: { _id: '$user', images: { $addToSet: '$images' } } }
      ]);
      imageMap = new Map(
        imageAgg.map((entry) => [String(entry._id), Array.isArray(entry.images) ? entry.images : []])
      );
    }

    const pickRandomImages = (images, limit) => {
      const pool = Array.isArray(images) ? images.filter(Boolean) : [];
      if (pool.length <= limit) return pool;
      const shuffled = [...pool];
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      return shuffled.slice(0, limit);
    };

    const payload = shops.map((shop) => {
      const id = String(shop._id);
      const ratingStats = ratingMap.get(id) || { average: 0, count: 0 };
      const sampleImages = includeImages ? pickRandomImages(imageMap.get(id) || [], imageLimit) : [];
      const isCurrentlyBoosted = isShopCurrentlyBoosted(shop);
      return {
        _id: shop._id,
        slug: shop.slug,
        shopName: shop.shopName || shop.name,
        shopAddress: shop.shopAddress || '',
        shopLogo: shop.shopLogo || null,
        shopBanner: shop.shopBanner || null,
        shopBannerMobile: shop.shopBannerMobile || null,
        shopVerified: Boolean(shop.shopVerified),
        shopBoosted: Boolean(shop.shopBoosted),
        shopBoostScore: Number(shop.shopBoostScore || 0),
        shopBoostStartDate: shop.shopBoostStartDate || null,
        shopBoostEndDate: shop.shopBoostEndDate || null,
        isCurrentlyBoosted,
        followersCount: Number(shop.followersCount || 0),
        productCount: includeProductCounts ? productCountMap.get(id) || 0 : null,
        totalViews: includeViews ? totalViewsMap.get(id) || 0 : null,
        ratingAverage: includeRatings ? ratingStats.average : null,
        ratingCount: includeRatings ? ratingStats.count : 0,
        createdAt: shop.createdAt,
        city: shop.city || '',
        freeDeliveryEnabled: Boolean(shop.freeDeliveryEnabled),
        freeDeliveryNote: shop.freeDeliveryNote || '',
        sampleImages
      };
    });

    return res.json(payload);
  } catch (error) {
    console.error('listShops fallback used:', error?.message || error);
    return res.json([]);
  }
});

export const listFreeDeliveryShops = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query?.page) || 1);
  const limit = Math.max(1, Math.min(Number(req.query?.limit) || 12, 200));
  const skip = (page - 1) * limit;
  const city = typeof req.query?.city === 'string' ? req.query.city.trim() : '';
  const communeId = typeof req.query?.communeId === 'string' ? req.query.communeId.trim() : '';
  const commune =
    communeId && mongoose.Types.ObjectId.isValid(communeId)
      ? await Commune.findOne({ _id: communeId, isActive: true }).lean()
      : null;
  const communeForcesFree = String(commune?.deliveryPolicy || '').toUpperCase() === 'FREE';

  const filter = { accountType: 'shop', isActive: true };
  // Users only see shops from the country they are registered in.
  if (req.countryContext) Object.assign(filter, buildCountryDataFilter(req.countryContext));
  if (city) {
    filter.city = city;
  }
  if (!communeForcesFree) {
    filter.freeDeliveryEnabled = true;
  }

  const [shops, totalItems] = await Promise.all([
    User.find(filter)
      .select(
        'shopName shopAddress shopLogo shopBanner name createdAt shopVerified followersCount city slug freeDeliveryEnabled freeDeliveryNote'
      )
      .sort({ freeDeliveryEnabled: -1, followersCount: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(filter)
  ]);

  const totalPages = Math.max(1, Math.ceil(totalItems / limit));

  res.json({
    source: communeForcesFree ? 'COMMUNE_FREE' : 'SHOP_FREE',
    communeId: commune?._id || null,
    communeName: commune?.name || '',
    page,
    limit,
    totalItems,
    totalPages,
    items: shops.map((shop) => ({
      _id: shop._id,
      slug: shop.slug,
      shopName: shop.shopName || shop.name || 'Boutique',
      shopLogo: shop.shopLogo || null,
      shopAddress: shop.shopAddress || '',
      city: shop.city || '',
      shopVerified: Boolean(shop.shopVerified),
      followersCount: Number(shop.followersCount || 0),
      freeDeliveryEnabled: communeForcesFree ? true : Boolean(shop.freeDeliveryEnabled),
      freeDeliveryNote:
        communeForcesFree && !shop.freeDeliveryNote
          ? 'Livraison gratuite via la politique de votre commune.'
          : shop.freeDeliveryNote || ''
    }))
  });
});

export const setShopIntroVideo = asyncHandler(async (req, res) => {
  const id = req.body?.videoId;
  if (req.user.accountType !== 'shop') return res.sendStatus(403);
  if (id !== null && (typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id) ||
      !await ProductVideo.exists({ _id: id, seller: req.user.id, status: 'approved' }))) {
    return res.status(400).json({ message: 'Vidéo indisponible.' });
  }
  await User.updateOne({ _id: req.user.id, accountType: 'shop' }, { $set: { shopIntroVideo: id } });
  return res.json({ videoId: id });
});

export const setShopFeatured = asyncHandler(async (req, res) => {
  if (req.user.accountType !== 'shop' || typeof req.body?.featured !== 'boolean') {
    return res.status(400).json({ message: 'Sélection de boutique invalide.' });
  }
  const product = await Product.findOneAndUpdate(
    { _id: req.params.id, user: req.user.id, status: 'approved' },
    { $set: { shopFeatured: req.body.featured } }, { new: true }
  ).select('_id shopFeatured');
  if (!product) return res.status(404).json({ message: 'Produit introuvable.' });
  return res.json(product);
});

export const getShopProfile = asyncHandler(async (req, res) => {
  const shop = await loadShopByIdentifier(req.params.id, [
    'name shopName phone accountType createdAt shopLogo shopBanner shopBannerMobile shopColor shopIntroVideo shopAddress shopLocationAddress shopVerified shopDescription shopHours freeDeliveryEnabled freeDeliveryNote shopLocation shopLocationVerified shopLocationUpdatedAt shopLocationTrustScore shopLocationNeedsReview shopLocationReviewStatus shopLocationReviewFlags isActive isBlocked followersCount slug countryId'
  ].join(' '));
  if (!shop || shop.accountType !== 'shop' || shop.isActive === false) {
    return res.status(404).json({ message: 'Boutique introuvable.' });
  }

  // Users only view shops from the country they are registered in (legacy
  // null-country shops stay visible — Congo's historical pool).
  if (
    req.countryContext?.countryId &&
    shop.countryId &&
    String(shop.countryId) !== String(req.countryContext.countryId)
  ) {
    return res.status(404).json({ message: 'Boutique introuvable.' });
  }

  if (shop.isBlocked) {
    return res.status(403).json({ message: 'Cette boutique a été suspendue.' });
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
  const skip = (page - 1) * limit;

  const publicProductFilter = await withVerifiedPublicProductFilter({
    user: shop._id,
    status: 'approved',
    ...(req.countryContext ? buildCountryDataFilter(req.countryContext) : {})
  });

  const now = new Date();
  const [recentReviewsRaw, activePromos, sales, intro] = await Promise.all([
    req.query.catalogOnly === '1' ? [] : ShopReview.find({ shop: shop._id })
      .sort({ createdAt: -1 })
      .limit(3)
      .populate('user', 'name shopName shopLogo slug')
      .lean(),
    MarketplacePromoCode.find({
      boutiqueId: shop._id,
      isActive: true,
      startDate: { $lte: now },
      endDate: { $gte: now },
      $expr: { $lt: ['$usedCount', '$usageLimit'] }
    })
      .select('appliesTo productId endDate discountType discountValue code showOnShop')
      .lean(),
    req.query.summary === '1' ? Order.aggregate([
      { $match: { 'items.snapshot.shopId': shop._id, status: { $in: fulfilledStatuses }, isDraft: { $ne: true } } },
      { $unwind: '$items' },
      { $match: { 'items.snapshot.shopId': shop._id } },
      { $group: { _id: null, units: { $sum: { $ifNull: ['$items.quantity', 1] } } } }
    ]) : [],
    shop.shopIntroVideo && req.query.catalogOnly !== '1'
      ? ProductVideo.findOne({ seller: shop._id, _id: shop.shopIntroVideo, status: 'approved' })
        .select('product').populate({ path: 'product', match: publicProductFilter, select: '_id' }).lean()
      : null
  ]);

  const catalog = shopCatalogQuery(publicProductFilter, req.query, activePromos);
  const [totalProducts, productsRaw, groups] = await Promise.all([
    Product.countDocuments(catalog.filter),
    Product.find(catalog.filter)
      .select(
        '_id title price images attributes category condition city createdAt slug salesCount favoritesCount whatsappClicks views discount priceBeforeDiscount onlineExclusive certified installmentEnabled installmentStartDate installmentEndDate wholesaleEnabled wholesaleTiers quotationEnabled shopFeatured deliveryAvailable pickupAvailable'
      )
      .sort(catalog.sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    req.query.summary === '1' ? Product.aggregate(catalog.summary) : Promise.resolve([])
  ]);
  await ensureModelSlugsForItems({ Model: Product, items: productsRaw, sourceValueKey: 'title' });

  const productIds = productsRaw.map((item) => item._id);
  let commentStats = [];
  let ratingStats = [];

  if (productIds.length) {
    commentStats = await Comment.aggregate([
      { $match: { product: { $in: productIds } } },
      { $group: { _id: '$product', count: { $sum: 1 } } }
    ]);

    ratingStats = await Rating.aggregate([
      { $match: { product: { $in: productIds } } },
      { $group: { _id: '$product', average: { $avg: '$value' }, count: { $sum: 1 } } }
    ]);
  }

  const commentMap = new Map(commentStats.map((stat) => [String(stat._id), stat.count]));
  const ratingMap = new Map(
    ratingStats.map((stat) => [
      String(stat._id),
      { average: Number(stat.average?.toFixed(2) ?? 0), count: stat.count }
    ])
  );

  const hasBoutiqueWidePromo = activePromos.some((promo) => promo?.appliesTo === 'boutique');
  const boutiquePromos = activePromos.filter((promo) => promo?.appliesTo === 'boutique');
  const productPromoMap = activePromos.reduce((acc, promo) => {
    if (promo?.appliesTo !== 'product' || !promo?.productId) return acc;
    const key = String(promo.productId);
    if (!acc.has(key)) acc.set(key, []);
    acc.get(key).push(promo);
    return acc;
  }, new Map());
  const activePromoCountNow = Number(activePromos.length || 0);
  const nextPromoEndingAt = activePromos.reduce((minDate, promo) => {
    if (!promo?.endDate) return minDate;
    const date = new Date(promo.endDate);
    if (Number.isNaN(date.getTime())) return minDate;
    if (!minDate) return date;
    return date < minDate ? date : minDate;
  }, null);

  const sellerInfo = {
    _id: shop._id,
    slug: shop.slug || null,
    name: shop.name,
    shopName: shop.shopName,
    accountType: shop.accountType,
    phone: shop.phone,
    shopLogo: shop.shopLogo,
    shopAddress: shop.shopAddress,
    shopLocationAddress: shop.shopLocationAddress || '',
    shopVerified: Boolean(shop.shopVerified)
  };

  const products = productsRaw.map((item) => {
    const productId = String(item._id);
    const productSpecificPromos = productPromoMap.get(productId) || [];
    const applicablePromos = [...boutiquePromos, ...productSpecificPromos];
    const basePrice = Number(item?.price || item?.priceBeforeDiscount || 0);
    const bestPromo = applicablePromos.reduce(
      (best, promo) => {
        const percent = getPromoPercentForPrice({ promo, price: basePrice });
        if (percent <= best.percent) return best;
        return { percent, promo };
      },
      { percent: 0, promo: null }
    );
    const commentCount = commentMap.get(String(item._id)) || 0;
    const rating = ratingMap.get(String(item._id)) || { average: 0, count: 0 };
    return {
      ...item,
      commentCount,
      ratingAverage: rating.average,
      ratingCount: rating.count,
      hasActivePromo: applicablePromos.length > 0,
      promoPercent: Number(bestPromo.percent.toFixed(2)),
      promoScope:
        bestPromo.promo?.appliesTo === 'product'
          ? 'product'
          : bestPromo.promo?.appliesTo === 'boutique'
            ? 'boutique'
            : null,
      user: sellerInfo
    };
  });

  if (req.query.catalogOnly === '1') {
    return res.json({ products, pagination: { page, limit, total: totalProducts, pages: Math.max(1, Math.ceil(totalProducts / limit)) } });
  }
  const ratingSummaryAgg = await ShopReview.aggregate([
    { $match: { shop: shop._id } },
    { $group: { _id: '$shop', average: { $avg: '$rating' }, count: { $sum: 1 },
      ...Object.fromEntries([1, 2, 3, 4, 5].map(star => ['stars' + star, {
        $sum: { $cond: [{ $eq: [{ $round: ['$rating', 0] }, star] }, 1, 0] }
      }]))
    } }
  ]);

  const ratingSummary = ratingSummaryAgg[0] || { average: 0, count: 0 };
  const ratingAverage = ratingSummary.count ? Number(ratingSummary.average?.toFixed(2) || 0) : 0;
  const ratingCount = ratingSummary.count || 0;
  const maxPromoPercentFromProducts = products.reduce((max, item) => {
    const percent = Number(item?.promoPercent || 0);
    return percent > max ? percent : max;
  }, 0);
  const fallbackPercentagePromo = activePromos.reduce((max, promo) => {
    if (promo?.discountType !== 'percentage') return max;
    const percent = clampPercent(promo.discountValue);
    return percent > max ? percent : max;
  }, 0);
  const maxPromoPercentNow = Number(
    Math.max(maxPromoPercentFromProducts, fallbackPercentagePromo).toFixed(2)
  );

  await markVerifiedPurchases(recentReviewsRaw, shop._id);
  const recentReviews = recentReviewsRaw.map(formatShopReview);
  const hasShopCoordinates =
    Array.isArray(shop.shopLocation?.coordinates) && shop.shopLocation.coordinates.length === 2;
  const publicShopLocationAddress = String(
    shop.shopLocationAddress || (hasShopCoordinates ? shop.shopAddress : '') || ''
  ).trim();

  res.json({
    shop: {
      _id: shop._id,
      slug: shop.slug || null,
      shopName: shop.shopName || shop.name,
      ownerName: shop.name,
      phone: shop.phone,
      createdAt: shop.createdAt,
      productCount: totalProducts,
      shopLogo: shop.shopLogo || null,
      shopBanner: shop.shopBanner || null,
      shopBannerMobile: shop.shopBannerMobile || null,
      shopColor: shop.shopColor || '#FF6A00',
      shopIntroVideo: intro?.product ? intro._id : null,
      shopAddress: shop.shopAddress || null,
      shopLocationAddress: publicShopLocationAddress,
      shopVerified: Boolean(shop.shopVerified),
      shopDescription: shop.shopDescription || '',
      followersCount: Number(shop.followersCount || 0),
      location:
        hasShopCoordinates
          ? {
              type: 'Point',
              coordinates: [
                Number(shop.shopLocation.coordinates[0]),
                Number(shop.shopLocation.coordinates[1])
              ]
            }
          : null,
      locationVerified: Boolean(shop.shopLocationVerified),
      locationUpdatedAt: shop.shopLocationUpdatedAt || null,
      locationTrustScore: Number.isFinite(Number(shop.shopLocationTrustScore))
        ? Number(shop.shopLocationTrustScore)
        : 0,
      locationNeedsReview: Boolean(shop.shopLocationNeedsReview),
      locationReviewStatus: shop.shopLocationReviewStatus || 'approved',
      locationReviewFlags: Array.isArray(shop.shopLocationReviewFlags) ? shop.shopLocationReviewFlags : [],
      ratingAverage,
      ratingCount,
      ratingDistribution: [1, 2, 3, 4, 5].map(star => ratingSummary['stars' + star] || 0),
      shopHours: shop.shopHours?.length ? sanitizeShopHours(shop.shopHours) : [],
      freeDeliveryEnabled: Boolean(shop.freeDeliveryEnabled),
      freeDeliveryNote: shop.freeDeliveryNote || '',
      hasActivePromo: activePromoCountNow > 0,
      hasBoutiqueWidePromo,
      activePromoCountNow,
      maxPromoPercentNow,
      nextPromoEndingAt: nextPromoEndingAt || null
    },
    products,
    ...(req.query.summary === '1' ? { catalog: {
      groups,
      coupons: activePromos.filter(p => p.showOnShop && p.appliesTo === 'boutique')
        .map(({ code, discountType, discountValue, endDate }) => ({ code, discountType, discountValue, endDate })),
      sold: sales[0]?.units || 0,
      promoted: groups.reduce((sum, group) => sum + group.promoted, 0),
      featured: groups.reduce((sum, group) => sum + group.featured, 0)
    } } : {}),
    pagination: {
      page,
      limit,
      total: totalProducts,
      pages: Math.max(1, Math.ceil(totalProducts / limit) || 1)
    },
    recentReviews
  });
});

export const getShopReviews = asyncHandler(async (req, res) => {
  const shop = await loadShopByIdentifier(req.params.id, 'accountType');
  if (!shop || shop.accountType !== 'shop') {
    return res.status(404).json({ message: 'Boutique introuvable.' });
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 5));
  const skip = (page - 1) * limit;

  const focusId = typeof req.query.reviewId === 'string' && /^[a-f0-9]{24}$/i.test(req.query.reviewId) ? req.query.reviewId : null;
  const [reviewsRaw, total, summaryAgg, focused] = await Promise.all([
    ShopReview.find({ shop: shop._id })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('user', 'name shopName shopLogo slug')
      .lean(),
    ShopReview.countDocuments({ shop: shop._id }),
    ShopReview.aggregate([
      { $match: { shop: shop._id } },
      { $group: { _id: '$shop', average: { $avg: '$rating' }, count: { $sum: 1 } } }
    ]),
    focusId && page === 1 ? ShopReview.findOne({ shop: shop._id, _id: focusId })
      .populate('user', 'name shopName shopLogo slug').lean() : null
  ]);

  await markVerifiedPurchases(focused ? [focused, ...reviewsRaw] : reviewsRaw, shop._id);
  const summary = summaryAgg[0] || { average: 0, count: 0 };
  const average = summary.count ? Number(summary.average?.toFixed(2) || 0) : 0;
  const count = summary.count || 0;
  const pages = Math.max(1, Math.ceil(total / limit) || 1);

  res.json({
    focusedReview: focused ? formatShopReview(focused) : null,
    reviews: reviewsRaw.map(formatShopReview),
    pagination: { page, pages, total, limit },
    summary: { average, count }
  });
});

export const getMyShopReview = asyncHandler(async (req, res) => {
  const shop = await loadShopByIdentifier(req.params.id, 'accountType');
  if (!shop || shop.accountType !== 'shop') {
    return res.status(404).json({ message: 'Boutique introuvable.' });
  }

  const review = await ShopReview.findOne({ shop: shop._id, user: req.user.id })
    .populate('user', 'name shopName shopLogo slug')
    .lean();

  if (!review) {
    return res.json(null);
  }

  await markVerifiedPurchases([review], shop._id);
  res.json(formatShopReview(review));
});

export const upsertShopReview = asyncHandler(async (req, res) => {
  const shop = await loadShopByIdentifier(req.params.id, 'accountType shopName name slug');
  if (!shop || shop.accountType !== 'shop') {
    return res.status(404).json({ message: 'Boutique introuvable.' });
  }

  if (shop._id.equals(req.user.id)) {
    return res.status(400).json({ message: 'Vous ne pouvez pas évaluer votre propre boutique.' });
  }

  // Order association is optional but never trusted just because the
  // reviewer supplied an ID; verify its owner, seller and fulfilment.
  if (req.body.orderId && !(mongoose.Types.ObjectId.isValid(req.body.orderId) &&
      await Order.exists({ _id: req.body.orderId, customer: req.user.id, 'items.snapshot.shopId': shop._id, ...qualifyingReviewPurchaseFilter() }))) {
    return res.status(403).json({ message: 'Cette commande ne correspond pas à un achat vérifié dans cette boutique.' });
  }
  const payload = {
    rating: req.body.rating,
    comment: (req.body.comment || '').trim(),
    descriptionRating: req.body.descriptionRating != null ? Number(req.body.descriptionRating) : undefined,
    communicationRating: req.body.communicationRating != null ? Number(req.body.communicationRating) : undefined,
    deliveryRating: req.body.deliveryRating != null ? Number(req.body.deliveryRating) : undefined,
    order: req.body.orderId || undefined
  };

  let review = await ShopReview.findOne({ shop: shop._id, user: req.user.id });
  const isNew = !review;
  const previous = review?.media;
  const file = req.files?.photo?.[0] || req.files?.video?.[0];
  let media;
  if (file) {
    const kind = file.fieldname === 'video' ? 'video' : 'image';
    const result = await uploadToCloudinary({
      buffer: file.buffer, resourceType: kind, folder: getCloudinaryFolder(['shop-reviews']),
      options: kind === 'image' ? { format: 'webp', transformation: [{ width: 1400, height: 1400, crop: 'limit' }] }
        : { format: 'mp4', transformation: [{ width: 960, height: 960, crop: 'limit' }] }
    });
    media = { kind, publicId: result.public_id, url: result.secure_url };
  }
  try {
    if (!review) review = new ShopReview({ shop: shop._id, user: req.user.id });
    for (const [key, value] of Object.entries(payload)) {
      if (value !== undefined) review[key] = value;
    }
    if (media || req.body.removeMedia) review.media = media;
    await review.save();
  } catch (error) {
    await removeReviewMedia(media);
    throw error;
  }
  if (media || req.body.removeMedia) await removeReviewMedia(previous);

  await review.populate('user', 'name shopName shopLogo slug');

  if (isNew) {
    const shopIdentifier = String(shop.slug || shop._id || '').trim();
    const reviewLink = shopIdentifier
      ? `/shop/${encodeURIComponent(shopIdentifier)}?reviewId=${encodeURIComponent(
          String(review._id)
        )}#reviews`
      : '/shop';
    await createNotification({
      userId: shop._id,
      actorId: req.user.id,
      shopId: shop._id,
      type: 'shop_review',
      deepLink: reviewLink,
      actionLink: reviewLink,
      entityType: 'shop',
      entityId: String(shop._id),
      metadata: {
        rating: review.rating,
        comment: review.comment,
        shopName: shop.shopName || shop.name,
        reviewId: review._id,
        shopSlug: shop.slug || '',
        deepLink: reviewLink
      }
    });
  }

  const formatted = review.toObject();
  await markVerifiedPurchases([formatted], shop._id);
  res.status(isNew ? 201 : 200).json(formatShopReview(formatted));
});

export const deleteShopReview = asyncHandler(async (req, res) => {
  const shop = await loadShopByIdentifier(req.params.id, 'accountType');
  if (!shop || shop.accountType !== 'shop') {
    return res.status(404).json({ message: 'Boutique introuvable.' });
  }

  const deleted = await ShopReview.findOneAndDelete({ shop: shop._id, user: req.user.id });
  if (!deleted) {
    return res.status(404).json({ message: 'Avis introuvable.' });
  }

  await removeReviewMedia(deleted.media);
  res.status(204).send();
});

// Shop Boost Management Functions
export const listBoostShopCandidatesAdmin = asyncHandler(async (req, res) => {
  const {
    q,
    page = 1,
    limit = 12,
    sort = 'boosted'
  } = req.query;
  const filter = { accountType: 'shop', shopVerified: true };
  const boostedFilter = req.query.boosted;

  if (q) {
    const matcher = buildSearchRegex(q);
    if (!matcher && (typeof q !== 'string' || q.length > MAX_SEARCH_LENGTH)) return res.status(400).json({ message: 'Recherche invalide.' });
    if (matcher) filter.$or = [{ shopName: matcher }, { shopAddress: matcher }, { name: matcher }];
  }
  const now = new Date();
  const boostStatus = req.query.boostStatus;
  if (boostStatus !== undefined) {
    if (!['all', ...MANUAL_BOOST_STATES].includes(boostStatus)) return res.status(400).json({ message: 'Statut de boost invalide.' });
    filter.$and = [manualBoostFilter('shop', boostStatus, now)];
  } else if (boostedFilter !== undefined) {
    if (boostedFilter === 'true' || boostedFilter === true) {
      filter.shopBoosted = true;
      // Add date range check for currently active boosts
      const now = new Date();
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          // Shops with no date range (always boosted)
          { $and: [{ shopBoostStartDate: null }, { shopBoostEndDate: null }] },
          // Shops where start/end are missing (legacy boosted)
          { shopBoostStartDate: { $exists: false }, shopBoostEndDate: { $exists: false } },
          // Shops where boost has started and hasn't ended
          {
            $and: [
              {
                $or: [
                  { shopBoostStartDate: null },
                  { shopBoostStartDate: { $exists: false } },
                  { shopBoostStartDate: { $lte: now } }
                ]
              },
              {
                $or: [
                  { shopBoostEndDate: null },
                  { shopBoostEndDate: { $exists: false } },
                  { shopBoostEndDate: { $gte: now } }
                ]
              }
            ]
          }
        ]
      });
    } else if (boostedFilter === 'false' || boostedFilter === false) {
      // Include shops where shopBoosted is false or field is missing (never boosted)
      filter.shopBoosted = { $ne: true };
    }
  }

  const sortOptions = {
    boosted: { shopBoosted: -1, shopBoostScore: -1, createdAt: -1, _id: -1 },
    recent: { createdAt: -1, _id: -1 },
    followers: { followersCount: -1, _id: -1 }
  };

  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.max(1, Math.min(50, Number(limit) || 12));
  const skip = (pageNumber - 1) * pageSize;

  const [items, total] = await Promise.all([
    User.find(filter)
      .select('shopName shopAddress shopLogo shopBanner name createdAt shopVerified shopBoosted shopBoostScore shopBoostStartDate shopBoostEndDate shopBoostedBy shopBoostedAt shopBoostedByName followersCount slug')
      .sort(sortOptions[sort] || sortOptions.boosted)
      .skip(skip)
      .limit(pageSize)
      .lean(),
    User.countDocuments(filter)
  ]);

  // Get product counts for shops
  const shopIds = items.map((shop) => shop._id);
  const productCounts = await Product.aggregate([
    { $match: { user: { $in: shopIds }, status: 'approved' } },
    { $group: { _id: '$user', count: { $sum: 1 } } }
  ]);
  const productCountMap = new Map(productCounts.map((entry) => [String(entry._id), entry.count]));

  // Get rating summaries
  const ratingSummaries = await ShopReview.aggregate([
    { $match: { shop: { $in: shopIds } } },
    { $group: { _id: '$shop', average: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);
  const ratingMap = new Map(
    ratingSummaries.map((summary) => [
      String(summary._id),
      {
        average: Number(summary.average?.toFixed(2) || 0),
        count: summary.count || 0
      }
    ])
  );

  const protectedIds = await protectedPaidBoostIds(BoostRequest, 'shop', shopIds);
  const enrichedItems = items.map((shop) => {
    const id = String(shop._id);
    const ratingStats = ratingMap.get(id) || { average: 0, count: 0 };
    const isCurrentlyBoosted = isShopCurrentlyBoosted(shop);
    return {
      ...shop,
      productCount: productCountMap.get(id) || 0,
      ratingAverage: ratingStats.average,
      ratingCount: ratingStats.count,
      isCurrentlyBoosted,
      manualBoostStatus: manualBoostStatus(shop, 'shop', now),
      paidBoostProtected: protectedIds.has(String(shop._id))
    };
  });

  res.json({
    items: enrichedItems,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      pages: Math.max(1, Math.ceil(total / pageSize))
    }
  });
});

export const toggleShopBoost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { shopBoostStartDate, shopBoostEndDate } = req.body;
  
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant boutique invalide.' });
  }
  
  // Check permissions
  const isAdmin = ['admin', 'founder'].includes(String(req.user.role || ''));
  const canManageBoosts = req.user.canManageBoosts === true;
  if (!isAdmin && !canManageBoosts) {
    return res.status(403).json({ message: 'Vous n\'êtes pas autorisé à gérer les boosts.' });
  }
  
  const shop = await User.findById(id);
  if (!shop || shop.accountType !== 'shop') {
    return res.status(404).json({ message: 'Boutique introuvable.' });
  }

  if (!shop.shopVerified) {
    return res.status(400).json({ message: 'Seules les boutiques vérifiées peuvent être boostées.' });
  }
  
  // Validate date range if provided
  if (shopBoostStartDate && shopBoostEndDate) {
    const start = new Date(shopBoostStartDate);
    const end = new Date(shopBoostEndDate);
    
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return res.status(400).json({ message: 'Dates de boost invalides.' });
    }
    
    if (start >= end) {
      return res.status(400).json({ message: 'La date de fin doit être postérieure à la date de début.' });
    }
    
    // Check if end date is in the past
    if (end < new Date()) {
      return res.status(400).json({ message: 'La date de fin ne peut pas être dans le passé.' });
    }
  }
  
  if (await BoostRequest.exists(paidBoostTargetFilter('shop', [shop._id]))) return res.status(409).json({ message: 'Une demande payante est en cours pour ce contenu. Gérez-la dans Demandes de boost.' });
  const explicit = Object.hasOwn(req.body, 'enabled');
  const prepared = explicit ? prepareManualBoostUpdate(shop, 'shop', req.body) : null;
  if (prepared?.error) return res.status(prepared.status).json({ message: prepared.error });
  const previousStatus = manualBoostStatus(shop, 'shop');
  const wasBoosted = shop.shopBoosted;
  if (explicit) shop.$where = { ...prepared.where, accountType: 'shop', shopVerified: true };
  shop.shopBoosted = explicit ? prepared.enabled : !shop.shopBoosted;
  const preservingActivation = explicit && prepared.enabled && ['active', 'scheduled'].includes(previousStatus);
  if (!preservingActivation) shop.shopBoostScore = shop.shopBoosted ? Date.now() : 0;
  
  // Store who boosted the shop and when
  if (shop.shopBoosted) {
    // Fetch the user who is boosting to get their name
    if (!preservingActivation) {
      const boosterUser = await User.findById(req.user.id).select('name');
      shop.shopBoostedBy = req.user.id;
      shop.shopBoostedAt = new Date();
      shop.shopBoostedByName = boosterUser?.name || 'Administrateur';
    }
    
    // Set boost date range if provided
    if (explicit) {
      shop.shopBoostStartDate = prepared.startDate;
    } else if (shopBoostStartDate) {
      shop.shopBoostStartDate = new Date(shopBoostStartDate);
    } else {
      shop.shopBoostStartDate = new Date(); // Default to now if not provided
    }
    
    if (explicit) {
      shop.shopBoostEndDate = prepared.endDate;
    } else if (shopBoostEndDate) {
      shop.shopBoostEndDate = new Date(shopBoostEndDate);
    } else {
      shop.shopBoostEndDate = null; // No end date means boost indefinitely
    }
  } else {
    // Clear boost information when unboosting
    shop.shopBoostedBy = null;
    shop.shopBoostedAt = null;
    shop.shopBoostedByName = null;
    shop.shopBoostStartDate = null;
    shop.shopBoostEndDate = null;
  }
  
  try {
    await shop.save();
  } catch (error) {
    if (explicit && ['DocumentNotFoundError', 'VersionError'].includes(error.name)) return res.status(409).json({ message: 'Ce boost a changé. Actualisez la liste.' });
    throw error;
  }
  await Promise.all([invalidateShopCache(), invalidateShopCache(shop._id), invalidateProductCache()]);
  
  // Send notification to shop owner when shop is boosted (not when unboosted)
  if (shop.shopBoosted && (!wasBoosted || (explicit && previousStatus === 'expired'))) {
    await createNotification({
      userId: shop._id,
      actorId: req.user.id,
      shopId: shop._id,
      type: 'shop_boosted',
      metadata: {
        shopName: shop.shopName || shop.name,
        boostedByName: shop.shopBoostedByName,
        boostStartDate: shop.shopBoostStartDate,
        boostEndDate: shop.shopBoostEndDate
      },
      allowSelf: true
    });
  }
  
  res.json({
    _id: shop._id,
    shopBoosted: shop.shopBoosted,
    shopBoostScore: shop.shopBoostScore,
    shopBoostedBy: shop.shopBoostedBy,
    shopBoostedAt: shop.shopBoostedAt,
    shopBoostedByName: shop.shopBoostedByName,
    shopBoostStartDate: shop.shopBoostStartDate,
    shopBoostEndDate: shop.shopBoostEndDate,
    isCurrentlyBoosted: isShopCurrentlyBoosted(shop)
  });
});

export const getShopBoostStatistics = asyncHandler(async (req, res) => {
  const isAdmin = ['admin', 'founder'].includes(String(req.user.role || ''));
  const canManageBoosts = req.user.canManageBoosts === true;
  if (!isAdmin && !canManageBoosts) {
    return res.status(403).json({ message: 'Vous n\'êtes pas autorisé à voir les statistiques de boost.' });
  }

  if (req.query.summary === '1') {
    const statusCounts = await countManualBoosts(User, { accountType: 'shop', shopVerified: true }, 'shop');
    return res.json({ statusCounts });
  }

  const [
    totalBoosted,
    totalNonBoosted,
    recentBoosts,
    topBoostedShops,
    boostedToday,
    boostedThisWeek,
    boostedThisMonth
  ] = await Promise.all([
    User.countDocuments({ accountType: 'shop', shopVerified: true, shopBoosted: true }),
    User.countDocuments({ accountType: 'shop', shopVerified: true, shopBoosted: { $ne: true } }),
    User.find({ accountType: 'shop', shopVerified: true, shopBoosted: true })
      .sort({ shopBoostScore: -1 })
      .limit(5)
      .select('shopName shopBoostScore createdAt')
      .lean(),
    User.find({ accountType: 'shop', shopVerified: true, shopBoosted: true })
      .sort({ shopBoostScore: -1 })
      .limit(10)
      .select('shopName followersCount productCount shopBoostScore')
      .lean(),
    User.countDocuments({
      accountType: 'shop',
      shopVerified: true,
      shopBoosted: true,
      shopBoostScore: { $gte: new Date().setHours(0, 0, 0, 0) }
    }),
    User.countDocuments({
      accountType: 'shop',
      shopVerified: true,
      shopBoosted: true,
      shopBoostScore: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
    }),
    User.countDocuments({
      accountType: 'shop',
      shopVerified: true,
      shopBoosted: true,
      shopBoostScore: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
    })
  ]);

  // Get product counts for top boosted shops
  const shopIds = topBoostedShops.map((shop) => shop._id);
  const productCounts = await Product.aggregate([
    { $match: { user: { $in: shopIds }, status: 'approved' } },
    { $group: { _id: '$user', count: { $sum: 1 } } }
  ]);
  const productCountMap = new Map(productCounts.map((entry) => [String(entry._id), entry.count]));

  const enrichedTopShops = topBoostedShops.map((shop) => ({
    ...shop,
    productCount: productCountMap.get(String(shop._id)) || 0
  }));

  res.json({
    totalBoosted,
    totalNonBoosted,
    totalShops: totalBoosted + totalNonBoosted,
    boostedToday,
    boostedThisWeek,
    boostedThisMonth,
    recentBoosts,
    topBoostedShops: enrichedTopShops
  });
});
