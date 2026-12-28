import api from '../services/api';

// Only public artwork/settings are cached. They are used to select the single
// HTML startup artwork on a later document load, never to interrupt a session.
export const LAUNCH_CONFIG_KEY = 'hdmarket:launch-config:v1';

export function normalizeLaunchConfig(data, now = Date.now()) {
  if (data?.splashEnabled === false || typeof data?.splashImage !== 'string') return null;
  const image = data.splashImage.trim();
  if (!/^(https:\/\/|\/(?![\/\\]))/.test(image)) return null;
  try {
    const url = new URL(image, 'https://www.hdmarket.store');
    if (url.username || url.password) return null;
  } catch { return null; }
  return {image, seconds: Math.min(30, Math.max(1, Number(data.splashDurationSeconds) || 3)), savedAt: now};
}
let pending;
export function refreshLaunchConfig() {
  if (pending) return pending;
  pending = api.get('/settings/splash', {
    skipCache: true, keepOnNavigation: true, silentGlobalError: true,
    headers: {'x-skip-cache':'1'}
  }).then(({data}) => {
    const config = normalizeLaunchConfig(data);
    try {
      if (config) {
        localStorage.setItem(LAUNCH_CONFIG_KEY, JSON.stringify(config));
        // Prime the public image for a future launch; a slow fetch must not
        // replace the currently visible artwork or delay the application.
        const image = new Image();
        image.src = config.image;
      } else {
        localStorage.removeItem(LAUNCH_CONFIG_KEY);
      }
    } catch { /* storage/image failure falls back to bundled artwork */ }
  }).catch(() => {
    // Keep a recent valid configuration on transient network failure.
  }).finally(() => { pending = undefined; });
  return pending;
}
