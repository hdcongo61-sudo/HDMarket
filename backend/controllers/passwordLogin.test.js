import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import User from '../models/userModel.js';
import { login } from './authController.js';

vi.mock('../services/countryService.js', async importOriginal => ({
  ...await importOriginal(),
  resolveCountryContext: async () => ({ country: { phoneCode: '+242' } })
}));
vi.mock('../services/configService.js', async importOriginal => ({
  ...await importOriginal(),
  getRuntimeConfig: async (_, options) => options.fallback
}));

const password = 'SyntheticTestOnly123';
let account;
beforeEach(async () => {
  vi.stubEnv('JWT_SECRET', 'test-only-session-secret');
  vi.stubEnv('RENDER_GIT_COMMIT', 'abcdef1234567890');
  account = new User({
    email: 'sample@example.test', phone: '+24260000001',
    password: await bcrypt.hash(password, 4), isActive: true, role: 'user'
  });
  vi.spyOn(account, 'save').mockResolvedValue(account);
  vi.spyOn(User, 'findOne').mockImplementation(async query =>
    query.email === account.email || query.phone === account.phone ? account : null);
  vi.spyOn(User, 'find').mockImplementation(query => ({
    limit: async () => query.phone.$in.includes(account.phone) ? [account] : []
  }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function submit(body) {
  const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  await login({ body }, response, next);
  expect(next).not.toHaveBeenCalled();
  return { status: response.status.mock.calls[0]?.[0] ?? 200, body: response.json.mock.calls[0][0] };
}

it.each([{ phone: '06 000 0001' }, { phone: '+242060000001' }, { email: 'SAMPLE@example.test' }])(
  'creates a session for the same synthetic account via %o', async identifier => {
    const result = await submit({ ...identifier, password });
    expect(result.status).toBe(200);
    expect(result.body.token).toBeTruthy();
    expect(account.save).not.toHaveBeenCalled();
  }
);

it('provides a private diagnostic stage and identical public errors with unique references', async () => {
  const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const wrong = await submit({ phone: '060000001', password: 'WrongExample123' });
  const missing = await submit({ email: 'missing@example.test', password });
  expect(wrong.status).toBe(401);
  expect(missing.status).toBe(401);
  expect(wrong.body.reference).toMatch(/^[0-9a-f]{16}$/);
  expect(wrong.body.reference).not.toBe(missing.body.reference);
  expect(wrong.body).toEqual({ ...missing.body, reference: wrong.body.reference });
  expect(account.failedLoginAttempts).toBe(1);
  expect(warnings.mock.calls.map(([line]) => JSON.parse(line))).toEqual([
    { event: 'login_rejected', method: 'phone', reference: wrong.body.reference, stage: 'password_check', revision: 'abcdef123456' },
    { event: 'login_rejected', method: 'email', reference: missing.body.reference, stage: 'account_lookup', revision: 'abcdef123456' }
  ]);
});
