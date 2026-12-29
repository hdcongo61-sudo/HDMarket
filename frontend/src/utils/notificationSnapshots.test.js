import { beforeEach, describe, expect, it, vi } from 'vitest';
const { entries } = vi.hoisted(() => ({ entries: new Map() }));
vi.mock('./storage', () => ({
  default: {
    get: async key => entries.get(key),
    set: async (key, value) => { entries.set(key, value); return true; },
    remove: async key => entries.delete(key),
    keys: async () => [...entries.keys()]
  }
}));
import { clearNotificationSnapshot, clearNotificationSnapshots, loadNotificationSnapshot, saveNotificationSnapshot } from './notificationSnapshots.js';

describe('notification snapshots', () => {
  const scope = '["buyer-a","CG","user","person"]';
  const data = { alerts: [{ _id: 'a', title: 'Private inbox' }], unreadCount: 1 };
  beforeEach(() => { entries.clear(); });

  it('isolates inboxes by account and market', async () => {
    await saveNotificationSnapshot(scope, data);
    expect(await loadNotificationSnapshot(scope)).toEqual(data);
    expect(await loadNotificationSnapshot('["buyer-b","CG","user","person"]')).toBeNull();
    expect(await loadNotificationSnapshot('["buyer-a","CD","user","person"]')).toBeNull();
  });
  it('clears old notifications and queued writes without erasing other app data', async () => {
    entries.set('hdmarket:offline-snapshot:v1:notifications:old-account', {});
    entries.set('qm_token', 'token');
    const pending = saveNotificationSnapshot(scope, data);
    await clearNotificationSnapshots();
    await pending;
    expect(await loadNotificationSnapshot(scope)).toBeNull();
    expect([...entries.keys()]).toEqual(['qm_token']);
  });
  it('rejects expired snapshots and clears revoked access', async () => {
    await saveNotificationSnapshot(scope, data);
    const entry = [...entries.values()][0];
    entry.timestamp = Date.now() - 61 * 60_000;
    expect(await loadNotificationSnapshot(scope)).toBeNull();
    await saveNotificationSnapshot(scope, data);
    await clearNotificationSnapshot(scope);
    expect(await loadNotificationSnapshot(scope)).toBeNull();
  });
});
