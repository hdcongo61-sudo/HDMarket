import mongoose from 'mongoose';
import Order from '../models/orderModel.js';
import Rating from '../models/ratingModel.js';
import Comment from '../models/commentModel.js';
import Notification from '../models/notificationModel.js';
import User from '../models/userModel.js';
import { createNotification } from '../utils/notificationService.js';
import { isGenuineReviewPurchase, isNewReviewReminderEligible, qualifyingReviewPurchaseFilter,
  REVIEW_REMINDER_FIELDS } from '../utils/reviewPurchaseEligibility.js';
import {
  enqueueOrderAutomationJob,
  getOrderAutomationJob,
  removeOrderAutomationJob
} from '../queues/orderAutomationQueue.js';
import { getManyRuntimeConfigs } from './configService.js';
import {
  invalidateAdminCache,
  invalidateSellerCache,
  invalidateUserCache
} from '../utils/cache.js';

export const ORDER_REVIEW_STATUS = Object.freeze({
  PENDING: 'PENDING',
  DONE: 'DONE',
  SKIPPED: 'SKIPPED'
});

const DEFAULT_REVIEW_REMINDER_SETTINGS = Object.freeze({
  enabled: true,
  delayHours: Math.max(1, Number(process.env.ORDER_REVIEW_REMINDER_AFTER_HOURS || 24))
});

const toObjectIds = (values = []) =>
  (Array.isArray(values) ? values : [])
    .map((value) => String(value || '').trim())
    .filter((value) => mongoose.Types.ObjectId.isValid(value))
    .map((value) => new mongoose.Types.ObjectId(value));

const uniqueIds = (values = []) =>
  Array.from(new Set((Array.isArray(values) ? values : []).map((value) => String(value || '')).filter(Boolean)));

const getOrderSellerIds = (order = {}) =>
  uniqueIds(
    (Array.isArray(order.items) ? order.items : []).map(
      (item) => item?.snapshot?.shopId || item?.product?.user || item?.product?.user?._id || ''
    )
  );

const getOrderProductIds = (order = {}) =>
  uniqueIds((Array.isArray(order.items) ? order.items : []).map((item) => item?.product?._id || item?.product || ''));

export const getReminderBaseline = (order = {}) => order.reviewReminderEligibleAt || null;

export const buildReviewReminderJobId = (orderId) =>
  `review-reminder:order:${String(orderId || '').trim()}`;

export const getReviewReminderSettings = async () => {
  const raw = await getManyRuntimeConfigs([
    'review_reminder_enabled',
    'review_reminder_delay_hours',
    'review_reminder_after_hours'
  ]);

  const enabledRaw =
    raw.review_reminder_enabled ?? DEFAULT_REVIEW_REMINDER_SETTINGS.enabled;
  const delayRaw =
    raw.review_reminder_delay_hours ??
    raw.review_reminder_after_hours ??
    DEFAULT_REVIEW_REMINDER_SETTINGS.delayHours;

  return {
    enabled: Boolean(enabledRaw),
    delayHours: Math.max(1, Number(delayRaw) || DEFAULT_REVIEW_REMINDER_SETTINGS.delayHours),
    maxCount: 1
  };
};

// The marker is only written on future genuine completion, never backfilled.
export const isOrderEligibleForReviewReminder = isNewReviewReminderEligible;
export const hasReviewReminderAlready = (order = {}) => Number(order.reviewReminderCount || 0) > 0 ||
  Boolean(order.reviewReminderSentAt || order.reminderState?.reviewReminderSentAt || order.reminderState?.experienceReminderSentAt);

// Verified-purchase gate for ratings/comments: true only if this user has an
// order for this exact product that actually reached the buyer (delivered,
// picked up, or confirmed) — the same eligibility bar as the review reminder
// itself. Prevents anyone from rating/reviewing a product they never bought.
export const hasVerifiedPurchase = async (userId, productId) => {
  const normalizedUserId = String(userId || '').trim();
  const normalizedProductId = String(productId || '').trim();
  if (
    !mongoose.Types.ObjectId.isValid(normalizedUserId) ||
    !mongoose.Types.ObjectId.isValid(normalizedProductId)
  ) {
    return false;
  }
  const order = await Order.exists({
    customer: normalizedUserId,
    'items.product': normalizedProductId,
    ...qualifyingReviewPurchaseFilter()
  });
  return Boolean(order);
};

const loadReviewEvidenceFlags = async (order) => {
  const customerId = String(order?.customer || '').trim();
  const productIds = toObjectIds(getOrderProductIds(order));
  if (!customerId || !productIds.length) {
    return { reviewed: false, ratingExists: false, commentExists: false };
  }

  const [ratingExists, commentExists] = await Promise.all([
    Rating.exists({ user: customerId, product: { $in: productIds } }),
    Comment.exists({ user: customerId, product: { $in: productIds }, parent: null })
  ]);

  return {
    reviewed: Boolean(ratingExists || commentExists),
    ratingExists: Boolean(ratingExists),
    commentExists: Boolean(commentExists)
  };
};

const updateReminderNotificationsForOrder = async ({
  orderId,
  userId,
  actionStatus = 'DONE',
  outcome = ''
}) => {
  const query = {
    user: userId,
    type: 'review_reminder',
    entityType: 'order',
    entityId: String(orderId || '').trim()
  };

  await Notification.updateMany(query, {
    $set: {
      actionStatus,
      'metadata.reviewReminderOutcome': outcome,
      'metadata.reviewResolvedAt': new Date().toISOString()
    }
  }).catch(() => {});
};

const invalidateOrderReviewScopes = async (order) => {
  const customerId = String(order?.customer || '').trim();
  const sellerIds = getOrderSellerIds(order);

  if (customerId) {
    await invalidateUserCache(customerId, ['orders', 'notifications']);
  }
  if (sellerIds.length) {
    await Promise.all(
      sellerIds.map((sellerId) =>
        invalidateSellerCache(sellerId, ['orders', 'dashboard', 'analytics'])
      )
    );
  }
  await invalidateAdminCache(['orders', 'dashboard', 'analytics']);
};

export const syncOrderReviewReminderState = async (order, options = {}) => {
  if (!order) return { changed: false, reviewed: false };
  const now = options.now instanceof Date ? options.now : new Date();
  let changed = false;

  if (!order.reviewStatus) {
    order.reviewStatus = ORDER_REVIEW_STATUS.PENDING;
    changed = true;
  }

  const evidence = await loadReviewEvidenceFlags(order);
  if (evidence.reviewed) {
    if (order.reviewGiven !== true) {
      order.reviewGiven = true;
      changed = true;
    }
    if (order.reviewStatus !== ORDER_REVIEW_STATUS.DONE) {
      order.reviewStatus = ORDER_REVIEW_STATUS.DONE;
      changed = true;
    }
    if (!order.reviewCompletedAt) {
      order.reviewCompletedAt = now;
      changed = true;
    }
  }

  return { changed, reviewed: evidence.reviewed };
};

export const shouldSendReminderForOrder = ({ order, settings }) => {
  if (!isOrderEligibleForReviewReminder(order)) return false;
  if (!settings.enabled) return false;
  if (order.reviewReminderDisabled === true) return false;
  if (order.reviewStatus === ORDER_REVIEW_STATUS.DONE) return false;
  if (order.reviewStatus === ORDER_REVIEW_STATUS.SKIPPED) return false;
  if (hasReviewReminderAlready(order)) return false;

  const baseline = getReminderBaseline(order);
  if (!baseline) return false;
  const dueAt = new Date(
    new Date(baseline).getTime() + Number(settings.delayHours || 0) * 60 * 60 * 1000
  );
  return dueAt.getTime() <= Date.now();
};

const buildReviewReminderDeepLink = (order) => {
  const orderId = String(order?._id || '').trim();
  const firstProductId = String(getOrderProductIds(order)[0] || '').trim();
  if (!orderId) return '/orders';
  const query = new URLSearchParams();
  if (firstProductId) query.set('productId', firstProductId);
  return `/orders/${encodeURIComponent(orderId)}/review${query.toString() ? `?${query.toString()}` : ''}`;
};

const sendReviewReminderNotification = async (order, settings) => {
  const customerId = String(order?.customer || '').trim();
  if (!customerId) return { sent: false, reason: 'missing_customer' };

  const user = await User.findById(customerId)
    .select('notificationPreferences')
    .lean();
  if (!user) return { sent: false, reason: 'missing_customer' };
  const preferenceEnabled = user.notificationPreferences?.review_reminder !== false;
  if (!preferenceEnabled) {
    return { sent: false, reason: 'preference_disabled' };
  }

  const productId = String(getOrderProductIds(order)[0] || '').trim();
  const shopId = String(getOrderSellerIds(order)[0] || '').trim();
  const deepLink = buildReviewReminderDeepLink(order);

  // Recognize deliveries by older workers, including deleted/closed
  // notifications. The explicit key and one-time type guard handle races
  // between the current workers without re-opening the old inbox entry.
  const previous = await Notification.findOne({
    user: customerId, type: 'review_reminder',
    $or: [{ entityType: 'order', entityId: String(order._id) }, { 'metadata.orderId': String(order._id) }]
  }).select('_id createdAt').lean();
  if (previous) return { sent: false, reason: 'already_delivered', sentAt: previous.createdAt };

  const notification = await createNotification({
    userId: customerId,
    actorId: customerId,
    productId: productId || undefined,
    shopId: shopId || undefined,
    type: 'review_reminder',
    allowSelf: true,
    priority: 'NORMAL',
    channels: ['IN_APP'],
    pushEnabled: false,
    dedupeKey: `review-reminder:${String(order._id)}`,
    actionRequired: true,
    actionType: 'REVIEW',
    actionStatus: 'PENDING',
    deepLink,
    actionLink: deepLink,
    entityType: 'order',
    entityId: String(order._id),
    metadata: {
      orderId: String(order._id),
      productId: productId || '',
      shopId: shopId || '',
      productIds: getOrderProductIds(order),
      shopIds: getOrderSellerIds(order),
      reviewReminderDelayHours: Number(settings.delayHours || 0),
      deepLink
    }
  });

  if (!notification) {
    return { sent: false, reason: 'notification_not_created' };
  }

  return { sent: true, reason: 'sent', sentAt: notification.createdAt || new Date() };
};

export const scheduleOrderReviewReminder = async (orderOrId) => {
  const orderId = String(orderOrId?._id || orderOrId || '').trim();
  if (!mongoose.Types.ObjectId.isValid(orderId)) return null;

  const order =
    orderOrId && typeof orderOrId === 'object' && orderOrId._id
      ? orderOrId
      : await Order.findById(orderId).select(
          `_id customer items reviewRequested reviewGiven reviewCompletedAt ${REVIEW_REMINDER_FIELDS}`
        );
  if (!order) return null;

  const settings = await getReviewReminderSettings();
  if (!settings.enabled || !isOrderEligibleForReviewReminder(order)) {
    await cancelOrderReviewReminder(orderId);
    return null;
  }

  const syncResult = await syncOrderReviewReminderState(order);
  if (syncResult.changed) {
    await order.save();
    await invalidateOrderReviewScopes(order);
  }
  if (
    order.reviewStatus === ORDER_REVIEW_STATUS.DONE ||
    order.reviewStatus === ORDER_REVIEW_STATUS.SKIPPED ||
    order.reviewReminderDisabled === true ||
    hasReviewReminderAlready(order)
  ) {
    await cancelOrderReviewReminder(orderId);
    return null;
  }

  const baseline = getReminderBaseline(order);
  if (!baseline) return null;
  const dueAt = new Date(
    new Date(baseline).getTime() + Number(settings.delayHours || 0) * 60 * 60 * 1000
  );
  const delay = Math.max(0, dueAt.getTime() - Date.now());

  return enqueueOrderAutomationJob(
    'review-reminder-order',
    { orderId, source: 'schedule' },
    { delay, jobId: buildReviewReminderJobId(orderId), priority: 2 }
  );
};

export const cancelOrderReviewReminder = async (orderId) => {
  const normalizedId = String(orderId || '').trim();
  if (!normalizedId) return false;

  const jobId = buildReviewReminderJobId(normalizedId);
  const existingJob = await getOrderAutomationJob(jobId);
  if (!existingJob) return false;
  // A worker may currently own the job. Its eligibility/deduplication check
  // still prevents a duplicate, so a lock is not an error.
  await removeOrderAutomationJob(jobId).catch(() => false);
  return true;
};

export const processOrderReviewReminderJob = async ({ orderId, source = 'job' } = {}) => {
  const normalizedId = String(orderId || '').trim();
  if (!mongoose.Types.ObjectId.isValid(normalizedId)) {
    return { sent: false, skipped: true, reason: 'invalid_order_id' };
  }

  const order = await Order.findById(normalizedId).select(
    `_id customer items reviewRequested reviewGiven reviewCompletedAt ${REVIEW_REMINDER_FIELDS}`
  );
  if (!order) {
    return { sent: false, skipped: true, reason: 'order_not_found' };
  }

  const settings = await getReviewReminderSettings();
  if (!settings.enabled || !isOrderEligibleForReviewReminder(order)) {
    await cancelOrderReviewReminder(order._id);
    return { sent: false, skipped: true, reason: 'not_due_or_ineligible' };
  }
  const syncResult = await syncOrderReviewReminderState(order);
  if (syncResult.changed) {
    await order.save();
    await invalidateOrderReviewScopes(order);
  }

  if (!shouldSendReminderForOrder({ order, settings })) {
    await cancelOrderReviewReminder(order._id);
    return { sent: false, skipped: true, reason: 'not_due_or_ineligible' };
  }

  const result = await sendReviewReminderNotification(order, settings);
  if (result.sent || result.reason === 'already_delivered') {
    // Atomic marker: concurrent sweep/schedule jobs cannot increment twice,
    // and a completed/skipped reminder must not reopen.
    await Order.updateOne({
      _id: order._id, ...qualifyingReviewPurchaseFilter(),
      reviewReminderEligibleAt: { $type: 'date' },
      reviewReminderDisabled: { $ne: true },
      reviewStatus: { $nin: [ORDER_REVIEW_STATUS.DONE, ORDER_REVIEW_STATUS.SKIPPED] },
      reviewReminderCount: { $not: { $gt: 0 } },
      reviewReminderSentAt: null
    }, {
      $set: { reviewRequested: true, reviewReminderSentAt: result.sentAt || new Date(), reviewReminderCount: 1 }
    });
    await invalidateOrderReviewScopes(order);
  }
  if (!result.sent) {
    // A declined reminder must not repeatedly occupy the oldest sweep slots.
    if (['preference_disabled', 'missing_customer'].includes(result.reason)) {
      await Order.updateOne({ _id: order._id, reviewReminderSentAt: null }, { $set: { reviewReminderDisabled: true } });
    }
    if (['preference_disabled', 'already_delivered', 'missing_customer'].includes(result.reason)) {
      await cancelOrderReviewReminder(order._id);
    }
    return { sent: false, skipped: true, reason: result.reason };
  }

  return { sent: true, skipped: false, source, orderId: String(order._id), reviewReminderCount: 1 };
};

export const runReviewReminderSweep = async ({ limit = 200, source = 'sweep' } = {}) => {
  const settings = await getReviewReminderSettings();
  if (!settings.enabled) return { processed: 0, sent: 0 };
  const dueBefore = new Date(Date.now() - settings.delayHours * 60 * 60 * 1000);
  const orders = await Order.find({
    ...qualifyingReviewPurchaseFilter(),
    reviewReminderEligibleAt: { $type: 'date', $lte: dueBefore },
    reviewReminderDisabled: { $ne: true },
    reviewStatus: { $nin: [ORDER_REVIEW_STATUS.DONE, ORDER_REVIEW_STATUS.SKIPPED] },
    reviewReminderCount: { $not: { $gt: 0 } },
    reviewReminderSentAt: null,
    'reminderState.reviewReminderSentAt': null,
    'reminderState.experienceReminderSentAt': null
  })
    .sort({ reviewReminderEligibleAt: 1 })
    .limit(Math.max(1, Math.min(200, Number(limit) || 200)))
    .select('_id');

  let processed = 0;
  let sent = 0;

  for (const order of orders) {
    processed += 1;
    const result = await processOrderReviewReminderJob({
      orderId: order._id,
      source
    });
    if (result?.sent) sent += 1;
  }

  return { processed, sent };
};

export const markOrderReviewReminderAction = async ({
  orderId,
  userId,
  action = 'done'
}) => {
  const order = await Order.findOne({
    _id: orderId,
    customer: userId,
    customerModel: { $ne: 'GuestCheckout' },
    isDraft: false
  }).select(
    `_id customer items reviewRequested reviewGiven reviewCompletedAt ${REVIEW_REMINDER_FIELDS}`
  );

  if (!order) {
    const error = new Error('Commande introuvable.');
    error.status = 404;
    throw error;
  }

  const normalizedAction = String(action || '').trim().toLowerCase();
  const now = new Date();

  if (normalizedAction === 'done') {
    // The client cannot claim an authentic review by posting action=done.
    // Require an actual eligible order and a rating/top-level comment.
    const evidence = isGenuineReviewPurchase(order) && (await loadReviewEvidenceFlags(order)).reviewed;
    if (!evidence) {
      const error = new Error('Aucun avis vérifié n’a encore été publié pour cette commande.');
      error.status = 400;
      throw error;
    }
    order.reviewGiven = true;
    order.reviewStatus = ORDER_REVIEW_STATUS.DONE;
    order.reviewCompletedAt = now;
  } else if (normalizedAction === 'skip') {
    order.reviewStatus = ORDER_REVIEW_STATUS.SKIPPED;
  } else if (normalizedAction === 'disable') {
    order.reviewReminderDisabled = true;
  } else {
    const error = new Error('Action review invalide.');
    error.status = 400;
    throw error;
  }

  await order.save();
  await cancelOrderReviewReminder(order._id);
  await updateReminderNotificationsForOrder({
    orderId: order._id,
    userId,
    actionStatus: 'DONE',
    outcome: normalizedAction
  });
  await invalidateOrderReviewScopes(order);

  return order;
};

export const markOrdersReviewedByProduct = async ({
  userId,
  productId,
  reviewedAt = new Date()
}) => {
  const normalizedUserId = String(userId || '').trim();
  const normalizedProductId = String(productId || '').trim();
  if (
    !mongoose.Types.ObjectId.isValid(normalizedUserId) ||
    !mongoose.Types.ObjectId.isValid(normalizedProductId)
  ) {
    return { updated: 0 };
  }

  const orders = await Order.find({
    customer: normalizedUserId,
    'items.product': normalizedProductId,
    ...qualifyingReviewPurchaseFilter(),
    reviewStatus: { $ne: ORDER_REVIEW_STATUS.DONE }
  }).select(
    '_id customer items status reviewGiven reviewStatus reviewReminderDisabled reviewCompletedAt'
  );

  let updated = 0;
  for (const order of orders) {
    order.reviewGiven = true;
    order.reviewStatus = ORDER_REVIEW_STATUS.DONE;
    if (!order.reviewCompletedAt) {
      order.reviewCompletedAt = reviewedAt;
    }
    await order.save();
    await cancelOrderReviewReminder(order._id);
    await updateReminderNotificationsForOrder({
      orderId: order._id,
      userId: normalizedUserId,
      actionStatus: 'DONE',
      outcome: 'done'
    });
    await invalidateOrderReviewScopes(order);
    updated += 1;
  }

  return { updated };
};

export const getBuyerOrderReviewPageData = async ({ orderId, userId }) => {
  const order = await Order.findOne({
    _id: orderId,
    customer: userId,
    customerModel: { $ne: 'GuestCheckout' },
    isDraft: false
  })
    .populate({
      path: 'items.product',
      select: 'title slug images user',
      populate: {
        path: 'user',
        select: 'name shopName slug shopLogo'
      }
    })
    .select(
      `_id customer items reviewRequested reviewGiven reviewCompletedAt createdAt ${REVIEW_REMINDER_FIELDS}`
    );

  if (!order) {
    const error = new Error('Commande introuvable.');
    error.status = 404;
    throw error;
  }

  if (isGenuineReviewPurchase(order)) {
    const result = await syncOrderReviewReminderState(order);
    if (result.changed) await order.save();
  }

  return {
    orderId: String(order._id),
    status: order.status,
    eligible: isGenuineReviewPurchase(order),
    deliveredAt: order.deliveredAt || null,
    completedAt: order.completedAt || null,
    reviewState: {
      status: order.reviewStatus || ORDER_REVIEW_STATUS.PENDING,
      disabled: Boolean(order.reviewReminderDisabled),
      sentAt: order.reviewReminderSentAt || null,
      completedAt: order.reviewCompletedAt || null,
      reminderCount: Number(order.reviewReminderCount || 0)
    },
    items: (Array.isArray(order.items) ? order.items : []).map((item) => ({
      _id: String(item._id || ''),
      quantity: Number(item.quantity || 1),
      unitPrice: Number(item.unitPrice ?? item.snapshot?.price ?? 0),
      lineTotal: Number(
        item.lineTotal ??
          Number(item.unitPrice ?? item.snapshot?.price ?? 0) * Number(item.quantity || 1)
      ),
      productId: String(item.product?._id || item.product || ''),
      title: item.snapshot?.title || item.product?.title || 'Produit',
      image:
        item.snapshot?.image ||
        (Array.isArray(item.product?.images) ? item.product.images[0] : '') ||
        '',
      slug: item.snapshot?.slug || item.product?.slug || '',
      shopId:
        String(item.snapshot?.shopId || item.product?.user?._id || item.product?.user || ''),
      shopSlug: item.product?.user?.slug || '',
      shopName:
        item.snapshot?.shopName ||
        item.product?.user?.shopName ||
        item.product?.user?.name ||
        'Boutique',
      shopLogo: item.product?.user?.shopLogo || '',
      selectedAttributes: Array.isArray(item.selectedAttributes) ? item.selectedAttributes : []
    }))
  };
};
