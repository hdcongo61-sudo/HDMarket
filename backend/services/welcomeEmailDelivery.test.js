import { beforeEach, expect, it, vi } from 'vitest';
import Notification from '../models/notificationModel.js';
import { sendEmail, isEmailConfigured, supportsEmailIdempotency } from '../utils/emailDelivery.js';
import { welcomeEmailAddressHash } from '../utils/emailTemplates.js';
import { dispatchWelcomeEmail } from './welcomeEmailDelivery.js';
vi.mock('../models/notificationModel.js', () => ({ default: {
  updateOne: vi.fn(async () => ({ matchedCount: 1 }))
} }));
vi.mock('../utils/emailDelivery.js', () => ({
  sendEmail: vi.fn(), isEmailConfigured: vi.fn(), supportsEmailIdempotency: vi.fn()
}));
const recipient = { email: 'verified@example.invalid', emailVerified: true, isActive: true };
const event = { user: 'a'.repeat(24), type: 'welcome_email', channels: ['EMAIL'],
  metadata: { welcomeEmailAddressHash: welcomeEmailAddressHash(recipient.email) }, snapshot: { actorName: 'Client' } };
const base = { notification: event, recipientUser: recipient, claimed: { delivery: {} }, ownedFilter: { _id: 'one', 'delivery.lockId': 'lock' } };
beforeEach(() => { vi.clearAllMocks(); isEmailConfigured.mockReturnValue(true); supportsEmailIdempotency.mockReturnValue(true); sendEmail.mockResolvedValue({ id: 'email-1' }); });

it('sends the email-only event with stable provider identity and persists successful delivery', async () => {
  expect(await dispatchWelcomeEmail(base)).toMatchObject({ delivered: true, emailError: '' });
  expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({
    to: recipient.email, idempotencyKey: 'welcome-user/' + event.user, subject: 'Bienvenue sur HDMarket !'
  }));
  expect(Notification.updateOne).toHaveBeenCalledWith(base.ownedFilter, expect.objectContaining({
    $set: expect.objectContaining({ 'delivery.emailDelivered': true, 'delivery.status': 'delivered' })
  }));
});
it('never sends again after successful delivery or SMTP attempt with uncertain outcome', async () => {
  await dispatchWelcomeEmail({ ...base, claimed: { delivery: { emailDelivered: true } } });
  supportsEmailIdempotency.mockReturnValue(false);
  expect(await dispatchWelcomeEmail({ ...base, claimed: { delivery: { emailAttemptedAt: new Date() } } })).toMatchObject({
    delivered: false, emailError: 'smtp_delivery_uncertain', retryableWelcomeEmail: false
  });
  expect(sendEmail).not.toHaveBeenCalled();
});
it('permits bounded provider-idempotent retries after transient errors, never SMTP ambiguity or quota exhaustion', async () => {
  sendEmail.mockRejectedValueOnce(Object.assign(new Error('failure'), { providerStatus: 503 }));
  expect(await dispatchWelcomeEmail(base)).toMatchObject({ delivered: false, retryableWelcomeEmail: true });
  sendEmail.mockRejectedValueOnce(Object.assign(new Error('quota'), { providerStatus: 429, deliveryReason: 'daily_quota_exceeded' }));
  expect(await dispatchWelcomeEmail(base)).toMatchObject({ delivered: false, retryableWelcomeEmail: false });
  supportsEmailIdempotency.mockReturnValue(false);
  sendEmail.mockRejectedValueOnce(new Error('SMTP error'));
  expect(await dispatchWelcomeEmail(base)).toMatchObject({ delivered: false, retryableWelcomeEmail: false });
});
it('suppresses a changed/unverified address even if the queue reached delivery', async () => {
  for (const updated of [{ ...recipient, emailVerified: false }, { ...recipient, email: 'other@example.invalid' }, null]) {
    expect(await dispatchWelcomeEmail({ ...base, recipientUser: updated })).toMatchObject({
      delivered: false, reason: 'welcome_recipient_ineligible'
    });
  }
  expect(sendEmail).not.toHaveBeenCalled();
});
