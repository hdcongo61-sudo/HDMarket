import { expect, it } from 'vitest';
import { summarizeCommerce } from './commerceOverview';

const row = { day: '2026-01-01', currency: 'XAF', count: 1, value: 1000, paid: 500, status: 'pending' };
const data = { generatedAt: '2026-01-07T00:00:00Z', rows: [
  row, { ...row, status: 'cancelled' }, { ...row, currency: 'USD' },
  { ...row, day: '2025-12-31', count: 3 }, { ...row, day: '2026-01-07', status: 'delivered' }
] };
it('keeps currencies separate and excludes cancellations from volume and payments', () => {
  const report = summarizeCommerce(data, 'XAF', 7);
  expect(report.current).toEqual({ orders: 2, value: 2000, paid: 1000 });
  expect(report.stages).toMatchObject({ completed: 1, open: 1, cancelled: 1 });
  expect(summarizeCommerce(data, 'USD', 7).current.orders).toBe(1);
});
it('fills inactive days and compares non-overlapping UTC periods across year boundaries', () => {
  const report = summarizeCommerce(data, 'XAF', 7);
  expect(report.series).toHaveLength(7);
  expect(report.series[1]).toMatchObject({ day: '2026-01-02', orders: 0 });
  expect(report.previous.orders).toBe(3);
  expect(summarizeCommerce(data, 'XAF', 30).current.orders).toBe(5);
});
