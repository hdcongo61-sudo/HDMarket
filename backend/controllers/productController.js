import { validateListingSchedule, editListingSchedule, isScheduledDraft } from '../utils/listingSchedule.js';
import { dispatchAdminEvent } from '../services/adminEventNotificationService.js';
import BoostRequest from '../models/boostRequestModel.js';
import { MANUAL_BOOST_STATES, manualBoostStatus, manualBoostFilter, countManualBoosts, prepareManualBoostUpdate, paidBoostTargetFilter, protectedPaidBoostIds } from '../utils/adminBoostStatus.js';
import { buildSearchRegex, MAX_SEARCH_LENGTH } from '../utils/searchText.js';
import { buildCatalogCategoryFilter } from '../services/catalogCategoryService.js';
import { photoRatioIndex } from '../utils/productPhotoRatios.js';
import { applyProductImageOrder, parseProductImageOrder, remapProductPhotoVariants } from '../utils/productImageOrder.js';
import asyncHandler from 'express-async-handler';
import crypto from 'crypto';
import mongoose from 'mongoose';
import Product from '../models/productModel.js';
import { recordCountedProductView } from '../services/productDailyViewService.js';
import Category from '../models/categoryModel.js';
import Comment from '../models/commentModel.js';
import Rating from '../models/ratingModel.js';
import User from '../models/userModel.js';
import Order from '../models/orderModel.js';
import Payment from '../models/paymentModel.js';
import PawaPayCheckout from '../models/pawapayCheckoutModel.js';
import { listingPriceVersion, listingPricingFingerprint, listingProductGuard, saveListingWithGuard, restoredListingStatus } from '../utils/listingPriceIntegrity.js';
import ListingFeePayment from '../models/listingFeePaymentModel.js';
import City from '../models/cityModel.js';
import ProhibitedWord from '../models/prohibitedWordModel.js';
import ProductAuditLog from '../models/productAuditLogModel.js';
import ShopAssistant from '../models/shopAssistantModel.js';
import AssistantAuditLog from '../models/assistantAuditLogModel.js';
import { initRedis, getRedisClient, isRedisReady } from '../config/redisClient.js';
import { getRuntimeConfig } from '../services/configService.js';
import { getListingCommissionRate } from '../services/listingCommissionService.js';
import { createNotification } from '../utils/notificationService.js';
import { clearProductDraft } from '../services/productDraftReminderService.js';
import { invalidateProductCache } from '../utils/cache.js';
import { assertInstallmentFeature } from '../services/installmentPaymentService.js';
import {
  uploadToCloudinary,
  getCloudinaryFolder,
  isCloudinaryConfigured
} from '../utils/cloudinaryUploader.js';
import { buildIdentifierQuery } from '../utils/idResolver.js';
import { generateProductSpecSheetPdfBuffer } from '../utils/productSpecSheetPdf.js';
import { ensureDocumentSlug, ensureModelSlugsForItems } from '../utils/slugUtils.js';
import { getRestrictionMessage, isRestricted } from '../utils/restrictionCheck.js';
import {
  isProductInstallmentActive,
  validateInstallmentConfig
} from '../utils/installmentUtils.js';
import { getBoostPriorityMaps } from '../utils/boostService.js';
import {
  getWholesaleFirstTierUnitPrice,
  getWholesaleMinTierQty,
  normalizeWholesaleTiers,
  validateWholesaleConfig
} from '../utils/wholesaleUtils.js';
import { getSellerResponseStats } from '../utils/sellerResponseStats.js';
import {
  invalidateVerifiedProductCache,
  getBlockedSellerObjectIds,
  isListingFeeSettledForProduct,
  withVerifiedPublicProductFilter
} from '../utils/publicProductVisibility.js';
import {
  getHighestProductPrice,
  normalizeProductAttributes,
  normalizeProductPhysical
} from '../utils/productAttributes.js';
import {
  buildPublicDisplayPriceExpression,
  getLowestProductPrice
} from '../utils/productDisplayPrice.js';
import {
  normalizeImageDescriptions,
  removeDescriptionsForImages
} from '../utils/imageDescriptions.js';
import {
  calculateListingFee,
  normalizeListingFeeRate,
  roundMoney
} from '../utils/listingFeeUtils.js';
import imageStudioService from '../services/imageStudioService.js';
import { markVideoAttached, resolveStagedVideo } from '../services/stagedProductVideoService.js';
import { markPhotosAttached, parseStagedKeys, resolveStagedPhotos } from '../services/stagedProductPhotoService.js';
import {
  buildFavoriteProductSnapshot,
  notifyFavoritersOfProductUpdate
} from '../services/favoriteProductUpdateService.js';
import { buildCountryDataFilter, ensureDefaultCountry, getAdminCountryFilter, resolveCountryContext } from '../services/countryService.js';
import {
  getEntityTags,
  removeAllEntityTags,
  replaceEntityTags,
  resolveTagFilter,
  validateTagSelection
} from '../services/tagService.js';

const MAX_PRODUCT_IMAGES = 3;
const MAX_PRODUCT_IMAGES_HARD_LIMIT = 20;
const SHOP_SELECT_FIELDS =
  'name phone accountType shopName shopAddress shopLogo city country shopVerified isBlocked slug followersCount createdAt freeDeliveryEnabled';
const PUBLIC_TAG_SELECT_FIELDS =
  'name slug description category type color icon visibility status priority popularityScore featured campaignStartsAt campaignEndsAt';
const CATEGORY_SELECT_FIELDS = '_id name slug parentId level isDeleted isActive';
const PRODUCT_VIEW_TODAY_KEY_TTL_SECONDS = 48 * 60 * 60;
const PRODUCT_VIEW_DEFAULT_DEDUP_MINUTES = Math.max(
  10,
  Number(process.env.PRODUCT_VIEW_DEDUP_MINUTES || 30)
);
const PRODUCT_VIEW_DEFAULT_UNIQUE_RETENTION_DAYS = Math.max(
  1,
  Number(process.env.PRODUCT_UNIQUE_VIEW_RETENTION_DAYS || 30)
);
const LOCAL_VIEW_DEDUP_CACHE_MAX = Math.max(5000, Number(process.env.PRODUCT_VIEW_LOCAL_CACHE_MAX || 20000));
const localViewDedupCache = new Map();
const localUniqueViewerCache = new Map();
const localTodayViewsCache = new Map();

const encodeProductCursor = (item) => {
  const id = String(item?._id || '').trim();
  const createdAt = new Date(item?.createdAt || 0).getTime();
  if (!id || !Number.isFinite(createdAt) || createdAt <= 0) return '';
  return Buffer.from(JSON.stringify({ createdAt, id })).toString('base64url');
};

const decodeProductCursor = (cursor) => {
  try {
    if (!cursor) return null;
    const parsed = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
    const createdAt = new Date(Number(parsed?.createdAt || 0));
    const id = String(parsed?.id || '');
    if (!Number.isFinite(createdAt.getTime()) || !mongoose.Types.ObjectId.isValid(id)) return null;
    return { createdAt, id: new mongoose.Types.ObjectId(id) };
  } catch {
    return null;
  }
};

const resolveAssistantProductAccess = async (req, permission = 'view_shop_products') => {
  const actorId = req.user?.id || req.user?._id;
  const assignment = await ShopAssistant.findOne({
    assistant: actorId,
    status: 'active'
  }).lean();
  if (!assignment) {
    const error = new Error('Aucune boutique assistant active.');
    error.statusCode = 403;
    throw error;
  }
  if (permission && !(assignment.permissions || []).includes(permission)) {
    const error = new Error(`Permission assistant manquante: ${permission}.`);
    error.statusCode = 403;
    throw error;
  }
  return {
    actorId,
    sellerId: assignment.shop,
    ownerId: assignment.owner || assignment.shop,
    permissions: assignment.permissions || [],
    assignment
  };
};

const auditAssistantProductAction = async ({ access, action, productId = '', metadata = {} }) => {
  if (!access?.sellerId || !access?.actorId) return;
  try {
    await AssistantAuditLog.create({
      shop: access.sellerId,
      actor: access.actorId,
      actorRole: 'assistant',
      action,
      targetType: 'product',
      targetId: String(productId || ''),
      metadata
    });
  } catch {
    // Non-blocking.
  }
};

const withRedis = async () => {
  if (isRedisReady()) return getRedisClient();
  return initRedis();
};

const toBoundedInteger = (value, fallback, { min = 1, max = 365 } = {}) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  const rounded = Math.round(numeric);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
};

const getRequestIp = (req = {}) => {
  const forwarded = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.ip || req.socket?.remoteAddress || '';
};

const hashViewerIdentity = (value) =>
  crypto.createHash('sha256').update(String(value || '')).digest('hex');

const getViewerFingerprint = (req = {}) => {
  const authId = req.user?.id || req.user?._id || null;
  if (authId) {
    const normalized = `user:${String(authId)}`;
    return {
      viewerKey: normalized,
      viewerHash: hashViewerIdentity(normalized)
    };
  }
  const ip = getRequestIp(req);
  const userAgent = String(req.headers?.['user-agent'] || '').slice(0, 180);
  if (!ip && !userAgent) {
    return { viewerKey: '', viewerHash: '' };
  }
  const raw = `guest:${ip}|${userAgent}`;
  return {
    viewerKey: raw,
    viewerHash: hashViewerIdentity(raw)
  };
};

const getTodayKeySuffix = () => new Date().toISOString().slice(0, 10);

const pruneLocalViewCaches = (nowTs = Date.now()) => {
  if (localViewDedupCache.size) {
    for (const [key, expiresAt] of localViewDedupCache.entries()) {
      if (Number(expiresAt || 0) <= nowTs) localViewDedupCache.delete(key);
    }
  }

  while (localViewDedupCache.size > LOCAL_VIEW_DEDUP_CACHE_MAX) {
    const oldest = localViewDedupCache.keys().next().value;
    if (!oldest) break;
    localViewDedupCache.delete(oldest);
  }
};

const getTodayViewsKey = (productId) => `prod:view:today:${String(productId)}:${getTodayKeySuffix()}`;

const getTodayViewsCount = async (productId) => {
  const key = getTodayViewsKey(productId);
  const redis = await withRedis();
  if (redis) {
    const raw = await redis.get(key);
    return Number(raw || 0);
  }
  return Number(localTodayViewsCache.get(key) || 0);
};

const registerProductViewCount = async ({ productId, req }) => {
  const viewer = getViewerFingerprint(req);
  if (!viewer.viewerHash) {
    return { counted: false, uniqueCounted: false, todayViewsCount: await getTodayViewsCount(productId) };
  }

  const [dedupMinutesRaw, uniqueRetentionRaw] = await Promise.all([
    getRuntimeConfig('product_view_dedup_minutes', { fallback: PRODUCT_VIEW_DEFAULT_DEDUP_MINUTES }),
    getRuntimeConfig('product_unique_view_retention_days', {
      fallback: PRODUCT_VIEW_DEFAULT_UNIQUE_RETENTION_DAYS
    })
  ]);

  const dedupMinutes = toBoundedInteger(dedupMinutesRaw, PRODUCT_VIEW_DEFAULT_DEDUP_MINUTES, {
    min: 1,
    max: 240
  });
  const uniqueRetentionDays = toBoundedInteger(
    uniqueRetentionRaw,
    PRODUCT_VIEW_DEFAULT_UNIQUE_RETENTION_DAYS,
    { min: 1, max: 365 }
  );

  const dedupSeconds = dedupMinutes * 60;
  const uniqueRetentionSeconds = uniqueRetentionDays * 24 * 60 * 60;
  const dedupKey = `prod:view:${String(productId)}:${viewer.viewerHash}`;
  const uniqueSetKey = `prod:view:unique:${String(productId)}`;
  const todayKey = getTodayViewsKey(productId);

  const redis = await withRedis();
  let counted = false;
  let uniqueCounted = false;
  let todayViewsCount = 0;

  if (redis) {
    try {
      const inserted = await redis.set(dedupKey, '1', { EX: dedupSeconds, NX: true });
      if (inserted !== 'OK') {
        return { counted: false, uniqueCounted: false, todayViewsCount: await getTodayViewsCount(productId) };
      }
      counted = true;
      const uniqueAdded = await redis.sAdd(uniqueSetKey, viewer.viewerHash);
      uniqueCounted = Number(uniqueAdded || 0) === 1;
      if (uniqueCounted) {
        await redis.expire(uniqueSetKey, uniqueRetentionSeconds);
      }
      todayViewsCount = Number(await redis.incr(todayKey));
      await redis.expire(todayKey, PRODUCT_VIEW_TODAY_KEY_TTL_SECONDS);
      return { counted, uniqueCounted, todayViewsCount };
    } catch {
      counted = false;
      uniqueCounted = false;
      todayViewsCount = 0;
    }
  }

  const nowTs = Date.now();
  pruneLocalViewCaches(nowTs);
  const existingExpiresAt = Number(localViewDedupCache.get(dedupKey) || 0);
  if (existingExpiresAt > nowTs) {
    return { counted: false, uniqueCounted: false, todayViewsCount: await getTodayViewsCount(productId) };
  }

  counted = true;
  localViewDedupCache.set(dedupKey, nowTs + dedupSeconds * 1000);

  const productUniqueSet = localUniqueViewerCache.get(String(productId)) || new Set();
  uniqueCounted = !productUniqueSet.has(viewer.viewerHash);
  if (uniqueCounted) {
    productUniqueSet.add(viewer.viewerHash);
    localUniqueViewerCache.set(String(productId), productUniqueSet);
  }

  const currentToday = Number(localTodayViewsCache.get(todayKey) || 0);
  todayViewsCount = currentToday + 1;
  localTodayViewsCache.set(todayKey, todayViewsCount);

  return { counted, uniqueCounted, todayViewsCount };
};

const isTruthyQueryValue = (value) =>
  value === true || value === 'true' || value === 1 || value === '1';

const normalizeCategoryText = (value = '') => String(value || '').trim();

// Categories are admin-managed free text, not a fixed enum, so perishable
// products are detected by keyword rather than an exact category id — works
// regardless of exactly how the admin named/spelled the category.
const PERISHABLE_CATEGORY_KEYWORDS = [
  'food', 'alimentation', 'alimentaire', 'perissable', 'denree', 'nourriture'
];
const stripAccents = (value = '') =>
  String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
const isPerishableCategorySelection = ({ legacyCategoryName = '', legacySubcategoryName = '' } = {}) => {
  const haystack = stripAccents(`${legacyCategoryName} ${legacySubcategoryName}`);
  return PERISHABLE_CATEGORY_KEYWORDS.some((keyword) => haystack.includes(keyword));
};
const normalizeBoolean = (value, fallback = false) => {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  const text = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
};

const normalizeLimitNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.floor(parsed));
};

const resolveMaxProductImages = async () => {
  const configured = normalizeLimitNumber(
    await getRuntimeConfig('max_image_upload', { fallback: MAX_PRODUCT_IMAGES }),
    MAX_PRODUCT_IMAGES
  );
  return Math.min(MAX_PRODUCT_IMAGES_HARD_LIMIT, Math.max(1, configured));
};

const canBypassCommerceLimits = (user = {}) =>
  ['admin', 'founder'].includes(String(user?.role || '').trim().toLowerCase());

const resolveWarrantyConfig = ({ warrantyEnabled, warrantyPeriodValue, warrantyPeriodUnit, current = {} }) => {
  const enabled = normalizeBoolean(warrantyEnabled, Boolean(current.warrantyEnabled));
  const unit = ['days', 'months', 'years'].includes(String(warrantyPeriodUnit || current.warrantyPeriodUnit || 'months'))
    ? String(warrantyPeriodUnit || current.warrantyPeriodUnit || 'months')
    : 'months';

  if (!enabled) {
    return {
      valid: true,
      warrantyEnabled: false,
      warrantyPeriodValue: null,
      warrantyPeriodUnit: unit
    };
  }

  const parsedPeriod = Number(warrantyPeriodValue ?? current.warrantyPeriodValue);
  if (!Number.isInteger(parsedPeriod) || parsedPeriod < 1 || parsedPeriod > 120) {
    return {
      valid: false,
      message: 'La période de garantie doit être comprise entre 1 et 120.'
    };
  }

  return {
    valid: true,
    warrantyEnabled: true,
    warrantyPeriodValue: parsedPeriod,
    warrantyPeriodUnit: unit
  };
};

const getActiveCityNames = async () => {
  const docs = await City.find({ isActive: true }).select('name').sort({ name: 1 }).lean();
  return docs.map((item) => String(item.name || '').trim()).filter(Boolean);
};

const resolveCategorySelection = async ({
  category,
  categoryId,
  subcategoryId,
  fallbackCategoryName = '',
  fallbackSubcategoryName = ''
}) => {
  const normalizedCategory = normalizeCategoryText(category);
  const normalizedCategoryId = mongoose.isValidObjectId(categoryId) ? categoryId : null;
  const normalizedSubcategoryId = mongoose.isValidObjectId(subcategoryId) ? subcategoryId : null;

  if (normalizedSubcategoryId) {
    const subcategory = await Category.findById(normalizedSubcategoryId)
      .select(CATEGORY_SELECT_FIELDS)
      .lean();
    if (!subcategory || subcategory.isDeleted || !subcategory.isActive || subcategory.level !== 1) {
      return { valid: false, message: 'Sous-catégorie invalide ou inactive.' };
    }
    const parent = await Category.findById(subcategory.parentId)
      .select(CATEGORY_SELECT_FIELDS)
      .lean();
    if (!parent || parent.isDeleted || !parent.isActive || parent.level !== 0) {
      return { valid: false, message: 'Catégorie parent invalide ou inactive.' };
    }
    return {
      valid: true,
      categoryId: parent._id,
      subcategoryId: subcategory._id,
      category: subcategory.slug || normalizedCategory || subcategory.name,
      legacyCategoryName: fallbackCategoryName || parent.name || '',
      legacySubcategoryName: fallbackSubcategoryName || subcategory.name || ''
    };
  }

  if (normalizedCategoryId) {
    const categoryNode = await Category.findById(normalizedCategoryId)
      .select(CATEGORY_SELECT_FIELDS)
      .lean();
    if (!categoryNode || categoryNode.isDeleted || !categoryNode.isActive) {
      return { valid: false, message: 'Catégorie invalide ou inactive.' };
    }

    if (categoryNode.level === 1) {
      const parent = await Category.findById(categoryNode.parentId)
        .select(CATEGORY_SELECT_FIELDS)
        .lean();
      if (!parent || parent.isDeleted || !parent.isActive || parent.level !== 0) {
        return { valid: false, message: 'Catégorie parent invalide ou inactive.' };
      }
      return {
        valid: true,
        categoryId: parent._id,
        subcategoryId: categoryNode._id,
        category: categoryNode.slug || normalizedCategory || categoryNode.name,
        legacyCategoryName: fallbackCategoryName || parent.name || '',
        legacySubcategoryName: fallbackSubcategoryName || categoryNode.name || ''
      };
    }

    return {
      valid: true,
      categoryId: categoryNode._id,
      subcategoryId: null,
      category: categoryNode.slug || normalizedCategory || categoryNode.name,
      legacyCategoryName: fallbackCategoryName || categoryNode.name || '',
      legacySubcategoryName: fallbackSubcategoryName || ''
    };
  }

  if (!normalizedCategory) {
    return {
      valid: true,
      categoryId: null,
      subcategoryId: null,
      category: '',
      legacyCategoryName: fallbackCategoryName || '',
      legacySubcategoryName: fallbackSubcategoryName || ''
    };
  }

  const matcher = new RegExp(`^${normalizedCategory.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  const matchedSubcategory = await Category.findOne({
    level: 1,
    isDeleted: false,
    isActive: true,
    $or: [{ slug: matcher }, { name: matcher }]
  })
    .select(CATEGORY_SELECT_FIELDS)
    .lean();

  if (matchedSubcategory) {
    const parent = await Category.findById(matchedSubcategory.parentId)
      .select(CATEGORY_SELECT_FIELDS)
      .lean();
    if (parent && !parent.isDeleted && parent.isActive) {
      return {
        valid: true,
        categoryId: parent._id,
        subcategoryId: matchedSubcategory._id,
        category: matchedSubcategory.slug || normalizedCategory,
        legacyCategoryName: fallbackCategoryName || parent.name || '',
        legacySubcategoryName: fallbackSubcategoryName || matchedSubcategory.name || ''
      };
    }
  }

  const matchedCategory = await Category.findOne({
    level: 0,
    isDeleted: false,
    isActive: true,
    $or: [{ slug: matcher }, { name: matcher }]
  })
    .select(CATEGORY_SELECT_FIELDS)
    .lean();

  if (matchedCategory) {
    return {
      valid: true,
      categoryId: matchedCategory._id,
      subcategoryId: null,
      category: matchedCategory.slug || normalizedCategory,
      legacyCategoryName: fallbackCategoryName || matchedCategory.name || normalizedCategory,
      legacySubcategoryName: fallbackSubcategoryName || ''
    };
  }

  return {
    valid: true,
    categoryId: null,
    subcategoryId: null,
    category: normalizedCategory,
    legacyCategoryName: fallbackCategoryName || normalizedCategory,
    legacySubcategoryName: fallbackSubcategoryName || ''
  };
};

const withCategoryCompatibility = (input) => {
  if (!input) return input;
  const base = typeof input.toObject === 'function' ? input.toObject() : { ...input };
  const categoryName = normalizeCategoryText(base.legacyCategoryName || base.category || '');
  const subcategoryName = normalizeCategoryText(base.legacySubcategoryName || '');
  const isLegacyCategory = !base.categoryId && !base.subcategoryId;
  const wholesaleTiers = normalizeWholesaleTiers(base.wholesaleTiers);
  const wholesaleEnabled = Boolean(base.wholesaleEnabled) && wholesaleTiers.length > 0;
  const displayPrice = getLowestProductPrice({
    productAttributes: base.attributes,
    discount: base.discount,
    basePrice: base.price
  });
  return {
    ...base,
    attributes: normalizeProductAttributes(base.attributes),
    physical: normalizeProductPhysical(base.physical),
    displayPrice,
    categoryName,
    subcategoryName,
    isLegacyCategory,
    wholesaleEnabled,
    wholesaleTiers,
    quotationEnabled: base.quotationEnabled !== false,
    wholesaleMinQty: wholesaleEnabled ? getWholesaleMinTierQty({ wholesaleTiers }) : null,
    wholesaleFirstUnitPrice: wholesaleEnabled
      ? getWholesaleFirstTierUnitPrice({ wholesaleTiers })
      : null
  };
};

const getTodayRange = () => {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return { start, end };
};

const isWithinDateRange = (startDate, endDate, now = new Date()) => {
  const nowTime = now.getTime();
  const startTime = startDate ? new Date(startDate).getTime() : null;
  const endTime = endDate ? new Date(endDate).getTime() : null;
  if (startTime && Number.isFinite(startTime) && startTime > nowTime) return false;
  if (endTime && Number.isFinite(endTime) && endTime < nowTime) return false;
  return true;
};

const getLegacyBoostPriority = (item, now = new Date()) => {
  if (item?.boosted && isWithinDateRange(item?.boostStartDate, item?.boostEndDate, now)) return 1;
  const shop = item?.user;
  if (shop?.shopBoosted && isWithinDateRange(shop?.shopBoostStartDate, shop?.shopBoostEndDate, now)) return 2;
  return 4;
};

const ensureProductSlug = async (productDoc) => {
  if (!productDoc) return null;
  if (productDoc.slug) return productDoc;
  await ensureDocumentSlug({ document: productDoc, sourceValue: productDoc.title });
  return productDoc;
};

const logProductAction = async ({ productId, action, performedBy, details = {} }) => {
  try {
    if (!productId || !performedBy || !action) return;
    await ProductAuditLog.create({
      product: productId,
      action,
      performedBy,
      details
    });
  } catch (err) {
    console.error('Product audit log error:', err);
  }
};

const isVideoFile = (mimetype) => String(mimetype || '').split(';')[0].trim().toLowerCase().startsWith('video/');
const isPdfFile = (mimetype) => typeof mimetype === 'string' && mimetype === 'application/pdf';
const isVideoMutedRequest = (body) => body?.videoMuted === true || body?.videoMuted === 'true';

const getProductMediaFolder = (resourceType) => {
  if (resourceType === 'video') return getCloudinaryFolder(['products', 'videos']);
  if (resourceType === 'pdf') return getCloudinaryFolder(['products', 'documents']);
  return getCloudinaryFolder(['products', 'images']);
};

const uploadProductMedia = async (file, { stripAudio = false, photos } = {}) => {
  const resourceType = isVideoFile(file.mimetype) ? 'video' : 'image';
  const folder = getProductMediaFolder(resourceType === 'video' ? 'video' : 'image');
  const muteVideo = resourceType === 'video' && stripAudio;
  const uploaded = await uploadToCloudinary({
    buffer: file.buffer,
    resourceType,
    folder,
    options:
      resourceType === 'image'
        ? {
            transformation: [
              // Incoming transformations affect the saved original, including replacement photos.
              { width: 1600, height: 1600, crop: 'limit' },
              { quality: 'auto:good', fetch_format: 'auto', flags: 'progressive' }
            ]
          }
        : {
            quality: 'auto:eco',
            // audio_codec: 'none' removes the audio track; generate the muted
            // derivative eagerly so the stored URL is ready to serve.
            ...(muteVideo
              ? { eager: [{ audio_codec: 'none', quality: 'auto:eco' }], eager_async: false }
              : {})
          }
  });
  if (resourceType === 'image') photos?.record(uploaded);
  if (muteVideo) {
    const eagerUrl = uploaded.eager?.[0]?.secure_url || uploaded.eager?.[0]?.url;
    if (eagerUrl) return eagerUrl;
  }
  return uploaded.secure_url || uploaded.url;
};

// Stores the actual PDF (resource_type 'raw', the correct Cloudinary type
// for non-image files) so buyers get a real, downloadable, multi-page
// document — this used to upload as an 'image' resource with page:1, which
// silently flattened every PDF to a single-page JPG screenshot.
const uploadProductPdfFile = async (file) => {
  const folder = getProductMediaFolder('pdf');
  const uploaded = await uploadToCloudinary({
    buffer: file.buffer,
    resourceType: 'raw',
    folder,
    options: { format: 'pdf' }
  });
  return uploaded.secure_url || uploaded.url;
};

const getUploadedFiles = (files, fieldName) => {
  if (!files) return [];
  if (fieldName && Array.isArray(files[fieldName])) return files[fieldName];
  if (!fieldName && Array.isArray(files)) return files;
  return [];
};

const getMutationRequestId = (req = {}) =>
  String(req.headers?.['idempotency-key'] || req.headers?.['x-idempotency-key'] || '')
    .trim()
    .slice(0, 160);

const detectProhibitedWords = async (title = '', description = '') => {
  const combined = `${title || ''} ${description || ''}`.toLowerCase();
  if (!combined.trim()) return [];
  const words = await ProhibitedWord.find().lean();
  const matches = new Set();
  words.forEach((entry) => {
    const candidate = (entry?.word || '').toLowerCase().trim();
    if (!candidate) return;
    if (combined.includes(candidate)) {
      matches.add(candidate);
    }
  });
  return Array.from(matches);
};

const resolveDeliveryConfig = ({
  deliveryAvailable,
  pickupAvailable,
  deliveryFee,
  deliveryFeeEnabled,
  current = {}
}) => {
  const nextDeliveryAvailable = normalizeBoolean(
    deliveryAvailable,
    current.deliveryAvailable !== false
  );
  const nextPickupAvailable = normalizeBoolean(pickupAvailable, current.pickupAvailable !== false);

  if (!nextDeliveryAvailable && !nextPickupAvailable) {
    return { valid: false, message: 'Activez au moins un mode: retrait ou livraison.' };
  }

  const nextFeeEnabled = normalizeBoolean(
    deliveryFeeEnabled,
    current.deliveryFeeEnabled !== false
  );
  let nextFee = Number.isFinite(Number(deliveryFee)) ? Number(deliveryFee) : Number(current.deliveryFee || 0);
  nextFee = Math.max(0, nextFee);

  // Pickup-only products cannot carry delivery fees.
  if (!nextDeliveryAvailable) {
    return {
      valid: true,
      normalized: {
        deliveryAvailable: false,
        pickupAvailable: nextPickupAvailable,
        deliveryFeeEnabled: false,
        deliveryFee: 0
      }
    };
  }

  return {
    valid: true,
    normalized: {
      deliveryAvailable: true,
      pickupAvailable: nextPickupAvailable,
      deliveryFeeEnabled: nextFeeEnabled,
      deliveryFee: nextFeeEnabled ? nextFee : 0
    }
  };
};

const getBlockedSellerIdsSet = async () => new Set((await getBlockedSellerObjectIds()).map(String));

const applyBlockedUsersToFilter = (baseFilter = {}, blockedSet) => {
  if (!blockedSet.size) return baseFilter;
  const filterCopy = { ...baseFilter };
  const existingUserFilter = filterCopy.user || {};
  const hasUserConditions = Object.keys(existingUserFilter).length > 0;

  if (!hasUserConditions) {
    filterCopy.user = { $nin: Array.from(blockedSet) };
    return filterCopy;
  }

  if (existingUserFilter.$nin) {
    filterCopy.user = {
      ...existingUserFilter,
      $nin: Array.from(new Set([...existingUserFilter.$nin, ...Array.from(blockedSet)]))
    };
  } else if (existingUserFilter.$in) {
    const allowed = existingUserFilter.$in.filter((value) => !blockedSet.has(String(value)));
    filterCopy.user = { ...existingUserFilter, $in: allowed };
  } else {
    filterCopy.user = {
      ...existingUserFilter,
      $nin: Array.from(blockedSet)
    };
  }

  return filterCopy;
};

// Accepts a Facebook or TikTok video link. Returns the normalized URL, '' when
// empty (clears the field), or null when the URL is present but unsupported.
const SOCIAL_VIDEO_HOSTS = /(^|\.)(facebook\.com|fb\.watch|fb\.com|tiktok\.com)$/i;
const TIKTOK_SHORT_HOSTS = /(^|\.)(vm|vt)\.tiktok\.com$/i;

// Follow a TikTok short link (vm./vt.tiktok.com) to its canonical
// /@user/video/<id> form so the video can be embedded inline rather than just
// linked out. Falls back to the original link on any failure.
const resolveTikTokShortLink = async (url) => {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(url, { method: 'GET', redirect: 'follow', signal: controller.signal });
    clearTimeout(timer);
    const finalUrl = res?.url ? new URL(res.url) : null;
    if (
      finalUrl &&
      /(^|\.)tiktok\.com$/i.test(finalUrl.hostname) &&
      /\/video\/\d+/.test(finalUrl.pathname)
    ) {
      return `${finalUrl.origin}${finalUrl.pathname}`;
    }
  } catch {
    // Ignore network/timeout errors and keep the original short link.
  }
  return url;
};

const normalizeSocialVideoUrl = async (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null;
  if (!SOCIAL_VIDEO_HOSTS.test(parsed.hostname)) return null;
  if (TIKTOK_SHORT_HOSTS.test(parsed.hostname)) {
    return resolveTikTokShortLink(parsed.toString());
  }
  return parsed.toString();
};

const TRUSTED_IMAGE_HOSTS = /(^|\.)cloudinary\.com$/i;

// Best-effort fetch of an already-uploaded product image so the generated
// spec sheet can embed it. Only ever called with Cloudinary URLs this same
// server produced (never a client-supplied arbitrary URL) — the host check
// is defense in depth against that assumption being wrong someday.
const fetchTrustedImageBuffer = async (url) => {
  try {
    const parsed = new URL(String(url || ''));
    if (!TRUSTED_IMAGE_HOSTS.test(parsed.hostname)) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(parsed.toString(), { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return null;
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  } catch {
    return null;
  }
};

// Builds the "fiche produit" PDF directly from the form fields the seller
// already filled in — no external tool, no upload step. Intentionally
// stateless: doesn't touch Product or Cloudinary, just hands the generated
// buffer back so the client can treat it exactly like a manually-picked
// file (it gets uploaded for real only when the product itself is saved).
export const generateProductSpecSheet = asyncHandler(async (req, res) => {
  if (req.user?.accountType !== 'shop') {
    return res.status(403).json({ message: 'La génération de fiche produit est réservée aux boutiques.' });
  }

  const title = String(req.body?.title || '').trim();
  const price = Number(req.body?.price || 0);
  if (!title || !Number.isFinite(price) || price <= 0) {
    return res.status(400).json({ message: 'Ajoutez au moins un titre et un prix avant de générer la fiche.' });
  }

  let attributes = [];
  try {
    const parsed = JSON.parse(String(req.body?.attributes || '[]'));
    if (Array.isArray(parsed)) attributes = parsed;
  } catch {
    attributes = [];
  }

  const imageFile = getUploadedFiles(req.files, 'image')[0];
  let imageBuffer = imageFile?.buffer || null;
  if (!imageBuffer && req.body?.existingImageUrl) {
    imageBuffer = await fetchTrustedImageBuffer(req.body.existingImageUrl);
  }

  const seller = await User.findById(req.user.id).select('name shopName city phone').lean();

  const buffer = await generateProductSpecSheetPdfBuffer({
    title,
    description: req.body?.description,
    price,
    discount: req.body?.discount,
    category: req.body?.category,
    brand: req.body?.brand,
    condition: req.body?.condition,
    attributes,
    imageBuffer,
    sellerName: seller?.shopName || seller?.name,
    sellerCity: seller?.city,
    sellerPhone: seller?.phone
  });

  const filenamePart = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'produit';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="fiche-${filenamePart}.pdf"`);
  res.setHeader('Content-Length', buffer.length);
  res.send(buffer);
});

export const createProduct = asyncHandler(async (req, res) => {
  const {
    title,
    description,
    brand,
    tagIds,
    aiTagIds,
    price,
    category,
    categoryId,
    subcategoryId,
    discount,
    onlineExclusive,
    condition,
    installmentEnabled,
    installmentMinAmount,
    installmentDuration,
    installmentStartDate,
    installmentEndDate,
    installmentLatePenaltyRate,
    installmentMaxMissedPayments,
    installmentRequireGuarantor,
    wholesaleEnabled,
    wholesaleTiers,
    quotationEnabled,
    warrantyEnabled,
    warrantyPeriodValue,
    warrantyPeriodUnit,
    deliveryAvailable,
    pickupAvailable,
    deliveryFee,
    deliveryFeeEnabled,
    attributes,
    physical,
    socialVideoUrl,
    imageDescriptions,
    perishableStartDate,
    perishableEndDate
  } = req.body;
  if (!title || !description || !price)
    return res.status(400).json({ message: 'Missing fields' });

  const normalizedSocialVideoUrl = await normalizeSocialVideoUrl(socialVideoUrl);
  if (normalizedSocialVideoUrl === null) {
    return res.status(400).json({ message: 'Lien vidéo invalide. Utilisez un lien Facebook ou TikTok.' });
  }
  const validatedTagIds = await validateTagSelection(tagIds, { publicOnly: true });
  const validatedAiTagIds = await validateTagSelection(aiTagIds, {
    publicOnly: true,
    enforceManualLimit: false
  });

  const creationRequestId = req.body.creationRequestId || getMutationRequestId(req);
  if (creationRequestId) {
    const existingForRequest = await Product.findOne({
      user: req.user.id,
      creationRequestId
    });
    if (existingForRequest) {
      void dispatchAdminEvent('listing-created', existingForRequest._id);
      return res.status(200).json({
        ...withCategoryCompatibility(existingForRequest),
        alreadyCreated: true
      });
    }
  }

  const prohibitedMatches = await detectProhibitedWords(title, description);
  if (prohibitedMatches.length) {
    return res.status(400).json({
      message: `Votre annonce contient des mots interdits (${prohibitedMatches.join(
        ', '
      )}). Veuillez les retirer avant de publier.`
    });
  }

  const priceValue = Number(price);
  if (Number.isNaN(priceValue)) {
    return res.status(400).json({ message: 'Invalid price value' });
  }

  let discountValue = discount !== undefined && discount !== null ? Number(discount) : 0;
  if (Number.isNaN(discountValue) || discountValue < 0 || discountValue >= 100) {
    return res.status(400).json({ message: 'Discount must be between 0 and 100' });
  }

  let finalPrice = priceValue;
  let priceBeforeDiscount;

  if (discountValue > 0) {
    priceBeforeDiscount = priceValue;
    finalPrice = Number((priceValue * (1 - discountValue / 100)).toFixed(2));
  }
  const normalizedAttributes = normalizeProductAttributes(attributes);
  const highestListingPrice = getHighestProductPrice({
    productAttributes: normalizedAttributes,
    basePrice: finalPrice
  });
  const resolvedCondition = (condition || 'new').toString().toLowerCase();
  const safeCondition = resolvedCondition === 'new' ? 'new' : 'used';
  const seller =
    (await User.findById(req.user.id).select('city country countryId shopVerified accountType restrictions')) || null;
  if (!seller) {
    return res.status(404).json({ message: 'Utilisateur introuvable' });
  }
  const ownerCity = seller.city || 'Brazzaville';
  const ownerCountry = seller.country || 'République du Congo';
  const ownerCountryRecord = seller.countryId
    ? await resolveCountryContext({ resourceCountryId: seller.countryId, user: req.user })
    : { country: await ensureDefaultCountry() };
  const ownerCountryId = ownerCountryRecord.countryId || ownerCountryRecord.country?._id;
  const listingFeeRate = (await getListingCommissionRate(ownerCountryId)) / 100;
  const initialListingFee = calculateListingFee({ price: highestListingPrice, rate: listingFeeRate, paid: 0 });
  const ownerCurrency = ownerCountryRecord.currency?.code || ownerCountryRecord.country?.currency?.code || 'XAF';
  const isShop = seller.accountType === 'shop';
  const isVerifiedShop = isShop && Boolean(seller.shopVerified);
  if (normalizeBoolean(onlineExclusive, false) && !isShop) {
    return res.status(403).json({ message: 'Seules les boutiques peuvent déclarer une exclusivité HDMarket.' });
  }

  if (!canBypassCommerceLimits(req.user)) {
    const sellingEnabled = normalizeBoolean(
      await getRuntimeConfig('enable_selling', { fallback: true }),
      true
    );
    if (!sellingEnabled) {
      return res.status(403).json({
        message: 'La publication de nouvelles annonces est temporairement désactivée.'
      });
    }

    const limitKey = isShop ? 'seller_max_product_limit' : 'user_max_product_limit';
    const fallbackLimit = isShop ? 200 : 20;
    const productLimit = normalizeLimitNumber(
      await getRuntimeConfig(limitKey, { fallback: fallbackLimit }),
      fallbackLimit
    );
    const currentProductCount = await Product.countDocuments({ user: req.user.id });
    if (currentProductCount >= productLimit) {
      return res.status(403).json({
        message: isShop
          ? `Limite atteinte: votre boutique peut publier jusqu’à ${productLimit} produit(s).`
          : `Limite atteinte: votre compte peut publier jusqu’à ${productLimit} produit(s).`
      });
    }
  }

  const installmentConfig = validateInstallmentConfig({
    installmentEnabled,
    installmentMinAmount,
    installmentDuration,
    installmentStartDate,
    installmentEndDate,
    installmentLatePenaltyRate,
    installmentMaxMissedPayments,
    installmentRequireGuarantor,
    price: highestListingPrice,
    isShop
  });
  if (!installmentConfig.valid) {
    return res.status(400).json({ message: installmentConfig.message });
  }
  if (installmentConfig.normalized.installmentEnabled) {
    await assertInstallmentFeature(req.user, ownerCountryId);
  }
  const hasWholesalePayload = wholesaleEnabled !== undefined || wholesaleTiers !== undefined;
  const requestedWholesaleEnabled = normalizeBoolean(wholesaleEnabled, false);
  const requestedWholesaleTiers = normalizeWholesaleTiers(wholesaleTiers);
  if (
    hasWholesalePayload &&
    !isShop &&
    (requestedWholesaleEnabled || requestedWholesaleTiers.length > 0)
  ) {
    return res.status(403).json({
      message: 'Seules les boutiques peuvent activer la vente en gros.'
    });
  }
  const wholesaleConfig = validateWholesaleConfig({
    wholesaleEnabled: hasWholesalePayload ? requestedWholesaleEnabled : false,
    wholesaleTiers: hasWholesalePayload ? requestedWholesaleTiers : [],
    minQtyFloor: 2,
    maxTiers: 10
  });
  if (!wholesaleConfig.valid) {
    return res.status(400).json({ message: wholesaleConfig.message });
  }
  const deliveryConfig = resolveDeliveryConfig({
    deliveryAvailable,
    pickupAvailable,
    deliveryFee,
    deliveryFeeEnabled,
    current: {}
  });
  if (!deliveryConfig.valid) {
    return res.status(400).json({ message: deliveryConfig.message });
  }
  const warrantyConfig = resolveWarrantyConfig({
    warrantyEnabled,
    warrantyPeriodValue,
    warrantyPeriodUnit,
    current: {}
  });
  if (!warrantyConfig.valid) {
    return res.status(400).json({ message: warrantyConfig.message });
  }
  const normalizedPhysical = normalizeProductPhysical(physical);

  const categorySelection = await resolveCategorySelection({
    category,
    categoryId,
    subcategoryId
  });
  if (!categorySelection.valid) {
    return res.status(400).json({ message: categorySelection.message });
  }
  if (!categorySelection.category || (!categorySelection.categoryId && !categorySelection.subcategoryId)) {
    return res.status(400).json({ message: 'Catégorie invalide.' });
  }

  const isPerishable = isPerishableCategorySelection(categorySelection);
  let resolvedPerishableStartDate = null;
  let resolvedPerishableEndDate = null;
  if (isPerishable) {
    resolvedPerishableStartDate = new Date(perishableStartDate);
    resolvedPerishableEndDate = new Date(perishableEndDate);
    if (Number.isNaN(resolvedPerishableStartDate.getTime()) || Number.isNaN(resolvedPerishableEndDate.getTime())) {
      return res.status(400).json({
        message: 'Une date de début et une date de péremption sont requises pour cette catégorie (denrée périssable).'
      });
    }
    if (resolvedPerishableEndDate <= resolvedPerishableStartDate) {
      return res.status(400).json({ message: 'La date de péremption doit être postérieure à la date de début.' });
    }
  }

  const imageFiles = getUploadedFiles(req.files, 'images');
  const videoFiles = getUploadedFiles(req.files, 'video');
  const stagedVideoKey = req.body.stagedVideoKey;
  if (stagedVideoKey && videoFiles.length) return res.status(400).json({ message: 'Choisissez un seul mode d’envoi de la vidéo.' });
  let stagedVideoRecord = null;
  const pdfFiles = getUploadedFiles(req.files, 'pdf');
  const stagedKeys = parseStagedKeys(req.body.stagedImageKeys);
  if (imageFiles.length && stagedKeys.length) return res.status(400).json({ message: 'Choisissez un seul mode d’envoi des photos.' });
  const imageCount = imageFiles.length + stagedKeys.length;
  const scheduledPublishAt = validateListingSchedule(req.body.scheduledPublishAt,{perishableEndDate:resolvedPerishableEndDate});
  let stagedRecords = [];

  if (isRestricted(seller, 'canUploadImages') && (imageCount || stagedVideoKey || videoFiles.length || pdfFiles.length)) {
    return res.status(403).json({
      message: getRestrictionMessage('canUploadImages'),
      restrictionType: 'canUploadImages'
    });
  }

  const maxProductImages = await resolveMaxProductImages();
  if (imageCount > maxProductImages) {
    return res.status(400).json({
      message: `Vous pouvez télécharger jusqu'à ${maxProductImages} photos par annonce.`
    });
  }

  if (!imageCount) {
    return res.status(400).json({ message: 'Ajoutez au moins une photo avant de publier le produit.' });
  }

  if (videoFiles.length > 1) {
    return res.status(400).json({
      message: 'Vous ne pouvez importer qu’une seule vidéo par annonce.'
    });
  }

  if (pdfFiles.length > 1) {
    return res.status(400).json({
      message: 'Vous ne pouvez importer qu’un seul document PDF par annonce.'
    });
  }

  if ((stagedVideoKey || videoFiles.length) && !isVerifiedShop) {
    return res.status(403).json({
      message: 'Seules les boutiques certifiées peuvent ajouter une vidéo produit.'
    });
  }

  if (pdfFiles.length && !isShop) {
    return res.status(403).json({
      message: 'Seules les boutiques peuvent ajouter un document PDF.'
    });
  }

  if (!isCloudinaryConfigured() && (imageFiles.length || videoFiles.length || pdfFiles.length)) {
    return res
      .status(503)
      .json({ message: 'Cloudinary n’est pas configuré. Définissez CLOUDINARY_* pour publier des médias.' });
  }

  const photos = photoRatioIndex();
  let images = [];
  try {
    if (stagedKeys.length) {
      stagedRecords = await resolveStagedPhotos({ userId: req.user.id, countryId: ownerCountryId, keys: stagedKeys, photos });
      images = stagedRecords.map(record => record.url);
    } else if (imageFiles.length) {
      images = await Promise.all(imageFiles.map(file => uploadProductMedia(file, { photos })));
    }
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
    console.error('Erreur upload images produit', error);
    return res.status(500).json({ message: 'Erreur lors de l’upload des images.' });
  }

  let videoUrl;
  if (stagedVideoKey) {
    try {
      stagedVideoRecord = await resolveStagedVideo({ userId: req.user.id, countryId: ownerCountryId, key: stagedVideoKey, muted: isVideoMutedRequest(req.body) });
      videoUrl = stagedVideoRecord.url;
    } catch (error) {
      if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
      throw error;
    }
  } else if (videoFiles.length) {
    const [videoFile] = videoFiles;
    if (!isVideoFile(videoFile.mimetype)) {
      return res.status(400).json({ message: 'Le fichier doit être une vidéo valide.' });
    }
    try {
      videoUrl = await uploadProductMedia(videoFile, { stripAudio: isVideoMutedRequest(req.body) });
    } catch (error) {
      console.error('Erreur upload vidéo produit', error);
      return res.status(500).json({ message: 'Erreur lors de l’upload de la vidéo.' });
    }
  }

  let pdfUrl;
  if (pdfFiles.length) {
    const [pdfFile] = pdfFiles;
    if (!isPdfFile(pdfFile.mimetype)) {
      return res.status(400).json({ message: 'Le fichier doit être un PDF valide.' });
    }
    try {
      pdfUrl = await uploadProductPdfFile(pdfFile);
    } catch (error) {
      console.error('Erreur upload PDF produit', error);
      return res.status(500).json({ message: 'Erreur lors de l’upload du PDF.' });
    }
  }

  let product;
  try {
    let newImageStudioMetadata = [];
    try {
      const parsed = JSON.parse(String(req.body?.newImageStudioMetadata || '[]'));
      newImageStudioMetadata = Array.isArray(parsed) ? parsed : [];
    } catch {
      newImageStudioMetadata = [];
    }
    product = await Product.create({
      title,
      description,
      brand: String(brand || '').trim(),
      tags: Array.from(new Set([...validatedTagIds, ...validatedAiTagIds].map(String))),
      price: finalPrice,
      category: categorySelection.category,
      categoryId: categorySelection.categoryId,
      subcategoryId: categorySelection.subcategoryId,
      legacyCategoryName: categorySelection.legacyCategoryName,
      legacySubcategoryName: categorySelection.legacySubcategoryName,
      perishableStartDate: resolvedPerishableStartDate,
      perishableEndDate: resolvedPerishableEndDate,
      discount: discountValue,
      onlineExclusive: normalizeBoolean(onlineExclusive, false),
      condition: safeCondition,
      priceBeforeDiscount,
      images,
      imageRatios: photos.ordered(images),
      imageDescriptions: normalizeImageDescriptions(imageDescriptions, images.length),
      imageStudioMetadata: images.flatMap((editedImage, index) => {
        const metadata = newImageStudioMetadata[index];
        return metadata && typeof metadata === 'object'
          ? [{ ...metadata, editedImage, editedAt: new Date(), editedBy: req.user.id }]
          : [];
      }),
      video: videoUrl,
      socialVideoUrl: normalizedSocialVideoUrl,
      pdf: pdfUrl,
      creationRequestId,
      user: req.user.id,
      status: 'pending',
      scheduledPublishAt,
      listingFeeRate,
      listingFeePaid: 0,
      listingFeeRequired: initialListingFee.requiredFee,
      listingFeeRemaining: initialListingFee.remainingFee,
      approvedPrice: null,
      pendingPrice: null,
      requiresAdditionalPayment: false,
      listingFeeStatus:
        initialListingFee.requiredFee > 0 ? 'PAYMENT_REQUIRED' : 'NOT_REQUIRED',
      city: ownerCity,
      country: ownerCountry,
      countryId: ownerCountryId,
      currency: ownerCurrency,
      attributes: normalizedAttributes,
      physical: normalizedPhysical,
      warrantyEnabled: warrantyConfig.warrantyEnabled,
      warrantyPeriodValue: warrantyConfig.warrantyPeriodValue,
      warrantyPeriodUnit: warrantyConfig.warrantyPeriodUnit,
      ...installmentConfig.normalized,
      ...wholesaleConfig.normalized,
      quotationEnabled: normalizeBoolean(quotationEnabled, true),
      ...deliveryConfig.normalized
    });
  } catch (error) {
    if (creationRequestId && error?.code === 11000) {
      const existingForRequest = await Product.findOne({
        user: req.user.id,
        creationRequestId
      });
      if (existingForRequest) {
        void dispatchAdminEvent('listing-created', existingForRequest._id);
        return res.status(200).json({
          ...withCategoryCompatibility(existingForRequest),
          alreadyCreated: true
        });
      }
    }
    throw error;
  }

  void dispatchAdminEvent('listing-created', product._id);
  await markPhotosAttached(stagedRecords);
  await markVideoAttached(stagedVideoRecord);
  await logProductAction({
    productId: product._id,
    action: 'created',
    performedBy: req.user.id,
    details: {
      title: product.title,
      status: product.status,
      price: product.price,
      discount: product.discount
    }
  });

  if (validatedTagIds.length) {
    await replaceEntityTags({
      entityType: 'product',
      entityId: product._id,
      tagIds: validatedTagIds,
      source: 'manual',
      assignedBy: req.user.id,
      publicOnly: true
    });
  }
  if (validatedAiTagIds.length) {
    await replaceEntityTags({
      entityType: 'product',
      entityId: product._id,
      tagIds: validatedAiTagIds,
      source: 'ai',
      assignedBy: req.user.id,
      publicOnly: true
    });
  }

  // Invalidate product cache after creation
  invalidateProductCache();

  // The listing is published — the 24h draft reminder no longer applies.
  clearProductDraft(req.user.id).catch((error) => {
    console.warn('[product-draft] clear on publish failed:', error?.message || error);
  });

  res.status(201).json(withCategoryCompatibility(product));
});

export const getPublicProducts = asyncHandler(async (req, res) => {
  if (req.countryContextError) throw req.countryContextError;
  const {
    q,
    category,
    minPrice,
    maxPrice,
    city: cityParam,
    userCity: userCityParam,
    locationPriority,
    nearMe,
    certified,
    condition: conditionParam,
    shopVerified,
    hasDiscount,
    installmentOnly,
    wholesaleOnly,
    onlineExclusive,
    quotationOnly,
    pickupOnly,
    freeDeliveryOnly,
    minRating,
    minFavorites,
    minSales,
    sort: sortParam = 'new',
    page = 1,
    limit = 12,
    cursor = '',
    tags: tagFilterValue
  } = req.query;

  // Normalize sort: accept 'newest' as alias for 'new'
  const sort = sortParam === 'newest' ? 'new' : sortParam;

  const filter = { status: 'approved', ...buildCountryDataFilter(req.countryContext) };
  const normalizedUserCity = typeof userCityParam === 'string' ? userCityParam.trim() : '';
  const userCity = normalizedUserCity || null;
  const nearMeEnabled = isTruthyQueryValue(nearMe);
  const locationPriorityEnabled = isTruthyQueryValue(locationPriority);
  
  // Certified filter
  if (certified === 'true') {
    filter.certified = true;
  } else if (certified === 'false') {
    filter.certified = false;
  }

  // Boosted filter - check date range for currently active boosts
  if (req.query?.boosted === 'true') {
    const now = new Date();
    filter.boosted = true;
    // Add date range conditions: either no dates set (always boosted) or current date is within range
    const existingOr = filter.$or;
    filter.$and = filter.$and || [];
    
    // Boost date range condition: product is currently boosted based on dates
    filter.$and.push({
      $or: [
        // Products with no date range (always boosted)
        { boostStartDate: null, boostEndDate: null },
        // Products where boost has started (no start date or start date <= now) and hasn't ended (no end date or end date >= now)
        {
          $and: [
            {
              $or: [
                { boostStartDate: null },
                { boostStartDate: { $lte: now } }
              ]
            },
            {
              $or: [
                { boostEndDate: null },
                { boostEndDate: { $gte: now } }
              ]
            }
          ]
        }
      ]
    });
    
    // Preserve existing $or conditions if they exist
    if (existingOr && existingOr.length > 0) {
      filter.$and.push({ $or: existingOr });
      delete filter.$or;
    }
  }

  // Literal accent-insensitive search over existing catalog data.
  const matcher = buildSearchRegex(q);
  if (q && q.trim() && !matcher) return res.status(400).json({ message: 'Recherche invalide.' });
  if (matcher) {
    const matchingTagIds = await resolveTagFilter(q, { accentInsensitive: true });
    filter.$or = [{ title: matcher }, { description: matcher }, { brand: matcher }];
    if (matchingTagIds.length) filter.$or.push({ tags: { $in: matchingTagIds } });
  }

  if (tagFilterValue) {
    const selectedTagIds = await resolveTagFilter(tagFilterValue);
    if (!selectedTagIds.length) {
      return res.json({ items: [], pagination: { page: 1, limit: Number(limit) || 12, total: 0, pages: 1 } });
    }
    filter.tags = { $all: selectedTagIds };
  }

  // Category filter
  if (category) {
    if (category.trim() && !buildSearchRegex(category, { exact: true })) return res.status(400).json({ message: 'Recherche invalide.' });
    const categoryFilter = await buildCatalogCategoryFilter(category, req.countryContext?.code);
    if (categoryFilter) filter.$and = [...(filter.$and || []), categoryFilter];
  }

  // City filter
  if (cityParam) {
    const normalizedCity = cityParam.trim();
    if (normalizedCity) {
      filter.city = normalizedCity;
    }
  }
  if (nearMeEnabled && userCity) {
    filter.city = userCity;
  }

  // Condition filter (new/used)
  if (conditionParam) {
    const normalizedCondition = conditionParam.trim().toLowerCase();
    if (['new', 'used'].includes(normalizedCondition)) {
      filter.condition = normalizedCondition;
    }
  }

  // Price range filtering uses the same visible price as the cards: the
  // lowest photo-linked option price, or the product price when no linked
  // option has its own price. The range is applied after that value is
  // computed in the aggregation pipeline below.
  const priceBounds = {};
  if (minPrice !== undefined) {
    const value = Number(minPrice);
    if (Number.isFinite(value)) priceBounds.$gte = value;
  }
  if (maxPrice !== undefined) {
    const value = Number(maxPrice);
    if (Number.isFinite(value)) priceBounds.$lte = value;
  }
  const hasPriceBounds = Object.keys(priceBounds).length > 0;
  const displayPriceExpression = buildPublicDisplayPriceExpression();
  const displayPriceMatch = hasPriceBounds
    ? {
        $expr: {
          $and: Object.entries(priceBounds).map(([operator, value]) => ({
            [operator]: [displayPriceExpression, value]
          }))
        }
      }
    : null;

  // Discount filter
  if (hasDiscount === 'true') {
    filter.discount = { $gt: 0 };
  }

  if (installmentOnly === true || installmentOnly === 'true') {
    const now = new Date();
    filter.installmentEnabled = true;
    filter.installmentStartDate = { $lte: now };
    filter.installmentEndDate = { $gte: now };
  }

  if (wholesaleOnly === true || wholesaleOnly === 'true') {
    filter.wholesaleEnabled = true;
    filter['wholesaleTiers.0'] = { $exists: true };
  }

  if (isTruthyQueryValue(onlineExclusive)) {
    filter.onlineExclusive = true;
  }

  if (quotationOnly === true || quotationOnly === 'true') {
    filter.quotationEnabled = { $ne: false };
  }

  if (pickupOnly === true || pickupOnly === 'true') {
    filter.deliveryAvailable = false;
    filter.pickupAvailable = true;
  }

  if (freeDeliveryOnly === true || freeDeliveryOnly === 'true') {
    filter.deliveryAvailable = true;
    filter.$and = filter.$and || [];
    filter.$and.push({
      $or: [{ deliveryFeeEnabled: false }, { deliveryFee: { $lte: 0 } }]
    });
  }

  // Favorites count filter
  if (minFavorites !== undefined) {
    const minFav = Number(minFavorites);
    if (!Number.isNaN(minFav) && minFav >= 0) {
      filter.favoritesCount = { $gte: minFav };
    }
  }

  // Sales count filter
  if (minSales !== undefined) {
    const minSalesCount = Number(minSales);
    if (!Number.isNaN(minSalesCount) && minSalesCount >= 0) {
      filter.salesCount = { $gte: minSalesCount };
    }
  }

  const sortOptions = {
    new: { createdAt: -1 },
    newest: { createdAt: -1 },
    price_asc: { displayPrice: 1 },
    price_desc: { displayPrice: -1 },
    discount: { discount: -1, createdAt: -1 },
    popular: { salesCount: -1, favoritesCount: -1, createdAt: -1 }
  };

  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.max(1, Math.min(50, Number(limit) || 12));
  const skip = (pageNumber - 1) * pageSize;

  if (sort === 'discount') {
    filter.discount = { $gt: 0 };
  }

  const blockedSellerIds = await getBlockedSellerIdsSet();
  const baseActiveFilter = applyBlockedUsersToFilter(filter, blockedSellerIds);
  const activeFilter = await withVerifiedPublicProductFilter(baseActiveFilter);
  const shouldApplyLocationPriority = locationPriorityEnabled && Boolean(userCity);
  const needsComputedDisplayPrice = hasPriceBounds || sort === 'price_asc' || sort === 'price_desc';
  const baseSort = { boosted: -1, boostScore: -1 };
  
  // If filtering by shopVerified, we need to filter after populate
  const needsPostFilter =
    shopVerified === 'true' ||
    minRating !== undefined ||
    freeDeliveryOnly === true ||
    freeDeliveryOnly === 'true';
  const decodedCursor = decodeProductCursor(cursor);
  const cursorCapable =
    !shouldApplyLocationPriority &&
    !needsPostFilter &&
    !needsComputedDisplayPrice &&
    (sort === 'new' || sort === 'newest');
  const canUseCursor = Boolean(decodedCursor) && cursorCapable;
  const prefetchLimit = needsPostFilter ? pageSize * 2 : pageSize + (canUseCursor ? 1 : 0);
  let itemsRaw = [];
  let totalBeforeFilter = 0;

  if (shouldApplyLocationPriority) {
    const now = new Date();
    const locationSortBy =
      sort === 'price_asc'
        ? { displayPrice: 1, validationDate: -1, createdAt: -1 }
        : sort === 'price_desc'
        ? { displayPrice: -1, validationDate: -1, createdAt: -1 }
        : sort === 'discount'
        ? { discount: -1, validationDate: -1, createdAt: -1 }
        : sort === 'popular'
        ? { salesCount: -1, favoritesCount: -1, validationDate: -1, createdAt: -1 }
        : { validationDate: -1, createdAt: -1 };

    const [aggregated] = await Product.aggregate([
      { $match: activeFilter },
      { $addFields: { displayPrice: displayPriceExpression } },
      ...(displayPriceMatch ? [{ $match: displayPriceMatch }] : []),
      {
        $addFields: {
          isCurrentlyBoosted: {
            $and: [
              { $eq: ['$boosted', true] },
              {
                $or: [{ $eq: ['$boostStartDate', null] }, { $lte: ['$boostStartDate', now] }]
              },
              {
                $or: [{ $eq: ['$boostEndDate', null] }, { $gt: ['$boostEndDate', now] }]
              }
            ]
          }
        }
      },
      {
        $addFields: {
          locationPriorityRank: {
            $switch: {
              branches: [
                {
                  case: {
                    $and: [{ $eq: ['$city', userCity] }, { $eq: ['$isCurrentlyBoosted', true] }]
                  },
                  then: 0
                },
                {
                  case: { $eq: ['$city', userCity] },
                  then: 1
                },
                {
                  case: { $eq: ['$isCurrentlyBoosted', true] },
                  then: 2
                }
              ],
              default: 3
            }
          }
        }
      },
      {
        $sort: {
          locationPriorityRank: 1,
          ...locationSortBy,
          _id: -1
        }
      },
      {
        $facet: {
          items: [{ $skip: skip }, { $limit: prefetchLimit }],
          totalCount: [{ $count: 'total' }]
        }
      }
    ]);

    itemsRaw = Array.isArray(aggregated?.items) ? aggregated.items : [];
    totalBeforeFilter = Number(aggregated?.totalCount?.[0]?.total || 0);
  } else {
    const findFilter = { ...activeFilter };
    if (canUseCursor) {
      findFilter.$and = findFilter.$and || [];
      findFilter.$and.push({
        $or: [
          { createdAt: { $lt: decodedCursor.createdAt } },
          { createdAt: decodedCursor.createdAt, _id: { $lt: decodedCursor.id } }
        ]
      });
    }
    if (needsComputedDisplayPrice) {
      const aggregationMatch = [
        { $match: findFilter },
        { $addFields: { displayPrice: displayPriceExpression } },
        ...(displayPriceMatch ? [{ $match: displayPriceMatch }] : [])
      ];
      const aggregateSort = { ...baseSort, ...(sortOptions[sort] || sortOptions.new), _id: -1 };
      const [aggregatedItems, countResult] = await Promise.all([
        Product.aggregate([
          ...aggregationMatch,
          { $sort: aggregateSort },
          { $skip: skip },
          { $limit: prefetchLimit }
        ]),
        Product.aggregate([
          ...aggregationMatch,
          { $count: 'total' }
        ])
      ]);
      itemsRaw = aggregatedItems;
      totalBeforeFilter = Number(countResult?.[0]?.total || 0);
    } else {
      [itemsRaw, totalBeforeFilter] = await Promise.all([
        Product.find(findFilter)
          .sort({ ...baseSort, ...(sortOptions[sort] || sortOptions.new), _id: -1 })
          .skip(canUseCursor ? 0 : skip)
          .limit(prefetchLimit)
          .lean(),
        canUseCursor ? Promise.resolve(null) : Product.countDocuments(activeFilter)
      ]);
    }

    // Post-process to ensure currently boosted products (within date range) appear first
    // This ensures products outside their boost date range don't appear before non-boosted products
    const now = new Date();
    const nowTime = now.getTime();
    itemsRaw.sort((a, b) => {
      // Check if products are currently boosted (within date range)
      const aIsCurrentlyBoosted = a.boosted && (
        (!a.boostStartDate || new Date(a.boostStartDate).getTime() <= nowTime) &&
        (!a.boostEndDate || new Date(a.boostEndDate).getTime() >= nowTime)
      );
      const bIsCurrentlyBoosted = b.boosted && (
        (!b.boostStartDate || new Date(b.boostStartDate).getTime() <= nowTime) &&
        (!b.boostEndDate || new Date(b.boostEndDate).getTime() >= nowTime)
      );

      // Currently boosted products should always appear first
      if (aIsCurrentlyBoosted && !bIsCurrentlyBoosted) return -1;
      if (!aIsCurrentlyBoosted && bIsCurrentlyBoosted) return 1;

      // If both are currently boosted, sort by boostScore (higher first)
      if (aIsCurrentlyBoosted && bIsCurrentlyBoosted) {
        const scoreDiff = (b.boostScore || 0) - (a.boostScore || 0);
        if (scoreDiff !== 0) return scoreDiff;
      }

      // For non-boosted or expired boosts, maintain the original sort order
      // by comparing the sort fields
      if (sort === 'price_asc') {
        return (a.displayPrice || a.price || 0) - (b.displayPrice || b.price || 0);
      }
      if (sort === 'price_desc') {
        return (b.displayPrice || b.price || 0) - (a.displayPrice || a.price || 0);
      }
      if (sort === 'popular') {
        const aScore = (a.salesCount || 0) * 2 + (a.favoritesCount || 0);
        const bScore = (b.salesCount || 0) * 2 + (b.favoritesCount || 0);
        if (bScore !== aScore) return bScore - aScore;
        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      }
      if (sort === 'discount') {
        const discountDiff = (b.discount || 0) - (a.discount || 0);
        if (discountDiff !== 0) return discountDiff;
        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      }
      // Default: newest first
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
  }

  await Product.populate(itemsRaw, [
    { path: 'user', select: SHOP_SELECT_FIELDS },
    { path: 'tags', match: { status: 'active', visibility: 'public', deletedAt: null }, select: PUBLIC_TAG_SELECT_FIELDS }
  ]);
  await ensureModelSlugsForItems({ Model: Product, items: itemsRaw, sourceValueKey: 'title' });

  // Filter by shopVerified if requested (after populate)
  let filteredItems = itemsRaw;
  if (shopVerified === 'true') {
    filteredItems = itemsRaw.filter((item) => item.user?.shopVerified === true);
  }
  if (freeDeliveryOnly === true || freeDeliveryOnly === 'true') {
    filteredItems = filteredItems.filter((item) => {
      const shopFree = Boolean(item?.user?.freeDeliveryEnabled);
      const productFree =
        item?.deliveryAvailable !== false &&
        (item?.deliveryFeeEnabled === false || Number(item?.deliveryFee || 0) <= 0);
      return shopFree || productFree;
    });
  }

  // Dynamic boost ranking priority:
  // 1) LOCAL_PRODUCT_BOOST (city match)
  // 2) PRODUCT_BOOST
  // 3) SHOP_BOOST
  // 4) HOMEPAGE_FEATURED
  // 5) Normal products
  const boostProductIds = filteredItems.map((item) => item?._id).filter(Boolean);
  const boostSellerIds = filteredItems
    .map((item) => item?.user?._id || item?.user)
    .filter(Boolean);
  const { productBoostMap, shopBoostMap } = await getBoostPriorityMaps({
    productIds: boostProductIds,
    sellerIds: boostSellerIds,
    userCity
  });
  const boostMetaByProductId = new Map();
  const nowForBoost = new Date();

  filteredItems = filteredItems
    .map((item, originalIndex) => {
      const productKey = String(item?._id || '');
      const sellerKey = String(item?.user?._id || item?.user || '');
      const productBoost = productBoostMap.get(productKey) || null;
      const shopBoost = shopBoostMap.get(sellerKey) || null;
      const legacyPriority = getLegacyBoostPriority(item, nowForBoost);
      const externalPriority = Math.min(
        productBoost?.priority ?? 99,
        shopBoost?.priority ?? 99
      );
      const priority = Math.min(externalPriority, legacyPriority, 4);
      const boostType = productBoost?.boostType || (shopBoost ? 'SHOP_BOOST' : null);
      const requestId = productBoost?.requestId || shopBoost?.requestId || null;
      boostMetaByProductId.set(productKey, {
        priority,
        boostType,
        requestId
      });
      return {
        item,
        priority,
        originalIndex
      };
    })
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.priority <= 3) {
        const aScore = Number(a.item?.boostScore || a.item?.user?.shopBoostScore || 0);
        const bScore = Number(b.item?.boostScore || b.item?.user?.shopBoostScore || 0);
        if (bScore !== aScore) return bScore - aScore;
      }
      return a.originalIndex - b.originalIndex;
    })
    .map((entry) => entry.item);

  let items = filteredItems.map((item) => {
    const safeItem = { ...item };
    delete safeItem.locationPriorityRank;
    const compatibleItem = withCategoryCompatibility(safeItem);
    const commentCount = Number(item.commentCount || 0);
    const rating = {
      average: Number(item.ratingAverage || 0),
      count: Number(item.ratingCount || 0)
    };
    const installmentAvailable = isProductInstallmentActive(safeItem);
    const isCurrentlyBoosted =
      typeof safeItem.isCurrentlyBoosted === 'boolean'
        ? safeItem.isCurrentlyBoosted
        : isProductCurrentlyBoosted(safeItem);
    const boostMeta = boostMetaByProductId.get(String(item._id)) || {
      priority: 4,
      boostType: null,
      requestId: null
    };
    return {
      ...compatibleItem,
      commentCount,
      ratingAverage: rating.average,
      ratingCount: rating.count,
      isCurrentlyBoosted,
      installmentAvailable,
      boostPriority: boostMeta.priority,
      activeBoostType: boostMeta.boostType,
      activeBoostRequestId: boostMeta.requestId
    };
  });

  // Filter by minimum rating if requested
  if (minRating !== undefined) {
    const minRatingValue = Number(minRating);
    if (!Number.isNaN(minRatingValue) && minRatingValue >= 0 && minRatingValue <= 5) {
      items = items.filter((item) => item.ratingAverage >= minRatingValue);
    }
  }

  // Limit to page size after post-filtering
  if (needsPostFilter) {
    items = items.slice(0, pageSize);
  } else if (canUseCursor && items.length > pageSize) {
    items = items.slice(0, pageSize);
  }

  // For post-filtered results, we can't know exact total without full scan
  // Use a reasonable estimate based on current results
  let total = canUseCursor ? pageNumber * pageSize + items.length : totalBeforeFilter;
  if (needsPostFilter && pageNumber === 1) {
    // On first page, if we have fewer results than page size, that's likely close to total
    if (items.length < pageSize) {
      total = items.length;
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);
  const nextCursor =
    cursorCapable &&
    items.length &&
    (canUseCursor ? itemsRaw.length > pageSize : pageNumber < totalPages)
      ? encodeProductCursor(items[items.length - 1])
      : '';

  res.json({
    items: items.map((item) => withCategoryCompatibility(item)),
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      pages: totalPages,
      nextCursor,
      hasMore: cursorCapable ? Boolean(nextCursor) : pageNumber < totalPages
    },
    nextCursor,
    hasMore: cursorCapable ? Boolean(nextCursor) : pageNumber < totalPages
  });
});

export const getTopSales = asyncHandler(async (req, res) => {
  if (req.countryContextError) throw req.countryContextError;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
  const skip = (page - 1) * limit;

  const baseFilter = { status: 'approved', salesCount: { $gt: 0 }, ...buildCountryDataFilter(req.countryContext) };
  const filter = await withVerifiedPublicProductFilter(baseFilter);

  const [itemsRaw, total] = await Promise.all([
    Product.find(filter)
      .sort({ salesCount: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Product.countDocuments(filter)
  ]);

  await Product.populate(itemsRaw, { path: 'user', select: SHOP_SELECT_FIELDS });
  await ensureModelSlugsForItems({ Model: Product, items: itemsRaw, sourceValueKey: 'title' });

  const productIds = itemsRaw.map((item) => item._id);

  let commentStats = [];
  let ratingStats = [];
  if (productIds.length) {
    [commentStats, ratingStats] = await Promise.all([
      Comment.aggregate([
        { $match: { product: { $in: productIds } } },
        { $group: { _id: '$product', count: { $sum: 1 } } }
      ]),
      Rating.aggregate([
        { $match: { product: { $in: productIds } } },
        { $group: { _id: '$product', average: { $avg: '$value' }, count: { $sum: 1 } } }
      ])
    ]);
  }

  const commentMap = new Map(commentStats.map((stat) => [String(stat._id), stat.count]));
  const ratingMap = new Map(
    ratingStats.map((stat) => [
      String(stat._id),
      { average: Number(stat.average?.toFixed(2) ?? 0), count: stat.count }
    ])
  );

  const items = itemsRaw.map((item) => {
    const commentCount = commentMap.get(String(item._id)) || 0;
    const rating = ratingMap.get(String(item._id)) || { average: 0, count: 0 };
    return {
      ...withCategoryCompatibility(item),
      commentCount,
      ratingAverage: rating.average,
      ratingCount: rating.count
    };
  });

  const totalPages = Math.max(1, Math.ceil(total / limit) || 1);

  res.json({
    items,
    pagination: {
      page,
      limit,
      total,
      pages: totalPages
    }
  });
});

export const getTopSalesTodayByCity = asyncHandler(async (req, res) => {
  if (req.countryContextError) throw req.countryContextError;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
  const skip = (page - 1) * limit;
  const rawCity = typeof req.query.city === 'string' ? req.query.city.trim() : '';
  const city = rawCity || null;

  if (!city) {
    return res.json({
      items: [],
      pagination: { page, limit, total: 0, pages: 1 },
      city: null
    });
  }

  const { start, end } = getTodayRange();
  const [salesAgg] = await Order.aggregate([
    {
      $match: {
        ...buildCountryDataFilter(req.countryContext),
        isDraft: { $ne: true },
        isInquiry: { $ne: true },
        status: { $ne: 'cancelled' },
        deliveryCity: city,
        createdAt: { $gte: start, $lte: end }
      }
    },
    { $unwind: '$items' },
    {
      $group: {
        _id: '$items.product',
        totalSoldToday: { $sum: { $ifNull: ['$items.quantity', 1] } },
        orderCountToday: { $sum: 1 }
      }
    },
    { $sort: { totalSoldToday: -1, orderCountToday: -1, _id: 1 } },
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: limit }],
        totalCount: [{ $count: 'total' }]
      }
    }
  ]);

  const rankedRows = Array.isArray(salesAgg?.items) ? salesAgg.items : [];
  const total = Number(salesAgg?.totalCount?.[0]?.total || 0);

  if (!rankedRows.length) {
    return res.json({
      items: [],
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit) || 1)
      },
      city,
      date: start.toISOString()
    });
  }

  const productIds = rankedRows
    .map((row) => row?._id)
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  const blockedSellerIds = await getBlockedSellerIdsSet();
  const baseProductFilter = applyBlockedUsersToFilter(
    {
      _id: { $in: productIds },
      status: 'approved'
    },
    blockedSellerIds
  );
  const productFilter = await withVerifiedPublicProductFilter(baseProductFilter);

  const itemsRaw = await Product.find(productFilter).lean();
  await Product.populate(itemsRaw, { path: 'user', select: SHOP_SELECT_FIELDS });
  await ensureModelSlugsForItems({ Model: Product, items: itemsRaw, sourceValueKey: 'title' });

  const filteredProductIds = itemsRaw.map((item) => item._id);
  const [commentStats, ratingStats] = filteredProductIds.length
    ? await Promise.all([
        Comment.aggregate([
          { $match: { product: { $in: filteredProductIds } } },
          { $group: { _id: '$product', count: { $sum: 1 } } }
        ]),
        Rating.aggregate([
          { $match: { product: { $in: filteredProductIds } } },
          { $group: { _id: '$product', average: { $avg: '$value' }, count: { $sum: 1 } } }
        ])
      ])
    : [[], []];

  const commentMap = new Map(commentStats.map((stat) => [String(stat._id), stat.count]));
  const ratingMap = new Map(
    ratingStats.map((stat) => [
      String(stat._id),
      { average: Number(stat.average?.toFixed(2) ?? 0), count: stat.count }
    ])
  );
  const rawById = new Map(itemsRaw.map((item) => [String(item._id), item]));
  const salesById = new Map(
    rankedRows.map((row) => [
      String(row._id),
      {
        totalSoldToday: Number(row.totalSoldToday || 0),
        orderCountToday: Number(row.orderCountToday || 0)
      }
    ])
  );

  const items = rankedRows
    .map((row) => rawById.get(String(row._id)))
    .filter(Boolean)
    .map((item) => {
      const rating = ratingMap.get(String(item._id)) || { average: 0, count: 0 };
      const sales = salesById.get(String(item._id)) || { totalSoldToday: 0, orderCountToday: 0 };
      return {
        ...withCategoryCompatibility(item),
        commentCount: commentMap.get(String(item._id)) || 0,
        ratingAverage: rating.average,
        ratingCount: rating.count,
        totalSoldToday: sales.totalSoldToday,
        orderCountToday: sales.orderCountToday
      };
    });

  res.json({
    items,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit) || 1)
    },
    city,
    date: start.toISOString()
  });
});

export const getPublicHighlights = asyncHandler(async (req, res) => {
  if (req.countryContextError) throw req.countryContextError;
  const limitParam = Number(req.query?.limit);
  const limit = Math.max(1, Math.min(Number.isFinite(limitParam) ? limitParam : 6, 60));
  const now = new Date();

  const baseFilter = { status: 'approved', ...buildCountryDataFilter(req.countryContext) };
  const blockedSellerIds = await getBlockedSellerIdsSet();
  const baseActiveFilter = applyBlockedUsersToFilter(baseFilter, blockedSellerIds);
  const activeBaseFilter = await withVerifiedPublicProductFilter(baseActiveFilter);

  const favoritesRaw = await Product.find(activeBaseFilter)
    .sort({ favoritesCount: -1, createdAt: -1 })
    .limit(limit)
    .lean();

  const dealsRaw = await Product.find(activeBaseFilter)
    .sort({ price: 1, createdAt: -1 })
    .limit(limit)
    .lean();

  const discountRaw = await Product.find({ ...activeBaseFilter, discount: { $gt: 0 } })
    .sort({ discount: -1, createdAt: -1 })
    .limit(limit)
    .lean();
  const newRaw = await Product.find({ ...activeBaseFilter, condition: 'new' })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  const usedRaw = await Product.find({ ...activeBaseFilter, condition: 'used' })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  const installmentRaw = await Product.find({
    ...activeBaseFilter,
    installmentEnabled: true,
    installmentStartDate: { $lte: now },
    installmentEndDate: { $gte: now }
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  const topRatingStats = await Rating.aggregate([
    { $group: { _id: '$product', average: { $avg: '$value' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 0 } } },
    { $sort: { average: -1, count: -1 } },
    { $limit: limit * 5 }
  ]);

  const cityList = await getActiveCityNames();
  const cityProductsRaw = await Product.find({ ...activeBaseFilter, city: { $in: cityList } })
    .sort({ createdAt: -1 })
    .limit(limit * cityList.length)
    .lean();

  const ratingCandidateIds = topRatingStats.map((stat) => stat._id);
  let ratingProductsRaw = [];
  if (ratingCandidateIds.length) {
    const baseRatingFilter = applyBlockedUsersToFilter(
      { _id: { $in: ratingCandidateIds }, status: 'approved' },
      blockedSellerIds
    );
    const ratingFilter = await withVerifiedPublicProductFilter(baseRatingFilter);
    ratingProductsRaw = await Product.find(ratingFilter).lean();
  }

  const ratingProductMap = new Map(ratingProductsRaw.map((doc) => [String(doc._id), doc]));
  const topRatedRaw = [];
  for (const stat of topRatingStats) {
    const product = ratingProductMap.get(String(stat._id));
    if (product) {
      topRatedRaw.push(product);
      if (topRatedRaw.length >= limit) break;
    }
  }

  const combinedMap = new Map();
  const pushUnique = (doc) => {
    if (doc) combinedMap.set(String(doc._id), doc);
  };

  favoritesRaw.forEach(pushUnique);
  topRatedRaw.forEach(pushUnique);
  dealsRaw.forEach(pushUnique);
  discountRaw.forEach(pushUnique);
  newRaw.forEach(pushUnique);
  usedRaw.forEach(pushUnique);
  installmentRaw.forEach(pushUnique);
  cityProductsRaw.forEach(pushUnique);
  const combinedDocs = Array.from(combinedMap.values());
  await Product.populate(combinedDocs, { path: 'user', select: SHOP_SELECT_FIELDS });
  await ensureModelSlugsForItems({ Model: Product, items: combinedDocs, sourceValueKey: 'title' });

  const productIds = combinedDocs.map((doc) => doc._id);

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

  const serialize = (doc) => {
    const idStr = String(doc._id);
    const rating = ratingMap.get(idStr) || { average: 0, count: 0 };
    const compatible = withCategoryCompatibility(doc);
    return {
      ...compatible,
      commentCount: commentMap.get(idStr) || 0,
      ratingAverage: rating.average,
      ratingCount: rating.count
    };
  };

  const favorites = favoritesRaw.map(serialize);
  const topRated = topRatedRaw.map(serialize);
  const topDeals = dealsRaw
    .map(serialize)
    .sort((a, b) => Number(a.price || 0) - Number(b.price || 0))
    .slice(0, limit);
  const topDiscounts = discountRaw.map(serialize).slice(0, limit);
  const newProducts = newRaw.map(serialize).slice(0, limit);
  const usedProducts = usedRaw.map(serialize).slice(0, limit);
  const installmentProducts = installmentRaw.map(serialize).slice(0, limit);
  const cityHighlights = Object.fromEntries(cityList.map((city) => [city, []]));
  const cityLimit = Math.min(limit, 12);

  cityProductsRaw.forEach((doc) => {
    const city = doc.city;
    if (!city || !cityHighlights[city] || cityHighlights[city].length >= cityLimit) return;
    cityHighlights[city].push(serialize(doc));
  });

  res.json({
    favorites,
    topRated,
    topDeals,
    topDiscounts,
    newProducts,
    usedProducts,
    installmentProducts,
    cityHighlights
  });
});

export const getPublicInstallmentProducts = asyncHandler(async (req, res) => {
  if (req.countryContextError) throw req.countryContextError;
  const page = Math.max(1, Number(req.query?.page) || 1);
  const limit = Math.max(1, Math.min(24, Number(req.query?.limit) || 8));
  const skip = (page - 1) * limit;
  const now = new Date();

  const blockedSellerIds = await getBlockedSellerIdsSet();
  const baseFilter = applyBlockedUsersToFilter(
    {
      status: 'approved',
      ...buildCountryDataFilter(req.countryContext),
      installmentEnabled: true,
      installmentStartDate: { $lte: now },
      installmentEndDate: { $gte: now }
    },
    blockedSellerIds
  );
  const visibleFilter = await withVerifiedPublicProductFilter(baseFilter);

  const [itemsRaw, total] = await Promise.all([
    Product.find(visibleFilter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Product.countDocuments(visibleFilter)
  ]);

  await Product.populate(itemsRaw, { path: 'user', select: SHOP_SELECT_FIELDS });
  await ensureModelSlugsForItems({ Model: Product, items: itemsRaw, sourceValueKey: 'title' });

  // Use the denormalized rating/comment counters stored on the product (same as
  // /home/feed) instead of re-aggregating Comment/Rating on every request.
  const items = itemsRaw.map((item) => ({
    ...withCategoryCompatibility(item),
    commentCount: Number(item.commentCount || 0),
    ratingAverage: Number(item.ratingAverage || 0),
    ratingCount: Number(item.ratingCount || 0),
    installmentAvailable: true
  }));

  res.json({
    items,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit))
    }
  });
});

export const getPublicWholesaleProducts = asyncHandler(async (req, res) => {
  if (req.countryContextError) throw req.countryContextError;
  const page = Math.max(1, Number(req.query?.page) || 1);
  const limit = Math.max(1, Math.min(24, Number(req.query?.limit) || 8));
  const skip = (page - 1) * limit;
  const cityParam = String(req.query?.city || '').trim();
  const userCityParam = String(req.query?.userCity || '').trim();
  const nearMe = req.query?.nearMe === true || req.query?.nearMe === 'true';
  const q = String(req.query?.q || req.query?.search || '').trim();
  const category = String(req.query?.category || '').trim();

  const blockedSellerIds = await getBlockedSellerIdsSet();
  const filter = {
    status: 'approved',
    ...buildCountryDataFilter(req.countryContext),
    wholesaleEnabled: true,
    'wholesaleTiers.0': { $exists: true }
  };

  if (cityParam) {
    filter.city = cityParam;
  } else if (nearMe && userCityParam) {
    filter.city = userCityParam;
  }

  if (q.length > MAX_SEARCH_LENGTH || category.length > MAX_SEARCH_LENGTH) return res.status(400).json({ message: 'Recherche invalide.' });
  const matcher = buildSearchRegex(q);
  if (q && !matcher) return res.status(400).json({ message: 'Recherche invalide.' });
  if (matcher) filter.$or = [{ title: matcher }, { description: matcher }];

  if (category && !buildSearchRegex(category, { exact: true })) return res.status(400).json({ message: 'Recherche invalide.' });
  if (category) {
    const categoryFilter = await buildCatalogCategoryFilter(category, req.countryContext?.code);
    if (categoryFilter) filter.$and = [...(filter.$and || []), categoryFilter];
  }

  const baseFilter = applyBlockedUsersToFilter(filter, blockedSellerIds);
  const visibleFilter = await withVerifiedPublicProductFilter(baseFilter);

  const [itemsRaw, total] = await Promise.all([
    Product.find(visibleFilter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Product.countDocuments(visibleFilter)
  ]);

  await Product.populate(itemsRaw, { path: 'user', select: SHOP_SELECT_FIELDS });
  await ensureModelSlugsForItems({ Model: Product, items: itemsRaw, sourceValueKey: 'title' });

  // Use the denormalized rating/comment counters stored on the product (same as
  // /home/feed) instead of re-aggregating Comment/Rating on every request.
  const items = itemsRaw.map((item) => ({
    ...withCategoryCompatibility(item),
    commentCount: Number(item.commentCount || 0),
    ratingAverage: Number(item.ratingAverage || 0),
    ratingCount: Number(item.ratingCount || 0),
    wholesaleAvailable: Boolean(item?.wholesaleEnabled)
  }));

  res.json({
    items,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit))
    }
  });
});

export const getPublicPickupOnlyProducts = asyncHandler(async (req, res) => {
  if (req.countryContextError) throw req.countryContextError;
  const page = Math.max(1, Number(req.query?.page) || 1);
  const limit = Math.max(1, Math.min(24, Number(req.query?.limit) || 8));
  const skip = (page - 1) * limit;

  const blockedSellerIds = await getBlockedSellerIdsSet();
  const baseFilter = applyBlockedUsersToFilter(
    {
      status: 'approved',
      ...buildCountryDataFilter(req.countryContext),
      deliveryAvailable: false,
      pickupAvailable: true
    },
    blockedSellerIds
  );
  const filter = await withVerifiedPublicProductFilter(baseFilter);

  const [itemsRaw, total] = await Promise.all([
    Product.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Product.countDocuments(filter)
  ]);

  await Product.populate(itemsRaw, { path: 'user', select: SHOP_SELECT_FIELDS });
  await ensureModelSlugsForItems({ Model: Product, items: itemsRaw, sourceValueKey: 'title' });

  const productIds = itemsRaw.map((item) => item._id);
  const [commentStats, ratingStats] = productIds.length
    ? await Promise.all([
        Comment.aggregate([
          { $match: { product: { $in: productIds } } },
          { $group: { _id: '$product', count: { $sum: 1 } } }
        ]),
        Rating.aggregate([
          { $match: { product: { $in: productIds } } },
          { $group: { _id: '$product', average: { $avg: '$value' }, count: { $sum: 1 } } }
        ])
      ])
    : [[], []];

  const commentMap = new Map(commentStats.map((stat) => [String(stat._id), stat.count]));
  const ratingMap = new Map(
    ratingStats.map((stat) => [
      String(stat._id),
      { average: Number(stat.average?.toFixed(2) ?? 0), count: stat.count }
    ])
  );

  const items = itemsRaw.map((item) => {
    const rating = ratingMap.get(String(item._id)) || { average: 0, count: 0 };
    return {
      ...withCategoryCompatibility(item),
      commentCount: commentMap.get(String(item._id)) || 0,
      ratingAverage: rating.average,
      ratingCount: rating.count
    };
  });

  res.json({
    items,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit))
    }
  });
});

export const getPublicProductById = asyncHandler(async (req, res) => {
  const query = buildIdentifierQuery(req.params.id);
  const productDoc = await Product.findOne(query)
    .populate('user', SHOP_SELECT_FIELDS)
    .populate({ path: 'tags', match: { status: 'active', visibility: 'public', deletedAt: null }, select: PUBLIC_TAG_SELECT_FIELDS });
  await ensureProductSlug(productDoc);
  const listingFeeSettled = await isListingFeeSettledForProduct(productDoc);
  if (!productDoc || productDoc.status !== 'approved' || !listingFeeSettled) {
    return res.status(404).json({ message: 'Produit introuvable ou non publié.' });
  }
  const resourceCountry = await resolveCountryContext({
    resourceCountryId: productDoc.countryId || null,
    user: req.user || null
  });
  productDoc.$locals.countryContext = resourceCountry;

  if (productDoc.user?.isBlocked) {
    return res.status(403).json({ message: 'Ce vendeur a été suspendu. Cette annonce n’est plus accessible.' });
  }

  // These read-only statistics are independent once listing access and fees
  // have been validated. Load them concurrently rather than serializing
  // database/cache round trips on every product detail open.
  const [commentCount, ratingData, todayViewsCount, responseStats] = await Promise.all([
    Comment.countDocuments({ product: productDoc._id }),
    Rating.aggregate([
      { $match: { product: productDoc._id } },
      { $group: {
        _id: '$product',
        average: { $avg: '$value' },
        count: { $sum: 1 },
        ...Object.fromEntries([1, 2, 3, 4, 5].map((value) => [
          `stars${value}`, { $sum: { $cond: [{ $eq: ['$value', value] }, 1, 0] } }
        ]))
      } }
    ]),
    getTodayViewsCount(productDoc._id),
    productDoc.user?._id ? getSellerResponseStats(productDoc.user._id).catch(() => null) : Promise.resolve(null)
  ]);

  const rating = ratingData[0]
    ? { average: Number(ratingData[0].average?.toFixed(2) ?? 0), count: ratingData[0].count }
    : { average: 0, count: 0 };

  const product = withCategoryCompatibility(productDoc);
  delete product.payment;
  product.commentCount = commentCount;
  product.ratingAverage = rating.average;
  product.ratingCount = rating.count;
  product.ratingDistribution = Object.fromEntries(
    [1, 2, 3, 4, 5].map((value) => [value, Number(ratingData[0]?.[`stars${value}`] || 0)])
  );
  product.installmentAvailable = isProductInstallmentActive(productDoc);
  product.viewsCount = Number(product.viewsCount || 0);
  product.uniqueViewsCount = Number(product.uniqueViewsCount || 0);
  product.views = product.viewsCount;
  product.todayViewsCount = todayViewsCount;

  if (product.user?._id && responseStats) {
    if (responseStats.responseRate != null) product.user.responseRate = responseStats.responseRate;
    if (responseStats.responseTime) {
      product.user.responseTime = responseStats.responseTime;
      product.user.averageResponseTime = responseStats.responseTime;
    }
  }

  res.json(product);
});

export const registerPublicProductView = asyncHandler(async (req, res) => {
  const query = {
    ...buildIdentifierQuery(req.params.id),
    status: 'approved'
  };
  const product = await Product.findOne(query).select(
    '_id user payment listingFeeSettled viewsCount uniqueViewsCount lastViewedAt'
  );
  const listingFeeSettled = await isListingFeeSettledForProduct(product);
  if (!product || !listingFeeSettled) {
    return res.status(404).json({ message: 'Produit introuvable ou non publié.' });
  }

  const { counted, uniqueCounted, todayViewsCount } = await registerProductViewCount({
    productId: product._id,
    req
  });

  if (!counted) {
    return res.status(200).json({
      counted: false,
      duplicate: true,
      viewsCount: Number(product.viewsCount || 0),
      uniqueViewsCount: Number(product.uniqueViewsCount || 0),
      todayViewsCount: Number(todayViewsCount || 0),
      lastViewedAt: product.lastViewedAt || null
    });
  }

  const increment = uniqueCounted
    ? { viewsCount: 1, uniqueViewsCount: 1 }
    : { viewsCount: 1 };
  const updated = await Product.findByIdAndUpdate(
    product._id,
    {
      $inc: increment,
      $set: { lastViewedAt: new Date() }
    },
    {
      new: true,
      select: '_id viewsCount uniqueViewsCount lastViewedAt'
    }
  );

  await recordCountedProductView(product).catch((error) => {
    console.error('[product-views] Daily measurement could not be saved:', error.message);
  });
  return res.status(201).json({
    counted: true,
    duplicate: false,
    uniqueCounted,
    viewsCount: Number(updated?.viewsCount || product.viewsCount || 0),
    uniqueViewsCount: Number(updated?.uniqueViewsCount || product.uniqueViewsCount || 0),
    todayViewsCount: Number(todayViewsCount || 0),
    lastViewedAt: updated?.lastViewedAt || new Date()
  });
});

export const getMyProductByCreationRequest=asyncHandler(async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  const requestId=String(req.params.requestId||'');
  if(!/^[a-z0-9-]{16,160}$/i.test(requestId))return res.status(400).json({message:'Référence de publication invalide.'});
  const countryId=req.user.countryId||(await ensureDefaultCountry())._id;
  if (req.countryContext?.countryId && String(req.countryContext.countryId) !== String(countryId)) {
    return res.status(403).json({message:'Le marché de cette publication ne correspond pas à votre compte.'});
  }
  const product=await Product.findOne({user:req.user.id,countryId,creationRequestId:requestId});
  if(!product)return res.status(404).json({message:'Publication non confirmée.'});
  res.json(withCategoryCompatibility(product));
});

export const getMyProducts = asyncHandler(async (req, res) => {
  const products = await Product.find({ user: req.user.id })
    .select(
      '+pendingPrice +pendingPriceBeforeDiscount +pendingDiscount +pendingListingAttributes +listingFeeRate +listingFeePaid +listingFeeRequired +listingFeeRemaining'
    )
    .populate('payment')
    .sort('-createdAt');
  if (products.length) {
    await Promise.all(products.map((product) => ensureProductSlug(product)));
  }
  res.json(products.map((item) => withCategoryCompatibility(item)));
});

export const getAssistantShopProducts = asyncHandler(async (req, res) => {
  const access = await resolveAssistantProductAccess(req, 'view_shop_products');
  const { search = '', status = '', limit = 100 } = req.query || {};
  const filter = { user: access.sellerId };
  const normalizedStatus = String(status || '').trim();
  if (normalizedStatus && normalizedStatus !== 'all') filter.status = normalizedStatus;
  const normalizedSearch = String(search || '').trim();
  if (normalizedSearch) {
    const matcher = new RegExp(normalizedSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ title: matcher }, { description: matcher }];
  }

  const safeLimit = Math.max(1, Math.min(250, Number(limit) || 100));
  const products = await Product.find(filter)
    .populate('payment')
    .sort('-createdAt')
    .limit(safeLimit);
  if (products.length) {
    await Promise.all(products.map((product) => ensureProductSlug(product)));
  }
  await auditAssistantProductAction({
    access,
    action: 'assistant_products_viewed',
    metadata: {
      count: products.length,
      search: normalizedSearch,
      status: normalizedStatus || 'all'
    }
  });
  res.json({
    items: products.map((item) => withCategoryCompatibility(item)),
    permissions: access.permissions,
    shopId: String(access.sellerId)
  });
});

export const requestAssistantProductAction = asyncHandler(async (req, res) => {
  const access = await resolveAssistantProductAccess(req, 'view_shop_products');
  const product = await Product.findOne({ _id: req.params.id, user: access.sellerId });
  await ensureProductSlug(product);
  if (!product) return res.status(404).json({ message: 'Produit introuvable.' });

  const action = String(req.body?.action || '').trim().toLowerCase();
  if (!['update', 'delete'].includes(action)) {
    return res.status(400).json({ message: 'Action demandée invalide.' });
  }
  const note = String(req.body?.note || '').trim().slice(0, 600);
  const actionLabel = action === 'delete' ? 'suppression' : 'modification';
  const auditAction =
    action === 'delete' ? 'assistant_product_delete_requested' : 'assistant_product_update_requested';

  await createNotification({
    userId: access.ownerId,
    actorId: access.actorId,
    productId: product._id,
    shopId: access.sellerId,
    type: 'assistant_product_action_request',
    allowSelf: false,
    priority: 'HIGH',
    pushEnabled: true,
    actionRequired: true,
    actionType: 'REVIEW',
    actionStatus: 'PENDING',
    metadata: {
      productId: String(product._id),
      productTitle: product.title || '',
      assistantId: String(access.actorId),
      requestedAction: action,
      requestedActionLabel: actionLabel,
      note,
      message: `Votre assistant demande la ${actionLabel} du produit "${product.title || 'Produit'}".${note ? ` Note: ${note}` : ''}`
    },
    entityType: 'product',
    entityId: String(product._id),
    deepLink: '/my',
    actionLink: '/my'
  });

  await auditAssistantProductAction({
    access,
    action: auditAction,
    productId: product._id,
    metadata: {
      title: product.title || '',
      requestedAction: action,
      note
    }
  });

  res.status(201).json({
    message: `Demande de ${actionLabel} envoyée au propriétaire.`,
    requestedAction: action
  });
});

export const getAllProductsAdmin = asyncHandler(async (req, res) => {
  const { status } = req.query; // optional filter
  const query = status ? { status } : {};
  const products = await Product.find(query)
    .populate('user', `name email phone accountType shopName shopAddress shopLogo city country shopVerified slug`)
    .populate('payment');
  if (products.length) {
    await Promise.all(products.map((product) => ensureProductSlug(product)));
  }
  res.json(products.map((item) => withCategoryCompatibility(item)));
});

export const listAdminProducts = asyncHandler(async (req, res) => {
  const {
    page = 1,
    limit = 20,
    status,
    category,
    certified,
    search,
    productId,
    sort = 'recent'
  } = req.query;

  const filter = {};
  // Country admins only see their market's products.
  const countryFilter = getAdminCountryFilter(req.user, { countryId: req.query?.countryId });
  if (countryFilter) Object.assign(filter, countryFilter);
  if (productId !== undefined) {
    if (typeof productId !== 'string' || !mongoose.isObjectIdOrHexString(productId)) return res.status(400).json({message:'Identifiant annonce invalide.'});
    filter._id = productId;
    if (req.user.role === 'manager') {
      if (!req.user.countryId) return res.status(403).json({message:'Aucun pays autorisé.'});
      filter.countryId = req.user.countryId;
    }
  }
  if (status) filter.status = status;
  if (category) filter.category = new RegExp(`^${category.trim()}$`, 'i');
  if (certified === 'true') filter.certified = true;
  else if (certified === 'false') filter.certified = false;
  if (search) {
    const matcher = new RegExp(search.trim(), 'i');
    filter.$or = [{ title: matcher }, { description: matcher }];
  }

  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.max(1, Math.min(50, Number(limit) || 20));
  const skip = (pageNumber - 1) * pageSize;

  const sortOptions = {
    recent: { createdAt: -1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
    discount: { discount: -1, createdAt: -1 }
  };

  const usersProjection =
    'name email phone accountType shopName shopAddress shopLogo city country shopVerified slug';

  const [items, filteredTotal, statusCountsRaw, certifiedCount, overallTotal, topCategoriesRaw] =
    await Promise.all([
      Product.find(filter)
        .sort(sortOptions[sort] || sortOptions.recent)
        .skip(skip)
        .limit(pageSize)
        .populate('user', usersProjection)
        .populate('payment')
        .populate('certifiedBy', 'name email')
        .lean(),
      Product.countDocuments(filter),
      Product.aggregate([{ $match: { ...(countryFilter || {}) } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      Product.countDocuments({ certified: true, ...(countryFilter || {}) }),
      Product.countDocuments({ ...(countryFilter || {}) }),
      Product.aggregate([
        { $match: { ...(countryFilter || {}) } },
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 6 }
      ])
    ]);

  await ensureModelSlugsForItems({ Model: Product, items, sourceValueKey: 'title' });

  const statusCounts = statusCountsRaw.reduce((acc, entry) => {
    if (!entry?._id) return acc;
    acc[entry._id] = entry.count;
    return acc;
  }, {});

  const stats = {
    totalProducts: overallTotal,
    statusCounts,
    certifiedCount,
    uncertifiedCount: Math.max(0, overallTotal - certifiedCount),
    topCategories: topCategoriesRaw
      .filter((entry) => entry && entry._id)
      .map((entry) => ({ category: entry._id, count: entry.count }))
  };

  res.json({
    items,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total: filteredTotal,
      pages: Math.max(1, Math.ceil(filteredTotal / pageSize))
    },
    stats
  });
});

export const getProductHistory = asyncHandler(async (req, res) => {
  const query = buildIdentifierQuery(req.params.id);
  const product = await Product.findOne(query).select('_id');
  if (!product) {
    return res.status(404).json({ message: 'Produit introuvable.' });
  }

  const logs = await ProductAuditLog.find({ product: product._id })
    .sort({ createdAt: -1 })
    .populate('performedBy', 'name email role')
    .lean();

  res.json(
    logs.map((log) => ({
      id: log._id.toString(),
      action: log.action,
      performedBy: log.performedBy
        ? {
            id: log.performedBy._id.toString(),
            name: log.performedBy.name,
            email: log.performedBy.email,
            role: log.performedBy.role
          }
        : null,
      details: log.details || {},
      createdAt: log.createdAt
    }))
  );
});

export const getProductById = asyncHandler(async (req, res) => {
  const query = buildIdentifierQuery(req.params.id);
  const product = await Product.findOne(query).select(
    '+pendingPrice +pendingPriceBeforeDiscount +pendingDiscount +pendingListingAttributes +listingFeeRate +listingFeePaid +listingFeeRequired +listingFeeRemaining'
  );
  await ensureProductSlug(product);
  if (!product) return res.status(404).json({ message: 'Not found' });
  const isModerator =
    ['admin', 'founder', 'manager'].includes(req.user.role) ||
    req.user.canManageProducts === true;
  const canViewFeeReconciliation =
    isModerator || String(product.user) === String(req.user.id);

  if ((['disabled','scheduled'].includes(product.status)||product.scheduledPublishAt&&product.status!=='approved') && product.user.toString() !== req.user.id && !isModerator) {
    return res.status(403).json({ message: 'Forbidden' });
  }
  const payload = withCategoryCompatibility(product);
  if (!canViewFeeReconciliation) {
    delete payload.pendingPrice;
    delete payload.pendingPriceBeforeDiscount;
    delete payload.pendingDiscount;
    delete payload.pendingListingAttributes;
    delete payload.listingFeeRate;
    delete payload.listingFeePaid;
    delete payload.listingFeeRequired;
    delete payload.listingFeeRemaining;
  }
  payload.tags = await getEntityTags({ entityType: 'product', entityId: product._id, publicOnly: false });
  res.json(payload);
});

export const updateProduct = asyncHandler(async (req, res) => {
  const query = buildIdentifierQuery(req.params.id);
  const product = await Product.findOne(query).select(
    '+pendingPrice +pendingPriceBeforeDiscount +pendingDiscount +pendingListingAttributes +listingFeeRate +listingFeePaid +listingFeeRequired +listingFeeRemaining +listingPriceVersion +listingFeeCheckoutId'
  );
  await ensureProductSlug(product);
  if (!product) return res.status(404).json({ message: 'Not found' });
  if (
    product.user.toString() !== req.user.id &&
    !['admin', 'founder'].includes(String(req.user.role || ''))
  )
    return res.status(403).json({ message: 'Forbidden' });
  const pricingGuard = listingProductGuard(product);
  const wasApproved = product.status === 'approved';
  const hasApprovedPricing = wasApproved || isScheduledDraft(product) ||
    (product.status === 'disabled' && (product.listingFeeSettled || product.lastStatusBeforeDisable === 'approved'));
  const hadPriceProposal = Boolean(product.requiresAdditionalPayment && product.pendingPrice != null);
  const originalRevision = listingPriceVersion(product);
  const isProductOwner = String(product.user) === String(req.user.id);
  if (req.body.scheduledPublishAt !== undefined) editListingSchedule(product,req.body.scheduledPublishAt);
  const favoriteProductSnapshot = buildFavoriteProductSnapshot(product);
  const originalPriceState = {
    price: Number(product.price || 0),
    priceBeforeDiscount:
      product.priceBeforeDiscount === undefined || product.priceBeforeDiscount === null
        ? undefined
        : Number(product.priceBeforeDiscount),
    discount: Number(product.discount || 0),
    attributes: normalizeProductAttributes(product.attributes)
  };
  const originalProposalState = hadPriceProposal ? {
    price: Number(product.pendingPrice),
    priceBeforeDiscount: product.pendingPriceBeforeDiscount ?? undefined,
    discount: Number(product.pendingDiscount || 0),
    attributes: product.pendingListingAttributes == null ? originalPriceState.attributes : normalizeProductAttributes(product.pendingListingAttributes)
  } : originalPriceState;
  const originalProposalFingerprint = listingPricingFingerprint(originalProposalState);
  const originalVisibleFingerprint = listingPricingFingerprint(originalPriceState);
  const originalVariantFingerprint = listingPricingFingerprint({ attributes: originalPriceState.attributes });
  let priceChangeReconciliation = null;
  let priceChangeCancellation = false;
  const updatedFields = Object.keys(req.body || {});

  const seller =
    (await User.findById(req.user.id).select('shopVerified accountType restrictions')) || null;
  const isShop = seller?.accountType === 'shop';
  const isVerifiedShop = isShop && Boolean(seller?.shopVerified);
  if (!seller) {
    return res.status(404).json({ message: 'Utilisateur introuvable' });
  }

  const titleToCheck = typeof req.body.title === 'string' ? req.body.title : product.title;
  const descriptionToCheck =
    typeof req.body.description === 'string' ? req.body.description : product.description;
  const prohibitedMatches = await detectProhibitedWords(titleToCheck, descriptionToCheck);
  if (prohibitedMatches.length) {
    return res.status(400).json({
      message: `Votre annonce contient des mots interdits (${prohibitedMatches.join(
        ', '
      )}). Veuillez les retirer avant de mettre à jour.`
    });
  }

  const previousDiscount = Number(originalProposalState.discount || 0);
  const {
    title,
    description,
    brand,
    tagIds,
    aiTagIds,
    price,
    category,
    categoryId,
    subcategoryId,
    discount,
    onlineExclusive,
    condition,
    installmentEnabled,
    installmentMinAmount,
    installmentDuration,
    installmentStartDate,
    installmentEndDate,
    installmentLatePenaltyRate,
    installmentMaxMissedPayments,
    installmentRequireGuarantor,
    wholesaleEnabled,
    wholesaleTiers,
    quotationEnabled,
    warrantyEnabled,
    warrantyPeriodValue,
    warrantyPeriodUnit,
    deliveryAvailable,
    pickupAvailable,
    deliveryFee,
    deliveryFeeEnabled,
    attributes,
    physical,
    socialVideoUrl,
    imageDescriptions,
    perishableStartDate,
    perishableEndDate
  } = req.body;

  const hasTagPayload = tagIds !== undefined;
  const validatedTagIds = hasTagPayload
    ? await validateTagSelection(tagIds, { publicOnly: true })
    : null;
  const hasAiTagPayload = aiTagIds !== undefined;
  const validatedAiTagIds = hasAiTagPayload
    ? await validateTagSelection(aiTagIds, { publicOnly: true, enforceManualLimit: false })
    : null;

  if (perishableStartDate !== undefined || perishableEndDate !== undefined) {
    return res.status(400).json({
      message: 'La date de péremption d’un produit ne peut pas être modifiée après sa création.'
    });
  }

  if (title) product.title = title;
  if (description) product.description = description;
  if (brand !== undefined) product.brand = String(brand || '').trim();

  if (socialVideoUrl !== undefined) {
    const normalizedSocialVideoUrl = await normalizeSocialVideoUrl(socialVideoUrl);
    if (normalizedSocialVideoUrl === null) {
      return res.status(400).json({ message: 'Lien vidéo invalide. Utilisez un lien Facebook ou TikTok.' });
    }
    product.socialVideoUrl = normalizedSocialVideoUrl;
  }

  if (hadPriceProposal) {
    product.price = originalProposalState.price;
    product.priceBeforeDiscount = originalProposalState.priceBeforeDiscount;
    product.discount = originalProposalState.discount;
    product.attributes = originalProposalState.attributes;
  }
  let nextBasePrice = Number(product.priceBeforeDiscount ?? product.price ?? 0);
  const hasPricePayload = price !== undefined;
  if (hasPricePayload) {
    const parsedPrice = Number(price);
    if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
      return res.status(400).json({ message: 'Invalid price value' });
    }
    nextBasePrice = parsedPrice;
  }

  const categoryPayloadProvided =
    category !== undefined || categoryId !== undefined || subcategoryId !== undefined;
  if (categoryPayloadProvided) {
    const categorySelection = await resolveCategorySelection({
      category: category !== undefined ? category : product.category,
      categoryId: categoryId !== undefined ? categoryId : product.categoryId,
      subcategoryId: subcategoryId !== undefined ? subcategoryId : product.subcategoryId,
      fallbackCategoryName: normalizeCategoryText(product.legacyCategoryName || product.category || ''),
      fallbackSubcategoryName: normalizeCategoryText(product.legacySubcategoryName || '')
    });
    if (!categorySelection.valid || !categorySelection.category) {
      return res.status(400).json({ message: categorySelection.message || 'Catégorie invalide.' });
    }
    product.category = categorySelection.category;
    product.categoryId = categorySelection.categoryId;
    product.subcategoryId = categorySelection.subcategoryId;
    product.legacyCategoryName = categorySelection.legacyCategoryName;
    product.legacySubcategoryName = categorySelection.legacySubcategoryName;
  }

  let promotionApplied = false;
  if (discount !== undefined) {
    const parsed = Number(discount);
    if (Number.isNaN(parsed) || parsed < 0 || parsed >= 100) {
      return res.status(400).json({ message: 'Discount must be between 0 and 100' });
    }
    const basePrice = nextBasePrice;
    if (parsed > 0) {
      product.priceBeforeDiscount = basePrice;
      product.price = Number((basePrice * (1 - parsed / 100)).toFixed(2));
      product.discount = parsed;
      if (parsed !== previousDiscount) {
        promotionApplied = true;
      }
    } else {
      product.price = basePrice;
      product.priceBeforeDiscount = undefined;
      product.discount = 0;
    }
  } else if (hasPricePayload) {
    if (Number(product.discount || 0) > 0) {
      product.priceBeforeDiscount = nextBasePrice;
      product.price = Number((nextBasePrice * (1 - Number(product.discount || 0) / 100)).toFixed(2));
    } else {
      product.price = nextBasePrice;
      product.priceBeforeDiscount = undefined;
    }
  }

  if (condition) {
    const normalized = condition.toString().toLowerCase();
    if (normalized === 'new' || normalized === 'used') {
      product.condition = normalized;
    }
  }

  const hasInstallmentPayload = [
    installmentEnabled,
    installmentMinAmount,
    installmentDuration,
    installmentStartDate,
    installmentEndDate,
    installmentLatePenaltyRate,
    installmentMaxMissedPayments,
    installmentRequireGuarantor
  ].some((value) => value !== undefined);

  if (hasInstallmentPayload) {
    const targetEnabled =
      installmentEnabled !== undefined ? installmentEnabled : product.installmentEnabled;
    const installmentConfig = validateInstallmentConfig({
      installmentEnabled: targetEnabled,
      installmentMinAmount:
        installmentMinAmount !== undefined ? installmentMinAmount : product.installmentMinAmount,
      installmentDuration:
        installmentDuration !== undefined ? installmentDuration : product.installmentDuration,
      installmentStartDate:
        installmentStartDate !== undefined ? installmentStartDate : product.installmentStartDate,
      installmentEndDate:
        installmentEndDate !== undefined ? installmentEndDate : product.installmentEndDate,
      installmentLatePenaltyRate:
        installmentLatePenaltyRate !== undefined
          ? installmentLatePenaltyRate
          : product.installmentLatePenaltyRate,
      installmentMaxMissedPayments:
        installmentMaxMissedPayments !== undefined
          ? installmentMaxMissedPayments
          : product.installmentMaxMissedPayments,
      installmentRequireGuarantor:
        installmentRequireGuarantor !== undefined
          ? installmentRequireGuarantor
          : product.installmentRequireGuarantor,
      price: product.price,
      isShop
    });
    if (!installmentConfig.valid) {
      return res.status(400).json({ message: installmentConfig.message });
    }
    if (installmentConfig.normalized.installmentEnabled && !product.installmentEnabled) {
      await assertInstallmentFeature(req.user, product.countryId);
    }
    Object.assign(product, installmentConfig.normalized);
    if (installmentConfig.normalized.installmentEnabled) {
      product.installmentSuspendedAt = null;
    }
  }

  const hasWholesalePayload = [wholesaleEnabled, wholesaleTiers].some(
    (value) => value !== undefined
  );
  if (hasWholesalePayload) {
    const requestedEnabled = normalizeBoolean(
      wholesaleEnabled !== undefined ? wholesaleEnabled : product.wholesaleEnabled,
      Boolean(product.wholesaleEnabled)
    );
    const requestedTiers = normalizeWholesaleTiers(
      wholesaleTiers !== undefined ? wholesaleTiers : product.wholesaleTiers
    );
    if (!isShop && (requestedEnabled || requestedTiers.length > 0)) {
      return res.status(403).json({
        message: 'Seules les boutiques peuvent activer ou modifier la vente en gros.'
      });
    }
    const wholesaleConfig = validateWholesaleConfig({
      wholesaleEnabled: requestedEnabled,
      wholesaleTiers: requestedTiers,
      minQtyFloor: 2,
      maxTiers: 10
    });
    if (!wholesaleConfig.valid) {
      return res.status(400).json({ message: wholesaleConfig.message });
    }
    Object.assign(product, wholesaleConfig.normalized);
  }

  if (quotationEnabled !== undefined) {
    product.quotationEnabled = normalizeBoolean(quotationEnabled, true);
  }

  if (onlineExclusive !== undefined) {
    const requested = normalizeBoolean(onlineExclusive, false);
    if (requested && (!isShop || !isProductOwner)) {
      return res.status(403).json({ message: 'Seule la boutique propriétaire peut activer une exclusivité HDMarket.' });
    }
    product.onlineExclusive = requested;
  }

  const hasWarrantyPayload = [warrantyEnabled, warrantyPeriodValue, warrantyPeriodUnit].some(
    (value) => value !== undefined
  );
  if (hasWarrantyPayload) {
    const warrantyConfig = resolveWarrantyConfig({
      warrantyEnabled: warrantyEnabled !== undefined ? warrantyEnabled : product.warrantyEnabled,
      warrantyPeriodValue:
        warrantyPeriodValue !== undefined ? warrantyPeriodValue : product.warrantyPeriodValue,
      warrantyPeriodUnit: warrantyPeriodUnit !== undefined ? warrantyPeriodUnit : product.warrantyPeriodUnit,
      current: product
    });
    if (!warrantyConfig.valid) {
      return res.status(400).json({ message: warrantyConfig.message });
    }
    product.warrantyEnabled = warrantyConfig.warrantyEnabled;
    product.warrantyPeriodValue = warrantyConfig.warrantyPeriodValue;
    product.warrantyPeriodUnit = warrantyConfig.warrantyPeriodUnit;
  }

  const hasDeliveryPayload = [
    deliveryAvailable,
    pickupAvailable,
    deliveryFee,
    deliveryFeeEnabled
  ].some((value) => value !== undefined);

  if (hasDeliveryPayload) {
    const deliveryConfig = resolveDeliveryConfig({
      deliveryAvailable,
      pickupAvailable,
      deliveryFee,
      deliveryFeeEnabled,
      current: product
    });
    if (!deliveryConfig.valid) {
      return res.status(400).json({ message: deliveryConfig.message });
    }
    Object.assign(product, deliveryConfig.normalized);
  }

  if (attributes !== undefined) {
    product.attributes = normalizeProductAttributes(attributes);
  }

  if (physical !== undefined) {
    product.physical = normalizeProductPhysical(physical);
  }

  const proposedPricingState = {
    price: Number(product.price || 0), priceBeforeDiscount: product.priceBeforeDiscount,
    discount: Number(product.discount || 0), attributes: normalizeProductAttributes(product.attributes)
  };
  const proposedFingerprint = listingPricingFingerprint(proposedPricingState);
  const pricingChanged = proposedFingerprint !== originalProposalFingerprint;
  const variantPricingChanged = listingPricingFingerprint({ attributes: proposedPricingState.attributes }) !== originalVariantFingerprint;
  const returnsToVisiblePrice = proposedFingerprint === originalVisibleFingerprint;
  const restoreVisiblePricing = ({ restoreAttributes = false } = {}) => {
    product.price = originalPriceState.price;
    product.priceBeforeDiscount = originalPriceState.priceBeforeDiscount;
    product.discount = originalPriceState.discount;
    if (restoreAttributes) product.attributes = originalPriceState.attributes;
    promotionApplied = false;
  };
  const lockedMessage = 'Un paiement est en cours de vérification. Attendez sa confirmation ou son échec avant de modifier les prix ou variantes.';
  if (pricingChanged && (product.listingFeeStatus === 'UNDER_REVIEW' || product.listingFeeCheckoutId)) {
    return res.status(409).json({ message: lockedMessage });
  }
  // Historical initial payments/checkouts did not hold an explicit lock.
  if (pricingChanged && !hasApprovedPricing) {
    const [manualPending, providerPending] = await Promise.all([
      Payment.exists({ product: product._id, status: { $in: ['waiting', 'SUBMITTED', 'PENDING_PAYMENT', 'UNDER_REVIEW'] } }),
      PawaPayCheckout.exists({ product: product._id, purpose: 'LISTING_FEE_FUNDING', $or: [
        { status: { $in: ['CREATED', 'WAITING_PAYMENT', 'PROCESSING'] } },
        { paymentState: 'CONFIRMED', autoValidationState: { $in: ['PENDING', 'PROCESSING', 'FAILED'] } }
      ] })
    ]);
    if (manualPending || providerPending) return res.status(409).json({ message: lockedMessage });
  }
  if (pricingChanged && hadPriceProposal) {
    const existingProposal = await ListingFeePayment.findOne({ productId: product._id, status: 'PENDING' });
    if (existingProposal?.submittedAt) return res.status(409).json({ message: lockedMessage });
    if (existingProposal?.pawaPayCheckoutId) {
      const previous = await PawaPayCheckout.findOne({ checkoutId: existingProposal.pawaPayCheckoutId });
      if (!previous || !['FAILED','CANCELLED','EXPIRED'].includes(previous.status) || previous.paymentState === 'CONFIRMED' ||
          ['AMOUNT_MISMATCH','CURRENCY_MISMATCH'].includes(previous.failureReason?.failureCode)) return res.status(409).json({ message: lockedMessage });
      await ListingFeePayment.updateOne({ _id: existingProposal._id, status: 'PENDING', submittedAt: null,
        pawaPayCheckoutId: existingProposal.pawaPayCheckoutId }, { $set: { pawaPayCheckoutId: '', paymentMethod: '' } });
    }
  }
  if (pricingChanged) product.listingPriceVersion = originalRevision + 1;
  if (hasApprovedPricing && (pricingChanged || hadPriceProposal)) {
    if (hadPriceProposal && !pricingChanged) {
      if (product.pendingListingAttributes != null) product.pendingListingAttributes = proposedPricingState.attributes;
      restoreVisiblePricing({ restoreAttributes: product.pendingListingAttributes != null });
    } else {
      const configuredRate = await getListingCommissionRate(product.countryId);
      const rate = configuredRate / 100;
      const oldReferencePrice = getHighestProductPrice({ basePrice: originalPriceState.price, productAttributes: originalPriceState.attributes });
      const proposedReferencePrice = getHighestProductPrice({ basePrice: proposedPricingState.price, productAttributes: proposedPricingState.attributes });
      const oldFee = calculateListingFee({ price: oldReferencePrice, rate: normalizeListingFeeRate(product.listingFeeRate, configuredRate) }).requiredFee;
      let paidFee = roundMoney(product.listingFeePaid || 0);
      if (paidFee <= 0) {
        const verifiedPayments = await Payment.find({ product: product._id, paymentType: 'LISTING_FEE', status: { $in: ['verified', 'VERIFIED'] } })
          .select('commissionBaseAmount commissionDueAmount amountPaid amount').lean();
        paidFee = roundMoney(verifiedPayments.reduce((sum, payment) => sum +
          Number(payment.commissionBaseAmount || payment.commissionDueAmount || payment.amountPaid || payment.amount || 0), 0));
        if (paidFee <= 0 && product.listingFeeSettled) paidFee = oldFee;
      }

      const clearProposal = () => {
        product.pendingPrice = null;
        product.pendingPriceBeforeDiscount = null;
        product.pendingDiscount = null;
        product.pendingListingAttributes = undefined;
        product.listingFeeRemaining = 0;
        product.requiresAdditionalPayment = false;
        product.priceChangeApprovedAt = new Date();
        priceChangeCancellation = hadPriceProposal;
      };
      if (hadPriceProposal && returnsToVisiblePrice) {
        product.approvedPrice = originalPriceState.price;
        clearProposal();
        product.listingFeeRequired = paidFee;
        product.listingFeePaid = paidFee;
        product.listingFeeStatus = paidFee > 0 ? 'PAID' : 'NOT_REQUIRED';
        restoreVisiblePricing();
      } else {
        const fee = calculateListingFee({ price: proposedReferencePrice, rate, paid: paidFee });
        // Existing settled listings are not retroactively charged because the
        // commission changed; a new top-up requires an increase in reference price.
        const needsTopUp = proposedReferencePrice > oldReferencePrice + 0.001 && fee.remainingFee > 0;
        product.listingFeeRate = rate;
        product.listingFeePaid = paidFee;
        product.listingFeeRequired = needsTopUp ? fee.requiredFee : Math.min(fee.requiredFee, paidFee);
        if (needsTopUp) {
          product.approvedPrice = originalPriceState.price;
          product.pendingPrice = proposedPricingState.price;
          product.pendingPriceBeforeDiscount = proposedPricingState.priceBeforeDiscount ?? null;
          product.pendingDiscount = proposedPricingState.discount;
          product.pendingListingAttributes = variantPricingChanged ? proposedPricingState.attributes : undefined;
          product.priceChangeRequestedAt = new Date();
          product.listingFeeRemaining = fee.remainingFee;
          product.requiresAdditionalPayment = true;
          product.listingFeeStatus = 'PAYMENT_REQUIRED';
          restoreVisiblePricing({ restoreAttributes: variantPricingChanged });
          priceChangeReconciliation = {
            oldPrice: originalPriceState.price, newPrice: proposedPricingState.price,
            listingPriceVersion: originalRevision + 1, oldFee, requiredFee: fee.requiredFee, remainingFee: fee.remainingFee
          };
        } else {
          product.approvedPrice = proposedPricingState.price;
          clearProposal();
          product.listingFeeStatus = product.listingFeeRequired > 0 ? 'PAID' : 'NOT_REQUIRED';
        }
      }
    }
  } else if (!hasApprovedPricing && pricingChanged) {
    const rate = (await getListingCommissionRate(product.countryId)) / 100;
    const fee = calculateListingFee({ price: getHighestProductPrice({ basePrice: product.price, productAttributes: product.attributes }), rate, paid: 0 });
    product.listingFeeRate = rate;
    product.listingFeeRequired = fee.requiredFee;
    product.listingFeeRemaining = fee.remainingFee;
    product.listingFeeStatus = fee.requiredFee > 0 ? 'PAYMENT_REQUIRED' : 'NOT_REQUIRED';
  }

  if (product.pendingListingAttributes != null) {
    const order = req.body?.imageOrder === undefined ? null : parseProductImageOrder(req.body.imageOrder);
    const hasStagedPhotos = key => {
      const raw = req.body?.[key];
      if (raw == null || raw === '') return false;
      try { const list = typeof raw === 'string' ? JSON.parse(raw) : raw; return !Array.isArray(list) || list.length > 0; }
      catch { return true; }
    };
    const galleryChanged = Boolean(
      req.body?.removeImages || req.body?.imageReplacementTargets || hasStagedPhotos('stagedImageKeys') || hasStagedPhotos('stagedEditedImageKeys') ||
      getUploadedFiles(req.files, 'images').length || getUploadedFiles(req.files, 'editedImages').length ||
      (order && order.some((entry, index) => entry !== index))
    );
    if (galleryChanged) return res.status(409).json({ message: 'Pour conserver les prix liés à chaque photo, enregistrez vos photos séparément avant la modification tarifaire ou finalisez le complément de publication. Votre annonce actuelle reste inchangée.' });
  }
  const removeImagesRaw = req.body?.removeImages;
  const removeImagesList = Array.isArray(removeImagesRaw)
    ? removeImagesRaw
    : removeImagesRaw
    ? [removeImagesRaw]
    : [];
  const photos = photoRatioIndex(product.images, product.imageRatios);
  if (removeImagesList.length) {
    const removeSet = new Set(removeImagesList);
    const currentImages = Array.isArray(product.images) ? product.images : [];
    product.imageDescriptions = removeDescriptionsForImages(
      currentImages,
      product.imageDescriptions,
      removeSet
    );
    product.images = currentImages.filter((image) => !removeSet.has(image));
    if (req.body?.imageOrder !== undefined && attributes === undefined) {
      // Clients omitting attributes retain the existing variant links.
      const retainedIndices = currentImages.flatMap((image, index) => removeSet.has(image) ? [] : [index]);
      product.attributes = remapProductPhotoVariants(Array.from(product.attributes || []), retainedIndices);
    }
  }

  const imageFiles = getUploadedFiles(req.files, 'images');
  const editedImageFiles = getUploadedFiles(req.files, 'editedImages');
  const videoFiles = getUploadedFiles(req.files, 'video');
  const stagedVideoKey = req.body.stagedVideoKey;
  if (stagedVideoKey && videoFiles.length) return res.status(400).json({ message: 'Choisissez un seul mode d’envoi de la vidéo.' });
  let stagedVideoRecord = null;
  const pdfFiles = getUploadedFiles(req.files, 'pdf');
  const stagedKeys = parseStagedKeys(req.body.stagedImageKeys);
  const stagedEditedKeys = parseStagedKeys(req.body.stagedEditedImageKeys);
  if ((imageFiles.length && stagedKeys.length) || (editedImageFiles.length && stagedEditedKeys.length) || stagedEditedKeys.some(key => stagedKeys.includes(key))) {
    return res.status(400).json({ message: 'Références photos incompatibles.' });
  }
  const imageCount = imageFiles.length + stagedKeys.length;
  const editedCount = editedImageFiles.length + stagedEditedKeys.length;
  const hasUploads = Boolean(stagedVideoKey) || imageCount + editedCount + videoFiles.length + pdfFiles.length > 0;
  const hasMultipartUploads = imageFiles.length + editedImageFiles.length + videoFiles.length + pdfFiles.length > 0;
  const stagedRecords = [];
  const stageCountryId = stagedKeys.length || stagedEditedKeys.length || stagedVideoKey ? product.countryId || (await ensureDefaultCountry())._id : null;
  const imageOrder = req.body?.imageOrder === undefined ? undefined : parseProductImageOrder(
    req.body.imageOrder, product.images.length + imageCount
  );
  if (imageOrder === null) {
    return res.status(409).json({
      message: 'Les photos ont changé depuis l’ouverture de cette annonce. Actualisez-la avant de modifier la couverture.'
    });
  }

  if (hasUploads && isRestricted(seller, 'canUploadImages')) {
    return res.status(403).json({
      message: getRestrictionMessage('canUploadImages'),
      restrictionType: 'canUploadImages'
    });
  }

  if (videoFiles.length > 1) {
    return res.status(400).json({
      message: 'Vous ne pouvez importer qu’une seule vidéo par annonce.'
    });
  }

  if (pdfFiles.length > 1) {
    return res.status(400).json({
      message: 'Vous ne pouvez importer qu’un seul document PDF par annonce.'
    });
  }

  if ((stagedVideoKey || videoFiles.length) && !isVerifiedShop) {
    return res.status(403).json({
      message: 'Seules les boutiques certifiées peuvent ajouter une vidéo produit.'
    });
  }

  if (pdfFiles.length && !isShop) {
    return res.status(403).json({
      message: 'Seules les boutiques peuvent ajouter un document PDF.'
    });
  }

  if (hasMultipartUploads && !isCloudinaryConfigured()) {
    return res
      .status(503)
      .json({ message: 'Cloudinary n’est pas configuré. Définissez CLOUDINARY_* pour publier des médias.' });
  }

  if (imageCount) {
    const existingImages = Array.isArray(product.images) ? product.images : [];
    const maxProductImages = await resolveMaxProductImages();
    const remainingSlots = maxProductImages - existingImages.length;
    if (remainingSlots <= 0) {
      return res.status(400).json({
        message: `Nombre maximal de photos atteint (${maxProductImages}).`
      });
    }
    if (imageCount > remainingSlots) {
      return res.status(400).json({
        message: `Vous ne pouvez ajouter que ${remainingSlots} photo(s) supplémentaire(s).`
      });
    }
    try {
      let uploaded;
      if (stagedKeys.length) {
        const records = await resolveStagedPhotos({userId:req.user.id,countryId:stageCountryId,keys:stagedKeys,photos});
        if (records.some(record=>existingImages.includes(record.url))) return res.status(409).json({message:'Cette photo a déjà été enregistrée. Actualisez cette annonce.',code:'PHOTO_ALREADY_ATTACHED'});
        stagedRecords.push(...records);uploaded=records.map(record=>record.url);
      } else uploaded=await Promise.all(imageFiles.map(file=>uploadProductMedia(file,{photos})));
      product.images = [...existingImages, ...uploaded];
      product.imageDescriptions = [
        ...normalizeImageDescriptions(product.imageDescriptions, existingImages.length),
        ...uploaded.map(() => '')
      ];
      let newImageStudioMetadata = [];
      try {
        const parsed = JSON.parse(String(req.body?.newImageStudioMetadata || '[]'));
        newImageStudioMetadata = Array.isArray(parsed) ? parsed : [];
      } catch {
        newImageStudioMetadata = [];
      }
      const metadataEntries = uploaded.flatMap((editedImage, index) => {
        const metadata = newImageStudioMetadata[index];
        return metadata && typeof metadata === 'object'
          ? [{ ...metadata, editedImage, editedAt: new Date(), editedBy: req.user.id }]
          : [];
      });
      if (metadataEntries.length) {
        const previousMetadata = Array.isArray(product.imageStudioMetadata) ? product.imageStudioMetadata : [];
        product.imageStudioMetadata = [...previousMetadata, ...metadataEntries].slice(-100);
      }
    } catch (error) {
      if(error.status)return res.status(error.status).json({message:error.message,code:error.code});
      console.error('Erreur upload images produit', error);
      return res.status(500).json({ message: 'Erreur lors de l’upload des images.' });
    }
  }

  if (editedCount) {
    const blockedImage = editedImageFiles
      .map((file) => imageStudioService.analyze(file))
      .find((analysis) => analysis.compliance?.status === 'blocked');
    if (blockedImage) {
      return res.status(422).json({
        message: blockedImage.compliance.violations?.[0] || 'Une photo éditée n’est pas conforme.',
        compliance: blockedImage.compliance
      });
    }
    let replacementTargets = [];
    let studioMetadata = [];
    try {
      replacementTargets = JSON.parse(String(req.body?.imageReplacementTargets || '[]'));
      studioMetadata = JSON.parse(String(req.body?.imageStudioMetadata || '[]'));
    } catch {
      return res.status(400).json({ message: 'Métadonnées Image Studio invalides.' });
    }
    if (!Array.isArray(replacementTargets) || replacementTargets.length !== editedCount) {
      return res.status(400).json({ message: 'Chaque photo éditée doit cibler une image existante.' });
    }
    const uniqueTargets = new Set(replacementTargets);
    if (uniqueTargets.size !== replacementTargets.length) {
      return res.status(400).json({ message: 'Une image ne peut être remplacée qu’une fois.' });
    }
    const currentImages = Array.isArray(product.images) ? [...product.images] : [];
    if (replacementTargets.some((target) => !currentImages.includes(target))) {
      return res.status(400).json({ message: 'Une image à remplacer ne fait plus partie de ce produit.' });
    }
    try {
      let uploaded;
      if(stagedEditedKeys.length){
        const records=await resolveStagedPhotos({userId:req.user.id,countryId:stageCountryId,keys:stagedEditedKeys,photos,edited:true});
        stagedRecords.push(...records);uploaded=records.map(record=>record.url);
      } else uploaded=await Promise.all(editedImageFiles.map(file=>uploadProductMedia(file,{photos})));
      replacementTargets.forEach((target, index) => {
        const imageIndex = currentImages.indexOf(target);
        currentImages[imageIndex] = uploaded[index];
      });
      product.images = currentImages;
      const previousMetadata = Array.isArray(product.imageStudioMetadata) ? product.imageStudioMetadata : [];
      product.imageStudioMetadata = [
        ...previousMetadata,
        ...uploaded.map((editedImage, index) => ({
          ...(studioMetadata[index] && typeof studioMetadata[index] === 'object' ? studioMetadata[index] : {}),
          originalImage: replacementTargets[index],
          editedImage,
          editedAt: new Date(),
          editedBy: req.user.id
        }))
      ].slice(-100);
    } catch (error) {
      if(error.status)return res.status(error.status).json({message:error.message,code:error.code});
      console.error('Erreur remplacement Image Studio', error);
      return res.status(500).json({ message: 'Erreur lors de l’enregistrement des photos éditées.' });
    }
  }

  if (req.body?.removeVideo === true || req.body?.removeVideo === 'true') {
    product.video = undefined;
  }

  if (req.body?.removePdf === true || req.body?.removePdf === 'true') {
    product.pdf = undefined;
  }

  if (stagedVideoKey) {
    try {
      stagedVideoRecord = await resolveStagedVideo({ userId: req.user.id, countryId: stageCountryId, key: stagedVideoKey, muted: isVideoMutedRequest(req.body) });
      product.video = stagedVideoRecord.url;
    } catch (error) {
      if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
      throw error;
    }
  } else if (videoFiles.length) {
    const [videoFile] = videoFiles;
    if (!isVideoFile(videoFile.mimetype)) {
      return res.status(400).json({ message: 'Le fichier doit être une vidéo valide.' });
    }
    try {
      product.video = await uploadProductMedia(videoFile, { stripAudio: isVideoMutedRequest(req.body) });
    } catch (error) {
      console.error('Erreur upload vidéo produit', error);
      return res.status(500).json({ message: 'Erreur lors de l’upload de la vidéo.' });
    }
  }

  if (pdfFiles.length) {
    const [pdfFile] = pdfFiles;
    if (!isPdfFile(pdfFile.mimetype)) {
      return res.status(400).json({ message: 'Le fichier doit être un PDF valide.' });
    }
    try {
      product.pdf = await uploadProductPdfFile(pdfFile);
    } catch (error) {
      console.error('Erreur upload PDF produit', error);
      return res.status(500).json({ message: 'Erreur lors de l’upload du PDF.' });
    }
  }

  if (imageDescriptions !== undefined) {
    product.imageDescriptions = normalizeImageDescriptions(
      imageDescriptions,
      Array.isArray(product.images) ? product.images.length : 0
    );
  }

  // Sellers can reorder photos in the form regardless of upload order. The
  // payload carries the display permutation of the final images array; apply
  // it last so removals, replacements, and appended uploads stay consistent.
  if (imageOrder !== undefined) applyProductImageOrder(product, imageOrder);

  if (product.isModified('images')) product.imageRatios = photos.ordered(product.images);
  await saveListingWithGuard(product, pricingGuard);
  await markPhotosAttached(stagedRecords);
  await markVideoAttached(stagedVideoRecord);

  if (priceChangeCancellation) {
    await ListingFeePayment.updateMany(
      {
        productId: product._id, status: 'PENDING', submittedAt: null, pawaPayCheckoutId: { $in: [null, ''] },
        $or: [{ listingPriceVersion: { $lte: originalRevision } }, { listingPriceVersion: null }]
      },
      {
        $set: {
          status: 'REJECTED',
          validatedAt: new Date(),
          validatedBy: req.user.id
        }
      }
    );
  }

  if (priceChangeReconciliation) {
    const existingPending = await ListingFeePayment.findOne({
      productId: product._id,
      status: 'PENDING'
    });
    if (existingPending?.submittedAt || existingPending?.pawaPayCheckoutId) {
      return res.status(409).json({
        message: 'Le complément précédent est déjà en cours de vérification.'
      });
    }
    if (existingPending) {
      const updated = await ListingFeePayment.updateOne({
        _id: existingPending._id, status: 'PENDING', submittedAt: null, pawaPayCheckoutId: { $in: [null, ''] },
        $or: [{ listingPriceVersion: { $lte: priceChangeReconciliation.listingPriceVersion } }, { listingPriceVersion: null }]
      }, { $set: {
        ...priceChangeReconciliation, sellerId: product.user, amountPaid: 0, paymentMethod: '',
        transactionReference: '', payerName: '', submittedAt: null, validatedAt: null, validatedBy: null
      } });
      if (!updated.matchedCount) return res.status(409).json({ message: 'Le complément a changé pendant l’enregistrement. Actualisez cette annonce.' });
    } else {
      await ListingFeePayment.create({
        productId: product._id,
        sellerId: product.user,
        ...priceChangeReconciliation
      });
    }
  }

  if (hasTagPayload) {
    await replaceEntityTags({
      entityType: 'product',
      entityId: product._id,
      tagIds: validatedTagIds,
      source: 'manual',
      assignedBy: req.user.id,
      publicOnly: true
    });
    product.tags = validatedTagIds;
  }
  if (hasAiTagPayload) {
    await replaceEntityTags({
      entityType: 'product',
      entityId: product._id,
      tagIds: validatedAiTagIds,
      source: 'ai',
      assignedBy: req.user.id,
      publicOnly: true
    });
  }
  if (hasTagPayload || hasAiTagPayload) {
    const tagProjection = await Product.findById(product._id).select('tags').lean();
    product.tags = Array.isArray(tagProjection?.tags) ? tagProjection.tags : [];
  }

  await logProductAction({
    productId: product._id,
    action: 'updated',
    performedBy: req.user.id,
    details: {
      updatedFields
    }
  });

  if (isProductOwner && wasApproved && product.status === 'approved') {
    try {
      await notifyFavoritersOfProductUpdate({
        product,
        actorId: req.user.id,
        previousSnapshot: favoriteProductSnapshot,
        // Favoriters already receive the more specific promotion notification below.
        suppress: promotionApplied && product.discount > 0
      });
    } catch (error) {
      // The product was already saved; a notification outage must not turn the
      // successful edit into a misleading 500 response for the owner.
      console.error('[product-update] Unable to notify favoriters', error);
    }
  }

  if (promotionApplied && product.discount > 0) {
    await createNotification({
      userId: product.user,
      actorId: req.user.id,
      productId: product._id,
      type: 'promotional',
      metadata: {
        discount: product.discount
      },
      allowSelf: String(product.user) === req.user.id
    });

    const followers = await User.find({ favorites: product._id })
      .select('_id')
      .lean();

    if (followers.length) {
      const ops = followers
        .filter((follower) => String(follower._id) !== String(req.user.id))
        .map((follower) =>
          createNotification({
            userId: follower._id,
            actorId: req.user.id,
            productId: product._id,
            type: 'promotional',
            metadata: {
              discount: product.discount,
              productTitle: product.title || ''
            }
          })
        );
      if (ops.length) {
        await Promise.all(ops);
      }
    }
  }

  // Invalidate product cache before the seller reloads the updated listing.
  await invalidateProductCache();

  const responsePayload = withCategoryCompatibility(product);
  delete responsePayload.listingPriceVersion;
  delete responsePayload.listingFeeCheckoutId;
  responsePayload.tags = await getEntityTags({ entityType: 'product', entityId: product._id, publicOnly: false });
  res.json(responsePayload);
});

export const deleteProduct = asyncHandler(async (req, res) => {
  const query = buildIdentifierQuery(req.params.id);
  const product = await Product.findOne(query);
  await ensureProductSlug(product);
  if (!product) return res.status(404).json({ message: 'Not found' });
  if (
    product.user.toString() !== req.user.id &&
    !['admin', 'founder'].includes(String(req.user.role || ''))
  )
    return res.status(403).json({ message: 'Forbidden' });

  await logProductAction({
    productId: product._id,
    action: 'deleted',
    performedBy: req.user.id,
    details: { title: product.title }
  });

  await removeAllEntityTags({ entityType: 'product', entityId: product._id });
  await product.deleteOne();
  
  // Invalidate product cache after deletion
  invalidateProductCache();
  
  res.json({ message: 'Deleted' });
});

export const disableProduct = asyncHandler(async (req, res) => {
  const query = buildIdentifierQuery(req.params.id);
  const product = await Product.findOne(query).select('+listingPriceVersion +listingFeeCheckoutId');
  await ensureProductSlug(product);
  if (!product) return res.status(404).json({ message: 'Not found' });
  const isModerator =
    ['admin', 'founder', 'manager'].includes(req.user.role) ||
    req.user.canManageProducts === true;
  if (product.user.toString() !== req.user.id && !isModerator)
    return res.status(403).json({ message: 'Forbidden' });

  if (product.status === 'disabled' && !isModerator) return res.json(product);
  const guard = listingProductGuard(product);
  const previousStatus = product.status;
  if (product.status !== 'disabled') product.lastStatusBeforeDisable = product.status;
  product.status = 'disabled';
  product.disabledByAdmin = Boolean(product.disabledByAdmin || isModerator);
  await saveListingWithGuard(product, guard);

  await logProductAction({
    productId: product._id,
    action: 'disabled',
    performedBy: req.user.id,
    details: {
      previousStatus,
      disabledByAdmin: Boolean(isModerator)
    }
  });
  
  // Invalidate product cache after disable
  invalidateProductCache();
  
  res.json(product);
});

export const enableProduct = asyncHandler(async (req, res) => {
  const query = buildIdentifierQuery(req.params.id);
  const product = await Product.findOne(query).select('+listingPriceVersion +listingFeeCheckoutId').populate('payment', 'status');
  await ensureProductSlug(product);
  if (!product) return res.status(404).json({ message: 'Not found' });
  const isModerator =
    ['admin', 'founder', 'manager'].includes(req.user.role) ||
    req.user.canManageProducts === true;
  if (product.user.toString() !== req.user.id && !isModerator)
    return res.status(403).json({ message: 'Forbidden' });

  if ((product.disabledByAdmin || product.disabledBySuspension || product.disabledByAccountDeactivation) && !isModerator) {
    return res
      .status(403)
      .json({
        message:
          'Cette annonce a été désactivée par l\'administration. Merci de contacter un administrateur pour la réactiver.'
      });
  }

  if (product.status !== 'disabled') return res.json(product);
  const restoredStatus = restoredListingStatus(product);
  const guard = listingProductGuard(product);

  const previousStatus = product.status;
  product.status = restoredStatus;
  product.lastStatusBeforeDisable = null;
  product.disabledByAdmin = false;
  product.disabledBySuspension = false;
  product.disabledByAccountDeactivation = false;
  await saveListingWithGuard(product, guard);

  await logProductAction({
    productId: product._id,
    action: 'enabled',
    performedBy: req.user.id,
    details: {
      previousStatus,
      restoredStatus
    }
  });
  
  // Invalidate product cache after enable
  invalidateProductCache();
  
  res.json(product);
});

/**
 * Bulk enable products
 */
export const bulkEnableProducts = asyncHandler(async (req, res) => {
  const { productIds } = req.body;
  if (!Array.isArray(productIds) || productIds.length === 0) {
    return res.status(400).json({ message: 'Liste de produits requise.' });
  }

  const products = await Product.find({
    _id: { $in: productIds },
    user: req.user.id
  }).select('+listingPriceVersion +listingFeeCheckoutId').populate('payment', 'status');

  if (products.length === 0) {
    return res.status(404).json({ message: 'Aucun produit trouvé ou autorisé.' });
  }

  const productIdsToUpdate = products.map((p) => p._id);
  
  let reenabled = 0;
  for (const product of products) {
    if (product.status !== 'disabled' || product.disabledByAdmin || product.disabledBySuspension || product.disabledByAccountDeactivation) continue;
    const restoredStatus = restoredListingStatus(product);
    const guard = listingProductGuard(product);

    product.status = restoredStatus;
    product.lastStatusBeforeDisable = null;
    product.disabledByAdmin = false;
    product.disabledBySuspension = false;
    await saveListingWithGuard(product, guard);
    reenabled += 1;

    await logProductAction({
      productId: product._id,
      action: 'enabled',
      performedBy: req.user.id,
      details: {
        restoredStatus
      }
    });
  }

  await invalidateProductCache();
  res.json({
    message: `${reenabled} produit(s) réactivé(s) avec succès.`,
    count: reenabled
  });
});

/**
 * Bulk disable products
 */
export const bulkDisableProducts = asyncHandler(async (req, res) => {
  const { productIds } = req.body;
  if (!Array.isArray(productIds) || productIds.length === 0) {
    return res.status(400).json({ message: 'Liste de produits requise.' });
  }

  const products = await Product.find({
    _id: { $in: productIds },
    user: req.user.id
  }).select('+listingPriceVersion +listingFeeCheckoutId');

  if (products.length === 0) {
    return res.status(404).json({ message: 'Aucun produit trouvé ou autorisé.' });
  }

  const productIdsToUpdate = products.map((p) => p._id);
  
  let disabled = 0;
  for (const product of products) {
    if (product.status === 'disabled') continue;
    const guard = listingProductGuard(product);
    const previousStatus = product.status;
    product.lastStatusBeforeDisable = product.status;
    product.status = 'disabled';
    await saveListingWithGuard(product, guard);
    disabled += 1;

    await logProductAction({
      productId: product._id,
      action: 'disabled',
      performedBy: req.user.id,
      details: {
        previousStatus,
        disabledByAdmin: false
      }
    });
  }

  await invalidateProductCache();
  res.json({
    message: `${disabled} produit(s) désactivé(s) avec succès.`,
    count: disabled
  });
});

/**
 * Bulk delete products
 */
export const bulkDeleteProducts = asyncHandler(async (req, res) => {
  const { productIds } = req.body;
  if (!Array.isArray(productIds) || productIds.length === 0) {
    return res.status(400).json({ message: 'Liste de produits requise.' });
  }

  const products = await Product.find({
    _id: { $in: productIds },
    user: req.user.id
  });

  if (products.length === 0) {
    return res.status(404).json({ message: 'Aucun produit trouvé ou autorisé.' });
  }

  const productIdsToDelete = products.map((p) => p._id);

  await Promise.all(
    products.map((product) =>
      logProductAction({
        productId: product._id,
        action: 'deleted',
        performedBy: req.user.id,
        details: { title: product.title }
      })
    )
  );

  await Promise.all(
    productIdsToDelete.map((entityId) => removeAllEntityTags({ entityType: 'product', entityId }))
  );

  // Delete related comments and ratings
  await Promise.all([
    Comment.deleteMany({ product: { $in: productIdsToDelete } }),
    Rating.deleteMany({ product: { $in: productIdsToDelete } }),
    Product.deleteMany({ _id: { $in: productIdsToDelete } })
  ]);

  await invalidateProductCache();
  res.json({
    message: `${products.length} produit(s) supprimé(s) avec succès.`,
    count: products.length
  });
});

export const listBoostProductCandidatesAdmin = asyncHandler(async (req, res) => {
  const {
    q,
    page = 1,
    limit = 12,
    category,
    sort = 'boosted'
  } = req.query;
  const filter = { status: 'approved' };
  const boostedFilter = req.query.boosted;

  if (q) {
    const matcher = buildSearchRegex(q);
    if (!matcher && (typeof q !== 'string' || q.length > MAX_SEARCH_LENGTH)) return res.status(400).json({ message: 'Recherche invalide.' });
    if (matcher) {
      const sellers = await User.distinct('_id', { $or: [{ name: matcher }, { shopName: matcher }] });
      filter.$or = [{ title: matcher }, { description: matcher }, { category: matcher }, { user: { $in: sellers } }];
    }
  }
  if (category) {
    const matcher = buildSearchRegex(category, { exact: true });
    if (!matcher) return res.status(400).json({ message: 'Catégorie invalide.' });
    filter.category = matcher;
  }
  const now = new Date();
  const boostStatus = req.query.boostStatus;
  if (boostStatus !== undefined) {
    if (!['all', ...MANUAL_BOOST_STATES].includes(boostStatus)) return res.status(400).json({ message: 'Statut de boost invalide.' });
    filter.$and = [manualBoostFilter('product', boostStatus, now)];
  } else if (boostedFilter !== undefined) {
    if (boostedFilter === 'true' || boostedFilter === true) {
      filter.boosted = true;
      // Add date range check for currently active boosts
      const now = new Date();
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          // Products with no date range (always boosted)
          { boostStartDate: null, boostEndDate: null },
          // Products where boost has started and hasn't ended
          {
            $and: [
              {
                $or: [
                  { boostStartDate: null },
                  { boostStartDate: { $lte: now } }
                ]
              },
              {
                $or: [
                  { boostEndDate: null },
                  { boostEndDate: { $gte: now } }
                ]
              }
            ]
          }
        ]
      });
    } else if (boostedFilter === 'false' || boostedFilter === false) {
      filter.boosted = false;
    }
  }

  const sortOptions = {
    boosted: { boosted: -1, boostScore: -1, createdAt: -1, _id: -1 },
    recent: { createdAt: -1, _id: -1 },
    price_asc: { price: 1, _id: 1 },
    price_desc: { price: -1, _id: -1 }
  };

  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.max(1, Math.min(50, Number(limit) || 12));
  const skip = (pageNumber - 1) * pageSize;

  const [items, total] = await Promise.all([
    Product.find(filter)
      .sort(sortOptions[sort] || sortOptions.boosted)
      .skip(skip)
      .limit(pageSize)
      .populate('user', 'shopName name shopVerified slug')
      .lean(),
    Product.countDocuments(filter)
  ]);

  await ensureModelSlugsForItems({ Model: Product, items, sourceValueKey: 'title' });
  const protectedIds = await protectedPaidBoostIds(BoostRequest, 'product', items.map(item => item._id));

  res.json({
    items: items.map(item => ({ ...item, manualBoostStatus: manualBoostStatus(item, 'product', now), paidBoostProtected: protectedIds.has(String(item._id)) })),
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      pages: Math.max(1, Math.ceil(total / pageSize))
    }
  });
});

// Helper function to check if a product is currently boosted based on date range
export const isProductCurrentlyBoosted = (product) => {
  if (!product.boosted) return false;
  
  const now = new Date();
  const hasStartDate = product.boostStartDate !== null && product.boostStartDate !== undefined;
  const hasEndDate = product.boostEndDate !== null && product.boostEndDate !== undefined;
  
  // If no dates are set, consider it always boosted (backward compatibility)
  if (!hasStartDate && !hasEndDate) {
    return true;
  }
  
  // Check if current date is within the boost range
  if (hasStartDate && now < new Date(product.boostStartDate)) {
    return false; // Boost hasn't started yet
  }
  
  if (hasEndDate && now > new Date(product.boostEndDate)) {
    return false; // Boost has ended
  }
  
  return true;
};

export const toggleProductBoost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { boostStartDate, boostEndDate } = req.body;
  
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant produit invalide.' });
  }
  
  // Check permissions
  const isAdmin = ['admin', 'founder'].includes(String(req.user.role || ''));
  const canManageBoosts = req.user.canManageBoosts === true;
  if (!isAdmin && !canManageBoosts) {
    return res.status(403).json({ message: 'Vous n\'êtes pas autorisé à gérer les boosts.' });
  }
  
  // Validate date range if provided
  if (boostStartDate && boostEndDate) {
    const start = new Date(boostStartDate);
    const end = new Date(boostEndDate);
    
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
  
  const product = await Product.findById(id).populate('user', '_id');
  if (!product) return res.status(404).json({ message: 'Produit introuvable.' });
  if (await BoostRequest.exists(paidBoostTargetFilter('product', [product._id]))) return res.status(409).json({ message: 'Une demande payante est en cours pour ce contenu. Gérez-la dans Demandes de boost.' });
  
  const explicit = Object.hasOwn(req.body, 'enabled');
  if (explicit && product.status !== 'approved') return res.status(400).json({ message: 'Ce contenu n’est plus éligible au boost.' });
  const prepared = explicit ? prepareManualBoostUpdate(product, 'product', req.body) : null;
  if (prepared?.error) return res.status(prepared.status).json({ message: prepared.error });
  const previousStatus = manualBoostStatus(product, 'product');
  const wasBoosted = product.boosted;
  if (explicit) product.$where = { ...prepared.where, status: 'approved' };
  product.boosted = explicit ? prepared.enabled : !product.boosted;
  const preservingActivation = explicit && prepared.enabled && ['active', 'scheduled'].includes(previousStatus);
  if (!preservingActivation) product.boostScore = product.boosted ? Date.now() : 0;
  
  // Store who boosted the product and when
  if (product.boosted) {
    // Fetch the user who is boosting to get their name
    if (!preservingActivation) {
      const boosterUser = await User.findById(req.user.id).select('name');
      product.boostedBy = req.user.id;
      product.boostedAt = new Date();
      product.boostedByName = boosterUser?.name || 'Administrateur';
    }
    
    // Set boost date range if provided
    if (explicit) {
      product.boostStartDate = prepared.startDate;
    } else if (boostStartDate) {
      product.boostStartDate = new Date(boostStartDate);
    } else {
      product.boostStartDate = new Date(); // Default to now if not provided
    }
    
    if (explicit) {
      product.boostEndDate = prepared.endDate;
    } else if (boostEndDate) {
      product.boostEndDate = new Date(boostEndDate);
    } else {
      product.boostEndDate = null; // No end date means boost indefinitely
    }
  } else {
    // Clear boost information when unboosting
    product.boostedBy = null;
    product.boostedAt = null;
    product.boostedByName = null;
    product.boostStartDate = null;
    product.boostEndDate = null;
  }
  
  try {
    await product.save();
  } catch (error) {
    if (explicit && ['DocumentNotFoundError', 'VersionError'].includes(error.name)) return res.status(409).json({ message: 'Ce boost a changé. Actualisez la liste.' });
    throw error;
  }
  await invalidateProductCache();

  await logProductAction({
    productId: product._id,
    action: product.boosted ? 'boosted' : 'unboosted',
    performedBy: req.user.id,
    details: {
      boostStartDate: product.boostStartDate,
      boostEndDate: product.boostEndDate,
      boostedByName: product.boostedByName || null
    }
  });
  
  // Send notification to product owner when product is boosted (not when unboosted)
  if (product.boosted && (!wasBoosted || (explicit && previousStatus === 'expired')) && product.user) {
    await createNotification({
      userId: product.user._id,
      actorId: req.user.id,
      productId: product._id,
      type: 'product_boosted',
      metadata: {
        productTitle: product.title,
        boostedByName: product.boostedByName,
        boostStartDate: product.boostStartDate,
        boostEndDate: product.boostEndDate
      },
      allowSelf: true
    });
  }
  
  res.json({
    _id: product._id,
    boosted: product.boosted,
    boostScore: product.boostScore,
    boostedBy: product.boostedBy,
    boostedAt: product.boostedAt,
    boostedByName: product.boostedByName,
    boostStartDate: product.boostStartDate,
    boostEndDate: product.boostEndDate,
    isCurrentlyBoosted: isProductCurrentlyBoosted(product)
  });
});

export const getBoostStatistics = asyncHandler(async (req, res) => {
  const isAdmin = ['admin', 'founder'].includes(String(req.user.role || ''));
  const canManageBoosts = req.user.canManageBoosts === true;
  if (!isAdmin && !canManageBoosts) {
    return res.status(403).json({ message: 'Vous n\'êtes pas autorisé à voir les statistiques de boost.' });
  }

  if (req.query.summary === '1') {
    const statusCounts = await countManualBoosts(Product, { status: 'approved' }, 'product');
    return res.json({ statusCounts });
  }

  const [
    totalBoosted,
    totalNonBoosted,
    boostedByCategory,
    recentBoosts,
    topBoostedProducts,
    boostedToday,
    boostedThisWeek,
    boostedThisMonth
  ] = await Promise.all([
    Product.countDocuments({ status: 'approved', boosted: true }),
    Product.countDocuments({ status: 'approved', boosted: false }),
    Product.aggregate([
      { $match: { status: 'approved', boosted: true } },
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]),
    Product.find({ status: 'approved', boosted: true })
      .sort({ boostScore: -1 })
      .limit(5)
      .select('title boostScore createdAt')
      .populate('user', 'shopName name')
      .lean(),
    Product.find({ status: 'approved', boosted: true })
      .sort({ boostScore: -1 })
      .limit(10)
      .select('title price favoritesCount salesCount boostScore')
      .populate('user', 'shopName name')
      .lean(),
    Product.countDocuments({
      status: 'approved',
      boosted: true,
      boostScore: { $gte: new Date().setHours(0, 0, 0, 0) }
    }),
    Product.countDocuments({
      status: 'approved',
      boosted: true,
      boostScore: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
    }),
    Product.countDocuments({
      status: 'approved',
      boosted: true,
      boostScore: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
    })
  ]);

  res.json({
    totalBoosted,
    totalNonBoosted,
    totalProducts: totalBoosted + totalNonBoosted,
    boostedToday,
    boostedThisWeek,
    boostedThisMonth,
    boostedByCategory,
    recentBoosts,
    topBoostedProducts
  });
});

export const certifyProduct = asyncHandler(async (req, res) => {
  const canCertify =
    req.user.role === 'admin' ||
    req.user.role === 'founder' ||
    req.user.role === 'manager' ||
    req.user.canManageProducts === true;
  if (!canCertify) {
    return res.status(403).json({ message: 'Vous n\'êtes pas autorisé à certifier les produits.' });
  }
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant produit invalide.' });
  }
  const product = await Product.findById(id);
  if (!product) {
    return res.status(404).json({ message: 'Produit introuvable.' });
  }

  const shouldCertify = Boolean(req.body.certified);
  const previousCertified = Boolean(product.certified);
  product.certified = shouldCertify;
  product.certifiedBy = shouldCertify ? req.user.id : null;
  product.certifiedAt = shouldCertify ? new Date() : null;
  await product.save();
  await product.populate('certifiedBy', 'name email');
  await createNotification({
    userId: product.user,
    actorId: req.user.id,
    productId: product._id,
    type: 'product_certified',
    metadata: {
      certified: shouldCertify
    }
  });

  await logProductAction({
    productId: product._id,
    action: shouldCertify ? 'certified' : 'uncertified',
    performedBy: req.user.id,
    details: {
      previousCertified,
      certified: shouldCertify
    }
  });

  res.json({
    _id: product._id,
    certified: product.certified,
    certifiedBy: product.certifiedBy,
    certifiedAt: product.certifiedAt
  });
});

export const registerWhatsappClick = asyncHandler(async (req, res) => {
  const query = {
    ...buildIdentifierQuery(req.params.id),
    status: { $ne: 'disabled' }
  };
  const product = await Product.findOneAndUpdate(
    query,
    { $inc: { whatsappClicks: 1 } },
    { new: true, select: '_id whatsappClicks' }
  );

  if (!product) {
    return res.status(404).json({ message: 'Produit introuvable ou désactivé.' });
  }

  res.json({ whatsappClicks: product.whatsappClicks });
});

// Get product analytics
export const getProductAnalytics = asyncHandler(async (req, res) => {
  const query = buildIdentifierQuery(req.params.id);
  const product = await Product.findOne(query).select(
    '_id user favoritesCount whatsappClicks salesCount createdAt viewsCount uniqueViewsCount'
  );
  
  if (!product) {
    return res.status(404).json({ message: 'Produit introuvable.' });
  }

  // Check if user owns the product or is admin/manager
  const isOwner = String(product.user) === String(req.user.id);
  const isAdmin = ['admin', 'founder', 'manager'].includes(req.user.role);
  
  if (!isOwner && !isAdmin) {
    return res.status(403).json({ message: 'Accès non autorisé.' });
  }

  // Import ProductView dynamically to avoid circular dependencies
  const ProductView = (await import('../models/productViewModel.js')).default;

  // Get total views count from ProductView
  const viewsAggregation = await ProductView.aggregate([
    { $match: { product: product._id } },
    {
      $group: {
        _id: null,
        totalViews: { $sum: '$viewsCount' },
        uniqueViewers: { $addToSet: '$user' }
      }
    }
  ]);

  const totalViewsFromHistory = viewsAggregation.length > 0 ? viewsAggregation[0].totalViews : 0;
  const uniqueViewersFromHistory = viewsAggregation.length > 0 ? viewsAggregation[0].uniqueViewers.length : 0;
  const totalViews = Number(product.viewsCount || totalViewsFromHistory || 0);
  const uniqueViewers = Number(product.uniqueViewsCount || uniqueViewersFromHistory || 0);

  // Get views over time (last 30 days)
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const viewsOverTime = await ProductView.aggregate([
    { $match: { product: product._id, lastViewedAt: { $gte: thirtyDaysAgo } } },
    {
      $group: {
        _id: {
          $dateToString: { format: '%Y-%m-%d', date: '$lastViewedAt' }
        },
        views: { $sum: '$viewsCount' }
      }
    },
    { $sort: { _id: 1 } }
  ]);

  // Format views over time for chart
  const viewsTimeline = [];
  const today = new Date();
  for (let i = 29; i >= 0; i--) {
    const date = new Date(today);
    date.setDate(date.getDate() - i);
    const dateStr = date.toISOString().split('T')[0];
    const dayData = viewsOverTime.find((v) => v._id === dateStr);
    viewsTimeline.push({
      date: dateStr,
      views: dayData ? dayData.views : 0
    });
  }

  res.json({
    productId: product._id,
    metrics: {
      totalViews,
      uniqueViewers,
      favoritesCount: product.favoritesCount || 0,
      whatsappClicks: product.whatsappClicks || 0,
      salesCount: product.salesCount || 0
    },
    viewsOverTime: viewsTimeline,
    createdAt: product.createdAt
  });
});
