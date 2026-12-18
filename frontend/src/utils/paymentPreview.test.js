import { expect, it } from 'vitest';
import { paymentPreview } from './paymentPreview';

const order = { subtotal: 10000, deliveryFee: 2000, freeOnFull: true };

it('recalculates delivery for each choice when switching back from full payment', () => {
  expect([50, 100, 70, 50].map(percent => paymentPreview(percent, order)))
    .toEqual([6000, 10000, 8400, 6000]);
});

it('keeps the fee without a full payment offer', () => {
  expect(paymentPreview(100, { ...order, freeOnFull: false })).toBe(12000);
});

it('waits for a delivery quote only when it affects the amount', () => {
  const pending = { ...order, deliveryPending: true };
  expect(paymentPreview(70, pending)).toBeNull();
  expect(paymentPreview(100, pending)).toBe(10000);
});
