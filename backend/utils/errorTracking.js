import { scrubDiagnosticEvent } from './errorDiagnostics.js';
import * as Sentry from '@sentry/node';

// Opt-in: does nothing unless SENTRY_DSN is set (no account/DSN required to
// deploy this). Complements, not replaces, the existing ErrorLog DB persistence
// in middlewares/globalErrorHandler.js — that stays the durable, queryable
// record; this adds real-time alerting on top for 500-level errors so they're
// known about before a user reports them, instead of only discoverable by
// querying the ErrorLog collection after the fact.
//
// Reporting is manual (captureServerError from the global error handler) rather
// than auto-instrumented, so it does not depend on Sentry.init() running before
// the express import — which it does not, since server.js calls this after its
// own module graph is loaded.
const dsn = process.env.SENTRY_DSN || '';
export const errorTrackingEnabled = Boolean(dsn);

export const initErrorTracking = () => {
  if (!errorTrackingEnabled) return;
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV || 'development',
    // Correlates a backend error with the frontend build in the same incident.
    release: process.env.SENTRY_RELEASE || undefined,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || 0),
    // Never attach IPs, cookies, or request bodies automatically — everything
    // sent is passed explicitly through captureServerError and redacted first.
    sendDefaultPii: false,
    beforeSend: scrubDiagnosticEvent
  });
};

export const captureServerError = (err, context = {}) => {
  if (!errorTrackingEnabled) return;
  const { role, requestId, method, path, code } = context;
  Sentry.captureException(err, {
    tags: {
      ...(code ? { code: String(code) } : {}),
      ...(method ? { method: String(method) } : {}),
      ...(role ? { 'user.role': String(role) } : {})
    },
    extra: {
      ...(requestId ? { requestId: String(requestId) } : {}),
      ...(path ? { path } : {})
    }
  });
};
