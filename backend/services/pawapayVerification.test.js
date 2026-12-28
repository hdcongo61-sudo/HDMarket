import crypto from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { pawapayRequest, verifyPawaPayMessage } from './pawapayService.js';
import { verifyPawaPayCallbackIp } from '../middlewares/pawapayCallbackIp.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const keys = ['old', 'new'].map(id => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return { id, privateKey, key: publicKey.export({ type: 'spki', format: 'pem' }) };
});
const body = '{"status":"COMPLETED"}';
function signed(signer, callback = false, id = signer.id) {
  const now = Math.floor(Date.now() / 1000);
  const headers = {
    'signature-date': new Date().toISOString(),
    'content-type': 'application/json',
    'content-digest': 'sha-512=:' + crypto.createHash('sha512').update(body).digest('base64') + ':'
  };
  const values = callback
    ? { '@method': 'POST', '@authority': 'shop.test', '@path': '/callback', ...headers }
    : { '@status': '200', ...headers };
  const names = Object.keys(values).map(n => JSON.stringify(n)).join(' ');
  const params = `(${names});alg="ecdsa-p256-sha256";keyid="${id}";created=${now};expires=${now + 60}`;
  const lines = Object.entries(values).map(([name, value]) => `"${name}": ${value}`);
  lines.push(`"@signature-params": ${params}`);
  const sig = crypto.sign('sha256', Buffer.from(lines.join('\n')), signer.privateKey);
  headers.signature = 'other=:AAAA:, sig-pp=:' + sig.toString('base64') + ':';
  headers['signature-input'] = 'other=("@status");keyid="other", sig-pp=' + params;
  if (!callback) return headers;
  return { method: 'POST', originalUrl: '/callback', rawBody: Buffer.from(body),
    get: name => name === 'host' ? 'shop.test' : headers[name] };
}

it('refreshes on rotation and selects the named key across callbacks and responses', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubEnv('PAWAPAY_BASE_URL', 'https://provider.test/v2');
  vi.stubEnv('PAWAPAY_ENABLED', 'true');
  vi.stubEnv('PAWAPAY_API_TOKEN', 'test');
  const publicKeys = keys.map(({ id, key }) => ({ id, key }));
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(publicKeys.slice(0, 1)))
    .mockResolvedValueOnce(Response.json(publicKeys));
  vi.stubGlobal('fetch', fetchMock);
  expect(await verifyPawaPayMessage(signed(keys[0], true))).toBe(true);
  vi.advanceTimersByTime(301000);
  expect(await verifyPawaPayMessage(signed(keys[1], true))).toBe(true);
  expect(await verifyPawaPayMessage(signed(keys[0], true, 'new'))).toBe(false);
  expect(await verifyPawaPayMessage(signed(keys[0], true, 'unknown'))).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  for (const signer of keys) {
    fetchMock.mockResolvedValueOnce(new Response(body, { headers: signed(signer) }));
    await expect(pawapayRequest('status')).resolves.toEqual(JSON.parse(body));
  }
  vi.stubEnv('PAWAPAY_SIGNED_RESPONSES_REQUIRED', 'true');
  for (const headers of [signed(keys[1]), {}]) {
    fetchMock.mockResolvedValueOnce(new Response('{}', { headers }));
    await expect(pawapayRequest('status')).rejects.toMatchObject({ code: 'PAWAPAY_INVALID_RESPONSE_SIGNATURE' });
  }
});

it.each(['96.0.46.57', '::ffff:96.0.47.156', '18.192.208.15', '192.0.2.1'])('filters callback IP %s', ip => {
  vi.stubEnv('PAWAPAY_CALLBACK_IP_FILTER', 'true');
  vi.stubEnv('PAWAPAY_ENVIRONMENT', 'production');
  const next = vi.fn();
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  verifyPawaPayCallbackIp({ ip }, res, next);
  expect(next).toHaveBeenCalledTimes(ip === '192.0.2.1' ? 0 : 1);
  if (ip === '192.0.2.1') expect(res.status).toHaveBeenCalledWith(403);
});
