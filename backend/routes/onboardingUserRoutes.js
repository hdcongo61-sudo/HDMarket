import express from 'express';
import mongoose from 'mongoose';
import { protect } from '../middlewares/authMiddleware.js';
import { getUserOnboardingState, recordUserOnboardingCta } from '../services/onboardingService.js';

const router = express.Router();
router.use(protect);

router.get('/me', async (req, res, next) => {
  try {
    const state = await getUserOnboardingState(req.user.id);
    res.json({ onboarding: state });
  } catch (error) {
    next(error);
  }
});

router.post('/me/cta', async (req, res, next) => {
  const enrollmentId = req.body?.enrollmentId;
  const stepOrder = req.body?.stepOrder;
  if (typeof enrollmentId !== 'string' || !mongoose.isValidObjectId(enrollmentId) || !Number.isInteger(stepOrder) || stepOrder < 0) {
    return res.status(400).json({ message: 'Étape invalide.' });
  }
  try {
    const recorded = await recordUserOnboardingCta(req.user.id, enrollmentId, stepOrder);
    // A stale card is harmless (e.g. worker just advanced the sequence).
    return res.json({ recorded });
  } catch (error) { return next(error); }
});

export default router;
