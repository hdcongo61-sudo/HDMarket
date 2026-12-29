import { expect, it, vi } from 'vitest';
import VerificationCode from '../models/verificationCodeModel.js';
import { sendVerificationCode } from './firebaseVerification.js';

vi.mock('../models/verificationCodeModel.js', () => ({
  default: { updateMany: vi.fn(), create: vi.fn(async () => ({ _id: 'failed-request' })), deleteOne: vi.fn() }
}));
vi.mock('./emailDelivery.js', () => ({
  isEmailConfigured: () => true,
  sendEmail: async () => { throw Object.assign(new Error('private'), { providerStatus: 403, deliveryReason: 'domain_not_verified' }); }
}));
it('removes only the undelivered code and logs no personal data', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await expect(sendVerificationCode('test@example.invalid', 'password_reset')).rejects.toMatchObject({ status: 503 });
    expect(VerificationCode.deleteOne).toHaveBeenCalledWith({ _id: 'failed-request', used: false });
    expect(log).toHaveBeenCalledWith('Verification email failed', 403, 'domain_not_verified');
  } finally { log.mockRestore(); }
});
