import { describe, expect, it, vi } from 'vitest';
import { schemas } from './validate.js';
import { LEGAL_VERSION } from '../config/legalPolicy.js';
import VerificationCode from '../models/verificationCodeModel.js';
import { checkPhoneVerificationCode, consumeRegistrationProof } from '../utils/phoneVerification.js';

vi.mock('../models/verificationCodeModel.js', () => ({
  default: { findOneAndUpdate: vi.fn(), updateOne: vi.fn() }
}));
vi.mock('../services/configService.js', () => ({ getRuntimeConfig: async () => 5 }));
vi.mock('../utils/twilioMessaging.js', () => ({}));
vi.mock('../utils/firebaseVerification.js', () => ({ normalizePhone: phone => phone }));

const phone = '242060000000';
const countryId = 'a'.repeat(24);
const account = {
  name: 'Test User', phone, countryId, acceptedLegalTerms: true,
  legalVersion: LEGAL_VERSION, password: 'Example123', email: 'test@example.com', registrationProof: 'a'.repeat(64)
};
const options = { stripUnknown: true };

describe('Public account validation', () => {
  it.each(['admin', 'manager', 'founder'])('rejects role %s', role => {
    expect(schemas.register.validate({ ...account, role }, options).error).toBeDefined();
  });
  it.each(['Short1', 'lowercase1', 'NoNumbers', 'A1' + 'x'.repeat(71), 'A1' + 'é'.repeat(36)])('rejects invalid registration passwords', password => {
    expect(schemas.register.validate({ ...account, password }, options).error).toBeDefined();
  });
  it('keeps country and proof while stripping client verification flags', () => {
    const registrationProof = 'b'.repeat(64);
    const result = schemas.register.validate({ ...account, registrationProof, phoneVerified: true, emailVerified: true }, options);
    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({ countryId, registrationProof });
    expect(result.value.phoneVerified).toBeUndefined();
    expect(result.value.emailVerified).toBeUndefined();
  });
  it('requires email and a proof for password registration', () => {
    expect(schemas.register.validate({ ...account, email: undefined }, options).error).toBeDefined();
    expect(schemas.register.validate({ ...account, registrationProof: undefined }, options).error).toBeDefined();
    expect(schemas.registerVerifyCode.validate({ email: account.email, verificationCode: '123456' }).error).toBeUndefined();
  });
  it.each([true, false, undefined])('honors login persistence %s', rememberMe => {
    const result = schemas.login.validate({ phone, countryId, password: 'legacy', rememberMe }, options);
    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({ countryId, rememberMe: rememberMe ?? false });
  });
});

describe('Registration verification', () => {
  it('does not accept missing proof or issue proof after a rejected code', async () => {
    expect(await consumeRegistrationProof(phone, undefined)).toBe(false);
    VerificationCode.findOneAndUpdate.mockResolvedValueOnce(null);
    expect(await checkPhoneVerificationCode(phone, '000000')).toMatchObject({ status: 'rejected' });
    expect(VerificationCode.updateOne).toHaveBeenCalledWith(expect.objectContaining({ used: false, attempts: { $lt: 5 } }), { $inc: { attempts: 1 } });
  });
  it('binds proof to the phone and removes its digest atomically', async () => {
    const db = VerificationCode.findOneAndUpdate;
    db.mockResolvedValueOnce({});
    const { registrationProof } = await checkPhoneVerificationCode(phone, '123456');
    const digest = db.mock.lastCall[1].$set.registrationProofHash;
    expect(digest).toHaveLength(64);
    expect(digest).not.toEqual(registrationProof);
    db.mockResolvedValueOnce({}).mockResolvedValueOnce(null);
    expect(await consumeRegistrationProof(phone, registrationProof)).toBe(true);
    expect(db).toHaveBeenLastCalledWith({
      phone, used: true, type: 'registration', registrationProofHash: digest,
      expiresAt: { $gt: expect.any(Date) }
    }, { $unset: { registrationProofHash: 1 } });
    expect(await consumeRegistrationProof(phone, registrationProof)).toBe(false);
  });
});
