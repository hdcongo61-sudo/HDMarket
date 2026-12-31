import axios from 'axios';
import { normalizeTimeoutMessage, REQUEST_TIMEOUT_MESSAGE } from '../utils/timeoutMessage.js';
import storage from '../utils/storage.js';
import indexedDB, { STORES } from '../utils/indexedDB.js';
import { recordNetworkMetric } from '../utils/networkMetrics.js';
import { estimateFormDataBytes } from '../utils/mediaOptimizer.js';

const parsePositiveInt = (value, fallback, min = 1000, max = 300000) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  const rounded = Math.round(parsed);
  return Math.min(max, Math.max(min, rounded));
};

const FRONTEND_TIMEOUT_STORAGE_KEY = 'hd_public_runtime_settings';
const FRONTEND_TIMEOUT_CACHE_TTL_MS = 5000;

const API_TIMEOUT_DEFAULTS = Object.freeze({
  default: parsePositiveInt(import.meta.env.VITE_API_TIMEOUT_MS, 30000, 8000),
  checkout: parsePositiveInt(import.meta.env.VITE_CHECKOUT_TIMEOUT_MS, 60000, 10000),
  payment: parsePositiveInt(import.meta.env.VITE_PAYMENT_SUBMIT_TIMEOUT_MS, 60000, 10000),
  courier: parsePositiveInt(import.meta.env.VITE_COURIER_REQUEST_TIMEOUT_MS, 30000, 8000)
});

const FRONTEND_TIMEOUT_RUNTIME_KEYS = Object.freeze({
  default: 'frontend_api_timeout_ms',
  checkout: 'frontend_checkout_timeout_ms',
  payment: 'frontend_payment_submit_timeout_ms',
  courier: 'frontend_courier_request_timeout_ms'
});
const FRONTEND_TIMEOUT_PROFILE_MIN_MS = Object.freeze({
  default: 15_000,
  checkout: 45_000,
  payment: 45_000,
  courier: 20_000
});

const CHECKOUT_TIMEOUT_RULES = [
  { method: 'POST', path: '/orders/checkout' },
  { method: 'POST', path: '/orders/checkout/direct' },
  { method: 'POST', path: '/orders/installment/checkout' }
];
const PAYMENT_TIMEOUT_RULES = [{ method: 'POST', path: '/payments' }];
const COURIER_TIMEOUT_PREFIXES = ['/delivery', '/courier'];

const API_TIMEOUT_MS = API_TIMEOUT_DEFAULTS.default;
const REQUEST_RETRY_MAX = 1;
const REQUEST_RETRY_DELAY_MS = 2000;
const MIN_UPLOAD_THROUGHPUT_BYTES_PER_SECOND = 24 * 1024;
const RETRYABLE_METHODS = new Set(['get', 'head', 'options']);
const MUTATION_METHODS = new Set(['post', 'put', 'patch', 'delete']);
const FEATURE_DEVICE_STORAGE_KEY = 'hd_feature_rollout_device_id';
const FEATURE_CITY_STORAGE_KEY = 'hd_pref_city';

let timeoutRuntimeCache = null;
let timeoutRuntimeCacheExpiry = 0;
let featureDeviceIdPromise = null;
let featureSessionId = '';
let preferredFeatureCity = '';
let preferredFeatureCityExpiresAt = 0;

const createAnonymousId = (prefix) => {
  const value = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${value}`;
};

const getFeatureDeviceId = async () => {
  if (!featureDeviceIdPromise) {
    featureDeviceIdPromise = (async () => {
      const existing = String(await storage.get(FEATURE_DEVICE_STORAGE_KEY) || '').trim();
      if (existing) return existing;
      const generated = createAnonymousId('device');
      await storage.set(FEATURE_DEVICE_STORAGE_KEY, generated);
      return generated;
    })();
  }
  return featureDeviceIdPromise;
};

const getFeatureSessionId = () => {
  if (featureSessionId) return featureSessionId;
  if (typeof window !== 'undefined') {
    try {
      featureSessionId = window.sessionStorage.getItem('hd_feature_rollout_session_id') || '';
      if (!featureSessionId) {
        featureSessionId = createAnonymousId('session');
        window.sessionStorage.setItem('hd_feature_rollout_session_id', featureSessionId);
      }
    } catch {
      featureSessionId = createAnonymousId('session');
    }
  }
  return featureSessionId || createAnonymousId('session');
};

const getFeaturePlatform = () => {
  if (typeof window === 'undefined') return 'web';
  if (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone) {
    return 'pwa';
  }
  const nativePlatform = String(window.Capacitor?.getPlatform?.() || '').toLowerCase();
  if (nativePlatform === 'android' || nativePlatform === 'ios') return nativePlatform;
  return 'web';
};

const getPreferredFeatureCity = async () => {
  if (preferredFeatureCityExpiresAt > Date.now()) return preferredFeatureCity;
  preferredFeatureCity = String(await storage.get(FEATURE_CITY_STORAGE_KEY) || '').trim();
  preferredFeatureCityExpiresAt = Date.now() + 5000;
  return preferredFeatureCity;
};

const requiresFeatureRolloutContext = (config = {}) => {
  const pathname = String(config?.url || '').split('?')[0].trim();
  return (
    pathname === '/settings/public' ||
    pathname === '/settings/runtime' ||
    pathname.startsWith('/features/') ||
    pathname.startsWith('/product-videos')
  );
};

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || `http://localhost:5001/api`,
  withCredentials: true,
  timeout: API_TIMEOUT_MS,
  transitional: { clarifyTimeoutError: true }
});

const pendingRequestControllers = new Map();
const inFlightGetRequests = new Map();

// Cache configuration
const CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes default
const OFFLINE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_PREFIX = 'hdmarket:api-cache:';
const CACHE_STORAGE_KEY = 'hdmarket:cache-keys'; // Track all cache keys for cleanup

// Endpoints that should be cached with their TTL (in ms)
const CACHE_CONFIG = {
  '/home/feed': 2 * 60 * 1000, // 2 minutes
  '/products/public': 3 * 60 * 1000, // 3 minutes
  '/products/public/installments': 3 * 60 * 1000, // 3 minutes
  '/marketplace-promo-codes/public/home': 3 * 60 * 1000, // 3 minutes
  '/shops': 5 * 60 * 1000, // 5 minutes (includes /shops/verified page data)
  '/shops/verified': 5 * 60 * 1000, // 5 minutes – verified shops page
  '/settings': 10 * 60 * 1000, // 10 minutes
  '/search': 2 * 60 * 1000, // 2 minutes
  '/categories': 30 * 60 * 1000, // 30 minutes
  '/cities': 30 * 60 * 1000, // 30 minutes
  // NOTE: /admin/* is force-excluded below (CACHE_EXCLUDE_PREFIXES), so admin
  // endpoints are intentionally never cached.
};

const CACHE_ALLOW_PREFIXES = Object.keys(CACHE_CONFIG);
const CACHE_EXCLUDE_PREFIXES = [
  '/users/auth',
  '/users/login',
  '/users/register',
  '/users/profile/stats',
  '/users/profile/seller-analytics',
  '/settings/app-logo',
  '/cart',
  '/orders/create',
  '/admin',
  '/payments',
  '/support',
  '/chat',
  '/settings/networks'
];
const CACHE_EXCLUDE_PATTERNS = [
  /^\/shops\/me\/assistant(?:-|\/|$)/,
  /^\/shops\/[^/?]+\/assistant(?:\/|$)/
];
const SW_MANAGED_CACHE_PREFIXES = [
  '/products/public',
  '/shops',
  '/settings',
  '/categories',
  '/cities',
  '/search'
];
const SW_MANAGED_CACHE_EXCLUDE_PATTERNS = [
  /^\/shops\/[^/?]+$/,
  /^\/products\/public\/[^/]+\/comments(?:\/|$)/,
  /^\/products\/public\/[^/]+\/ratings(?:\/|$)/
];
const USER_SCOPED_CACHE_PREFIXES = [
  '/users/profile',
  '/users/notifications',
  '/users/favorites',
  '/users/search-history',
  '/orders',
  '/cart'
];

// Enable caching for all platforms (not just native)
const isCacheEnabled = () => typeof window !== 'undefined';

const resolveRequestId = (error) =>
  String(
    error?.requestId ||
      error?.response?.data?.requestId ||
      error?.response?.headers?.['x-request-id'] ||
      error?.response?.headers?.['X-Request-Id'] ||
      ''
  ).trim();

const AUTH_SESSION_MESSAGE = 'Votre session a expiré. Veuillez vous reconnecter.';
const AUTH_LOGIN_REQUIRED_MESSAGE = 'Veuillez vous connecter pour continuer.';

const AUTH_ERROR_MESSAGE_BY_CODE = Object.freeze({
  AUTH_TOKEN_MISSING: AUTH_LOGIN_REQUIRED_MESSAGE,
  AUTH_TOKEN_INVALID: AUTH_SESSION_MESSAGE,
  AUTH_USER_NOT_FOUND: AUTH_SESSION_MESSAGE,
  TOKEN_BLACKLISTED: AUTH_SESSION_MESSAGE,
  SESSION_INVALIDATED: AUTH_SESSION_MESSAGE
});

const normalizeAuthErrorMessage = (error) => {
  const status = Number(error?.response?.status || 0);
  if (status !== 401) return '';

  const code = String(error?.response?.data?.code || error?.code || '').toUpperCase();
  if (AUTH_ERROR_MESSAGE_BY_CODE[code]) return AUTH_ERROR_MESSAGE_BY_CODE[code];

  const rawMessage = String(error?.response?.data?.message || error?.message || '').trim().toLowerCase();
  if (
    rawMessage === 'not authorized, no token' ||
    rawMessage === 'not authorized' ||
    rawMessage === 'token invalid'
  ) {
    return rawMessage.includes('no token') ? AUTH_LOGIN_REQUIRED_MESSAGE : AUTH_SESSION_MESSAGE;
  }

  return '';
};

const resolveApiErrorMessage = (error, fallback = 'Une erreur est survenue.') =>
  normalizeTimeoutMessage(
    normalizeAuthErrorMessage(error) ||
    error?.response?.data?.message ||
    error?.userMessage ||
    error?.message ||
    fallback
  );

const resolveAbortReason = (error, config = {}) => {
  const signalReason = config?.__abortController?.signal?.reason;
  if (signalReason != null && String(signalReason).trim()) {
    return String(signalReason).trim();
  }
  if (error?.cause != null && String(error.cause).trim()) {
    return String(error.cause).trim();
  }
  return '';
};

const isCanceledRequestError = (error, config = {}) =>
  Boolean(
    error?.isCanceled ||
      error?.code === 'ERR_CANCELED' ||
      error?.name === 'CanceledError' ||
      (error?.name === 'AbortError' && Boolean(config?.__abortController))
  );

const clearAbortTimer = (config = {}) => {
  if (!config.__abortTimer) return;
  clearTimeout(config.__abortTimer);
  config.__abortTimer = null;
};

const dispatchGlobalApiError = (error, config = {}) => {
  const method = String(config?.method || error?.config?.method || '').toLowerCase();
  const isMutationMethod = MUTATION_METHODS.has(method);
  const status = Number(error?.response?.status || 0);
  const isPossiblyCommittedMutation =
    Boolean(error?.possiblyCommitted) || (isMutationMethod && status === 0);

  if (
    typeof window === 'undefined' ||
    config?.silentGlobalError ||
    error?.name === 'CanceledError' ||
    isPossiblyCommittedMutation
  ) {
    return;
  }
  const message = resolveApiErrorMessage(error, 'Une erreur est survenue. Veuillez réessayer.');
  const requestId = resolveRequestId(error);
  const code = String(error?.response?.data?.code || error?.code || 'API_ERROR');
  window.dispatchEvent(
    new CustomEvent('hdmarket:api-error', {
      detail: {
        message,
        requestId,
        status,
        code
      }
    })
  );
};

const normalizeUrl = (config) => {
  const raw = config.url || '';
  const base = config.baseURL || '';
  if (raw.startsWith('http')) {
    try {
      const urlObj = new URL(raw);
      return urlObj.pathname + urlObj.search;
    } catch {
      return raw.replace(base, '');
    }
  }
  return raw.replace(base, '');
};

const readUrlQueryParam = (config = {}, key) => {
  const rawUrl = String(config?.url || '');
  const queryIndex = rawUrl.indexOf('?');
  if (queryIndex === -1) return '';
  try {
    const params = new URLSearchParams(rawUrl.slice(queryIndex + 1));
    return String(params.get(key) || '').trim();
  } catch {
    return '';
  }
};

const readParamValue = (config = {}, key) => {
  const params = config?.params;
  if (params instanceof URLSearchParams) {
    const value = params.get(key);
    return value == null ? '' : String(value).trim();
  }
  if (params && typeof params === 'object' && !Array.isArray(params)) {
    const value = params[key];
    return value == null ? '' : String(value).trim();
  }
  return readUrlQueryParam(config, key);
};

const hasParamValue = (value) => String(value || '').trim() !== '';

const resolvePreferredUserCity = async () => {
  try {
    const [storedUser, storedPreferredCity] = await Promise.all([
      storage.get('qm_user'),
      storage.get('hd_pref_city')
    ]);
    const city =
      storedUser?.preferredCity ||
      storedUser?.city ||
      storedPreferredCity ||
      '';
    return String(city || '').trim();
  } catch {
    return '';
  }
};

const injectLocationPriorityParams = async (config = {}, hasAuthToken = false) => {
  const method = String(config?.method || 'get').toLowerCase();
  if (method !== 'get') return;

  const path = normalizeUrl(config).split('?')[0];
  if (path !== '/products/public') return;

  const explicitCity = readParamValue(config, 'city');
  if (hasParamValue(explicitCity)) return;

  const explicitLocationPriority = readParamValue(config, 'locationPriority');
  if (explicitLocationPriority.toLowerCase() === 'false') return;

  let userCity = readParamValue(config, 'userCity');
  if (!hasParamValue(userCity) && hasAuthToken) {
    userCity = await resolvePreferredUserCity();
  }
  if (!hasParamValue(userCity)) return;

  if (config.params instanceof URLSearchParams) {
    if (!hasParamValue(config.params.get('userCity'))) {
      config.params.set('userCity', userCity);
    }
    if (!hasParamValue(config.params.get('locationPriority'))) {
      config.params.set('locationPriority', 'true');
    }
    return;
  }

  const currentParams =
    config.params && typeof config.params === 'object' && !Array.isArray(config.params)
      ? { ...config.params }
      : {};
  if (!hasParamValue(currentParams.userCity)) {
    currentParams.userCity = userCity;
  }
  if (!hasParamValue(currentParams.locationPriority)) {
    currentParams.locationPriority = true;
  }
  config.params = currentParams;
};

const normalizeRuntimeConfig = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value;
};

const clearTimeoutRuntimeCache = () => {
  timeoutRuntimeCache = null;
  timeoutRuntimeCacheExpiry = 0;
};

const readTimeoutRuntimeConfig = async () => {
  if (Date.now() < timeoutRuntimeCacheExpiry && timeoutRuntimeCache) {
    return timeoutRuntimeCache;
  }
  try {
    const runtime = await storage.get(FRONTEND_TIMEOUT_STORAGE_KEY);
    timeoutRuntimeCache = normalizeRuntimeConfig(runtime);
  } catch {
    timeoutRuntimeCache = {};
  }
  timeoutRuntimeCacheExpiry = Date.now() + FRONTEND_TIMEOUT_CACHE_TTL_MS;
  return timeoutRuntimeCache;
};

const resolveTimeoutProfile = (config = {}) => {
  const method = String(config.method || 'get').toUpperCase();
  const rawPath = normalizeUrl(config).split('?')[0];
  const path = rawPath.startsWith('/api/') ? rawPath.slice(4) : rawPath;

  if (CHECKOUT_TIMEOUT_RULES.some((rule) => rule.method === method && rule.path === path)) {
    return 'checkout';
  }
  if (PAYMENT_TIMEOUT_RULES.some((rule) => rule.method === method && rule.path === path)) {
    return 'payment';
  }
  if (COURIER_TIMEOUT_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return 'courier';
  }
  return 'default';
};

const resolveDynamicRequestTimeoutMs = (config = {}, runtimeConfig = {}) => {
  const profile = resolveTimeoutProfile(config);
  const runtimeKey = FRONTEND_TIMEOUT_RUNTIME_KEYS[profile] || FRONTEND_TIMEOUT_RUNTIME_KEYS.default;
  const fallback = API_TIMEOUT_DEFAULTS[profile] || API_TIMEOUT_DEFAULTS.default;
  const min = FRONTEND_TIMEOUT_PROFILE_MIN_MS[profile] || FRONTEND_TIMEOUT_PROFILE_MIN_MS.default;
  const rawValue = runtimeConfig?.[runtimeKey];
  return parsePositiveInt(rawValue, fallback, min, 300000);
};

const resolveMultipartTimeoutMs = (config = {}) => {
  const payloadBytes = estimateFormDataBytes(config.data);
  if (!payloadBytes) return 60_000;
  const transferMs = (payloadBytes / MIN_UPLOAD_THROUGHPUT_BYTES_PER_SECOND) * 1000;
  const overheadMs = 45_000;
  return Math.min(300_000, Math.max(60_000, Math.round(transferMs + overheadMs)));
};

const toStableParams = (params) => {
  if (!params) return '';
  if (params instanceof URLSearchParams) return params.toString();
  if (typeof params === 'string') return params;
  if (typeof params !== 'object') return String(params);

  const keys = Object.keys(params).sort();
  const serialized = new URLSearchParams();
  keys.forEach((key) => {
    const value = params[key];
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value)) {
      value.forEach((entry) => serialized.append(key, String(entry)));
      return;
    }
    serialized.set(key, String(value));
  });
  return serialized.toString();
};

const buildInFlightGetKey = (config = {}) => {
  const method = String(config.method || 'get').toLowerCase();
  if (method !== 'get') return '';
  const normalized = normalizeUrl(config);
  if (!normalized) return '';
  const params = toStableParams(config.params);
  return params ? `${normalized}${normalized.includes('?') ? '&' : '?'}${params}` : normalized;
};

const removePendingController = (requestKey = '') => {
  if (!requestKey) return;
  pendingRequestControllers.delete(requestKey);
};

const trackRequestMetric = ({
  config = {},
  status = 0,
  durationMs = 0,
  success = false,
  timeout = false,
  networkError = false,
  retried = 0
}) => {
  recordNetworkMetric({
    source: 'api',
    method: String(config?.method || 'get').toUpperCase(),
    endpoint: normalizeUrl(config) || String(config?.url || ''),
    status: Number(status || 0),
    durationMs: Math.max(0, Number(durationMs || 0)),
    success: Boolean(success),
    timeout: Boolean(timeout),
    networkError: Boolean(networkError),
    retried: Math.max(0, Number(retried || 0)),
    timestamp: Date.now()
  });
};

const decodeJwtUserId = (token) => {
  try {
    const payload = String(token || '').split('.')[1];
    if (!payload) return '';
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(atob(normalized));
    return String(parsed?.id || parsed?._id || parsed?.sub || '').trim();
  } catch {
    return '';
  }
};

const getUserScopeSuffix = (config, normalizedUrl) => {
  if (!USER_SCOPED_CACHE_PREFIXES.some((prefix) => normalizedUrl.startsWith(prefix))) {
    return '';
  }

  const authHeader = config?.headers?.Authorization || config?.headers?.authorization || '';
  const token = String(authHeader).startsWith('Bearer ')
    ? String(authHeader).slice(7)
    : '';
  const userId = decodeJwtUserId(token);
  return userId ? `::user:${userId}` : '::user:anon';
};

const buildCacheKey = (config) => {
  const normalized = normalizeUrl(config);
  const params = toStableParams(config.params);
  const query = params ? (normalized.includes('?') ? `&${params}` : `?${params}`) : '';
  const userScope = getUserScopeSuffix(config, normalized);
  const countryScope = String(config?.headers?.['x-country-code'] || config?.headers?.['x-country-id'] || 'default');
  return `${CACHE_PREFIX}${normalized}${query}${userScope}::country:${countryScope}`;
};

// Get TTL for a specific endpoint
const getCacheTTL = (normalizedUrl) => {
  for (const [prefix, ttl] of Object.entries(CACHE_CONFIG)) {
    if (normalizedUrl.startsWith(prefix)) {
      return ttl;
    }
  }
  return CACHE_TTL_MS;
};

// Track cache keys for cleanup
const trackCacheKey = async (key) => {
  try {
    const keys = await storage.get(CACHE_STORAGE_KEY) || [];
    if (!keys.includes(key)) {
      keys.push(key);
      await storage.set(CACHE_STORAGE_KEY, keys);
    }
  } catch {
    // ignore errors
  }
};

// Determine if data should use IndexedDB (larger datasets)
const shouldUseIndexedDB = (normalizedUrl, dataSize) => {
  // Use IndexedDB for product listings, search results, and large datasets
  const indexedDBEndpoints = ['/products/public', '/search', '/shops'];
  const isLargeData = dataSize > 100 * 1024; // 100KB threshold
  
  return indexedDBEndpoints.some(prefix => normalizedUrl.startsWith(prefix)) || isLargeData;
};

// Clean up expired cache entries
const cleanupExpiredCache = async () => {
  try {
    const keys = await storage.get(CACHE_STORAGE_KEY) || [];
    const validKeys = [];
    
    for (const key of keys) {
      try {
        const cached = await storage.get(key);
        if (cached) {
          if (Date.now() - cached.timestamp < OFFLINE_CACHE_MAX_AGE_MS) {
            validKeys.push(key);
          } else {
            await storage.remove(key);
          }
        }
      } catch {
        await storage.remove(key);
      }
    }
    
    await storage.set(CACHE_STORAGE_KEY, validKeys);
    
    // Also cleanup IndexedDB
    await indexedDB.cleanup(STORES.CACHE);
  } catch {
    // ignore errors
  }
};

// Run cleanup on load
if (typeof window !== 'undefined') {
  cleanupExpiredCache();
  // Run cleanup every 5 minutes
  setInterval(cleanupExpiredCache, 5 * 60 * 1000);
  window.addEventListener('hdmarket:runtime-settings-updated', clearTimeoutRuntimeCache);
  window.addEventListener('storage', (event) => {
    if (event?.key === FRONTEND_TIMEOUT_STORAGE_KEY) {
      clearTimeoutRuntimeCache();
    }
  });
}

const readCache = async (key, normalizedUrl, options = {}) => {
  if (!isCacheEnabled()) return null;
  const allowStale = Boolean(options.allowStale);
  
  try {
    // Check if should use IndexedDB
    if (shouldUseIndexedDB(normalizedUrl, 0)) {
      const cached = await indexedDB.getEntry(STORES.CACHE, key, { allowExpired: true });
      if (!cached || typeof cached !== 'object') return null;
      const ageMs = Date.now() - Number(cached.timestamp || 0);
      if (ageMs > OFFLINE_CACHE_MAX_AGE_MS) {
        await indexedDB.delete(STORES.CACHE, key);
        return null;
      }
      if (!allowStale && ageMs > getCacheTTL(normalizedUrl)) return null;
      return cached.data ?? null;
    }
    
    // Use unified storage
    const cached = await storage.get(key);
    if (!cached || typeof cached !== 'object') return null;
    
    const ttl = getCacheTTL(normalizedUrl);
    const ageMs = Date.now() - Number(cached.timestamp || 0);
    if (ageMs > OFFLINE_CACHE_MAX_AGE_MS) {
      await storage.remove(key);
      return null;
    }
    if (!allowStale && ageMs > ttl) return null;
    
    return cached.data;
  } catch {
    return null;
  }
};

const writeCache = async (key, data, normalizedUrl) => {
  if (!isCacheEnabled()) return;
  
  try {
    const dataSize = new Blob([JSON.stringify(data)]).size;
    
    // Use IndexedDB for large datasets
    if (shouldUseIndexedDB(normalizedUrl, dataSize)) {
      await indexedDB.set(STORES.CACHE, key, data, OFFLINE_CACHE_MAX_AGE_MS);
    } else {
      // Use unified storage for smaller data
      await storage.set(key, { timestamp: Date.now(), data });
    }
    
    await trackCacheKey(key);
  } catch (e) {
    // If storage is full, try to clean up old entries
    if (e.name === 'QuotaExceededError' || e.message?.includes('quota')) {
      await cleanupExpiredCache();
      try {
        const dataSize = new Blob([JSON.stringify(data)]).size;
        if (shouldUseIndexedDB(normalizedUrl, dataSize)) {
          await indexedDB.set(STORES.CACHE, key, data, OFFLINE_CACHE_MAX_AGE_MS);
        } else {
          await storage.set(key, { timestamp: Date.now(), data });
        }
        await trackCacheKey(key);
      } catch {
        // ignore storage errors
      }
    }
  }
};

// Clear cache for specific endpoint pattern
export const clearCache = async (pattern) => {
  if (typeof window === 'undefined') return;
  try {
    const keys = await storage.get(CACHE_STORAGE_KEY) || [];
    const remainingKeys = [];
    
    for (const key of keys) {
      if (key.includes(pattern)) {
        await storage.remove(key);
        // Also remove from IndexedDB if exists
        try {
          await indexedDB.delete(STORES.CACHE, key);
        } catch {
          // ignore
        }
      } else {
        remainingKeys.push(key);
      }
    }
    
    await storage.set(CACHE_STORAGE_KEY, remainingKeys);
  } catch {
    // ignore errors
  }
};

// Clear all cache
export const clearAllCache = async () => {
  if (typeof window === 'undefined') return;
  try {
    const keys = await storage.get(CACHE_STORAGE_KEY) || [];
    
    for (const key of keys) {
      await storage.remove(key);
    }
    
    await storage.remove(CACHE_STORAGE_KEY);
    
    // Also clear IndexedDB cache
    await indexedDB.clear(STORES.CACHE);
  } catch {
    // ignore errors
  }
};

const shouldCacheRequest = (config) => {
  if (!isCacheEnabled()) return false;
  if ((config.method || 'get').toLowerCase() !== 'get') return false;
  if (config.skipCache || config.headers?.['x-skip-cache']) return false;
  const normalized = normalizeUrl(config);
  if (!normalized.startsWith('/')) return false;
  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
    const managedBySw =
      SW_MANAGED_CACHE_PREFIXES.some((prefix) => normalized.startsWith(prefix)) &&
      !SW_MANAGED_CACHE_EXCLUDE_PATTERNS.some((pattern) => pattern.test(normalized));
    if (managedBySw) return false;
  }
  if (
    CACHE_EXCLUDE_PREFIXES.some((prefix) => normalized.startsWith(prefix)) ||
    CACHE_EXCLUDE_PATTERNS.some((pattern) => pattern.test(normalized))
  ) return false;
  return CACHE_ALLOW_PREFIXES.some((prefix) => normalized.startsWith(prefix));
};

const bindRequestAbortSignal = (config, controller) => {
  const externalSignal = config.signal;
  if (!externalSignal) {
    config.signal = controller.signal;
    return;
  }

  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    config.signal = AbortSignal.any([externalSignal, controller.signal]);
    return;
  }

  if (externalSignal.aborted) {
    controller.abort(externalSignal.reason || 'REQUEST_ABORT_EXTERNAL');
  } else if (typeof externalSignal.addEventListener === 'function') {
    externalSignal.addEventListener(
      'abort',
      () => controller.abort(externalSignal.reason || 'REQUEST_ABORT_EXTERNAL'),
      { once: true }
    );
  }
  config.signal = controller.signal;
};

api.interceptors.request.use(async (config) => {
  config.headers = config.headers || {};
  const [storedCountryId, storedCountryCode] = await Promise.all([
    storage.get('hd_selected_country_id'),
    storage.get('hd_selected_country_code')
  ]);
  if (!config.headers['x-country-id'] && !config.headers['x-country-code']) {
    if (storedCountryId) config.headers['x-country-id'] = String(storedCountryId);
    if (storedCountryCode) config.headers['x-country-code'] = String(storedCountryCode);
  }
  if (requiresFeatureRolloutContext(config)) {
    const [featureDeviceId, preferredCity] = await Promise.all([
      getFeatureDeviceId(),
      getPreferredFeatureCity()
    ]);
    config.headers['x-device-id'] = featureDeviceId;
    config.headers['x-session-id'] = getFeatureSessionId();
    config.headers['x-app-platform'] = getFeaturePlatform();
    config.headers['x-app-version'] = String(import.meta.env.VITE_APP_VERSION || '1.0.0');
    if (preferredCity) config.headers['x-user-city'] = encodeURIComponent(String(preferredCity));
  }
  config.__requestStartAt = Date.now();
  config.__requestKey =
    config.__requestKey || `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const runtimeTimeoutConfig = await readTimeoutRuntimeConfig();
  const dynamicTimeoutMs = resolveDynamicRequestTimeoutMs(config, runtimeTimeoutConfig);
  const explicitTimeoutMs = Number(config.timeout || 0);
  config.timeout = explicitTimeoutMs > 0 ? Math.max(1000, Math.round(explicitTimeoutMs)) : dynamicTimeoutMs;
  const contentType = String(config.headers['Content-Type'] || config.headers['content-type'] || '').toLowerCase();
  if (contentType.includes('multipart/form-data')) {
    config.timeout = Math.max(Number(config.timeout || 0), resolveMultipartTimeoutMs(config));
  }
  if (typeof AbortController !== 'undefined') {
    const controller = new AbortController();
    bindRequestAbortSignal(config, controller);
    config.__abortController = controller;
    const timeoutMs = Math.max(1000, Number(config.timeout || API_TIMEOUT_MS || 8000));
    config.__abortTimer = setTimeout(() => controller.abort('REQUEST_ABORT_TIMEOUT'), timeoutMs + 100);
    pendingRequestControllers.set(config.__requestKey, {
      controller,
      keepOnNavigation: config.keepOnNavigation === true && (
        String(config.method || 'get').toLowerCase() === 'get' ||
        // Explicitly scoped, idempotent CTA/open counters may finish during
        // in-app navigation. All other mutations retain the existing abort rule.
        (String(config.method || '').toLowerCase() === 'post' &&
          /^(?:\/users\/notifications\/[a-f0-9]{24}\/(?:click|onboarding-open)|\/onboarding\/me\/cta)$/i.test(String(config.url || ''))) ||
        (String(config.method || '').toLowerCase() === 'post' && /^\/products\/media\/stage\/[a-f0-9]{32}$/.test(String(config.url || '')) && typeof config.matchesAuthSession === 'function')
      )
    });
  }
  const token = await storage.get('qm_token');
  if (typeof config.matchesAuthSession === 'function' && !config.matchesAuthSession(token)) {
    // Requests queued by a user-scoped cart/favorites mutation must never run
    // under a different account if login/logout happens while awaiting storage.
    throw new axios.CanceledError('La session a changé.', config);
  }
  if (token) config.headers.Authorization = `Bearer ${token}`;
  await injectLocationPriorityParams(config, Boolean(token));
  const method = String(config.method || 'get').toLowerCase();
  if (
    ['post', 'put', 'patch', 'delete'].includes(method) &&
    !config.headers['Idempotency-Key'] &&
    !config.headers['x-idempotency-key']
  ) {
    config.headers['Idempotency-Key'] = `hdm-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  }
  if (shouldCacheRequest(config)) {
    const normalized = normalizeUrl(config);
    const key = buildCacheKey(config);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const cached = await readCache(key, normalized, { allowStale: offline });
    if (cached) {
      config.adapter = async () => ({
        data: cached,
        status: 200,
        statusText: 'OK',
        headers: { 'x-cache': offline ? 'STALE' : 'HIT', 'x-offline-cache': offline ? '1' : '0' },
        config,
        request: { fromCache: true }
      });
    } else {
      config.__cacheKey = key;
      config.__normalizedUrl = normalized;
    }
  }
  return config;
});

api.interceptors.response.use(
  async (response) => {
    const config = response.config || {};
    clearAbortTimer(config);
    removePendingController(config.__requestKey);
    // Skip re-writing on a cache HIT: the synthetic cached response still flows
    // through here, and re-writing would refresh the timestamp on every read
    // (sliding TTL) so hot entries would never expire.
    if (!response.request?.fromCache && shouldCacheRequest(config)) {
      const key = config.__cacheKey || buildCacheKey(config);
      const normalized = config.__normalizedUrl || normalizeUrl(config);
      if (key && response.status === 200) {
        await writeCache(key, response.data, normalized);
      }
    }
    trackRequestMetric({
      config,
      status: response.status,
      durationMs: Math.max(0, Date.now() - Number(config.__requestStartAt || Date.now())),
      success: true,
      retried: Number(config.__retryCount || 0)
    });
    // Canonical queue refresh after successful back-office mutations.
    const mutationPath=normalizeUrl(config).split('?')[0].replace(/^\/api(?=\/)/,'');
    if (typeof window !== 'undefined' && MUTATION_METHODS.has(String(config.method||'').toLowerCase()) &&
      (/^\/admin(?:\/|$)/.test(mutationPath)||/\/admin(?:\/|$)/.test(mutationPath)||/^\/products\/[^/]+\/(?:enable|disable)$/.test(mutationPath))) {
      window.dispatchEvent(new Event('hdmarket:admin-counts-refresh'));
    }
    return response;
  },
  async (error) => {
    const config = error.config || {};
    clearAbortTimer(config);
    removePendingController(config.__requestKey);
    const retryCount = config.__retryCount ?? 0;
    const method = String(config.method || 'get').toLowerCase();
    const isMutationMethod = MUTATION_METHODS.has(method);
    const abortReason = resolveAbortReason(error, config);
    const isCanceledRequest = isCanceledRequestError(error, config);
    const isNetworkError = !error.response && !isCanceledRequest;
    const networkChanged =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    const message = String(error?.message || '');
    const isTimeoutError =
      error.code === 'ECONNABORTED' ||
      (isCanceledRequest && abortReason === 'REQUEST_ABORT_TIMEOUT') ||
      (!isCanceledRequest && (error.name === 'AbortError' || /timeout/i.test(message)));
    const isRetryableStatus = [502, 503, 504].includes(Number(error?.response?.status || 0));
    error.requestDurationMs = Math.max(0, Date.now() - Number(config.__requestStartAt || Date.now()));
    if (isCanceledRequest) {
      error.isCanceled = true;
      if (abortReason) {
        error.abortReason = abortReason;
      }
    }

    if (isTimeoutError) {
      error.isTimeout = true;
      error.userMessage = isMutationMethod
        ? 'Action en cours de confirmation. Synchronisation automatique.'
        : REQUEST_TIMEOUT_MESSAGE;
      error.possiblyCommitted = Boolean(isMutationMethod);
      if (!error.response) {
        error.message = error.userMessage;
      }
    } else if (isNetworkError) {
      error.userMessage = networkChanged
        ? 'Réseau modifié. Nouvelle tentative…'
        : 'Connexion indisponible. Vérifiez internet puis réessayez.';
      error.message = error.userMessage;
    }
    if (!error.response && error.userMessage) {
      error.response = {
        status: 0,
        statusText: 'NETWORK_ERROR',
        data: { message: error.userMessage },
        headers: {},
        config
      };
    }
    if (typeof error.response?.data?.message === 'string') {
      error.response.data.message = normalizeTimeoutMessage(error.response.data.message);
    }
    const authMessage = normalizeAuthErrorMessage(error);
    if (authMessage) {
      error.userMessage = authMessage;
      error.message = authMessage;
      error.response.data = {
        ...(error.response.data || {}),
        message: authMessage
      };
    }
    const requestId = resolveRequestId(error);
    if (requestId) {
      error.requestId = requestId;
    }

    const canRetry = RETRYABLE_METHODS.has(method);
    const shouldRetry =
      !isCanceledRequest && (isNetworkError || isRetryableStatus) && canRetry && retryCount < REQUEST_RETRY_MAX;

    if (shouldRetry) {
      config.__retryCount = retryCount + 1;
      await new Promise((r) => setTimeout(r, REQUEST_RETRY_DELAY_MS));
      return api.request(config);
    }

    if (!isMutationMethod && (isNetworkError || isTimeoutError || isRetryableStatus) && shouldCacheRequest(config)) {
      const normalized = config.__normalizedUrl || normalizeUrl(config);
      const key = config.__cacheKey || buildCacheKey(config);
      const cached = await readCache(key, normalized, { allowStale: true });
      if (cached) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('hdmarket:offline-cache-hit', { detail: { url: normalized } }));
        }
        trackRequestMetric({
          config,
          status: 200,
          durationMs: error.requestDurationMs,
          success: true,
          networkError: true,
          retried: Number(config.__retryCount || 0)
        });
        return {
          data: cached,
          status: 200,
          statusText: 'OK',
          headers: { 'x-cache': 'STALE', 'x-offline-cache': '1' },
          config,
          request: { fromCache: true, stale: true }
        };
      }
    }

    trackRequestMetric({
      config,
      status: Number(error?.response?.status || 0),
      durationMs: error.requestDurationMs,
      success: false,
      timeout: isTimeoutError,
      networkError: isNetworkError,
      retried: Number(config.__retryCount || 0)
    });

    dispatchGlobalApiError(error, config);
    return Promise.reject(error);
  }
);

const rawApiRequest = api.request.bind(api);

api.request = function requestWithDedup(configOrUrl, maybeConfig) {
  const config =
    typeof configOrUrl === 'string'
      ? { ...(maybeConfig || {}), url: configOrUrl }
      : { ...(configOrUrl || {}) };

  const method = String(config.method || 'get').toLowerCase();
  const skipDedupe = Boolean(config.skipDedupe || config.headers?.['x-skip-dedupe']);
  const dedupeKey = !skipDedupe && method === 'get' ? buildInFlightGetKey(config) : '';

  if (!dedupeKey) {
    return rawApiRequest(config);
  }

  const existing = inFlightGetRequests.get(dedupeKey);
  if (existing) {
    return existing;
  }

  const requestPromise = rawApiRequest(config).finally(() => {
    if (inFlightGetRequests.get(dedupeKey) === requestPromise) {
      inFlightGetRequests.delete(dedupeKey);
    }
  });

  inFlightGetRequests.set(dedupeKey, requestPromise);
  return requestPromise;
};

export const abortPendingRequests = (reason = 'REQUEST_ABORT_MANUAL') => {
  const controllers = Array.from(pendingRequestControllers.entries()).filter(([, entry]) =>
    reason !== 'REQUEST_ABORT_NAVIGATION' || !entry.keepOnNavigation
  );
  controllers.forEach(([key, { controller }]) => {
    pendingRequestControllers.delete(key);
    try {
      controller.abort(reason);
    } catch {
      // no-op
    }
  });
  return controllers.length;
};

export const getPendingRequestsCount = () => pendingRequestControllers.size;

export const isApiTimeoutError = (error) =>
  Boolean(
    error?.isTimeout ||
      error?.code === 'ECONNABORTED' ||
      error?.name === 'AbortError' ||
      /timeout/i.test(String(error?.message || ''))
  );

export const isApiPossiblyCommittedError = (error) =>
  Boolean(
    error?.possiblyCommitted ||
      isApiTimeoutError(error) ||
      (Number(error?.response?.status || 0) === 0 &&
        MUTATION_METHODS.has(String(error?.config?.method || '').toLowerCase()))
  );

export const isApiCanceledError = (error) =>
  Boolean(
    error?.isCanceled ||
      error?.code === 'ERR_CANCELED' ||
      error?.name === 'CanceledError' ||
      error?.abortReason
  );

export const getApiErrorMessage = (error, fallback = 'Une erreur est survenue.') =>
  resolveApiErrorMessage(error, fallback);

const normalizeTransactionCode = (value) => String(value || '').replace(/\D/g, '').trim();

export const verifyTransactionCodeAvailability = async (transactionCode) => {
  const normalizedCode = normalizeTransactionCode(transactionCode);
  if (normalizedCode.length !== 10) {
    return {
      valid: false,
      used: false,
      available: false,
      code: normalizedCode,
      message: 'Le code de transaction doit contenir exactement 10 chiffres.'
    };
  }

  try {
    const { data } = await api.post(
      '/payments/transaction-code/verify',
      { transactionCode: normalizedCode },
      { skipCache: true, headers: { 'x-skip-cache': '1' } }
    );
    return {
      valid: Boolean(data?.valid),
      used: Boolean(data?.used),
      available: Boolean(data?.valid && !data?.used),
      code: normalizedCode,
      message: data?.message || 'Code de transaction disponible.'
    };
  } catch (error) {
    if (error?.response?.status === 409 || error?.response?.status === 400) {
      const payload = error.response?.data || {};
      return {
        valid: Boolean(payload?.valid),
        used: Boolean(payload?.used || error.response?.status === 409),
        available: false,
        code: normalizedCode,
        message: payload?.message || 'Code de transaction invalide ou déjà utilisé.'
      };
    }
    throw error;
  }
};

export default api;
