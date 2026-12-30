import { describe, it, expect } from 'vitest';
import { isGenuineReviewPurchase, isNewReviewReminderEligible, reviewCompletionEvidenceAt, shouldMarkReviewReminderEligibility, qualifyingReviewPurchaseFilter } from './reviewPurchaseEligibility.js';

const completedAt = new Date('2026-12-30T10:00:00Z');
const valid = { status: 'completed', customerModel: 'User', totalAmount: 10000, paidAmount: 7000, cashCollectedAmount: 3000, clientDeliveryConfirmedAt: completedAt };
describe('verified purchase eligibility', () => {
  it('requires real paid fulfilment, including cash recorded by existing order logic', () => {
    expect(isGenuineReviewPurchase(valid)).toBe(true);
    expect(reviewCompletionEvidenceAt(valid)).toEqual(completedAt);
    expect(isGenuineReviewPurchase({ ...valid, cashCollectedAmount: 2999 })).toBe(false);
    expect(isGenuineReviewPurchase({ ...valid, totalAmount: 0 })).toBe(false);
  });
  it.each(['delivery_proof_submitted','delivered','installment_paid','pending','cancelled'])('does not accept %s', status => {
    expect(isGenuineReviewPurchase({ ...valid, status })).toBe(false);
  });
  it('rejects a force-close or submitted proof without verified receipt', () => {
    expect(isGenuineReviewPurchase({ ...valid, clientDeliveryConfirmedAt: null, completedAt, deliveryStatus: 'submitted', escrowStatus: 'RELEASED', escrowReleaseReason: 'ADMIN_FORCE' })).toBe(false);
  });
  it('accepts a confirmed pickup, verified final delivery, or actual normal escrow release', () => {
    expect(isGenuineReviewPurchase({ ...valid, status: 'picked_up_confirmed' })).toBe(true);
    expect(isGenuineReviewPurchase({ ...valid, clientDeliveryConfirmedAt: null, deliveredAt: completedAt, deliveryStatus: 'verified' })).toBe(true);
    expect(isGenuineReviewPurchase({ ...valid, clientDeliveryConfirmedAt: null, completedAt, escrowStatus: 'RELEASED', escrowReleaseReason: 'AUTO_RELEASE' })).toBe(true);
  });
  it.each([{isDraft:true},{customerModel:'GuestCheckout'},{disputeOpened:true},{refundStatus:'pending'},{refundStatus:'processed'},{refundAmount:1},{cancellationRefundRequired:true},{installmentRefundRequired:true}])('excludes %o', exception => {
    expect(isGenuineReviewPurchase({ ...valid, ...exception })).toBe(false);
  });
  it('permits historic legitimate manual reviews but never backfills reminders', () => {
    expect(isNewReviewReminderEligible(valid)).toBe(false);
    expect(isNewReviewReminderEligible({ ...valid, reviewReminderEligibleAt: completedAt })).toBe(true);
    expect(shouldMarkReviewReminderEligibility({ ...valid, isModified: field => field==='updatedAt' })).toBe(false);
    expect(shouldMarkReviewReminderEligibility({ ...valid, isNew:true,isModified:()=>true })).toBe(false);
    expect(shouldMarkReviewReminderEligibility({ ...valid,isModified:field=>field==='status' })).toBe(true);
    expect(shouldMarkReviewReminderEligibility({ ...valid,reviewReminderEligibleAt:completedAt,isModified:()=>true })).toBe(false);
    expect(qualifyingReviewPurchaseFilter()).not.toHaveProperty('reviewReminderEligibleAt');
  });
});
