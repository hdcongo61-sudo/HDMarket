// The review service never infers delivery from a seller's submitted proof or
// the presence of an order alone. These statuses are final buyer-facing ones.
export const REVIEW_TERMINAL_STATUSES = ['completed', 'confirmed_by_client', 'picked_up_confirmed'];
export const REVIEW_REFUND_EXCLUSIONS = ['pending', 'processed', 'failed'];
const dateOf = value => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
};

export const reviewCompletionEvidenceAt = (order = {}) => {
  if (!REVIEW_TERMINAL_STATUSES.includes(order.status)) return null;
  const confirmed = dateOf(order.clientDeliveryConfirmedAt);
  if (confirmed) return confirmed;
  if (order.deliveryStatus === 'verified') {
    return dateOf(order.completedAt) || dateOf(order.deliveredAt) || dateOf(order.deliveryDate);
  }
  // Buyer-confirmed or automatic escrow release records an independently
  // completed fulfilment, unlike a manual force-close without evidence.
  if (order.status === 'completed' && order.escrowStatus === 'RELEASED' &&
      ['BUYER_CONFIRMED', 'AUTO_RELEASE'].includes(order.escrowReleaseReason)) return dateOf(order.completedAt);
  return null;
};

export const isGenuineReviewPurchase = (order = {}) => {
  if (!order || order.isDraft || order.customerModel === 'GuestCheckout' || order.disputeOpened ||
      order.cancellationRefundRequired || order.installmentRefundRequired ||
      REVIEW_REFUND_EXCLUSIONS.includes(order.refundStatus) || Number(order.refundAmount || 0) > 0) return false;
  const total = Number(order.totalAmount || 0);
  const paid = Number(order.paidAmount || 0) + Number(order.cashCollectedAmount || 0);
  return total > 0 && paid >= total && Boolean(reviewCompletionEvidenceAt(order));
};

export const isNewReviewReminderEligible = order =>
  isGenuineReviewPurchase(order) && Boolean(dateOf(order.reviewReminderEligibleAt));

export const reviewCompletionDateExpression = {
  $ifNull: ['$clientDeliveryConfirmedAt', '$completedAt', '$deliveredAt', '$deliveryDate', null]
};

// Central filter for verified badges and permission to review a product;
// all reviewer/shop/product constraints are added by callers.
export const qualifyingReviewPurchaseFilter = () => ({
  isDraft: { $ne: true },
  customerModel: { $ne: 'GuestCheckout' },
  status: { $in: REVIEW_TERMINAL_STATUSES },
  disputeOpened: { $ne: true }, cancellationRefundRequired: { $ne: true }, installmentRefundRequired: { $ne: true },
  refundStatus: { $nin: REVIEW_REFUND_EXCLUSIONS },
  totalAmount: { $gt: 0 },
  $and: [
    { $or: [{ refundAmount: null }, { refundAmount: { $lte: 0 } }] },
    { $expr: { $gte: [{ $add: [{ $ifNull: ['$paidAmount', 0] }, { $ifNull: ['$cashCollectedAmount', 0] }] }, '$totalAmount'] } },
    { $or: [
      { clientDeliveryConfirmedAt: { $type: 'date' } },
      { deliveryStatus: 'verified', $or: [{ completedAt: { $type: 'date' } }, { deliveredAt: { $type: 'date' } }, { deliveryDate: { $type: 'date' } }] },
      { status: 'completed', escrowStatus: 'RELEASED', escrowReleaseReason: { $in: ['BUYER_CONFIRMED', 'AUTO_RELEASE'] }, completedAt: { $type: 'date' } }
    ] }
  ]
});

export const REVIEW_PURCHASE_FIELDS = 'status customerModel isDraft disputeOpened cancellationRefundRequired installmentRefundRequired refundStatus refundAmount totalAmount paidAmount cashCollectedAmount clientDeliveryConfirmedAt deliveryStatus deliveredAt deliveryDate completedAt escrowStatus escrowReleaseReason';
export const REVIEW_REMINDER_FIELDS = `${REVIEW_PURCHASE_FIELDS} reviewReminderEligibleAt reviewReminderSentAt reviewReminderCount reviewStatus reviewReminderDisabled reminderState.reviewReminderSentAt reminderState.experienceReminderSentAt`;

// Called only for a real completion/payment transition in a hydrated document.
// Old orders are deliberately not backfilled by a scheduler or read.
export const shouldMarkReviewReminderEligibility = order => !order.isNew && !order.reviewReminderEligibleAt &&
  isGenuineReviewPurchase(order) &&
  ['status', 'completedAt', 'clientDeliveryConfirmedAt', 'paidAmount', 'cashCollectedAmount'].some(field => order.isModified(field));
