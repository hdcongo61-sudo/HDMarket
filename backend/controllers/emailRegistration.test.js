import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { register, sendRegisterCode, verifyRegisterEmailCode, sendRegisterPhoneCode, googleProviderRegister, appleProviderRegister } from './authController.js';
import User from '../models/userModel.js';
import PhoneBlacklist from '../models/phoneBlacklistModel.js';
import { checkVerificationCode, consumeEmailRegistrationProof, sendVerificationCode } from '../utils/firebaseVerification.js';
import { getFirebaseAdminAuth } from '../utils/firebaseAdmin.js';
import { dispatchAdminEvent } from '../services/adminEventNotificationService.js';
import { queueWelcomeEmail } from '../services/welcomeEmailService.js';
import { LEGAL_VERSION } from '../config/legalPolicy.js';

vi.mock('../utils/firebaseAdmin.js', () => ({ getFirebaseAdminAuth: vi.fn() }));
vi.mock('../utils/firebaseVerification.js', async original => ({
  ...await original(), isEmailConfigured: () => true,
  checkVerificationCode: vi.fn(), consumeEmailRegistrationProof: vi.fn(), sendVerificationCode: vi.fn()
}));
vi.mock('../services/countryService.js', async original => ({
  ...await original(), resolveCountryContext: async () => ({
    countryId: 'a'.repeat(24), country: { code: 'CG', phoneCode: '+242', officialName: 'Congo', currency: { code: 'XAF' } }
  })
}));
vi.mock('../services/configService.js', async original => ({
  ...await original(), getRuntimeConfig: async (_, opts) => opts.fallback
}));
vi.mock('../services/referralService.js', async original => ({
  ...await original(), resolveReferrerForRegistration: async () => null
}));
vi.mock('../services/adminEventNotificationService.js', () => ({ dispatchAdminEvent: vi.fn(async () => null) }));
vi.mock('../services/welcomeEmailService.js', () => ({ queueWelcomeEmail: vi.fn(async () => null) }));
vi.mock('../services/onboardingService.js', async original => ({
  ...await original(), enrollUserIfEligible: async () => {}
}));
vi.mock('../services/sessionFactory.js', async original => ({
  ...await original(), buildSession: user => ({ email: user.email, emailVerified: user.emailVerified, phoneVerified: user.phoneVerified })
}));
beforeEach(() => {
  vi.stubEnv('JWT_SECRET', 'unit-test-secret-only');
  vi.spyOn(User, 'findOne').mockResolvedValue(null);
  vi.spyOn(User, 'exists').mockResolvedValue(null);
  vi.spyOn(PhoneBlacklist, 'exists').mockResolvedValue(null);
  vi.spyOn(PhoneBlacklist, 'findOne').mockReturnValue({ select: () => ({ lean: async () => null }) });
  vi.spyOn(User, 'create').mockImplementation(async data => ({ ...data, _id: 'b'.repeat(24) }));
});
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllEnvs(); });
const input = {
  name: 'Test Buyer', phone: '+24264151569', email: 'BUYER@example.com',
  password: 'TestPassword123', acceptedLegalTerms: true, legalVersion: LEGAL_VERSION, registrationProof: 'a'.repeat(64)
};
async function invoke(handler, body) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  await handler({ body }, res, next);
  expect(next).not.toHaveBeenCalled();
  return { status: res.status.mock.calls[0]?.[0] || 200, data: res.json.mock.calls[0]?.[0] };
}
it('sends the registration OTP to the submitted email and verifies that same email', async () => {
  expect((await invoke(sendRegisterCode, { email: input.email })).status).toBe(200);
  expect(sendVerificationCode).toHaveBeenCalledWith('buyer@example.com', 'registration');
  checkVerificationCode.mockResolvedValueOnce({ status: 'approved', registrationProof: input.registrationProof });
  expect((await invoke(verifyRegisterEmailCode, { email: input.email, verificationCode: '123456' })).data.registrationProof).toBe(input.registrationProof);
  expect(checkVerificationCode).toHaveBeenCalledWith('buyer@example.com', '123456', 'registration');
});
it('creates a verified email account but never marks the unverified phone as verified', async () => {
  consumeEmailRegistrationProof.mockResolvedValueOnce(true);
  const result = await invoke(register, input);
  expect(result.status).toBe(201);
  expect(consumeEmailRegistrationProof).toHaveBeenCalledWith('buyer@example.com', input.registrationProof);
  expect(User.create).toHaveBeenCalledWith(expect.objectContaining({ email: 'buyer@example.com', emailVerified: true, phoneVerified: false }));
  expect(dispatchAdminEvent).toHaveBeenCalledExactlyOnceWith('account-verified', 'b'.repeat(24));
  expect(queueWelcomeEmail).toHaveBeenCalledTimes(1);
  expect(queueWelcomeEmail).toHaveBeenCalledWith(expect.objectContaining({ email: 'buyer@example.com', emailVerified: true }));
});
it('rejects missing, expired, reused or mismatched proof and does not create an account', async () => {
  consumeEmailRegistrationProof.mockResolvedValue(false);
  expect((await invoke(register, { ...input, registrationProof: undefined })).data.code).toBe('EMAIL_NOT_VERIFIED');
  expect((await invoke(register, { ...input, email: 'other@example.com' })).data.code).toBe('EMAIL_NOT_VERIFIED');
  expect(User.create).not.toHaveBeenCalled();
  expect(queueWelcomeEmail).not.toHaveBeenCalled();
  expect(dispatchAdminEvent).not.toHaveBeenCalled();
});
it('retires password signup SMS without sending anything', async () => {
  expect((await invoke(sendRegisterPhoneCode, { phone: input.phone })).status).toBe(410);
  expect(sendVerificationCode).not.toHaveBeenCalled();
});

it('does not delay or fail registration if welcome-email delivery fails', async () => {
  consumeEmailRegistrationProof.mockResolvedValueOnce(true);
  queueWelcomeEmail.mockRejectedValueOnce(new Error('provider unavailable'));
  const result = await invoke(register, input);
  expect(result.status).toBe(201);
});

it.each([
  ['google.com', googleProviderRegister],
  ['apple.com', appleProviderRegister]
])('queues welcome after a verified %s signup, not for unverified provider claims', async (providerId, handler) => {
  getFirebaseAdminAuth.mockReturnValue({ verifyIdToken: vi.fn().mockResolvedValue({
    uid: 'provider-test-id', email: 'social@example.invalid', email_verified: true,
    name: 'Social Client', firebase: { sign_in_provider: providerId }
  }) });
  const result = await invoke(handler, { ...input, idToken: 'fixture-id-token' });
  expect(result.status).toBe(201);
  expect(User.create).toHaveBeenCalledWith(expect.objectContaining({ email: 'social@example.invalid', emailVerified: true }));
  expect(queueWelcomeEmail).toHaveBeenCalledWith(expect.objectContaining({ email: 'social@example.invalid', emailVerified: true }));
  expect(dispatchAdminEvent).toHaveBeenCalledExactlyOnceWith('account-verified', 'b'.repeat(24));
});
it('does not queue welcome from an unverified provider credential', async () => {
  getFirebaseAdminAuth.mockReturnValue({ verifyIdToken: vi.fn().mockResolvedValue({
    uid: 'provider-test-id', email: 'social@example.invalid', email_verified: false,
    firebase: { sign_in_provider: 'google.com' }
  }) });
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  await googleProviderRegister({ body: { ...input, idToken: 'fixture-token' } }, res, next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'PROVIDER_EMAIL_NOT_VERIFIED' }));
  expect(User.create).not.toHaveBeenCalled();
  expect(queueWelcomeEmail).not.toHaveBeenCalled();
  expect(dispatchAdminEvent).not.toHaveBeenCalled();
});
