import { it, expect } from 'vitest';
import { normalizeUser, hasVerifiedContact } from './normalizeUser';
it.each([[true,false],[false,true],[true,true],[false,false]])('keeps verified contact status on session restore (%s, %s)', (emailVerified, phoneVerified) => {
  const user = normalizeUser({email:'user@example.test',phone:'+242060000000',emailVerified,phoneVerified});
  expect(hasVerifiedContact(normalizeUser(user))).toBe(emailVerified || phoneVerified);
  expect(user.shopVerified).toBe(false);
});
