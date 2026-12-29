import Guest from '../models/guestCheckoutModel.js';
import { sendEmail } from '../utils/emailDelivery.js';
import { guestTrackingReferenceEmail } from '../utils/emailTemplates.js';

// Only the verified address from the guest session is eligible. Deduplicate
// quote refreshes and concurrent requests, including across server instances.
export async function sendGuestTrackingReference(guest) {
  if (!guest.verifiedEmail) return undefined;
  if (guest.referenceEmailSentAt) return 'sent';
  const now = new Date();
  const lease = new Date(now.getTime() + 60_000);
  const identity = { _id: guest._id, verifiedEmail: guest.verifiedEmail };
  const filter = {
    ...identity,
    referenceEmailSentAt: { $exists: false },
    $or: [{ referenceEmailLeaseUntil: { $exists: false } }, { referenceEmailLeaseUntil: { $lte: now } }]
  };
  let claimed = false;
  try {
    const result = await Guest.updateOne(filter, { $set: { referenceEmailLeaseUntil: lease } });
    claimed = result.modifiedCount === 1;
    if (!claimed) {
      const current = await Guest.findOne(identity).select('referenceEmailSentAt').lean();
      return current?.referenceEmailSentAt ? 'sent' : 'pending';
    }
    const link = new URL('https://www.hdmarket.store/guest/track');
    link.searchParams.set('ref', guest.reference);
    await sendEmail({
      to: guest.verifiedEmail,
      ...guestTrackingReferenceEmail(guest.reference, link.href),
      idempotencyKey: 'guest-reference/' + guest.reference
    });
    await Guest.updateOne({ ...identity, referenceEmailLeaseUntil: lease }, {
      $set: { referenceEmailSentAt: new Date() }, $unset: { referenceEmailLeaseUntil: 1 }
    });
    return 'sent';
  } catch {
    if (claimed) await Guest.updateOne({ ...identity, referenceEmailLeaseUntil: lease }, {
      $unset: { referenceEmailLeaseUntil: 1 }
    }).catch(() => {});
    // Email is helpful, but must never block checkout or alter payment state.
    console.warn('[guest-checkout] Tracking reference email unavailable');
    return 'unavailable';
  }
}
