import { expect, it, vi, afterEach } from 'vitest';
import Order from '../models/orderModel.js';
import { userDailyRecap } from './orderController.js';

afterEach(() => vi.restoreAllMocks());
it('counts placements and deliveries independently within the buyer’s local day', async () => {
  const query = { start: '2026-12-20T23:00:00Z', end: '2026-12-21T23:00:00Z' };
  const count = vi.spyOn(Order, 'countDocuments').mockResolvedValueOnce(0).mockResolvedValueOnce(2);
  vi.spyOn(Order, 'findOne').mockReturnValue({ sort: () => ({ select: () => ({ lean: async () => null }) }) });
  const res = { json: vi.fn() };
  await userDailyRecap({ user: { id: 'buyer' }, query }, res, vi.fn());
  const period = { $gte: new Date(query.start), $lt: new Date(query.end) };
  expect(count.mock.calls.map(([filter]) => filter)).toEqual([
    { customer: 'buyer', isDraft: false, createdAt: period },
    { customer: 'buyer', isDraft: false, deliveredAt: period }
  ]);
  expect(res.json).toHaveBeenCalledWith({ placed: 0, delivered: 2, latest: null });
});
