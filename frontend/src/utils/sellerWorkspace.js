// Keep old deep links working while grouping the seller's tools into five destinations.
export const sellerTabForPath = (path = '') => {
  const root = String(path).replace(/\/+$/, '');
  if (root === '/seller' || root === '/seller/dashboard') return 'home';
  const section = root.split('/')[2];
  if (section === 'products') return 'products';
  if (['orders', 'order', 'quotations', 'disputes'].includes(section)) return 'orders';
  if (['growth', 'analytics', 'boosts', 'promo-codes', 'global-notifications', 'social-commerce', 'videos'].includes(section)) return 'growth';
  return 'more';
};

export const SELLER_LISTING_STATUSES = ['all', 'pending', 'scheduled', 'approved', 'rejected', 'disabled'];
export const readSellerListingStatus = (param) => SELLER_LISTING_STATUSES.includes(param) ? param : null;

const dayKey = (date) => date.toISOString().slice(0, 10);
const utcDay = (now, offset) => {
  const date = new Date(now);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offset);
  return dayKey(date);
};
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

// The current analytics endpoint uses UTC order-creation days and paid/fulfilled
// orders. Never turn absent days into zero or treat order totals as actual payouts.
export function sellerDailyPeriod(overview, days = 1, now = new Date()) {
  const rows = Array.isArray(overview?.dailySales) ? overview.dailySales : [];
  const index = new Map(rows
    .filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row?.date || '') &&
      Number.isFinite(row.revenue) && Number.isFinite(row.orders) && row.revenue >= 0 && row.orders >= 0)
    .map(row => [row.date, row]));
  const length = days === 7 ? 7 : 1;
  const current = Array.from({ length }, (_, i) => index.get(utcDay(now, i - length + 1)));
  const previous = Array.from({ length }, (_, i) => index.get(utcDay(now, i - 2 * length + 1)));
  if (current.some(row => !row)) return null;
  const revenue = sum(current, 'revenue');
  const orders = sum(current, 'orders');
  const prior = previous.every(Boolean) ? sum(previous, 'revenue') : null;
  return { revenue, orders, rows: current, change: prior > 0 ? Math.round((revenue - prior) / prior * 1000) / 10 : null };
}

export function sellerSummaryCount(summary, group) {
  if (!summary || typeof summary.byStatus !== 'object' || summary.byStatus === null) return null;
  const count = group === 'ready_for_pickup' ? summary.byStatus[group] : summary.byGroup?.[group];
  const numeric = Number(count ?? 0);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
}
