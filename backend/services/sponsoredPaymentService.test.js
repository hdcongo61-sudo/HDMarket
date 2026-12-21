import { afterEach, expect, it, vi } from 'vitest';
import Order from '../models/orderModel.js';
import { quoteSponsoredCheckout } from './sponsoredPaymentService.js';

afterEach(() => vi.restoreAllMocks());
it('rejects malformed group references before they can become MongoDB query operators', async () => {
  const find = vi.spyOn(Order, 'find').mockImplementation(() => { throw new Error('Unexpected database query'); });
  for (const groupId of [{ $ne: '' }, { $regex: '.*' }, ['group'], '', '   ', 'x'.repeat(201)]) {
    await expect(quoteSponsoredCheckout({ groupId, kind: 'SPONSORSHIP_ACCEPT', userId: 'payer', amount: 2500 }))
      .rejects.toMatchObject({ status: 400 });
  }
  expect(find).not.toHaveBeenCalled();
});

it('quotes all goods across sellers and includes their delivery fees', async () => {
  const { sponsorshipAmounts } = await import('./sponsoredPaymentService.js');
  const orders = [{ _id: 'a', totalAmount: 11000, deliveryFeeTotal: 1000 },
    { _id: 'b', totalAmount: 3200, deliveryFeeTotal: 200 }];
  expect(sponsorshipAmounts(orders, 'full').amount).toBe(14200);
  await expect(quoteSponsoredCheckout({ groupId: 'group', kind: 'SPONSORSHIP_ACCEPT',
    paymentOption: 'deposit' })).rejects.toMatchObject({ status: 400 });
});
