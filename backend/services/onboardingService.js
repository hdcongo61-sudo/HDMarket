import OnboardingSequence from '../models/onboardingSequenceModel.js';
import UserOnboardingEnrollment from '../models/userOnboardingEnrollmentModel.js';
import FeatureFlag from '../models/featureFlagModel.js';
import User from '../models/userModel.js';
import { createNotification } from '../utils/notificationService.js';
import { getRuntimeConfig, isFeatureEnabled } from './configService.js';
import { resolveCampaignDeepLink } from './notificationCampaignService.js';
import { shouldSkipStep } from './notificationConditionEvaluator.js';
import { userAllowsNotificationType } from '../utils/notificationPreferences.js';

const DELAY_UNIT_MS = Object.freeze({
  minutes: 60 * 1000,
  hours: 60 * 60 * 1000,
  days: 24 * 60 * 60 * 1000
});

const computeDelayMs = (step) => (Number(step?.delayValue) || 0) * (DELAY_UNIT_MS[step?.delayUnit] || DELAY_UNIT_MS.hours);

const orderedSteps = (sequence) => [...(sequence.steps || [])].sort((a, b) => a.order - b.order);
const USER_FIELDS = 'role accountType countryId country city commune betaTester notificationPreferences isBlocked isActive';
const matchesAudience = (sequence, user) =>
  (!sequence.countryRules?.length || sequence.countryRules.some(id => String(id) === String(user.countryId || ''))) &&
  (!sequence.roleRules?.length || sequence.roleRules.includes(user.role)) &&
  (!sequence.accountTypeRules?.length || sequence.accountTypeRules.includes(user.accountType || 'person'));

const onboardingAllowed = async user => user && !user.isBlocked && user.isActive !== false &&
  userAllowsNotificationType(user, 'onboarding') &&
  (await getRuntimeConfig('enable_notification_campaigns', { countryId: user.countryId ? String(user.countryId) : '', fallback: true })) === true;

const stepEligibility = async (step, user) => {
  if (step.featureFlagId) {
    const flag = await FeatureFlag.findById(step.featureFlagId).select('featureName').lean();
    if (!flag?.featureName || !(await isFeatureEnabled(flag.featureName, buildFeatureContext(user))).enabled) {
      return 'feature_not_available';
    }
  }
  if (step.conditions?.length && await shouldSkipStep(user._id, step.conditions, { strict: true })) return 'condition_already_met';
  // A disabled/unsupported channel must not be counted as delivered.
  if (step.channels?.inApp === false && step.channels?.push === false) return 'channel_disabled';
  return '';
};

// Guard against protocol-relative/escaped external destinations in an internal action.
const safeDeepLink = async (action) => {
  const link = await resolveCampaignDeepLink(action);
  if (!link || link.startsWith('//') || link.includes('\\') || /[\r\n]/.test(link)) return '';
  if (link.startsWith('/')) return link;
  return action?.type === 'external_url' && /^https:\/\//i.test(link) ? link : '';
};

const buildFeatureContext = (user) => ({
  role: user.role,
  accountType: user.accountType,
  userId: String(user._id),
  country: user.country,
  countryId: user.countryId ? String(user.countryId) : undefined,
  city: user.city,
  commune: user.commune,
  isBetaTester: Boolean(user.betaTester),
  isDeveloper: ['admin', 'founder'].includes(String(user.role || '').toLowerCase())
});

/**
 * Picks the single active sequence eligible for this user (country + role
 * rules, empty = applies to everyone). If several match, the most recently
 * activated one wins — admins are expected to keep at most one broad default
 * active at a time, but this keeps behavior deterministic if they don't.
 */
export const resolveEligibleSequence = async (user) => {
  const filter = { isActive: true };
  const query = OnboardingSequence.find(filter).sort({ activatedAt: -1, updatedAt: -1, _id: -1 });
  const candidates = await query.lean();
  return candidates.find(sequence => matchesAudience(sequence, user)) || null;
};

/**
 * Registration-time hook (authController.js) — fire-and-forget, must never
 * throw into the request path. Idempotent via the {userId,sequenceId}
 * unique index: a second call for the same user is a silent no-op.
 */
export const enrollUserIfEligible = async (user) => {
  if (!user?._id || !await onboardingAllowed(user)) return null;
  const sequence = await resolveEligibleSequence(user);
  if (!sequence) return null;
  const firstStep = orderedSteps(sequence)[0];
  if (!firstStep) return null;

  let enrollment;
  try {
    enrollment = await UserOnboardingEnrollment.create({
      userId: user._id,
      sequenceId: sequence._id,
      status: 'active',
      currentStep: firstStep.order,
      nextExecutionAt: new Date(Date.now() + computeDelayMs(firstStep))
    });
  } catch (error) {
    if (Number(error?.code) === 11000) return null; // already enrolled — fine
    throw error;
  }

  console.log(`[onboarding] user enrolled user=${user._id} sequence=${sequence._id}`);
  // Deliver the first eligible step immediately rather than waiting for the
  // next recurring worker tick, so "Welcome" actually feels immediate.
  if (computeDelayMs(firstStep) === 0) await processEnrollmentStep(enrollment, { sequence, user }).catch((error) => {
    console.error('[onboarding] initial step delivery failed', error);
  });
  return enrollment;
};

/**
 * Advances one enrollment by exactly one step: deliver, or skip (feature
 * flag / behavioral condition) and move on. Always leaves the enrollment in
 * a consistent state (active with a future nextExecutionAt, or completed).
 */
export const processEnrollmentStep = async (enrollment, { sequence: preloadedSequence, user: preloadedUser } = {}) => {
  const sequence = preloadedSequence || (await OnboardingSequence.findById(enrollment.sequenceId).lean());
  if (!sequence) {
    enrollment.status = 'cancelled';
    enrollment.nextExecutionAt = null;
    await enrollment.save();
    return { delivered: false, reason: 'sequence_missing' };
  }

  if (enrollment.status !== 'active') return { delivered: false, reason: 'enrollment_inactive' };
  if (!sequence.isActive) {
    enrollment.status = 'paused'; enrollment.nextExecutionAt = null;
    await enrollment.save();
    return { delivered: false, reason: 'sequence_inactive' };
  }
  const steps = orderedSteps(sequence);
  const step = steps.find((item) => item.order === enrollment.currentStep);
  if (!step) {
    enrollment.status = 'completed';
    enrollment.completedAt = new Date();
    enrollment.nextExecutionAt = null;
    await enrollment.save();
    console.log(`[onboarding] sequence completed user=${enrollment.userId} sequence=${sequence._id}`);
    return { delivered: false, reason: 'sequence_completed' };
  }

  const user =
    preloadedUser ||
    (await User.findById(enrollment.userId).select(
      USER_FIELDS
    ).lean());
  if (!user) {
    enrollment.status = 'cancelled';
    enrollment.nextExecutionAt = null;
    await enrollment.save();
    return { delivered: false, reason: 'user_missing' };
  }

  if (!matchesAudience(sequence, user) || !await onboardingAllowed(user)) {
    enrollment.status = 'cancelled';
    enrollment.cancelledAt = new Date();
    enrollment.nextExecutionAt = null;
    await enrollment.save();
    return { delivered: false, reason: 'no_longer_eligible' };
  }

  const skipReason = await stepEligibility(step, user);
  const skip = Boolean(skipReason);
  if (skip) {
    enrollment.skippedSteps = Array.from(new Set([...(enrollment.skippedSteps || []), step.order]));
    console.log(`[onboarding] step skipped user=${enrollment.userId} step=${step.order} reason=${skipReason}`);
  } else {
    const deepLink = await safeDeepLink(step.action);
    const channels = [...(step.channels?.inApp !== false ? ['IN_APP'] : []), ...(step.channels?.push !== false ? ['PUSH'] : [])];
    const notification = await createNotification({
      userId: enrollment.userId,
      actorId: enrollment.userId,
      allowSelf: true,
      type: 'onboarding',
      channels,
      pushEnabled: channels.includes('PUSH'),
      socketEnabled: channels.includes('IN_APP'),
      entityType: 'onboardingEnrollment',
      entityId: String(enrollment._id),
      dedupeKey: `onboarding:${enrollment._id}:${step.order}`,
      deepLink,
      actionLink: deepLink,
      actionLabel: deepLink ? step.action?.label || 'Découvrir' : '',
      title: step.title,
      message: step.message,
      metadata: { sequenceId: String(sequence._id), stepOrder: step.order, imageUrl: step.imageUrl || '', icon: step.icon || '' }
    });
    // A failed creation is retried by the due worker rather than counted as delivery.
    if (!notification) throw new Error('Onboarding notification not persisted');
    enrollment.deliveredSteps = Array.from(new Set([...(enrollment.deliveredSteps || []), step.order]));
    console.log(`[onboarding] step delivered user=${enrollment.userId} step=${step.order}`);
  }

  const nextStep = steps.find((item) => item.order > step.order);
  if (nextStep) {
    enrollment.currentStep = nextStep.order;
    enrollment.nextExecutionAt = new Date(Date.now() + computeDelayMs(nextStep));
  } else {
    enrollment.status = 'completed';
    enrollment.completedAt = new Date();
    enrollment.nextExecutionAt = null;
    console.log(`[onboarding] sequence completed user=${enrollment.userId} sequence=${sequence._id}`);
  }
  await enrollment.save();
  return { delivered: !skip, reason: skipReason || undefined };
};

/**
 * Recurring-worker entry point (queues/notificationCampaignQueue.js). Only
 * ever touches enrollments that are actually due — indexed on
 * {status,nextExecutionAt} — never scans the User collection.
 */
export const deliverDueSteps = async ({ limit = 200 } = {}) => {
  const due = await UserOnboardingEnrollment.find({
    status: 'active',
    nextExecutionAt: { $lte: new Date() }
  })
    .limit(limit)
    .lean(false);

  let processed = 0;
  for (const enrollment of due) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await processEnrollmentStep(enrollment);
      processed += 1;
    } catch (error) {
      console.error(`[onboarding] step processing failed enrollment=${enrollment._id}`, error);
    }
  }
  return { processed, matched: due.length };
};

/**
 * Read-only view of the user's active onboarding enrollment, for the in-app
 * checklist card (routes/onboardingUserRoutes.js → GET /api/onboarding/me).
 */
export const getUserOnboardingState = async (userId) => {
  if (!userId) return null;
  const enrollment = await UserOnboardingEnrollment.findOne({
    userId,
    status: 'active'
  }).lean();
  if (!enrollment) return null;

  const sequence = await OnboardingSequence.findById(enrollment.sequenceId).lean();
  if (!sequence?.isActive) return null;
  const user = await User.findById(userId).select(USER_FIELDS).lean();
  if (!user || !matchesAudience(sequence, user) || !await onboardingAllowed(user)) return null;

  const steps = orderedSteps(sequence);
  const nextStep = steps.find((step) => step.order === enrollment.currentStep) || null;
  if (!nextStep || await stepEligibility(nextStep, user)) return null;
  const nextLink = await safeDeepLink(nextStep.action);
  const doneCount = steps.filter((step) => step.order < enrollment.currentStep).length;

  return {
    enrollmentId: String(enrollment._id),
    sequenceId: String(enrollment.sequenceId),
    sequenceName: sequence.name || '',
    currentStep: enrollment.currentStep,
    totalSteps: steps.length,
    doneSteps: doneCount,
    deliveredSteps: (enrollment.deliveredSteps || []).map(Number),
    skippedSteps: (enrollment.skippedSteps || []).map(Number),
    progressPercent: steps.length
      ? Math.min(100, Math.round((doneCount / steps.length) * 100))
      : 100,
    nextStep: nextStep
      ? {
          order: nextStep.order,
          title: nextStep.title || '',
          message: nextStep.message || '',
          icon: nextStep.icon || '',
          action: nextStep.action?.enabled && nextLink && nextLink.startsWith('/') ? { ...nextStep.action, type: 'internal_route', target: nextLink } : { enabled: false }
        }
      : null
  };
};

export const recordUserOnboardingCta = async (userId, enrollmentId, stepOrder) => {
  const state = await getUserOnboardingState(userId);
  if (!state || state.enrollmentId !== enrollmentId || state.nextStep?.order !== stepOrder || !state.nextStep.action?.enabled) return false;
  const result = await UserOnboardingEnrollment.updateOne(
    { _id: enrollmentId, userId, status: 'active', currentStep: stepOrder },
    { $addToSet: { checklistClickedSteps: stepOrder } }
  );
  return result.matchedCount === 1;
};

export default { resolveEligibleSequence, enrollUserIfEligible, processEnrollmentStep, deliverDueSteps, getUserOnboardingState };
