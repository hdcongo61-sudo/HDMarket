import { afterEach, describe, expect, it, vi } from 'vitest';
import { updateProduct } from './productController.js';
import Product from '../models/productModel.js';
import User from '../models/userModel.js';
import ListingFeePayment from '../models/listingFeePaymentModel.js';
import ProhibitedWord from '../models/prohibitedWordModel.js';
import ProductAuditLog from '../models/productAuditLogModel.js';
import Payment from '../models/paymentModel.js';
import PawaPayCheckout from '../models/pawapayCheckoutModel.js';
import { getListingCommissionRate } from '../services/listingCommissionService.js';
import * as tagService from '../services/tagService.js';
import * as cache from '../utils/cache.js';
vi.mock('../services/listingCommissionService.js', () => ({ getListingCommissionRate: vi.fn() }));
vi.mock('../services/favoriteProductUpdateService.js', () => ({ buildFavoriteProductSnapshot: vi.fn(), notifyFavoritersOfProductUpdate: vi.fn() }));
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });
const attribute = price => ({ key: 'color', name: 'Couleur', type: 'select', options: ['Blue'], optionPrices: { blue: price }, optionImages: { blue: 0 } });
const createProduct = extra => ({
  _id: 'listing', user: 'seller', status: 'approved', slug: 'listing', title: 'Listing', description: 'Démo', category: 'Maison',
  countryId: 'congo', price: 100000, discount: 0, approvedPrice: 100000, listingPriceVersion: 2,
  listingFeeRate: 0.03, listingFeePaid: 3000, listingFeeRequired: 3000, listingFeeStatus: 'PAID', listingFeeSettled: true,
  images: ['https://example.test/blue.png'], attributes: [attribute(100000)],
  save: vi.fn(), isModified: vi.fn(() => false), ...extra
});
const response = () => { const res = { status: vi.fn(() => res), json: vi.fn(() => res) }; return res; };
const edit = async (product, body, { existingPending = null, manualPending = null, providerPending = null } = {}) => {
  vi.spyOn(Product, 'findOne').mockReturnValue({ select: async () => product });
  vi.spyOn(User, 'findById').mockReturnValue({ select: async () => ({ accountType: 'shop', shopVerified: true }) });
  vi.spyOn(ProhibitedWord, 'find').mockReturnValue({ lean: async () => [] });
  vi.spyOn(ProductAuditLog, 'create').mockResolvedValue({});
  vi.spyOn(ListingFeePayment, 'findOne').mockResolvedValue(existingPending);
  const create = vi.spyOn(ListingFeePayment, 'create').mockResolvedValue({});
  const cancel = vi.spyOn(ListingFeePayment, 'updateMany').mockResolvedValue({ matchedCount: 1 });
  vi.spyOn(ListingFeePayment, 'updateOne').mockResolvedValue({ matchedCount: 1 });
  vi.spyOn(Payment, 'exists').mockResolvedValue(manualPending);
  vi.spyOn(PawaPayCheckout, 'exists').mockResolvedValue(providerPending);
  vi.spyOn(cache, 'invalidateProductCache').mockResolvedValue();
  vi.spyOn(tagService, 'getEntityTags').mockResolvedValue([]);
  getListingCommissionRate.mockResolvedValue(3);
  const res = response(), next = vi.fn();
  await updateProduct({ params: { id: 'listing' }, user: { id: 'seller', role: 'user' }, body, files: {} }, res, next);
  return { res, next, create, cancel };
};
describe('seller pricing edits', () => {
  it('stages increased variant prices and keeps old public offers until top-up', async () => {
    const product = createProduct({});
    const { next, create } = await edit(product, { attributes: [attribute(200000)] });
    expect(next).not.toHaveBeenCalled();
    expect(product.attributes[0].optionPrices.blue).toBe(100000);
    expect(product.pendingListingAttributes[0].optionPrices.blue).toBe(200000);
    expect(product).toMatchObject({ price: 100000, pendingPrice: 100000, listingPriceVersion: 3, listingFeeRequired: 6000, listingFeeRemaining: 3000, requiresAdditionalPayment: true, listingFeeStatus: 'PAYMENT_REQUIRED' });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ listingPriceVersion: 3, requiredFee: 6000, remainingFee: 3000, newPrice: 100000 }));
  });
  it('raises revision but does not require top-up for a lower approved price', async () => {
    const product = createProduct({});
    const { next, create } = await edit(product, { price: 90000, attributes: [attribute(90000)] });
    expect(next).not.toHaveBeenCalled();
    expect(product.price).toBe(90000);
    expect(product.listingPriceVersion).toBe(3);
    expect(product.requiresAdditionalPayment).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });
  it('blocks price edits while payment in review without saving', async () => {
    const product = createProduct({ status: 'pending', listingFeeSettled: false, listingFeeStatus: 'UNDER_REVIEW' });
    const { res, create } = await edit(product, { price: 200000 });
    expect(res.status).toHaveBeenCalledWith(409);
    expect(product.save).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
  it('does not allow a disabled formerly approved listing to bypass top-up', async () => {
    const product = createProduct({ status: 'disabled', lastStatusBeforeDisable: 'approved' });
    const { next, create } = await edit(product, { price: 200000 });
    expect(next).not.toHaveBeenCalled();
    expect(product).toMatchObject({ status: 'disabled', price: 100000, pendingPrice: 200000, requiresAdditionalPayment: true });
    expect(create).toHaveBeenCalledOnce();
  });
  it('blocks simultaneous gallery and staged variant pricing changes before save', async () => {
    const product = createProduct({});
    const { res } = await edit(product, { attributes: [attribute(200000)], stagedImageKeys: JSON.stringify(['staged-photo']) });
    expect(res.status).toHaveBeenCalledWith(409);
    expect(product.save).not.toHaveBeenCalled();
  });
});
