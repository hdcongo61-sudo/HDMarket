import { hashToken } from './sessionSecurityService.js';

// Both registration endpoints use the verified bearer session, never client-supplied dates.
export const pushSessionFields = (req) => ({
  sessionHash: hashToken(req.authToken),
  sessionIssuedAt: new Date(Number(req.authDecoded?.iat || 0) * 1000),
  sessionExpiresAt: new Date(Number(req.authDecoded?.exp || 0) * 1000)
});

export const sessionDeviceFilter = (req) => ({
  user: req.user.id,
  sessionHash: hashToken(req.authToken)
});

export const activePushFilter = (user, now = new Date()) => ({
  user: user._id,
  isActive: true,
  sessionHash: { $type: 'string' },
  sessionExpiresAt: { $gt: now },
  sessionIssuedAt: { $gt: user.sessionsInvalidatedAt || new Date(0) }
});
