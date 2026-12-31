import asyncHandler from 'express-async-handler';
import mongoose from 'mongoose';
import fs from 'fs/promises';
import Order from '../models/orderModel.js';
import DeliveryLog from '../models/deliveryLogModel.js';
import OrderMessage from '../models/orderMessageModel.js';
import Product from '../models/productModel.js';
import User from '../models/userModel.js';
import GuestCheckout from '../models/guestCheckoutModel.js';
import ShopAssistant from '../models/shopAssistantModel.js';
import AssistantAuditLog from '../models/assistantAuditLogModel.js';
import City from '../models/cityModel.js';
import Commune from '../models/communeModel.js';
import DeliveryGuy from '../models/deliveryGuyModel.js';
import Cart from '../models/cartModel.js';
import { createNotification } from '../utils/notificationService.js';
import { isTwilioMessagingConfigured, sendSms } from '../utils/twilioMessaging.js';
import { ensureModelSlugsForItems } from '../utils/slugUtils.js';
import { calculateProductSalesCount } from '../utils/salesCalculator.js';
import { getRestrictionMessage, isRestricted } from '../utils/restrictionCheck.js';
import { getInstallmentProgress } from '../utils/installmentUtils.js';
import {
  consumeMarketplacePromoForOrder,
  previewMarketplacePromoForOrder,
  rollbackConsumedMarketplacePromo
} from '../utils/marketplacePromoCodeService.js';
import { DELIVERY_FEE_SOURCE, resolveDeliveryPricing } from '../utils/deliveryPricing.js';
import { getWholesalePricing } from '../utils/wholesaleUtils.js';
import { applyBundleDiscountsForSellers } from '../services/bundleService.js';
import { redeemPointsForOrder, awardPoints } from '../services/rewardPointsService.js';
import { applyGroupBuyPricing } from '../services/groupBuyService.js';
import {
  findUsedTransactionCodes,
  isTransactionCodeValid,
  normalizeTransactionCode,
  TRANSACTION_CODE_REUSED_MESSAGE
} from '../utils/transactionCodeService.js';
import {
  invalidateAdminCache,
  invalidateSellerCache,
  invalidateUserCache
} from '../utils/cache.js';
import { buildAdminOrderFilter as buildAdvancedAdminOrderFilter } from '../services/adminOrderAutomationService.js';
import { buildCountryDataFilter } from '../services/countryService.js';
import { buildAdminOrderQueueFacets, readAdminOrderQueueCounts } from '../utils/adminOrderQueue.js';
import { getRuntimeConfig } from '../services/configService.js';
import {
  assertSellerCanSubmitDeliveryProof,
  assertSellerStatusTransition,
  getOrderAllowedActions,
  isPlatformDeliveryOrder,
  isPickupOrder as isPickupOrderFlow
} from '../services/orderStatusFlowService.js';
import { getVerifiedProductIds } from '../utils/publicProductVisibility.js';
import { buildPhoneCandidates } from '../utils/firebaseVerification.js';
import { safeAsync } from '../utils/safeAsync.js';
import { allocatePayment } from '../utils/paymentAllocation.js';
import { completeOrderCheckoutOnce, removePurchasedLines } from '../services/orderCheckoutCompletionService.js';
import { changeSponsoredGroup, completeSponsoredCheckout, sponsorshipAmounts } from '../services/sponsoredPaymentService.js';
import { HIDE_PENDING_SPONSORED } from '../utils/sellerOrderVisibility.js';
import { applyDeliveryFeeToOrder } from '../services/orderDeliveryFeeService.js';
import {
  cancelOrderReviewReminder,
  isOrderEligibleForReviewReminder,
  scheduleOrderReviewReminder
} from '../services/orderReviewReminderService.js';
import { emitOrderStatusUpdated } from '../sockets/chatSocket.js';
import {
  resolveSelectedAttributesImage,
  resolveSelectedAttributesPrice,
  validateSelectedAttributesForProduct
} from '../utils/productAttributes.js';
import { dispatchSideEffect } from '../utils/dispatchSideEffect.js';
import { isCloudinaryConfigured, uploadToCloudinary } from '../utils/cloudinaryUploader.js';
import {
  buildDeliveryDistanceWarningPayload,
  notifyBuyerDeliveryDistanceWarning
} from '../utils/deliveryDistanceWarning.js';
import { getPawaPayConfig } from '../services/pawapayService.js';
import { resolveAttributionForOrder } from '../services/socialCommerce/attributionService.js';
import { quoteOrderAddress, changeOrderAddress } from '../services/orderAddressService.js';
import { withCommerceOperation } from '../services/commerceOperationService.js';
import { cancelOrderSafely, recoverCancellationRefund } from '../services/orderCancellationService.js';
import { refreshInstallmentOrder } from '../services/installmentPaymentService.js';
import { recoverInstallmentRefundsForOrder } from '../services/installmentRefundService.js';
import { ensureSellerSettlementForOrder } from '../services/sellerSettlementService.js';
import {
  listEscrowAuditForOrder,
  recordEscrowAudit,
  releaseEscrowForOrder,
  requestAuditContext,
  startEscrowBuyerConfirmation
} from '../services/escrowService.js';

const ORDER_STATUS = [
  'pending_payment',
  'paid',
  'ready_for_pickup',
  'picked_up_confirmed',
  'ready_for_delivery',
  'out_for_delivery',
  'delivery_proof_submitted',
  'confirmed_by_client',
  'pending',
  'pending_installment',
  'installment_active',
  'installment_paid',
  'overdue_installment',
  'dispute_opened',
  'confirmed',
  'delivering',
  'delivered',
  'completed',
  'cancelled'
];

const INSTALLMENT_SALE_STATUS_FILTERS = new Set(['confirmed', 'delivering', 'delivered', 'cancelled']);
const ORDER_STATUS_GROUPS = {
  buyer: {
    payment_due: ['pending_payment'],
    awaiting_seller: ['pending', 'paid', 'confirmed', 'ready_for_delivery'],
    active: ['pending', 'paid', 'confirmed', 'ready_for_delivery', 'pending_installment', 'installment_active'],
    pickup: ['ready_for_pickup', 'picked_up_confirmed'],
    delivery: ['out_for_delivery', 'delivering', 'delivery_proof_submitted'],
    proof: ['delivery_proof_submitted'],
    installments: ['pending_installment', 'installment_active', 'overdue_installment', 'installment_paid', 'completed'],
    completed: ['confirmed_by_client', 'delivered', 'completed'],
    cancelled: ['cancelled']
  },
  seller: {
    new: ['pending_payment', 'paid', 'pending', 'pending_installment'],
    prepare: ['confirmed', 'ready_for_delivery'],
    handoff: ['ready_for_pickup', 'out_for_delivery', 'delivering', 'delivery_proof_submitted'],
    pickup: ['ready_for_pickup', 'picked_up_confirmed'],
    proof: ['delivery_proof_submitted'],
    payment: ['pending_payment', 'paid', 'pending_installment', 'installment_active', 'overdue_installment'],
    installments: ['pending_installment', 'installment_active', 'overdue_installment', 'installment_paid', 'completed'],
    late: ['overdue_installment'],
    completed: ['picked_up_confirmed', 'confirmed_by_client', 'delivered', 'completed'],
    cancelled: ['cancelled'],
    problems: ['overdue_installment', 'dispute_opened', 'cancelled']
  }
};

const applyOrderStatusFilter = (filter, { status, statusGroup, role = 'buyer' } = {}) => {
  const normalizedStatusGroup = String(statusGroup || '').trim();
  if (status && ORDER_STATUS.includes(status)) {
    if (INSTALLMENT_SALE_STATUS_FILTERS.has(status)) {
      filter.$and = [
        ...(Array.isArray(filter.$and) ? filter.$and : []),
        {
          $or: [
            { status },
            { paymentType: 'installment', status: { $in: ['installment_paid', 'completed'] }, installmentSaleStatus: status }
          ]
        }
      ];
    } else {
      filter.status = status;
    }
    return filter;
  }

  const groupStatuses = ORDER_STATUS_GROUPS[role]?.[normalizedStatusGroup];
  if (Array.isArray(groupStatuses) && groupStatuses.length) {
    filter.status = { $in: groupStatuses };
  }
  return filter;
};

const isOrderFulfilmentFinal = (order) =>
  ['delivered', 'confirmed_by_client', 'completed', 'picked_up_confirmed'].includes(
    String(order?.status || '').toLowerCase()
  ) ||
  (String(order?.paymentType || '').toLowerCase() === 'installment' &&
    ['delivered', 'picked_up_confirmed'].includes(
      String(order?.installmentSaleStatus || '').toLowerCase()
    ));

const getOrderSellerIds = (order) =>
  Array.from(
    new Set(
      (order?.items || [])
        .map((item) => String(item?.snapshot?.shopId || '').trim())
        .filter(Boolean)
    )
  );

const emitOrderLifecycleUpdate = ({ order, updatedBy, updatedAt = new Date() }) => {
  if (!order?._id) return;
  const normalizedUpdatedAt = updatedAt instanceof Date ? updatedAt : new Date(updatedAt);
  emitOrderStatusUpdated({
    orderId: order._id,
    status: order.status,
    installmentSaleStatus: order.installmentSaleStatus,
    customerId: order.customer,
    sellerIds: getOrderSellerIds(order),
    updatedBy,
    updatedAt: Number.isNaN(normalizedUpdatedAt.getTime())
      ? new Date().toISOString()
      : normalizedUpdatedAt.toISOString()
  });
};

const SELLER_ACCOUNT_ROLES = new Set(['seller', 'vendeur', 'boutique_owner']);

const isSellerAccount = (user = {}) =>
  user?.accountType === 'shop' || SELLER_ACCOUNT_ROLES.has(String(user?.role || '').toLowerCase());

const buildSellerIdValues = (sellerId) =>
  ensureObjectId(sellerId)
    ? [String(sellerId), new mongoose.Types.ObjectId(sellerId)]
    : [String(sellerId || '')];

const buildSellerIdMatch = (sellerId) => ({ $in: buildSellerIdValues(sellerId) });

const resolveSellerAccess = async (req, permission = 'view_shop_orders') => {
  const actorId = req.user?.id || req.user?._id;
  if (isSellerAccount(req.user)) {
    return {
      actorId,
      sellerId: actorId,
      isAssistant: false,
      actorRole: 'owner',
      permissions: []
    };
  }

  const assignment = await ShopAssistant.findOne({
    assistant: actorId,
    status: 'active'
  }).lean();
  if (!assignment) {
    return {
      actorId,
      sellerId: actorId,
      isAssistant: false,
      actorRole: 'owner',
      permissions: []
    };
  }
  if (permission && !(assignment.permissions || []).includes(permission)) {
    const error = new Error(`Permission assistant manquante: ${permission}.`);
    error.statusCode = 403;
    throw error;
  }

  return {
    actorId,
    sellerId: assignment.shop,
    isAssistant: true,
    actorRole: 'assistant',
    permissions: assignment.permissions || [],
    assignment
  };
};

const auditAssistantOrderAction = async ({ access, action, order, metadata = {} }) => {
  if (!access?.isAssistant || !access?.sellerId || !access?.actorId) return;
  try {
    await AssistantAuditLog.create({
      shop: access.sellerId,
      actor: access.actorId,
      actorRole: 'assistant',
      action,
      targetType: 'order',
      targetId: String(order?._id || metadata.orderId || ''),
      metadata
    });
  } catch {
    // Audit must not block order operations.
  }
};

const buildOrderSummary = async ({ baseFilter, role = 'buyer' }) => {
  const match = { ...baseFilter, isDraft: false };
  const [summaryRows, statusRows] = await Promise.all([
    Order.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          totalAmount: { $sum: { $ifNull: ['$totalAmount', 0] } },
          paymentPending: {
            $sum: {
              $cond: [{ $in: ['$status', ORDER_STATUS_GROUPS[role]?.payment || ORDER_STATUS_GROUPS.buyer.payment_due] }, 1, 0]
            }
          },
          urgentCount: {
            $sum: {
              $cond: [{ $in: ['$status', ['pending_payment', 'overdue_installment', 'dispute_opened']] }, 1, 0]
            }
          },
          activeCount: {
            $sum: {
              $cond: [
                {
                  $in: [
                    '$status',
                    ['pending_payment', 'paid', 'ready_for_pickup', 'ready_for_delivery', 'out_for_delivery', 'pending', 'confirmed', 'delivering', 'installment_active', 'installment_paid']
                  ]
                },
                1,
                0
              ]
            }
          },
          incompleteCount: {
            $sum: {
              $cond: [
                {
                  $or: [
                    { $eq: ['$status', 'cancelled'] },
                    {
                      $and: [
                        { $ne: ['$paymentType', 'installment'] },
                        { $in: ['$status', ['picked_up_confirmed', 'confirmed_by_client', 'delivered', 'completed']] }
                      ]
                    },
                    {
                      $and: [
                        { $eq: ['$paymentType', 'installment'] },
                        { $in: ['$installmentSaleStatus', ['picked_up_confirmed', 'delivered']] }
                      ]
                    }
                  ]
                },
                0,
                1
              ]
            }
          }
        }
      }
    ]),
    Order.aggregate([
      { $match: match },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ])
  ]);

  const row = summaryRows[0] || {};
  const byStatus = statusRows.reduce((acc, entry) => {
    if (entry?._id) acc[entry._id] = Number(entry.count || 0);
    return acc;
  }, {});
  const byGroup = Object.entries(ORDER_STATUS_GROUPS[role] || {}).reduce((acc, [groupKey, statuses]) => {
    acc[groupKey] = statuses.reduce((sum, status) => sum + Number(byStatus[status] || 0), 0);
    return acc;
  }, { all: Number(row.total || 0) });

  return {
    total: Number(row.total || 0),
    totalAmount: Number(row.totalAmount || 0),
    paymentPending: Number(row.paymentPending || 0),
    urgentCount: Number(row.urgentCount || 0),
    activeCount: Number(row.activeCount || 0),
    incompleteCount: Number(row.incompleteCount || 0),
    byStatus,
    byGroup
  };
};
const getDeliveryProofResubmissionLimit = async () => {
  const fallback = Math.max(1, Number(process.env.DELIVERY_PROOF_RESUBMISSION_LIMIT || 3));
  const configured = await getRuntimeConfig('delivery_proof_resubmission_limit', { fallback });
  const parsed = Number(configured);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, parsed);
};

const getMaxDeliveryProofPhotos = async () => {
  const fallback = Math.max(1, Number(process.env.MAX_DELIVERY_PROOF_PHOTOS || 3));
  const configured = await getRuntimeConfig('max_delivery_proof_photos', { fallback });
  const parsed = Number(configured);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, parsed);
};

const formatSmsAmount = (value) =>
  Number(value || 0).toLocaleString('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  });

const buildSmsItemsSummary = (items = [], limit = 2) => {
  const list = Array.isArray(items) ? items : [];
  const parts = list.slice(0, limit).map((item) => {
    const title = item?.snapshot?.title || item?.product?.title || 'Produit';
    const qty = Number(item?.quantity || 0);
    const price = item?.snapshot?.price;
    const priceLabel = Number.isFinite(Number(price)) ? `${formatSmsAmount(price)} FCFA` : '';
    const qtyLabel = qty > 1 ? ` x${qty}` : '';
    return [title + qtyLabel, priceLabel].filter(Boolean).join(' @ ');
  });
  if (!parts.length) return '';
  const remaining = list.length - parts.length;
  return `Articles : ${parts.join(', ')}${remaining > 0 ? ` +${remaining}` : ''}`;
};

const buildOrderSmsDetails = (order) => {
  if (!order) return '';
  const itemsSummary = buildSmsItemsSummary(order.items);
  const total = `Total : ${formatSmsAmount(order.totalAmount)} FCFA`;
  const fullyPaid =
    String(order?.paymentMode || '').toUpperCase() === 'FULL_PAYMENT' ||
    String(order?.paymentStatus || '').toUpperCase() === 'PAID_FULL';
  const deliveryFeeTotal = Number(order?.deliveryFeeTotal || 0);
  const baseOrderAmount = Math.max(0, Number(order?.totalAmount || 0) - deliveryFeeTotal);
  const paidAmount = fullyPaid
    ? Number(order.totalAmount || 0)
    : Number(order.paidAmount || 0) || Math.round(baseOrderAmount * 0.25);
  const deposit = paidAmount
    ? fullyPaid
      ? `Paiement intégral : ${formatSmsAmount(paidAmount)} FCFA`
      : `Acompte : ${formatSmsAmount(paidAmount)} FCFA`
    : '';
  const delivery = order.deliveryAddress
    ? `Livraison : ${order.deliveryAddress}${order.deliveryCity ? `, ${order.deliveryCity}` : ''}`
    : '';
  return [itemsSummary, total, deposit, delivery].filter(Boolean).join(' | ');
};

const buildOrderPendingMessage = (order) => {
  if (!order) return '';
  const deliveryCode = order.deliveryCode ? ` Code de livraison: ${order.deliveryCode}` : '';
  let orderId = '';
  if (order._id) {
    try {
      orderId = String(order._id).slice(-6);
    } catch (e) {
      orderId = String(order._id).substring(String(order._id).length - 6);
    }
  }
  if (
    String(order?.paymentMode || '').toUpperCase() === 'FULL_PAYMENT' ||
    String(order?.paymentStatus || '').toUpperCase() === 'PAID_FULL'
  ) {
    return `HDMarket : Votre commande ${orderId} est entièrement réglée. Livraison offerte activée.${deliveryCode} ${buildOrderSmsDetails(order)}`;
  }
  return `HDMarket : Votre commande ${orderId} est en attente.${deliveryCode} ${buildOrderSmsDetails(order)}`;
};

const buildOrderDeliveringMessage = (order) => {
  if (!order) return '';
  const deliveryCode = order.deliveryCode ? ` Code de livraison: ${order.deliveryCode}` : '';
  let orderId = '';
  if (order._id) {
    try {
      orderId = String(order._id).slice(-6);
    } catch (e) {
      orderId = String(order._id).substring(String(order._id).length - 6);
    }
  }
  return `HDMarket : Votre commande ${orderId} est en cours de livraison.${deliveryCode} ${buildOrderSmsDetails(order)}`;
};

const normalizeCheckoutPaymentMode = (value) =>
  String(value || '').trim().toUpperCase() === 'FULL_PAYMENT' ? 'FULL_PAYMENT' : 'STANDARD';

const sendOrderSms = async ({ phone, message, context }) => {
  if (!phone || !isTwilioMessagingConfigured()) return;
  try {
    await sendSms(phone, message);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Order SMS failed', context, error?.message || error);
  }
};

const baseOrderQuery = () =>
  Order.find()
    .populate('customer', 'name email phone address city commune accountType')
    .populate({
      path: 'items.product',
      select: 'title price discount images attributes status user slug category categoryId subcategoryId',
      populate: { path: 'user', select: 'name shopName phone shopAddress city commune' }
    })
    .populate({
      path: 'deliveryGuy',
      select: 'name fullName phone active isActive photoUrl userId',
      populate: { path: 'userId', select: '_id name shopLogo' }
    })
    .populate('createdBy', 'name email');

const encodeListCursor = (item) => {
  const id = String(item?._id || '').trim();
  const createdAt = new Date(item?.createdAt || 0).getTime();
  if (!id || !Number.isFinite(createdAt) || createdAt <= 0) return '';
  return Buffer.from(JSON.stringify({ createdAt, id })).toString('base64url');
};

const decodeListCursor = (cursor) => {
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

const applyCreatedAtCursor = (filter, cursor) => {
  const decoded = decodeListCursor(cursor);
  if (!decoded) return false;
  filter.$and = filter.$and || [];
  filter.$and.push({
    $or: [
      { createdAt: { $lt: decoded.createdAt } },
      { createdAt: decoded.createdAt, _id: { $lt: decoded.id } }
    ]
  });
  return true;
};

const collectOrderProductRefs = (orders = []) => {
  const list = Array.isArray(orders) ? orders : [orders];
  const seen = new Set();
  const products = [];
  list.forEach((order) => {
    const items = Array.isArray(order?.items) ? order.items : [];
    items.forEach((item) => {
      const product = item?.product;
      if (!product || typeof product !== 'object') return;
      const id = String(product._id || '');
      if (!id || seen.has(id)) return;
      seen.add(id);
      products.push(product);
    });
  });
  return products;
};

const ensureOrderProductSlugs = async (orders = []) => {
  const productRefs = collectOrderProductRefs(orders);
  if (!productRefs.length) return;
  await ensureModelSlugsForItems({ Model: Product, items: productRefs, sourceValueKey: 'title' });
};

const ensureObjectId = (id) => mongoose.Types.ObjectId.isValid(id);
const toIdSet = (values = []) => new Set((Array.isArray(values) ? values : []).map((value) => String(value)));
const isPurchasableProduct = (product, verifiedProductSet) =>
  Boolean(
    product &&
      String(product.status || '') === 'approved' &&
      verifiedProductSet?.has(String(product._id || ''))
  );

const invalidateOrderCachesForMutation = async ({ customerId, sellerIds = [], includeAdmin = true }) => {
  const sellerIdList = Array.from(new Set((Array.isArray(sellerIds) ? sellerIds : []).map((id) => String(id || '')).filter(Boolean)));

  if (customerId) {
    await invalidateUserCache(customerId, ['orders', 'notifications', 'dashboard', 'analytics']);
  }

  if (sellerIdList.length) {
    await Promise.all(
      sellerIdList.map((sellerId) =>
        invalidateSellerCache(sellerId, ['orders', 'dashboard', 'analytics'])
      )
    );
  }

  if (includeAdmin) {
    await invalidateAdminCache(['admin', 'dashboard', 'analytics']);
  }
};

const finishInstallmentCancellation = async (order, actorId, cancelledBy) => {
  await (order.paymentType === 'installment' ? recoverInstallmentRefundsForOrder(order._id) : recoverCancellationRefund(order._id)).catch(() => {});
  emitOrderLifecycleUpdate({ order, updatedBy: actorId });
  const sellerIds = [...new Set(order.items.map(item => resolveItemShopId(item)).filter(Boolean).map(String))];
  const recipients = cancelledBy === 'buyer' ? sellerIds : [order.customer];
  await Promise.allSettled([
    syncReviewReminderForOrderLifecycle(order),
    invalidateOrderCachesForMutation({ customerId: order.customer, sellerIds }),
    ...order.items.map(async item => Product.updateOne({ _id: item.product }, { $set: { salesCount: await calculateProductSalesCount(item.product) } })),
    ...recipients.map(userId => createNotification({ userId, actorId, type: 'order_cancelled', allowSelf: true,
      dedupeKey: `installment-cancelled:${order._id}:${userId}`,
      metadata: { orderId: order._id, status: 'cancelled', cancelledBy, reason: order.cancellationReason } }))
  ]);
};

const getRequestIp = (req) =>
  (req.headers['x-forwarded-for'] || req.ip || '')
    .toString()
    .split(',')[0]
    .trim();

const normalizeDeliveryProofFiles = async (files = []) => {
  const selectedFiles = (Array.isArray(files) ? files : []).slice(0, 5);
  if (!isCloudinaryConfigured()) {
    return selectedFiles.map((file) => ({
      url: `uploads/delivery-proofs/${file.filename}`,
      path: `uploads/delivery-proofs/${file.filename}`,
      originalName: file.originalname || '',
      mimeType: file.mimetype || '',
      size: Number(file.size || 0),
      uploadedAt: new Date()
    }));
  }

  return Promise.all(selectedFiles.map(async (file, index) => {
    const buffer = file.buffer || (file.path ? await fs.readFile(file.path) : null);
    if (!buffer) throw new Error(`Fichier de preuve ${index + 1} illisible.`);
    const uploaded = await uploadToCloudinary({
      buffer,
      resourceType: 'image',
      folder: 'orders/delivery-proofs',
      options: { quality: 'auto', fetch_format: 'auto', flags: 'progressive' }
    });
    const url = uploaded.secure_url || uploaded.url || '';
    if (!url) throw new Error(`Upload de la preuve ${index + 1} incomplet.`);
    if (file.path) await fs.unlink(file.path).catch(() => {});
    return {
      url,
      path: url,
      originalName: file.originalname || '',
      mimeType: file.mimetype || '',
      size: Number(file.size || 0),
      uploadedAt: new Date()
    };
  }));
};

export const hasValidDeliveryEvidence = (order) =>
  Array.isArray(order?.deliveryProofImages) &&
  order.deliveryProofImages.length > 0 &&
  Boolean(String(order?.clientSignatureImage || '').trim()) &&
  Boolean(order?.deliveryDate);

const hasMinimumDeliveryProofImages = (order, minCount = 1) =>
  Array.isArray(order?.deliveryProofImages) && order.deliveryProofImages.length >= Math.max(1, Number(minCount) || 1);

const extractDeliveryLocation = (body = {}) => {
  const location = body?.location || {};
  const latitude = Number(location.latitude ?? body.locationLatitude);
  const longitude = Number(location.longitude ?? body.locationLongitude);
  const accuracy = Number(location.accuracy ?? body.locationAccuracy);
  const hasLat = Number.isFinite(latitude);
  const hasLng = Number.isFinite(longitude);
  const hasAccuracy = Number.isFinite(accuracy);
  if (!hasLat && !hasLng && !hasAccuracy) return null;
  return {
    latitude: hasLat ? latitude : null,
    longitude: hasLng ? longitude : null,
    accuracy: hasAccuracy ? accuracy : null
  };
};

const generateDeliveryCode = async () => {
  let code;
  let isUnique = false;
  let attempts = 0;
  const maxAttempts = 10;
  
  while (!isUnique && attempts < maxAttempts) {
    // Generate a 6-digit code
    code = String(Math.floor(100000 + Math.random() * 900000));
    
    // Check if code already exists
    const existing = await Order.findOne({ deliveryCode: code });
    if (!existing) {
      isUnique = true;
    }
    attempts++;
  }
  
  if (!isUnique) {
    // Fallback: use timestamp-based code if all attempts fail
    code = String(Date.now()).slice(-6);
  }
  
  return code;
};

const resolveItemShopId = (item) =>
  item?.snapshot?.shopId ||
  item?.product?.user ||
  item?.product?.user?._id ||
  null;

const filterOrderItemsForSeller = (order, sellerId) => {
  if (!order) return [];
  const sellerKey = String(sellerId);
  const items = Array.isArray(order.items) ? order.items : [];
  return items.filter((item) => {
    const shopId = resolveItemShopId(item);
    return shopId && String(shopId) === sellerKey;
  });
};

const normalizeDeliveryMode = (value) =>
  String(value || 'PICKUP').toUpperCase() === 'DELIVERY' ? 'DELIVERY' : 'PICKUP';

const isPickupOnlyProduct = (product = {}) =>
  product?.deliveryAvailable === false && product?.pickupAvailable !== false;

const buildOrderItemFromProduct = (product, quantity = 1, selectedAttributes = []) => {
  const qty = Math.max(1, Number(quantity) || 1);
  // A selected variant (e.g. size) with its own price replaces the base price
  // and takes precedence over wholesale tiers (tiers are quotes on the base).
  const variant = resolveSelectedAttributesPrice({
    productAttributes: product.attributes,
    selectedAttributes,
    discount: product?.discount,
    basePrice: product.price
  });
  const pricing = variant.applied
    ? {
        unitPrice: variant.unitPrice,
        lineTotal: Number((variant.unitPrice * qty).toFixed(2)),
        tierApplied: null
      }
    : getWholesalePricing(product, qty);
  const unitPrice = Number(pricing.unitPrice || 0);
  const lineTotal = Number(pricing.lineTotal || 0);
  const tier = pricing.tierApplied || null;
  const variantImage = resolveSelectedAttributesImage({
    productAttributes: product.attributes,
    selectedAttributes,
    images: product.images
  });

  return {
    product: product._id,
    quantity: qty,
    unitPrice,
    lineTotal,
    selectedAttributes,
    snapshot: {
      title: product.title,
      price: unitPrice,
      basePrice: Number(product.price || 0),
      image: variantImage.image || (Array.isArray(product.images) ? product.images[0] : null),
      shopName: product.user?.shopName || product.user?.name || '',
      shopId: product.user?._id || product.user || null,
      shopAddress: product.user?.shopAddress || '',
      shopCity: product.user?.city || '',
      shopCommune: product.user?.commune || '',
      variantPriceApplied: Boolean(variant.applied),
      wholesaleEnabled: Boolean(product.wholesaleEnabled),
      wholesaleApplied: Boolean(tier),
      wholesaleTierMinQty: Number(tier?.minQty || 0),
      wholesaleTierLabel: String(tier?.label || ''),
      warrantyEnabled: Boolean(product.warrantyEnabled),
      warrantyPeriodValue: product.warrantyPeriodValue || null,
      warrantyPeriodUnit: product.warrantyPeriodUnit || 'months',
      deliveryAvailable: product.deliveryAvailable !== false,
      pickupAvailable: product.pickupAvailable !== false,
      deliveryFeeEnabled: product.deliveryFeeEnabled !== false,
      deliveryFee: Number(product.deliveryFee || 0),
      confirmationNumber: product.confirmationNumber || '',
      slug: product.slug || null
    }
  };
};

const calculateOrderItemsSubtotal = (items = []) =>
  Number(
    (Array.isArray(items) ? items : []).reduce(
      (sum, item) => {
        const fallbackLineTotal =
          Number(item?.unitPrice ?? item?.snapshot?.price ?? 0) * Number(item?.quantity || 1);
        const lineTotal = item?.lineTotal ?? fallbackLineTotal;
        return sum + Number(lineTotal || 0);
      },
      0
    ).toFixed(2)
  );

const resolveCheckoutAddress = async ({ deliveryMode, shippingAddress = {}, customer }) => {
  const phone =
    String(shippingAddress?.phone || customer?.phone || '')
      .trim()
      .slice(0, 30) || '';

  if (deliveryMode === 'PICKUP') {
    return {
      cityDoc: null,
      communeDoc: null,
      deliveryAddress: 'Retrait en boutique',
      deliveryCity: customer?.city || '',
      snapshot: {
        cityId: null,
        cityName: customer?.city || '',
        communeId: null,
        communeName: customer?.commune || '',
        addressLine: 'Retrait en boutique',
        phone
      }
    };
  }

  const cityId = String(shippingAddress?.cityId || '').trim();
  const communeId = String(shippingAddress?.communeId || '').trim();
  const addressLine = String(shippingAddress?.addressLine || '').trim();
  if (!ensureObjectId(cityId)) {
    const error = new Error('Ville de livraison invalide.');
    error.statusCode = 400;
    throw error;
  }
  if (!ensureObjectId(communeId)) {
    const error = new Error('Commune de livraison invalide.');
    error.statusCode = 400;
    throw error;
  }
  if (!addressLine) {
    const error = new Error('Adresse de livraison requise.');
    error.statusCode = 400;
    throw error;
  }
  if (!phone) {
    const error = new Error('Numéro de téléphone requis pour la livraison.');
    error.statusCode = 400;
    throw error;
  }

  const [cityDoc, communeDoc] = await Promise.all([
    City.findOne({ _id: cityId, isActive: true }).lean(),
    Commune.findOne({ _id: communeId, isActive: true }).lean()
  ]);
  if (!cityDoc) {
    const error = new Error('Ville de livraison introuvable.');
    error.statusCode = 400;
    throw error;
  }
  if (!communeDoc) {
    const error = new Error('Commune de livraison introuvable.');
    error.statusCode = 400;
    throw error;
  }
  if (String(communeDoc.cityId) !== String(cityDoc._id)) {
    const error = new Error('La commune sélectionnée ne correspond pas à la ville.');
    error.statusCode = 400;
    throw error;
  }

  return {
    cityDoc,
    communeDoc,
    deliveryAddress: addressLine,
    deliveryCity: cityDoc.name || customer?.city || '',
    snapshot: {
      cityId: cityDoc._id,
      cityName: cityDoc.name || '',
      communeId: communeDoc._id,
      communeName: communeDoc.name || '',
      addressLine,
      phone
    }
  };
};

// Check if order is within 30-minute cancellation window (returns false if buyer has skipped it)
export const isWithinCancellationWindow = (order) => {
  if (!order || !order.createdAt) return false;
  if (
    [
      'cancelled',
      'delivery_proof_submitted',
      'delivered',
      'confirmed_by_client',
      'completed'
    ].includes(order.status)
  ) {
    return false;
  }
  if (order.cancellationWindowSkippedAt) return false; // Buyer confirmed they won't cancel

  const createdAt = new Date(order.createdAt);
  const now = new Date();
  const diffMs = now - createdAt;
  const diffMinutes = diffMs / (1000 * 60);

  return diffMinutes <= 30;
};

// Get remaining cancellation time in milliseconds
const getCancellationWindowRemaining = (order) => {
  if (!order || !order.createdAt) return 0;
  if (
    [
      'cancelled',
      'delivery_proof_submitted',
      'delivered',
      'confirmed_by_client',
      'completed'
    ].includes(order.status)
  ) {
    return 0;
  }
  if (order.cancellationWindowSkippedAt) return 0;

  const createdAt = new Date(order.createdAt);
  const cancellationDeadline = new Date(createdAt.getTime() + 30 * 60 * 1000); // 30 minutes
  const now = new Date();
  const remaining = cancellationDeadline - now;

  return Math.max(0, remaining);
};

const buildOrderResponse = (order) => {
  if (!order) return null;
  const obj = order.toObject ? order.toObject() : order;
  const orderActionState = getOrderAllowedActions(obj);
  const installmentProgress =
    obj.paymentType === 'installment' ? getInstallmentProgress(obj.installmentPlan || {}) : null;
  return {
    ...obj,
    totalPaidAmount: Number(obj.paidAmount || 0) + Number(obj.cashCollectedAmount || 0),
    items: Array.isArray(obj.items)
      ? obj.items.map((item) => {
          const selectedAttributes = Array.isArray(item.selectedAttributes)
            ? item.selectedAttributes
            : [];
          const storedUnitPrice = Number(item?.unitPrice ?? item?.snapshot?.price ?? item?.product?.price ?? 0);
          const quantity = Math.max(1, Number(item?.quantity || 1));
          const selectedImage = resolveSelectedAttributesImage({
            productAttributes: item?.product?.attributes,
            selectedAttributes,
            images: item?.product?.images
          }).image;
          return {
            ...item,
            unitPrice: storedUnitPrice,
            lineTotal: Number(item?.lineTotal ?? storedUnitPrice * quantity),
            selectedAttributes,
            snapshot: {
              ...(item.snapshot || {}),
              price: storedUnitPrice,
              image:
                item?.snapshot?.image ||
                selectedImage ||
                (Array.isArray(item?.product?.images) ? item.product.images[0] : '') ||
                '',
              shopAddress:
                item?.snapshot?.shopAddress || item?.product?.user?.shopAddress || '',
              shopCity:
                item?.snapshot?.shopCity || item?.product?.user?.city || '',
              shopCommune:
                item?.snapshot?.shopCommune || item?.product?.user?.commune || ''
            }
          };
        })
      : [],
    customer: obj.customer
      ? {
          _id: obj.customer._id,
          name: obj.customer.name,
          email: obj.customer.email,
          phone: obj.customer.phone,
          address: obj.customer.address,
          city: obj.customer.city,
          commune: obj.customer.commune || '',
          accountType: obj.customer.accountType || 'person'
        }
      : null,
    createdBy: obj.createdBy
      ? {
          _id: obj.createdBy._id,
          name: obj.createdBy.name,
          email: obj.createdBy.email
        }
      : null,
    deliveryGuy: obj.deliveryGuy
      ? {
          _id: obj.deliveryGuy._id,
          name: obj.deliveryGuy.fullName || obj.deliveryGuy.name,
          phone: obj.deliveryGuy.phone,
          active:
            typeof obj.deliveryGuy.active === 'boolean'
              ? obj.deliveryGuy.active
              : Boolean(obj.deliveryGuy.isActive),
          photoUrl:
            obj.deliveryGuy.photoUrl ||
            obj.deliveryGuy.profileImage ||
            obj.deliveryGuy.userId?.shopLogo ||
            '',
          profileImage:
            obj.deliveryGuy.photoUrl ||
            obj.deliveryGuy.profileImage ||
            obj.deliveryGuy.userId?.shopLogo ||
            ''
        }
      : null,
    cancelledAt: obj.cancelledAt || null,
    cancellationReason: obj.cancellationReason || '',
    cancelledBy: obj.cancelledBy || null,
    refundStatus: obj.refundStatus || 'none',
    refundAmount: Number(obj.refundAmount || 0),
    refundRequestedBy: obj.refundRequestedBy || null,
    refundRequestedAt: obj.refundRequestedAt || null,
    refundMethod: obj.refundMethod || '',
    refundId: obj.refundId || '',
    refundFailureReason: obj.refundFailureReason || '',
    refundProof: obj.refundProof || '',
    refundTransactionNumber: obj.refundTransactionNumber || '',
    refundSenderName: obj.refundSenderName || '',
    refundedAt: obj.refundedAt || null,
    paymentCheckoutId: obj.paymentCheckoutId || '',
    paymentDepositId: obj.paymentDepositId || '',
    deliveryCode: obj.deliveryCode || null,
    deliveryProofImages: Array.isArray(obj.deliveryProofImages) ? obj.deliveryProofImages : [],
    clientSignatureImage: obj.clientSignatureImage || '',
    deliveryNote: obj.deliveryNote || '',
    deliveryDate: obj.deliveryDate || null,
    deliverySubmittedBy: obj.deliverySubmittedBy || null,
    deliverySubmittedAt: obj.deliverySubmittedAt || null,
    clientDeliveryConfirmedAt: obj.clientDeliveryConfirmedAt || null,
    deliveryStatus: obj.deliveryStatus || 'not_submitted',
    deliveryProofAttemptCount: Number(obj.deliveryProofAttemptCount || 0),
    isDraft: obj.isDraft || false,
    draftPayments: Array.isArray(obj.draftPayments) ? obj.draftPayments : [],
    cancellationWindow: {
      isActive: isWithinCancellationWindow(obj),
      remainingMs: getCancellationWindowRemaining(obj),
      deadline: obj.createdAt ? new Date(new Date(obj.createdAt).getTime() + 30 * 60 * 1000).toISOString() : null,
      skippedAt: obj.cancellationWindowSkippedAt || null
    },
    installmentProgress,
    reviewState: {
      status: obj.reviewStatus || (obj.reviewGiven ? 'DONE' : 'PENDING'),
      disabled: Boolean(obj.reviewReminderDisabled),
      sentAt: obj.reviewReminderSentAt || obj?.reminderState?.reviewReminderSentAt || null,
      completedAt: obj.reviewCompletedAt || null,
      reminderCount: Number(obj.reviewReminderCount || 0)
    },
    allowedActions: orderActionState.allowedActions,
    nextAction: orderActionState.nextAction
  };
};

const syncReviewReminderForOrderLifecycle = async (order) => {
  if (!order?._id) return;
  if (isOrderEligibleForReviewReminder(order)) {
    await scheduleOrderReviewReminder(order._id);
    return;
  }
  await cancelOrderReviewReminder(order._id);
};

export const adminCreateOrder = asyncHandler(async (req, res) => {
  const { items, customerId, deliveryAddress, deliveryCity, trackingNote } = req.body;

  if (!ensureObjectId(customerId)) {
    return res.status(400).json({ message: 'Client invalide.' });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Veuillez sélectionner au moins un produit.' });
  }

  const normalizedItems = items.map((item) => ({
    productId: item.productId,
    quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
    selectedAttributes: Array.isArray(item.selectedAttributes) ? item.selectedAttributes : []
  }));

  const productIds = normalizedItems.map((item) => item.productId);
  if (productIds.some((id) => !ensureObjectId(id))) {
    return res.status(400).json({ message: 'Produit invalide.' });
  }

  const [customer, productDocs, verifiedProductIds] = await Promise.all([
    User.findById(customerId).select('name email phone address city'),
    Product.find({ _id: { $in: productIds } }).populate('user', 'shopName name slug shopAddress city commune'),
    getVerifiedProductIds()
  ]);
  const verifiedProductSet = toIdSet(verifiedProductIds);

  if (!customer) {
    return res.status(404).json({ message: 'Client introuvable.' });
  }

  const productMap = new Map(productDocs.map((doc) => [doc._id.toString(), doc]));
  let orderItems;
  try {
    orderItems = normalizedItems.map((item) => {
      const product = productMap.get(item.productId);
      if (!isPurchasableProduct(product, verifiedProductSet)) {
        throw Object.assign(new Error('Produit indisponible ou non approuvé.'), { statusCode: 400 });
      }
      const selectedAttributesValidation = validateSelectedAttributesForProduct({
        productAttributes: product.attributes,
        selectedAttributes: item.selectedAttributes
      });
      if (!selectedAttributesValidation.valid) {
        throw Object.assign(new Error(selectedAttributesValidation.message), { statusCode: 400 });
      }
      return buildOrderItemFromProduct(
        product,
        item.quantity,
        selectedAttributesValidation.selectedAttributes
      );
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    throw error;
  }

  const totalAmount = calculateOrderItemsSubtotal(orderItems);

  const deliveryCode = await generateDeliveryCode();

  const order = await Order.create({
    items: orderItems,
    customer: customer._id,
    createdBy: req.user.id,
    deliveryAddress: deliveryAddress.trim(),
    deliveryCity,
    trackingNote: trackingNote?.trim() || '',
    totalAmount,
    paidAmount: 0,
    remainingAmount: totalAmount,
    deliveryCode
  });

  const populated = await baseOrderQuery().findById(order._id);
  await ensureOrderProductSlugs([populated]);

  await createNotification({
    userId: customer._id,
    actorId: req.user.id,
    type: 'order_created',
    metadata: {
      orderId: order._id,
      deliveryCity,
      deliveryAddress,
      status: 'pending'
    },
    allowSelf: true
  });
  await notifyBuyerDeliveryDistanceWarning({
    order,
    buyerId: customer._id,
    actorId: req.user.id,
    productId: orderItems[0]?.product || null
  }).catch(() => {});

  await sendOrderSms({
    phone: customer.phone,
    message: buildOrderPendingMessage(order),
    context: `order_created:${order._id}`
  });

  const sellerIds = Array.from(
    new Set(orderItems.map((item) => String(resolveItemShopId(item) || '')).filter(Boolean))
  );
  await invalidateUserCache(customer._id, ['orders']);
  await Promise.all(
    sellerIds.map((sellerId) => invalidateSellerCache(sellerId, ['orders', 'dashboard', 'analytics']))
  );
  await invalidateAdminCache(['admin', 'dashboard']);

  res.status(201).json(buildOrderResponse(populated));
});

// ─── PawaPay checkout completion ─────────────────────────
// This handler is called only after a signed PawaPay callback confirms payment.
const CHECKOUT_PAYMENT_PERCENTS = [50, 70, 100];

const buildPawaPayCheckoutOrders = async (req, res) => {
  const userId = req.user?.id || req.user?._id;
  const {
    items,
    deliveryMode: rawDeliveryMode,
    shippingAddress,
    promoEntries,
    groupBuyId,
    paymentPercent: rawPaymentPercent,
    acquisition: rawAcquisition
  } = req.body;
  const deliveryMode = normalizeDeliveryMode(rawDeliveryMode);
  const acquisition = await resolveAttributionForOrder(rawAcquisition || {});
  // 50/70/100% of the order total, paid now via PawaPay — the rest is
  // collected at delivery/pickup. Free delivery at 100% is available only
  // when enabled in the checkout's saved offer.
  const minimumDepositPercent = Math.max(
    50,
    Math.min(100, Number(await getRuntimeConfig('escrow_minimum_deposit_percent', { fallback: 50 })) || 50)
  );
  const escrowHighValueOrderThreshold = Math.max(
    0,
    Number(await getRuntimeConfig('escrow_high_value_order_threshold', { fallback: 500000 })) || 500000
  );
  const paymentPercent = Number(rawPaymentPercent ?? 100);
  if (!CHECKOUT_PAYMENT_PERCENTS.includes(paymentPercent) || paymentPercent < minimumDepositPercent) {
    return res.status(400).json({
      message: `Choisissez un paiement autorisé d’au moins ${minimumDepositPercent}%.`
    });
  }
  const isFullPayment = paymentPercent >= 100;
  // Keep the benefit quoted before payment even if the setting changes while
  // the customer is on the provider's page. Older checkouts included it.
  const waiveDeliveryFee = isFullPayment && (req.pawaPayCheckout?.actionContext?.fullPaymentFreeDelivery ?? true);

  if (!req.pawaPayCheckout || req.pawaPayCheckout.status !== 'COMPLETED') {
    return res.status(403).json({ message: 'Confirmation PawaPay requise.' });
  }

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Aucun article dans la commande.' });
  }

  try {
    const customer = await User.findById(userId).select('name email phone address city commune restrictions')
      || await GuestCheckout.findById(userId);
    if (!customer) {
      return res.status(404).json({ message: 'Client introuvable.' });
    }
    if (isRestricted(customer, 'canOrder')) {
      return res.status(403).json({
        message: getRestrictionMessage('canOrder'),
        restrictionType: 'canOrder'
      });
    }
    const shipping = await resolveCheckoutAddress({
      deliveryMode,
      shippingAddress,
      customer
    });

  // Calculate total
  if (items.some(item => !ensureObjectId(item.productId) || !Number.isSafeInteger(Number(item.quantity)) || Number(item.quantity) < 1)) {
    return res.status(400).json({ message: 'Article ou quantité invalide.' });
  }
  const productIds = [...new Set(items.map((i) => String(i.productId)))];
  const products = await Product.find({ _id: { $in: productIds }, status: 'approved' }).lean();
  if (products.length !== productIds.length) {
    return res.status(400).json({ message: 'Un ou plusieurs produits ne sont plus disponibles.' });
  }

  const productMap = new Map(products.map((p) => [String(p._id), p]));
  const countryIds = new Set(products.map(product => String(product.countryId || req.pawaPayCheckout.countryId || '')));
  const currencies = new Set(products.map(product => product.currency || 'XAF'));
  if (countryIds.size !== 1 || currencies.size !== 1 || !currencies.has('XAF') ||
    (req.pawaPayCheckout.countryId && !countryIds.has(String(req.pawaPayCheckout.countryId))) ||
    (deliveryMode === 'DELIVERY' && ((shipping.cityDoc.countryId && !countryIds.has(String(shipping.cityDoc.countryId))) ||
      (shipping.communeDoc.countryId && !countryIds.has(String(shipping.communeDoc.countryId)))))) {
    return res.status(400).json({ message: 'Les articles, le paiement et la destination doivent appartenir au même pays.' });
  }
  let totalAmount = 0;
  const orderItems = [];
  const consumedPromos = [];

  // Build promo entries map by sellerId (only non-empty codes)
  const promoEntriesMap = new Map();
  if (Array.isArray(promoEntries)) {
    promoEntries.forEach((pe) => {
      const code = String(pe?.promoCode || '').trim().toUpperCase();
      if (pe?.sellerId && code) {
        promoEntriesMap.set(String(pe.sellerId), code);
      }
    });
  }

  for (const item of items) {
    const product = productMap.get(String(item.productId));
    if (!product) continue;

    if (deliveryMode === 'PICKUP' ? product.pickupAvailable === false : product.deliveryAvailable === false) {
      return res.status(400).json({ message: 'Ce mode de réception n’est pas disponible pour un des articles.' });
    }

    const selectedAttributesValidation = validateSelectedAttributesForProduct({
      productAttributes: product.attributes,
      selectedAttributes: item.selectedAttributes
    });
    if (!selectedAttributesValidation.valid) {
      return res.status(400).json({ message: selectedAttributesValidation.message });
    }

    if (customer instanceof GuestCheckout && selectedAttributesValidation.selectedAttributes?.some(selection => {
      const attribute = product.attributes?.find(entry => entry.name === selection.name);
      return attribute?.optionOutOfStock?.[String(selection.value).trim().toLowerCase()] === true;
    })) return res.status(400).json({ message: 'Cette variante est épuisée.' });

    const orderItem = buildOrderItemFromProduct(
      product,
      item.quantity,
      selectedAttributesValidation.selectedAttributes
    );
    orderItem.snapshot.countryId = product.countryId || req.pawaPayCheckout.countryId;
    orderItem.snapshot.currency = product.currency || 'XAF';
    totalAmount += Number(orderItem.lineTotal || 0);
    orderItems.push(orderItem);
  }

  // Group buy price override — only applies if the buyer is a member of a
  // `filled` team for one of these products (see groupBuyService). Must run
  // before bundle discounts, same order as userCheckoutOrder, since the two
  // are mutually exclusive per item.
  if (groupBuyId) {
    await applyGroupBuyPricing({ orderItems, groupBuyId, userId });
  }

  // Re-derive any active bundle discount server-side from the cart's actual
  // contents — never trust a client-shown "bundle price" (see bundleService).
  await applyBundleDiscountsForSellers(orderItems);
  totalAmount = orderItems.reduce((sum, oi) => sum + Number(oi.lineTotal || 0), 0);

  // ── Apply promo codes per shop ──────────────────────────
  if (promoEntriesMap.size > 0) {
    // Group order items by shop
    const shopItemMap = new Map();
    orderItems.forEach((oi) => {
      const sid = String(oi.snapshot.shopId || 'unknown');
      if (!shopItemMap.has(sid)) shopItemMap.set(sid, []);
      shopItemMap.get(sid).push(oi);
    });

    for (const [sellerId, promoCode] of promoEntriesMap) {
      const sellerItems = shopItemMap.get(sellerId);
      if (!sellerItems || sellerItems.length === 0) continue;
      try {
        const promoResult = await (req.quotePreview ? previewMarketplacePromoForOrder : consumeMarketplacePromoForOrder)({
          code: promoCode,
          boutiqueId: sellerId,
          clientId: userId,
          items: sellerItems,
          session: req.checkoutSession
        });
        if (promoResult?.applied || promoResult?.valid) {
          consumedPromos.push({ promoId: promoResult.promo?._id || promoResult.promo?.id, clientId: userId, sellerId,
            code: promoCode, discountAmount: Math.round(Number(promoResult.pricing?.discountAmount || 0)) });
          const oldSubtotal = sellerItems.reduce((s, oi) => s + Number(oi.lineTotal || 0), 0);
          const newSubtotal = Math.round(Number(promoResult.pricing?.finalAmount ?? oldSubtotal));
          const promoDiscount = Math.max(0, oldSubtotal - newSubtotal);
          totalAmount -= promoDiscount;
          // Apply discount proportionally across seller items
          if (promoDiscount > 0 && oldSubtotal > 0) {
            const lines = allocatePayment(newSubtotal, sellerItems.map((oi, index) => ({ key: String(index), amount: oi.lineTotal })));
            sellerItems.forEach((oi, index) => {
              oi.lineTotal = lines.get(String(index));
              oi.unitPrice = oi.lineTotal / oi.quantity;
            });
          }
        } else {
          throw Object.assign(new Error(promoResult?.message || 'Code promo invalide.'), { status: 400 });
        }
      } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        throw error;
      }
    }
  }

  // Create order(s) — one per shop
  const shopGroups = new Map();
  orderItems.forEach((oi) => {
    const sid = String(oi.snapshot.shopId || 'unknown');
    if (!shopGroups.has(sid)) shopGroups.set(sid, []);
    shopGroups.get(sid).push(oi);
  });

  // Apply the saved offer, otherwise resolve the real fee per seller.
  const deliveryPricingBySeller = new Map();
  let deliveryFeeTotalAllSellers = 0;
  if (!waiveDeliveryFee) {
    const sellerDocs = await User.find({ _id: { $in: Array.from(shopGroups.keys()) } })
      .select('_id freeDeliveryEnabled')
      .lean();
    const sellerMap = new Map(sellerDocs.map((seller) => [String(seller._id), seller]));
    for (const [sellerId, sellerItems] of shopGroups) {
      const pricing = resolveDeliveryPricing({
        deliveryMode,
        commune: shipping.communeDoc,
        shop: sellerMap.get(sellerId) || null,
        items: sellerItems.map((item) => ({
          deliveryAvailable: item?.snapshot?.deliveryAvailable,
          pickupAvailable: item?.snapshot?.pickupAvailable,
          deliveryFee: item?.snapshot?.deliveryFee,
          deliveryFeeEnabled: item?.snapshot?.deliveryFeeEnabled !== false
        }))
      });
      deliveryPricingBySeller.set(sellerId, pricing);
      deliveryFeeTotalAllSellers += Number(pricing.deliveryFeeTotal || 0);
    }
  }

  const finalAmount = totalAmount + deliveryFeeTotalAllSellers;
  const paidAmount = Math.round((finalAmount * paymentPercent) / 100);
  const guestEstimate = req.quoteOnly && req.quotePreview && customer instanceof GuestCheckout &&
    req.pawaPayCheckout.amount === undefined;
  if (!guestEstimate && Math.abs(Number(req.pawaPayCheckout.amount || 0) - paidAmount) > 0.01) {
    return res.status(400).json({
      message: 'Le montant confirmé par PawaPay ne correspond plus au total de la commande.'
    });
  }

  const createdOrders = [];
  const quotedOrders = [];
  const allocations = allocatePayment(paidAmount, [...shopGroups].map(([sellerId, sellerItems]) => ({
    key: sellerId,
    amount: sellerItems.reduce((sum, item) => sum + item.lineTotal, 0) +
      (waiveDeliveryFee ? 0 : Number(deliveryPricingBySeller.get(sellerId)?.deliveryFeeTotal || 0))
  })));
  for (const [sellerId, sellerItems] of shopGroups) {
    const sellerSubtotal = sellerItems.reduce((s, i) => s + i.lineTotal, 0);
    const sellerDeliveryFee = waiveDeliveryFee
      ? 0
      : Number(deliveryPricingBySeller.get(sellerId)?.deliveryFeeTotal || 0);
    const sellerTotal = sellerSubtotal + sellerDeliveryFee;
    const sellerPaidAmount = allocations.get(sellerId);
    const sellerRemainingAmount = Math.max(0, sellerTotal - sellerPaidAmount);

    const orderData = {
      customerModel: customer instanceof GuestCheckout ? 'GuestCheckout' : 'User',
      customer: userId,
      createdBy: userId,
      countryId: [...countryIds][0],
      currency: [...currencies][0],
      items: sellerItems,
      deliveryAddress: shipping.deliveryAddress,
      deliveryCity: shipping.deliveryCity,
      shippingAddressSnapshot: shipping.snapshot,
      status: isFullPayment ? 'paid' : 'pending',
      paymentType: 'full',
      paymentMode: isFullPayment ? 'FULL_PAYMENT' : 'STANDARD',
      paymentSource: 'pawapay',
      paymentName: 'PawaPay',
      paymentTransactionCode: req.pawaPayCheckout.checkoutId,
      paymentCheckoutId: req.pawaPayCheckout.checkoutId,
      paymentDepositId: req.pawaPayCheckout.depositId || '',
      paymentStatus: isFullPayment ? 'PAID_FULL' : 'PARTIAL',
      paymentCompletedAt: isFullPayment ? new Date() : null,
      deliveryMode,
      deliveryFeeSource: waiveDeliveryFee
        ? 'FULL_PAYMENT_WAIVER'
        : deliveryPricingBySeller.get(sellerId)?.deliveryFeeSource || DELIVERY_FEE_SOURCE.PRODUCT_FEE,
      deliveryFeeWaived: waiveDeliveryFee,
      deliveryFeeLocked: waiveDeliveryFee,
      deliveryFeeWaiverReason: waiveDeliveryFee ? 'FULL_PAYMENT' : '',
      itemsSubtotal: sellerSubtotal,
      deliveryFeeTotal: sellerDeliveryFee,
      discountTotal: 0,
      totalAmount: sellerTotal,
      paidAmount: sellerPaidAmount,
      remainingAmount: sellerRemainingAmount,
      adminPriority: sellerTotal >= escrowHighValueOrderThreshold ? 'HIGH' : 'LOW',
      acquisition,
      appliedPromoCode: consumedPromos.find(promo => promo.sellerId === sellerId) || undefined
    };
    if (req.quoteOnly) { quotedOrders.push(orderData); continue; }
    const [order] = await Order.create([orderData], { session: req.checkoutSession });
    createdOrders.push(order);
  }

  if (req.quoteOnly) return res.json({ countryId: [...countryIds][0], currency: 'XAF', amount: paidAmount,
    capturedAt: new Date(), orders: quotedOrders, consumedPromos });

  res.status(201).json({
    message: isFullPayment
      ? 'Commande payée avec PawaPay.'
      : `Commande confirmée — ${Math.round(100 - paymentPercent)}% restant à régler ${
          deliveryMode === 'PICKUP' ? 'au retrait' : 'à la livraison'
        }.`,
    orders: createdOrders.map(buildOrderResponse)
  });

  // The wrapper runs these effects only after the order transaction commits.
  req.notifyCheckoutCreated = async () => {
  createdOrders.forEach((order) => {
    void recordEscrowAudit({ order, actor: userId, actorRole: 'buyer', action: 'ESCROW_FUNDED',
      fromStatus: 'WAITING_PAYMENT', toStatus: 'IN_ESCROW', amount: order.paidAmount,
      metadata: { checkoutId: req.pawaPayCheckout.checkoutId, paymentPercent }
    }).catch(() => {});
    const sellerId = String(order.items?.[0]?.snapshot?.shopId || '');
    if (sellerId && sellerId !== String(userId)) {
      createNotification({
        userId: sellerId,
        actorId: userId,
        type: 'order_received',
        priority: 'HIGH',
        pushEnabled: true,
        channels: ['IN_APP', 'PUSH'],
        deepLink: `/seller/orders/detail/${order._id}`,
        entityType: 'order',
        entityId: String(order._id),
        metadata: {
          orderId: order._id,
          itemCount: order.items?.length || 1,
          totalAmount: Number(order.totalAmount || 0),
          remainingAmount: Number(order.remainingAmount || 0),
          paymentMode: isFullPayment ? 'FULL_PAYMENT' : 'STANDARD',
          paymentSource: 'pawapay'
        }
      }).catch(() => {});
    }
    createNotification({
      userId,
      actorId: userId,
      type: 'order_created',
      allowSelf: true,
      metadata: {
        orderId: order._id,
        deliveryCity: order.deliveryCity,
        deliveryAddress: order.deliveryAddress,
        status: order.status,
        remainingAmount: Number(order.remainingAmount || 0),
        paymentMode: isFullPayment ? 'FULL_PAYMENT' : 'STANDARD',
        paymentSource: 'pawapay',
        deliveryFeeWaived: Boolean(order.deliveryFeeWaived)
      }
    }).catch(() => {});
  });
  };
  } catch (err) {
    if (err.hasErrorLabel?.('TransientTransactionError')) throw err;
    console.error('[pawaPayCheckout] Error:', err?.message || err, err?.stack);
    const statusCode = Number(err?.statusCode || err?.status || 500);
    return res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
      message: statusCode < 500
        ? err.message
        : 'Erreur interne lors de la finalisation PawaPay. Veuillez réessayer.',
      error: process.env.NODE_ENV !== 'production' ? String(err?.message || err) : undefined
    });
  }
};

// Uses the same pricing rules as legacy completion, without creating an order.
export const quotePawaPayOrder = async ({ userId, action, amount, countryId, session = null, preview = true }) => {
  let status = 200, payload;
  await buildPawaPayCheckoutOrders({ user: { _id: userId }, body: action, quoteOnly: true, quotePreview: preview,
    checkoutSession: session, pawaPayCheckout: { status: 'COMPLETED', amount, countryId, actionContext: action } }, {
    status(value) { status = value; return this; }, json(value) { payload = value; return this; }
  });
  if (status >= 400 || !payload?.orders?.length) throw Object.assign(new Error(payload?.message || 'Devis indisponible.'), { status, statusCode: status });
  return payload;
};

export const pawaPayCheckoutOrder = asyncHandler(async (req, res) => {
  let message = 'Commande confirmée avec PawaPay.';
  try {
    const result = await completeOrderCheckoutOnce({
      checkout: req.pawaPayCheckout, userId: req.user?.id || req.user?._id,
      createOrders: async (session) => {
        const quote = req.pawaPayCheckout.orderSnapshot;
        if (quote?.orders?.length) {
          if (Number(quote.amount) !== Number(req.pawaPayCheckout.amount)) throw new Error('Montant du devis incohérent.');
          const orders = [];
          for (const data of quote.orders) {
            const [order] = await Order.create([{ ...data, customer: req.user._id, createdBy: req.user._id,
              paymentCheckoutId: req.pawaPayCheckout.checkoutId, paymentTransactionCode: req.pawaPayCheckout.checkoutId,
              paymentDepositId: req.pawaPayCheckout.depositId || '' }], { session });
            orders.push(order);
          }
          req.notifyCheckoutCreated = async () => Promise.allSettled(orders.map(order => createNotification({
            userId: order.items[0].snapshot.shopId, actorId: req.user._id, type: 'order_received',
            deepLink: `/seller/orders/detail/${order._id}`, metadata: { orderId: order._id, totalAmount: order.totalAmount, remainingAmount: order.remainingAmount }
          })));
          return orders;
        }
        let status = 200, payload;
        await buildPawaPayCheckoutOrders({ ...req, checkoutSession: session,
          set notifyCheckoutCreated(value) { req.notifyCheckoutCreated = value; }
        }, {
          status(value) { status = value; return this; },
          json(value) { payload = value; return this; }
        });
        if (status >= 400 || !payload?.orders?.length) {
          throw Object.assign(new Error(payload?.message || 'Impossible de finaliser la commande.'), { status: status >= 400 ? status : 500 });
        }
        message = payload.message;
        return payload.orders;
      }
    });
    res.status(result.created ? 201 : 200).json({ message, orders: result.orders.map(buildOrderResponse) });
    if (result.created && req.notifyCheckoutCreated) {
      void safeAsync(req.notifyCheckoutCreated, { label: 'pawapay_order_created' });
    }
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status && error.status < 500
      ? error.message : 'Erreur interne lors de la finalisation PawaPay. Veuillez réessayer.' });
  }
});

export const userCheckoutOrder = asyncHandler(async (req, res) => {
  // A sponsorship creates an unpaid request. The payer still has to complete
  // a confirmed PawaPay checkout; no manual payment is accepted here.
  if (getPawaPayConfig().exclusiveMode && !String(req.body?.sponsorship?.payerPhone || '').trim()) {
    return res.status(403).json({
      code: 'PAWAPAY_ONLY',
      message: 'Ce mode de paiement est désactivé. Réglez la commande avec PawaPay.'
    });
  }
  const {
    payerName,
    transactionCode,
    payments,
    promoCode,
    paymentMode: rawPaymentMode,
    checkoutPromotionApplied,
    deliveryMode: rawDeliveryMode,
    shippingAddress,
    sponsorship,
    groupBuyId,
    acquisition: rawAcquisition
  } = req.body;
  const userId = req.user?.id || req.user?._id;
  const deliveryMode = normalizeDeliveryMode(rawDeliveryMode);
  const requestedPaymentMode = normalizeCheckoutPaymentMode(rawPaymentMode);
  // Never trusts the client-sent channel string directly — validates against
  // real SocialClick/SocialInteraction records, defaults to DIRECT.
  const acquisition = await resolveAttributionForOrder(rawAcquisition || {});

  const customer = await User.findById(userId).select(
    'name email phone address city commune restrictions'
  );
  if (!customer) {
    return res.status(404).json({ message: 'Client introuvable.' });
  }
  if (isRestricted(customer, 'canOrder')) {
    return res.status(403).json({
      message: getRestrictionMessage('canOrder'),
      restrictionType: 'canOrder'
    });
  }

  // "Ask a friend to pay" — resolve the designated payer up-front.
  const requestedPayerPhone = String(sponsorship?.payerPhone || '').trim();
  const isSponsored = Boolean(requestedPayerPhone);
  let sponsorPayer = null;
  let sponsorRequestGroupId = '';
  let sponsorExpiresAt = null;
  if (isSponsored) {
    const payForOtherEnabled = await getRuntimeConfig('enable_pay_for_other', { countryId: req.countryContext?.countryId, fallback: false });
    if (!payForOtherEnabled) {
      return res.status(403).json({ message: 'Le paiement par un proche est désactivé.' });
    }
    try {
      [sponsorPayer, sponsorExpiresAt] = await Promise.all([
        resolveEligibleSponsorPayer(requestedPayerPhone, userId),
        computeSponsorExpiry(req.countryContext?.countryId)
      ]);
    } catch (error) {
      if (error?.status) {
        return res.status(error.status).json({ message: error.message, code: error.code });
      }
      throw error;
    }
    sponsorRequestGroupId = new mongoose.Types.ObjectId().toString();
  }

  const cart = req.directCart || await Cart.findOne({ user: userId, ...buildCountryDataFilter(req.countryContext) }).lean();
  if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
    return res.status(400).json({ message: 'Votre panier est vide.' });
  }

  const normalizedItems = cart.items.map((item) => ({
    productId: item.product,
    quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
    selectedAttributes: Array.isArray(item.selectedAttributes) ? item.selectedAttributes : []
  }));
  const productIds = normalizedItems.map((item) => item.productId);
  if (productIds.some((id) => !ensureObjectId(id))) {
    return res.status(400).json({ message: 'Produit invalide.' });
  }

  const [productDocs, verifiedProductIds] = await Promise.all([
    Product.find({ _id: { $in: productIds } }).populate(
      'user',
      'shopName name slug shopAddress city commune freeDeliveryEnabled freeDeliveryNote'
    ),
    getVerifiedProductIds()
  ]);
  const verifiedProductSet = toIdSet(verifiedProductIds);
  const productMap = new Map(productDocs.map((doc) => [doc._id.toString(), doc]));

  let orderItems;
  try {
    orderItems = normalizedItems.map((item) => {
      const product = productMap.get(item.productId.toString());
      if (!isPurchasableProduct(product, verifiedProductSet)) {
        throw Object.assign(new Error('Produit indisponible ou non approuvé.'), { statusCode: 400 });
      }
      const selectedAttributesValidation = validateSelectedAttributesForProduct({
        productAttributes: product.attributes,
        selectedAttributes: item.selectedAttributes
      });
      if (!selectedAttributesValidation.valid) {
        throw Object.assign(new Error(selectedAttributesValidation.message), { statusCode: 400 });
      }
      return buildOrderItemFromProduct(
        product,
        item.quantity,
        selectedAttributesValidation.selectedAttributes
      );
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    throw error;
  }

  const missingSellerItem = orderItems.find((item) => !resolveItemShopId(item));
  if (missingSellerItem) {
    return res.status(400).json({ message: 'Vendeur introuvable pour un produit.' });
  }

  const itemsBySeller = new Map();
  orderItems.forEach((item) => {
    const shopId = resolveItemShopId(item);
    if (!shopId) return;
    const shopKey = String(shopId);
    if (!itemsBySeller.has(shopKey)) {
      itemsBySeller.set(shopKey, []);
    }
    itemsBySeller.get(shopKey).push(item);
  });

  if (!itemsBySeller.size) {
    return res.status(400).json({ message: 'Aucun vendeur associé à la commande.' });
  }

  // Group buy price override — only applies if the buyer is a member of a
  // `filled` team for one of these products (see groupBuyService).
  if (groupBuyId) {
    await applyGroupBuyPricing({ orderItems, groupBuyId, userId });
  }

  // Re-derive any active bundle discount server-side from the cart's actual
  // contents — never trust a client-shown "bundle price" (see bundleService).
  await applyBundleDiscountsForSellers(orderItems);

  const hasPickupOnlyInCart = orderItems.some((item) =>
    isPickupOnlyProduct({
      deliveryAvailable: item?.snapshot?.deliveryAvailable,
      pickupAvailable: item?.snapshot?.pickupAvailable
    })
  );
  if (deliveryMode === 'DELIVERY' && hasPickupOnlyInCart) {
    return res.status(400).json({
      message:
        'Votre panier contient un produit disponible uniquement en retrait boutique. Passez en mode retrait.'
    });
  }

  // HDPoints redemption — single-seller carts only for now: splitting one
  // points redemption proportionally across several seller orders isn't
  // implemented yet, so a multi-seller cart simply ignores pointsToRedeem.
  const requestedPointsToRedeem = Math.max(0, Number(req.body?.pointsToRedeem || 0));
  let pointsRedemption = { pointsRedeemed: 0, xafValue: 0 };
  if (requestedPointsToRedeem > 0 && itemsBySeller.size === 1) {
    pointsRedemption = await redeemPointsForOrder({
      userId,
      requestedPoints: requestedPointsToRedeem,
      orderSubtotal: calculateOrderItemsSubtotal(orderItems)
    });
  }

  const normalizedPayments = Array.isArray(payments) ? payments : [];
  const paymentsBySeller = new Map();
  if (normalizedPayments.length) {
    for (const payment of normalizedPayments) {
      if (!ensureObjectId(payment?.sellerId)) {
        return res.status(400).json({ message: 'Vendeur invalide.' });
      }
      paymentsBySeller.set(String(payment.sellerId), {
        payerName: payment?.payerName?.trim() || '',
        transactionCode: normalizeTransactionCode(payment?.transactionCode),
        promoCode: payment?.promoCode?.trim() || ''
      });
    }
  }

  const fallbackPayer = payerName?.trim() || '';
  const fallbackTransaction = normalizeTransactionCode(transactionCode);
  const fallbackPromoCode = promoCode?.trim() || '';
  const usePaymentList = paymentsBySeller.size > 0;
  const shipping = await resolveCheckoutAddress({
    deliveryMode,
    shippingAddress,
    customer
  });
  const [fullPaymentPromotionEnabled, enableFullPaymentFreeDelivery] = await Promise.all([
    getRuntimeConfig('full_payment_promotion_enabled', { fallback: true }),
    getRuntimeConfig('enable_full_payment_free_delivery', { fallback: true })
  ]);
  const useFullPayment =
    !isSponsored &&
    requestedPaymentMode === 'FULL_PAYMENT' &&
    Boolean(fullPaymentPromotionEnabled) &&
    Boolean(enableFullPaymentFreeDelivery) &&
    String(rawDeliveryMode || '').trim().toUpperCase() !== 'INSTALLMENT';
  const sellerDocs = await User.find({ _id: { $in: Array.from(itemsBySeller.keys()) } })
    .select('_id freeDeliveryEnabled')
    .lean();
  const sellerMap = new Map(sellerDocs.map((seller) => [String(seller._id), seller]));

  // Sponsored checkouts capture no payment now — the designated payer pays on approval.
  if (!isSponsored) {
    if (!usePaymentList && itemsBySeller.size > 1) {
      return res
        .status(400)
        .json({ message: 'Veuillez renseigner le nom et le code de transaction pour chaque vendeur.' });
    }

    if (!usePaymentList && (!fallbackPayer || !fallbackTransaction)) {
      return res.status(400).json({ message: 'Veuillez renseigner le nom et le code de transaction.' });
    }

    if (usePaymentList) {
      const missingPayments = Array.from(itemsBySeller.keys()).filter((sellerId) => {
        const payment = paymentsBySeller.get(sellerId);
        return !payment || !payment.payerName || !payment.transactionCode;
      });
      if (missingPayments.length) {
        return res
          .status(400)
          .json({ message: 'Veuillez renseigner le nom et le code de transaction pour chaque vendeur.' });
      }
    }

    const transactionCodesForCheckout = usePaymentList
      ? Array.from(itemsBySeller.keys()).map(
          (sellerId) => normalizeTransactionCode(paymentsBySeller.get(sellerId)?.transactionCode)
        )
      : [normalizeTransactionCode(fallbackTransaction)];

    const hasInvalidTransactionCode = transactionCodesForCheckout.some((code) => !/^\d{10}$/.test(code));
    if (hasInvalidTransactionCode) {
      return res.status(400).json({ message: 'Le code de transaction doit contenir exactement 10 chiffres.' });
    }

    if (new Set(transactionCodesForCheckout).size !== transactionCodesForCheckout.length) {
      return res.status(409).json({ message: 'Chaque vendeur doit avoir un code transaction unique.' });
    }

    const usedTransactionCodes = await findUsedTransactionCodes(transactionCodesForCheckout);
    if (usedTransactionCodes.size > 0) {
      return res.status(409).json({ message: TRANSACTION_CODE_REUSED_MESSAGE });
    }
  }

  // Delete existing draft orders for this user when confirming
  if (!req.directCart) await Order.deleteMany({ customer: userId, isDraft: true });

  const consumedPromos = [];
  let orderPayloads = [];
  let createdOrders = [];

  try {
    // Generate unique delivery codes for each order
    orderPayloads = await Promise.all(
      Array.from(itemsBySeller.entries()).map(async ([sellerId, sellerItems]) => {
        const itemsSubtotal = calculateOrderItemsSubtotal(sellerItems);
        let discountedSubtotal = Number(itemsSubtotal || 0);
        const paymentInfo = usePaymentList
          ? paymentsBySeller.get(sellerId)
          : {
              payerName: fallbackPayer,
              transactionCode: fallbackTransaction,
              promoCode: fallbackPromoCode
            };
        const promoCodeValue = isSponsored ? '' : (paymentInfo?.promoCode?.trim() || '');
        let appliedPromoCode = null;

        if (promoCodeValue) {
          const promoResult = await consumeMarketplacePromoForOrder({
            code: promoCodeValue,
            boutiqueId: sellerId,
            clientId: userId,
            items: sellerItems
          });
          if (promoResult?.applied) {
            consumedPromos.push({ promoId: promoResult.promo?._id, clientId: userId });
            discountedSubtotal = Number(promoResult.pricing?.finalAmount || discountedSubtotal);
            appliedPromoCode = {
              code: promoResult.promo.code,
              boutiqueId: promoResult.promo.boutiqueId,
              appliesTo: promoResult.promo.appliesTo,
              productId: promoResult.promo.productId || null,
              discountType: promoResult.promo.discountType,
              discountValue: Number(promoResult.promo.discountValue || 0),
              discountAmount: Number(promoResult.pricing?.discountAmount || 0)
            };
          }
        }

        if (pointsRedemption.xafValue > 0) {
          discountedSubtotal = Math.max(0, discountedSubtotal - pointsRedemption.xafValue);
        }

        const discountTotal = Math.max(0, Number(itemsSubtotal || 0) - Number(discountedSubtotal || 0));
        const deliveryPricing = resolveDeliveryPricing({
          deliveryMode,
          commune: shipping.communeDoc,
          shop: sellerMap.get(String(sellerId)) || null,
          items: sellerItems.map((item) => ({
            deliveryAvailable: item?.snapshot?.deliveryAvailable,
            pickupAvailable: item?.snapshot?.pickupAvailable,
            deliveryFee: item?.snapshot?.deliveryFee,
            deliveryFeeEnabled: item?.snapshot?.deliveryFeeEnabled !== false
          }))
        });
        const deliveryFeeTotal =
          useFullPayment && Boolean(enableFullPaymentFreeDelivery)
            ? 0
            : Number(deliveryPricing.deliveryFeeTotal || 0);
        const totalAmount = Number((Number(discountedSubtotal || 0) + deliveryFeeTotal).toFixed(2));
        const paidAmount = isSponsored ? 0 : useFullPayment ? totalAmount : Math.round(Number(discountedSubtotal || 0) * 0.25);
        const remainingAmount = useFullPayment ? 0 : Math.max(0, totalAmount - paidAmount);
        const deliveryCode = await generateDeliveryCode();

        return {
          sellerId,
          items: sellerItems,
          customer: customer._id,
          countryId: cart.countryId || req.countryContext?.countryId,
          currency: cart.currency || req.countryContext?.currency?.code,
          createdBy: userId,
          deliveryAddress: shipping.deliveryAddress,
          deliveryCity: shipping.deliveryCity,
          shippingAddressSnapshot: shipping.snapshot,
          status: useFullPayment ? 'paid' : 'pending',
          paymentType: 'full',
          paymentMode: useFullPayment ? 'FULL_PAYMENT' : 'STANDARD',
          deliveryFeeWaived: useFullPayment,
          deliveryFeeLocked: useFullPayment,
          deliveryFeeWaiverReason: useFullPayment ? 'FULL_PAYMENT' : '',
          paymentStatus: isSponsored ? 'PENDING' : useFullPayment ? 'PAID_FULL' : 'PARTIAL',
          paymentCompletedAt: useFullPayment ? new Date() : null,
          checkoutPromotionApplied: Boolean(checkoutPromotionApplied) && useFullPayment,
          deliveryMode,
          deliveryFeeSource:
            useFullPayment && Boolean(enableFullPaymentFreeDelivery)
              ? 'FULL_PAYMENT_WAIVER'
              : deliveryPricing.deliveryFeeSource || DELIVERY_FEE_SOURCE.PRODUCT_FEE,
          deliveryFeeTotal,
          itemsSubtotal: Number(itemsSubtotal.toFixed(2)),
          discountTotal: Number(discountTotal.toFixed(2)),
          trackingNote: '',
          totalAmount,
          paidAmount,
          remainingAmount,
          paymentName: isSponsored ? '' : paymentInfo.payerName,
          paymentTransactionCode: isSponsored ? '' : paymentInfo.transactionCode,
          deliveryCode,
          appliedPromoCode,
          acquisition,
          sponsoredPayment: isSponsored
            ? {
                isSponsored: true,
                requestGroupId: sponsorRequestGroupId,
                requester: customer._id,
                payer: sponsorPayer._id,
                payerPhone: sponsorPayer.phone || requestedPayerPhone,
                message: String(sponsorship?.message || '').trim().slice(0, 280),
                status: 'pending',
                requestedAt: new Date(),
                expiresAt: sponsorExpiresAt
              }
            : undefined
        };
      })
    );

    createdOrders = await Order.create(
      orderPayloads.map(({ sellerId, ...payload }) => payload)
    );

    if (req.purchasedLines) await removePurchasedLines(userId, req.countryContext, req.purchasedLines);
    else if (!req.directCart) await Cart.updateOne({ _id: cart._id, user: userId }, { $set: { items: [] } });
  } catch (error) {
    if (consumedPromos.length) {
      await Promise.all(
        consumedPromos.map((entry) =>
          rollbackConsumedMarketplacePromo({ promoId: entry.promoId, clientId: entry.clientId })
        )
      );
    }
    if (pointsRedemption.pointsRedeemed > 0) {
      await awardPoints({
        userId,
        reason: 'redeem',
        amount: pointsRedemption.pointsRedeemed,
        note: 'Remboursement — la commande n’a pas pu être créée'
      }).catch(() => {});
    }
    if (error?.status) {
      return res.status(error.status).json({ message: error.message, reason: error.reason || undefined });
    }
    throw error;
  }

  const responseOrders = createdOrders.map(buildOrderResponse);

  // Sponsored checkout: notify the designated payer only; sellers stay unaware until payment.
  if (isSponsored) {
    const sponsoredTotal = createdOrders.reduce((sum, order) => sum + Number(order.totalAmount || 0), 0);
    res.status(201).json({
      sponsorship: {
        requestGroupId: sponsorRequestGroupId,
        status: 'pending',
        expiresAt: sponsorExpiresAt,
        orderCount: createdOrders.length,
        totalAmount: sponsoredTotal,
        payer: {
          id: sponsorPayer._id,
          name: sponsorPayer.name || sponsorPayer.shopName || 'Utilisateur'
        }
      },
      orders: responseOrders,
      count: responseOrders.length
    });
    void safeAsync(
      () =>
        createNotification({
          userId: sponsorPayer._id,
          actorId: userId,
          productId: orderPayloads[0]?.items?.[0]?.product || null,
          type: 'sponsorship_request',
          metadata: {
            requestGroupId: sponsorRequestGroupId,
            orderIds: createdOrders.map((order) => order._id),
            orderCount: createdOrders.length,
            totalAmount: sponsoredTotal,
            requesterId: String(userId),
            requesterName: customer.name || '',
            message: String(sponsorship?.message || '').trim(),
            expiresAt: sponsorExpiresAt
          }
        }),
      { label: 'sponsorship_request_notification' }
    );
    return;
  }

  if (responseOrders.length === 1) {
    res.status(201).json(responseOrders[0]);
  } else {
    res.status(201).json({ orders: responseOrders, count: responseOrders.length });
  }

  const affectedSellerIds = Array.from(
    new Set(orderPayloads.map((entry) => String(entry.sellerId || '')).filter(Boolean))
  );
  const checkoutNotifications = [
    ...createdOrders.map((order) => ({
      userId: customer._id,
      actorId: userId,
      type: 'order_created',
      metadata: {
        orderId: order._id,
        deliveryCity: order.deliveryCity,
        deliveryAddress: order.deliveryAddress,
        status: order.status,
        paymentMode: order.paymentMode,
        paymentStatus: order.paymentStatus,
        deliveryFeeWaived: Boolean(order.deliveryFeeWaived),
        deliveryFeeLocked: Boolean(order.deliveryFeeLocked)
      },
      allowSelf: true
    })),
    ...createdOrders
      .map((order, index) =>
        buildDeliveryDistanceWarningPayload({
          order,
          buyerId: customer._id,
          actorId: userId,
          productId: orderPayloads[index]?.items?.[0]?.product || null
        })
      )
      .filter(Boolean)
  ];

  if (useFullPayment) {
    checkoutNotifications.push(
      ...createdOrders.map((order) => ({
        userId: customer._id,
        actorId: userId,
        type: 'order_full_payment_waived',
        metadata: {
          orderId: order._id,
          totalAmount: Number(order.totalAmount || 0),
          deliveryFeeWaived: true,
          deliveryFeeLocked: true
        },
        allowSelf: true
      })),
      ...createdOrders.map((order, index) => ({
        userId: orderPayloads[index].sellerId,
        actorId: userId,
        type: 'order_full_payment_received',
        metadata: {
          orderId: order._id,
          totalAmount: Number(order.totalAmount || 0),
          deliveryFeeLocked: true
        }
      }))
    );
  }

  const fullPaymentAdminNotifications = useFullPayment
    ? createdOrders.map((order) => ({
        actorId: userId,
        type: 'order_full_payment_ready',
        metadata: {
          orderId: order._id,
          totalAmount: Number(order.totalAmount || 0),
          deliveryFeeWaived: true,
          deliveryFeeLocked: true,
          status: order.status
        }
      }))
    : [];
  const checkoutSmsMessages = createdOrders.map((order) => ({
    phone: customer.phone,
    message: buildOrderPendingMessage(order),
    context: `order_created:${order._id}`
  }));

  // Seller pushes must not depend on the optional side-effect worker. The order
  // is already committed, so dispatch the actionable alert immediately.
  createdOrders.forEach((order, index) => {
    const { sellerId, items } = orderPayloads[index];
    const itemCount = items.reduce((sum, item) => sum + Number(item.quantity || 1), 0);
    void safeAsync(
      () =>
        createNotification({
          userId: sellerId,
          actorId: userId,
          productId: items[0]?.product || null,
          type: 'order_received',
          priority: 'HIGH',
          pushEnabled: true,
          channels: ['IN_APP', 'PUSH'],
          deepLink: `/seller/orders/detail/${order._id}`,
          entityType: 'order',
          entityId: String(order._id),
          metadata: {
            orderId: order._id,
            itemCount,
            totalAmount: Number(order.totalAmount || 0),
            paymentMode: order.paymentMode,
            deliveryFeeWaived: Boolean(order.deliveryFeeWaived),
            deliveryFeeLocked: Boolean(order.deliveryFeeLocked),
            event: 'order_placed'
          }
        }),
      { label: 'checkout_notify_seller_immediately' }
    );
  });

  // Post-checkout side effects are best-effort and should never delay or fail the checkout response.
  void dispatchSideEffect(
    'checkout',
    {
      orderIds: createdOrders.map((order) => order._id),
      customerId: userId,
      sellerIds: affectedSellerIds,
      notifications: checkoutNotifications,
      smsMessages: checkoutSmsMessages,
      fullPaymentAdminNotifications
    },
    async () => {
    await safeAsync(
      async () => {
        const populated = await baseOrderQuery().find({
          _id: { $in: createdOrders.map((order) => order._id) }
        });
        await ensureOrderProductSlugs(populated);
      },
      { label: 'checkout_post_response_populate_and_slug_orders' }
    );

    await safeAsync(
      async () =>
        Promise.all(
          [
            ...createdOrders.map((order) => ({
              userId: customer._id,
              actorId: userId,
              type: 'order_created',
              metadata: {
                orderId: order._id,
                deliveryCity: order.deliveryCity,
                deliveryAddress: order.deliveryAddress,
                status: order.status,
                paymentMode: order.paymentMode,
                paymentStatus: order.paymentStatus,
                deliveryFeeWaived: Boolean(order.deliveryFeeWaived),
                deliveryFeeLocked: Boolean(order.deliveryFeeLocked)
              },
              allowSelf: true
            })),
            ...createdOrders
              .map((order, index) =>
                buildDeliveryDistanceWarningPayload({
                  order,
                  buyerId: customer._id,
                  actorId: userId,
                  productId: orderPayloads[index]?.items?.[0]?.product || null
                })
              )
              .filter(Boolean)
          ].map((payload) => createNotification(payload))
        ),
      { label: 'checkout_notify_customer' }
    );

    await safeAsync(
      async () =>
        Promise.all(
          createdOrders.map((order) =>
            sendOrderSms({
              phone: customer.phone,
              message: buildOrderPendingMessage(order),
              context: `order_created:${order._id}`
            })
          )
        ),
      { label: 'checkout_sms_customer' }
    );

    if (useFullPayment) {
      await safeAsync(
        async () =>
          Promise.all(
            createdOrders.map((order) =>
              createNotification({
                userId: customer._id,
                actorId: userId,
                type: 'order_full_payment_waived',
                metadata: {
                  orderId: order._id,
                  totalAmount: Number(order.totalAmount || 0),
                  deliveryFeeWaived: true,
                  deliveryFeeLocked: true
                },
                allowSelf: true
              })
            )
          ),
        { label: 'checkout_notify_full_payment_buyer' }
      );

      await safeAsync(
        async () =>
          Promise.all(
            createdOrders.map((order, index) =>
              createNotification({
                userId: orderPayloads[index].sellerId,
                actorId: userId,
                type: 'order_full_payment_received',
                metadata: {
                  orderId: order._id,
                  totalAmount: Number(order.totalAmount || 0),
                  deliveryFeeLocked: true
                }
              })
            )
          ),
        { label: 'checkout_notify_full_payment_seller' }
      );

      await safeAsync(
        async () => {
          const adminUsers = await User.find({ role: { $in: ['admin', 'manager', 'founder'] } })
            .select('_id')
            .lean();
          if (!adminUsers.length) return;
          await Promise.all(
            createdOrders.flatMap((order) =>
              adminUsers.map((adminUser) =>
                createNotification({
                  userId: adminUser._id,
                  actorId: userId,
                  type: 'order_full_payment_ready',
                  metadata: {
                    orderId: order._id,
                    totalAmount: Number(order.totalAmount || 0),
                    deliveryFeeWaived: true,
                    deliveryFeeLocked: true,
                    status: order.status
                  }
                })
              )
            )
          );
        },
        { label: 'checkout_notify_full_payment_admins' }
      );
    }

    await safeAsync(
      async () => invalidateUserCache(userId, ['orders', 'cart', 'notifications']),
      { label: 'checkout_invalidate_user_cache' }
    );
    await safeAsync(
      async () =>
        Promise.all(
          affectedSellerIds.map((sellerId) =>
            invalidateSellerCache(sellerId, ['orders', 'dashboard', 'analytics'])
          )
        ),
      { label: 'checkout_invalidate_seller_cache' }
    );
    await safeAsync(async () => invalidateAdminCache(['admin', 'dashboard']), {
      label: 'checkout_invalidate_admin_cache'
    });
    },
    { label: 'checkout_post_response_side_effects' }
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// "Ask a friend to pay" (sponsored payment) — payer resolution, response, inbox
// ─────────────────────────────────────────────────────────────────────────────

const MAX_SPONSOR_ATTEMPTS = 2;

// Resolve and vet a designated payer by phone. Returns the user document or
// throws { status, message, code }. Shared by checkout, resolve and retry flows.
const resolveEligibleSponsorPayer = async (phone, requesterId) => {
  const candidates = buildPhoneCandidates(String(phone || '').trim());
  const payer = await User.findOne({ phone: { $in: candidates } }).select(
    '_id name shopName phone isBlocked'
  );
  if (!payer) {
    throw Object.assign(new Error('Aucun utilisateur HDMarket ne correspond à ce numéro.'), {
      status: 404,
      code: 'sponsor_not_found'
    });
  }
  if (String(payer._id) === String(requesterId)) {
    throw Object.assign(new Error('Vous ne pouvez pas vous désigner vous-même.'), { status: 400 });
  }
  if (payer.isBlocked) {
    throw Object.assign(new Error('Ce compte ne peut pas régler de commande pour le moment.'), {
      status: 400
    });
  }
  return payer;
};

const computeSponsorExpiry = async (countryId) => {
  const ttlHours =
    Number(await getRuntimeConfig('pay_for_other_request_ttl_hours', { countryId, fallback: 48 })) || 48;
  return new Date(Date.now() + ttlHours * 60 * 60 * 1000);
};

// Revert a declined/expired order back to an actionable state before re-payment/retry.
const reviveSponsoredOrder = (order) => {
  if (order.status === 'cancelled') order.status = 'pending';
  order.cancelledAt = undefined;
  order.cancelledBy = undefined;
  order.cancellationReason = '';
};

// Capture payment across a sponsorship group's orders.
// Throws { status, message, code } on validation failure. Shared by the
// designated-payer accept flow and the requester "pay myself" flow.
const sponsorshipDeposit = (order) => Math.round(Math.max(0, Number(order.totalAmount || 0) - Number(order.deliveryFeeTotal || 0)) * 0.25);

const captureGroupPayment = async ({
  orders,
  payerUserId,
  paymentMode,
  paymentOption = 'deposit',
  payerName,
  transactionCode,
  sponsoredStatus
}) => {
  if (sponsoredStatus === 'accepted' && paymentOption !== 'full') throw Object.assign(new Error('Le proche doit régler la totalité de la commande, livraison comprise.'), { status: 400 });
  if (getPawaPayConfig().exclusiveMode && paymentMode !== 'pawapay') {
    throw Object.assign(
      new Error('Les paiements manuels sont désactivés. Utilisez PawaPay.'),
      { status: 403, code: 'PAWAPAY_ONLY' }
    );
  }
  const now = new Date();
  if (paymentMode === 'pawapay') {
    throw Object.assign(new Error('Utilisez la confirmation sécurisée PawaPay.'), { status: 403 });
  }
  // mobile money — payer supplies a transaction code (25% deposit or full payment,
  // per paymentOption); the seller verifies the code later.
  const name = String(payerName || '').trim();
  const code = normalizeTransactionCode(transactionCode);
  if (!name || !isTransactionCodeValid(code)) {
    throw Object.assign(new Error('Nom du payeur et code de transaction (10 chiffres) requis.'), {
      status: 400
    });
  }
  const reused = await findUsedTransactionCodes([code]);
  if (reused.size > 0) {
    throw Object.assign(new Error(TRANSACTION_CODE_REUSED_MESSAGE), { status: 409 });
  }
  for (const order of orders) {
    reviveSponsoredOrder(order);
    order.paymentName = name;
    order.paymentTransactionCode = code;
    order.paymentSource = 'mobile_money';
    if (paymentOption === 'full' || (paymentOption === 'goods' && !order.deliveryFeeTotal)) {
      order.status = 'paid';
      order.paymentStatus = 'PAID_FULL';
      order.paymentCompletedAt = now;
      order.paidAmount = Number(order.totalAmount || 0);
      order.remainingAmount = 0;
    } else {
      order.paymentStatus = 'PARTIAL';
      order.paidAmount = paymentOption === 'goods' ? Math.max(0, order.totalAmount - order.deliveryFeeTotal) : sponsorshipDeposit(order);
      order.remainingAmount = Math.max(0, Number(order.totalAmount || 0) - order.paidAmount);
    }
    order.sponsoredPayment.status = sponsoredStatus;
    order.sponsoredPayment.respondedAt = now;
    order.sponsoredPayment.paidBy = payerUserId;
  }
  await Promise.all(orders.map((order) => order.save()));
};

// Restriction check + payment capture + seller notifications, shared by the
// designated-payer accept flow and the requester pay-self flow. Writes the
// error response and returns null on failure; returns the payer on success.
const settleSponsorshipGroup = async (
  res,
  {
    orders,
    userId,
    paymentMode,
    paymentOption,
    payerName,
    transactionCode,
    sponsoredStatus,
    defaultPayerNameToSelf = false,
    pawaPayCheckout = null
  }
) => {
  const payer = await User.findById(userId).select('name shopName restrictions');
  if (isRestricted(payer, 'canOrder')) {
    res.status(403).json({ message: getRestrictionMessage('canOrder'), restrictionType: 'canOrder' });
    return null;
  }
  try {
    await captureGroupPayment({
      orders,
      payerUserId: userId,
      payerUser: payer,
      paymentMode,
      paymentOption,
      payerName: payerName || (defaultPayerNameToSelf ? payer?.name || payer?.shopName : ''),
      transactionCode,
      sponsoredStatus,
      pawaPayCheckout
    });
  } catch (error) {
    res.status(error.status || 400).json({ message: error.message, code: error.code });
    return null;
  }
  notifySellersSponsoredPaid(orders, userId);
  return payer;
};

// Notify each seller that a (now-paid) sponsored order is ready for them.
const notifySellersSponsoredPaid = (orders = [], actorId) => {
  for (const order of orders) {
    const sellerId = String(order.items?.[0]?.snapshot?.shopId || '');
    if (!sellerId || sellerId === 'unknown') continue;
    void safeAsync(
      () =>
        createNotification({
          userId: sellerId,
          actorId,
          type: 'order_received',
          metadata: {
            orderId: order._id,
            totalAmount: Number(order.totalAmount || 0),
            paymentMode: order.paymentMode,
            paymentSource: order.paymentSource,
            sponsored: true
          }
        }),
      { label: 'sponsor_seller_order_received' }
    );
  }
};

const summarizeSponsorshipGroup = (orders = []) => {
  const first = orders[0];
  const sp = first?.sponsoredPayment || {};
  return {
    requestGroupId: sp.requestGroupId || '',
    status: sp.status || 'pending',
    message: sp.message || '',
    attemptCount: Number(sp.attemptCount || 1),
    maxAttempts: MAX_SPONSOR_ATTEMPTS,
    canRetry: ['declined', 'expired'].includes(sp.status) && Number(sp.attemptCount || 1) < MAX_SPONSOR_ATTEMPTS,
    requestedAt: sp.requestedAt || first?.createdAt || null,
    respondedAt: sp.respondedAt || null,
    expiresAt: sp.expiresAt || null,
    orderCount: orders.length,
    totalAmount: orders.reduce((sum, order) => sum + Number(order.totalAmount || 0), 0),
    paidAmount: orders.reduce((sum, order) => sum + Number(order.paidAmount || 0), 0),
    remainingAmount: orders.reduce((sum, order) => sum + Math.max(0, Number(order.totalAmount || 0) - Number(order.paidAmount || 0)), 0),
    // Requested deposit for legacy manual payments, not an amount already paid.
    depositAmount: sponsorshipAmounts(orders, 'deposit').amount,
    productTitles: orders
      .flatMap((order) => (order.items || []).map((item) => item?.snapshot?.title).filter(Boolean))
      .slice(0, 3),
    requester: sp.requester
      ? { id: sp.requester._id || sp.requester, name: sp.requester.name || sp.requester.shopName || '' }
      : null,
    payer: sp.payer
      ? { id: sp.payer._id || sp.payer, name: sp.payer.name || sp.payer.shopName || '' }
      : null
  };
};

// Expire pending sponsorship requests whose TTL has elapsed and notify the requester.
// Runs on an interval from server.js; also invoked with a group filter when a payer
// responds to an already-expired request.
export const expireStaleSponsorships = async (filter = {}) => {
  const now = new Date();
  const staleFilter = {
    'sponsoredPayment.isSponsored': true,
    'sponsoredPayment.status': 'pending',
    'sponsoredPayment.expiresAt': { $lt: now },
    ...filter
  };
  const stale = await Order.find(staleFilter).select('_id sponsoredPayment customer').lean();
  if (!stale.length) return;
  const groups = new Map();
  for (const order of stale) {
    const gid = order.sponsoredPayment.requestGroupId;
    if (gid && !groups.has(gid)) groups.set(gid, order);
  }
  for (const order of groups.values()) {
    try {
      const expired = await changeSponsoredGroup(order.sponsoredPayment.requestGroupId, async (current, session) => {
        const eligible = current.filter(item => item.sponsoredPayment.status === 'pending' && item.sponsoredPayment.expiresAt < now);
        if (!eligible.length) return false;
        await Order.updateMany({ _id: { $in: eligible.map(item => item._id) } }, { $set: {
          'sponsoredPayment.status': 'expired', 'sponsoredPayment.respondedAt': now,
          status: 'cancelled', cancelledAt: now, cancellationReason: 'Demande de paiement par un proche expirée.'
        } }, { session });
        return true;
      });
      if (!expired) continue;
    } catch (error) {
      if (error.status === 409) continue;
      throw error;
    }
    void safeAsync(
      () =>
        createNotification({
          userId: order.customer,
          actorId: order.customer,
          allowSelf: true,
          type: 'sponsorship_expired',
          metadata: { requestGroupId: order.sponsoredPayment.requestGroupId }
        }),
      { label: 'sponsorship_expired_notification' }
    );
  }
};

// GET /orders/sponsor/resolve?phone= — confirm who a phone number belongs to.
export const resolveSponsorPayer = asyncHandler(async (req, res) => {
  const enabled = await getRuntimeConfig('enable_pay_for_other', {
    countryId: req.countryContext?.countryId || req.user?.selectedCountryId || req.user?.countryId, fallback: false
  });
  if (!enabled) return res.status(403).json({ message: 'Fonctionnalité désactivée.' });
  const phone = String(req.query?.phone || '').trim();
  if (!phone) return res.status(400).json({ found: false, message: 'Numéro requis.' });
  try {
    const user = await resolveEligibleSponsorPayer(phone, req.user?.id || req.user?._id);
    return res.json({ found: true, userId: user._id, name: user.name || user.shopName || 'Utilisateur' });
  } catch (error) {
    if (error?.status) return res.json({ found: false });
    throw error;
  }
});

// GET /orders/sponsor/incoming|sent — grouped requests where I am the payer|requester.
// Summaries only need the sponsorship block and totals, not the full populated orders.
const makeSponsorshipList = (roleField) =>
  asyncHandler(async (req, res) => {
    const userId = req.user?.id || req.user?._id;
    const orders = await Order.find({ 'sponsoredPayment.isSponsored': true, [roleField]: userId })
      .select('sponsoredPayment totalAmount deliveryFeeTotal paidAmount items.snapshot.title createdAt')
      .populate('sponsoredPayment.requester sponsoredPayment.payer', 'name shopName')
      .sort({ createdAt: -1 })
      .limit(120)
      .lean();
    const groups = new Map();
    for (const order of orders) {
      const gid = order.sponsoredPayment?.requestGroupId || String(order._id);
      if (!groups.has(gid)) groups.set(gid, []);
      groups.get(gid).push(order);
    }
    res.json({ requests: Array.from(groups.values()).map(summarizeSponsorshipGroup) });
  });

export const listIncomingSponsorships = makeSponsorshipList('sponsoredPayment.payer');
export const listSentSponsorships = makeSponsorshipList('sponsoredPayment.requester');

const cancelPendingSponsoredGroup = (groupId, userId, role, status, reason) =>
  changeSponsoredGroup(groupId, async (orders, session) => {
    if (!orders.length || orders.some(order => String(order.sponsoredPayment[role]) !== String(userId) || order.sponsoredPayment.status !== 'pending')) {
      throw Object.assign(new Error('Demande introuvable ou déjà traitée.'), { status: 404 });
    }
    const now = new Date();
    await Order.updateMany({ _id: { $in: orders.map(order => order._id) } }, { $set: {
      'sponsoredPayment.status': status, 'sponsoredPayment.respondedAt': now,
      status: 'cancelled', cancelledAt: now, cancelledBy: userId, cancellationReason: reason
    } }, { session });
    return orders;
  });

const finishSponsoredPayment = async (req, res, kind) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const groupId = String(req.params?.groupId || '');
    const result = await completeSponsoredCheckout({ checkout: req.pawaPayCheckout, groupId, kind, userId });
    if (result.changed) {
      notifySellersSponsoredPaid(result.orders, userId);
      if (kind === 'SPONSORSHIP_ACCEPT') {
        void safeAsync(() => createNotification({ userId: result.orders[0].customer, actorId: userId,
          type: 'sponsorship_accepted', metadata: { requestGroupId: groupId,
            totalAmount: result.orders.reduce((sum, order) => sum + order.totalAmount, 0),
            paidAmount: req.pawaPayCheckout.amount, paymentMode: 'pawapay' }
        }), { label: 'sponsorship_accepted_notification' });
      }
      for (const order of result.orders) {
        void safeAsync(() => recordEscrowAudit({ order, actor: userId, actorRole: 'buyer',
          action: 'ESCROW_FUNDED', fromStatus: 'WAITING_PAYMENT', toStatus: 'IN_ESCROW', amount: order.paidAmount,
          metadata: { checkoutId: req.pawaPayCheckout.checkoutId, sponsored: true }
        }), { label: 'sponsored_escrow_funded' });
      }
    }
    return res.json({ message: result.orders.some(order => order.remainingAmount > 0)
      ? 'Acompte confirmé. Le solde reste à régler à la livraison ou au retrait.' : 'Commande réglée. Merci !',
      requestGroupId: groupId, status: kind === 'SPONSORSHIP_ACCEPT' ? 'accepted' : 'self_paid' });
  } catch (error) {
    return res.status(error.status || 500).json({ message: error.message });
  }
};

// POST /orders/sponsor/:groupId/cancel — requester cancels a still-pending request.
export const cancelSponsorship = asyncHandler(async (req, res) => {
  const userId = req.user?.id || req.user?._id;
  const groupId = String(req.params?.groupId || '').trim();
  const orders = await cancelPendingSponsoredGroup(groupId, userId, 'requester', 'cancelled', 'Demande de paiement par un proche annulée.');
  const payerId = orders[0].sponsoredPayment?.payer;
  if (payerId) {
    void safeAsync(
      () =>
        createNotification({
          userId: payerId,
          actorId: userId,
          type: 'sponsorship_declined',
          metadata: { requestGroupId: groupId, cancelledByRequester: true }
        }),
      { label: 'sponsorship_cancel_notification' }
    );
  }
  res.json({ message: 'Demande annulée.', requestGroupId: groupId });
});

// POST /orders/sponsor/:groupId/respond — designated payer accepts (and pays) or declines.
export const respondSponsorship = asyncHandler(async (req, res) => {
  const userId = req.user?.id || req.user?._id;
  const groupId = String(req.params?.groupId || '').trim();
  const { action, paymentMode = 'mobile_money', paymentOption = 'full', payerName, transactionCode } = req.body || {};
  if (action === 'accept' && paymentMode === 'pawapay') {
    return finishSponsoredPayment(req, res, 'SPONSORSHIP_ACCEPT');
  }

  const groupFilter = {
    'sponsoredPayment.requestGroupId': groupId,
    'sponsoredPayment.payer': userId,
    'sponsoredPayment.status': 'pending'
  };
  const orders = await Order.find(groupFilter);
  if (!orders.length) {
    return res.status(404).json({ message: 'Demande introuvable ou déjà traitée.' });
  }
  if (orders[0].sponsoredPayment?.expiresAt && orders[0].sponsoredPayment.expiresAt < new Date()) {
    await expireStaleSponsorships({ 'sponsoredPayment.requestGroupId': groupId });
    return res.status(410).json({ message: 'Cette demande a expiré.' });
  }

  const requesterId = orders[0].sponsoredPayment?.requester;
  const now = new Date();

  if (action === 'decline') {
    await cancelPendingSponsoredGroup(groupId, userId, 'payer', 'declined', 'Paiement par un proche refusé.');
    void safeAsync(
      () =>
        createNotification({
          userId: requesterId,
          actorId: userId,
          type: 'sponsorship_declined',
          metadata: { requestGroupId: groupId }
        }),
      { label: 'sponsorship_declined_notification' }
    );
    return res.json({ message: 'Demande refusée.', requestGroupId: groupId, status: 'declined' });
  }

  // action === 'accept' — capture payment across the group.
  const payer = await settleSponsorshipGroup(res, {
    orders,
    userId,
    paymentMode,
    paymentOption,
    payerName,
    transactionCode,
    sponsoredStatus: 'accepted',
    pawaPayCheckout: req.pawaPayCheckout || null
  });
  if (!payer) return;

  // Notify the requester (sellers are notified by the settle helper).
  void safeAsync(
    () =>
      createNotification({
        userId: requesterId,
        actorId: userId,
        type: 'sponsorship_accepted',
        metadata: {
          requestGroupId: groupId,
          totalAmount: orders.reduce((sum, order) => sum + Number(order.totalAmount || 0), 0),
          payerName: payer?.name || payer?.shopName || '',
          paymentMode
        }
      }),
    { label: 'sponsorship_accepted_notification' }
  );

  res.json({ message: 'Commande réglée. Merci !', requestGroupId: groupId, status: 'accepted' });
});

// POST /orders/sponsor/:groupId/retry — requester re-sends a declined/expired request to a payer.
export const retrySponsorship = asyncHandler(async (req, res) => {
  const userId = req.user?.id || req.user?._id;
  const groupId = String(req.params?.groupId || '').trim();
  const { payerPhone, message } = req.body || {};

  const orders = await Order.find({
    'sponsoredPayment.requestGroupId': groupId,
    'sponsoredPayment.requester': userId,
    'sponsoredPayment.status': { $in: ['declined', 'expired'] }
  });
  if (!orders.length) {
    return res.status(404).json({ message: 'Demande introuvable ou non éligible à une nouvelle tentative.' });
  }
  const countryId = orders[0].countryId;
  const enabled = await getRuntimeConfig('enable_pay_for_other', { countryId, fallback: false });
  if (!enabled) return res.status(403).json({ message: 'Le paiement par un proche est désactivé.' });
  const attempts = Number(orders[0].sponsoredPayment?.attemptCount || 1);
  if (attempts >= MAX_SPONSOR_ATTEMPTS) {
    return res.status(400).json({ message: 'Nombre maximal de tentatives atteint.', code: 'max_attempts' });
  }

  const phone = String(payerPhone || '').trim();
  let payer;
  let expiresAt;
  try {
    [payer, expiresAt] = await Promise.all([
      resolveEligibleSponsorPayer(phone, userId),
      computeSponsorExpiry(countryId)
    ]);
  } catch (error) {
    if (error?.status) {
      return res.status(error.status).json({ message: error.message, code: error.code });
    }
    throw error;
  }

  const now = new Date();
  await changeSponsoredGroup(groupId, async (current, session) => {
  if (!current.length || current.some(order => String(order.sponsoredPayment.requester) !== String(userId) ||
    !['declined', 'expired'].includes(order.sponsoredPayment.status) || Number(order.sponsoredPayment.attemptCount || 1) !== attempts)) {
    throw Object.assign(new Error('Cette demande a déjà été modifiée. Actualisez la page.'), { status: 409 });
  }
  for (const order of current) {
    reviveSponsoredOrder(order);
    order.sponsoredPayment.status = 'pending';
    order.sponsoredPayment.payer = payer._id;
    order.sponsoredPayment.payerPhone = payer.phone || phone;
    order.sponsoredPayment.message = String(message || order.sponsoredPayment.message || '').trim().slice(0, 280);
    order.sponsoredPayment.requestedAt = now;
    order.sponsoredPayment.respondedAt = null;
    order.sponsoredPayment.expiresAt = expiresAt;
    order.sponsoredPayment.attemptCount = attempts + 1;
    order.sponsoredPayment.paidBy = null;
    order.sponsoredPayment.checkoutId = '';
    await order.save({ session });
  }
  });

  const total = orders.reduce((sum, order) => sum + Number(order.totalAmount || 0), 0);
  void safeAsync(
    () =>
      createNotification({
        userId: payer._id,
        actorId: userId,
        type: 'sponsorship_request',
        metadata: {
          requestGroupId: groupId,
          orderIds: orders.map((order) => order._id),
          orderCount: orders.length,
          totalAmount: total,
          requesterId: String(userId),
          message: String(message || '').trim(),
          expiresAt,
          retry: true
        }
      }),
    { label: 'sponsorship_retry_notification' }
  );

  res.json({
    message: 'Nouvelle demande envoyée.',
    requestGroupId: groupId,
    status: 'pending',
    attemptCount: attempts + 1,
    payer: { id: payer._id, name: payer.name || payer.shopName || 'Utilisateur' }
  });
});

// POST /orders/sponsor/:groupId/pay-self — requester pays a declined/expired order themselves.
export const paySelfSponsorship = asyncHandler(async (req, res) => {
  const userId = req.user?.id || req.user?._id;
  const groupId = String(req.params?.groupId || '').trim();
  const { paymentMode = 'mobile_money', paymentOption = 'deposit', payerName, transactionCode } = req.body || {};
  if (paymentMode === 'pawapay') return finishSponsoredPayment(req, res, 'SPONSORSHIP_PAY_SELF');

  const orders = await Order.find({
    'sponsoredPayment.requestGroupId': groupId,
    'sponsoredPayment.requester': userId,
    'sponsoredPayment.status': { $in: ['declined', 'expired'] }
  });
  if (!orders.length) {
    return res.status(404).json({ message: 'Commande introuvable ou déjà réglée.' });
  }
  const buyer = await settleSponsorshipGroup(res, {
    orders,
    userId,
    paymentMode,
    paymentOption,
    payerName,
    transactionCode,
    sponsoredStatus: 'self_paid',
    defaultPayerNameToSelf: true,
    pawaPayCheckout: req.pawaPayCheckout || null
  });
  if (!buyer) return;
  res.json({ message: 'Commande réglée.', requestGroupId: groupId, status: 'self_paid' });
});

// GET /admin/orders/pay-for-other-stats — platform statistics for the feature.
export const adminPayForOtherStats = asyncHandler(async (req, res) => {
  const byStatus = await Order.aggregate([
    { $match: { 'sponsoredPayment.isSponsored': true } },
    {
      $group: {
        _id: '$sponsoredPayment.requestGroupId',
        status: { $first: '$sponsoredPayment.status' },
        amount: { $sum: '$totalAmount' }
      }
    },
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 },
        amount: { $sum: '$amount' }
      }
    }
  ]);
  const stats = { pending: 0, accepted: 0, declined: 0, expired: 0, cancelled: 0 };
  let totalPaid = 0;
  let totalRequests = 0;
  for (const row of byStatus) {
    const key = row._id || 'pending';
    if (stats[key] !== undefined) stats[key] = row.count;
    totalRequests += row.count;
    if (key === 'accepted') totalPaid += Number(row.amount || 0);
  }
  const decided = stats.accepted + stats.declined + stats.expired + stats.cancelled;
  const acceptanceRate = decided > 0 ? Math.round((stats.accepted / decided) * 100) : 0;
  res.json({
    totalRequests,
    byStatus: stats,
    totalPaidOnBehalf: totalPaid,
    acceptanceRate
  });
});

export const adminListOrders = asyncHandler(async (req, res) => {
  const {
    status,
    statusGroup,
    countryId,
    search = '',
    page = 1,
    limit = 20,
    orderId: orderIdParam,
    city,
    shop,
    shopId,
    dateFrom,
    dateTo,
    deliveryMode,
    paymentType,
    delayed,
    priority
  } = req.query || {};

  const filter = await buildAdvancedAdminOrderFilter({
    status,
    statusGroup,
    countryId,
    search,
    orderId: orderIdParam,
    city,
    shop,
    shopId,
    dateFrom,
    dateTo,
    deliveryMode,
    paymentType,
    delayed,
    priority
  }, req.user);

  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.max(1, Math.min(Number(limit) || 20, 100));
  const skip = (pageNumber - 1) * pageSize;

  const [orders, total] = await Promise.all([
    baseOrderQuery()
      .find(filter)
      .sort(statusGroup === 'incidents' ? { delayDays: -1, createdAt: -1, _id: -1 } : { createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(pageSize),
    Order.countDocuments(filter)
  ]);
  await ensureOrderProductSlugs(orders);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  res.json({
    items: orders.map(buildOrderResponse),
    total,
    page: pageNumber,
    pageSize,
    totalPages
  });
});

export const adminUpdateOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findById(id);
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }

  const { status, deliveryAddress, deliveryCity, trackingNote, deliveryGuyId, cancellationReason } = req.body;
  if (status && status !== order.status && ['cancelled', 'completed', 'dispute_opened', 'confirmed_by_client', 'picked_up_confirmed', 'delivered'].includes(order.status)) {
    return res.status(409).json({ message: 'Une commande clôturée ou en litige ne peut pas être rouverte ici.' });
  }
  if ((deliveryAddress && deliveryAddress !== order.deliveryAddress) || (deliveryCity && deliveryCity !== order.deliveryCity)) {
    return res.status(409).json({ message: 'Utilisez le changement d’adresse avec validation de la destination et des frais.' });
  }
  if (status === 'cancelled') {
    const cancelled = await cancelOrderSafely({ orderId: id, actorId: req.user.id || req.user._id, reason: cancellationReason });
    await finishInstallmentCancellation(cancelled, req.user.id || req.user._id, 'admin');
    return res.json(buildOrderResponse(await baseOrderQuery().findById(id)));
  }
  const previousStatus = order.status;
  let notifyPending = false;
  let notifyConfirmed = false;
  let notifyReadyForDelivery = false;
  let notifyReadyForPickup = false;
  let notifyDelivering = false;
  let notifyDelivered = false;
  let notifyPickupConfirmed = false;
  let notifyCancelled = false;
  let deliveredTimestampAdded = false;

  if (status) {
    const statusChangedAt = new Date();
    if (!ORDER_STATUS.includes(status)) {
      return res.status(400).json({ message: 'Statut invalide.' });
    }
    // Prevent cancelling already delivered orders
    if (
      status === 'cancelled' &&
      (order.status === 'delivery_proof_submitted' || isOrderFulfilmentFinal(order))
    ) {
      return res.status(400).json({ message: 'Impossible d\'annuler une commande déjà livrée.' });
    }
    if (status === 'delivered' && order.deliveryMode !== 'PICKUP' && !hasValidDeliveryEvidence(order)) {
      return res.status(400).json({
        message:
          'Impossible de marquer livrée sans preuve complète (photo + signature + date de livraison).'
      });
    }
    if (
      status === 'picked_up_confirmed' &&
      order.deliveryMode === 'PICKUP' &&
      (!hasValidDeliveryEvidence(order) || !hasMinimumDeliveryProofImages(order, 3))
    ) {
      return res.status(400).json({
        message: 'Retrait impossible sans preuve complète (signature + au moins 3 photos).'
      });
    }
    if (order.status !== status) {
      order.status = status;
      notifyPending = status === 'pending';
      notifyConfirmed = status === 'confirmed';
      notifyReadyForDelivery = status === 'ready_for_delivery';
      notifyReadyForPickup = status === 'ready_for_pickup';
      notifyDelivering = status === 'delivering' || status === 'out_for_delivery';
      notifyDelivered = status === 'delivered';
      notifyPickupConfirmed = status === 'picked_up_confirmed';
      notifyCancelled = status === 'cancelled';
    }
    if (['confirmed', 'ready_for_delivery'].includes(status) && !order.confirmedAt) {
      order.confirmedAt = statusChangedAt;
    }
    if (status === 'ready_for_pickup' && !order.readyForPickupAt) {
      order.readyForPickupAt = statusChangedAt;
    }
    if ((status === 'delivering' || status === 'out_for_delivery') && !order.outForDeliveryAt) {
      order.outForDeliveryAt = statusChangedAt;
    }
    if ((status === 'delivering' || status === 'out_for_delivery') && !order.shippedAt) {
      order.shippedAt = statusChangedAt;
    }
    if (status === 'delivery_proof_submitted' && !order.deliverySubmittedAt) {
      order.deliverySubmittedAt = statusChangedAt;
    }
    if (status === 'delivered' && !order.deliveredAt) {
      order.deliveredAt = order.deliveryDate || statusChangedAt;
      notifyDelivered = true;
      deliveredTimestampAdded = true;
    }
    if (status === 'picked_up_confirmed' && !order.deliveredAt) {
      order.deliveredAt = statusChangedAt;
      notifyDelivered = true;
      deliveredTimestampAdded = true;
    }
    if (status === 'confirmed_by_client' && !order.clientDeliveryConfirmedAt) {
      order.clientDeliveryConfirmedAt = statusChangedAt;
    }
    if (status === 'completed' && !order.completedAt) {
      order.completedAt = statusChangedAt;
    }
    if (status === 'cancelled' && !order.cancelledAt) {
      order.cancelledAt = statusChangedAt;
      order.cancelledBy = req.user.id;
      if (cancellationReason && typeof cancellationReason === 'string') {
        order.cancellationReason = cancellationReason.trim();
      }
    }
  }

  if (typeof deliveryAddress !== 'undefined') {
    order.deliveryAddress = deliveryAddress.trim();
  }
  if (typeof deliveryCity !== 'undefined') {
    order.deliveryCity = deliveryCity;
  }
  if (typeof trackingNote !== 'undefined') {
    order.trackingNote = trackingNote.toString();
  }

  if (typeof deliveryGuyId !== 'undefined') {
    if (!deliveryGuyId) {
      order.deliveryGuy = undefined;
    } else if (!ensureObjectId(deliveryGuyId)) {
      return res.status(400).json({ message: 'Livreur invalide.' });
    } else {
      const deliveryGuy = await DeliveryGuy.findById(deliveryGuyId).select('_id');
      if (!deliveryGuy) {
        return res.status(404).json({ message: 'Livreur introuvable.' });
      }
      order.deliveryGuy = deliveryGuy._id;
    }
  }

  await order.save();
  if (['delivered', 'picked_up_confirmed'].includes(String(status || ''))) {
    await startEscrowBuyerConfirmation({
      order,
      actor: req.user.id,
      actorRole: 'admin',
      audit: requestAuditContext(req)
    });
  }

  await syncReviewReminderForOrderLifecycle(order);
  if (status && previousStatus !== order.status) {
    emitOrderLifecycleUpdate({
      order,
      updatedBy: req.user.id,
      updatedAt: order.updatedAt || new Date()
    });
  }
  const baseMetadata = {
    orderId: order._id,
    deliveryAddress: order.deliveryAddress,
    deliveryCity: order.deliveryCity
  };

  if (notifyPending && previousStatus !== 'pending') {
    await createNotification({
      userId: order.customer,
      actorId: req.user.id,
      type: 'order_created',
      metadata: {
        ...baseMetadata,
        status: 'pending'
      },
      allowSelf: true
    });
  }
  if (notifyConfirmed && previousStatus !== 'confirmed') {
    // Update product salesCount when order is confirmed
    if (Array.isArray(order.items)) {
      for (const item of order.items) {
        if (item.product) {
          const salesCount = await calculateProductSalesCount(item.product);
          await Product.updateOne(
            { _id: item.product },
            { $set: { salesCount } }
          );
        }
      }
    }

    await createNotification({
      userId: order.customer,
      actorId: req.user.id,
      type: 'order_confirmed',
      metadata: {
        ...baseMetadata,
        status: 'confirmed'
      },
      allowSelf: true
    });
  }
  if (notifyReadyForDelivery && previousStatus !== 'ready_for_delivery') {
    await createNotification({
      userId: order.customer,
      actorId: req.user.id,
      type: 'order_ready_for_delivery',
      metadata: {
        ...baseMetadata,
        status: 'ready_for_delivery'
      },
      allowSelf: true
    });
  }
  if (notifyReadyForPickup && previousStatus !== 'ready_for_pickup') {
    await createNotification({
      userId: order.customer,
      actorId: req.user.id,
      type: 'order_ready_for_pickup',
      metadata: {
        ...baseMetadata,
        status: 'ready_for_pickup',
        deliveryAddress: order.deliveryAddress,
        deliveryCity: order.deliveryCity
      },
      allowSelf: true
    });
  }
  if (notifyDelivering && previousStatus !== 'delivering') {
    await createNotification({
      userId: order.customer,
      actorId: req.user.id,
      type: 'order_delivering',
      metadata: {
        ...baseMetadata,
        status: 'delivering'
      },
      allowSelf: true
    });
  }
  if (notifyDelivered && (previousStatus !== 'delivered' || deliveredTimestampAdded)) {
    await createNotification({
      userId: order.customer,
      actorId: req.user.id,
      type: 'order_delivered',
      metadata: {
        ...baseMetadata,
        status: 'delivered',
        deliveredAt: order.deliveredAt
      },
      allowSelf: true
    });
  }

  if (notifyPickupConfirmed && previousStatus !== 'picked_up_confirmed') {
    await createNotification({
      userId: order.customer,
      actorId: req.user.id,
      type: 'order_picked_up',
      metadata: {
        ...baseMetadata,
        status: 'picked_up_confirmed'
      },
      allowSelf: true
    });
  }

  if (notifyDelivering && isTwilioMessagingConfigured()) {
    const customer = await User.findById(order.customer).select('phone');
    await sendOrderSms({
      phone: customer?.phone,
      message: buildOrderDeliveringMessage(order),
      context: `order_delivering:${order._id}`
    });
  }

  if (notifyCancelled && previousStatus !== 'cancelled') {
    await createNotification({
      userId: order.customer,
      actorId: req.user.id,
      type: 'order_cancelled',
      metadata: {
        orderId: order._id,
        deliveryAddress: order.deliveryAddress,
        deliveryCity: order.deliveryCity,
        status: 'cancelled',
        cancelledBy: 'admin',
        reason: order.cancellationReason
      },
      allowSelf: true
    });

    // Update product salesCount when order is cancelled (decrease count)
    if (Array.isArray(order.items)) {
      for (const item of order.items) {
        if (item.product) {
          const salesCount = await calculateProductSalesCount(item.product);
          await Product.updateOne(
            { _id: item.product },
            { $set: { salesCount } }
          );
        }
      }
    }

    // Send SMS if configured
    if (isTwilioMessagingConfigured()) {
      const customer = await User.findById(order.customer).select('phone');
      if (customer?.phone) {
        const itemsSummary = buildSmsItemsSummary(order.items);
        const total = formatSmsAmount(order.totalAmount);
        const reasonText = order.cancellationReason ? ` Raison: ${order.cancellationReason}` : '';
        const orderId = order._id ? String(order._id).slice(-6) : '';
      const message = `HDMarket : Votre commande ${orderId} a été annulée.${reasonText} ${itemsSummary ? `| ${itemsSummary}` : ''} | Total: ${total} FCFA`;
        await sendOrderSms({
          phone: customer.phone,
          message,
          context: `order_cancelled:${order._id}`
        });
      }
    }
  }

  const populated = await baseOrderQuery().findById(order._id);
  await ensureOrderProductSlugs([populated]);
  await invalidateOrderCachesForMutation({
    customerId: order.customer,
    sellerIds: (order.items || []).map((item) => resolveItemShopId(item))
  });
  res.json(buildOrderResponse(populated));
});

export const adminSendOrderReminder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findById(id).lean();
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }
  if (['delivery_proof_submitted', 'delivered', 'confirmed_by_client', 'completed', 'picked_up_confirmed'].includes(order.status)) {
    return res.status(400).json({ message: 'Commande déjà livrée.' });
  }

  const items = Array.isArray(order.items) ? order.items : [];
  const sellerIds = new Set();
  items.forEach((item) => {
    const shopId = item?.snapshot?.shopId;
    if (shopId) sellerIds.add(String(shopId));
  });

  if (!sellerIds.size) {
    return res.status(400).json({ message: 'Aucun vendeur associé à cette commande.' });
  }

  await Promise.all(
    Array.from(sellerIds).map((sellerId) =>
      createNotification({
        userId: sellerId,
        actorId: req.user.id,
        type: 'order_reminder',
        metadata: {
          orderId: order._id,
          status: order.status,
          deliveryCity: order.deliveryCity,
          deliveryAddress: order.deliveryAddress
        }
      })
    )
  );

  res.json({ message: 'Rappel envoyé aux vendeurs.' });
});

export const adminDeleteOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findById(id);
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }

  await OrderMessage.deleteMany({ order: order._id });

  const productIds = (order.items || [])
    .map((item) => item?.product)
    .filter(Boolean);

  await Order.findByIdAndDelete(id);

  for (const productId of productIds) {
    const salesCount = await calculateProductSalesCount(productId);
    await Product.updateOne({ _id: productId }, { $set: { salesCount } });
  }

  await invalidateOrderCachesForMutation({
    customerId: order.customer,
    sellerIds: (order.items || []).map((item) => resolveItemShopId(item))
  });
  res.json({ message: 'Commande supprimée.' });
});

export const adminOrderStats = asyncHandler(async (req, res) => {
  const matchStage = await buildAdvancedAdminOrderFilter(req.query || {}, req.user);
  const pipeline = Object.keys(matchStage).length ? [{ $match: matchStage }] : [];

  const [statusAgg, recentAgg, queueAgg] = await Promise.all([
    Order.aggregate([
      ...pipeline,
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]),
    Order.aggregate([
      ...pipeline,
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } },
      { $limit: 12 }
    ]),
    Order.aggregate([
      ...pipeline,
      { $facet: buildAdminOrderQueueFacets() }
    ])
  ]);

  const statusCounts = ORDER_STATUS.reduce(
    (acc, key) => ({
      ...acc,
      [key]: statusAgg.find((item) => item._id === key)?.count || 0
    }),
    {}
  );

  const timeline = recentAgg.map((item) => {
    const [year, month] = item._id.split('-');
    const date = new Date(Number(year), Number(month) - 1, 1);
    return {
      label: date.toLocaleString('fr-FR', { month: 'short', year: 'numeric' }),
      count: item.count
    };
  });

  res.json({
    statusCounts,
    queueCounts: readAdminOrderQueueCounts(queueAgg[0]),
    total: statusAgg.reduce((sum, item) => sum + item.count, 0),
    timeline
  });
});

export const adminSearchCustomers = asyncHandler(async (req, res) => {
  const { search = '' } = req.query;
  const query = {};
  if (search.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    query.$or = [{ name: regex }, { email: regex }, { phone: regex }];
  }
  const users = await User.find(query)
    .sort({ createdAt: -1 })
    .limit(20)
    .select('name email phone address city accountType');
  res.json(users);
});

export const adminSearchProducts = asyncHandler(async (req, res) => {
  const { search = '' } = req.query;
  const filter = { status: 'approved' };
  if (search.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    filter.$or = [{ title: regex }, { description: regex }];
  }
  const products = await Product.find(filter)
    .sort({ createdAt: -1 })
    .limit(20)
    .select('title price images user status slug')
    .populate('user', 'shopName name slug shopAddress city commune');
  res.json(products);
});

export const userDailyRecap = asyncHandler(async (req, res) => {
  const start = new Date(String(req.query.start || ''));
  const end = new Date(String(req.query.end || ''));
  const hours = (end - start) / 3600000;
  if (!(hours >= 23 && hours <= 25)) return res.status(400).json({ message: 'Période invalide.' });
  const scope = { customer: req.user._id || req.user.id, isDraft: false };
  const period = { $gte: start, $lt: end };
  const [placed, delivered, latest] = await Promise.all([
    Order.countDocuments({ ...scope, createdAt: period }),
    Order.countDocuments({ ...scope, deliveredAt: period }),
    Order.findOne({ ...scope, createdAt: period }).sort({ createdAt: -1, _id: -1 })
      .select('items.snapshot.title createdAt').lean()
  ]);
  res.json({ placed, delivered, latest: latest && {
    id: latest._id, title: latest.items?.[0]?.snapshot?.title || 'Commande'
  } });
});

export const userListOrders = asyncHandler(async (req, res) => {
  const userId = req.user?.id || req.user?._id;
  const { status, statusGroup, search = '', page = 1, limit = 6, cursor = '', cursorMode = '' } = req.query || {};

  const filter = userId ? { customer: userId, isDraft: false } : { customer: null, isDraft: false };
  applyOrderStatusFilter(filter, { status, statusGroup, role: 'buyer' });

  // Add search functionality for product names
  if (search.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    filter.$or = [
      { 'items.snapshot.title': regex }, // Recherche par nom de produit
      { 'items.snapshot.shopName': regex }, // Recherche par nom de boutique
      { deliveryAddress: regex }, // Recherche par adresse
      { deliveryCode: regex } // Recherche par code de livraison
    ];
  }

  const pageNumber = Math.max(1, Number(page) || 1);
  const requestedLimit = Number(limit) || 6;
  const pageSize = Math.max(1, requestedLimit > 24 ? Math.min(requestedLimit, 500) : Math.min(requestedLimit, 24));
  const skip = (pageNumber - 1) * pageSize;
  const useCursor = Boolean(cursor) || String(cursorMode || '').trim() === '1';
  applyCreatedAtCursor(filter, cursor);

  const [orders, total] = await Promise.all([
    baseOrderQuery()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(useCursor ? 0 : skip)
      .limit(pageSize + (useCursor ? 1 : 0)),
    useCursor ? Promise.resolve(null) : Order.countDocuments(filter)
  ]);
  const hasMore = useCursor && orders.length > pageSize;
  const pageOrders = hasMore ? orders.slice(0, pageSize) : orders;
  await ensureOrderProductSlugs(orders);

  const totalPages = useCursor ? null : Math.max(1, Math.ceil(total / pageSize));
  const nextCursor =
    pageOrders.length && (useCursor ? hasMore : pageNumber < totalPages)
      ? encodeListCursor(pageOrders[pageOrders.length - 1])
      : '';

  res.json({
    items: pageOrders.map(buildOrderResponse),
    total: useCursor ? undefined : total,
    page: pageNumber,
    pageSize,
    totalPages,
    nextCursor,
    hasMore: Boolean(nextCursor)
  });
});

export const userOrdersSummary = asyncHandler(async (req, res) => {
  const userId = req.user?.id || req.user?._id;
  const buyerMatchIds = userId && ensureObjectId(userId) ? [String(userId), new mongoose.Types.ObjectId(userId)] : [String(userId || '')];
  const baseFilter = userId ? { customer: { $in: buyerMatchIds } } : { customer: null };
  const summary = await buildOrderSummary({ baseFilter, role: 'buyer' });
  res.json(summary);
});

// Get single order (buyer)
export const getUserOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user?.id || req.user?._id;
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  // First try: user is the customer
  let order = await baseOrderQuery().findOne({ _id: id, customer: userId, isDraft: false });

  // Fallback: user is a seller of items in this order (e.g., shop user routed to buyer link)
  if (!order) {
    order = await baseOrderQuery().findOne({
      _id: id,
      'items.snapshot.shopId': userId,
      isDraft: false
    });
  }

  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }
  if (order.paymentType === 'installment') {
    await refreshInstallmentOrder(order._id);
    order = await baseOrderQuery().findById(order._id);
  }
  await ensureOrderProductSlugs([order]);

  // If user is not the customer, filter items to only show their shop's items
  const userIdStr = String(userId);
  const isCustomer = String(order.customer?._id || order.customer) === userIdStr;
  if (!isCustomer) {
    const filteredItems = filterOrderItemsForSeller(order, userId);
    if (!filteredItems.length) {
      return res.status(404).json({ message: 'Commande introuvable.' });
    }
    const response = buildOrderResponse(order);
    response.items = filteredItems.map((item) => {
      const normalized = item.toObject ? item.toObject() : item;
      return { ...normalized, snapshot: normalized.snapshot || {} };
    });
    return res.json(response);
  }

  res.json(buildOrderResponse(order));
});

// Save draft order
export const saveDraftOrder = asyncHandler(async (req, res) => {
  const { payments } = req.body;
  const userId = req.user?.id || req.user?._id;

  const customer = await User.findById(userId).select('name email phone address city restrictions');
  if (!customer) {
    return res.status(404).json({ message: 'Client introuvable.' });
  }
  if (isRestricted(customer, 'canOrder')) {
    return res.status(403).json({
      message: getRestrictionMessage('canOrder'),
      restrictionType: 'canOrder'
    });
  }

  const cart = await Cart.findOne({ user: userId }).lean();
  if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
    return res.status(400).json({ message: 'Votre panier est vide.' });
  }

  const normalizedItems = cart.items.map((item) => ({
    productId: item.product,
    quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
    selectedAttributes: Array.isArray(item.selectedAttributes) ? item.selectedAttributes : []
  }));
  const productIds = normalizedItems.map((item) => item.productId);
  if (productIds.some((id) => !ensureObjectId(id))) {
    return res.status(400).json({ message: 'Produit invalide.' });
  }

  const [productDocs, verifiedProductIds] = await Promise.all([
    Product.find({ _id: { $in: productIds } }).populate(
      'user',
      'shopName name slug shopAddress city commune'
    ),
    getVerifiedProductIds()
  ]);
  const verifiedProductSet = toIdSet(verifiedProductIds);
  const productMap = new Map(productDocs.map((doc) => [doc._id.toString(), doc]));

  let orderItems;
  try {
    orderItems = normalizedItems.map((item) => {
      const product = productMap.get(item.productId.toString());
      if (!isPurchasableProduct(product, verifiedProductSet)) {
        throw Object.assign(new Error('Produit indisponible ou non approuvé.'), { statusCode: 400 });
      }
      const selectedAttributesValidation = validateSelectedAttributesForProduct({
        productAttributes: product.attributes,
        selectedAttributes: item.selectedAttributes
      });
      if (!selectedAttributesValidation.valid) {
        throw Object.assign(new Error(selectedAttributesValidation.message), { statusCode: 400 });
      }
      return buildOrderItemFromProduct(
        product,
        item.quantity,
        selectedAttributesValidation.selectedAttributes
      );
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    throw error;
  }

  const itemsBySeller = new Map();
  orderItems.forEach((item) => {
    const shopId = resolveItemShopId(item);
    if (!shopId) return;
    const shopKey = String(shopId);
    if (!itemsBySeller.has(shopKey)) {
      itemsBySeller.set(shopKey, []);
    }
    itemsBySeller.get(shopKey).push(item);
  });

  if (!itemsBySeller.size) {
    return res.status(400).json({ message: 'Aucun vendeur associé à la commande.' });
  }

  // Prepare draft payments
  const normalizedPayments = Array.isArray(payments) ? payments : [];
  const draftPayments = normalizedPayments.map((payment) => ({
    sellerId: payment?.sellerId || null,
    payerName: payment?.payerName?.trim() || '',
    transactionCode: normalizeTransactionCode(payment?.transactionCode),
    promoCode: payment?.promoCode?.trim()?.toUpperCase() || ''
  }));

  // Delete existing draft orders for this user
  await Order.deleteMany({ customer: userId, isDraft: true });

  // Create draft orders (one per seller)
  const draftOrderPayloads = Array.from(itemsBySeller.entries()).map(([sellerId, sellerItems]) => {
    const totalAmount = calculateOrderItemsSubtotal(sellerItems);
    const paidAmount = Math.round(totalAmount * 0.25);
    const remainingAmount = Math.max(0, totalAmount - paidAmount);

    return {
      items: sellerItems,
      customer: customer._id,
      createdBy: userId,
      deliveryAddress: customer.address || '',
      deliveryCity: customer.city || 'Brazzaville',
      trackingNote: '',
      totalAmount,
      paidAmount,
      remainingAmount,
      status: 'pending',
      isDraft: true,
      draftPayments: draftPayments.filter((p) => String(p.sellerId) === sellerId)
    };
  });

  const createdDrafts = await Order.insertMany(draftOrderPayloads);
  const populated = await baseOrderQuery().find({
    _id: { $in: createdDrafts.map((order) => order._id) }
  });
  await ensureOrderProductSlugs(populated);

  res.status(201).json({
    items: populated.map(buildOrderResponse),
    message: 'Commande enregistrée comme brouillon.'
  });
});

// Get draft orders
export const getDraftOrders = asyncHandler(async (req, res) => {
  const userId = req.user?.id || req.user?._id;

  const orders = await baseOrderQuery()
    .find({ customer: userId, isDraft: true })
    .sort({ createdAt: -1 });

  await ensureOrderProductSlugs(orders);

  res.json({
    items: orders.map(buildOrderResponse),
    total: orders.length
  });
});

// Delete draft order
export const deleteDraftOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user?.id || req.user?._id;

  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findOne({ _id: id, customer: userId, isDraft: true });
  if (!order) {
    return res.status(404).json({ message: 'Brouillon introuvable.' });
  }

  await Order.deleteOne({ _id: id });
  res.json({ message: 'Brouillon supprimé avec succès.' });
});

/**
 * Create an inquiry order (Alibaba-style: start a conversation about a product)
 * Creates a draft order with one item so buyer can message the seller with product context.
 */
export const createInquiryOrder = asyncHandler(async (req, res) => {
  const { productId } = req.body;
  const userId = req.user?.id || req.user?._id;

  if (!ensureObjectId(productId)) {
    return res.status(400).json({ message: 'Produit invalide.' });
  }

  const product = await Product.findById(productId).populate('user', 'shopName name slug _id shopAddress city commune');
  const verifiedProductSet = toIdSet(await getVerifiedProductIds());
  if (!isPurchasableProduct(product, verifiedProductSet)) {
    return res.status(404).json({ message: 'Produit introuvable ou non disponible.' });
  }

  const sellerId = product.user?._id || product.user?.id;
  if (!sellerId) {
    return res.status(400).json({ message: 'Vendeur introuvable pour ce produit.' });
  }

  if (String(sellerId) === String(userId)) {
    return res.status(400).json({ message: 'Vous ne pouvez pas ouvrir une conversation avec vous-même.' });
  }

  const customer = await User.findById(userId).select('name email phone address city');
  if (!customer) {
    return res.status(404).json({ message: 'Client introuvable.' });
  }

  const existingInquiry = await Order.findOne({
    customer: userId,
    isDraft: true,
    isInquiry: true,
    'items.snapshot.shopId': sellerId,
    'items.product': productId
  }).lean();

  if (existingInquiry) {
    const populated = await baseOrderQuery().findById(existingInquiry._id);
    await ensureOrderProductSlugs([populated]);
    return res.status(200).json(buildOrderResponse(populated));
  }

  const orderItem = buildOrderItemFromProduct(product, 1);

  const order = await Order.create({
    items: [orderItem],
    customer: userId,
    createdBy: userId,
    deliveryAddress: customer.address?.trim() || 'À préciser',
    deliveryCity: customer.city || 'Brazzaville',
    status: 'pending',
    totalAmount: 0,
    paidAmount: 0,
    remainingAmount: 0,
    isDraft: true,
    isInquiry: true
  });

  const populated = await baseOrderQuery().findById(order._id);
  await ensureOrderProductSlugs([populated]);
  res.status(201).json(buildOrderResponse(populated));
});

export const userUpdateOrderStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user?.id || req.user?._id;

  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findOne({ _id: id, customer: userId });
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }
  // Sponsored requests must cancel through the group transaction, which also
  // protects an in-flight payment and the other shops in the same request.
  if (order.sponsoredPayment?.isSponsored && order.sponsoredPayment.status === 'pending') {
    return res.status(409).json({ message: 'Gérez cette annulation depuis « Paiement par un proche ».',
      code: 'SPONSORSHIP_GROUP_REQUIRED' });
  }

  const { status } = req.body;
  const previousStatus = order.status;
  if (!ORDER_STATUS.includes(status)) {
    return res.status(400).json({ message: 'Statut invalide.' });
  }
  if (status !== 'cancelled') {
    return res.status(400).json({
      message: "Le client ne peut modifier que le statut d'annulation."
    });
  }

  // Prevent cancelling already delivered orders
  if (
    status === 'cancelled' &&
    (order.status === 'delivery_proof_submitted' || isOrderFulfilmentFinal(order))
  ) {
    return res.status(400).json({ message: 'Impossible d\'annuler une commande déjà livrée.' });
  }

  // Only allow cancellation within 30 minutes of order creation
  if (status === 'cancelled') {
    if (!isWithinCancellationWindow(order)) {
      const createdAt = new Date(order.createdAt);
      const now = new Date();
      const diffMs = now - createdAt;
      const diffMinutes = Math.floor(diffMs / (1000 * 60));
      return res.status(403).json({ 
        message: `Le délai d'annulation de 30 minutes est expiré. Votre commande a été créée il y a ${diffMinutes} minute(s).`,
        code: 'CANCELLATION_WINDOW_EXPIRED',
        createdAt: order.createdAt
      });
    }
  }

  if (status === 'cancelled') {
    const cancelled = await cancelOrderSafely({ orderId: id, actorId: userId, buyer: true, reason: 'Annulation par le client.' });
    await finishInstallmentCancellation(cancelled, userId, 'buyer');
    return res.json(buildOrderResponse(await baseOrderQuery().findById(id)));
  }
  if (order.status !== status) {
    order.status = status;
    if (status === 'delivering' && !order.shippedAt) {
      order.shippedAt = new Date();
    }
    if (status === 'delivered' && !order.deliveredAt) {
      order.deliveredAt = new Date();
    }
    if (status === 'cancelled' && !order.cancelledAt) {
      order.cancelledAt = new Date();
      order.cancelledBy = userId;
    }
  }

  await order.save();

  emitOrderLifecycleUpdate({
    order,
    updatedBy: userId,
    updatedAt: order.cancelledAt || order.updatedAt || new Date()
  });

  res.json(buildOrderResponse(order));

  const cancellationNotifications =
    status === 'cancelled' && previousStatus !== 'cancelled'
      ? Array.from(
          new Set((order.items || []).map((item) => String(resolveItemShopId(item) || '')).filter(Boolean))
        ).map((sellerId) => ({
          userId: sellerId,
          actorId: userId,
          type: 'order_cancelled',
          metadata: {
            orderId: order._id,
            customerId: order.customer,
            deliveryAddress: order.deliveryAddress,
            deliveryCity: order.deliveryCity,
            status: 'cancelled',
            cancelledBy: 'buyer'
          }
        }))
      : [];

  void dispatchSideEffect(
    'order-lifecycle',
    {
      orderId: order._id,
      customerId: order.customer,
      sellerIds: (order.items || []).map((item) => resolveItemShopId(item)),
      notifications: cancellationNotifications
    },
    async () => {
    await safeAsync(() => syncReviewReminderForOrderLifecycle(order), {
      label: 'buyer_order_status_sync_review_reminder'
    });
    await safeAsync(
      async () => {
        const populated = await baseOrderQuery().findById(order._id);
        await ensureOrderProductSlugs([populated]);
      },
      { label: 'buyer_order_status_populate_and_slug_order' }
    );

    if (status === 'cancelled' && previousStatus !== 'cancelled') {
      await safeAsync(
        () => Promise.all(cancellationNotifications.map((payload) => createNotification(payload))),
        { label: 'buyer_order_status_notify_cancelled' }
      );
    }

    await safeAsync(
      () =>
        invalidateOrderCachesForMutation({
          customerId: order.customer,
          sellerIds: (order.items || []).map((item) => resolveItemShopId(item))
        }),
      { label: 'buyer_order_status_invalidate_order_caches' }
    );
    },
    { label: 'buyer_order_status_side_effects' }
  );
});

/**
 * Update delivery address for an order (buyer only, before shipping)
 */
export const previewOrderAddress = asyncHandler(async (req, res) => {
  const quote = await quoteOrderAddress({ orderId: req.params.id, userId: req.user.id || req.user._id, input: req.body });
  res.json({ shippingAddress: quote.destination, deliveryFeeTotal: quote.deliveryFeeTotal, totalAmount: quote.totalAmount, remainingAmount: quote.remainingAmount });
});

export const userUpdateOrderAddress = asyncHandler(async (req, res) => {
  const userId = req.user.id || req.user._id;
  const order = await changeOrderAddress({ orderId: req.params.id, userId, input: req.body });
  await invalidateOrderCachesForMutation({ customerId: userId, sellerIds: order.items.map(item => item.snapshot.shopId) });
  await Promise.allSettled(order.items.map(item => createNotification({ userId: item.snapshot.shopId, actorId: userId,
    type: 'order_address_updated', metadata: { orderId: order._id, newAddress: order.deliveryAddress, newCity: order.deliveryCity } })));
  res.json(buildOrderResponse(await baseOrderQuery().findById(order._id)));
});

export const sellerRecordCashCollection = asyncHandler(async (req, res) => {
  const { sellerId, actorId } = await resolveSellerAccess(req, 'manage_delivery_requests');
  const amount = Number(req.body.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0 || req.body.method !== 'CASH') {
    return res.status(400).json({ message: 'Montant entier et mode espèces requis.' });
  }
  const order = await withCommerceOperation(`order:${req.params.id}`, async session => {
    const current = await Order.findOne({ _id: req.params.id, 'items.snapshot.shopId': buildSellerIdMatch(sellerId), isDraft: false }).session(session);
    if (!current) throw Object.assign(new Error('Commande introuvable.'), { status: 404 });
    if (current.paymentType === 'installment' || current.disputeOpened || current.cancellationRefundRequired ||
      ['pending', 'processed'].includes(current.refundStatus) ||
      !['ready_for_pickup', 'delivering', 'out_for_delivery', 'delivery_proof_submitted', 'delivered', 'picked_up_confirmed', 'confirmed_by_client', 'completed'].includes(current.status) ||
      !(current.remainingAmount > 0) || amount !== current.remainingAmount) {
      throw Object.assign(new Error('Le solde ou l’état de la commande a changé. Actualisez avant de confirmer.'), { status: 409 });
    }
    current.cashCollectedAmount = Number(current.cashCollectedAmount || 0) + amount;
    current.cashCollections.push({ amount, actor: actorId, collectedAt: new Date(), method: 'CASH' });
    await current.save({ session });
    return current;
  });
  await invalidateOrderCachesForMutation({ customerId: order.customer, sellerIds: [sellerId] });
  await createNotification({ userId: order.customer, actorId, type: 'payment_validated',
    metadata: { orderId: order._id, amount, method: 'CASH', message: 'Le vendeur a confirmé la réception du solde en espèces.' } }).catch(() => {});
  res.json(buildOrderResponse(await baseOrderQuery().findById(order._id)));
});

/**
 * Buyer confirms they won't cancel - skips the 30-minute window so the seller can process immediately
 */
export const userSkipCancellationWindow = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user?.id || req.user?._id;

  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findById(id);
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }

  if (String(order.customer) !== String(userId)) {
    return res.status(403).json({ message: 'Vous n\'êtes pas autorisé à modifier cette commande.' });
  }

  if (
    ['cancelled', 'delivery_proof_submitted', 'delivered', 'confirmed_by_client', 'completed', 'picked_up_confirmed'].includes(
      order.status
    )
  ) {
    return res.status(400).json({ message: 'Cette commande ne peut plus être modifiée.' });
  }

  if (order.cancellationWindowSkippedAt) {
    return res.status(400).json({ message: 'Le délai d\'annulation a déjà été levé pour cette commande.' });
  }

  if (!isWithinCancellationWindow(order)) {
    return res.status(400).json({ message: 'Le délai d\'annulation est déjà expiré.' });
  }

  order.cancellationWindowSkippedAt = new Date();
  await order.save();

  const populated = await baseOrderQuery().findById(order._id);
  await ensureOrderProductSlugs([populated]);

  const sellerIds = [
    ...new Set(
      (order.items || [])
        .map((item) => resolveItemShopId(item))
        .filter((id) => id)
        .map((id) => String(id))
    )
  ];
  await invalidateOrderCachesForMutation({
    customerId: order.customer,
    sellerIds
  });

  for (const sellerId of sellerIds) {
    await createNotification({
      userId: sellerId,
      actorId: userId,
      type: 'order_cancellation_window_skipped',
      pushEnabled: true,
      channels: ['IN_APP', 'PUSH'],
      deepLink: `/seller/orders/detail/${order._id}`,
      entityType: 'order',
      entityId: String(order._id),
      metadata: {
        title: 'Délai d’annulation levé',
        message: 'Le client a autorisé le traitement immédiat de la commande.',
        orderId: String(order._id),
        event: 'processing_authorized'
      },
      allowSelf: false,
      priority: 'HIGH'
    });
  }

  res.json(buildOrderResponse(populated));
});

export const sellerListOrders = asyncHandler(async (req, res) => {
  const access = await resolveSellerAccess(req, 'view_shop_orders');
  const { sellerId } = access;
  const { status, statusGroup, page = 1, limit = 6, cursor = '', cursorMode = '' } = req.query || {};

  const filter = {
    'items.snapshot.shopId': buildSellerIdMatch(sellerId),
    isDraft: false,
    ...HIDE_PENDING_SPONSORED
  };
  applyOrderStatusFilter(filter, { status, statusGroup, role: 'seller' });

  const pageNumber = Math.max(1, Number(page) || 1);
  const requestedLimit = Number(limit) || 6;
  const pageSize = Math.max(1, requestedLimit > 24 ? Math.min(requestedLimit, 500) : Math.min(requestedLimit, 24));
  const skip = (pageNumber - 1) * pageSize;
  const useCursor = Boolean(cursor) || String(cursorMode || '').trim() === '1';
  applyCreatedAtCursor(filter, cursor);

  const [orders, total] = await Promise.all([
    baseOrderQuery()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(useCursor ? 0 : skip)
      .limit(pageSize + (useCursor ? 1 : 0)),
    useCursor ? Promise.resolve(null) : Order.countDocuments(filter)
  ]);
  const hasMore = useCursor && orders.length > pageSize;
  const pageOrders = hasMore ? orders.slice(0, pageSize) : orders;
  await ensureOrderProductSlugs(pageOrders);

  const totalPages = useCursor ? null : Math.max(1, Math.ceil(total / pageSize));
  const items = pageOrders
    .map((order) => {
      const filteredItems = filterOrderItemsForSeller(order, sellerId);
      if (!filteredItems.length) return null;
      const response = buildOrderResponse(order);
      response.items = filteredItems.map((item) => {
        const normalized = item.toObject ? item.toObject() : item;
        return {
          ...normalized,
          snapshot: normalized.snapshot || {}
        };
      });
      return response;
    })
    .filter(Boolean);

  res.json({
    items,
    total: useCursor ? undefined : total,
    page: pageNumber,
    pageSize,
    totalPages,
    nextCursor:
      pageOrders.length && (useCursor ? hasMore : pageNumber < totalPages)
        ? encodeListCursor(pageOrders[pageOrders.length - 1])
        : '',
    hasMore: Boolean(pageOrders.length && (useCursor ? hasMore : pageNumber < totalPages))
  });
});

export const sellerOrdersSummary = asyncHandler(async (req, res) => {
  const access = await resolveSellerAccess(req, 'view_shop_orders');
  const baseFilter = {
    'items.snapshot.shopId': buildSellerIdMatch(access.sellerId),
    ...HIDE_PENDING_SPONSORED
  };
  const summary = await buildOrderSummary({ baseFilter, role: 'seller' });
  res.json(summary);
});

// Get single order (seller)
export const sellerGetOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const access = await resolveSellerAccess(req, 'view_shop_orders');
  const { actorId, sellerId, isAssistant } = access;
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  // First try: user is a seller of items in this order
  let order = await baseOrderQuery().findOne({ _id: id, 'items.snapshot.shopId': buildSellerIdMatch(sellerId), isDraft: false, ...HIDE_PENDING_SPONSORED });

  // Fallback: user is the customer (e.g., shop user bought from another shop, routed to seller link)
  if (!order && !isAssistant) {
    order = await baseOrderQuery().findOne({ _id: id, customer: actorId, isDraft: false });
    if (order) {
      // User is the customer — return full order (not filtered)
      if (order.paymentType === 'installment') {
        await refreshInstallmentOrder(order._id);
        order = await baseOrderQuery().findById(order._id);
      }
      await ensureOrderProductSlugs([order]);
      return res.json(buildOrderResponse(order));
    }
  }

  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }

  if (order.paymentType === 'installment') {
    await refreshInstallmentOrder(order._id);
    order = await baseOrderQuery().findById(order._id);
  }
  await ensureOrderProductSlugs([order]);
  const filteredItems = filterOrderItemsForSeller(order, sellerId);
  if (!filteredItems.length) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }
  const response = buildOrderResponse(order);
  response.items = filteredItems.map((item) => {
    const normalized = item.toObject ? item.toObject() : item;
    return { ...normalized, snapshot: normalized.snapshot || {} };
  });
  await auditAssistantOrderAction({
    access,
    action: 'assistant_order_viewed',
    order,
    metadata: {
      itemCount: filteredItems.length,
      status: order.status
    }
  });
  res.json(response);
});

// Delivery fee cannot be modified once order is "Prête à livrer" or "En cours de livraison"
const SELLER_CAN_UPDATE_DELIVERY_FEE_STATUSES = new Set([
  'pending_payment',
  'paid',
  'pending',
  'pending_installment',
  'installment_active',
  'overdue_installment',
  'confirmed',
  'ready_for_pickup'
]);

export const sellerUpdateOrderDeliveryFee = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { deliveryFeeTotal: newFee } = req.body;
  const access = await resolveSellerAccess(req, 'manage_delivery_requests');
  const { actorId, sellerId } = access;
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }
  const order = await Order.findOne({ _id: id, 'items.snapshot.shopId': buildSellerIdMatch(sellerId), isDraft: false, ...HIDE_PENDING_SPONSORED });
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }
  if (!SELLER_CAN_UPDATE_DELIVERY_FEE_STATUSES.has(String(order.status))) {
    return res.status(400).json({
      message: 'Les frais de livraison ne peuvent plus être modifiés pour cette commande.'
    });
  }
  const numFee = Number(newFee);
  if (!Number.isFinite(numFee) || numFee < 0) {
    return res.status(400).json({ message: 'Montant des frais de livraison invalide.' });
  }
  let previousFee;
  try {
    ({ previousFee } = applyDeliveryFeeToOrder({
      order,
      nextFee: numFee,
      actorId,
      updatedAt: new Date()
    }));
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || 'Impossible de modifier les frais de livraison.',
      ...(error.code ? { code: error.code } : {})
    });
  }
  await order.save();
  const populated = await baseOrderQuery().findById(order._id);
  const response = buildOrderResponse(populated);
  const filteredItems = filterOrderItemsForSeller(populated, sellerId);
  if (filteredItems.length) {
    response.items = filteredItems.map((item) => {
      const normalized = item.toObject ? item.toObject() : item;
      return { ...normalized, snapshot: normalized.snapshot || {} };
    });
  }
  const customerId = order.customer && (order.customer._id || order.customer);
  if (customerId) {
    await createNotification({
      userId: customerId,
      actorId,
      type: 'order_delivery_fee_updated',
      metadata: {
        orderId: order._id,
        previousFee,
        newFee: numFee,
        orderShortId: String(order._id).slice(-6),
        updatedByRole: 'seller'
      }
    });
  }
  await auditAssistantOrderAction({
    access,
    action: 'assistant_order_status_updated',
    order,
    metadata: {
      field: 'deliveryFeeTotal',
      previousFee,
      nextFee: numFee
    }
  });
  res.json(response);
});

export const sellerSubmitDeliveryProof = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const access = await resolveSellerAccess(req, 'manage_delivery_requests');
  const { actorId, sellerId } = access;
  const deliveryProofResubmissionLimit = await getDeliveryProofResubmissionLimit();
  const maxProofPhotos = await getMaxDeliveryProofPhotos();
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findOne({ _id: id, 'items.snapshot.shopId': buildSellerIdMatch(sellerId), isDraft: false, ...HIDE_PENDING_SPONSORED });
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }
  let proofFlow;
  try {
    proofFlow = assertSellerCanSubmitDeliveryProof({
      order,
      deliveryProofResubmissionLimit
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || 'Impossible de soumettre la preuve de livraison.',
      ...(error.code ? { code: error.code } : {})
    });
  }
  const {
    isPickupOrder,
    isPlatformDeliveryOrder: isPlatformDeliveryOrderFlow,
    minimumProofImages
  } = proofFlow;

  const signatureImage = String(req.body?.clientSignatureImage || '').trim();
  if (!signatureImage || !signatureImage.startsWith('data:image/')) {
    return res.status(400).json({ message: 'Signature client invalide ou manquante.' });
  }
  if (signatureImage.length > 2_000_000) {
    return res.status(400).json({ message: 'Signature trop volumineuse.' });
  }

  let proofImages;
  try {
    proofImages = await normalizeDeliveryProofFiles(req.files);
  } catch (error) {
    console.error('Delivery proof upload error:', error);
    return res.status(500).json({ message: 'Impossible d’enregistrer toutes les photos de preuve. Réessayez.' });
  }
  const effectiveMin = Math.min(minimumProofImages, maxProofPhotos);
  if (proofImages.length < effectiveMin) {
    return res.status(400).json({
      message: isPickupOrder
        ? `Ajoutez au moins ${effectiveMin} photos de retrait (max ${maxProofPhotos}).`
        : `Ajoutez au moins ${effectiveMin} photo de livraison (max ${maxProofPhotos}).`
    });
  }
  const cappedProofImages = proofImages.slice(0, maxProofPhotos);

  const now = new Date();
  const location = extractDeliveryLocation(req.body);
  const noteValue = String(req.body?.deliveryNote || '').trim();

  order.deliveryProofImages = cappedProofImages;
  order.clientSignatureImage = signatureImage;
  order.deliveryNote = noteValue.slice(0, 1000);
  order.deliveryDate = now;
  order.deliverySubmittedBy = actorId;
  order.deliverySubmittedAt = now;
  order.deliveryStatus = isPlatformDeliveryOrderFlow ? 'verified' : 'submitted';
  order.deliveryProofAttemptCount = Number(order.deliveryProofAttemptCount || 0) + 1;
  if (order.paymentType === 'installment') {
    order.installmentSaleStatus = isPlatformDeliveryOrderFlow
      ? isPickupOrder ? 'picked_up_confirmed' : 'delivered'
      : 'delivery_proof_submitted';
  }
  order.status = isPlatformDeliveryOrderFlow
    ? 'delivered'
    : 'delivery_proof_submitted';
  if (isPickupOrder && !order.readyForPickupAt) {
    order.readyForPickupAt = now;
  }
  if (!order.outForDeliveryAt) {
    order.outForDeliveryAt = now;
  }
  if (!order.shippedAt) {
    order.shippedAt = now;
  }
  if (!isPickupOrder && !order.deliveredAt) {
    order.deliveredAt = now;
  }
  await order.save();
  await startEscrowBuyerConfirmation({
    order,
    actor: actorId,
    actorRole: 'seller',
    now,
    audit: requestAuditContext(req)
  });
  await syncReviewReminderForOrderLifecycle(order);

  const baseLog = {
    orderId: order._id,
    sellerId,
    timestamp: now,
    ipAddress: getRequestIp(req),
    location: location || undefined
  };
  await Promise.all([
    DeliveryLog.create({
      ...baseLog,
      actionType: 'PROOF_UPLOADED',
      metadata: {
        proofCount: proofImages.length,
        attempt: order.deliveryProofAttemptCount
      }
    }),
    DeliveryLog.create({
      ...baseLog,
      actionType: 'SIGNATURE_CAPTURED',
      metadata: { hasSignature: true }
    })
  ]);

  await createNotification({
    userId: order.customer,
    actorId,
    type: 'order_delivered',
    metadata: {
      orderId: order._id,
      deliveryAddress: order.deliveryAddress,
      deliveryCity: order.deliveryCity,
      status: isPlatformDeliveryOrderFlow
        ? 'delivered'
        : 'delivery_proof_submitted',
      deliveredAt: order.deliveredAt,
      deliveryProofSubmitted: true
    },
    allowSelf: true
  });

  const populated = await baseOrderQuery().findById(order._id);
  await ensureOrderProductSlugs([populated]);
  await invalidateOrderCachesForMutation({
    customerId: order.customer,
    sellerIds: (order.items || []).map((item) => resolveItemShopId(item))
  });
  const sellerIds = Array.isArray(order.items)
    ? order.items.map((item) => resolveItemShopId(item)).filter(Boolean)
    : [];
  emitOrderStatusUpdated({
    orderId: order._id,
    status: order.status,
    installmentSaleStatus: order.installmentSaleStatus,
    customerId: order.customer,
    sellerIds,
    updatedBy: actorId,
    updatedAt: now.toISOString()
  });
  await auditAssistantOrderAction({
    access,
    action: 'assistant_order_status_updated',
    order,
    metadata: {
      status: order.status,
      deliveryProofSubmitted: true,
      proofCount: cappedProofImages.length
    }
  });
  res.json({
    message: isPickupOrder
      ? 'Preuve de retrait enregistrée. En attente de confirmation du client.'
      : isPlatformDeliveryOrderFlow
      ? 'Preuve de livraison enregistrée. En attente de confirmation du client.'
      : 'Preuve de livraison soumise. En attente de confirmation client.',
    order: buildOrderResponse(populated)
  });
});

export const clientConfirmDelivery = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user?.id || req.user?._id;
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  let order = await Order.findOne({ _id: id, customer: userId, isDraft: false });
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }
  if (order.status === 'cancelled') {
    return res.status(400).json({ message: 'Commande annulée.' });
  }
  if (order.status === 'dispute_opened') {
    return res.status(400).json({ message: 'Commande en litige, confirmation impossible.' });
  }
  const isPickupOrderConfirmation = isPickupOrderFlow(order);
  if (req.body?.confirm === false) {
    return res.status(400).json({
      message: 'Confirmation refusée. Veuillez ouvrir un litige depuis la page réclamations.'
    });
  }
  if (!hasValidDeliveryEvidence(order)) {
    return res.status(400).json({
      message: 'Preuves de livraison incomplètes: photo, signature et date sont requises.'
    });
  }

  const now = new Date();
  if (order.deliveryStatus !== 'verified') {
    order.deliveryStatus = 'verified';
    order.clientDeliveryConfirmedAt = now;
  }
  if (!order.deliveredAt) {
    order.deliveredAt = order.deliveryDate || now;
  }

  const previousStatus = order.status;
  const usesPawaPayEscrow =
    String(order.paymentSource || '').toLowerCase() === 'pawapay' && Number(order.paidAmount || 0) > 0;
  order.status = usesPawaPayEscrow ? order.status : 'completed';
  if (order.paymentType === 'installment') {
    order.installmentSaleStatus = isPickupOrderConfirmation ? 'picked_up_confirmed' : 'delivered';
  }
  order.clientDeliveryConfirmedAt = order.clientDeliveryConfirmedAt || now;
  if (!order.completedAt) {
    order.completedAt = now;
  }
  await order.save();
  if (usesPawaPayEscrow) {
    if (!['DELIVERED', 'WAITING_BUYER_CONFIRMATION'].includes(order.escrowStatus)) {
      await startEscrowBuyerConfirmation({
        order,
        actor: order.deliverySubmittedBy || null,
        actorRole: 'seller',
        now,
        audit: requestAuditContext(req)
      });
    }
    order = await releaseEscrowForOrder({
      order,
      actor: userId,
      actorRole: 'buyer',
      reason: 'BUYER_CONFIRMED',
      now,
      audit: requestAuditContext(req)
    });
  } else {
    await safeAsync(() => ensureSellerSettlementForOrder(order), {
      label: 'client_confirm_create_seller_settlement'
    });
  }
  emitOrderLifecycleUpdate({
    order,
    updatedBy: userId,
    updatedAt: order.updatedAt || now
  });

  const sellerIds = new Set();
  (order.items || []).forEach((item) => {
    if (item?.snapshot?.shopId) sellerIds.add(String(item.snapshot.shopId));
  });


  res.json({
    message: isPickupOrderConfirmation
      ? 'Retrait confirmé. La commande est terminée.'
      : 'Livraison confirmée. La commande est terminée.',
    order: buildOrderResponse(order)
  });

  const sellerIdList = Array.from(sellerIds);
  const confirmationNotification = sellerIdList.map((sellerId) => ({
    userId: sellerId,
    actorId: userId,
    type: 'order_completed',
    metadata: {
      orderId: order._id,
      status: 'completed',
      deliveryStatus: 'verified',
      deliveryAddress: order.deliveryAddress,
      deliveryCity: order.deliveryCity
    }
  }));
  const confirmationDeliveryLog = {
    orderId: order._id,
    sellerId:
      order.deliverySubmittedBy ||
      (Array.isArray(order.items)
        ? order.items.find((item) => item?.snapshot?.shopId)?.snapshot?.shopId
        : null) ||
      order.createdBy,
    timestamp: now,
    ipAddress: getRequestIp(req),
    actionType: 'CONFIRMED',
    metadata: {
      previousStatus,
      transitionedTo: ['confirmed_by_client', 'completed'],
      confirmedByClientId: userId
    }
  };

  void dispatchSideEffect(
    'order-lifecycle',
    {
      orderId: order._id,
      customerId: order.customer,
      sellerIds: sellerIdList,
      deliveryLog: confirmationDeliveryLog,
      notifications: confirmationNotification
    },
    async () => {
    await safeAsync(() => syncReviewReminderForOrderLifecycle(order), {
      label: 'client_confirm_sync_review_reminder'
    });

    await safeAsync(
      () => DeliveryLog.create(confirmationDeliveryLog),
      { label: 'client_confirm_delivery_log' }
    );

    await safeAsync(
      () => Promise.all(confirmationNotification.map((payload) => createNotification(payload))),
      { label: 'client_confirm_notify_sellers' }
    );

    await safeAsync(
      async () => {
        const populated = await baseOrderQuery().findById(order._id);
        await ensureOrderProductSlugs([populated]);
      },
      { label: 'client_confirm_populate_and_slug_order' }
    );

    await safeAsync(
      () =>
        invalidateOrderCachesForMutation({
          customerId: order.customer,
          sellerIds: Array.from(sellerIds)
        }),
      { label: 'client_confirm_invalidate_order_caches' }
    );
    },
    { label: 'client_confirm_side_effects' }
  );
});

export const sellerSendClientConfirmationReminder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const access = await resolveSellerAccess(req, 'view_shop_orders');
  const { actorId, sellerId } = access;

  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findOne({
    _id: id,
    'items.snapshot.shopId': buildSellerIdMatch(sellerId),
    isDraft: false,
    ...HIDE_PENDING_SPONSORED
  }).lean();

  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }

  const status = String(order.status || '').toLowerCase();
  const canRemind = status === 'delivery_proof_submitted' || status === 'delivered';
  if (!canRemind || order.clientDeliveryConfirmedAt) {
    return res.status(400).json({
      message: 'Cette commande ne nécessite plus de confirmation client.'
    });
  }

  await createNotification({
    userId: order.customer,
    actorId,
    type: 'order_reminder',
    metadata: {
      orderId: order._id,
      orderCustomerId: order.customer,
      status: order.status,
      reminderType: 'buyer_delivery_confirmation',
      deliveryAddress: order.deliveryAddress,
      deliveryCity: order.deliveryCity,
      message: 'Le vendeur vous demande de confirmer la réception afin de libérer ses fonds.'
    },
    allowSelf: true,
    priority: 'HIGH',
    pushEnabled: true
  });

  await auditAssistantOrderAction({
    access,
    action: 'assistant_order_status_updated',
    order,
    metadata: {
      reminderType: 'buyer_delivery_confirmation',
      status: order.status
    }
  });

  res.json({ message: 'Relance envoyée au client pour confirmer la commande.' });
});

export const getOrderDeliveryLogs = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user?.id || req.user?._id;
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findById(id).select('_id customer items');
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }

  const isAdmin =
    req.user?.role === 'admin' || req.user?.role === 'founder' || req.user?.role === 'manager';
  const isCustomer = String(order.customer) === String(userId);
  const isSeller = Array.isArray(order.items)
    ? order.items.some((item) => String(item?.snapshot?.shopId || '') === String(userId))
    : false;
  let isAssistant = false;
  if (!isAdmin && !isCustomer && !isSeller) {
    const assignment = await ShopAssistant.findOne({
      assistant: userId,
      status: 'active',
      permissions: { $in: ['view_shop_orders', 'manage_delivery_requests'] }
    }).select('shop').lean();
    isAssistant = Boolean(
      assignment &&
        Array.isArray(order.items) &&
        order.items.some((item) => String(item?.snapshot?.shopId || '') === String(assignment.shop))
    );
  }
  if (!isAdmin && !isCustomer && !isSeller && !isAssistant) {
    return res.status(403).json({ message: 'Accès refusé.' });
  }

  const logs = await DeliveryLog.find({ orderId: order._id })
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  res.json({ items: logs });
});

export const getOrderEscrow = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user?.id || req.user?._id;
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }
  const order = await Order.findById(id).select(
    '_id customer items escrowStatus escrowAmount fulfillmentMethod deliveryCompletedAt sellerMarkedDeliveredAt buyerConfirmedAt autoReleaseAt escrowReleasedAt escrowReleaseReason disputeOpened disputeOpenedAt'
  );
  if (!order) return res.status(404).json({ message: 'Commande introuvable.' });

  const role = String(req.user?.role || '').toLowerCase();
  const isAdmin = ['admin', 'founder', 'manager'].includes(role);
  const isBuyer = String(order.customer) === String(userId);
  const isSeller = (order.items || []).some(
    (item) => String(item?.snapshot?.shopId || '') === String(userId)
  );
  if (!isAdmin && !isBuyer && !isSeller) {
    return res.status(403).json({ message: 'Accès refusé.' });
  }
  const audit = await listEscrowAuditForOrder(order._id);
  res.json({ order, audit });
});

export const adminReleaseOrderEscrow = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }
  let order = await Order.findById(id);
  if (!order) return res.status(404).json({ message: 'Commande introuvable.' });
  if (order.disputeOpened || order.escrowStatus === 'ON_HOLD') {
    return res.status(409).json({ message: 'Le fonds est bloqué par un litige actif.' });
  }
  if (order.escrowStatus === 'RELEASED') {
    return res.json({ message: 'Le fonds a déjà été libéré.', order: buildOrderResponse(order) });
  }
  if (!hasValidDeliveryEvidence(order)) {
    return res.status(400).json({ message: 'Une preuve de livraison complète est requise avant la libération.' });
  }
  if (!['DELIVERED', 'WAITING_BUYER_CONFIRMATION'].includes(order.escrowStatus)) {
    order = await startEscrowBuyerConfirmation({
      order,
      actor: req.user.id,
      actorRole: 'admin',
      audit: requestAuditContext(req)
    });
  }
  order = await releaseEscrowForOrder({
    order,
    actor: req.user.id,
    actorRole: 'admin',
    reason: 'ADMIN_RELEASE',
    audit: requestAuditContext(req)
  });
  if (order?.escrowStatus !== 'RELEASED') {
    return res.status(409).json({ message: 'Le fonds ne peut pas être libéré dans son état actuel.' });
  }
  res.json({ message: 'Fonds libéré au vendeur.', order: buildOrderResponse(order) });
});

export const sellerUpdateOrderStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const access = await resolveSellerAccess(req, 'update_order_status');
  const { actorId, sellerId } = access;
  const { status } = req.body;

  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findOne({ _id: id, 'items.snapshot.shopId': buildSellerIdMatch(sellerId), ...HIDE_PENDING_SPONSORED });
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }

  if (status === 'cancelled') {
    const cancelled = await cancelOrderSafely({ orderId: id, actorId, sellerId, reason: req.body.reason });
    await finishInstallmentCancellation(cancelled, actorId, 'seller');
    return res.json(buildOrderResponse(await baseOrderQuery().findById(id)));
  }
  if (order.paymentType === 'installment') {
    let transitionContext;
    try {
      transitionContext = assertSellerStatusTransition({ order, nextStatus: status });
    } catch (error) {
      return res.status(error.statusCode || 400).json({
        message: error.message || 'Transition de statut invalide.'
      });
    }

    const previousSaleStatus = transitionContext.previousSaleStatus || order.installmentSaleStatus || 'confirmed';
    order.installmentSaleStatus = previousSaleStatus;

    const notifyConfirmed = status === 'confirmed' && previousSaleStatus !== 'confirmed';
    const notifyDelivering = status === 'delivering' && previousSaleStatus !== 'delivering';
    const notifyDelivered = status === 'delivered' && previousSaleStatus !== 'delivered';
    const notifyCancelled = status === 'cancelled' && previousSaleStatus !== 'cancelled';
    const saleStatusChangedAt = new Date();

    if (status !== previousSaleStatus) {
      order.installmentSaleStatus = status;
      if (status === 'confirmed' && !order.confirmedAt) {
        order.confirmedAt = saleStatusChangedAt;
      }
      if (status === 'delivering' && !order.outForDeliveryAt) {
        order.outForDeliveryAt = saleStatusChangedAt;
      }
      if (status === 'delivering' && !order.shippedAt) {
        order.shippedAt = saleStatusChangedAt;
      }
      if (status === 'ready_for_pickup' && !order.readyForPickupAt) {
        order.readyForPickupAt = saleStatusChangedAt;
      }
      if (status === 'delivered' && !order.deliveredAt) {
        order.deliveredAt = order.deliveryDate || saleStatusChangedAt;
      }
      if (status === 'cancelled' && !order.cancelledAt) {
        order.cancelledAt = saleStatusChangedAt;
        order.cancelledBy = actorId;
      }
    }

    await order.save();
    const installmentSellerIds = Array.isArray(order.items)
      ? order.items
          .map((item) => item?.snapshot?.shopId)
          .filter(Boolean)
      : [];
    emitOrderStatusUpdated({
      orderId: order._id,
      status: order.status,
      installmentSaleStatus: order.installmentSaleStatus,
      customerId: order.customer,
      sellerIds: installmentSellerIds,
      updatedBy: actorId,
      updatedAt: saleStatusChangedAt.toISOString()
    });
    await auditAssistantOrderAction({
      access,
      action: status === 'cancelled' ? 'assistant_order_rejected' : 'assistant_order_status_updated',
      order,
      metadata: {
        previousStatus: previousSaleStatus,
        nextStatus: status,
        paymentType: 'installment'
      }
    });

    res.json(buildOrderResponse(order));

    const lifecycleNotifications = [];
    if (notifyConfirmed) {
      lifecycleNotifications.push({
        userId: order.customer,
        actorId,
        type: 'order_created',
        metadata: {
          orderId: order._id,
          deliveryAddress: order.deliveryAddress,
          deliveryCity: order.deliveryCity,
          status: 'confirmed',
          paymentType: 'installment'
        },
        allowSelf: true
      });
    }
    if (notifyDelivering) {
      lifecycleNotifications.push({
        userId: order.customer,
        actorId,
        type: 'order_delivering',
        metadata: {
          orderId: order._id,
          deliveryAddress: order.deliveryAddress,
          deliveryCity: order.deliveryCity,
          status: 'delivering',
          paymentType: 'installment'
        },
        allowSelf: true
      });
    }
    if (notifyDelivered) {
      lifecycleNotifications.push({
        userId: order.customer,
        actorId,
        type: 'order_delivered',
        metadata: {
          orderId: order._id,
          deliveryAddress: order.deliveryAddress,
          deliveryCity: order.deliveryCity,
          status: 'delivered',
          deliveredAt: order.deliveredAt,
          paymentType: 'installment'
        },
        allowSelf: true
      });
    }
    if (notifyCancelled) {
      lifecycleNotifications.push({
        userId: order.customer,
        actorId,
        type: 'order_cancelled',
        metadata: {
          orderId: order._id,
          deliveryAddress: order.deliveryAddress,
          deliveryCity: order.deliveryCity,
          status: 'cancelled',
          cancelledBy: 'seller',
          paymentType: 'installment'
        },
        allowSelf: true
      });
    }

    void dispatchSideEffect(
      'order-lifecycle',
      {
        orderId: order._id,
        customerId: order.customer,
        sellerIds: [sellerId],
        notifications: lifecycleNotifications,
        smsMessages:
          notifyDelivering && order.customer?.phone
            ? [
                {
                  phone: order.customer.phone,
                  message: buildOrderDeliveringMessage(order),
                  context: `order_delivering:${order._id}`
                }
              ]
            : notifyDelivering
            ? [
                {
                  userId: order.customer,
                  message: buildOrderDeliveringMessage(order),
                  context: `order_delivering:${order._id}`
                }
              ]
            : []
      },
      async () => {
      await safeAsync(() => syncReviewReminderForOrderLifecycle(order), {
        label: 'seller_installment_status_sync_review_reminder'
      });
      await safeAsync(
        async () => {
          const populatedInstallment = await baseOrderQuery().findById(order._id);
          await ensureOrderProductSlugs([populatedInstallment]);
        },
        { label: 'seller_installment_status_populate_and_slug_order' }
      );

      if (notifyConfirmed) {
        await safeAsync(
          () =>
            createNotification({
              userId: order.customer,
              actorId,
              type: 'order_created',
              metadata: {
                orderId: order._id,
                deliveryAddress: order.deliveryAddress,
                deliveryCity: order.deliveryCity,
                status: 'confirmed',
                paymentType: 'installment'
              },
              allowSelf: true
            }),
          { label: 'seller_installment_status_notify_confirmed' }
        );
      }

      if (notifyDelivering && isTwilioMessagingConfigured()) {
        await safeAsync(
          async () => {
            const customer = await User.findById(order.customer).select('phone');
            await sendOrderSms({
              phone: customer?.phone,
              message: buildOrderDeliveringMessage(order),
              context: `order_delivering:${order._id}`
            });
          },
          { label: 'seller_installment_status_sms_delivering' }
        );
      }

      if (notifyDelivering) {
        await safeAsync(
          () =>
            createNotification({
              userId: order.customer,
              actorId,
              type: 'order_delivering',
              metadata: {
                orderId: order._id,
                deliveryAddress: order.deliveryAddress,
                deliveryCity: order.deliveryCity,
                status: 'delivering',
                paymentType: 'installment'
              },
              allowSelf: true
            }),
          { label: 'seller_installment_status_notify_delivering' }
        );
      }

      if (notifyDelivered) {
        await safeAsync(
          () =>
            createNotification({
              userId: order.customer,
              actorId,
              type: 'order_delivered',
              metadata: {
                orderId: order._id,
                deliveryAddress: order.deliveryAddress,
                deliveryCity: order.deliveryCity,
                status: 'delivered',
                deliveredAt: order.deliveredAt,
                paymentType: 'installment'
              },
              allowSelf: true
            }),
          { label: 'seller_installment_status_notify_delivered' }
        );
      }

      if (notifyCancelled) {
        await safeAsync(
          () =>
            createNotification({
              userId: order.customer,
              actorId,
              type: 'order_cancelled',
              metadata: {
                orderId: order._id,
                deliveryAddress: order.deliveryAddress,
                deliveryCity: order.deliveryCity,
                status: 'cancelled',
                cancelledBy: 'seller',
                paymentType: 'installment'
              },
              allowSelf: true
            }),
          { label: 'seller_installment_status_notify_cancelled' }
        );
      }

      await safeAsync(
        () =>
          invalidateOrderCachesForMutation({
            customerId: order.customer,
            sellerIds: [sellerId]
          }),
        { label: 'seller_installment_status_invalidate_order_caches' }
      );
      },
      { label: 'seller_installment_status_side_effects' }
    );
    return;
  }

  // Prevent seller from changing order status within 30 minutes of creation
  if (isWithinCancellationWindow(order)) {
    const remainingMs = getCancellationWindowRemaining(order);
    const remainingMinutes = Math.ceil(remainingMs / (1000 * 60));
    return res.status(403).json({ 
      message: `Vous ne pouvez pas modifier le statut de cette commande pendant les 30 premières minutes. Temps restant: ${remainingMinutes} minute(s).`,
      code: 'CANCELLATION_WINDOW_ACTIVE',
      remainingMs,
      remainingMinutes
    });
  }

  const previousStatus = order.status;
  let notifyPending = false;
  let notifyConfirmed = false;
  let notifyDelivering = false;
  try {
    assertSellerStatusTransition({ order, nextStatus: status });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || 'Transition de statut invalide.'
    });
  }

  const statusChangedAt = new Date();
  if (order.status !== status) {
    order.status = status;
    notifyPending = status === 'pending' || status === 'pending_payment';
    notifyConfirmed = status === 'confirmed';
    notifyDelivering = status === 'delivering' || status === 'out_for_delivery';
  }
  if (['confirmed', 'ready_for_delivery'].includes(status) && !order.confirmedAt) {
    order.confirmedAt = statusChangedAt;
  }
  if (status === 'ready_for_pickup' && !order.readyForPickupAt) {
    order.readyForPickupAt = statusChangedAt;
  }
  if ((status === 'delivering' || status === 'out_for_delivery') && !order.outForDeliveryAt) {
    order.outForDeliveryAt = statusChangedAt;
  }
  if ((status === 'delivering' || status === 'out_for_delivery') && !order.shippedAt) {
    order.shippedAt = statusChangedAt;
  }
  if (status === 'delivery_proof_submitted' && !order.deliverySubmittedAt) {
    order.deliverySubmittedAt = statusChangedAt;
  }
  if (status === 'delivered' && !order.deliveredAt) {
    order.deliveredAt = order.deliveryDate || statusChangedAt;
  }
  if (status === 'picked_up_confirmed' && !order.deliveredAt) {
    order.deliveredAt = statusChangedAt;
  }
  if (status === 'confirmed_by_client' && !order.clientDeliveryConfirmedAt) {
    order.clientDeliveryConfirmedAt = statusChangedAt;
  }
  if (status === 'completed' && !order.completedAt) {
    order.completedAt = statusChangedAt;
  }
  if (status === 'cancelled' && !order.cancelledAt) {
    order.cancelledAt = statusChangedAt;
    order.cancelledBy = actorId;
  }

  await order.save();
  if (['delivered', 'picked_up_confirmed'].includes(String(status || ''))) {
    await startEscrowBuyerConfirmation({
      order,
      actor: actorId,
      actorRole: 'seller',
      audit: requestAuditContext(req)
    });
  }
  const sellerIds = Array.isArray(order.items)
    ? order.items
        .map((item) => item?.snapshot?.shopId)
        .filter(Boolean)
    : [];
  emitOrderStatusUpdated({
    orderId: order._id,
    status: order.status,
    installmentSaleStatus: order.installmentSaleStatus,
    customerId: order.customer,
    sellerIds,
    updatedBy: actorId,
    updatedAt: statusChangedAt.toISOString()
  });
  await auditAssistantOrderAction({
    access,
    action:
      status === 'confirmed'
        ? 'assistant_order_confirmed'
        : status === 'cancelled'
          ? 'assistant_order_rejected'
          : 'assistant_order_status_updated',
    order,
    metadata: {
      previousStatus,
      nextStatus: order.status
    }
  });

  res.json(buildOrderResponse(order));

  const lifecycleNotifications = [];
  if (notifyPending && previousStatus !== 'pending') {
    lifecycleNotifications.push({
      userId: order.customer,
      actorId,
      type: 'order_created',
      metadata: {
        orderId: order._id,
        deliveryAddress: order.deliveryAddress,
        deliveryCity: order.deliveryCity,
        status: 'pending'
      },
      allowSelf: true
    });
  }
  if (notifyConfirmed && previousStatus !== 'confirmed') {
    lifecycleNotifications.push({
      userId: order.customer,
      actorId,
      type: 'order_created',
      metadata: {
        orderId: order._id,
        deliveryAddress: order.deliveryAddress,
        deliveryCity: order.deliveryCity,
        status: 'confirmed'
      },
      allowSelf: true
    });
  }
  if (status === 'delivered') {
    lifecycleNotifications.push({
      userId: order.customer,
      actorId,
      type: 'order_delivered',
      metadata: {
        orderId: order._id,
        deliveryAddress: order.deliveryAddress,
        deliveryCity: order.deliveryCity,
        status: 'delivered',
        deliveredAt: order.deliveredAt
      },
      allowSelf: true
    });
  }
  if (notifyDelivering && previousStatus !== 'delivering') {
    lifecycleNotifications.push({
      userId: order.customer,
      actorId,
      type: 'order_delivering',
      metadata: {
        orderId: order._id,
        deliveryAddress: order.deliveryAddress,
        deliveryCity: order.deliveryCity,
        status: 'delivering'
      },
      allowSelf: true
    });
  }
  if (status === 'cancelled' && previousStatus !== 'cancelled') {
    lifecycleNotifications.push({
      userId: order.customer,
      actorId,
      type: 'order_cancelled',
      metadata: {
        orderId: order._id,
        deliveryAddress: order.deliveryAddress,
        deliveryCity: order.deliveryCity,
        status: 'cancelled',
        cancelledBy: 'seller'
      },
      allowSelf: true
    });
  }
  const recalculateSalesProductIds =
    (notifyConfirmed && previousStatus !== 'confirmed') ||
    (status === 'cancelled' && previousStatus !== 'cancelled')
      ? (order.items || []).map((item) => item.product).filter(Boolean)
      : [];

  void dispatchSideEffect(
    'order-lifecycle',
    {
      orderId: order._id,
      customerId: order.customer,
      sellerIds: [sellerId],
      notifications: lifecycleNotifications,
      smsMessages:
        notifyDelivering && previousStatus !== 'delivering'
          ? [
              {
                userId: order.customer,
                message: buildOrderDeliveringMessage(order),
                context: `order_delivering:${order._id}`
              }
            ]
          : [],
      recalculateSalesProductIds
    },
    async () => {
    await safeAsync(() => syncReviewReminderForOrderLifecycle(order), {
      label: 'seller_order_status_sync_review_reminder'
    });
    await safeAsync(
      async () => {
        const populated = await baseOrderQuery().findById(order._id);
        await ensureOrderProductSlugs([populated]);
      },
      { label: 'seller_order_status_populate_and_slug_order' }
    );

    if (notifyPending && previousStatus !== 'pending') {
      await safeAsync(
        () =>
          createNotification({
            userId: order.customer,
            actorId,
            type: 'order_created',
            metadata: {
              orderId: order._id,
              deliveryAddress: order.deliveryAddress,
              deliveryCity: order.deliveryCity,
              status: 'pending'
            },
            allowSelf: true
          }),
        { label: 'seller_order_status_notify_pending' }
      );
    }

    if (notifyConfirmed && previousStatus !== 'confirmed') {
      await safeAsync(
        async () => {
          if (!Array.isArray(order.items)) return;
          for (const item of order.items) {
            if (item.product) {
              // eslint-disable-next-line no-await-in-loop
              const salesCount = await calculateProductSalesCount(item.product);
              // eslint-disable-next-line no-await-in-loop
              await Product.updateOne({ _id: item.product }, { $set: { salesCount } });
            }
          }
        },
        { label: 'seller_order_status_recalculate_sales_on_confirm' }
      );

      await safeAsync(
        () =>
          createNotification({
            userId: order.customer,
            actorId,
            type: 'order_created',
            metadata: {
              orderId: order._id,
              deliveryAddress: order.deliveryAddress,
              deliveryCity: order.deliveryCity,
              status: 'confirmed'
            },
            allowSelf: true
          }),
        { label: 'seller_order_status_notify_confirmed' }
      );
    }

    if (status === 'delivered') {
      await safeAsync(
        () =>
          createNotification({
            userId: order.customer,
            actorId,
            type: 'order_delivered',
            metadata: {
              orderId: order._id,
              deliveryAddress: order.deliveryAddress,
              deliveryCity: order.deliveryCity,
              status: 'delivered',
              deliveredAt: order.deliveredAt
            },
            allowSelf: true
          }),
        { label: 'seller_order_status_notify_delivered' }
      );
    }

    if (notifyDelivering && previousStatus !== 'delivering' && isTwilioMessagingConfigured()) {
      await safeAsync(
        async () => {
          const customer = await User.findById(order.customer).select('phone');
          await sendOrderSms({
            phone: customer?.phone,
            message: buildOrderDeliveringMessage(order),
            context: `order_delivering:${order._id}`
          });
        },
        { label: 'seller_order_status_sms_delivering' }
      );
    }

    if (notifyDelivering && previousStatus !== 'delivering') {
      await safeAsync(
        () =>
          createNotification({
            userId: order.customer,
            actorId,
            type: 'order_delivering',
            metadata: {
              orderId: order._id,
              deliveryAddress: order.deliveryAddress,
              deliveryCity: order.deliveryCity,
              status: 'delivering'
            },
            allowSelf: true
          }),
        { label: 'seller_order_status_notify_delivering' }
      );
    }

    if (status === 'cancelled' && previousStatus !== 'cancelled') {
      await safeAsync(
        () =>
          createNotification({
            userId: order.customer,
            actorId,
            type: 'order_cancelled',
            metadata: {
              orderId: order._id,
              deliveryAddress: order.deliveryAddress,
              deliveryCity: order.deliveryCity,
              status: 'cancelled',
              cancelledBy: 'seller'
            },
            allowSelf: true
          }),
        { label: 'seller_order_status_notify_cancelled' }
      );

      await safeAsync(
        async () => {
          if (!Array.isArray(order.items)) return;
          for (const item of order.items) {
            if (item.product) {
              // eslint-disable-next-line no-await-in-loop
              const salesCount = await calculateProductSalesCount(item.product);
              // eslint-disable-next-line no-await-in-loop
              await Product.updateOne({ _id: item.product }, { $set: { salesCount } });
            }
          }
        },
        { label: 'seller_order_status_recalculate_sales_on_cancel' }
      );
    }

    await safeAsync(
      () =>
        invalidateOrderCachesForMutation({
          customerId: order.customer,
          sellerIds: [sellerId]
        }),
      { label: 'seller_order_status_invalidate_order_caches' }
    );
    },
    { label: 'seller_order_status_side_effects' }
  );
});

export const sellerCancelOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const access = await resolveSellerAccess(req, 'reject_orders');
  const { actorId, sellerId } = access;
  const { reason } = req.body;

  if (!ensureObjectId(id)) {
    return res.status(400).json({ message: 'Commande inconnue.' });
  }

  const order = await Order.findOne({ _id: id, 'items.snapshot.shopId': buildSellerIdMatch(sellerId), ...HIDE_PENDING_SPONSORED });
  if (!order) {
    return res.status(404).json({ message: 'Commande introuvable.' });
  }

  // Prevent cancelling already delivered or cancelled orders
  if (order.status === 'delivery_proof_submitted' || isOrderFulfilmentFinal(order)) {
    return res.status(400).json({ message: 'Impossible d\'annuler une commande déjà livrée.' });
  }
  if (order.status === 'cancelled') {
    return res.status(400).json({ message: 'Cette commande est déjà annulée.' });
  }

  // Reason is required (validated by middleware, but double-check)
  if (!reason || typeof reason !== 'string' || reason.trim().length < 5) {
    return res.status(400).json({ message: 'La raison de l\'annulation est requise (minimum 5 caractères).' });
  }

  const cancelled = await cancelOrderSafely({ orderId: id, actorId, sellerId, reason: reason.trim() });
  await finishInstallmentCancellation(cancelled, actorId, 'seller');
  await auditAssistantOrderAction({ access, action: 'assistant_order_rejected', order: cancelled,
    metadata: { reason: cancelled.cancellationReason, issueRefund: cancelled.paidAmount > 0 } });
  return res.json(buildOrderResponse(await baseOrderQuery().findById(id)));
});

export const sellerDeliveryStatsOverview = asyncHandler(async (req, res) => {
  const access = await resolveSellerAccess(req, 'manage_delivery_requests');
  const { sellerId } = access;
  const sellerMatchValues = buildSellerIdValues(sellerId);
  const from = req.query?.from ? new Date(req.query.from) : null;
  const to = req.query?.to ? new Date(req.query.to) : null;
  const createdAt = {};
  if (from && !Number.isNaN(from.getTime())) createdAt.$gte = from;
  if (to && !Number.isNaN(to.getTime())) {
    const end = new Date(to);
    end.setHours(23, 59, 59, 999);
    createdAt.$lte = end;
  }
  const baseMatch = {
    isDraft: { $ne: true },
    'items.snapshot.shopId': { $in: sellerMatchValues }
  };
  if (Object.keys(createdAt).length) {
    baseMatch.createdAt = createdAt;
  }

  const [overviewAgg, sourceAgg, communesAgg] = await Promise.all([
    Order.aggregate([
      { $match: baseMatch },
      {
        $addFields: {
          sellerItems: {
            $filter: {
              input: '$items',
              as: 'item',
              cond: { $in: ['$$item.snapshot.shopId', sellerMatchValues] }
            }
          }
        }
      },
      {
        $project: {
          deliveryMode: 1,
          deliveryFeeTotal: { $ifNull: ['$deliveryFeeTotal', 0] },
          pickupOnlyFlag: {
            $gt: [
              {
                $size: {
                  $filter: {
                    input: '$sellerItems',
                    as: 'item',
                    cond: {
                      $and: [
                        { $eq: ['$$item.snapshot.deliveryAvailable', false] },
                        { $ne: ['$$item.snapshot.pickupAvailable', false] }
                      ]
                    }
                  }
                }
              },
              0
            ]
          }
        }
      },
      {
        $group: {
          _id: null,
          ordersTotal: { $sum: 1 },
          pickupOrdersCount: {
            $sum: { $cond: [{ $eq: ['$deliveryMode', 'PICKUP'] }, 1, 0] }
          },
          deliveryOrdersCount: {
            $sum: { $cond: [{ $eq: ['$deliveryMode', 'DELIVERY'] }, 1, 0] }
          },
          freeDeliveryOrdersCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$deliveryMode', 'DELIVERY'] },
                    { $lte: ['$deliveryFeeTotal', 0] }
                  ]
                },
                1,
                0
              ]
            }
          },
          totalDeliveryFeesCharged: {
            $sum: {
              $cond: [{ $eq: ['$deliveryMode', 'DELIVERY'] }, '$deliveryFeeTotal', 0]
            }
          },
          avgDeliveryFeeRaw: {
            $avg: {
              $cond: [{ $eq: ['$deliveryMode', 'DELIVERY'] }, '$deliveryFeeTotal', null]
            }
          },
          pickupOnlyOrdersCount: {
            $sum: { $cond: ['$pickupOnlyFlag', 1, 0] }
          }
        }
      }
    ]),
    Order.aggregate([
      { $match: { ...baseMatch, deliveryMode: 'DELIVERY' } },
      {
        $group: {
          _id: '$deliveryFeeSource',
          amount: { $sum: { $ifNull: ['$deliveryFeeTotal', 0] } },
          count: { $sum: 1 }
        }
      }
    ]),
    Order.aggregate([
      { $match: { ...baseMatch, deliveryMode: 'DELIVERY' } },
      {
        $group: {
          _id: {
            communeName: {
              $ifNull: ['$shippingAddressSnapshot.communeName', 'Commune inconnue']
            }
          },
          orders: { $sum: 1 }
        }
      },
      { $sort: { orders: -1 } },
      { $limit: 10 }
    ])
  ]);

  const row = overviewAgg[0] || {};
  const ordersTotal = Number(row.ordersTotal || 0);
  const pickupOrdersCount = Number(row.pickupOrdersCount || 0);
  const deliveryOrdersCount = Number(row.deliveryOrdersCount || 0);

  res.json({
    ordersTotal,
    pickupOrdersCount,
    deliveryOrdersCount,
    pickupRate: ordersTotal > 0 ? Number(((pickupOrdersCount / ordersTotal) * 100).toFixed(2)) : 0,
    deliveryRate:
      ordersTotal > 0 ? Number(((deliveryOrdersCount / ordersTotal) * 100).toFixed(2)) : 0,
    freeDeliveryOrdersCount: Number(row.freeDeliveryOrdersCount || 0),
    avgDeliveryFee: Number(row.avgDeliveryFeeRaw || 0),
    totalDeliveryFeesCharged: Number(row.totalDeliveryFeesCharged || 0),
    revenueByDeliverySource: sourceAgg.reduce(
      (acc, item) => ({
        ...acc,
        [String(item._id || DELIVERY_FEE_SOURCE.PRODUCT_FEE)]: {
          count: Number(item.count || 0),
          amount: Number(item.amount || 0)
        }
      }),
      {
        COMMUNE_FREE: { count: 0, amount: 0 },
        COMMUNE_FIXED: { count: 0, amount: 0 },
        SHOP_FREE: { count: 0, amount: 0 },
        PRODUCT_FEE: { count: 0, amount: 0 },
        PICKUP: { count: 0, amount: 0 }
      }
    ),
    topCommunesByOrders: communesAgg.map((item) => ({
      commune: item?._id?.communeName || 'Commune inconnue',
      orders: Number(item.orders || 0)
    })),
    pickupOnlyOrdersCount: Number(row.pickupOnlyOrdersCount || 0)
  });
});

export const sellerDeliveryStatsProducts = asyncHandler(async (req, res) => {
  const access = await resolveSellerAccess(req, 'manage_delivery_requests');
  const { sellerId } = access;
  const sellerMatchValues = buildSellerIdValues(sellerId);
  const from = req.query?.from ? new Date(req.query.from) : null;
  const to = req.query?.to ? new Date(req.query.to) : null;
  const createdAt = {};
  if (from && !Number.isNaN(from.getTime())) createdAt.$gte = from;
  if (to && !Number.isNaN(to.getTime())) {
    const end = new Date(to);
    end.setHours(23, 59, 59, 999);
    createdAt.$lte = end;
  }
  const baseMatch = {
    isDraft: { $ne: true },
    'items.snapshot.shopId': { $in: sellerMatchValues }
  };
  if (Object.keys(createdAt).length) {
    baseMatch.createdAt = createdAt;
  }

  const rows = await Order.aggregate([
    { $match: baseMatch },
    { $unwind: '$items' },
    {
      $match: {
        'items.snapshot.shopId': { $in: sellerMatchValues }
      }
    },
    {
      $group: {
        _id: '$items.product',
        name: { $first: '$items.snapshot.title' },
        deliveryAvailableFromSnapshot: { $first: '$items.snapshot.deliveryAvailable' },
        pickupAvailableFromSnapshot: { $first: '$items.snapshot.pickupAvailable' },
        ordersCountPickup: {
          $sum: { $cond: [{ $eq: ['$deliveryMode', 'PICKUP'] }, 1, 0] }
        },
        ordersCountDelivery: {
          $sum: { $cond: [{ $eq: ['$deliveryMode', 'DELIVERY'] }, 1, 0] }
        },
        revenue: {
          $sum: {
            $multiply: [
              { $ifNull: ['$items.snapshot.price', 0] },
              { $ifNull: ['$items.quantity', 1] }
            ]
          }
        }
      }
    },
    {
      $lookup: {
        from: 'products',
        localField: '_id',
        foreignField: '_id',
        as: 'productDoc'
      }
    },
    { $unwind: { path: '$productDoc', preserveNullAndEmptyArrays: true } },
    {
      $project: {
        productId: '$_id',
        name: 1,
        deliveryAvailable: {
          $ifNull: ['$productDoc.deliveryAvailable', '$deliveryAvailableFromSnapshot']
        },
        pickupAvailable: { $ifNull: ['$productDoc.pickupAvailable', '$pickupAvailableFromSnapshot'] },
        ordersCountPickup: 1,
        ordersCountDelivery: 1,
        ordersCount: { $add: ['$ordersCountPickup', '$ordersCountDelivery'] },
        revenue: 1
      }
    },
    { $sort: { ordersCount: -1, revenue: -1 } },
    { $limit: 100 }
  ]);

  res.json(
    rows.map((row) => ({
      productId: row.productId,
      name: row.name || 'Produit',
      deliveryAvailable: row.deliveryAvailable !== false,
      pickupAvailable: row.pickupAvailable !== false,
      ordersCountPickup: Number(row.ordersCountPickup || 0),
      ordersCountDelivery: Number(row.ordersCountDelivery || 0),
      ordersCount: Number(row.ordersCount || 0),
      revenue: Number(row.revenue || 0),
      pickupOnly: row.deliveryAvailable === false && row.pickupAvailable !== false
    }))
  );
});
