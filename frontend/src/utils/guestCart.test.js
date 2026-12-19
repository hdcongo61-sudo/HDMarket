import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { remainingGuestItems, guestCartSelections, clearGuestCart, readGuestCart, writeGuestCart } from './guestCart';

const cart = quantity => ({ items: [{ product: { _id: 'product', price: 100 }, quantity }] });
let stored;
beforeEach(() => {
  stored = new Map();
  vi.stubGlobal('localStorage', {
    getItem: key => stored.get(key) ?? null,
    setItem: vi.fn((key, value) => stored.set(key, value)),
    removeItem: key => stored.delete(key)
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('Guest cart storage', () => {
  it('removes only the paid variant and preserves a later quantity change', () => {
    const line = value => ({ product: { _id: 'C' }, quantity: 2, selectedAttributes: [{ name: 'Size', value }] });
    const items = [line('S'), line('L'), { product: { _id: 'B' }, quantity: 1 }];
    const paid = guestCartSelections({ items: [line('S')] });
    expect(remainingGuestItems({ items }, paid)).toEqual(items.slice(1));
    items[0].quantity++;
    expect(remainingGuestItems({ items }, paid)).toEqual(items);
  });
  it('does not resurrect a cart cleared in another tab', () => {
    writeGuestCart('CG', cart(2));
    stored.clear();
    expect(readGuestCart('CG').items).toEqual([]);
  });
  it('shows the newest items even when a browser storage write fails', () => {
    writeGuestCart('CG', cart(1));
    localStorage.setItem.mockImplementationOnce(() => { throw new Error('storage full'); });
    const next = writeGuestCart('CG', cart(3));
    expect(readGuestCart('CG').items[0].quantity).toBe(3);
    clearGuestCart('CG', next.mergeId);
    expect(readGuestCart('CG').items).toEqual([]);
  });
  it('keeps newer selections and other countries after delayed payment confirmation', () => {
    const paid = writeGuestCart('CG', cart(1));
    writeGuestCart('CG', cart(2));
    writeGuestCart('CD', cart(4));
    clearGuestCart('CG', paid.mergeId);
    expect(readGuestCart('CG').items[0].quantity).toBe(2);
    expect(readGuestCart('CD').items[0].quantity).toBe(4);
  });
});
