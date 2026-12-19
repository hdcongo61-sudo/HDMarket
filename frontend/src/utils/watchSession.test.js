import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchSession } from './watchSession';

let token, expire, changed, reject, stop, stored;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new EventTarget());
  token = 'test.' + btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 60 })) + '.test';
  stored = token;
  expire = vi.fn();
  changed = vi.fn();
  const response = { use: (_, handler) => { reject = handler; }, eject: vi.fn() };
  stop = watchSession({
    token, expire, changed, api: { interceptors: { response } }, readToken: async () => stored
  });
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
async function unauthorized(code, bearer = token) {
  const error = { response: { status: 401, data: { code } }, config: { headers: { Authorization: 'Bearer ' + bearer } } };
  await expect(reject(error)).rejects.toBe(error);
}
it('expires once while the app remains open', async () => {
  await vi.advanceTimersByTimeAsync(61000);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(expire).toHaveBeenCalledOnce();
});
it('ignores rejected credentials and responses for previous sessions', async () => {
  await unauthorized('INVALID_CREDENTIALS');
  await unauthorized('SESSION_INVALIDATED', 'previous');
  expect(expire).not.toHaveBeenCalled();
  await unauthorized('SESSION_INVALIDATED');
  expect(expire).toHaveBeenCalledOnce();
});
it('leaves a new account intact when another tab replaces the token', async () => {
  stored = 'other';
  window.dispatchEvent(Object.assign(new Event('storage'), { key: 'qm_token' }));
  await unauthorized('TOKEN_BLACKLISTED');
  expect(changed).toHaveBeenCalledOnce();
  expect(expire).not.toHaveBeenCalled();
});
it('stops watching a previous login on cleanup', async () => {
  stop();
  await vi.advanceTimersByTimeAsync(61000);
  expect(expire).not.toHaveBeenCalled();
});
