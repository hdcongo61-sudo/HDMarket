import { describe, expect, it } from 'vitest';
import { activePushFilter, pushSessionFields, sessionDeviceFilter } from './pushSession.js';

const request = {
  authToken: 'first-session',
  user: { id: 'customer' },
  authDecoded: { iat: 100, exp: 200 }
};

describe('push registration ownership', () => {
  it('targets only the signing-out session, without storing its bearer token', () => {
    const fields = pushSessionFields(request);
    expect(fields.sessionHash).not.toBe(request.authToken);
    expect(sessionDeviceFilter(request)).toEqual({ user: 'customer', sessionHash: fields.sessionHash });
    expect(sessionDeviceFilter({ ...request, authToken: 'second-session' }).sessionHash)
      .not.toBe(fields.sessionHash);
  });

  it('requires active, session-bound devices with an unexpired login after invalidation', () => {
    const fields = pushSessionFields(request);
    const filter = activePushFilter({ _id: 'customer', sessionsInvalidatedAt: new Date(100000) }, new Date(200000));
    expect(filter).toEqual({
      user: 'customer', isActive: true, sessionHash: { $type: 'string' },
      sessionIssuedAt: { $gt: fields.sessionIssuedAt },
      sessionExpiresAt: { $gt: fields.sessionExpiresAt }
    });
  });
});
