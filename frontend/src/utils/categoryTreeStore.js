import api from '../services/api';

const FRESH_MS = 60_000;
const MAX_ENTRIES = 16;
const entries = new Map();
export const emptyCategoryTree = Object.freeze({ tree: [], collections: [], error: null, hasData: false, fetchedAt: 0 });

// The category tree is shared by Navbar, Home, search and seller forms.
// A scope is never reused across markets or accounts, even on a single device.
export function createCategoryTreeStore({ countryId, countryCode, token }) {
  let snapshot = emptyCategoryTree;
  let flight = null;
  let followUp = null;
  let revision = 0;
  let lastAttempt = null;
  const listeners = new Set();
  const publish = next => {
    snapshot = next;
    listeners.forEach(listener => listener());
  };
  const refresh = ({ force = false, afterCurrent = false } = {}) => {
    if (flight) {
      if ((afterCurrent || lastAttempt === null) && !followUp) {
        // An admin edit must not be lost if an older response was in flight.
        ++revision;
        followUp = flight.then(() => refresh({ force: true })).finally(() => { followUp = null; });
      }
      return followUp || flight;
    }
    if (!force && lastAttempt !== null && Date.now() - lastAttempt < FRESH_MS) return Promise.resolve(snapshot);
    lastAttempt = Date.now();
    const request = ++revision;
    const headers = {
      'x-skip-cache': '1',
      ...(countryId ? { 'x-country-id': countryId } : countryCode ? { 'x-country-code': countryCode } : {})
    };
    flight = api.get('/categories/tree', {
      headers, skipCache: true, skipDedupe: true, silentGlobalError: true, keepOnNavigation: true,
      matchesAuthSession: candidate => (candidate || '') === (token || '')
    }).then(({ data }) => {
      if (request !== revision) return snapshot;
      if (!Array.isArray(data?.tree)) throw new Error('Catégories indisponibles.');
      publish({ tree: data.tree, collections: Array.isArray(data.browseCollections) ? data.browseCollections : [], error: null, hasData: true, fetchedAt: Date.now() });
      return snapshot;
    }).catch(error => {
      if (request !== revision) return snapshot;
      if ([401, 403].includes(Number(error?.response?.status))) publish({ ...emptyCategoryTree, error });
      else publish({ ...snapshot, error });
      return snapshot;
    }).finally(() => { flight = null; });
    return flight;
  };
  const invalidate = () => {
    if (listeners.size) return refresh({ force: true, afterCurrent: true });
    lastAttempt = null;
    if (flight) ++revision;
    return Promise.resolve(snapshot);
  };

  const onVisible = () => {
    if (document.visibilityState !== 'hidden' && navigator.onLine !== false) void refresh();
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1 && typeof window !== 'undefined') {
        window.addEventListener('online', onVisible);
        document.addEventListener('visibilitychange', onVisible);
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size && typeof window !== 'undefined') {
          window.removeEventListener('online', onVisible);
          document.removeEventListener('visibilitychange', onVisible);
        }
      };
    },
    refresh,
    invalidate,
    get active() { return listeners.size > 0; }
  };
}

export function getCategoryTreeStore(scope, options) {
  // The bearer is checked only in memory when dispatching; it is never
  // persisted or inserted into a storage key.
  const existing = entries.get(scope);
  if (existing && existing.token === options.token) return existing.store;
  const store = createCategoryTreeStore(options);
  entries.set(scope, { token: options.token, store });
  if (entries.size > MAX_ENTRIES) {
    for (const [key, entry] of entries) {
      if (key !== scope && !entry.store.active) entries.delete(key);
      if (entries.size <= MAX_ENTRIES) break;
    }
  }
  return store;
}

// Keep invalidation alive even when an admin visits a page without a
// marketplace navigation/category consumer mounted. Only current subscribers
// refetch immediately; inactive markets are marked stale for their next visit.
if (typeof window !== 'undefined') {
  window.addEventListener('hdmarket:categories-changed', () => {
    for (const { store } of entries.values()) void store.invalidate();
  });
}
