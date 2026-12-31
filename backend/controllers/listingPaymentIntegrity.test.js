import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyPayment, rejectPayment, approveListingFeeReconciliation } from './paymentController.js';
import Product from '../models/productModel.js';
import Payment from '../models/paymentModel.js';
import { listingPriceSnapshot, listingPricingFingerprint, restoredListingStatus, saveListingWithGuard } from '../utils/listingPriceIntegrity.js';
import * as cache from '../utils/cache.js';
vi.mock('../utils/dispatchSideEffect.js', () => ({ dispatchSideEffect: vi.fn() }));
afterEach(() => vi.restoreAllMocks());
const paidListing = { _id: 'listing', user: 'seller', price: 190000, attributes: [], status: 'pending', listingFeeStatus: 'UNDER_REVIEW', listingPriceVersion: 2, payment: 'receipt' };
const receipt = { _id: 'receipt', product: { _id: 'listing' }, user: 'seller', seller: 'seller', status: 'waiting', paymentType: 'LISTING_FEE', paymentMethod: 'mobile_money',
  commissionReferencePrice: 190000, commissionBaseAmount: 190, commissionDueAmount: 190, amountPaid: 190, expectedAmount: 190, listingPriceSnapshot: listingPriceSnapshot(paidListing) };
const request = { params: { id: 'receipt' }, user: { id: 'reviewer', role: 'founder' } };
const response = () => { const res = { status: vi.fn(() => res), json: vi.fn(() => res) }; return res; };
const mockReview = (listing, payment) => {
  vi.spyOn(Payment, 'findById').mockReturnValue({ populate: async () => payment });
  vi.spyOn(Product, 'findById').mockReturnValue({ select: async () => listing });
  return vi.spyOn(Payment, 'updateOne').mockResolvedValue({ matchedCount: 1 });
};
describe('listing proof and price integrity', () => {
  it('blocks an otherwise valid listing receipt from another market before a write', async () => {
    const market='551111111111111111111111',foreign='552222222222222222222222';
    const listing={...paidListing,countryId:foreign,save:vi.fn()};
    const write=mockReview(listing,{...receipt,countryId:foreign,product:{_id:'listing',countryId:foreign}});
    const scoped={...request,user:{id:'reviewer',role:'admin',adminCountryIds:[market]}};
    const next=vi.fn();
    await verifyPayment(scoped,response(),next);
    expect(next.mock.calls[0][0]).toMatchObject({status:403});
    await rejectPayment(scoped,response(),next);
    expect(next.mock.calls[1][0]).toMatchObject({status:403});
    expect(listing.save).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
  it('blocks stale manual receipts before either mutation', async () => {
    const listing = { ...paidListing, price: 390000, listingPriceVersion: 3, save: vi.fn() };
    const write = mockReview(listing, { ...receipt });
    const next = vi.fn();
    await verifyPayment(request, response(), next);
    expect(next.mock.calls[0][0]).toMatchObject({ status: 409, code: 'LISTING_PRICE_CHANGED' });
    expect(listing.status).toBe('pending');
    expect(listing.save).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
  it.each([{ seller: 'other' }, { paymentType: 'ORDER_PAYMENT' }])('blocks unrelated receipt %j', async change => {
    const listing = { ...paidListing, save: vi.fn() };
    const write = mockReview(listing, { ...receipt, ...change });
    const res = response();
    await verifyPayment(request, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(409);
    expect(write).not.toHaveBeenCalled();
  });
  it('settles unchanged manual quote with conditional write', async () => {
    const listing = { ...paidListing, save: vi.fn() };
    const write = mockReview(listing, { ...receipt });
    const next = vi.fn();
    await verifyPayment(request, response(), next);
    expect(next).not.toHaveBeenCalled();
    expect(listing).toMatchObject({ status: 'approved', listingFeeSettled: true, listingFeePaid: 190, listingFeeRequired: 190, listingFeeRate: 0.001,
      $where: { status: 'pending', price: 190000, priceBeforeDiscount: null, listingFeeStatus: 'UNDER_REVIEW', listingPriceVersion: 2, payment: 'receipt' } });
    expect(write).toHaveBeenCalledWith({ _id: 'receipt', status: 'waiting' }, expect.objectContaining({ $set: expect.objectContaining({ status: 'verified' }) }));
  });
  it('settles a future scheduled listing without making it public',async()=>{
    const listing={...paidListing,scheduledPublishAt:new Date(Date.now()+86400000),save:vi.fn()};
    mockReview(listing,{...receipt});
    const next=vi.fn();
    await verifyPayment(request,response(),next);
    expect(next).not.toHaveBeenCalled();
    expect(listing).toMatchObject({status:'scheduled',listingFeeSettled:true,listingFeeStatus:'PAID'});
  });
  it('does not publish a scheduled listing after a delayed validation without running the guarded scheduler',async()=>{
    const listing={...paidListing,scheduledPublishAt:new Date(Date.now()-86400000),save:vi.fn()};
    mockReview(listing,{...receipt});
    await verifyPayment(request,response(),vi.fn());
    expect(listing.status).toBe('scheduled');
  });
  it('keeps disabled listing disabled even after valid manual proof', async () => {
    const listing = { ...paidListing, status: 'disabled', lastStatusBeforeDisable: 'pending', disabledByAdmin: true, save: vi.fn() };
    mockReview(listing, { ...receipt });
    await verifyPayment(request, response(), vi.fn());
    expect(listing).toMatchObject({ status: 'disabled', lastStatusBeforeDisable: 'approved', disabledByAdmin: true, listingFeeSettled: true });
  });
  it('does not rewrite verified receipt or re-enable its disabled listing', async () => {
    const listing = { ...paidListing, status: 'disabled', listingFeeSettled: true, listingPriceVersion: 5, save: vi.fn() };
    const write = mockReview(listing, { ...receipt, status: 'verified' });
    await verifyPayment(request, response(), vi.fn());
    expect(listing.save).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
  it('rejects stale receipt without rejecting the listing', async () => {
    const listing = { ...paidListing, payment: 'new-receipt', save: vi.fn() };
    const write = mockReview(listing, { ...receipt });
    const next = vi.fn();
    await rejectPayment(request, response(), next);
    expect(next.mock.calls[0][0]).toMatchObject({ status: 409 });
    expect(listing.save).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
  it('rejects current proof but preserves disabled moderation flags', async () => {
    const listing = { ...paidListing, status: 'disabled', lastStatusBeforeDisable: 'pending', disabledByAdmin: true, listingFeeRemaining: 190, save: vi.fn() };
    const write = mockReview(listing, { ...receipt });
    await rejectPayment(request, response(), vi.fn());
    expect(listing).toMatchObject({ status: 'disabled', disabledByAdmin: true, lastStatusBeforeDisable: 'rejected', listingFeeStatus: 'PAYMENT_REQUIRED' });
    expect(write).toHaveBeenCalledWith({ _id: 'receipt', status: 'waiting' }, expect.objectContaining({ $set: expect.objectContaining({ status: 'rejected' }) }));
  });
  it('supports fee-free historical receipt', async () => {
    const listing = { ...paidListing, listingPriceVersion: 0, save: vi.fn() };
    mockReview(listing, { ...receipt, listingPriceSnapshot: null, commissionReferencePrice: 190000, commissionBaseAmount: 0,
      commissionDueAmount: 0, amountPaid: 0, expectedAmount: 0, paymentMethod: 'promo' });
    const next = vi.fn(); await verifyPayment(request, response(), next);
    expect(next).not.toHaveBeenCalled();
    expect(listing).toMatchObject({ status: 'approved', listingFeeSettled: true, listingFeePaid: 0, listingFeeStatus: 'NOT_REQUIRED' });
  });
  it('guards against a changed product at commit', async () => {
    const listing = { save: vi.fn(async () => { const error = new Error('changed'); error.name = 'DocumentNotFoundError'; throw error; }) };
    await expect(saveListingWithGuard(listing, { listingPriceVersion: 4 })).rejects.toMatchObject({ status: 409 });
  });
  it('ignores cover changes but tracks variant prices and discounts', () => {
    const base = { price: 100000, attributes: [{ key: 'color', name: 'Couleur', type: 'select', options: ['Red', 'Blue'],
      optionPrices: { red: 190000, blue: 90000 }, optionDiscounts: { red: 10 }, optionImages: { red: 1, blue: 0 } }] };
    for (const [change, expected] of [[{ optionImages: { red: 0, blue: 1 } }, true], [{ optionPrices: { red: 190000, blue: 100000 } }, false], [{ optionDiscounts: { red: 20 } }, false]]) {
      expect(listingPricingFingerprint(base) === listingPricingFingerprint({...base, attributes: [{ ...base.attributes[0], ...change }]})).toBe(expected);
    }
  });
  it.each([
    [{ status: 'disabled' }, 'pending'],
    [{ status: 'disabled', lastStatusBeforeDisable: 'approved', payment: { status: 'waiting' } }, 'pending'],
    [{ status: 'disabled', lastStatusBeforeDisable: 'approved', listingFeeSettled: true }, 'approved'],
    [{ status: 'disabled', payment: { status: 'verified' } }, 'approved'],
    [{ status: 'disabled', lastStatusBeforeDisable: 'rejected', payment: { status: 'verified' } }, 'rejected']
  ])('restores safe status %j', (product, expected) => expect(restoredListingStatus(product)).toBe(expected));
});
describe('variant price top-up', () => {
  const proposed = [{ key: 'color', name: 'Couleur', options: ['Blue'], optionPrices: { blue: 390000 } }];
  const adjustment = () => ({ productId: 'listing', status: 'PENDING', submittedAt: new Date(), newPrice: 190000,
    listingPriceVersion: 4, requiredFee: 390, remainingFee: 200, amountPaid: 200, paymentMethod: 'pawapay', save: vi.fn() });
  it('publishes staged variants only when the paid top-up matches revision', async () => {
    const listing = { _id: 'listing', pendingPrice: 190000, price: 190000, pendingListingAttributes: proposed,
      pendingPriceBeforeDiscount: null, pendingDiscount: 0, listingPriceVersion: 4 };
    const update = vi.spyOn(Product, 'findOneAndUpdate').mockResolvedValue(listing);
    vi.spyOn(cache, 'invalidateProductCache').mockResolvedValue();
    const payment = adjustment();
    await approveListingFeeReconciliation({ payment, reviewerId: 'reviewer', productSnapshot: listing });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ pendingPrice: 190000, listingPriceVersion: 4,
      listingFeeRemaining: 200, listingFeeRequired: 390, listingFeeStatus: 'UNDER_REVIEW' }),
      expect.objectContaining({ $set: expect.objectContaining({ attributes: proposed, listingFeePaid: 390 }), $unset: { pendingListingAttributes: 1, priceBeforeDiscount: 1 } }), { new: true });
    expect(payment.status).toBe('APPROVED');
  });
  it('does not apply an old variant top-up when base price still matches', async () => {
    const payment = adjustment();
    vi.spyOn(Product, 'findOneAndUpdate').mockResolvedValue(null);
    vi.spyOn(Product, 'findById').mockReturnValue({ select: async () => ({
      approvedPrice: 190000, pendingPrice: null, listingFeePaid: 390, listingPriceVersion: 5
    }) });
    await expect(approveListingFeeReconciliation({ payment, reviewerId: 'reviewer' })).rejects.toMatchObject({ status: 409 });
    expect(payment.save).not.toHaveBeenCalled();
  });
});
