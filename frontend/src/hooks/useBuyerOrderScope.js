import { useContext, useMemo } from 'react';
import AuthContext from '../context/AuthContext';
import CountryContext from '../context/CountryContext';
import { orderQueryKeys } from './useOrderQueryKeys';
import storage from '../utils/storage';

export function makeBuyerOrderScope(user, country) {
  const userId = String(user?._id || user?.id || '').trim();
  const countryId = String(country?.id || country?._id || user?.selectedCountryId || user?.countryId?._id || user?.countryId || '').trim();
  const countryCode = String(country?.code || user?.countryCode || '').trim();
  return {
    userId, countryId, countryCode, token: user?.token,
    key: JSON.stringify([userId, countryId || countryCode, user?.role || '', user?.accountType || ''])
  };
}

// Scope keys never contain tokens. Existing order root prefixes still let
// global order invalidations find buyer queries without mixing cache entries.
export const buyerOrderKeys = {
  listRoot: scope => [...orderQueryKeys.listRoot('user'), scope.key],
  list: (scope, params) => [...buyerOrderKeys.listRoot(scope), orderQueryKeys.list('user', params).at(-1)],
  detail: (scope, id) => [...orderQueryKeys.detail('user', id), scope.key],
  summary: scope => ['orders', 'summary', 'user', scope.key],
  unread: (scope, ids) => ['orders', 'messages', 'unread', 'user', scope.key, ids]
};

// Use the already loaded list record solely as a read-only detail preview.
// Query keys restrict this to the current buyer and country. No disk write,
// no full detail fetch suppression, and no cross-filter placeholder guessing.
export function readBuyerOrderPreview(queryClient, scope, orderId) {
  if (!scope.userId || !orderId) return undefined;
  const entries = queryClient.getQueriesData({ queryKey: buyerOrderKeys.listRoot(scope) });
  for (const [, payload] of entries) {
    const items = Array.isArray(payload) ? payload
      : Array.isArray(payload?.pages) ? payload.pages.flatMap(page => page?.items || [])
        : Array.isArray(payload?.items) ? payload.items : [];
    const order = items.find(item => String(item?._id || '') === String(orderId));
    if (order) return { order, messages: [] };
  }
  return undefined;
}

export function useBuyerOrderScope() {
  const { user } = useContext(AuthContext);
  const { country } = useContext(CountryContext) || {};
  return useMemo(() => makeBuyerOrderScope(user, country), [user, country]);
}

export function buyerOrderRequest(scope, options = {}) {
  const { headers, ...rest } = options;
  return {
    // These private payloads stay in React Query memory; do not write them to
    // the global API disk cache. Bind any pending read to this bearer/country.
    skipCache: true, silentGlobalError: true, keepOnNavigation: true,
    ...rest,
    ...(scope.token ? { matchesAuthSession: candidate => candidate === scope.token } : {}),
    headers: {
      'x-skip-cache': '1',
      ...(scope.countryId ? { 'x-country-id': scope.countryId } : scope.countryCode ? { 'x-country-code': scope.countryCode } : {}),
      ...headers
    }
  };
}

let migrated = false;
export async function removeLegacyBuyerOrderSnapshots() {
  if (migrated) return;
  migrated = true;
  try {
    localStorage.removeItem('cached_orders');
  } catch { /* unavailable storage */ }
  try {
    const keys = await storage.keys();
    await Promise.allSettled(keys.filter(key => key.startsWith('hdmarket:offline-snapshot:v1:buyer-order-detail:')).map(key => storage.remove(key)));
  } catch { /* storage unavailable */ }
}
