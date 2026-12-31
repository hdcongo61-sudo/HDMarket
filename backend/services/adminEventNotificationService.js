import Notification from '../models/notificationModel.js';
import ProductVideo from '../models/productVideoModel.js';
import ProductVideoReport from '../models/productVideoReportModel.js';
import ParcelRequest from '../models/parcelRequestModel.js';
import DeliveryRequest from '../models/deliveryRequestModel.js';
import BuyForMeOrder from '../models/buyForMeOrderModel.js';
import PawaPayCheckout from '../models/pawapayCheckoutModel.js';
import BoostRequest from '../models/boostRequestModel.js';
import ShopConversionRequest from '../models/shopConversionRequestModel.js';
import GlobalNotificationRequest from '../models/globalNotificationRequestModel.js';
import DeliveryGuyApplication from '../models/deliveryGuyApplicationModel.js';
import User from '../models/userModel.js';
import Product from '../models/productModel.js';
import Payment from '../models/paymentModel.js';
import ListingFeePayment from '../models/listingFeePaymentModel.js';
import Complaint from '../models/complaintModel.js';
import Dispute from '../models/disputeModel.js';
import SellerPayout from '../models/sellerPayoutModel.js';
import SellerSettlement from '../models/sellerSettlementModel.js';
import { hasPermission } from './rbacService.js';
import { createNotification, resolveValidationTaskNotifications } from '../utils/notificationService.js';
import { dispatchSideEffect } from '../utils/dispatchSideEffect.js';

const id = value => String(value?._id || value || '');
const enc = value => encodeURIComponent(id(value));
const roleOf = user => String(user?.role || '').toLowerCase();
const legacyFlag = { verify_payments: 'canVerifyPayments', manage_products: 'canManageProducts', manage_complaints: 'canManageComplaints', manage_boosts: 'canManageBoosts', manage_delivery: 'canManageDelivery' };

export function canReceiveStaffEvent(user, permission, countryId, roleScope = '') {
  if (!user || user.isActive === false || user.isBlocked || user.isLocked) return false;
  const role = roleOf(user);
  if (role === 'founder') return true;
  // Users directory is an admin-family page, even if a custom permission has
  // mistakenly been granted to an ordinary user.
  if ((permission === 'manage_users' || roleScope === 'admin') && role !== 'admin') return false;
  if ((permission === 'manage_products' || roleScope === 'family') && !['admin','manager'].includes(role)) return false;
  if (!hasPermission(user, permission)) return false;
  const market = id(countryId);
  if (!market) return false; // legacy unknown country: founder only
  const assigned = (user.adminCountryIds || []).map(id).filter(Boolean);
  // Scoped admins must have an explicit assignment. Managers/delegates with
  // no assignment are limited to their verified account's country, never the
  // visitor-selected country or a global audience.
  if (role === 'admin' || assigned.length) return assigned.includes(market);
  return id(user.countryId) === market;
}

export async function findStaffEventRecipients(permission, countryId, roleScope = '') {
  const candidates = await User.find({
    isActive: { $ne: false }, isBlocked: { $ne: true }, isLocked: { $ne: true },
    $or: [
      { role: { $in: ['founder', 'admin', 'manager'] } },
      { permissions: permission },
      ...(legacyFlag[permission] ? [{ [legacyFlag[permission]]: true }] : [])
    ]
  }).select('_id role countryId adminCountryIds permissions permissionMode isActive isBlocked isLocked canVerifyPayments canManageProducts canManageComplaints canManageBoosts canManageDelivery').lean();
  return candidates.filter(user => canReceiveStaffEvent(user, permission, countryId, roleScope));
}

const audience = role => role === 'founder' ? 'FOUNDER' : role === 'admin' ? 'ADMIN' : 'ROLE_GROUP';

/** One event per recipient, retried safely. Never send subject, names, amounts,
 * identity information, complaint text or other private detail in push copy. */
export async function sendStaffEvent({ kind, actorId, entityType, entityId, countryId, permission,
  title, message, deepLink, actionRequired = false, actionType = 'REVIEW', validationType = '', reminder = false, roleScope = '', eventVersion = '' }) {
  if (!id(actorId) || !id(entityId)) return 0;
  const recipients = await findStaffEventRecipients(permission, countryId, roleScope);
  const results = await Promise.all(recipients.map(async user => {
    if (actionRequired && eventVersion) {
      const pending = await Notification.findOne({ user: user._id, entityType, entityId: id(entityId), actionRequired: true, actionStatus: 'PENDING', deletedAt: null }).select('_id').lean();
      if (pending) return pending;
    }
    return createNotification({
    userId: user._id, actorId, allowSelf: true, type: 'staff_event',
    priority: actionRequired ? 'HIGH' : 'NORMAL',
    audience: audience(roleOf(user)), targetRole: [roleOf(user).toUpperCase()],
    actionRequired, actionType: actionRequired ? actionType : 'NONE', actionStatus: actionRequired ? 'PENDING' : 'DONE',
    validationType, entityType, entityId: id(entityId), countryId: countryId || null,
    deepLink, actionLink: deepLink, actionLabel: actionRequired ? 'Examiner' : 'Voir',
    title, message, metadata: { title, message, eventKind: kind, deepLink },
    dedupeKey: `staff-${kind}-${id(entityId)}-${id(user._id)}${eventVersion ? '-' + eventVersion : ''}`,
    dedupeOnce: !reminder, throwOnError: true
    });
  }));
  return results.filter(Boolean).length;
}

const manualWaiting = new Set(['waiting', 'SUBMITTED', 'UNDER_REVIEW']);
const staleVersion = (record, version) => Boolean(version && version !== 'initial' && record?.updatedAt && Number(version) !== new Date(record.updatedAt).getTime());
const paymentDone = new Set(['verified', 'VERIFIED', 'rejected', 'REJECTED']);
const paymentLink = (payment, status = 'waiting') => `/admin/payment-verification?status=${status}&paymentId=${enc(payment)}`;

async function processAdminEventInternal({ kind, recordId, actorId, expectedStatus, reminder = false, eventVersion = '', closeOnly = false }) {
  let record;
  switch (kind) {
    case 'account-verified':
      record = await User.findById(recordId).select('_id emailVerified countryId role isActive isBlocked').lean();
      if (!record?.emailVerified || record.isActive === false || record.isBlocked || roleOf(record) !== 'user') return 0;
      return sendStaffEvent({ kind, actorId: record._id, entityType: 'user', entityId: record._id, countryId: record.countryId, permission: 'manage_users',
        title: 'Nouvelle inscription vérifiée', message: 'Un compte HDMarket vient d’être créé et son adresse e-mail vérifiée.',
        deepLink: `/admin/users?userId=${enc(record)}` });
    case 'listing-created':
      record = await Product.findById(recordId).select('_id user countryId status').lean();
      if (!record) return 0;
      // Creation is information only; a draft awaiting listing fees is not
      // an actionable moderation task. Submitted proof is handled separately.
      return sendStaffEvent({ kind, actorId: record.user, entityType: 'product', entityId: record._id, countryId: record.countryId, permission: 'manage_products',
        title: 'Nouvelle annonce enregistrée', message: 'Une nouvelle annonce a été enregistrée. La validation des frais est traitée séparément.',
        deepLink: `/admin/products?status=${record.status === 'pending' ? 'pending' : encodeURIComponent(record.status || '')}&productId=${enc(record)}` });
    case 'listing-payment-submitted': {
      record = await Payment.findById(recordId).select('_id status paymentType product seller user countryId paymentMethod verificationMethod transactionNumber').lean();
      if (!record || (!manualWaiting.has(record.status) && !(record.status === 'PENDING_PAYMENT' && String(record.transactionNumber || '').trim())) || (record.paymentType && record.paymentType !== 'LISTING_FEE') || record.paymentMethod === 'pawapay' || record.verificationMethod === 'WEBHOOK' || !record.product) return 0;
      const product = await Product.findById(record.product).select('countryId user').lean();
      if (!product) return 0;
      return sendStaffEvent({ kind, actorId: product.user || record.seller || record.user, entityType: 'payment', entityId: record._id,
        countryId: record.countryId || product.countryId, permission: 'verify_payments',
        title: reminder ? 'Rappel : annonce à vérifier' : 'Justificatif de publication à vérifier',
        message: 'Un justificatif de frais de publication attend votre vérification.',
        deepLink: paymentLink(record), actionRequired: true, actionType: 'VERIFY', validationType: 'productValidation', reminder });
    }
    case 'topup-submitted': {
      record = await ListingFeePayment.findById(recordId).select('status productId sellerId countryId submittedAt pawaPayCheckoutId').lean();
      if (record?.status !== 'PENDING' || !record.submittedAt || record.pawaPayCheckoutId) return 0;
      const product = await Product.findById(record.productId).select('countryId user').lean();
      if (!product) return 0;
      return sendStaffEvent({ kind, actorId: product.user || record.sellerId, entityType: 'payment', entityId: record._id,
        countryId: record.countryId || product.countryId, permission: 'verify_payments',
        title: 'Complément de frais à vérifier', message: 'Un justificatif de complément de publication attend votre vérification.',
        deepLink: paymentLink(record), actionRequired: true, actionType: 'VERIFY', validationType: 'productValidation' });
    }
    case 'listing-payment-resolved': {
      record = await Payment.findById(recordId).select('_id status').lean();
      if (!record || !paymentDone.has(record.status)) return 0;
      return resolveValidationTaskNotifications({ entityType: 'payment', entityId: id(record), actorId, validationType: 'productValidation' });
    }
    case 'topup-resolved': {
      record = await ListingFeePayment.findById(recordId).select('_id status').lean();
      if (!record || !['APPROVED','REJECTED'].includes(record.status)) return 0;
      return resolveValidationTaskNotifications({ entityType: 'payment', entityId: id(record), actorId, validationType: 'productValidation' });
    }
    case 'listing-payment-confirmed':
    case 'topup-confirmed': {
      const isTopup = kind === 'topup-confirmed';
      record = isTopup
        ? await ListingFeePayment.findById(recordId).select('_id status productId sellerId countryId').lean()
        : await Payment.findById(recordId).select('_id status paymentType product seller user countryId').lean();
      if (!record || !(isTopup ? record.status === 'APPROVED' : ['VERIFIED','verified'].includes(record.status))) return 0;
      const product = await Product.findById(isTopup ? record.productId : record.product).select('user countryId').lean();
      if (!product) return 0;
      return sendStaffEvent({ kind, actorId: product.user || record.sellerId || record.seller || record.user, entityType: 'payment', entityId: record._id,
        countryId: record.countryId || product.countryId, permission: 'verify_payments',
        title: isTopup ? 'Complément PawaPay confirmé' : 'Paiement de publication confirmé',
        message: 'Le prestataire a confirmé le paiement. Aucune validation manuelle supplémentaire n’est requise.',
        deepLink: paymentLink(record, 'verified') });
    }
    case 'complaint-created':
      record = await Complaint.findById(recordId).select('user status countryId').lean();
      if (!record || !['pending','in_review'].includes(record.status)) return 0;
      return sendStaffEvent({ kind, actorId: record.user, entityType: 'complaint', entityId: record._id, countryId: record.countryId,
        permission: 'manage_complaints', title: 'Nouvelle réclamation', message: 'Une réclamation attend un examen.',
        deepLink: `/admin/dashboard?tab=complaints&complaintId=${enc(record)}`, actionRequired: true, validationType: 'other' });
    case 'complaint-resolved':
      record = await Complaint.findById(recordId).select('status').lean();
      if (record?.status !== 'resolved') return 0;
      return resolveValidationTaskNotifications({ entityType: 'complaint', entityId: id(record), actorId, validationType: 'other' });
    case 'dispute-created':
      record = await Dispute.findById(recordId).select('clientId status countryId').lean();
      if (!record || !['OPEN','SELLER_RESPONDED','UNDER_REVIEW'].includes(record.status)) return 0;
      return sendStaffEvent({ kind, actorId: record.clientId, entityType: 'dispute', entityId: record._id, countryId: record.countryId,
        permission: 'manage_complaints', title: 'Nouveau litige', message: 'Un litige de commande attend un examen.',
        deepLink: `/admin/complaints?disputeId=${enc(record)}`, actionRequired: true, validationType: 'disputes' });
    case 'boost-submitted':
      record = await BoostRequest.findById(recordId).select('sellerId countryId status').lean();
      if (!record || record.status !== 'PENDING') return 0;
      return sendStaffEvent({ kind, actorId: record.sellerId, entityType: 'boost', entityId: record._id, countryId: record.countryId, permission: 'manage_boosts',
        title: 'Nouvelle demande de boost', message: 'Une demande de boost attend votre décision.', deepLink: `/admin/boost-management?tab=requests&status=PENDING&requestId=${enc(record)}`,
        actionRequired: true, actionType: 'APPROVE', validationType: 'boostApproval' });
    case 'shop-conversion-submitted':
      record = await ShopConversionRequest.findById(recordId).select('user countryId status').lean();
      if (!record || record.status !== 'pending') return 0;
      return sendStaffEvent({ kind, actorId: record.user, entityType: 'shopConversionRequest', entityId: record._id, countryId: record.countryId,
        permission: 'manage_sellers', roleScope: 'admin', title: 'Nouvelle demande de boutique', message: 'Une demande de conversion en boutique attend votre examen.',
        deepLink: `/admin/users?shopConversionRequestId=${enc(record)}`, actionRequired: true, actionType: 'APPROVE', validationType: 'shopConversion' });
    case 'global-notification-submitted':
      record = await GlobalNotificationRequest.findById(recordId).select('sellerId countryId status').lean();
      if (!record || record.status !== 'PENDING') return 0;
      return sendStaffEvent({ kind, actorId: record.sellerId, entityType: 'globalNotification', entityId: record._id, countryId: record.countryId,
        permission: 'manage_settings', roleScope: 'admin', title: 'Campagne à valider', message: 'Une demande de diffusion attend votre validation.',
        deepLink: `/admin/global-notifications?requestId=${enc(record)}`, actionRequired: true, actionType: 'APPROVE', validationType: 'sponsoredAds' });
    case 'delivery-application-submitted':
      record = await DeliveryGuyApplication.findById(recordId).select('user countryId status').lean();
      if (!record || record.status !== 'pending') return 0;
      return sendStaffEvent({ kind, actorId: record.user, entityType: 'user', entityId: record._id, countryId: record.countryId, permission: 'manage_delivery',
        title: 'Nouvelle candidature livreur', message: 'Un dossier de candidature livreur attend votre examen.',
        deepLink: `/admin/delivery-guys?tab=applications&applicationId=${enc(record)}`, actionRequired: true, validationType: 'deliveryOps' });
    case 'video-moderation': {
      record = await ProductVideo.findById(recordId).select('seller product countryId status updatedAt').lean();
      if (!record || record.status !== 'pending') return resolveValidationTaskNotifications({ entityType: 'product_video', entityId: recordId, actorId, validationType: 'other' });
      if (closeOnly || staleVersion(record, eventVersion)) return 0;
      const product = record.countryId ? null : await Product.findById(record.product).select('countryId').lean();
      return sendStaffEvent({ kind, actorId: record.seller, entityType: 'product_video', entityId: record._id, countryId: record.countryId || product?.countryId, permission: 'manage_products', roleScope: 'admin',
        title: 'Vidéo à modérer', message: 'Une vidéo de produit attend votre décision.', deepLink: `/admin/videos?status=pending&videoId=${enc(record)}`, actionRequired: true, eventVersion });
    }
    case 'video-report': {
      record = await ProductVideoReport.findById(recordId).select('reporter video status updatedAt').lean();
      const video = record && await ProductVideo.findById(record.video).select('countryId').lean();
      if (!record || !video || !['open','reviewing'].includes(record.status)) return resolveValidationTaskNotifications({ entityType: 'video_report', entityId: recordId, actorId, validationType: 'other' });
      if (closeOnly || staleVersion(record, eventVersion)) return 0;
      return sendStaffEvent({ kind, actorId: record.reporter, entityType: 'video_report', entityId: record._id, countryId: video.countryId, permission: 'manage_products', roleScope: 'admin',
        title: 'Signalement vidéo à examiner', message: 'Un signalement de contenu attend votre examen.', deepLink: `/admin/videos?tab=reports&reportId=${enc(record)}`, actionRequired: true, eventVersion });
    }
    case 'parcel-assignment':
    case 'delivery-assignment':
    case 'shopping-assignment': {
      const parcel = kind === 'parcel-assignment', shopping = kind === 'shopping-assignment';
      const model = parcel ? ParcelRequest : shopping ? BuyForMeOrder : DeliveryRequest;
      const entityType = parcel ? 'parcel_request' : shopping ? 'shopping_order' : 'deliveryRequest';
      record = await model.findById(recordId).select('requesterId customerId sellerId countryId status assignedDeliveryGuyId assignmentStatus paymentMethod paymentStatus payment.status updatedAt').lean();
      const pending = record && (shopping ? record.status === 'SEARCHING_DRIVER' && record.payment?.status === 'PAID'
        : (record.status === 'PENDING' || (record.status === 'ACCEPTED' && (!record.assignedDeliveryGuyId || record.assignmentStatus === 'REJECTED'))) &&
          (!parcel || record.paymentMethod === 'COD' || record.paymentStatus === 'PAID'));
      if (!pending) return resolveValidationTaskNotifications({ entityType, entityId: recordId, actorId, validationType: 'deliveryOps' });
      if (closeOnly || staleVersion(record, eventVersion)) return 0;
      return sendStaffEvent({ kind, actorId: record.requesterId || record.customerId || record.sellerId, entityType, entityId: record._id, countryId: record.countryId,
        permission: 'manage_delivery', title: parcel ? 'Course colis à affecter' : shopping ? 'Achat à affecter' : 'Livraison à traiter',
        message: 'Une demande de course nécessite l’intervention de votre équipe.',
        deepLink: parcel ? `/admin/parcel-requests?requestId=${enc(record)}` : shopping ? `/admin/buy-for-me?orderId=${enc(record)}` : `/admin/delivery-requests?requestId=${enc(record)}`,
        actionRequired: true, validationType: 'deliveryOps', eventVersion });
    }
    case 'pawapay-finalization-failed':
      record = await PawaPayCheckout.findOne({ checkoutId: recordId }).select('checkoutId user countryId paymentState autoValidationState').lean();
      if (!record || record.paymentState !== 'CONFIRMED' || record.autoValidationState !== 'FAILED') return 0;
      return sendStaffEvent({ kind, actorId: record.user, entityType: 'payment', entityId: record.checkoutId, countryId: record.countryId,
        permission: 'verify_payments', roleScope: 'admin', title: 'Paiement PawaPay à rapprocher', message: 'Le prestataire a confirmé un paiement mais sa finalisation automatique nécessite une vérification.',
        deepLink: `/admin/pawapay?queue=failed&search=${encodeURIComponent(record.checkoutId)}`, actionRequired: true, actionType: 'VERIFY', validationType: 'other' });
    case 'pawapay-finalization-resolved':
      record = await PawaPayCheckout.findOne({ checkoutId: recordId }).select('checkoutId user autoValidationState').lean();
      if (!record || record.autoValidationState !== 'COMPLETED') return 0;
      return resolveValidationTaskNotifications({ entityType: 'payment', entityId: record.checkoutId, actorId: record.user, validationType: 'other' });
    case 'payout-updated': {
      record = await SellerPayout.findOne({ payoutId: recordId }).select('_id seller countryId payoutId status').lean();
      if (!record || (expectedStatus && record.status !== expectedStatus)) return 0;
      const actionable = ['FAILED','NEEDS_ATTENTION'].includes(record.status);
      if (['COMPLETED','CANCELLED'].includes(record.status)) {
        await resolveValidationTaskNotifications({ entityType: 'seller_payout', entityId: id(record), validationType: 'other', actorId: record.seller });
      }
      if (!actionable && record.status !== 'COMPLETED') return 0;
      const count = await sendStaffEvent({ kind: actionable ? 'payout-action-needed' : 'payout-completed',
        actorId: record.seller, entityType: 'seller_payout', entityId: record._id, countryId: record.countryId,
        permission: 'verify_payments', title: actionable ? 'Versement vendeur à vérifier' : 'Versement vendeur confirmé',
        message: actionable ? 'Un versement vendeur nécessite un rapprochement.' : 'Un versement vendeur est confirmé.',
        deepLink: `/admin/seller-payouts?search=${encodeURIComponent(record.payoutId)}`, actionRequired: actionable, validationType: 'other' });
      // A seller sees only the status of their own payout and never provider
      // details / phone / transaction references in a push.
      if (record.status === 'COMPLETED' || record.status === 'FAILED') {
        const title = record.status === 'COMPLETED' ? 'Votre versement est confirmé' : 'Votre versement est en cours de traitement';
        const message = record.status === 'COMPLETED' ? 'Consultez vos versements pour voir le détail.' : 'Un versement nécessite une vérification de notre équipe.';
        await createNotification({ userId: record.seller, actorId: record.seller, allowSelf: true, type: 'seller_payout_update',
          countryId: record.countryId, entityType: 'seller_payout', entityId: id(record), title, message, metadata: { title, message },
          deepLink: '/my/settlements', actionLink: '/my/settlements', dedupeKey: `seller-payout-${id(record)}-${record.status}`, dedupeOnce: true, throwOnError: true });
      }
      return count;
    }
    case 'settlement-blocked':
      record = await SellerSettlement.findOne({ order: recordId }).select('_id order countryId seller status failureReason').lean();
      if (!record || record.status !== 'BLOCKED' || !String(record.failureReason || '').includes('limite de versement')) return 0;
      return sendStaffEvent({ kind, actorId: record.seller, entityType: 'seller_settlement', entityId: record._id, countryId: record.countryId,
        permission: 'verify_payments', title: 'Versement vendeur bloqué', message: 'Un versement dépasse le plafond du prestataire et nécessite un examen.',
        deepLink: `/admin/orders?orderId=${enc(record.order)}`, actionRequired: true, validationType: 'other' });
    case 'settlement-unblocked':
      record = await SellerSettlement.findOne({ order: recordId }).select('_id order seller status').lean();
      if (!record || record.status === 'BLOCKED') return 0;
      return resolveValidationTaskNotifications({ entityType: 'seller_settlement', entityId: id(record), actorId: record.seller, validationType: 'other' });
    default: return 0;
  }
}

// If the reviewer finishes while a submission is being delivered, close a
// just-created task as well. Separate terminal jobs handle the reverse order.
export async function processAdminEvent(data) {
  const count = await processAdminEventInternal(data);
  if (!count || typeof count !== 'number') return count;
  const terminals = {
    'listing-payment-submitted': 'listing-payment-resolved',
    'topup-submitted': 'topup-resolved',
    'complaint-created': 'complaint-resolved',
    'pawapay-finalization-failed': 'pawapay-finalization-resolved'
  };
  const terminal = terminals[data.kind];
  if (terminal) await processAdminEventInternal({ ...data, kind: terminal });
  if (['video-moderation','video-report','parcel-assignment','delivery-assignment','shopping-assignment'].includes(data.kind))
    await processAdminEventInternal({ ...data, closeOnly: true });
  return count;
}

export function dispatchAdminEvent(kind, recordId, extra = {}) {
  if (!id(recordId)) return Promise.resolve(null);
  const data = { kind, recordId: id(recordId), ...(extra.actorId ? { actorId: id(extra.actorId) } : {}),
    ...(extra.expectedStatus ? { expectedStatus: extra.expectedStatus } : {}),
    ...(extra.eventVersion ? { eventVersion: String(extra.eventVersion) } : {}) };
  // Never await or throw a delivery error in a committed signup / listing /
  // payment. The same handler executes via durable queue or local fallback.
  return dispatchSideEffect('admin-event', data, () => processAdminEvent(data), {
    label: 'admin_event_notification', jobId: `admin-event-${kind}-${data.recordId}${data.expectedStatus ? '-' + data.expectedStatus : ''}${data.eventVersion ? '-' + data.eventVersion : ''}`
  });
}

// Each persisted transition gets a stable job key; retrying the same write
// does not generate another task. A later re-assignment cycle can alert again.
export const syncAdminQueueEvent = (kind, record, actorId = null) =>
  dispatchAdminEvent(kind, record?._id || record, { actorId, eventVersion: record?.updatedAt ? new Date(record.updatedAt).getTime() : 'initial' });
