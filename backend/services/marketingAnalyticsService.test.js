import { afterEach, describe, expect, it, vi } from 'vitest';
import Order from '../models/orderModel.js';
import { computeMarketingAcquisition } from './marketingAnalyticsService.js';
afterEach(() => vi.restoreAllMocks());
describe('reported campaign order analytics', () => {
  it('qualifies actual paid non-drafts, groups by currency and never returns customer information or invented visits', async () => {
    const now = new Date('2026-12-30T00:00:00.000Z');
    const since = new Date('2026-11-30T00:00:00.000Z');
    const summary = { source: 'facebook', medium: 'paid_social', evidence: 'utm', campaign: 'lancement_hdmarket', currency: 'XAF' };
    const aggregate = vi.spyOn(Order, 'aggregate').mockResolvedValue([{ _id: summary, paymentRecorded: 3, completed: 1, cancelledOrRefund: 1, grossPaidExcludingCancellation: 50000 }]);
    const result = await computeMarketingAcquisition({ since, now });
    expect(result.rows).toEqual([{ ...summary, paymentRecorded: 3, completed: 1, cancelledOrRefund: 1, grossPaidExcludingCancellation: 50000 }]);
    expect(aggregate.mock.calls[0][0][0].$match).toMatchObject({
      createdAt: { $gte: since, $lte: now }, isDraft: { $ne: true }, paidAmount: { $gt: 0 },
      paymentStatus: { $in: ['PARTIAL', 'PAID_FULL'] }
    });
    expect(aggregate.mock.calls[0][0][1].$group._id.currency).toEqual({ $ifNull: ['$currency', 'INCONNUE'] });
    expect(result).not.toHaveProperty('visits');
    expect(result).not.toHaveProperty('conversionRate');
  });
});
