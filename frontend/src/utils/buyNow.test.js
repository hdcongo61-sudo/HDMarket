import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readGuestCart, writeGuestCart } from './guestCart';
import { startBuyNow, readBuyNow, finishBuyNow } from './buyNow';

beforeEach(() => {
  for (const name of ['localStorage', 'sessionStorage']) {
    const values = new Map();
    vi.stubGlobal(name, {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key)
    });
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([['A', 'B'], ['A', 'B', 'C']].map(products => ({ products })))(
  'preserves saved products $products while buying two units of C', ({ products }) => {
    writeGuestCart('CG', { items: products.map(_id => ({ product: { _id, price: 10 }, quantity: 4 })) });
    const saved = readGuestCart('CG');
    const selectedAttributes = [{ name: 'Size', value: 'L' }];
    const path = startBuyNow('C', 2, [selectedAttributes], null, 'CG');
    const id = new URL(path, 'https://example.com').searchParams.get('buy');
    const expected = [{ productId: 'C', quantity: 2, selectedAttributes }];
    expect(readBuyNow(id, null, 'CG')).toEqual(expected);
    expect(readBuyNow(id, 'buyer', 'CG')).toEqual(expected);
    expect(() => readBuyNow(id, 'other', 'CG')).toThrow();
    expect(() => readBuyNow(id, 'buyer', 'CD')).toThrow();
    expect(readBuyNow(id, 'buyer', 'CG')).toEqual(expected);
    finishBuyNow(id);
    expect(() => readBuyNow(id, 'buyer', 'CG')).toThrow();
    expect(readGuestCart('CG')).toEqual(saved);
  }
);

it('rejects expired selections', () => {
  vi.useFakeTimers();
  const id = startBuyNow('C', 1, [[]], 'buyer', 'CG').split('=')[1];
  vi.advanceTimersByTime(86400001);
  expect(() => readBuyNow(id, 'buyer', 'CG')).toThrow();
});
