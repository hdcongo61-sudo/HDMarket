import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import User from '../models/userModel.js';
import { schemas } from '../middlewares/validate.js';
import { checkVerificationCode } from '../utils/firebaseVerification.js';
import { resetPassword, sendPasswordResetPhoneCode, resetPasswordWithPhoneCode } from './authController.js';
import { sendPhoneVerificationCode, checkPhoneVerificationCode } from '../utils/phoneVerification.js';

const countryId = 'a'.repeat(24);
vi.mock('../services/countryService.js', async original => ({
  ...await original(),
  resolveCountryContext: async ({ requestedCountry }) => ({
    country: { phoneCode: requestedCountry === 'a'.repeat(24) ? '+243' : '+242' }
  })
}));
vi.mock('../utils/firebaseVerification.js', async original => ({
  ...await original(), isEmailConfigured: () => true, checkVerificationCode: vi.fn()
}));
vi.mock('../utils/phoneVerification.js', async original => ({
  ...await original(), isPhoneOtpConfigured: () => true,
  sendPhoneVerificationCode: vi.fn(), checkPhoneVerificationCode: vi.fn()
}));

let accounts;
beforeEach(() => {
  accounts = [];
  vi.spyOn(User, 'find').mockImplementation(query => ({
    limit: async n => accounts.filter(user => query.phone.$in.includes(user.phone)).slice(0, n)
  }));
});
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

async function submit(input, reset = false) {
  const schema = reset ? schemas.passwordResetPhone : schemas.passwordForgotPhone;
  const { error, value } = schema.validate(input, { stripUnknown: true });
  expect(error).toBeUndefined();
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  await (reset ? resetPasswordWithPhoneCode : sendPasswordResetPhoneCode)({ body: value }, res, next);
  expect(next).not.toHaveBeenCalled();
  return { status: res.status.mock.calls[0]?.[0] || 200, body: res.json.mock.calls[0][0] };
}
const resetFields = { verificationCode: '123456', newPassword: 'SyntheticTestOnly123' };

it('keeps email recovery errors private and leaves phone verification unchanged', async () => {
  const user = { phoneVerified: false, save: vi.fn() };
  vi.spyOn(User, 'findOne').mockResolvedValueOnce(null).mockResolvedValue(user);
  const submitEmail = async () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    await resetPassword({ body: { email: 'test@example.test', ...resetFields } }, res, next);
    expect(next).not.toHaveBeenCalled();
    return [res.status.mock.calls[0]?.[0] || 200, res.json.mock.calls[0][0]];
  };
  const missing = await submitEmail();
  expect(missing[0]).toBe(400);
  checkVerificationCode.mockResolvedValueOnce({ status: 'denied' });
  expect(await submitEmail()).toEqual(missing);
  expect(user.save).not.toHaveBeenCalled();
  checkVerificationCode.mockResolvedValueOnce({ status: 'approved' });
  expect((await submitEmail())[0]).toBe(200);
  expect(user.phoneVerified).toBe(false);
  expect(user.emailVerified).toBe(true);
  expect(user.sessionsInvalidatedAt).toBeInstanceOf(Date);
  expect(user.save).toHaveBeenCalledOnce();
});

it.each([
  ['0812345678', countryId, '+243812345678'],
  ['+243812345678', undefined, '+243812345678'],
  ['06 000 0001', undefined, '+242060000001']
])('uses one stored SMS destination for %s', async (phone, countryId, destination) => {
  const user = { phone: destination, save: vi.fn() };
  accounts.push(user);
  const input = { phone, countryId };
  expect((await submit(input)).status).toBe(200);
  expect(sendPhoneVerificationCode).toHaveBeenCalledWith(destination, 'password_reset');
  checkPhoneVerificationCode.mockResolvedValueOnce({ status: 'approved' });
  expect((await submit({ ...input, ...resetFields }, true)).status).toBe(200);
  expect(checkPhoneVerificationCode).toHaveBeenCalledWith(destination, '123456', 'password_reset');
  expect(user.phoneVerified).toBe(true);
  expect(user.sessionsInvalidatedAt).toBeInstanceOf(Date);
  expect(user.save).toHaveBeenCalledOnce();
});
it('keeps missing, ambiguous and rejected recovery attempts private', async () => {
  const input = { phone: '060000001' };
  const missing = await submit(input);
  const invalid = await submit({ ...input, ...resetFields }, true);
  accounts.push({ phone: '+242060000001' }, { phone: '+24260000001' });
  expect(await submit(input)).toEqual(missing);
  expect(sendPhoneVerificationCode).not.toHaveBeenCalled();
  accounts.pop();
  checkPhoneVerificationCode.mockResolvedValueOnce({ status: 'denied' });
  expect(await submit({ ...input, ...resetFields }, true)).toEqual(invalid);
  expect(invalid.status).toBe(400);
});

it('does not use an unverified phone for recovery of an email-verified account', async () => {
  const input = { phone: '060000001' };
  accounts.push({ phone: '+242060000001', emailVerified: true, phoneVerified: false, save: vi.fn() });
  expect((await submit(input)).status).toBe(200);
  expect(sendPhoneVerificationCode).not.toHaveBeenCalled();
  expect((await submit({ ...input, ...resetFields }, true)).status).toBe(400);
  expect(checkPhoneVerificationCode).not.toHaveBeenCalled();
  expect(accounts[0].save).not.toHaveBeenCalled();
});
