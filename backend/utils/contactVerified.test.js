import { expect, it } from 'vitest';
import { hasVerifiedContact } from './contactVerified.js';
import VerificationCode from '../models/verificationCodeModel.js';
import { computeBuyerCredibilityScore } from '../services/buyerCredibilityService.js';
it.each([[true,false],[false,true],[true,true],[false,false]])('email %s and phone %s grant at most one bonus', (emailVerified,phoneVerified) => {
  const user = {email:'user@example.test',phone:'+242060000000',emailVerified,phoneVerified};
  expect(hasVerifiedContact(user)).toBe(emailVerified || phoneVerified);
  expect(computeBuyerCredibilityScore(user)).toBe(emailVerified || phoneVerified ? 85 : 80);
});
it('requires the contact and accepts profile phone verification records', async () => {
  expect(hasVerifiedContact({emailVerified:true,phoneVerified:true})).toBe(false);
  const record = new VerificationCode({phone:'+242060000000',code:'123456',type:'profile_phone_verify',expiresAt:new Date(Date.now()+600000)});
  await record.validate();
});

it('revokes only the changed contact and expires the cached score', async () => {
  const { default: User } = await import('../models/userModel.js');
  const user = User.hydrate({ name: 'Test', slug: 'test', referralCode: 'ABCDEF', email: 'old@example.test',
    emailVerified: true, phone: '+242060000000', phoneVerified: true, credibilityUpdatedAt: new Date() });
  user.email = 'new@example.test';
  await user.validate(['email', 'emailVerified', 'phoneVerified']);
  expect(user.emailVerified).toBe(false);
  expect(user.phoneVerified).toBe(true);
  expect(user.credibilityUpdatedAt).toBeNull();
  expect(hasVerifiedContact(user)).toBe(true);
});
