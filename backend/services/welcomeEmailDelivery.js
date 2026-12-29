import Notification from '../models/notificationModel.js';
import { isEmailConfigured, sendEmail, supportsEmailIdempotency } from '../utils/emailDelivery.js';
import { notificationEmail } from '../utils/emailTemplates.js';

// The dispatcher has already claimed the notification via its delivery lock.
// This email-only event deliberately bypasses push, presence and unread-count
// lookups. The persisted attempt timestamp prevents uncertain SMTP resends.
export async function dispatchWelcomeEmail({ notification, recipientUser, claimed, ownedFilter }) {
  const finish = async ({ delivered = false, error = '', suppressed = false, retryable = false } = {}) => {
    await Notification.updateOne(ownedFilter, {
      $set: {
        'delivery.lastAttemptAt': new Date(),
        'delivery.deliveredAt': delivered ? new Date() : null,
        'delivery.emailDelivered': delivered,
        'delivery.emailError': error,
        'delivery.status': suppressed ? 'suppressed' : delivered ? 'delivered' : 'failed'
      },
      $inc: { 'delivery.queueAttempts': 1 }
    });
    return {
      delivered,
      reason: suppressed ? 'welcome_recipient_ineligible' : undefined,
      emailError: error,
      retryableWelcomeEmail: retryable
    };
  };
  if (claimed.delivery?.emailDelivered) return finish({ delivered: true });

  const mail = notificationEmail(notification, recipientUser);
  if (!mail) return finish({ suppressed: true });
  if (!isEmailConfigured()) return finish({ error: 'email_not_configured' });
  const idempotentProvider = supportsEmailIdempotency();
  if (!idempotentProvider && claimed.delivery?.emailAttemptedAt) {
    return finish({ error: 'smtp_delivery_uncertain' });
  }
  // Claim before transmitting; a crash after SMTP acceptance cannot trigger
  // another send. For Resend, retries use the same provider key within 24h.
  const attempt = await Notification.updateOne(ownedFilter, {
    $set: { 'delivery.emailAttemptedAt': new Date() }
  });
  if (!attempt.matchedCount) return { delivered: false, reason: 'stale_delivery' };

  try {
    await sendEmail({ ...mail, idempotencyKey: 'welcome-user/' + String(notification.user) });
  } catch (error) {
    const status = Number(error?.providerStatus || 0);
    const quotaExceeded = ['daily_quota_exceeded', 'monthly_quota_exceeded'].includes(error?.deliveryReason);
    const transient = status === 0 || status === 408 || status === 429 || status >= 500;
    return finish({ error: 'email_failed', retryable: idempotentProvider && transient && !quotaExceeded });
  }
  return finish({ delivered: true });
}
