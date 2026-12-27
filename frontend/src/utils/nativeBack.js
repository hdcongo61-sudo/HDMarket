// Restrict the custom iOS edge gesture to known read-only browsing routes.
// Other screens use their explicit Back button, browser/system behavior, or
// editing-specific navigation instead.
export function canUseIOSEdgeBack(pathname) {
  return /^(?:\/|\/(?:products|search|discover|favorites|top-deals|top-new|top-favorites|top-ranking|top-used|certified-products|shops\/verified)\/?|\/(?:product|shop|categories)\/[^/]+\/?)$/.test(pathname || '');
}

export function classifyEdgeBack(dx, dy) {
  if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return 'pending';
  return dx > 0 && dx > Math.abs(dy) * 1.8 ? 'back' : 'cancel';
}
