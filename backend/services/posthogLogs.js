import { SeverityNumber } from '@opentelemetry/api-logs';
import { LoggerProvider, BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';

// PostHog Logs over OTLP. Only lines emitted through `posthogLog` below are exported:
// this provider is NOT registered globally and no existing logger (console, morgan, ...) is attached.
// To also export the app's existing logs, route them through `posthogLog` (or add a console/morgan wrapper that calls it).
// Config is optional; without it this is a no-op.
const token = process.env.POSTHOG_API_KEY;
const host = process.env.POSTHOG_HOST;
if ((!token || !host) && process.env.NODE_ENV !== 'production') {
  const missing = !token ? 'POSTHOG_API_KEY' : 'POSTHOG_HOST';
  console.warn(`${missing} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missing} is configured`);
}

let loggerProvider = null;
let logger = null;
if (token && host) {
  try {
    loggerProvider = new LoggerProvider({
      resource: resourceFromAttributes({
        'service.name': 'hdmarket-backend',
        'deployment.environment': process.env.NODE_ENV || 'development'
      }),
      processors: [
        new BatchLogRecordProcessor(
          new OTLPLogExporter({
            url: `${String(host).replace(/\/$/, '')}/i/v1/logs`,
            headers: { Authorization: `Bearer ${token}` }
          })
        )
      ]
    });
    // Take the logger from our own provider, not the global `logs` API (which can stay a no-op on version mismatch).
    logger = loggerProvider.getLogger('hdmarket-backend');
  } catch {
    loggerProvider = null;
    logger = null;
  }
}

const LEVELS = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR
};

// Emit and move on: batching happens in the background, nothing here waits on delivery.
export function posthogLog(level, body, attributes = {}) {
  if (!logger) return;
  try {
    logger.emit({
      severityNumber: LEVELS[level] ?? SeverityNumber.INFO,
      severityText: String(level || 'info').toUpperCase(),
      body: String(body),
      attributes
    });
  } catch {
    // Logging must never affect the app.
  }
}

// Flush buffered logs at shutdown only, with a short cap so a slow host cannot hold the process.
export async function shutdownPosthogLogs() {
  if (!loggerProvider) return;
  try {
    await Promise.race([
      loggerProvider.shutdown(),
      new Promise((resolve) => setTimeout(resolve, 3000).unref?.())
    ]);
  } catch {
    // noop
  }
}
