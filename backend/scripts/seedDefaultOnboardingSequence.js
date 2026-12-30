import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import OnboardingSequence from '../models/onboardingSequenceModel.js';
import User from '../models/userModel.js';
import { recommendedBuyerSequence } from '../services/onboardingRecommended.js';

// Fresh installations only; the stable historical slug protects existing
// active or edited sequences. Never backfill or enroll existing accounts.
const SLUG = 'default-onboarding-v1';
const activate = process.argv.includes('--activate');

const run = async () => {
  await connectDB();

  const existing = await OnboardingSequence.findOne({ slug: SLUG });
  if (existing) {
    console.log(`Sequence "${SLUG}" already exists (id=${existing._id}) — leaving it untouched.`);
    console.log('Use the recommended draft in Admin > Onboarding to create a replacement.');
    return;
  }

  const founder = await User.findOne({ role: 'founder' }).select('_id').lean();
  const admin = founder || (await User.findOne({ role: 'admin' }).select('_id').lean());
  if (!admin) {
    throw new Error('No founder/admin user found to attribute this seed to — create one first.');
  }

  const sequence = await OnboardingSequence.create({
    ...recommendedBuyerSequence(),
    slug: SLUG,
    isActive: activate,
    activatedAt: activate ? new Date() : null,
    createdBy: admin._id
  });

  console.log(`Created onboarding sequence "${sequence.name}" (id=${sequence._id}, active=${sequence.isActive}).`);
  if (!activate) {
    console.log('Not activated — activate it from Admin > Onboarding.');
  }
};

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
