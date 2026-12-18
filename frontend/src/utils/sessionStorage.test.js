import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@capacitor/preferences', () => ({ Preferences: {} }));

function testStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    removeItem: key => data.delete(key),
    setItem: vi.fn((key, value) => data.set(key, value))
  };
}

let storage;
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', testStorage());
  vi.stubGlobal('sessionStorage', testStorage());
  storage = (await import('./storage.js')).default;
});
afterEach(() => vi.unstubAllGlobals());

describe('Browser login persistence', () => {
  it('does not persist a temporary session on quota failure', async () => {
    storage.setRememberMe(false);
    sessionStorage.setItem.mockImplementation(() => { throw Object.assign(new Error(), { name: 'QuotaExceededError' }); });
    expect(await storage.set('qm_token', 'temporary')).toBe(false);
    expect(localStorage.getItem('qm_token')).toBeNull();
  });
  it('clears the previous session when switching storage modes', async () => {
    storage.setRememberMe(true);
    await storage.set('qm_token', 'remembered');
    await storage.set('qm_user', { id: 'first' });
    storage.setRememberMe(false);
    expect(localStorage.getItem('qm_user')).toBeNull();
    expect(localStorage.getItem('qm_token')).toBeNull();
    await storage.set('qm_token', 'temporary');
    expect(await storage.get('qm_token')).toBe('temporary');
    storage.setRememberMe(true);
    expect(sessionStorage.getItem('qm_token')).toBeNull();
  });
  it('restores only the current tab’s temporary token after a reload', async () => {
    sessionStorage.setItem('qm_token', JSON.stringify('temporary'));
    localStorage.setItem('qm_token', JSON.stringify('another-account'));
    expect(await storage.get('qm_token')).toBe('temporary');
  });
});
