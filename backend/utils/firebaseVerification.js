import { verificationEmail } from './emailTemplates.js';
import crypto from 'crypto';
import VerificationCode from '../models/verificationCodeModel.js';
import { isEmailConfigured, sendEmail } from './emailDelivery.js';
import { getRuntimeConfig } from '../services/configService.js';

export { isEmailConfigured };

// Generate 6-digit verification code
const generateCode = () => {
  return crypto.randomInt(100000, 999999).toString();
};

// Send verification email
const sendVerificationEmail = async (email, code, type) => {
  if (!isEmailConfigured()) {
    throw new Error('Email n\'est pas configuré. Veuillez réessayer plus tard.');
  }

  await sendEmail({ to: email, ...verificationEmail(type, code) });
  return true;
};

// Send verification code
export const sendVerificationCode = async (email, type = 'registration') => {
  if (!email || !email.trim()) {
    const err = new Error('Adresse email manquante.');
    err.status = 400;
    throw err;
  }

  const normalizedEmail = email.toLowerCase().trim();

  // Validate email format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(normalizedEmail)) {
    const err = new Error('Adresse email invalide.');
    err.status = 400;
    throw err;
  }

  if (!isEmailConfigured()) {
    const err = new Error('Email n\'est pas configuré. Veuillez réessayer plus tard.');
    err.status = 503;
    throw err;
  }

  // Invalidate previous unused codes for this email and type
  await VerificationCode.updateMany(
    { email: normalizedEmail, type, used: false },
    { used: true }
  );

  // A resend invalidates previously issued registration proofs for this email.
  if (type === 'registration') await VerificationCode.updateMany(
    { email: normalizedEmail, type, registrationProofHash: { $exists: true } },
    { $unset: { registrationProofHash: 1 } }
  );

  // Generate new code
  const code = generateCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  // Save code to database
  const issued = await VerificationCode.create({
    email: normalizedEmail,
    code,
    type,
    expiresAt
  });

  try {
    await sendVerificationEmail(normalizedEmail, code, type);
  } catch (error) {
    console.error('Verification email failed', error.providerStatus || 0, error.deliveryReason || 'transport_error');
    // Never remove a later request's code or mark this one as successfully used.
    await VerificationCode.deleteOne({ _id: issued._id, used: false });
    const unavailable = new Error('Envoi du code temporairement indisponible.');
    unavailable.status = 503;
    throw unavailable;
  }

  return { code, expiresAt };
};

// Verify code
export const checkVerificationCode = async (email, code, type = 'registration') => {
  if (!email || !email.trim()) {
    const err = new Error('Adresse email manquante.');
    err.status = 400;
    throw err;
  }

  if (!code || !code.trim()) {
    const err = new Error('Code de vérification manquant.');
    err.status = 400;
    throw err;
  }

  const normalizedEmail = email.toLowerCase().trim();
  const normalizedCode = code.trim();

  // Find verification code
  const verification = await VerificationCode.findOne({
    email: normalizedEmail,
    code: normalizedCode,
    type,
    used: false,
    expiresAt: { $gt: new Date() }
  });

  if (!verification) {
    // Increment attempts for this email/type
    await VerificationCode.updateMany(
      { email: normalizedEmail, type, used: false },
      { $inc: { attempts: 1 } }
    );
    return { status: 'rejected', message: 'Code de vérification invalide ou expiré.' };
  }

  // Check if too many attempts
  const configuredMaxAttempts = await getRuntimeConfig('max_login_attempts', { fallback: 5 });
  const maxAttempts = Math.max(1, Number.isFinite(Number(configuredMaxAttempts)) ? Number(configuredMaxAttempts) : 5);
  if (verification.attempts >= maxAttempts) {
    await VerificationCode.updateOne(
      { _id: verification._id },
      { used: true }
    );
    return { status: 'rejected', message: 'Trop de tentatives. Veuillez demander un nouveau code.' };
  }

  // Only one concurrent request may consume a code.
  const registrationProof = type === 'registration' ? crypto.randomBytes(32).toString('hex') : null;
  const consumed = await VerificationCode.updateOne(
    { _id: verification._id, used: false, expiresAt: { $gt: new Date() }, attempts: { $lt: maxAttempts } },
    { $set: { used: true, usedAt: new Date(), ...(registrationProof && { registrationProofHash: hashRegistrationProof(registrationProof) }) } }
  );
  if (!consumed.modifiedCount) return { status: 'rejected', message: 'Code de vérification invalide ou expiré.' };

  return { status: 'approved', message: 'Code vérifié avec succès.', ...(registrationProof && { registrationProof }) };
};

const hashRegistrationProof = value => crypto.createHash('sha256').update(value).digest('hex');

export const consumeEmailRegistrationProof = async (email, proof) => {
  if (typeof proof !== 'string' || !/^[a-f0-9]{64}$/i.test(proof) || !email) return false;
  const result = await VerificationCode.updateOne({
    email: String(email).trim().toLowerCase(), type: 'registration', used: true,
    registrationProofHash: hashRegistrationProof(proof), expiresAt: { $gt: new Date() }
  }, { $unset: { registrationProofHash: 1 } });
  return result.modifiedCount === 1;
};

// Keep phone normalization utilities for backward compatibility
export const normalizePhone = (phone, phoneCode = '+242') => {
  const raw = typeof phone === 'string' ? phone.trim() : phone ? String(phone).trim() : '';
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (raw.startsWith('+')) {
    return `+${digits}`;
  }
  if (digits.startsWith('00')) {
    return `+${digits.slice(2)}`;
  }
  const countryDigits = String(phoneCode || '+242').replace(/\D/g, '') || '242';
  if (digits.startsWith(countryDigits)) {
    return `+${digits}`;
  }
  return `+${countryDigits}${digits.replace(/^0+/, '')}`;
};

export const buildPhoneCandidates = (phone, phoneCode = '+242') => {
  const raw = typeof phone === 'string' ? phone.trim() : phone ? String(phone).trim() : '';
  if (!raw) return [];
  const compact = raw.replace(/\s+/g, '');
  const normalized = normalizePhone(raw, phoneCode);
  const candidates = [raw, compact, normalized];

  // normalizePhone strips a leading local trunk "0" (e.g. "064151569" -> "+24264151569"),
  // but accounts created before that stripping was added are stored as "+242064151569".
  // Add that leading-zero-preserved form so lookups (login, uniqueness checks) still
  // find those older accounts.
  const digits = raw.replace(/\D/g, '');
  const countryDigits = String(phoneCode || '+242').replace(/\D/g, '') || '242';
  if (digits && !raw.startsWith('+') && !digits.startsWith('00') && !digits.startsWith(countryDigits)) {
    candidates.push(`+${countryDigits}${digits}`);
  }

  return Array.from(new Set(candidates.filter(Boolean)));
};

// Registration and password login must recognize both historical CG storage
// formats. Keep SMS delivery and password recovery destinations unchanged.
export const accountPhoneCandidates = (phone, phoneCode = '+242') => {
  const candidates = buildPhoneCandidates(phone, phoneCode);
  const normalized = normalizePhone(phone, phoneCode);
  const match = /^\+2420?([1-9]\d{7})$/.exec(normalized);
  if (!match) return candidates;
  const local = match[1];
  const variants = [normalized, ...candidates, '+2420' + local, '+242' + local,
    '2420' + local, '242' + local];
  if (String(phoneCode || '+242').replace(/\D/g, '') === '242') {
    variants.push('0' + local, local);
  }
  return [...new Set(variants)];
};

export const isCongoBrazzavillePhone = (phone) => {
  const normalized = normalizePhone(phone);
  if (!normalized) return false;
  const digits = normalized.replace(/\D/g, '');
  return digits.startsWith('242');
};
