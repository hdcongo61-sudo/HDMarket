import { beforeEach, expect, it, vi } from 'vitest';
import VerificationCode from '../models/verificationCodeModel.js';
import { checkVerificationCode, consumeEmailRegistrationProof } from './firebaseVerification.js';
vi.mock('../models/verificationCodeModel.js', () => ({ default: { findOne: vi.fn(), updateMany: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../services/configService.js', () => ({ getRuntimeConfig: async () => 5 }));
beforeEach(() => vi.resetAllMocks());
it('issues one hashed registration proof after a valid email code and consumes it once for that email', async () => {
  VerificationCode.findOne.mockResolvedValue({ _id: 'verification', attempts: 0 });
  VerificationCode.updateOne.mockResolvedValueOnce({ modifiedCount: 1 });
  const result = await checkVerificationCode('BUYER@example.com', '123456', 'registration');
  expect(result.status).toBe('approved');
  const proof = result.registrationProof;
  expect(proof).toMatch(/^[a-f0-9]{64}$/);
  const hash = VerificationCode.updateOne.mock.calls[0][1].$set.registrationProofHash;
  expect(hash).not.toBe(proof);
  VerificationCode.updateOne.mockResolvedValueOnce({ modifiedCount: 0 }).mockResolvedValueOnce({ modifiedCount: 1 }).mockResolvedValueOnce({ modifiedCount: 0 });
  expect(await consumeEmailRegistrationProof('other@example.com', proof)).toBe(false);
  expect(await consumeEmailRegistrationProof('BUYER@example.com', proof)).toBe(true);
  expect(VerificationCode.updateOne).toHaveBeenLastCalledWith({
    email: 'buyer@example.com', type: 'registration', used: true, registrationProofHash: hash,
    expiresAt: { $gt: expect.any(Date) }
  }, { $unset: { registrationProofHash: 1 } });
  expect(await consumeEmailRegistrationProof('buyer@example.com', proof)).toBe(false);
});
it('does not issue proof for an incorrect code, a reused code, or another purpose', async () => {
  VerificationCode.findOne.mockResolvedValueOnce(null).mockResolvedValue({ _id: 'verification', attempts: 0 });
  expect(await checkVerificationCode('buyer@example.com', '000000', 'registration')).toMatchObject({ status: 'rejected' });
  VerificationCode.updateOne.mockResolvedValueOnce({ modifiedCount: 0 }).mockResolvedValueOnce({ modifiedCount: 1 });
  expect(await checkVerificationCode('buyer@example.com', '123456', 'registration')).toMatchObject({ status: 'rejected' });
  expect((await checkVerificationCode('buyer@example.com', '123456', 'password_reset')).registrationProof).toBeUndefined();
  expect(await consumeEmailRegistrationProof('buyer@example.com', undefined)).toBe(false);
});
