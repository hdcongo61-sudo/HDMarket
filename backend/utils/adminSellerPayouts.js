import mongoose from 'mongoose';
import { buildSearchRegex, MAX_SEARCH_LENGTH } from './searchText.js';

export const PAYOUT_STATUS_GROUPS = Object.freeze({
  attention: ['FAILED', 'NEEDS_ATTENTION'],
  processing: ['CREATED', 'PROCESSING', 'ENQUEUED'],
  completed: ['COMPLETED'],
  cancelled: ['CANCELLED'],
  history: ['COMPLETED', 'CANCELLED']
});
const validStatuses = new Set(Object.values(PAYOUT_STATUS_GROUPS).flat());

function invalidFilter(message) {
  const error = new Error(message);
  error.status = 400;
  throw error;
}
function positiveInteger(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  if (value == null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) invalidFilter('Pagination invalide.');
  return parsed;
}

export function normalizeAdminPayoutQuery(query = {}) {
  if (query.countryId != null && query.countryId !== '' &&
      (typeof query.countryId !== 'string' || !mongoose.isValidObjectId(query.countryId))) {
    invalidFilter('Pays invalide.');
  }
  const limit = positiveInteger(query.limit, 20, 100);
  const page = positiveInteger(query.page, 1, Math.floor(Number.MAX_SAFE_INTEGER / limit));
  const status = String(query.status || 'all');
  const provider = String(query.provider || 'all');
  const sort = String(query.sort || 'newest');
  if (status !== 'all' && !Object.hasOwn(PAYOUT_STATUS_GROUPS, status) && !validStatuses.has(status.toUpperCase())) {
    invalidFilter('Statut de versement invalide.');
  }
  if (provider !== 'all' && !/^[A-Z0-9_]{1,80}$/.test(provider)) invalidFilter('Opérateur invalide.');
  if (!['newest', 'oldest'].includes(sort)) invalidFilter('Tri invalide.');
  const search = query.search ?? '';
  if (typeof search !== 'string' || search.length > MAX_SEARCH_LENGTH || search.includes('\0')) {
    invalidFilter('Recherche invalide.');
  }
  const statuses = status === 'all' ? null : (Object.hasOwn(PAYOUT_STATUS_GROUPS, status) ? PAYOUT_STATUS_GROUPS[status] : [status.toUpperCase()]);
  return { page, limit, statuses, provider, sort, matcher: search.trim() ? buildSearchRegex(search) : null };
}

// MongoDB aggregation doesn't cast ids the way find/countDocuments does.
export function castAdminPayoutCountryScope(scope = {}) {
  if (!scope.countryId) return {};
  const cast = value => {
    if (!mongoose.isValidObjectId(value)) {
      const error = new Error('Le périmètre pays de ce compte n’est pas valide.');
      error.status = 403;
      throw error;
    }
    return new mongoose.Types.ObjectId(value);
  };
  return { countryId: scope.countryId.$in ? { $in: scope.countryId.$in.map(cast) } : cast(scope.countryId) };
}

export function buildAdminPayoutPagePipeline(scope, { page, limit, statuses, provider, sort, matcher }) {
  const filter = { ...scope };
  if (statuses) filter.status = { $in: statuses };
  if (provider !== 'all') filter.provider = provider;
  const order = sort === 'oldest' ? 1 : -1;
  return [
    { $match: filter },
    // Sorting on the recorded creation time and id is deterministic even
    // when multiple payouts were created in the same batch.
    { $sort: { createdAt: order, _id: order } },
    ...(matcher ? [
      // Only join seller information when searching by identity. Keep the
      // join projection bounded and never place it in the page payload.
      { $lookup: {
        from: 'users', localField: 'seller', foreignField: '_id',
        pipeline: [{ $project: { name: 1, shopName: 1, email: 1, phone: 1 } }],
        as: 'sellerSearch'
      } },
      { $match: { $or: [
        ...['payoutId', 'batchKey', 'providerTransactionId', 'phoneNumber', 'provider'].map(field => ({ [field]: matcher })),
        ...['name', 'shopName', 'email', 'phone'].map(field => ({ ['sellerSearch.' + field]: matcher }))
      ] } }
    ] : []),
    { $project: { _id: 1 } },
    { $facet: {
      items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
      metadata: [{ $count: 'total' }]
    } }
  ];
}

export function buildAdminPayoutSummaryPipeline(scope) {
  return [
    { $match: scope },
    { $group: { _id: { status: '$status', currency: '$currency' }, count: { $sum: 1 }, amount: { $sum: '$amount' } } }
  ];
}

// Counts cover the full authorized collection (not the current search/page).
// Never combine amounts of different currencies.
export function summarizeAdminPayoutRows(rows = []) {
  const summary = { total: 0, attention: 0, processing: 0, completed: 0, cancelled: 0, completedAmounts: [] };
  const currencies = new Map();
  for (const row of rows) {
    const count = Number(row.count) || 0;
    summary.total += count;
    const status = row?._id?.status;
    for (const group of ['attention', 'processing', 'completed', 'cancelled']) {
      if (PAYOUT_STATUS_GROUPS[group].includes(status)) summary[group] += count;
    }
    if (status === 'COMPLETED') {
      const currency = String(row._id?.currency || '').toUpperCase() || null;
      const amount = Number(row.amount);
      if (Number.isFinite(amount)) currencies.set(currency, (currencies.get(currency) || 0) + amount);
    }
  }
  summary.completedAmounts = Array.from(currencies, ([currency, amount]) => ({ currency, amount }));
  return summary;
}
