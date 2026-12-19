import { afterEach, expect, it, vi } from 'vitest';
import Cart from '../models/cartModel.js';
import Product from '../models/productModel.js';
import { prepareDirectCheckout } from './cartController.js';

afterEach(() => vi.restoreAllMocks());

const selection = value => ({ productId: 'C', quantity: 2, selectedAttributes: [{ name: 'Size', value }] });
async function prepare(directItems, cartSelection = false) {
  const product = {
    _id: 'C', countryId: 'CG', currency: 'XAF', listingFeeSettled: true,
    attributes: [{ name: 'Size', type: 'select', options: ['S', 'L'], optionOutOfStock: { s: true } }]
  };
  vi.spyOn(Product, 'find').mockReturnValue({ select: () => ({ populate: async () => [product] }) });
  const req = { user: { _id: "buyer" }, body: { directItems, cartSelection, paymentPercent: 100 }, countryContext: { countryId: 'CG', currency: { code: 'XAF' } } };
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  await prepareDirectCheckout(req, res, next);
  return { req, res, next };
}

it('rejects a checkout when a selected cart quantity changed', async () => {
  vi.spyOn(Cart, 'findOne').mockReturnValue({ lean: async () => ({ items: [
    { product: 'C', quantity: 3, selectedAttributes: selection('L').selectedAttributes }
  ] }) });
  const { next, res } = await prepare([selection('L')], true);
  expect(res.status).toHaveBeenCalledWith(409);
  expect(next).not.toHaveBeenCalled();
});

it('checks out the selected variant only', async () => {
  vi.spyOn(Cart, 'findOne').mockReturnValue({ lean: async () => ({ items: [
    { product: 'A', quantity: 1 },
    { product: 'C', quantity: 2, selectedAttributes: selection('L').selectedAttributes }
  ] }) });
  const { next, req } = await prepare([selection('L')], true);
  expect(next).toHaveBeenCalledWith();
  expect(req.purchasedLines).toEqual([selection('L')]);
  expect(req.directCart.items).toHaveLength(1);
});

it('passes only selected product data to checkout and leaves payment fields for validation', async () => {
  const { req, next } = await prepare([{ ...selection('L'), price: 1 }]);
  expect(next).toHaveBeenCalledWith();
  expect(req.body).toEqual({ paymentPercent: 100 });
  expect(req.directCart.items).toEqual([{ product: 'C', quantity: 2, selectedAttributes: selection('L').selectedAttributes }]);
});

it.each([
  { items: [selection('S')] },
  { items: [selection('L'), selection('L')] },
  { items: [selection('L'), { ...selection('L'), productId: 'A' }] }
])('rejects unavailable, duplicate or mixed selections $items', async ({ items }) => {
  const { req, res, next } = await prepare(items);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(next).not.toHaveBeenCalled();
  expect(req.directCart).toBeUndefined();
});
