import { createIdempotencyKey } from './idempotency';
import { buildCartItemMutationKey, recalculateCart } from './cartPricing';

// Only use memory when storage fails. A successful read of an empty key
// means another tab may have already cleared or merged this cart.
const memory = new Map();
const emptyCart = countryId => ({ items: [], countryId: countryId || '', mergeId: '' });
const storageKey = (countryId) => `hdmarket:guest-cart:${countryId || 'default'}`;
export const readGuestCart = (countryId) => {
  const key = storageKey(countryId);
  try {
    const raw = localStorage.getItem(key);
    const pending = memory.get(key);
    if (pending && (pending.previous === undefined || pending.previous === raw)) return pending.cart;
    memory.delete(key);
    const stored = JSON.parse(raw || 'null');
    if (stored && Array.isArray(stored.items)) return stored;
  } catch { /* Private browsing can disable storage. */ }
  return memory.get(key)?.cart || emptyCart(countryId);
};
export const writeGuestCart = (countryId, cart, { changed = true } = {}) => {
  const next = { ...recalculateCart(cart, { preservePricing: true }), mergeId: changed ? createIdempotencyKey('guest-cart') : cart.mergeId };
  const key = storageKey(countryId);
  let previous;
  try {
    previous = localStorage.getItem(key);
    localStorage.setItem(key, JSON.stringify(next));
    memory.delete(key);
  } catch {
    memory.set(key, { cart: next, previous });
  }
  return next;
};
export const clearGuestCart = (countryId, mergeId) => {
  // A newer cart must not be erased by an older merge response.
  if (mergeId && readGuestCart(countryId).mergeId !== mergeId) return;
  const key = storageKey(countryId);
  let previous;
  try {
    previous = localStorage.getItem(key);
    localStorage.removeItem(key);
    memory.delete(key);
  } catch {
    memory.set(key, { cart: emptyCart(countryId), previous });
  }
};
export const guestCartSelections = (cart) => (cart.items || []).map((item) => ({
  productId: String(item.product?._id || item.product),
  quantity: item.quantity,
  selectedAttributes: item.selectedAttributes || []
}));

export function remainingGuestItems(cart, purchased) {
  const lines = new Map(purchased.map(line => [buildCartItemMutationKey(line), line.quantity]));
  return cart.items.filter(item => {
    const line = { productId: item.product?._id || item.product, selectedAttributes: item.selectedAttributes };
    return lines.get(buildCartItemMutationKey(line)) !== item.quantity;
  });
}
