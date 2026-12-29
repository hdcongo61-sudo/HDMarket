import { afterEach, expect, it, vi } from 'vitest';
import User from '../models/userModel.js';
import * as verification from '../utils/firebaseVerification.js';
import * as cache from '../utils/cache.js';
import { addProfileEmail, updateProfile } from './userController.js';

const address = 'original@example.com';
afterEach(() => vi.restoreAllMocks());

async function submit(handler, email, existing = address, emailVerified = false) {
  const user = new User({ email: existing, emailVerified });
  vi.spyOn(User, 'findById').mockResolvedValue(user);
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  await handler({ user: { id: user.id }, body: { email } }, res, err => { throw err; });
  return res;
}

it.each([true, false])('locks an existing address on both endpoints (verified: %s)', async verified => {
  const write = vi.spyOn(User, 'findOneAndUpdate').mockResolvedValue(null);
  for (const handler of [addProfileEmail, updateProfile]) {
    const res = await submit(handler, 'other@example.com', address, verified);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'ACCOUNT_EMAIL_LOCKED' }));
  }
  expect(write).not.toHaveBeenCalled();
});
it('rejects removing a saved email', async () => {
  expect((await submit(updateProfile, '')).status).toHaveBeenCalledWith(409);
});
it('allows resending a code to the same address without rewriting it', async () => {
  vi.spyOn(verification, 'isEmailConfigured').mockReturnValue(true);
  const send = vi.spyOn(verification, 'sendVerificationCode').mockResolvedValue({});
  await submit(addProfileEmail, address.toUpperCase());
  expect(send).toHaveBeenCalledWith(address, 'profile_email_add');
});
it('sets a first address only while empty and rejects a concurrent replacement', async () => {
  vi.spyOn(cache, 'invalidateUserCache').mockResolvedValue();
  vi.spyOn(verification, 'isEmailConfigured').mockReturnValue(false);
  const write = vi.spyOn(User, 'findOneAndUpdate').mockResolvedValueOnce(new User({ email: address })).mockResolvedValueOnce(null);
  const res = await submit(addProfileEmail, address, null);
  expect(write.mock.calls[0][0].email).toEqual({ $in: [null, ''] });
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({user: expect.objectContaining({ email: address, emailVerified: false })}));
  expect((await submit(addProfileEmail, 'other@example.com', null)).status).toHaveBeenCalledWith(409);
});
