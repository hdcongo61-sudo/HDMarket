// Return a router path only. Never carry arbitrary history state into the next screen.
export function safeInternalPath(value, fallback = '/orders') {
  if (typeof value !== 'string') return fallback;
  const path = value.trim();
  if (!path.startsWith('/') || path.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(path)) return fallback;
  try {
    const url = new URL(path, 'https://hdmarket.invalid');
    if (url.origin !== 'https://hdmarket.invalid' || url.pathname.startsWith('//')) return fallback;
    const decoded = decodeURIComponent(url.pathname);
    if (decoded.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(decoded)) return fallback;
    return path;
  } catch {
    return fallback;
  }
}

export function authReturnPath(state) {
  const destination = typeof state === 'string' ? state : state?.from;
  if (typeof destination === 'string') return safeInternalPath(destination, '/');
  const { pathname, search, hash } = destination || {};
  if (typeof pathname !== 'string') return '/';
  return safeInternalPath(pathname + (typeof search === 'string' && search.startsWith('?') ? search : '') +
    (typeof hash === 'string' && hash.startsWith('#') ? hash : ''), '/');
}
