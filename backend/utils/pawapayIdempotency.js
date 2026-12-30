import crypto from 'crypto';

const canonical = (value) => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
};

const fingerprint = body => crypto.createHash('sha256').update(JSON.stringify(canonical(body))).digest('hex');
const acquisitionNeutralKind = action => action && ['ORDER_CHECKOUT', 'INSTALLMENT_CHECKOUT'].includes(String(action.kind || '').trim().toUpperCase());

export const getPawaPayRequestIdentity = (req) => {
  const key = String(req.headers?.['idempotency-key'] || req.headers?.['x-idempotency-key'] || '').trim();
  if (!key) return null;
  const userId = String(req.user?._id || req.user?.id || '');
  const bytes = crypto.createHash('sha256').update(JSON.stringify(['pawapay-checkout', userId, key])).digest().subarray(0, 16);
  // Deterministic UUID scoped to the authenticated user; the unique checkoutId
  // index reserves the request across workers and after process restarts.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  const body = req.body || {};
  let financialBody = body;
  // A changed/withdrawn optional analytics hint must not disrupt payment retries.
  const action = body.actionContext;
  if (acquisitionNeutralKind(action)) {
    const { acquisition, ...financialAction } = action;
    financialBody = { ...body, actionContext: financialAction };
  }
  return {
    checkoutId: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
    requestFingerprint: fingerprint(financialBody)
  };
};

// Support an exact pre-release fingerprint as well. For an older checkout
// whose browser context changed, substitute only its original acquisition
// fields into the incoming body and hash it. A changed amount or other
// financial field cannot match. Never rewrite an existing checkout.
export const matchesPawaPayRequestFingerprint = (existing, identity, body = {}) => {
  const saved = existing?.requestFingerprint;
  if (!saved || !identity) return false;
  if (saved === identity.requestFingerprint) return true;
  const action = body.actionContext;
  if (!acquisitionNeutralKind(action)) return false;
  if (saved === fingerprint(body)) return true;
  const original = existing?.actionContext?.acquisition;
  if (original === undefined) return false;
  return saved === fingerprint({ ...body, actionContext: { ...action, acquisition: original } });
};
