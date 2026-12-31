// Status of the manual boost flag, not the separate paid BoostRequest lifecycle.
const FIELDS = {
  product: { flag: 'boosted', start: 'boostStartDate', end: 'boostEndDate', changed: 'boostedAt' },
  shop: { flag: 'shopBoosted', start: 'shopBoostStartDate', end: 'shopBoostEndDate', changed: 'shopBoostedAt' }
};
export const MANUAL_BOOST_STATES = ['active', 'scheduled', 'expired', 'none'];
export const manualBoostStatus = (record, kind, now = new Date()) => {
  const { flag, start, end } = FIELDS[kind];
  if (record[flag] !== true) return 'none';
  if (record[end] != null && new Date(record[end]) < now) return 'expired';
  if (record[start] != null && new Date(record[start]) > now) return 'scheduled';
  return 'active';
};
export function manualBoostFilter(kind, status, now = new Date()) {
  const { flag, start, end } = FIELDS[kind];
  if (status === 'all') return {};
  if (status === 'none') return { [flag]: { $ne: true } };
  if (status === 'expired') return { [flag]: true, [end]: { $lt: now } };
  const endOpen = { $or: [{ [end]: null }, { [end]: { $gte: now } }] };
  if (status === 'scheduled') return { [flag]: true, [start]: { $gt: now }, $and: [endOpen] };
  if (status === 'active') return { [flag]: true, $and: [{ $or: [{ [start]: null }, { [start]: { $lte: now } }] }, endOpen] };
  throw new Error('Unknown manual boost status');
}
export async function countManualBoosts(Model, base, kind, now = new Date()) {
  const counts = await Promise.all(MANUAL_BOOST_STATES.map(status =>
    Model.countDocuments({ $and: [base, manualBoostFilter(kind, status, now)] })
  ));
  return { ...Object.fromEntries(MANUAL_BOOST_STATES.map((status, i) => [status, counts[i]])), all: counts.reduce((a,b) => a+b, 0) };
}
const dateKey = value => value == null || value === '' ? null : new Date(value).getTime();
export function prepareManualBoostUpdate(record, kind, body, now = new Date()) {
  const { flag, start, end, changed } = FIELDS[kind];
  if (typeof body.enabled !== 'boolean' || !MANUAL_BOOST_STATES.includes(body.expectedStatus)) {
    return { error: 'Action de boost invalide.', status: 400 };
  }
  // Date and timestamp snapshot prevents silently changing a campaign edited by another admin.
  if (manualBoostStatus(record, kind, now) !== body.expectedStatus ||
      ![start,end,changed].every(field => Object.hasOwn(body.expected || {}, field) && dateKey(body.expected[field]) === dateKey(record[field]))) {
    return { error: 'Ce boost a changé. Actualisez la liste avant de réessayer.', status: 409 };
  }
  if (!body.enabled && record[flag] !== true) return { error: 'Ce boost est déjà désactivé.', status: 409 };
  const startDate = body[start] ? new Date(body[start]) : now;
  const endDate = body[end] ? new Date(body[end]) : null;
  if (body.enabled && (!Number.isFinite(startDate.getTime()) || (endDate && (!Number.isFinite(endDate.getTime()) || endDate <= now || endDate <= startDate)))) {
    return { error: 'La date de fin doit être valide, future et postérieure au début.', status: 400 };
  }
  return {
    enabled: body.enabled, startDate, endDate,
    where: { [flag]: record[flag] === true ? true : { $ne: true }, [start]: record[start] ?? null, [end]: record[end] ?? null, [changed]: record[changed] ?? null }
  };
}

// Paid campaigns mirror visibility into these legacy flags. While a paid request
// is unresolved, the manual control must not overwrite its dates or deactivate it.
export function paidBoostTargetFilter(kind, ids) {
  return { status: { $in: ['PENDING', 'APPROVED', 'ACTIVE'] },
    ...(kind === 'shop' ? { boostType: 'SHOP_BOOST', sellerId: { $in: ids } }
      : { boostType: { $ne: 'SHOP_BOOST' }, productIds: { $in: ids } }) };
}
export async function protectedPaidBoostIds(BoostRequest, kind, ids) {
  if (!ids.length) return new Set();
  const field = kind === 'shop' ? 'sellerId' : 'productIds';
  const matches = await BoostRequest.distinct(field, paidBoostTargetFilter(kind, ids));
  return new Set(matches.map(String));
}
