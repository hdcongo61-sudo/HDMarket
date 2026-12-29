import storage from './storage.js';
import { clearOfflineSnapshot, loadOfflineSnapshot, saveOfflineSnapshot } from './offlineSnapshots.js';

const PREFIX = 'hdmarket:offline-snapshot:v1:notifications:';
const key = scope => `notifications:v2:${scope}`;
const MAX_AGE_MS = 60 * 60 * 1000;
let pendingWrites = Promise.resolve();
let generation = 0;

// Serialize writes and logout cleanup so an already queued write cannot put an
// old user's private inbox back on disk after sign-out.
export function saveNotificationSnapshot(scope, counts) {
  const at = generation;
  pendingWrites = pendingWrites.catch(() => {}).then(() => {
    if (at !== generation || !scope || !Array.isArray(counts?.alerts)) return false;
    return saveOfflineSnapshot(key(scope), counts);
  });
  return pendingWrites;
}

export async function loadNotificationSnapshot(scope) {
  if (!scope) return null;
  const at = generation;
  const result = await loadOfflineSnapshot(key(scope), { maxAgeMs: MAX_AGE_MS });
  return at === generation && Array.isArray(result?.alerts) ? result : null;
}

export async function clearNotificationSnapshot(scope) {
  if (!scope) return;
  generation++;
  await pendingWrites.catch(() => {});
  await clearOfflineSnapshot(key(scope));
}

export async function clearNotificationSnapshots() {
  generation++;
  await pendingWrites.catch(() => {});
  try {
    const keys = await storage.keys?.() || [];
    await Promise.allSettled(keys.filter(item => item.startsWith(PREFIX)).map(item => storage.remove(item)));
  } catch { /* Storage failures should never prevent authentication. */ }
}
