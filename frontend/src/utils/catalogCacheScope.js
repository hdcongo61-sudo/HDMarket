// Public catalog data can still contain account-specific ranking/follow state.
// Keep offline views keyed by viewer, country and filters without sharing data
// across logins, including when the network is unavailable.
export function catalogCacheScope(user, country) {
  const viewer = user?._id || user?.id || 'guest';
  const market = country?.id || country?._id || country?.code || 'unknown';
  return JSON.stringify([String(viewer), String(market)]);
}
