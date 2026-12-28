// https://docs.pawapay.io/v2/docs/what_to_know
const production = new Set([
  '18.192.208.15', '18.195.113.136', '3.72.212.107',
  '54.73.125.42', '54.155.38.214', '54.73.130.113',
  '96.0.46.57', '96.0.47.156'
]);
const sandbox = new Set(['3.64.89.224']);

export function verifyPawaPayCallbackIp(req, res, next) {
  if (process.env.PAWAPAY_CALLBACK_IP_FILTER !== 'true') return next();
  const allowed = process.env.PAWAPAY_ENVIRONMENT?.toLowerCase() === 'production' ? production : sandbox;
  const ip = String(req.ip || '').replace(/^::ffff:/i, '');
  if (!allowed.has(ip)) return res.status(403).json({ code: 'PAWAPAY_CALLBACK_IP_DENIED' });
  return next();
}
