import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  countryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Country', required: true },
  key: { type: String, required: true },
  digest: { type: String, required: true },
  muted: { type: Boolean, required: true },
  state: { type: String, enum: ['uploading', 'ready', 'attached', 'deleting'], required: true },
  leaseUntil: { type: Date, required: true },
  leaseToken: String,
  publicId: { type: String, required: true },
  url: String
}, { timestamps: true });
schema.index({ user: 1, countryId: 1, state: 1 });
schema.index({ state: 1, leaseUntil: 1 });
export default mongoose.model('StagedProductVideo', schema);
