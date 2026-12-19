import { createIdempotencyKey } from './idempotency';

const key = id => 'hdmarket:buy-now:' + id;

export function startBuyNow(productId, quantity, combinations, userId, countryId) {
  const id = createIdempotencyKey('buy');
  const items = combinations.map(selectedAttributes => ({ productId, quantity, selectedAttributes }));
  if (!items.length || !countryId) throw new Error('Sélection indisponible.');
  sessionStorage.setItem(key(id), JSON.stringify({
    items, userId: String(userId || ''), countryId: String(countryId), created: Date.now()
  }));
  return '/orders/checkout?buy=' + id;
}

export function readBuyNow(id, userId, countryId) {
  const entry = JSON.parse(sessionStorage.getItem(key(id)) || 'null');
  if (!entry?.items?.length || entry.countryId !== String(countryId) ||
      (entry.userId && entry.userId !== String(userId)) ||
      Date.now() - entry.created > 86400000) {
    throw new Error('Cette sélection a expiré. Retournez sur la fiche produit.');
  }
  if (!entry.userId && userId) {
    entry.userId = String(userId);
    sessionStorage.setItem(key(id), JSON.stringify(entry));
  }
  return entry.items;
}

export function finishBuyNow(id) {
  try { sessionStorage.removeItem(key(id)); } catch { /* Storage may be disabled. */ }
}
