import nodemailer from 'nodemailer';

const useResend = () => Boolean(process.env.RESEND_API_KEY?.trim()) ||
  process.env.EMAIL_SERVICE?.toLowerCase() === 'resend';

export const isEmailConfigured = () => useResend()
  ? Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim())
  : Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASSWORD);

export async function sendEmail({ to, subject, html, text, idempotencyKey }) {
  if (!isEmailConfigured()) throw new Error("Service d’envoi d’e-mails indisponible.");
  const { EMAIL_FROM, EMAIL_USER, EMAIL_PASSWORD, EMAIL_SERVICE, RESEND_API_KEY } = process.env;
  if (!useResend()) {
    const smtp = nodemailer.createTransport({
      service: EMAIL_SERVICE || 'gmail',
      auth: { user: EMAIL_USER, pass: EMAIL_PASSWORD }
    });
    return smtp.sendMail({ from: EMAIL_FROM || EMAIL_USER, to, subject, html, text });
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      Authorization: 'Bearer ' + RESEND_API_KEY.trim(),
      'Content-Type': 'application/json',
      'User-Agent': 'HDMarket/1.0'
    },
    body: JSON.stringify({ from: EMAIL_FROM.trim(), to: [to], subject, html, text })
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.id) throw new Error('Resend delivery failed (HTTP ' + response.status + ')');
  return result;
}
