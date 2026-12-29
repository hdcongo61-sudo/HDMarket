import mongoose from 'mongoose';

// A buyer reference for one purchase. Never a login identity.
const schema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true },
  phone: { type: String, required: true, index: true },
  // Missing on legacy SMS purchases. A delivery phone alone is not proof of ownership.
  verifiedEmail: { type: String, trim: true, lowercase: true, default: null },
  name: { type: String, required: true },
  countryId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'Country' },
  sessionHash: { type: String, select: false, index: true },
  sessionUntil: Date,
  checkoutId: { type: String, index: true },
  referenceEmailSentAt: Date,
  referenceEmailLeaseUntil: Date,
  legalVersion: String,
  acceptedAt: Date,
  discardAt: { type: Date, expires: 0 }
}, { timestamps: true });

export default mongoose.models.GuestCheckout || mongoose.model('GuestCheckout', schema);
