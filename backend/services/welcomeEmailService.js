import { createNotification } from '../utils/notificationService.js';
import { welcomeEmailAddressHash } from '../utils/emailTemplates.js';

// Called only for successful account creation, never logins, code delivery,
// profile edits or historical users. The unique (user, dedupeKey) index
// and one-time notification dedupe guard protect concurrent dispatches.
export async function queueWelcomeEmail(user) {
  if (!user?._id || user.emailVerified !== true || !user.email?.trim()) return null;
  return createNotification({
    userId: user._id,
    actorId: user._id,
    allowSelf: true,
    type: 'welcome_email',
    priority: 'LOW',
    channels: ['EMAIL'],
    pushEnabled: false,
    socketEnabled: false,
    countryId: user.countryId || null,
    dedupeKey: 'welcome-email:v1',
    entityType: 'user',
    entityId: String(user._id),
    title: 'Bienvenue sur HDMarket !',
    message: 'Votre compte est prêt.',
    snapshot: { actorName: user.name || '' },
    metadata: { welcomeEmailAddressHash: welcomeEmailAddressHash(user.email) },
    // Resend's provider idempotency window is 24 hours. Never deliver a
    // long-stalled welcome outside that window.
    expiresAt: new Date(Date.now() + 23 * 60 * 60 * 1000)
  });
}
