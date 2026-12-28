import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isEmailConfigured, sendEmail } from './emailDelivery.js';

const message = { to: 'buyer@example.invalid', subject: 'HDMarket', html: '<p>Test</p>' };
beforeEach(() => {
  vi.stubEnv('RESEND_API_KEY', 'fake-key');
  vi.stubEnv('EMAIL_FROM', 'HDMarket <noreply@hdmarket.store>');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it('requires an explicit sender', () => {
  vi.stubEnv('EMAIL_FROM', '');
  expect(isEmailConfigured()).toBe(false);
});
it('sends through the Resend HTTPS endpoint', async () => {
  fetch.mockResolvedValue(Response.json({ id: 'accepted' }));
  await expect(sendEmail(message)).resolves.toEqual({ id: 'accepted' });
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe('https://api.resend.com/emails');
  expect(options.headers.Authorization).toBe('Bearer fake-key');
  expect(JSON.parse(options.body)).toEqual({ ...message, from: process.env.EMAIL_FROM, to: [message.to] });
});
it.each([200, 403, 429])('rejects missing delivery ID or error %i without leaking content', async status => {
  fetch.mockResolvedValue(Response.json({ message: 'private' }, { status }));
  await expect(sendEmail(message)).rejects.toThrow(/^Resend delivery failed \(HTTP \d+\)$/);
  expect(fetch).toHaveBeenCalledTimes(1);
});
