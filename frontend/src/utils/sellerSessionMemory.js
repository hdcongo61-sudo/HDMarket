// Keep only the current authenticated workspace's view preferences in memory.
// A different account, role, country or login gets entirely new maps.
let current;
let generation = 0;
export const SELLER_CACHE_RETENTION_MS = 60 * 60_000;
export const SELLER_LISTING_PREVIEW_KEY = 'hdmarket:seller-listing-preview:v1';

export function getSellerWorkspaceMemory(scope) {
  if (!current || current.key !== scope.key || current.token !== scope.token) {
    current = { key: scope.key, token: scope.token, tabMemory: new Map(), lastTabs: new Map() };
  }
  return current;
}

export function clearSellerListingPreview() {
  generation++;
  try { window.sessionStorage.removeItem(SELLER_LISTING_PREVIEW_KEY); } catch { /* unavailable */ }
}
export function sellerPreviewGeneration() { return generation; }
export function clearSellerSessionMemory() {
  current = undefined;
  clearSellerListingPreview();
}
