import Order from '../models/orderModel.js';
import { MARKETING_SOURCES, MARKETING_EVIDENCE } from '../utils/marketingAttribution.js';

// Only real non-draft order records whose payment is recorded are eligible.
// No assumed visits, provider-side click totals, ad spend or ROAS.
export const computeMarketingAcquisition = async ({ since = new Date(Date.now() - 30 * 86400000), now = new Date() } = {}) => {
  const eligible = {
    createdAt: { $gte: since, $lte: now },
    isDraft: { $ne: true },
    paidAmount: { $gt: 0 },
    paymentStatus: { $in: ['PARTIAL', 'PAID_FULL'] },
    'acquisition.marketing.source': { $in: MARKETING_SOURCES },
    'acquisition.marketing.evidence': { $in: MARKETING_EVIDENCE }
  };
  const cancellation = { $or: [
    { $eq: ['$status', 'cancelled'] },
    { $in: ['$refundStatus', ['pending', 'processed', 'failed']] },
    { $eq: ['$cancellationRefundRequired', true] }
  ] };
  const rows = await Order.aggregate([
    { $match: eligible },
    { $group: {
      _id: {
        source: '$acquisition.marketing.source',
        medium: '$acquisition.marketing.medium',
        campaign: { $ifNull: ['$acquisition.marketing.campaign', ''] },
        evidence: '$acquisition.marketing.evidence',
        currency: { $ifNull: ['$currency', 'INCONNUE'] }
      },
      paymentRecorded: { $sum: 1 },
      completed: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'completed'] }, { $not: [cancellation] }] }, 1, 0] } },
      cancelledOrRefund: { $sum: { $cond: [cancellation, 1, 0] } },
      grossPaidExcludingCancellation: { $sum: { $cond: [cancellation, 0, '$paidAmount'] } }
    } },
    { $sort: { paymentRecorded: -1, '_id.source': 1, '_id.campaign': 1 } },
    // Bounded result payload. The caller labels this as the most frequent rows.
    { $limit: 30 }
  ]);
  return { since: since.toISOString(), until: now.toISOString(), rows: rows.map(row => ({
    ...row._id,
    paymentRecorded: row.paymentRecorded,
    completed: row.completed,
    cancelledOrRefund: row.cancelledOrRefund,
    grossPaidExcludingCancellation: row.grossPaidExcludingCancellation
  })) };
};
