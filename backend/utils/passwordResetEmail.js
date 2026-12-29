import { resetEmail } from './emailTemplates.js';
import crypto from 'crypto';
import { isEmailConfigured, sendEmail } from './emailDelivery.js';

export const generatePasswordResetToken = () => crypto.randomBytes(32).toString('hex');

export const hashPasswordResetToken = (token) =>
  crypto.createHash('sha256').update(String(token || '')).digest('hex');

export const sendPasswordResetLinkEmail = async ({
  email,
  token,
  expiresMinutes = 30,
  triggeredBy = 'user'
} = {}) => {
  if (!email || !String(email).trim()) {
    const err = new Error('Adresse email manquante.');
    err.status = 400;
    throw err;
  }
  if (!token || !String(token).trim()) {
    const err = new Error('Token de réinitialisation manquant.');
    err.status = 400;
    throw err;
  }
  if (!isEmailConfigured()) {
    const err = new Error("Email n'est pas configuré. Veuillez réessayer plus tard.");
    err.status = 503;
    throw err;
  }

  const appUrl = process.env.APP_URL || process.env.CLIENT_URL || 'https://hdmarket.store';
  const resetUrl = `${appUrl.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(token)}`;
  const actorLabel = triggeredBy === 'admin' ? 'par un administrateur' : triggeredBy === 'founder' ? 'par le fondateur' : 'depuis votre compte';

  await sendEmail({
    to: String(email).toLowerCase().trim(),
    ...resetEmail(resetUrl, expiresMinutes, actorLabel)
  });
};
