import mongoose from 'mongoose';
import { buildSearchRegex, MAX_SEARCH_LENGTH } from './searchText.js';

export const PAWAPAY_ADMIN_QUEUES = ['recent', 'failed', 'stuck'];
export const PAWAPAY_PENDING = ['WAITING_PAYMENT', 'PROCESSING'];
export const PAWAPAY_FAILED_COMPLETION = { status: 'COMPLETED', paymentState: 'CONFIRMED', autoValidationState: 'FAILED' };
const statuses = ['CREATED', 'WAITING_PAYMENT', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED', 'CANCELLED'];
export const PAWAPAY_ADMIN_PROJECTION = '_id checkoutId user amount currency status paymentState autoValidationState autoValidationError purpose product createdAt updatedAt confirmedAt lastProviderStatusCheckAt providerTransactionId depositId actionContext.kind completionResult.orderIds completionResult.entityId completionResult.actionKind completionResult.successPath';
export function castPawaPayScope(scope = {}) {
  if (!scope.countryId) return {};
  const cast = value => new mongoose.Types.ObjectId(value);
  return { countryId: scope.countryId.$in ? { $in: scope.countryId.$in.map(cast) } : cast(scope.countryId) };
}
export function normalizePawaPayQueue(query = {}) {
  if (!PAWAPAY_ADMIN_QUEUES.includes(query.queue)) return null;
  const page = Math.max(1, Math.min(1_000_000, Math.floor(Number(query.page) || 1)));
  const limit = Math.max(1, Math.min(50, Math.floor(Number(query.limit) || 15)));
  const rawSearch = typeof query.search === 'string' ? query.search.trim().slice(0, MAX_SEARCH_LENGTH) : '';
  return { queue: query.queue, page, limit, matcher: buildSearchRegex(rawSearch), status: statuses.includes(query.status) ? query.status : null };
}
export const stuckCheckoutFilter = now => ({ status: { $in: PAWAPAY_PENDING }, createdAt: { $lt: new Date(now.getTime() - 15 * 60 * 1000) } });
export function buildPawaPayQueueFilter(scope, options, now, matchingUsers = []) {
  const query = { ...scope };
  if (options.queue === 'failed') Object.assign(query, PAWAPAY_FAILED_COMPLETION);
  if (options.queue === 'stuck') Object.assign(query, stuckCheckoutFilter(now));
  if (options.queue === 'recent' && options.status) query.status = options.status;
  if (options.matcher) query.$or = [
    ...['checkoutId', 'providerTransactionId', 'depositId', 'purpose'].map(field => ({ [field]: options.matcher })),
    { user: { $in: matchingUsers } }
  ];
  return query;
}
export function summarizePawaPayMoney(rows = []) {
  const currencies = rows.map(row => ({ currency: row._id || 'UNKNOWN', amount: Number(row.amount || 0) })).sort((a,b)=>a.currency.localeCompare(b.currency));
  return { count: rows.reduce((sum,row)=>sum+Number(row.count || 0),0),
    total: currencies.length < 2 ? (currencies[0]?.amount ?? 0) : null, amounts: currencies };
}
export function summarizePawaPayStatus(rows = []) {
  const groups = new Map();
  for (const row of rows) {
    const status = row._id?.status || 'UNKNOWN';
    const prior = groups.get(status) || [];
    prior.push({ _id: row._id?.currency, count: row.count, amount: row.amount });
    groups.set(status, prior);
  }
  return Object.fromEntries([...groups].map(([status, values]) => {
    const summary = summarizePawaPayMoney(values);
    return [status, { count: summary.count, amount: summary.total, amounts: summary.amounts }];
  }));
}
