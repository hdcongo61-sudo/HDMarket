import crypto from 'crypto';
import VerificationCode from '../models/verificationCodeModel.js';
import { getRuntimeConfig } from '../services/configService.js';
import { isTwilioMessagingConfigured, sendSms } from './twilioMessaging.js';
import { normalizePhone } from './firebaseVerification.js';

export const isPhoneOtpConfigured = () => isTwilioMessagingConfigured();

const generateCode = () => crypto.randomInt(100000, 999999).toString();

const smsBodyFor = (code, type) => {
  switch (type) {
    case 'guest_checkout':
      return `HDMarket : code de commande invité ${code}. Valide 10 minutes. Ne le partagez pas.`;
    case 'registration':
      return `HDMarket: votre code de vérification est ${code}. Valide 10 minutes. Ne le partagez avec personne.`;
    case 'password_reset':
      return `HDMarket: votre code de réinitialisation de mot de passe est ${code}. Valide 10 minutes.`;
    default:
      return `HDMarket: votre code de vérification est ${code}. Valide 10 minutes.`;
  }
};

// Send an SMS OTP for the given phone + purpose. Mirrors sendVerificationCode
// (email) in utils/firebaseVerification.js: invalidate previous unused codes,
// generate + persist a fresh one, then dispatch it.
export const sendPhoneVerificationCode = async (phone, type = 'registration') => {
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) {
    const err = new Error('Numéro de téléphone invalide.');
    err.status = 400;
    throw err;
  }

  if (!isPhoneOtpConfigured()) {
    const err = new Error(
      'L’envoi de SMS n’est pas configuré. Définissez TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN et TWILIO_FROM_NUMBER.'
    );
    err.status = 503;
    throw err;
  }

  await VerificationCode.updateMany(
    { phone: normalizedPhone, type, used: false },
    { used: true }
  );

  const code = generateCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await VerificationCode.create({
    phone: normalizedPhone,
    code,
    type,
    expiresAt
  });

  await sendSms(normalizedPhone, smsBodyFor(code, type));

  return { expiresAt };
};

const hashProof = proof => crypto.createHash('sha256').update(proof).digest('hex');

export const checkPhoneVerificationCode = async (phone, code, type = 'registration') => {
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) {
    const err = new Error('Numéro de téléphone invalide.');
    err.status = 400;
    throw err;
  }
  const normalizedCode = String(code || '').trim();
  if (!normalizedCode) {
    return { status: 'rejected', message: 'Code de vérification manquant.' };
  }

  const configured = Number(await getRuntimeConfig('max_login_attempts', { fallback: 5 }));
  const limit = Number.isFinite(configured) ? Math.max(1, configured) : 5;
  const active = {
    phone: normalizedPhone, type, used: false,
    expiresAt: { $gt: new Date() }, attempts: { $lt: limit }
  };
  const proof = type === 'registration' ? crypto.randomBytes(32).toString('hex') : null;
  // Only one request can consume the OTP. Give verified sellers time to finish the form.
  const verified = await VerificationCode.findOneAndUpdate(
    { ...active, code: normalizedCode },
    { $set: {
      used: true, usedAt: new Date(),
      ...(proof && {
        registrationProofHash: hashProof(proof),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000)
      })
    } }
  );
  if (!verified) {
    await VerificationCode.updateOne(active, { $inc: { attempts: 1 } });
    return { status: 'rejected', message: 'Code de vérification invalide ou expiré.' };
  }
  return { status: 'approved', ...(proof && { registrationProof: proof }) };
};

export const consumeRegistrationProof = async (phone, proof) => {
  if (!phone || typeof proof !== 'string' || !/^[a-f0-9]{64}$/.test(proof)) return false;
  return Boolean(await VerificationCode.findOneAndUpdate({
    phone: normalizePhone(phone), type: 'registration', used: true,
    registrationProofHash: hashProof(proof), expiresAt: { $gt: new Date() }
  }, { $unset: { registrationProofHash: 1 } }));
};
