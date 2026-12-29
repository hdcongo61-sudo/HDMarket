import { beforeEach, expect, it, vi } from 'vitest';
import { createNotification } from '../utils/notificationService.js';
import { queueWelcomeEmail } from './welcomeEmailService.js';
import { welcomeEmailAddressHash } from '../utils/emailTemplates.js';
vi.mock('../utils/notificationService.js', () => ({ createNotification: vi.fn(async () => ({ _id: 'one' })) }));
const user = { _id: 'a'.repeat(24), name: 'Test client', email: 'verified@example.invalid', emailVerified: true };
beforeEach(() => vi.clearAllMocks());

it('queues a single, deduplicated email-only event for a verified registration', async () => {
  await queueWelcomeEmail(user);
  expect(createNotification).toHaveBeenCalledTimes(1);
  const job = createNotification.mock.calls[0][0];
  expect(job).toMatchObject({
    type: 'welcome_email', userId: user._id, actorId: user._id,
    channels: ['EMAIL'], pushEnabled: false, socketEnabled: false,
    dedupeKey: 'welcome-email:v1', metadata: { welcomeEmailAddressHash: welcomeEmailAddressHash(user.email) }
  });
  expect(JSON.stringify(job)).not.toContain(user.email);
  expect(job.expiresAt.getTime() - Date.now()).toBeLessThan(24 * 60 * 60 * 1000);
});
it('does not enqueue for unverified, missing or empty addresses', async () => {
  await queueWelcomeEmail({ ...user, emailVerified: false });
  await queueWelcomeEmail({ ...user, email: null });
  await queueWelcomeEmail({ ...user, email: '   ' });
  await queueWelcomeEmail(null);
  expect(createNotification).not.toHaveBeenCalled();
});
