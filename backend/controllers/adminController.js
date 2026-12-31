import { accountPhoneCandidates } from '../utils/firebaseVerification.js';
import asyncHandler from 'express-async-handler';
import mongoose from 'mongoose';
import User from '../models/userModel.js';
import ShopConversionRequest from '../models/shopConversionRequestModel.js';
import { hasPermission } from '../services/rbacService.js';
import { buildAdminDirectoryFilter, combineDirectoryRoleTotals, directorySummaryPipeline, normalizeDirectoryPage } from '../utils/adminUserDirectory.js';
import Country from '../models/countryModel.js';
import Product from '../models/productModel.js';
import Payment from '../models/paymentModel.js';
import { getListingPaymentReport, listingPaymentMatch } from '../services/listingPaymentReportService.js';
import Comment from '../models/commentModel.js';
import Rating from '../models/ratingModel.js';
import Order from '../models/orderModel.js';
import DeliveryGuy from '../models/deliveryGuyModel.js';
import ImprovementFeedback from '../models/improvementFeedbackModel.js';
import AccountTypeChange from '../models/accountTypeChangeModel.js';
import AdminAuditLog from '../models/adminAuditLogModel.js';
import GroupBuy from '../models/groupBuyModel.js';
import RewardPoints from '../models/rewardPointsModel.js';
import ProductQuestion from '../models/productQuestionModel.js';
import NotificationCampaign from '../models/notificationCampaignModel.js';
import OnboardingSequence from '../models/onboardingSequenceModel.js';
import UserOnboardingEnrollment from '../models/userOnboardingEnrollmentModel.js';
import Notification from '../models/notificationModel.js';
import {
  createNotification,
  resolveValidationTaskNotifications
} from '../utils/notificationService.js';
import { updateProductSalesCount } from '../utils/salesCalculator.js';
import { getRestrictionTypes, formatRestriction, getRestrictionLabel } from '../utils/restrictionCheck.js';
import {
  getCacheStats as getCacheEngineStats,
  getCacheSnapshotHistory,
  invalidateProductCache,
  invalidateShopCache,
  invalidateUserCache
} from '../utils/cache.js';
import { createAuditLogEntry } from '../services/auditLogService.js';
import { getAdminCountryFilter } from '../services/countryService.js';
import { findShopNameConflict, normalizeShopName } from '../utils/shopNameUtils.js';
import {
  buildBroadcastRecipientFilter,
  buildBroadcastShopLink
} from '../utils/broadcastNotification.js';

const monthKey = (year, month) => `${year}-${String(month).padStart(2, '0')}`;

  const toAdminUserResponse = (user) => {
    const restrictions = {};
    const restrictionTypes = getRestrictionTypes();
    for (const type of restrictionTypes) {
      restrictions[type] = formatRestriction(user.restrictions?.[type]);
    }

    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email || null,
      emailVerified: Boolean(user.emailVerified),
      phone: user.phone,
      phoneVerified: Boolean(user.phoneVerified),
      role: user.role,
      betaTester: Boolean(user.betaTester),
      betaTesterApplication: {
        status: user.betaTesterApplication?.status || 'none',
        requestedAt: user.betaTesterApplication?.requestedAt || null,
        reviewedAt: user.betaTesterApplication?.reviewedAt || null
      },
      accountType: user.accountType,
      gender: user.gender || '',
      city: user.city || '',
      preferredCity: user.preferredCity || '',
      accountTypeChangedBy: user.accountTypeChangedBy,
      accountTypeChangedAt: user.accountTypeChangedAt,
      shopName: user.shopName || '',
      slug: user.slug || '',
      shopAddress: user.shopAddress || '',
      shopLogo: user.shopLogo || '',
      profileImage: user.profileImage || '',
      shopVerified: Boolean(user.shopVerified),
      shopLocation:
        Array.isArray(user.shopLocation?.coordinates) && user.shopLocation.coordinates.length === 2
          ? {
              type: 'Point',
              coordinates: [
                Number(user.shopLocation.coordinates[0]),
                Number(user.shopLocation.coordinates[1])
              ],
              longitude: Number(user.shopLocation.coordinates[0]),
              latitude: Number(user.shopLocation.coordinates[1])
            }
          : null,
      shopLocationAccuracy: Number.isFinite(Number(user.shopLocationAccuracy))
        ? Number(user.shopLocationAccuracy)
        : null,
      shopLocationVerified: Boolean(user.shopLocationVerified),
      shopLocationUpdatedAt: user.shopLocationUpdatedAt || null,
      shopLocationTrustScore: Number.isFinite(Number(user.shopLocationTrustScore))
        ? Number(user.shopLocationTrustScore)
        : 0,
      shopLocationNeedsReview: Boolean(user.shopLocationNeedsReview),
      shopLocationReviewStatus: user.shopLocationReviewStatus || 'approved',
      shopLocationReviewFlags: Array.isArray(user.shopLocationReviewFlags)
        ? user.shopLocationReviewFlags
        : [],
      shopVerifiedBy: user.shopVerifiedBy
        ? {
            id: user.shopVerifiedBy._id.toString(),
            name: user.shopVerifiedBy.name,
            email: user.shopVerifiedBy.email
          }
        : null,
      shopVerifiedAt: user.shopVerifiedAt || null,
      followersCount: Number(user.followersCount || 0),
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      canReadFeedback: Boolean(user.canReadFeedback),
      canVerifyPayments: Boolean(user.canVerifyPayments),
      canManageBoosts: Boolean(user.canManageBoosts),
      canManageComplaints: Boolean(user.canManageComplaints),
      canManageProducts: Boolean(user.canManageProducts),
      canManageDelivery: Boolean(user.canManageDelivery),
      canManageChatTemplates: Boolean(user.canManageChatTemplates),
      canManageHelpCenter: Boolean(user.canManageHelpCenter),
      isBlocked: Boolean(user.isBlocked),
      blockedAt: user.blockedAt || null,
      blockedReason: user.blockedReason || '',
      isActive: user.isActive !== false,
      deactivatedAt: user.deactivatedAt || null,
      deactivationReason: user.deactivationReason || '',
      reactivationRequest: {
        status: user.reactivationRequest?.status || 'none',
        message: user.reactivationRequest?.message || '',
        requestedAt: user.reactivationRequest?.requestedAt || null,
        reviewedAt: user.reactivationRequest?.reviewedAt || null,
        reviewNote: user.reactivationRequest?.reviewNote || ''
      },
      restrictions
    };
  };

const ensureAdminRole = (req) => {
  if (req.user?.role !== 'admin' && req.user?.role !== 'founder') {
    const error = new Error('Seuls les administrateurs autorisés peuvent accéder à cette ressource.');
    error.status = 403;
    throw error;
  }
};

/**
 * Create an admin audit log entry
 * @param {Object} params - Log parameters
 * @param {string} params.action - Action type (e.g., 'restriction_applied')
 * @param {string} params.targetUser - Target user ID
 * @param {string} params.performedBy - Admin user ID
 * @param {Object} params.details - Additional details
 * @param {string} [params.ipAddress] - IP address of the admin
 */
const createAuditLog = async ({ action, targetUser, performedBy, details, ipAddress }) => {
  try {
    await AdminAuditLog.create({
      action,
      targetUser,
      performedBy,
      details,
      ipAddress
    });
  } catch (error) {
    console.error('Failed to create audit log:', error);
    // Don't fail the main operation if audit logging fails
  }
};

const LOCATION_REVIEW_ACTIONS = Object.freeze([
  'shop_location_review_approved',
  'shop_location_review_rejected'
]);

const toNumberOrNull = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

const toCoordinatesObject = (coordinates) => {
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return null;
  const longitude = toNumberOrNull(coordinates[0]);
  const latitude = toNumberOrNull(coordinates[1]);
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
  return { longitude, latitude };
};

const suspendUserProducts = async (userId) => {
  const products = await Product.find({ user: userId, status: { $ne: 'disabled' } }).select(
    '_id status'
  );
  if (!products.length) return;

  const operations = products.map((product) => ({
    updateOne: {
      filter: { _id: product._id },
      update: {
        $set: {
          lastStatusBeforeDisable: product.status,
          status: 'disabled',
          disabledByAdmin: true,
          disabledBySuspension: true
        }
      }
    }
  }));

  if (operations.length) {
    await Product.bulkWrite(operations);
  }
};

const restoreSuspendedProducts = async (userId) => {
  const products = await Product.find({
    user: userId,
    status: 'disabled',
    disabledBySuspension: true
  }).select('_id lastStatusBeforeDisable');

  if (!products.length) return;

  const allowedStatuses = new Set(['pending', 'approved', 'scheduled', 'rejected']);

  const operations = products.map((product) => {
    let restoredStatus = product.lastStatusBeforeDisable;
    if (!restoredStatus || !allowedStatuses.has(restoredStatus)) {
      restoredStatus = 'approved';
    }

    return {
      updateOne: {
        filter: { _id: product._id },
        update: {
          $set: {
            status: restoredStatus,
            lastStatusBeforeDisable: null,
            disabledByAdmin: false,
            disabledBySuspension: false
          }
        }
      }
    };
  });

  if (operations.length) {
    await Product.bulkWrite(operations);
  }
};

// Calendar days in UTC. Compare orders by creation date, including today's partial day.
export const getCommerceOverview = asyncHandler(async (req, res) => {
  const requested = String(req.query.countryId || '').trim();
  if (requested && !mongoose.isObjectIdOrHexString(requested)) {
    return res.status(400).json({ message: 'Pays invalide.' });
  }
  const scope = getAdminCountryFilter(req.user, { countryId: requested });
  const allowed = scope?.countryId;
  const ids = allowed ? (allowed.$in || [allowed]) : [];
  if (requested && allowed && !ids.some(id => String(id) === requested)) {
    return res.status(403).json({ message: 'Pays non autorisé.' });
  }
  const markets = requested ? [requested] : ids;
  const now = new Date();
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - 59);
  const rows = await Order.aggregate([
    { $match: {
      createdAt: { $gte: start, $lte: now },
      ...(markets.length ? { countryId: { $in: markets.map(id => new mongoose.Types.ObjectId(id)) } } : {})
    } },
    { $group: {
      _id: {
        day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
        currency: { $ifNull: ['$currency', { $ifNull: ['$pricingSnapshot.currency', 'XAF'] }] },
        status: '$status'
      },
      count: { $sum: 1 },
      value: { $sum: '$totalAmount' },
      paid: { $sum: '$paidAmount' }
    } },
    { $project: { _id: 0, day: '$_id.day', currency: '$_id.currency', status: '$_id.status', count: 1, value: 1, paid: 1 } }
  ]);
  res.set('Cache-Control', 'private, no-store');
  res.json({ generatedAt: now, rows });
});

export const getDashboardStats = asyncHandler(async (req, res) => {
  const now = new Date();
  const thirtyDaysAgo = new Date(now);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  // Country admins see their market's stats only; the founder sees everything
  // or one country via ?countryId=.
  const countryFilter = getAdminCountryFilter(req.user, { countryId: req.query?.countryId });

  const [
    totalUsers,
    totalShops,
    totalAdmins,
    totalManagers,
    newUsersLast30Days,
    totalProducts,
    productsPending,
    productsApproved,
    productsRejected,
    productsDisabled,
    listingReport,
    orderStatusAgg,
    favoritesAgg,
    totalComments,
    totalRatings,
    unreadFeedback,
    topCategoriesRaw,
    recentUsersRaw,
    recentProductsRaw,
    latestPaymentsRaw,
    usersByMonthRaw,
    productsByMonthRaw,
    cityStatsRaw,
    genderStatsRaw,
    cityStatsRawProducts,
    genderStatsRawProducts
  ] = await Promise.all([
    User.countDocuments({ ...(countryFilter || {}) }),
    User.countDocuments({ accountType: 'shop', ...(countryFilter || {}) }),
    User.countDocuments({ role: 'admin', ...(countryFilter || {}) }),
    User.countDocuments({ role: 'manager', ...(countryFilter || {}) }),
    User.countDocuments({ createdAt: { $gte: thirtyDaysAgo }, ...(countryFilter || {}) }),
    Product.countDocuments({ ...(countryFilter || {}) }),
    Product.countDocuments({ status: 'pending', ...(countryFilter || {}) }),
    Product.countDocuments({ status: 'approved', ...(countryFilter || {}) }),
    Product.countDocuments({ status: 'rejected', ...(countryFilter || {}) }),
    Product.countDocuments({ status: 'disabled', ...(countryFilter || {}) }),
    getListingPaymentReport({ countryFilter: countryFilter || {}, now }),
    Order.aggregate([
      {
        $match: {
          ...(countryFilter || {})
        }
      },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalAmount: { $sum: { $ifNull: ['$totalAmount', 0] } },
          paidAmount: { $sum: { $ifNull: ['$paidAmount', 0] } },
          remainingAmount: { $sum: { $ifNull: ['$remainingAmount', 0] } }
        }
      }
    ]),
    Product.aggregate([{ $match: { ...(countryFilter || {}) } }, { $group: { _id: null, total: { $sum: '$favoritesCount' } } }]),
    Comment.countDocuments({ ...(countryFilter || {}) }),
    Rating.countDocuments({ ...(countryFilter || {}) }),
    ImprovementFeedback.countDocuments({ readAt: null }),
    Product.aggregate([
      { $match: { status: 'approved', ...(countryFilter || {}) } },
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
          avgPrice: { $avg: '$price' }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 5 }
    ]),
    User.find({ ...(countryFilter || {}) })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('name email accountType role createdAt profileImage shopLogo')
      .lean(),
    Product.find({ ...(countryFilter || {}) })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('title price status createdAt')
      .populate('user', 'name')
      .lean(),
    Payment.find({ $and: [listingPaymentMatch, countryFilter || {}] })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('payerName amount amountPaid currency status operator paymentMethod createdAt validatedAt')
      .populate('product', 'title currency')
      .populate('user', 'name')
      .populate('validatedBy', 'name')
      .lean(),
    User.aggregate([
      { $match: { createdAt: { $gte: sixMonthsAgo }, ...(countryFilter || {}) } },
      {
        $group: {
          _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
          count: { $sum: 1 }
        }
      }
    ]),
    Product.aggregate([
      { $match: { createdAt: { $gte: sixMonthsAgo }, ...(countryFilter || {}) } },
      {
        $group: {
          _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
          count: { $sum: 1 }
        }
      }
    ]),
    User.aggregate([
      {
        $match: {
          ...(countryFilter || {})
        }
      },
      {
        $group: {
          _id: '$city',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1, _id: 1 } }
    ]),
    User.aggregate([
      {
        $match: {
          ...(countryFilter || {})
        }
      },
      {
        $group: {
          _id: '$gender',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1, _id: 1 } }
    ]),
    Product.aggregate([
      {
        $match: {
          ...(countryFilter || {})
        }
      },
      {
        $group: {
          _id: '$city',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1, _id: 1 } }
    ]),
    Product.aggregate([
      {
        $match: {
          ...(countryFilter || {})
        }
      },
      {
        $lookup: {
          from: 'users',
          localField: 'user',
          foreignField: '_id',
          as: 'owner',
          pipeline: [{ $project: { gender: 1 } }]
        }
      },
      { $unwind: '$owner' },
      {
        $group: {
          _id: '$owner.gender',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1, _id: 1 } }
    ])
  ]);

  const totalFavorites = favoritesAgg[0]?.total || 0;
  const orderStatuses = ['pending', 'confirmed', 'delivering', 'delivered'];
  const ordersByStatus = orderStatuses.reduce((acc, status) => {
    acc[status] = { count: 0, totalAmount: 0, paidAmount: 0, remainingAmount: 0 };
    return acc;
  }, {});
  orderStatusAgg.forEach((entry) => {
    if (!entry || !ordersByStatus[entry._id]) return;
    const totalAmount = Number(entry.totalAmount || 0);
    const paidAmount = Number(entry.paidAmount || 0);
    const remainingAmount = Number(entry.remainingAmount || 0);
    ordersByStatus[entry._id] = {
      count: Number(entry.count || 0),
      totalAmount,
      paidAmount,
      remainingAmount
    };
  });
  const orderTotals = orderStatuses.reduce(
    (acc, status) => {
      const data = ordersByStatus[status];
      acc.total += Number(data.count || 0);
      acc.totalAmount += Number(data.totalAmount || 0);
      acc.paidAmount += Number(data.paidAmount || 0);
      acc.remainingAmount += Number(data.remainingAmount || 0);
      return acc;
    },
    { total: 0, totalAmount: 0, paidAmount: 0, remainingAmount: 0 }
  );

  const topCategories = topCategoriesRaw.map((item) => ({
    category: item._id || 'Autres',
    listings: item.count,
    avgPrice: item.avgPrice || 0
  }));

  const recentUsers = recentUsersRaw.map((user) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    accountType: user.accountType,
    role: user.role,
    profileImage: String(user.profileImage || user.shopLogo || '').trim(),
    createdAt: user.createdAt
  }));

  const recentProducts = recentProductsRaw.map((product) => ({
    id: product._id,
    title: product.title,
    price: product.price,
    status: product.status,
    owner: product.user ? product.user.name : null,
    createdAt: product.createdAt
  }));

  const latestPayments = latestPaymentsRaw.map((payment) => ({
    id: payment._id,
    payerName: payment.payerName,
    amount: payment.amountPaid ?? payment.amount ?? 0,
    currency: payment.currency || payment.product?.currency || 'XAF',
    status: payment.status,
    operator: payment.operator,
    paymentMethod: payment.paymentMethod || '',
    product: payment.product ? payment.product.title : null,
    user: payment.user ? payment.user.name : null,
    validator: payment.validatedBy ? payment.validatedBy.name : null,
    validatedAt: payment.validatedAt || null,
    createdAt: payment.createdAt
  }));

  const cityStats = cityStatsRaw.map((item) => ({
    city: item._id || 'Non renseignée',
    count: item.count || 0
  }));

  const genderStats = genderStatsRaw.map((item) => ({
    gender: item._id || 'Non renseigné',
    count: item.count || 0
  }));
  const productCityStats = cityStatsRawProducts.map((item) => ({
    city: item._id || 'Non renseignée',
    count: item.count || 0
  }));
  const productGenderStats = genderStatsRawProducts.map((item) => ({
    gender: item._id || 'Non renseigné',
    count: item.count || 0
  }));

  const buildMonthMap = (items, field) => {
    const map = new Map();
    items.forEach((item) => {
      if (!item?._id) return;
      map.set(monthKey(item._id.year, item._id.month), item[field] || 0);
    });
    return map;
  };

  const usersByMonth = buildMonthMap(usersByMonthRaw, 'count');
  const productsByMonth = buildMonthMap(productsByMonthRaw, 'count');
  const revenueByMonth = new Map();
  listingReport.monthly.forEach((row) => {
    const key = monthKey(row._id.year, row._id.month);
    revenueByMonth.set(key, [...(revenueByMonth.get(key) || []), { currency: row._id.currency, amount: row.total }]);
  });

  const monthly = [];
  for (let i = 5; i >= 0; i -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = monthKey(date.getFullYear(), date.getMonth() + 1);
    monthly.push({
      month: key,
      newUsers: usersByMonth.get(key) || 0,
      newProducts: productsByMonth.get(key) || 0,
      revenues: revenueByMonth.get(key) || [],
      revenue: (revenueByMonth.get(key) || []).length === 1 ? revenueByMonth.get(key)[0].amount : null
    });
  }

  res.json({
    generatedAt: now,
    users: {
      total: totalUsers,
      shops: totalShops,
      admins: totalAdmins,
      managers: totalManagers,
      newLast30Days: newUsersLast30Days
    },
    products: {
      total: totalProducts,
      pending: productsPending,
      approved: productsApproved,
      rejected: productsRejected,
      disabled: productsDisabled
    },
    payments: listingReport,
    engagement: {
      favorites: totalFavorites,
      comments: totalComments,
      ratings: totalRatings
    },
    feedback: {
      unread: unreadFeedback
    },
    orders: {
      total: orderTotals.total,
      totalAmount: orderTotals.totalAmount,
      paidAmount: orderTotals.paidAmount,
      remainingAmount: orderTotals.remainingAmount,
      byStatus: ordersByStatus
    },
    demographics: {
      cities: cityStats,
      genders: genderStats,
      productCities: productCityStats,
      productGenders: productGenderStats
    },
    topCategories,
    monthly,
    recent: {
      users: recentUsers,
      products: recentProducts,
      payments: latestPayments
    }
  });
});

const readRedisInfoMetric = (info = '', key = '') => {
  if (!info || !key) return '';
  const lines = String(info)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const prefix = `${key}:`;
  const matched = lines.find((line) => line.startsWith(prefix));
  return matched ? matched.slice(prefix.length).trim() : '';
};

export const getCacheStatsAdmin = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const historyLimit = Math.max(10, Math.min(Number(req.query?.samples || 30), 120));

  const cacheStats = await getCacheEngineStats();
  const localHits = Number(cacheStats?.localHits || 0);
  const redisHits = Number(cacheStats?.redisHits || 0);
  const misses = Number(cacheStats?.misses || 0);
  const totalHits = localHits + redisHits;
  const totalReads = totalHits + misses;
  const hitRatio = totalReads > 0 ? Number(((totalHits / totalReads) * 100).toFixed(2)) : 0;

  const redisInfoRaw = cacheStats?.redis?.memory || '';
  const memoryUsedBytes = Number(readRedisInfoMetric(redisInfoRaw, 'used_memory') || 0);
  const memoryUsedHuman = readRedisInfoMetric(redisInfoRaw, 'used_memory_human') || '';
  const history = getCacheSnapshotHistory(historyLimit);

  res.json({
    generatedAt: new Date(),
    hitRatio,
    totalReads,
    hits: totalHits,
    misses,
    localHits,
    redisHits,
    sets: Number(cacheStats?.sets || 0),
    invalidations: Number(cacheStats?.invalidations || 0),
    errors: Number(cacheStats?.errors || 0),
    hotCacheSize: Number(cacheStats?.hotCacheSize || 0),
    redis: {
      ready: Boolean(cacheStats?.redis?.ready),
      keyCount: Number(cacheStats?.redis?.keyCount || 0),
      memoryUsedBytes: Number.isFinite(memoryUsedBytes) ? memoryUsedBytes : 0,
      memoryUsedHuman
    },
    history
  });
});

// Analytics endpoints for real-time dashboard
export const getSalesTrends = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { days = 30 } = req.query;
  const daysNum = Number(days);
  const validDays = [7, 30, 90].includes(daysNum) ? daysNum : 30;
  const countryFilter = getAdminCountryFilter(req.user, { countryId: req.query?.countryId });

  const now = new Date();
  const startDate = new Date(now);
  startDate.setDate(startDate.getDate() - validDays);

  // Get sales data grouped by day
  const salesData = await Order.aggregate([
    {
      $match: {
        createdAt: { $gte: startDate, $lte: now },
        status: { $ne: 'cancelled' },
        ...(countryFilter || {})
      }
    },
    {
      $group: {
        _id: {
          year: { $year: '$createdAt' },
          month: { $month: '$createdAt' },
          day: { $dayOfMonth: '$createdAt' }
        },
        count: { $sum: 1 },
        totalRevenue: { $sum: '$totalAmount' },
        avgOrderValue: { $avg: '$totalAmount' }
      }
    },
    { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } }
  ]);

  // Format data for chart
  const trends = salesData.map((item) => {
    const date = new Date(item._id.year, item._id.month - 1, item._id.day);
    return {
      date: date.toISOString().split('T')[0],
      label: date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }),
      orders: item.count,
      revenue: item.totalRevenue || 0,
      avgOrderValue: Math.round(item.avgOrderValue || 0)
    };
  });

  res.json({ period: validDays, trends });
});

export const getOrderHeatmap = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const now = new Date();
  const thirtyDaysAgo = new Date(now);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const countryFilter = getAdminCountryFilter(req.user, { countryId: req.query?.countryId });

  // Get orders grouped by hour of day
  const heatmapData = await Order.aggregate([
    {
      $match: {
        createdAt: { $gte: thirtyDaysAgo, $lte: now },
        ...(countryFilter || {})
      }
    },
    {
      $group: {
        _id: { $hour: '$createdAt' },
        count: { $sum: 1 },
        totalRevenue: { $sum: '$totalAmount' }
      }
    },
    { $sort: { _id: 1 } }
  ]);

  // Format for heatmap (24 hours)
  const heatmap = Array.from({ length: 24 }, (_, hour) => {
    const data = heatmapData.find((d) => d._id === hour);
    return {
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      count: data?.count || 0,
      revenue: data?.totalRevenue || 0
    };
  });

  res.json({ heatmap });
});

export const getConversionMetrics = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const now = new Date();
  const thirtyDaysAgo = new Date(now);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const countryFilter = getAdminCountryFilter(req.user, { countryId: req.query?.countryId });

  // Get product views (approximated by viewsCount)
  const totalViews = await Product.aggregate([
    {
      $match: {
        ...(countryFilter || {})
      }
    },
    {
      $group: {
        _id: null,
        totalViews: { $sum: '$viewsCount' }
      }
    }
  ]);

  // Get unique visitors (users who viewed products)
  const uniqueVisitors = await User.countDocuments({
    createdAt: { $gte: thirtyDaysAgo },
    ...(countryFilter || {})
  });

  // Get orders
  const ordersData = await Order.aggregate([
    {
      $match: {
        createdAt: { $gte: thirtyDaysAgo, $lte: now },
        ...(countryFilter || {})
      }
    },
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        uniqueCustomers: { $addToSet: '$customer' }
      }
    }
  ]);

  const totalOrders = ordersData[0]?.totalOrders || 0;
  const uniqueCustomers = ordersData[0]?.uniqueCustomers?.length || 0;
  const totalViewsCount = totalViews[0]?.totalViews || 0;

  // Calculate conversion rates
  const visitorToOrderRate = uniqueVisitors > 0
    ? ((uniqueCustomers / uniqueVisitors) * 100).toFixed(2)
    : 0;
  const viewToOrderRate = totalViewsCount > 0
    ? ((totalOrders / totalViewsCount) * 100).toFixed(4)
    : 0;

  // Get conversion funnel data
  const funnel = await Order.aggregate([
    {
      $match: {
        createdAt: { $gte: thirtyDaysAgo, $lte: now },
        ...(countryFilter || {})
      }
    },
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 }
      }
    }
  ]);

  res.json({
    period: 30,
    metrics: {
      totalViews: totalViewsCount,
      uniqueVisitors,
      uniqueCustomers,
      totalOrders,
      visitorToOrderRate: parseFloat(visitorToOrderRate),
      viewToOrderRate: parseFloat(viewToOrderRate)
    },
    funnel: funnel.reduce((acc, item) => {
      acc[item._id] = item.count;
      return acc;
    }, {})
  });
});

export const getCohortAnalysis = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const now = new Date();
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 6, 1);
  const countryFilter = getAdminCountryFilter(req.user, { countryId: req.query?.countryId });

  // Get users grouped by signup month
  const userCohorts = await User.aggregate([
    {
      $match: {
        createdAt: { $gte: sixMonthsAgo, $lte: now },
        ...(countryFilter || {})
      }
    },
    {
      $group: {
        _id: {
          year: { $year: '$createdAt' },
          month: { $month: '$createdAt' }
        },
        users: { $push: '$_id' }
      }
    },
    { $sort: { '_id.year': 1, '_id.month': 1 } }
  ]);

  // For each cohort, check retention (users who made orders)
  const cohorts = await Promise.all(
    userCohorts.map(async (cohort) => {
      const cohortDate = new Date(cohort._id.year, cohort._id.month - 1, 1);
      const cohortKey = `${cohort._id.year}-${String(cohort._id.month).padStart(2, '0')}`;
      
      // Count users who made at least one order
      const activeUsers = await Order.distinct('customer', {
        customer: { $in: cohort.users },
        createdAt: { $gte: cohortDate },
        ...(countryFilter || {})
      });

      // Get orders by month for this cohort
      const ordersByMonth = await Order.aggregate([
        {
          $match: {
            customer: { $in: cohort.users },
            createdAt: { $gte: cohortDate },
            ...(countryFilter || {})
          }
        },
        {
          $group: {
            _id: {
              year: { $year: '$createdAt' },
              month: { $month: '$createdAt' }
            },
            count: { $sum: 1 },
            revenue: { $sum: '$totalAmount' }
          }
        },
        { $sort: { '_id.year': 1, '_id.month': 1 } }
      ]);

      return {
        cohort: cohortKey,
        label: cohortDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }),
        totalUsers: cohort.users.length,
        activeUsers: activeUsers.length,
        retentionRate: cohort.users.length > 0
          ? ((activeUsers.length / cohort.users.length) * 100).toFixed(2)
          : 0,
        ordersByMonth: ordersByMonth.map((item) => ({
          period: `${item._id.year}-${String(item._id.month).padStart(2, '0')}`,
          orders: item.count,
          revenue: item.revenue || 0
        }))
      };
    })
  );

  res.json({ cohorts });
});

export const getOrdersByHour = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { hour } = req.query;
  const hourNum = Number(hour);
  
  if (Number.isNaN(hourNum) || hourNum < 0 || hourNum > 23) {
    return res.status(400).json({ message: 'Heure invalide. Doit être entre 0 et 23.' });
  }

  const now = new Date();
  const thirtyDaysAgo = new Date(now);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const countryFilter = getAdminCountryFilter(req.user, { countryId: req.query?.countryId });

  // Get orders created at the specified hour in the last 30 days using aggregation
  const ordersAgg = await Order.aggregate([
    {
      $match: {
        createdAt: {
          $gte: thirtyDaysAgo,
          $lte: now
        },
        ...(countryFilter || {})
      }
    },
    {
      $addFields: {
        orderHour: { $hour: '$createdAt' }
      }
    },
    {
      $match: {
        orderHour: hourNum
      }
    },
    {
      $sort: { createdAt: -1 }
    },
    {
      $limit: 100
    },
    {
      $lookup: {
        from: 'users',
        localField: 'customer',
        foreignField: '_id',
        as: 'customerData'
      }
    },
    {
      $unwind: { path: '$customerData', preserveNullAndEmptyArrays: true }
    },
    {
      $lookup: {
        from: 'products',
        localField: 'items.product',
        foreignField: '_id',
        as: 'productData'
      }
    }
  ]);

  // Populate items with product data
  const orders = await Promise.all(
    ordersAgg.map(async (order) => {
      const customer = order.customerData ? {
        name: order.customerData.name,
        email: order.customerData.email,
        phone: order.customerData.phone
      } : null;

      const items = (order.items || []).map((item) => {
        const productId = item.product?.toString() || item.product;
        const product = order.productData?.find((p) => p._id.toString() === productId);
        
        return {
          product: product ? {
            title: product.title,
            price: product.price,
            image: Array.isArray(product.images) ? product.images[0] : null
          } : item.snapshot,
          quantity: item.quantity || 1
        };
      });

      return {
        id: order._id,
        customer,
        items,
        status: order.status,
        totalAmount: order.totalAmount || 0,
        paidAmount: order.paidAmount || 0,
        remainingAmount: order.remainingAmount || 0,
        deliveryAddress: order.deliveryAddress,
        deliveryCity: order.deliveryCity,
        deliveryCode: order.deliveryCode,
        createdAt: order.createdAt
      };
    })
  );

  res.json({
    hour: hourNum,
    count: orders.length,
    orders
  });
});

// Lightweight engagement snapshot for the newer, non-order-centric features
// (group buying, HDPoints, referrals, product Q&A, notification campaigns,
// onboarding) that getSalesTrends/getConversionMetrics/getCohortAnalysis
// don't cover. Deliberately cheap counts/sums, not full breakdowns — each
// feature with its own admin page (campaigns, onboarding) links out to it
// for the deep dive.
export const getFeatureEngagement = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const now = new Date();
  const thirtyDaysAgo = new Date(now);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [
    groupBuyStatusCounts,
    groupBuyParticipantsAgg,
    rewardPointsAgg,
    activeCheckinStreaks,
    totalReferred,
    referralRewardsGranted,
    referredLast30d,
    totalQuestions,
    answeredQuestions,
    questionsLast30d,
    campaignStatusCounts,
    campaignStatsAgg,
    campaignNotificationAgg,
    activeSequences,
    enrollmentStatusCounts
  ] = await Promise.all([
    GroupBuy.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    GroupBuy.aggregate([
      { $match: { createdAt: { $gte: thirtyDaysAgo } } },
      { $project: { memberCount: { $size: '$members' } } },
      { $group: { _id: null, total: { $sum: '$memberCount' } } }
    ]),
    RewardPoints.aggregate([
      {
        $group: {
          _id: null,
          usersWithBalance: { $sum: { $cond: [{ $gt: ['$balance', 0] }, 1, 0] } },
          totalBalance: { $sum: '$balance' },
          lifetimeEarned: { $sum: '$lifetimeEarned' }
        }
      }
    ]),
    RewardPoints.countDocuments({ checkinStreak: { $gt: 0 } }),
    User.countDocuments({ referredBy: { $ne: null } }),
    User.countDocuments({ referredBy: { $ne: null }, referralRewardGranted: true }),
    User.countDocuments({ referredBy: { $ne: null }, createdAt: { $gte: thirtyDaysAgo } }),
    ProductQuestion.countDocuments({ status: 'visible' }),
    ProductQuestion.countDocuments({ status: 'visible', 'answers.0': { $exists: true } }),
    ProductQuestion.countDocuments({ createdAt: { $gte: thirtyDaysAgo } }),
    NotificationCampaign.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    NotificationCampaign.aggregate([
      { $match: { createdAt: { $gte: thirtyDaysAgo } } },
      { $group: { _id: null, sent: { $sum: '$stats.sent' }, targeted: { $sum: '$stats.targeted' } } }
    ]),
    Notification.aggregate([
      { $match: { entityType: 'notificationCampaign', createdAt: { $gte: thirtyDaysAgo } } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          opened: { $sum: { $cond: [{ $ne: ['$readAt', null] }, 1, 0] } },
          clicked: { $sum: { $cond: [{ $gt: ['$clickCount', 0] }, 1, 0] } }
        }
      }
    ]),
    OnboardingSequence.countDocuments({ isActive: true }),
    UserOnboardingEnrollment.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }])
  ]);

  const toCountMap = (rows) => rows.reduce((acc, row) => { acc[row._id] = row.count; return acc; }, {});
  const groupBuyByStatus = toCountMap(groupBuyStatusCounts);
  const groupBuyClosed = (groupBuyByStatus.filled || 0) + (groupBuyByStatus.expired || 0) + (groupBuyByStatus.cancelled || 0);
  const campaignByStatus = toCountMap(campaignStatusCounts);
  const enrollmentByStatus = toCountMap(enrollmentStatusCounts);
  const totalEnrollments = Object.values(enrollmentByStatus).reduce((sum, n) => sum + n, 0);
  const rewardPoints = rewardPointsAgg[0] || { usersWithBalance: 0, totalBalance: 0, lifetimeEarned: 0 };
  const campaignNotifications = campaignNotificationAgg[0] || { total: 0, opened: 0, clicked: 0 };

  res.json({
    period: 30,
    groupBuy: {
      activeCampaigns: groupBuyByStatus.open || 0,
      filledCampaigns: groupBuyByStatus.filled || 0,
      participantsLast30d: groupBuyParticipantsAgg[0]?.total || 0,
      successRate: groupBuyClosed > 0 ? Number((((groupBuyByStatus.filled || 0) / groupBuyClosed) * 100).toFixed(1)) : 0
    },
    rewardPoints: {
      usersWithBalance: rewardPoints.usersWithBalance,
      totalBalanceOutstanding: rewardPoints.totalBalance,
      lifetimeEarned: rewardPoints.lifetimeEarned,
      activeCheckinStreaks
    },
    referrals: {
      totalReferred,
      rewardsGranted: referralRewardsGranted,
      last30d: referredLast30d,
      conversionRate: totalReferred > 0 ? Number(((referralRewardsGranted / totalReferred) * 100).toFixed(1)) : 0
    },
    productQuestions: {
      total: totalQuestions,
      answered: answeredQuestions,
      pending: totalQuestions - answeredQuestions,
      last30d: questionsLast30d,
      answerRate: totalQuestions > 0 ? Number(((answeredQuestions / totalQuestions) * 100).toFixed(1)) : 0
    },
    notificationCampaigns: {
      active: (campaignByStatus.scheduled || 0) + (campaignByStatus.active || 0),
      sentLast30d: campaignStatsAgg[0]?.sent || 0,
      openRate: campaignNotifications.total > 0 ? Number(((campaignNotifications.opened / campaignNotifications.total) * 100).toFixed(1)) : 0,
      clickRate: campaignNotifications.total > 0 ? Number(((campaignNotifications.clicked / campaignNotifications.total) * 100).toFixed(1)) : 0
    },
    onboarding: {
      activeSequences,
      activeEnrollments: enrollmentByStatus.active || 0,
      completedEnrollments: enrollmentByStatus.completed || 0,
      completionRate: totalEnrollments > 0 ? Number((((enrollmentByStatus.completed || 0) / totalEnrollments) * 100).toFixed(1)) : 0
    }
  });
});

// Opt-in paginated directory. Legacy consumers keep the array response.
const paginatedUserDirectory = async (req,res,countryFilter) => {
  const now = new Date();
  const scope = countryFilter || {};
  const canViewConversions = hasPermission(req.user,'manage_sellers');
  const conversionScope = { ...scope, status:'pending' };
  const needsPendingIds = req.query.conversion === 'pending_conversion' || req.query.review === 'attention';
  const pendingUserIds = canViewConversions && needsPendingIds
    ? await ShopConversionRequest.distinct('user',conversionScope) : [];
  const query = buildAdminDirectoryFilter(req.query,scope,{now,pendingUserIds,canViewConversions});
  if (req.query.userId) query._id = req.query.userId;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0,200) : '';
  if (/^\+?[\d\s().-]+$/.test(search)) {
    const searchClause = query.$and.find(clause => clause.$or?.some(part => part.name instanceof RegExp));
    searchClause?.$or.push({ phone: { $in: accountPhoneCandidates(search) } });
  }
  const {page:requestedPage,limit}=normalizeDirectoryPage(req.query);
  // Mongo aggregates do not cast IDs; normal query casting preserves country scope.
  const aggregateScope=User.find(scope).cast(User);
  const [total,roleTotals,pendingConversion]=await Promise.all([
    User.countDocuments(query),User.aggregate(directorySummaryPipeline(aggregateScope,now)),
    canViewConversions?ShopConversionRequest.countDocuments(conversionScope):Promise.resolve(null)
  ]);
  const totalPages=Math.max(1,Math.ceil(total/limit)),page=Math.min(requestedPage,totalPages);
  const users=await User.find(query).sort({createdAt:-1,_id:-1}).skip((page-1)*limit).limit(limit)
    .select('name email emailVerified phone phoneVerified role accountType gender city preferredCity shopName slug shopAddress shopLogo profileImage shopVerified shopVerifiedBy shopVerifiedAt shopLocation shopLocationAccuracy shopLocationVerified shopLocationUpdatedAt shopLocationTrustScore shopLocationNeedsReview shopLocationReviewStatus shopLocationReviewFlags shopLocationHistory createdAt updatedAt isActive deactivatedAt deactivationReason reactivationRequest betaTester betaTesterApplication isBlocked blockedAt blockedReason isLocked lockedAt lockReason adminCountryIds followersCount restrictions canReadFeedback canVerifyPayments canManageBoosts canManageComplaints canManageProducts canManageDelivery canManageChatTemplates canManageHelpCenter')
    .populate('shopVerifiedBy','name email');
  // Only page-level metadata; payment documents require the existing detail endpoint.
  const conversionRequests=canViewConversions&&users.length
    ? await ShopConversionRequest.find({...conversionScope,user:{$in:users.map(user=>user._id)}})
        .select('_id user shopName status').sort({createdAt:-1,_id:-1}).lean() : [];
  res.set('Cache-Control','private, no-store');
  res.json({
    items:users.map(user=>({...toAdminUserResponse(user),isLocked:Boolean(user.isLocked),lockedAt:user.lockedAt||null,lockReason:user.lockReason||'',...(req.user.role==='founder'?{adminCountryIds:user.adminCountryIds||[]}:{})})),
    conversionRequests,summary:{...combineDirectoryRoleTotals(roleTotals),pendingConversion},
    pagination:{page,limit,total,pages:totalPages}
  });
};

export const listUsers = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { search = '', accountType, reactivationStatus, role, betaTester, limit = 25 } = req.query;

  const query = {};
  // Country admins only see users of their assigned country(ies); the founder
  // sees everyone or one country via ?countryId=.
  const countryFilter = getAdminCountryFilter(req.user, { countryId: req.query?.countryId });
  if (countryFilter) Object.assign(query, countryFilter);
  if (req.query.userId !== undefined) {
    if (typeof req.query.userId !== 'string' || !mongoose.isObjectIdOrHexString(req.query.userId)) return res.status(400).json({message:'Identifiant utilisateur invalide.'});
    if (!hasPermission(req.user,'manage_users')) return res.status(403).json({message:'Accès refusé.'});
    query._id = req.query.userId;
  }
  if (req.query.paginated === 'true' || req.query.paginated === '1') return paginatedUserDirectory(req,res,countryFilter);
  if (accountType && ['person', 'shop'].includes(accountType)) {
    query.accountType = accountType;
  }
  if (
    reactivationStatus &&
    ['none', 'pending', 'approved', 'rejected'].includes(reactivationStatus)
  ) {
    query['reactivationRequest.status'] = reactivationStatus;
  }
  if (role && ['user', 'admin', 'manager', 'founder', 'delivery_agent'].includes(role)) {
    query.role = role;
  }
  if (typeof betaTester !== 'undefined' && ['true', 'false'].includes(String(betaTester).toLowerCase())) {
    query.betaTester = String(betaTester).toLowerCase() === 'true';
  }

  if (search) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    query.$or = [
      { name: regex },
      { shopName: regex },
      { slug: regex },
      { city: regex },
      { email: regex },
      { phone: regex }
    ];
    if (/^\+?[\d\s().-]+$/.test(search.trim())) {
      query.$or.push({ phone: { $in: accountPhoneCandidates(search.trim()) } });
    }
  }

  const numericLimit = Number(limit) || 25;
  const safeLimit = Math.min(Math.max(numericLimit, 1), 100);

  const users = await User.find(query)
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .select(
      'name email emailVerified phone phoneVerified role accountType gender city preferredCity shopName slug shopAddress shopLogo profileImage shopVerified shopVerifiedBy shopVerifiedAt shopLocation shopLocationAccuracy shopLocationVerified shopLocationUpdatedAt shopLocationTrustScore shopLocationNeedsReview shopLocationReviewStatus shopLocationReviewFlags shopLocationHistory createdAt updatedAt isActive deactivatedAt deactivationReason reactivationRequest betaTester betaTesterApplication isBlocked blockedAt blockedReason followersCount restrictions canReadFeedback canVerifyPayments canManageBoosts canManageComplaints canManageProducts canManageDelivery canManageHelpCenter canManageChatTemplates'
    )
    .populate('shopVerifiedBy', 'name email');

  res.json(users.map(toAdminUserResponse));
});

export const updateUserAccountType = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;
  const { accountType, shopName, shopAddress, shopLogo, reason } = req.body;
  const providedShopName = normalizeShopName(shopName);
  const providedShopAddress = typeof shopAddress === 'string' ? shopAddress.trim() : '';
  const hasShopNameInput = typeof shopName !== 'undefined';
  const hasShopAddressInput = typeof shopAddress !== 'undefined';

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });

  // Store previous state for tracking
  const previousType = user.accountType;
  const previousShopData = {
    shopName: user.shopName || null,
    shopAddress: user.shopAddress || null,
    shopLogo: user.shopLogo || null,
    shopVerified: user.shopVerified || false
  };

  // Check if there's an actual change
  if (previousType === accountType) {
    // Allow updating shop details even if accountType hasn't changed
    if (accountType === 'shop' && (hasShopNameInput || hasShopAddressInput || typeof shopLogo !== 'undefined')) {
      if (hasShopNameInput && providedShopName) {
        const nameConflict = await findShopNameConflict({
          shopName: providedShopName,
          excludeUserId: user._id
        });
        if (nameConflict) {
          return res.status(400).json({ message: 'Ce nom de boutique est déjà utilisé.' });
        }
        user.shopName = providedShopName;
      }
      if (hasShopAddressInput && providedShopAddress) {
        user.shopAddress = providedShopAddress;
      }
      if (typeof shopLogo !== 'undefined') {
        user.shopLogo = shopLogo || '';
      }
      user.accountTypeChangedBy = req.user.id;
      user.accountTypeChangedAt = new Date();
      await user.save();
      
      const populated = await user.populate('shopVerifiedBy', 'name email');
      return res.json({
        message: 'Informations de la boutique mises a jour.',
        user: toAdminUserResponse(populated)
      });
    }
    return res.status(400).json({ message: 'Le type de compte est deja ' + accountType + '.' });
  }

  if (accountType === 'shop') {
    const restoredShopName = providedShopName || normalizeShopName(user.shopName);
    const restoredShopAddress = providedShopAddress || String(user.shopAddress || '').trim();
    if (!restoredShopName || !restoredShopAddress) {
      return res
        .status(400)
        .json({ message: "Informations boutique manquantes. Veuillez renseigner le nom et l'adresse de la boutique." });
    }
    const nameConflict = await findShopNameConflict({
      shopName: restoredShopName,
      excludeUserId: user._id
    });
    if (nameConflict) {
      return res.status(400).json({ message: 'Ce nom de boutique est déjà utilisé.' });
    }
    user.accountType = 'shop';
    user.shopName = restoredShopName;
    user.shopAddress = restoredShopAddress;
    if (typeof shopLogo !== 'undefined') {
      user.shopLogo = shopLogo || '';
    }
    // Restore previous verification snapshot for reconverted shops.
    const snapshot = user.shopVerificationSnapshot || {};
    if (snapshot.verified) {
      user.shopVerified = true;
      user.shopVerifiedBy = snapshot.verifiedBy || null;
      user.shopVerifiedAt = snapshot.verifiedAt || null;
    } else {
      user.shopVerified = false;
      user.shopVerifiedBy = null;
      user.shopVerifiedAt = null;
    }
  } else if (accountType === 'person') {
    user.accountType = 'person';
    // Keep all shop information and store verification snapshot for future reconversion.
    user.shopVerificationSnapshot = {
      verified: Boolean(user.shopVerified),
      verifiedBy: user.shopVerifiedBy || null,
      verifiedAt: user.shopVerifiedAt || null
    };
    user.shopVerified = false;
    user.shopVerifiedBy = null;
    user.shopVerifiedAt = null;
  } else {
    return res.status(400).json({ message: 'Type de compte invalide.' });
  }

  // Track who made the change and when
  user.accountTypeChangedBy = req.user.id;
  user.accountTypeChangedAt = new Date();

  await user.save();

  // Create change history record
  try {
    await AccountTypeChange.create({
      user: user._id,
      changedBy: req.user.id,
      previousType,
      newType: accountType,
      previousShopData,
      newShopData: {
        shopName: user.shopName || null,
        shopAddress: user.shopAddress || null,
        shopLogo: user.shopLogo || null,
        shopVerified: Boolean(user.shopVerified),
        shopDescription: user.shopDescription || null,
        shopBanner: user.shopBanner || null,
        shopBannerMobile: user.shopBannerMobile || null
      },
      reason: reason || ''
    });
  } catch (error) {
    console.error('Failed to create account type change record:', error);
    // Don't fail the request if history tracking fails
  }

  // Create audit log
  try {
    await createAuditLog({
      action: accountType === 'shop' ? 'account_type_changed_to_shop' : 'account_type_changed_to_person',
      targetUser: user._id,
      performedBy: req.user.id,
      details: {
        userName: user.name,
        userEmail: user.email,
        previousType,
        newType: accountType,
        shopName: user.shopName || null,
        shopAddress: user.shopAddress || null,
        shopLogo: user.shopLogo || null,
        shopVerified: Boolean(user.shopVerified),
        shopDescription: user.shopDescription || null,
        reason: reason || ''
      },
      ipAddress: req.ip || req.connection?.remoteAddress
    });
  } catch (error) {
    console.error('Failed to create audit log:', error);
    // Don't fail the request if audit log creation fails
  }

  const populated = await user.populate('shopVerifiedBy', 'name email');
  res.json({
    message: `Type de compte mis a jour vers : ${accountType === 'shop' ? 'Boutique' : 'Particulier'}.`,
    user: toAdminUserResponse(populated)
  });
});

export const blockUser = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;
  const reasonRaw = req.body?.reason ?? '';

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });

  if (['admin', 'founder'].includes(user.role)) {
    return res.status(400).json({ message: 'Impossible de suspendre un administrateur ou fondateur.' });
  }

  if (req.user?.id && user._id.equals(req.user.id)) {
    return res.status(400).json({ message: 'Vous ne pouvez pas suspendre votre propre compte.' });
  }

  user.isBlocked = true;
  user.blockedAt = new Date();
  user.sessionsInvalidatedAt = new Date();
  const trimmed = typeof reasonRaw === 'string' ? reasonRaw.trim() : '';
  user.blockedReason = trimmed.slice(0, 500);

  await user.save();
  await suspendUserProducts(user._id);

  // Create audit log
  await createAuditLog({
    action: 'user_blocked',
    targetUser: user._id,
    performedBy: req.user.id,
    details: {
      userName: user.name,
      userEmail: user.email,
      reason: user.blockedReason
    },
    ipAddress: req.ip || req.connection?.remoteAddress
  });

  // Send real-time notification + disconnect user (fire-and-forget - don't block response)
  const restrictedUserIds = [String(user._id)];
  createNotification({
    userId: user._id,
    actorId: req.user.id,
    type: 'account_restriction',
    metadata: {
      restrictionType: 'blocked',
      restrictionLabel: 'Compte suspendu',
      reason: user.blockedReason || 'Votre compte a été suspendu par un administrateur.',
      message: user.blockedReason
        ? `Votre compte a été suspendu. Raison: ${user.blockedReason}`
        : 'Votre compte a été suspendu par un administrateur. Contactez le support pour plus d\'informations.'
    },
    priority: 'CRITICAL',
    pushEnabled: true
  });

  const populated = await user.populate('shopVerifiedBy', 'name email');
  res.json(toAdminUserResponse(populated));
});

export const unblockUser = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });

  user.isBlocked = false;
  user.blockedAt = undefined;
  user.blockedReason = undefined;

  await user.save();
  await restoreSuspendedProducts(user._id);

  // Create audit log
  await createAuditLog({
    action: 'user_unblocked',
    targetUser: user._id,
    performedBy: req.user.id,
    details: {
      userName: user.name,
      userEmail: user.email
    },
    ipAddress: req.ip || req.connection?.remoteAddress
  });

  // Notify user their account was restored (fire-and-forget)
  createNotification({
    userId: user._id,
    actorId: req.user.id,
    type: 'account_restriction_lifted',
    metadata: {
      restrictionType: 'blocked',
      restrictionLabel: 'Compte suspendu',
      message: 'Votre compte a été réactivé par un administrateur. Vous pouvez à nouveau utiliser HDMarket.'
    },
    priority: 'HIGH',
    pushEnabled: true
  });

  res.json(toAdminUserResponse(user));
});

export const reviewAccountReactivation = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;
  const decision = String(req.body?.decision || '').trim().toLowerCase();
  const note = String(req.body?.note || '').trim().slice(0, 500);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }
  if (!['approve', 'reject'].includes(decision)) {
    return res.status(400).json({ message: 'Décision de réactivation invalide.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });
  if (user.reactivationRequest?.status !== 'pending') {
    return res.status(409).json({ message: 'Aucune demande de réactivation en attente.' });
  }
  if (decision === 'approve' && (user.isBlocked || user.isLocked)) {
    return res.status(409).json({
      message: 'Le compte est suspendu ou verrouillé. Retirez cette restriction avant de le réactiver.'
    });
  }

  const now = new Date();
  if (decision === 'approve') {
    user.isActive = true;
    user.deactivatedAt = null;
    user.deactivationSource = '';
    user.deactivationReason = '';
    user.sessionsInvalidatedAt = now;
  }
  user.reactivationRequest.status = decision === 'approve' ? 'approved' : 'rejected';
  user.reactivationRequest.reviewedAt = now;
  user.reactivationRequest.reviewedBy = req.user.id;
  user.reactivationRequest.reviewNote = note;
  await user.save();

  if (decision === 'approve') {
    const products = await Product.find({
      user: user._id,
      status: 'disabled',
      disabledByAccountDeactivation: true
    }).select('_id lastStatusBeforeDisable');
    const allowedStatuses = new Set(['pending', 'approved', 'scheduled', 'rejected']);
    if (products.length) {
      await Product.bulkWrite(
        products.map((product) => ({
          updateOne: {
            filter: { _id: product._id },
            update: {
              $set: {
                status: allowedStatuses.has(product.lastStatusBeforeDisable)
                  ? product.lastStatusBeforeDisable
                  : 'approved',
                lastStatusBeforeDisable: null,
                disabledByAccountDeactivation: false
              }
            }
          }
        }))
      );
    }
  }

  await Promise.allSettled([
    invalidateUserCache(user._id, ['users', 'products', 'dashboard', 'analytics']),
    invalidateShopCache(user._id),
    ...(decision === 'approve' ? [invalidateProductCache()] : []),
    resolveValidationTaskNotifications({
      entityType: 'user',
      entityId: `account-reactivation:${user._id}`,
      actionStatus: 'DONE',
      actorId: req.user.id,
      validationType: 'other'
    }),
    createAuditLog({
      action:
        decision === 'approve'
          ? 'account_reactivation_approved'
          : 'account_reactivation_rejected',
      targetUser: user._id,
      performedBy: req.user.id,
      details: { userName: user.name, userEmail: user.email, note },
      ipAddress: req.ip || req.connection?.remoteAddress
    }),
    createAuditLogEntry({
      performedBy: req.user.id,
      targetUser: user._id,
      actionType:
        decision === 'approve'
          ? 'account_reactivation_approved'
          : 'account_reactivation_rejected',
      previousValue: { isActive: false, requestStatus: 'pending' },
      newValue: {
        isActive: decision === 'approve',
        requestStatus: decision === 'approve' ? 'approved' : 'rejected',
        note
      },
      req
    })
  ]);

  const populated = await user.populate('shopVerifiedBy', 'name email');
  return res.json({
    message:
      decision === 'approve'
        ? 'Le compte a été réactivé.'
        : 'La demande de réactivation a été refusée.',
    user: toAdminUserResponse(populated)
  });
});

export const updateShopVerification = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;
  const { verified } = req.body || {};

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });

  if (user.accountType !== 'shop') {
    return res.status(400).json({ message: 'Cet utilisateur n’est pas une boutique.' });
  }

  const previouslyVerified = Boolean(user.shopVerified);
  const shouldVerify = Boolean(verified);
  user.shopVerified = shouldVerify;
  user.shopVerifiedBy = shouldVerify ? req.user.id : null;
  user.shopVerifiedAt = shouldVerify ? new Date() : null;
  await user.save();
  const populated = await user.populate('shopVerifiedBy', 'name email');

  // Create audit log if status changed
  if (previouslyVerified !== shouldVerify) {
    await createAuditLog({
      action: shouldVerify ? 'shop_verified' : 'shop_unverified',
      targetUser: user._id,
      performedBy: req.user.id,
      details: {
        userName: user.name,
        shopName: user.shopName || '',
        previouslyVerified,
        nowVerified: shouldVerify
      },
      ipAddress: req.ip || req.connection?.remoteAddress
    });
  }

  if (shouldVerify && !previouslyVerified) {
    // Fire-and-forget: don't block response
    createNotification({
      userId: user._id,
      actorId: req.user.id,
      type: 'shop_verified',
      metadata: {
        shopName: user.shopName || '',
        verifiedAt: user.shopVerifiedAt
      }
    });
  }
  res.json(toAdminUserResponse(populated));
});

export const reviewShopLocation = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;
  const decision = String(req.body?.decision || '').trim().toLowerCase();
  const reason = String(req.body?.reason || '').trim().slice(0, 500);

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }
  if (!['approve', 'reject'].includes(decision)) {
    return res.status(400).json({ message: 'Décision invalide.' });
  }

  const user = await User.findById(id).populate('shopVerifiedBy', 'name email');
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });
  if (user.accountType !== 'shop') {
    return res.status(400).json({ message: 'Cet utilisateur n’est pas une boutique.' });
  }

  const currentCoords = toCoordinatesObject(user.shopLocation?.coordinates);
  if (!currentCoords) {
    return res.status(400).json({ message: 'Cette boutique n’a pas de position GPS à réviser.' });
  }

  const previousState = {
    shopLocationVerified: Boolean(user.shopLocationVerified),
    shopLocationNeedsReview: Boolean(user.shopLocationNeedsReview),
    shopLocationReviewStatus: user.shopLocationReviewStatus || 'approved',
    shopLocationReviewFlags: Array.isArray(user.shopLocationReviewFlags) ? user.shopLocationReviewFlags : [],
    shopLocationTrustScore: Number.isFinite(Number(user.shopLocationTrustScore))
      ? Number(user.shopLocationTrustScore)
      : 0
  };

  const now = new Date();
  if (decision === 'approve') {
    user.shopLocationVerified = true;
    user.shopLocationNeedsReview = false;
    user.shopLocationReviewStatus = 'approved';
    user.shopLocationReviewFlags = [];
  } else {
    user.shopLocationVerified = false;
    user.shopLocationNeedsReview = true;
    user.shopLocationReviewStatus = 'rejected';
    const flags = Array.isArray(user.shopLocationReviewFlags) ? [...user.shopLocationReviewFlags] : [];
    flags.unshift('rejected_by_admin');
    user.shopLocationReviewFlags = Array.from(new Set(flags)).slice(0, 10);
  }

  const history = Array.isArray(user.shopLocationHistory) ? [...user.shopLocationHistory] : [];
  history.unshift({
    coordinates: [currentCoords.longitude, currentCoords.latitude],
    accuracy: Number.isFinite(Number(user.shopLocationAccuracy)) ? Number(user.shopLocationAccuracy) : null,
    updatedAt: now,
    source: decision === 'approve' ? 'admin_approved' : 'admin_rejected',
    trustScore: Number.isFinite(Number(user.shopLocationTrustScore))
      ? Number(user.shopLocationTrustScore)
      : null
  });
  user.shopLocationHistory = history.slice(0, 50);
  await user.save();

  const auditAction = decision === 'approve' ? 'shop_location_review_approved' : 'shop_location_review_rejected';
  await createAuditLog({
    action: auditAction,
    targetUser: user._id,
    performedBy: req.user.id,
    details: {
      userName: user.name,
      userEmail: user.email,
      shopName: user.shopName || '',
      reason,
      decision,
      previousState,
      nextState: {
        shopLocationVerified: Boolean(user.shopLocationVerified),
        shopLocationNeedsReview: Boolean(user.shopLocationNeedsReview),
        shopLocationReviewStatus: user.shopLocationReviewStatus || 'approved',
        shopLocationReviewFlags: Array.isArray(user.shopLocationReviewFlags) ? user.shopLocationReviewFlags : [],
        shopLocationTrustScore: Number.isFinite(Number(user.shopLocationTrustScore))
          ? Number(user.shopLocationTrustScore)
          : 0
      },
      coordinates: {
        longitude: currentCoords.longitude,
        latitude: currentCoords.latitude
      }
    },
    ipAddress: req.ip || req.connection?.remoteAddress
  });

  await createAuditLogEntry({
    performedBy: req.user.id,
    targetUser: user._id,
    actionType: auditAction,
    previousValue: previousState,
    newValue: {
      ...previousState,
      shopLocationVerified: Boolean(user.shopLocationVerified),
      shopLocationNeedsReview: Boolean(user.shopLocationNeedsReview),
      shopLocationReviewStatus: user.shopLocationReviewStatus || 'approved',
      shopLocationReviewFlags: Array.isArray(user.shopLocationReviewFlags) ? user.shopLocationReviewFlags : []
    },
    req,
    meta: {
      reason,
      decision
    }
  });

  return res.json({
    message:
      decision === 'approve'
        ? 'Localisation boutique approuvée.'
        : 'Localisation boutique rejetée. Une nouvelle preuve de position est requise.',
    user: toAdminUserResponse(user)
  });
});

export const getShopLocationTimeline = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const requestedLimit = Number(req.query?.limit || 50);
  const limit = Math.min(Math.max(Number.isFinite(requestedLimit) ? requestedLimit : 50, 1), 200);

  const user = await User.findById(id)
    .select(
      'name email accountType shopName shopAddress shopLocation shopLocationAccuracy shopLocationVerified shopLocationUpdatedAt shopLocationTrustScore shopLocationNeedsReview shopLocationReviewStatus shopLocationReviewFlags shopLocationHistory'
    )
    .lean();
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });
  if (user.accountType !== 'shop') {
    return res.status(400).json({ message: 'Cet utilisateur n’est pas une boutique.' });
  }

  const reviewLogs = await AdminAuditLog.find({
    targetUser: user._id,
    action: { $in: LOCATION_REVIEW_ACTIONS }
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('performedBy', 'name email')
    .lean();

  const currentCoordinates = toCoordinatesObject(user.shopLocation?.coordinates);
  const currentEntry = currentCoordinates
    ? [
        {
          id: 'current-location',
          type: 'current_location',
          createdAt: user.shopLocationUpdatedAt || null,
          source: 'current',
          coordinates: {
            longitude: currentCoordinates.longitude,
            latitude: currentCoordinates.latitude
          },
          accuracy: Number.isFinite(Number(user.shopLocationAccuracy))
            ? Number(user.shopLocationAccuracy)
            : null,
          trustScore: Number.isFinite(Number(user.shopLocationTrustScore))
            ? Number(user.shopLocationTrustScore)
            : 0,
          reviewStatus: user.shopLocationReviewStatus || 'approved',
          needsReview: Boolean(user.shopLocationNeedsReview),
          reviewFlags: Array.isArray(user.shopLocationReviewFlags) ? user.shopLocationReviewFlags : [],
          verified: Boolean(user.shopLocationVerified)
        }
      ]
    : [];

  const historyEntries = (Array.isArray(user.shopLocationHistory) ? user.shopLocationHistory : [])
    .map((entry, index) => {
      const coordinates = toCoordinatesObject(entry?.coordinates);
      if (!coordinates) return null;
      return {
        id: `location-history-${index}`,
        type: 'location_update',
        createdAt: entry?.updatedAt || null,
        source: String(entry?.source || 'history'),
        coordinates: {
          longitude: coordinates.longitude,
          latitude: coordinates.latitude
        },
        accuracy: Number.isFinite(Number(entry?.accuracy)) ? Number(entry.accuracy) : null,
        trustScore: Number.isFinite(Number(entry?.trustScore)) ? Number(entry.trustScore) : null
      };
    })
    .filter(Boolean);

  const reviewEntries = reviewLogs.map((log) => ({
    id: `review-${log._id}`,
    type: 'review_action',
    createdAt: log.createdAt || null,
    action: log.action,
    reason: String(log?.details?.reason || '').trim(),
    performedBy: log.performedBy
      ? {
          id: String(log.performedBy._id),
          name: log.performedBy.name,
          email: log.performedBy.email
        }
      : null,
    details: log.details || {}
  }));

  const entries = [...currentEntry, ...historyEntries, ...reviewEntries]
    .sort((a, b) => {
      const aTime = new Date(a?.createdAt || 0).getTime();
      const bTime = new Date(b?.createdAt || 0).getTime();
      return bTime - aTime;
    })
    .slice(0, limit);

  return res.json({
    user: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      shopName: user.shopName || '',
      shopAddress: user.shopAddress || '',
      shopLocationVerified: Boolean(user.shopLocationVerified),
      shopLocationNeedsReview: Boolean(user.shopLocationNeedsReview),
      shopLocationReviewStatus: user.shopLocationReviewStatus || 'approved',
      shopLocationTrustScore: Number.isFinite(Number(user.shopLocationTrustScore))
        ? Number(user.shopLocationTrustScore)
        : 0
    },
    entries,
    total: entries.length
  });
});

export const updateUserRole = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;
  const { role } = req.body || {};
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  if (!['user', 'manager', 'delivery_agent'].includes(role)) {
    return res.status(400).json({ message: 'Rôle non autorisé.' });
  }

  if (req.user?.id && id === req.user.id) {
    return res.status(400).json({ message: 'Vous ne pouvez pas modifier votre propre rôle.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });

  if (['admin', 'founder'].includes(user.role)) {
    return res.status(400).json({ message: "Impossible de modifier le rôle d'un administrateur ou fondateur." });
  }

  const previousRole = user.role;
  user.role = role;
  user.sessionsInvalidatedAt = new Date();
  await user.save();

  // Create audit log
  await createAuditLog({
    action: 'role_changed',
    targetUser: user._id,
    performedBy: req.user.id,
    details: {
      userName: user.name,
      userEmail: user.email,
      previousRole,
      newRole: role
    },
    ipAddress: req.ip || req.connection?.remoteAddress
  });
  await createAuditLogEntry({
    performedBy: req.user.id,
    targetUser: user._id,
    actionType: 'role_changed',
    previousValue: { role: previousRole },
    newValue: { role },
    req
  });

  const populated = await user.populate('shopVerifiedBy', 'name email');
  res.json(toAdminUserResponse(populated));
});

// Assign which countries an 'admin' account may manage. An empty list means
// the admin is platform-wide (no country restriction). Reachable only through
// the global-admin-only path in adminRoutes (scoped admins are blocked there).
export const updateUserAdminCountries = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;
  const requested = Array.isArray(req.body?.adminCountryIds) ? req.body.adminCountryIds : [];

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }
  if (req.user?.id && id === req.user.id) {
    return res.status(400).json({ message: 'Vous ne pouvez pas restreindre votre propre accès pays.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });
  if (String(user.role || '').toLowerCase() !== 'admin') {
    return res.status(400).json({ message: 'Seuls les comptes admin peuvent être limités à des pays.' });
  }

  const uniqueIds = [
    ...new Set(
      requested
        .map((value) => String(value || '').trim())
        .filter((value) => mongoose.Types.ObjectId.isValid(value))
    )
  ];
  if (uniqueIds.length) {
    const existing = await Country.countDocuments({ _id: { $in: uniqueIds } });
    if (existing !== uniqueIds.length) {
      return res.status(400).json({ message: 'Un ou plusieurs pays sont introuvables.' });
    }
  }

  const previous = (user.adminCountryIds || []).map(String);
  user.adminCountryIds = uniqueIds.map((value) => new mongoose.Types.ObjectId(value));
  user.sessionsInvalidatedAt = new Date();
  await user.save();

  await createAuditLog({
    action: 'admin_country_scope_changed',
    targetUser: user._id,
    performedBy: req.user.id,
    details: {
      userName: user.name,
      userEmail: user.email,
      previousAdminCountryIds: previous,
      newAdminCountryIds: uniqueIds
    },
    ipAddress: req.ip || req.connection?.remoteAddress
  });

  res.json({
    message: uniqueIds.length ? 'Pays administrés mis à jour.' : 'Accès global : cet admin gère tous les pays.',
    adminCountryIds: uniqueIds
  });
});

export const promoteUserToDeliveryGuy = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  if (req.user?.id && id === req.user.id) {
    return res.status(400).json({ message: 'Vous ne pouvez pas modifier votre propre compte.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });

  if (['admin', 'founder'].includes(String(user.role || '').toLowerCase())) {
    return res.status(400).json({
      message: "Impossible de promouvoir un administrateur/fondateur en livreur."
    });
  }

  const previousRole = String(user.role || 'user').toLowerCase();
  const normalizedUserPhone = String(user.phone || '').trim();
  const requestedFullName = String(req.body?.fullName || '').trim();
  const requestedPhone = String(req.body?.phone || '').trim();
  const requestedPhotoUrl = String(req.body?.photoUrl || '').trim();
  const requestedVehicleType = String(req.body?.vehicleType || '').trim();
  const requestedNotes = String(req.body?.notes || '').trim();
  const requestedCityId = mongoose.Types.ObjectId.isValid(req.body?.cityId)
    ? req.body.cityId
    : null;
  const requestedCommunes = Array.isArray(req.body?.communes)
    ? req.body.communes.filter((entry) => mongoose.Types.ObjectId.isValid(entry))
    : [];
  const requestedActive =
    typeof req.body?.isActive === 'boolean'
      ? req.body.isActive
      : typeof req.body?.active === 'boolean'
      ? req.body.active
      : true;

  let deliveryGuy = await DeliveryGuy.findOne({ userId: user._id });
  let profileCreated = false;
  let linkedByPhoneFallback = false;

  if (!deliveryGuy && normalizedUserPhone) {
    const byPhone = await DeliveryGuy.findOne({ phone: normalizedUserPhone });
    if (byPhone) {
      if (byPhone.userId && String(byPhone.userId) !== String(user._id)) {
        return res.status(409).json({
          message:
            'Ce numéro est déjà lié à un autre profil livreur. Mettez à jour la fiche livreur manuellement.'
        });
      }
      deliveryGuy = byPhone;
      linkedByPhoneFallback = true;
    }
  }

  if (!deliveryGuy) {
    deliveryGuy = await DeliveryGuy.create({
      userId: user._id,
      fullName: requestedFullName || user.name || 'Livreur',
      name: requestedFullName || user.name || 'Livreur',
      photoUrl: requestedPhotoUrl || String(user.shopLogo || '').trim(),
      phone: requestedPhone || normalizedUserPhone || '',
      cityId: requestedCityId,
      communes: requestedCommunes,
      isActive: Boolean(requestedActive),
      active: Boolean(requestedActive),
      vehicleType: requestedVehicleType || '',
      notes: requestedNotes || ''
    });
    profileCreated = true;
  } else {
    deliveryGuy.userId = user._id;
    deliveryGuy.fullName = requestedFullName || deliveryGuy.fullName || deliveryGuy.name || user.name || 'Livreur';
    deliveryGuy.name = deliveryGuy.fullName;
    if (requestedPhotoUrl) {
      deliveryGuy.photoUrl = requestedPhotoUrl;
    } else if (!String(deliveryGuy.photoUrl || '').trim() && String(user.shopLogo || '').trim()) {
      deliveryGuy.photoUrl = String(user.shopLogo || '').trim();
    }
    if (requestedPhone || !String(deliveryGuy.phone || '').trim()) {
      deliveryGuy.phone = requestedPhone || normalizedUserPhone || '';
    }
    if (requestedCityId) {
      deliveryGuy.cityId = requestedCityId;
    }
    if (requestedCommunes.length) {
      deliveryGuy.communes = requestedCommunes;
    }
    if (typeof req.body?.isActive === 'boolean' || typeof req.body?.active === 'boolean') {
      deliveryGuy.isActive = Boolean(requestedActive);
      deliveryGuy.active = Boolean(requestedActive);
    } else if (deliveryGuy.isActive === false && deliveryGuy.active === false) {
      deliveryGuy.isActive = true;
      deliveryGuy.active = true;
    }
    if (requestedVehicleType) deliveryGuy.vehicleType = requestedVehicleType;
    if (requestedNotes) deliveryGuy.notes = requestedNotes;
    await deliveryGuy.save();
  }

  if (previousRole !== 'delivery_agent') {
    user.role = 'delivery_agent';
    await user.save();
  }

  await createAuditLog({
    action: 'role_changed',
    targetUser: user._id,
    performedBy: req.user.id,
    details: {
      userName: user.name,
      userEmail: user.email,
      previousRole,
      newRole: 'delivery_agent',
      deliveryGuyId: String(deliveryGuy._id),
      profileCreated,
      linkedByPhoneFallback
    },
    ipAddress: req.ip || req.connection?.remoteAddress
  });

  await createAuditLogEntry({
    performedBy: req.user.id,
    targetUser: user._id,
    actionType: 'role_changed',
    previousValue: { role: previousRole },
    newValue: {
      role: 'delivery_agent',
      deliveryGuyId: String(deliveryGuy._id),
      profileCreated,
      linkedByPhoneFallback
    },
    req
  });

  const populatedUser = await user.populate('shopVerifiedBy', 'name email');
  return res.json({
    message:
      previousRole === 'delivery_agent'
        ? 'Profil livreur lié/mis à jour avec succès.'
        : 'Utilisateur promu en livreur et profil lié avec succès.',
    user: toAdminUserResponse(populatedUser),
    deliveryGuy: {
      id: String(deliveryGuy._id),
      fullName: deliveryGuy.fullName || deliveryGuy.name || '',
      phone: deliveryGuy.phone || '',
      isActive: Boolean(deliveryGuy.isActive ?? deliveryGuy.active),
      photoUrl: String(deliveryGuy.photoUrl || '').trim(),
      profileImage: String(deliveryGuy.photoUrl || '').trim()
    },
    profileCreated,
    linkedByPhoneFallback
  });
});

/**
 * Unlink the delivery guy profile from a user (founder/admin). The user is no longer a livreur
 * but the DeliveryGuy document is kept (userId set to null) so their data is preserved and
 * they can be re-linked later when promoted again.
 */
export const unlinkUserFromDeliveryGuy = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  if (req.user?.id && id === req.user.id) {
    return res.status(400).json({ message: 'Vous ne pouvez pas modifier votre propre compte.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });

  if (['admin', 'founder'].includes(String(user.role || '').toLowerCase())) {
    return res.status(400).json({
      message: "Impossible de modifier le rôle d'un administrateur ou fondateur."
    });
  }

  const deliveryGuy = await DeliveryGuy.findOne({ userId: user._id });
  if (!deliveryGuy) {
    return res.status(404).json({
      message: "Aucun profil livreur lié à cet utilisateur."
    });
  }

  const previousRole = String(user.role || 'user').toLowerCase();
  const deliveryGuyId = deliveryGuy._id;

  // Unlink only: clear userId so the user is no longer a livreur; keep all DeliveryGuy data
  deliveryGuy.userId = null;
  await deliveryGuy.save();

  // Revert user role to normal user so they no longer have courier access
  user.role = 'user';
  await user.save();

  await createAuditLog({
    action: 'delivery_guy_unlinked',
    targetUser: user._id,
    performedBy: req.user.id,
    details: {
      userName: user.name,
      userEmail: user.email,
      previousRole,
      deliveryGuyId: String(deliveryGuyId),
      deliveryGuyPreserved: true
    },
    ipAddress: req.ip || req.connection?.remoteAddress
  });

  await createAuditLogEntry({
    performedBy: req.user.id,
    targetUser: user._id,
    actionType: 'delivery_guy_unlinked',
    previousValue: { role: previousRole, deliveryGuyId: String(deliveryGuyId) },
    newValue: { role: 'user', deliveryGuyPreserved: true },
    req
  });

  const populatedUser = await user.populate('shopVerifiedBy', 'name email');
  return res.json({
    message: 'Profil livreur délié. Les données du livreur sont conservées pour une éventuelle réaffectation.',
    user: toAdminUserResponse(populatedUser),
    deliveryGuyPreserved: true,
    deliveryGuyId: String(deliveryGuyId)
  });
});

/**
 * Admin sets a user's password (no verification code). Optionally force logout.
 */
export const setUserPassword = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;
  const newPassword = String(req.body?.newPassword || '').trim();
  const forceLogout = Boolean(req.body?.forceLogout);

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ message: 'Le mot de passe doit contenir au moins 6 caractères.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable.' });

  if (req.user?.id && id === req.user.id) {
    return res.status(400).json({ message: 'Utilisez la page profil pour modifier votre propre mot de passe.' });
  }

  user.password = newPassword;
  if (forceLogout) {
    user.sessionsInvalidatedAt = new Date();
  }
  await user.save();

  await createAuditLog({
    action: 'admin_set_password',
    targetUser: user._id,
    performedBy: req.user.id,
    details: { userName: user.name, userEmail: user.email, forceLogout },
    ipAddress: req.ip || req.connection?.remoteAddress
  });

  const populated = await User.findById(id)
    .select(
      'name email phone role accountType shopName shopAddress shopLogo profileImage shopVerified shopVerifiedBy shopVerifiedAt shopLocation shopLocationAccuracy shopLocationVerified shopLocationUpdatedAt shopLocationTrustScore shopLocationNeedsReview shopLocationReviewStatus shopLocationReviewFlags shopLocationHistory createdAt updatedAt isBlocked blockedAt blockedReason followersCount restrictions canReadFeedback canVerifyPayments canManageBoosts canManageComplaints canManageProducts canManageDelivery canManageHelpCenter canManageChatTemplates'
    )
    .populate('shopVerifiedBy', 'name email')
    .lean();
  return res.json({
    message: 'Mot de passe mis à jour.',
    user: toAdminUserResponse(populated)
  });
});

export const updateAllProductSalesCount = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  try {
    const result = await updateProductSalesCount();
    res.json({
      message: 'Mise à jour des ventes réussie',
      updated: result.updated,
      withSales: result.withSales
    });
  } catch (error) {
    res.status(500).json({
      message: 'Erreur lors de la mise à jour des ventes',
      error: error.message
    });
  }
});

export const listVerifiedShopsAdmin = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const shops = await User.find({ accountType: 'shop', shopVerified: true })
    .select(
      'shopName shopAddress shopLogo shopVerifiedAt shopVerifiedBy phone city country'
    )
    .populate('shopVerifiedBy', 'name email');

  res.json(
    shops.map((shop) => ({
      id: shop._id,
      shopName: shop.shopName || '',
      shopAddress: shop.shopAddress || '',
      shopLogo: shop.shopLogo || '',
      shopVerifiedAt: shop.shopVerifiedAt,
      shopVerifiedBy: shop.shopVerifiedBy
        ? {
            id: shop.shopVerifiedBy._id,
            name: shop.shopVerifiedBy.name,
            email: shop.shopVerifiedBy.email
          }
        : null
    }))
  );
});

export const getUserAccountTypeHistory = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { userId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const history = await AccountTypeChange.find({ user: userId })
    .sort({ createdAt: -1 })
    .populate('changedBy', 'name email')
    .lean();

  res.json({
    history,
    total: history.length
  });
});

export const listPaymentVerifiers = asyncHandler(async (req, res) => {
  ensureAdminRole(req);

  const verifiers = await User.find({ canVerifyPayments: true })
    .select('_id name email phone canVerifyPayments')
    .sort({ name: 1 })
    .lean();

  const formattedVerifiers = verifiers.map(verifier => ({
    id: verifier._id.toString(),
    name: verifier.name,
    email: verifier.email,
    phone: verifier.phone,
    canVerifyPayments: Boolean(verifier.canVerifyPayments)
  }));

  res.json({ verifiers: formattedVerifiers });
});

export const listBoostManagers = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const managers = await User.find({ canManageBoosts: true })
    .select('_id name email phone canManageBoosts')
    .sort({ name: 1 })
    .lean();
  res.json(
    managers.map((manager) => ({
      _id: manager._id.toString(),
      name: manager.name,
      email: manager.email,
      phone: manager.phone,
      canManageBoosts: Boolean(manager.canManageBoosts)
    }))
  );
});

export const toggleBoostManager = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { userId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }
  const user = await User.findById(userId);
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }
  
  if (['admin', 'founder'].includes(user.role)) {
    return res.status(400).json({ message: 'Impossible de modifier les permissions d\'un administrateur ou fondateur.' });
  }
  
  user.canManageBoosts = !user.canManageBoosts;
  user.sessionsInvalidatedAt = new Date(); // force re-login so permission takes immediate effect
  await user.save();
  res.json({
    message: user.canManageBoosts
      ? 'Utilisateur ajouté comme gestionnaire de boosts.'
      : 'Permission de gestion des boosts retirée.',
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      canManageBoosts: user.canManageBoosts
    }
  });
});

export const togglePaymentVerifier = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { userId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const user = await User.findById(userId);
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }

  if (['admin', 'founder'].includes(user.role)) {
    return res.status(400).json({ message: 'Impossible de modifier les permissions d\'un administrateur ou fondateur.' });
  }

  // Toggle the permission
  user.canVerifyPayments = !user.canVerifyPayments;
  user.sessionsInvalidatedAt = new Date();
  await user.save();

  res.json({
    message: user.canVerifyPayments
      ? 'Utilisateur ajouté comme vérificateur de paiements.'
      : 'Permission de vérificateur de paiements retirée.',
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      canVerifyPayments: user.canVerifyPayments
    }
  });
});

export const listComplaintManagers = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const managers = await User.find({ canManageComplaints: true })
    .select('_id name email phone canManageComplaints')
    .sort({ name: 1 })
    .lean();
  res.json({
    managers: managers.map((m) => ({
      id: m._id.toString(),
      name: m.name,
      email: m.email,
      phone: m.phone,
      canManageComplaints: Boolean(m.canManageComplaints)
    }))
  });
});

export const toggleComplaintManager = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { userId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }
  const user = await User.findById(userId);
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }
  if (['admin', 'founder'].includes(user.role)) {
    return res.status(400).json({ message: 'Impossible de modifier les permissions d\'un administrateur ou fondateur.' });
  }
  user.canManageComplaints = !user.canManageComplaints;
  user.sessionsInvalidatedAt = new Date();
  await user.save();
  res.json({
    message: user.canManageComplaints
      ? 'Utilisateur ajouté comme responsable des réclamations.'
      : 'Permission responsable réclamations retirée.',
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      canManageComplaints: user.canManageComplaints
    }
  });
});

export const listProductManagers = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const managers = await User.find({ canManageProducts: true })
    .select('_id name email phone canManageProducts')
    .sort({ name: 1 })
    .lean();
  res.json({
    managers: managers.map((m) => ({
      id: m._id.toString(),
      name: m.name,
      email: m.email,
      phone: m.phone,
      canManageProducts: Boolean(m.canManageProducts)
    }))
  });
});

export const toggleProductManager = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { userId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }
  const user = await User.findById(userId);
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }
  if (['admin', 'founder'].includes(user.role)) {
    return res.status(400).json({ message: 'Impossible de modifier les permissions d\'un administrateur ou fondateur.' });
  }
  user.canManageProducts = !user.canManageProducts;
  user.sessionsInvalidatedAt = new Date();
  await user.save();
  res.json({
    message: user.canManageProducts
      ? 'Utilisateur ajouté comme gestionnaire des produits.'
      : 'Permission gestionnaire produits retirée.',
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      canManageProducts: user.canManageProducts
    }
  });
});

export const listDeliveryManagers = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const managers = await User.find({ canManageDelivery: true })
    .select('_id name email phone canManageDelivery')
    .sort({ name: 1 })
    .lean();
  res.json({
    managers: managers.map((m) => ({
      id: m._id.toString(),
      name: m.name,
      email: m.email,
      phone: m.phone,
      canManageDelivery: Boolean(m.canManageDelivery)
    }))
  });
});

export const toggleDeliveryManager = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { userId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }
  const user = await User.findById(userId);
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }
  if (['admin', 'founder'].includes(user.role)) {
    return res.status(400).json({ message: 'Impossible de modifier les permissions d\'un administrateur ou fondateur.' });
  }
  user.canManageDelivery = !user.canManageDelivery;
  user.sessionsInvalidatedAt = new Date();
  await user.save();
  res.json({
    message: user.canManageDelivery
      ? 'Utilisateur ajouté comme responsable des livreurs.'
      : 'Permission responsable livreurs retirée.',
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      canManageDelivery: user.canManageDelivery
    }
  });
});

export const listChatTemplateManagers = asyncHandler(async (req, res) => {
  ensureAdminRole(req);

  const { search = '', grantedOnly = 'false', limit = 50 } = req.query;
  const query = { role: { $ne: 'admin' } };
  if (String(grantedOnly) === 'true') {
    query.canManageChatTemplates = true;
  }

  if (search && String(search).trim()) {
    const safe = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(safe, 'i');
    query.$or = [{ name: regex }, { email: regex }, { phone: regex }];
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const users = await User.find(query)
    .select('_id name email phone role canManageChatTemplates')
    .sort({ canManageChatTemplates: -1, name: 1 })
    .limit(safeLimit)
    .lean();

  res.json({
    users: users.map((item) => ({
      id: item._id.toString(),
      name: item.name,
      email: item.email,
      phone: item.phone,
      role: item.role,
      canManageChatTemplates: Boolean(item.canManageChatTemplates)
    }))
  });
});

export const toggleChatTemplateManager = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { userId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const user = await User.findById(userId);
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }
  if (['admin', 'founder'].includes(user.role)) {
    return res.status(400).json({ message: "Impossible de modifier les permissions d'un administrateur ou fondateur." });
  }

  const wasGranted = Boolean(user.canManageChatTemplates);
  user.canManageChatTemplates = !wasGranted;
  user.sessionsInvalidatedAt = new Date();
  await user.save();

  await createAuditLog({
    action: user.canManageChatTemplates ? 'chat_template_access_granted' : 'chat_template_access_revoked',
    targetUser: user._id,
    performedBy: req.user.id,
    details: {
      previousValue: wasGranted,
      nextValue: Boolean(user.canManageChatTemplates),
      permission: 'canManageChatTemplates'
    },
    ipAddress: req.ip
  });

  res.json({
    message: user.canManageChatTemplates
      ? 'Accès gestion templates chat accordé.'
      : 'Accès gestion templates chat retiré.',
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      canManageChatTemplates: Boolean(user.canManageChatTemplates)
    }
  });
});

export const listHelpCenterEditors = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const editors = await User.find({ canManageHelpCenter: true })
    .select('_id name email phone canManageHelpCenter')
    .sort({ name: 1 })
    .lean();

  res.json({
    editors: editors.map((editor) => ({
      id: editor._id.toString(),
      name: editor.name,
      email: editor.email,
      phone: editor.phone,
      canManageHelpCenter: Boolean(editor.canManageHelpCenter)
    }))
  });
});

export const toggleHelpCenterEditor = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { userId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }
  const user = await User.findById(userId);
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }
  if (['admin', 'founder'].includes(user.role)) {
    return res.status(400).json({ message: 'Impossible de modifier les permissions d\'un administrateur ou fondateur.' });
  }

  user.canManageHelpCenter = !user.canManageHelpCenter;
  user.sessionsInvalidatedAt = new Date();
  await user.save();

  res.json({
    message: user.canManageHelpCenter
      ? 'Utilisateur ajouté comme éditeur de la page aide.'
      : 'Permission d\'édition de la page aide retirée.',
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      canManageHelpCenter: user.canManageHelpCenter
    }
  });
});

/** Broadcast a notification to a safely filtered audience. Admin or founder only. */
export const broadcastNotification = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const {
    message,
    title,
    target = 'all',
    gender = 'all',
    city = '',
    shopId = '',
    actionLabel = '',
    dryRun = false
  } = req.body;
  if (!dryRun && (!message || typeof message !== 'string' || !message.trim())) {
    return res.status(400).json({ message: 'Le message de la notification est requis.' });
  }
  const countryFilter = getAdminCountryFilter(req.user, { countryId: req.body?.countryId });
  const filter = buildBroadcastRecipientFilter({
    target,
    gender,
    city,
    countryId: countryFilter?.countryId || ''
  });
  if (countryFilter?.countryId && typeof countryFilter.countryId === 'object') {
    filter.countryId = countryFilter.countryId;
  }
  const actorId = String(req.user.id);
  const recipientQuery = { ...filter, _id: { $ne: req.user.id } };

  let linkedShop = null;
  if (shopId) {
    linkedShop = await User.findOne({
      _id: shopId,
      accountType: 'shop',
      isActive: { $ne: false },
      ...(countryFilter || {})
    })
      .select('_id shopName name slug countryId')
      .lean();
    if (!linkedShop) {
      return res.status(400).json({ message: 'La boutique sélectionnée est introuvable ou inactive.' });
    }
  }

  const matched = await User.countDocuments(recipientQuery);
  if (dryRun) {
    return res.json({
      success: true,
      dryRun: true,
      matched,
      filters: { target, gender, city: String(city || '').trim() },
      linkedShop: linkedShop
        ? { id: String(linkedShop._id), name: linkedShop.shopName || linkedShop.name || '' }
        : null
    });
  }

  const users = await User.find(recipientQuery).select('_id countryId').lean();
  const trimmedMessage = message.trim();
  const trimmedTitle = title && typeof title === 'string' ? title.trim() : 'HDMarketCG';
  const trimmedActionLabel = String(actionLabel || '').trim();
  const shopLink = buildBroadcastShopLink(linkedShop);
  const resolvedActionLabel = linkedShop ? trimmedActionLabel || 'Voir la boutique' : '';
  const recipients = users.filter((u) => String(u._id) !== actorId);
  // Batch to bound concurrent DB/push writes instead of firing thousands at once.
  const BROADCAST_BATCH_SIZE = 200;
  let sent = 0;
  for (let i = 0; i < recipients.length; i += BROADCAST_BATCH_SIZE) {
    const batch = recipients.slice(i, i + BROADCAST_BATCH_SIZE);
    const results = await Promise.all(
      batch.map((u) =>
        createNotification({
          userId: u._id,
          actorId,
          countryId: u.countryId || null,
          type: 'admin_broadcast',
          metadata: {
            message: trimmedMessage,
            title: trimmedTitle,
            actionLabel: resolvedActionLabel,
            deepLink: shopLink,
            shopId: linkedShop ? String(linkedShop._id) : '',
            shopSlug: linkedShop?.slug || '',
            shopName: linkedShop?.shopName || linkedShop?.name || '',
            audienceFilters: { target, gender, city: String(city || '').trim() }
          },
          title: trimmedTitle,
          message: trimmedMessage,
          actionLabel: resolvedActionLabel,
          deepLink: shopLink,
          actionLink: shopLink,
          entityType: linkedShop ? 'shop' : '',
          entityId: linkedShop ? String(linkedShop._id) : ''
        })
      )
    );
    sent += results.filter(Boolean).length;
  }
  await createAuditLogEntry({
    performedBy: actorId,
    actionType: 'ADMIN_NOTIFICATION_BROADCAST_SENT',
    req,
    newValue: {
      title: trimmedTitle,
      messagePreview: trimmedMessage.slice(0, 160),
      sent,
      matched,
      filters: { target, gender, city: String(city || '').trim() },
      linkedShopId: linkedShop ? String(linkedShop._id) : '',
      shopLink
    },
    meta: { module: 'notifications', scope: 'global_broadcast' }
  }).catch(() => {});
  res.json({
    success: true,
    sent,
    total: matched,
    filters: { target, gender, city: String(city || '').trim() },
    linkedShop: linkedShop
      ? { id: String(linkedShop._id), name: linkedShop.shopName || linkedShop.name || '', link: shopLink }
      : null,
    message: `Notification envoyée à ${sent} utilisateur(s).`
  });
});

/** Export user phone numbers (admin only). Query: target = all | person | shop */
export const exportPhones = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const target = req.query.target || 'all';
  const filter = { role: { $in: ['user', 'manager'] } };
  if (target === 'person') {
    filter.accountType = 'person';
  } else if (target === 'shop') {
    filter.accountType = 'shop';
  }
  const users = await User.find(filter)
    .select('name email phone accountType')
    .sort({ createdAt: 1 })
    .lean();
  const list = users.map((u) => ({
    phone: u.phone || '',
    name: u.name || '',
    email: u.email || '',
    accountType: u.accountType || 'person'
  }));
  res.json({ users: list, total: list.length });
});

// ============================================================================
// USER RESTRICTIONS MANAGEMENT
// ============================================================================

const VALID_RESTRICTION_TYPES = getRestrictionTypes();

/** Get all restrictions for a user */
export const getUserRestrictions = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const user = await User.findById(id).select('restrictions name email');
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }

  const restrictions = {};
  for (const type of VALID_RESTRICTION_TYPES) {
    restrictions[type] = formatRestriction(user.restrictions?.[type]);
  }

  res.json({ userId: id, restrictions });
});

/** Apply or update a restriction for a user */
export const setUserRestriction = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id, type } = req.params;
  const { restricted, startDate, endDate, reason } = req.body || {};

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  if (!VALID_RESTRICTION_TYPES.includes(type)) {
    return res.status(400).json({
      message: `Type de restriction invalide. Types valides: ${VALID_RESTRICTION_TYPES.join(', ')}`
    });
  }

  const user = await User.findById(id);
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }

  if (['admin', 'founder'].includes(user.role)) {
    return res.status(400).json({ message: 'Impossible de restreindre un administrateur ou fondateur.' });
  }

  if (req.user?.id && user._id.equals(req.user.id)) {
    return res.status(400).json({ message: 'Vous ne pouvez pas vous restreindre vous-même.' });
  }

  // Initialize restrictions object if it doesn't exist
  if (!user.restrictions) {
    user.restrictions = {};
  }

  // Parse dates
  let parsedStartDate = null;
  let parsedEndDate = null;

  if (startDate) {
    parsedStartDate = new Date(startDate);
    if (isNaN(parsedStartDate.getTime())) {
      return res.status(400).json({ message: 'Date de début invalide.' });
    }
  }

  if (endDate) {
    parsedEndDate = new Date(endDate);
    if (isNaN(parsedEndDate.getTime())) {
      return res.status(400).json({ message: 'Date de fin invalide.' });
    }
  }

  if (parsedStartDate && parsedEndDate && parsedStartDate >= parsedEndDate) {
    return res.status(400).json({ message: 'La date de fin doit être après la date de début.' });
  }

  // Set the restriction
  const trimmedReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
  const wasRestricted = user.restrictions?.[type]?.restricted || false;

  user.restrictions[type] = {
    restricted: Boolean(restricted),
    startDate: parsedStartDate,
    endDate: parsedEndDate,
    reason: trimmedReason,
    restrictedBy: restricted ? req.user.id : null,
    restrictedAt: restricted ? new Date() : null
  };

  // Keep existing session revocation for legacy restrictions.
  const activeLoginSuspension = type === 'canLogin' && (!parsedStartDate || parsedStartDate <= new Date()) &&
    (!parsedEndDate || parsedEndDate > new Date());
  if (restricted && (activeLoginSuspension || !['canLogin', 'canPublish'].includes(type))) {
    user.sessionsInvalidatedAt = new Date();
  }

  await user.save();

  // Create audit log
  await createAuditLog({
    action: restricted ? 'restriction_applied' : 'restriction_removed',
    targetUser: user._id,
    performedBy: req.user.id,
    details: {
      userName: user.name,
      userEmail: user.email,
      restrictionType: type,
      restrictionLabel: getRestrictionLabel(type),
      wasRestricted,
      isRestricted: Boolean(restricted),
      startDate: parsedStartDate,
      endDate: parsedEndDate,
      reason: trimmedReason
    },
    ipAddress: req.ip || req.connection?.remoteAddress
  });

  // Send notification to user when restriction is applied
  if (restricted) {
    const restrictionLabel = getRestrictionLabel(type);
    const dateOptions = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };

    let dateInfo = '';
    if (parsedStartDate && parsedEndDate) {
      dateInfo = `Du ${parsedStartDate.toLocaleDateString('fr-FR', dateOptions)} au ${parsedEndDate.toLocaleDateString('fr-FR', dateOptions)}`;
    } else if (parsedStartDate) {
      dateInfo = `À partir du ${parsedStartDate.toLocaleDateString('fr-FR', dateOptions)}`;
    } else if (parsedEndDate) {
      dateInfo = `Jusqu'au ${parsedEndDate.toLocaleDateString('fr-FR', dateOptions)}`;
    } else {
      dateInfo = 'Immédiat et permanent';
    }

    const notificationMessage = trimmedReason
      ? `Restriction "${restrictionLabel}" appliquée. ${dateInfo}. Raison: ${trimmedReason}`
      : `Restriction "${restrictionLabel}" appliquée. ${dateInfo}.`;

    // Fire-and-forget: don't block response
    createNotification({
      userId: user._id,
      actorId: req.user.id,
      type: 'account_restriction',
      metadata: {
        restrictionType: type,
        restrictionLabel,
        startDate: parsedStartDate,
        endDate: parsedEndDate,
        reason: trimmedReason,
        message: notificationMessage
      }
    });
  } else if (wasRestricted) {
    const restrictionLabel = getRestrictionLabel(type);
    // Fire-and-forget: don't block response
    createNotification({
      userId: user._id,
      actorId: req.user.id,
      type: 'account_restriction_lifted',
      metadata: {
        restrictionType: type,
        restrictionLabel,
        message: `Votre restriction "${restrictionLabel}" a été levée. Vous pouvez à nouveau utiliser cette fonctionnalité.`
      }
    });
  }

  res.json({
    message: restricted
      ? `Restriction "${type}" appliquée avec succès.`
      : `Restriction "${type}" désactivée.`,
    restriction: formatRestriction(user.restrictions[type])
  });
});

/** Remove a restriction from a user */
export const removeUserRestriction = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id, type } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  if (!VALID_RESTRICTION_TYPES.includes(type)) {
    return res.status(400).json({
      message: `Type de restriction invalide. Types valides: ${VALID_RESTRICTION_TYPES.join(', ')}`
    });
  }

  const user = await User.findById(id);
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }

  const wasRestricted = user.restrictions?.[type]?.restricted;

  if (user.restrictions?.[type]) {
    const previousRestriction = { ...user.restrictions[type].toObject?.() || user.restrictions[type] };

    user.restrictions[type] = {
      restricted: false,
      startDate: null,
      endDate: null,
      reason: '',
      restrictedBy: null,
      restrictedAt: null
    };
    await user.save();

    // Create audit log
    if (wasRestricted) {
      await createAuditLog({
        action: 'restriction_removed',
        targetUser: user._id,
        performedBy: req.user.id,
        details: {
          userName: user.name,
          userEmail: user.email,
          restrictionType: type,
          restrictionLabel: getRestrictionLabel(type),
          previousRestriction: {
            startDate: previousRestriction.startDate,
            endDate: previousRestriction.endDate,
            reason: previousRestriction.reason
          }
        },
        ipAddress: req.ip || req.connection?.remoteAddress
      });
    }

    // Send notification if restriction was previously active
    if (wasRestricted) {
      const restrictionLabel = getRestrictionLabel(type);
      // Fire-and-forget: don't block response
      createNotification({
        userId: user._id,
        actorId: req.user.id,
        type: 'account_restriction_lifted',
        metadata: {
          restrictionType: type,
          restrictionLabel,
          message: `Votre restriction "${restrictionLabel}" a été levée. Vous pouvez à nouveau utiliser cette fonctionnalité.`
        }
      });
    }
  }

  res.json({
    message: `Restriction "${type}" supprimée.`,
    restriction: formatRestriction(user.restrictions?.[type])
  });
});

/** Get orders received by a seller (orders containing their products) */
export const getSellerReceivedOrders = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const status = req.query.status || 'all';

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const user = await User.findById(id).select('name email accountType shopName');
  if (!user) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }

  // Find all products owned by this seller
  const sellerProductIds = await Product.find({ user: id }).distinct('_id');

  if (sellerProductIds.length === 0) {
    return res.json({
      seller: { id: user._id, name: user.name, shopName: user.shopName || '' },
      orders: [],
      total: 0,
      page,
      totalPages: 0
    });
  }

  // Build order filter
  const orderFilter = { 'items.product': { $in: sellerProductIds } };
  if (status !== 'all') {
    orderFilter.status = status;
  }

  const total = await Order.countDocuments(orderFilter);
  const totalPages = Math.ceil(total / limit);
  const skip = (page - 1) * limit;

  const orders = await Order.find(orderFilter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .populate('customer', 'name email phone')
    .populate('items.product', 'title images price')
    .lean();

  const sellerProductIdSet = new Set(sellerProductIds.map((pid) => String(pid)));

  // Filter items to only show this seller's products
  const formattedOrders = orders.map((order) => ({
    id: order._id.toString(),
    orderNumber: order.orderNumber || order._id.toString().slice(-8).toUpperCase(),
    status: order.status,
    createdAt: order.createdAt,
    buyer: order.customer
      ? {
          id: order.customer._id.toString(),
          name: order.customer.name,
          email: order.customer.email,
          phone: order.customer.phone
        }
      : null,
    items: order.items
      .filter((item) => {
        const productId = item?.product?._id || item?.product;
        return productId ? sellerProductIdSet.has(String(productId)) : false;
      })
      .map((item) => ({
        product: item.product
          ? {
              id: (item.product._id || item.product).toString(),
              title: item.product.title || item?.snapshot?.title || 'Produit',
              image: item?.snapshot?.image || item.product.images?.[0] || null,
              price: Number(item?.unitPrice ?? item?.snapshot?.price ?? item.product.price ?? 0)
            }
          : null,
        quantity: item.quantity,
        price: Number(item?.unitPrice ?? item?.snapshot?.price ?? item?.price ?? 0),
        lineTotal: Number(
          item?.lineTotal ??
            Number(item?.unitPrice ?? item?.snapshot?.price ?? item?.price ?? 0) *
              Number(item?.quantity || 1)
        ),
        selectedAttributes: Array.isArray(item.selectedAttributes) ? item.selectedAttributes : []
      })),
    totalAmount: order.totalAmount,
    address: order.deliveryAddress || order.address || null
  }));

  res.json({
    seller: { id: user._id, name: user.name, shopName: user.shopName || '' },
    orders: formattedOrders,
    total,
    page,
    totalPages
  });
});

// ============================================================================
// ADMIN AUDIT LOGS
// ============================================================================

/** List audit logs with filtering and pagination */
export const listAuditLogs = asyncHandler(async (req, res) => {
  ensureAdminRole(req);

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const { action, targetUser, performedBy, startDate, endDate } = req.query;

  const filter = {};

  // Filter by action type
  if (action && typeof action === 'string') {
    filter.action = action;
  }

  // Filter by target user
  if (targetUser && mongoose.Types.ObjectId.isValid(targetUser)) {
    filter.targetUser = targetUser;
  }

  // Filter by admin who performed the action
  if (performedBy && mongoose.Types.ObjectId.isValid(performedBy)) {
    filter.performedBy = performedBy;
  }

  // Filter by date range
  if (startDate || endDate) {
    filter.createdAt = {};
    if (startDate) {
      const parsedStart = new Date(startDate);
      if (!isNaN(parsedStart.getTime())) {
        filter.createdAt.$gte = parsedStart;
      }
    }
    if (endDate) {
      const parsedEnd = new Date(endDate);
      if (!isNaN(parsedEnd.getTime())) {
        filter.createdAt.$lte = parsedEnd;
      }
    }
  }

  const total = await AdminAuditLog.countDocuments(filter);
  const totalPages = Math.ceil(total / limit);
  const skip = (page - 1) * limit;

  const logs = await AdminAuditLog.find(filter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .populate('targetUser', 'name email phone shopName accountType')
    .populate('performedBy', 'name email')
    .lean();

  const formattedLogs = logs.map((log) => ({
    id: log._id.toString(),
    action: log.action,
    targetUser: log.targetUser ? {
      id: log.targetUser._id.toString(),
      name: log.targetUser.name,
      email: log.targetUser.email,
      shopName: log.targetUser.shopName || '',
      accountType: log.targetUser.accountType
    } : null,
    performedBy: log.performedBy ? {
      id: log.performedBy._id.toString(),
      name: log.performedBy.name,
      email: log.performedBy.email
    } : null,
    details: log.details || {},
    ipAddress: log.ipAddress,
    createdAt: log.createdAt
  }));

  res.json({
    logs: formattedLogs,
    total,
    page,
    totalPages,
    limit
  });
});

/** Get audit logs for a specific user */
export const getUserAuditLogs = asyncHandler(async (req, res) => {
  ensureAdminRole(req);
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Identifiant utilisateur invalide.' });
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const filter = { targetUser: id };
  const total = await AdminAuditLog.countDocuments(filter);
  const totalPages = Math.ceil(total / limit);

  const logs = await AdminAuditLog.find(filter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .populate('performedBy', 'name email')
    .lean();

  const formattedLogs = logs.map((log) => ({
    id: log._id.toString(),
    action: log.action,
    performedBy: log.performedBy ? {
      id: log.performedBy._id.toString(),
      name: log.performedBy.name,
      email: log.performedBy.email
    } : null,
    details: log.details || {},
    ipAddress: log.ipAddress,
    createdAt: log.createdAt
  }));

  res.json({
    logs: formattedLogs,
    total,
    page,
    totalPages
  });
});
