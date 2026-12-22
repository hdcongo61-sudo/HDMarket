import { jwtDecode } from 'jwt-decode';

const SESSION_ERRORS = new Set([
  'AUTH_TOKEN_INVALID', 'AUTH_USER_NOT_FOUND', 'TOKEN_BLACKLISTED', 'SESSION_INVALIDATED'
]);

export function watchSession({ token, api, readToken, expire, changed }) {
  let stopped = false;
  let timer;
  let expiresAt;
  try {
    expiresAt = Number(jwtDecode(token).exp) * 1000;
  } catch {
    expiresAt = 0;
  }

  async function check(rejected = false) {
    if (stopped) return;
    const stored = await readToken();
    if (stopped) return;
    if (stored !== token) {
      stopped = true;
      changed();
      return;
    }
    clearTimeout(timer);
    const remaining = expiresAt - Date.now();
    if (rejected || remaining <= 0) {
      stopped = true;
      expire();
    } else if (Number.isFinite(remaining)) {
      // Long-lived sessions exceed the platform's signed 32-bit timeout.
      timer = setTimeout(() => check(), Math.min(remaining, 2147483647));
    }
  }
  const resume = () => { void check(); };
  const sync = event => {
    if (event.key === 'qm_token' || event.key === 'qm_tab_session_id' || event.key === null) resume();
  };
  const responses = api.interceptors.response;
  const interceptor = responses.use(undefined, error => {
    const headers = error.config?.headers;
    const sent = headers?.Authorization || headers?.authorization;
    if (error.response?.status === 401 && sent === 'Bearer ' + token &&
        (SESSION_ERRORS.has(error.response.data?.code) || error.config.url === '/users/profile')) {
      void check(true);
    }
    return Promise.reject(error);
  });
  window.addEventListener('storage', sync);
  window.addEventListener('pageshow', resume);
  document.addEventListener('visibilitychange', resume);
  resume();
  return () => {
    stopped = true;
    clearTimeout(timer);
    responses.eject(interceptor);
    window.removeEventListener('storage', sync);
    window.removeEventListener('pageshow', resume);
    document.removeEventListener('visibilitychange', resume);
  };
}
