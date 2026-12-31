import { approvalPublicationStatus, isScheduledDraft } from './listingSchedule.js';
import crypto from 'crypto';
import { getHighestProductPrice, normalizeProductAttributes } from './productAttributes.js';
import { roundMoney } from './listingFeeUtils.js';
const stableEntries = (entries = {}) => Object.entries(entries).sort(([a], [b]) => a.localeCompare(b));
export const listingPriceVersion = product => Number(product?.listingPriceVersion || 0);
export const sameMoney = (a, b) => Math.abs(Number(a) - Number(b)) <= 0.001;
export const listingPricingFingerprint = (product = {}) => {
  // Photo order, image indices, stock and unrelated metadata do not invalidate a price.
  const options = normalizeProductAttributes(product.attributes)
    .filter(attribute => Object.keys(attribute.optionPrices || {}).length)
    .map(attribute => [attribute.key, stableEntries(attribute.optionPrices), stableEntries(attribute.optionDiscounts)])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return crypto.createHash('sha256').update(JSON.stringify([
    roundMoney(product.price), product.priceBeforeDiscount == null ? null : roundMoney(product.priceBeforeDiscount),
    roundMoney(product.discount || 0), options
  ])).digest('hex');
};
export const listingPriceSnapshot = product => ({
  version: listingPriceVersion(product),
  fingerprint: listingPricingFingerprint(product),
  referencePrice: getHighestProductPrice({ productAttributes: product.attributes, basePrice: product.price })
});
export const listingPriceConflict = (message = 'Le prix de cette annonce a changé depuis la préparation du paiement. Vérification nécessaire.') =>
  Object.assign(new Error(message), { status: 409, code: 'LISTING_PRICE_CHANGED' });
export const assertListingPriceSnapshot = (product, snapshot, legacyReference) => {
  if (snapshot?.fingerprint) {
    const current = listingPriceSnapshot(product);
    if (current.version !== Number(snapshot.version) || current.fingerprint !== snapshot.fingerprint ||
        !sameMoney(current.referencePrice, snapshot.referencePrice)) throw listingPriceConflict();
    return;
  }
  // Historical quotes have no revision. Honor their saved reference/rate, but
  // never use them after a price edit under the new protocol.
  if (listingPriceVersion(product) !== 0) throw listingPriceConflict();
  if (Number(legacyReference) > 0 && !sameMoney(
    getHighestProductPrice({ productAttributes: product.attributes, basePrice: product.price }), legacyReference
  )) throw listingPriceConflict();
};
export const listingProductGuard = product => ({
  ...(product.status !== undefined ? { status: product.status } : {}),
  ...(product.scheduledPublishAt !== undefined && product.scheduledPublishAt != null ? {scheduledPublishAt:product.scheduledPublishAt} : product.isSelected?.('scheduledPublishAt') ? {scheduledPublishAt:null} : {}),
  // Also compare actual base fields: trusted admin flash-sale changes may
  // update price without changing the seller's listing revision.
  ...(product.price !== undefined ? { price: Number(product.price) } : {}),
  ...(product.discount !== undefined ? { discount: Number(product.discount) === 0 ? { $in: [0, null] } : Number(product.discount) } : {}),
  priceBeforeDiscount: product.priceBeforeDiscount ?? null,
  listingPriceVersion: listingPriceVersion(product) === 0 ? { $in: [null, 0] } : listingPriceVersion(product),
  ...(product.listingFeeStatus !== undefined ? {
    listingFeeStatus: product.listingFeeStatus === 'NOT_REQUIRED' ? { $in: ['NOT_REQUIRED', null] } : product.listingFeeStatus
  } : {}),
  payment: product.payment?._id || product.payment || { $in: [null] },
  listingFeeCheckoutId: product.listingFeeCheckoutId || { $in: [null, ''] },
  ...(product.lastStatusBeforeDisable !== undefined ? { lastStatusBeforeDisable: product.lastStatusBeforeDisable ?? null } : {}),
  ...Object.fromEntries(['disabledByAdmin', 'disabledBySuspension', 'disabledByAccountDeactivation']
    .filter(key => product[key] !== undefined).map(key => [key, product[key] ? true : { $in: [false, null] }]))
});
// Mongoose document.save honors $where as an additional atomic update predicate.
export const saveListingWithGuard = async (product, guard) => {
  product.$where = { ...(product.$where || {}), ...guard };
  try { return await product.save(); }
  catch (error) {
    if (error?.name === 'DocumentNotFoundError' || error?.name === 'VersionError') throw listingPriceConflict();
    throw error;
  }
};
export const isVerifiedListingPayment = payment => ['verified', 'VERIFIED'].includes(payment?.status);
export const isWaitingListingPayment = payment => ['waiting', 'PENDING_PAYMENT', 'SUBMITTED', 'UNDER_REVIEW'].includes(payment?.status);
export const isRejectedListingPayment = payment => ['rejected', 'REJECTED'].includes(payment?.status);
export const isListingPayment = payment => Boolean(payment?.product && (!payment.paymentType || payment.paymentType === 'LISTING_FEE' || (payment.$isDefault?.('paymentType') && !payment.order)));
export const restoredListingStatus = product => {
  if (product.status !== 'disabled') return product.status;
  if (product.lastStatusBeforeDisable === 'rejected') return 'rejected';
  if (product.lastStatusBeforeDisable === 'pending' && !product.listingFeeSettled) return 'pending';
  if (isScheduledDraft(product)) return 'scheduled';
  return product.listingFeeSettled || isVerifiedListingPayment(product.payment) ? approvalPublicationStatus(product) : 'pending';
};
