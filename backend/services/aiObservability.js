import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { PostHog } from 'posthog-node';

// PostHog AI Observability (manual capture): the app calls OpenAI over raw fetch, so each
// call is reported as an `$ai_generation` event. Config is optional; without it this is a no-op.
const token = process.env.POSTHOG_API_KEY;
const host = process.env.POSTHOG_HOST;
if ((!token || !host) && process.env.NODE_ENV !== 'production') {
  const missing = !token ? 'POSTHOG_API_KEY' : 'POSTHOG_HOST';
  console.warn(`${missing} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missing} is configured`);
}
// Prompt and completion content is captured. To exclude it, set `privacyMode: true` below
// (see https://posthog.com/docs/ai-observability/privacy-mode); manual captures also honour it in captureAiGeneration.
const privacyMode = false;
const client = token && host ? new PostHog(token, { host, privacyMode }) : null;
const contextStore = new AsyncLocalStorage();

// One trace per AI call/turn. Every generation made inside `call` shares the trace id.
export const runInAiTrace = ({ distinctId, feature }, call) =>
  contextStore.run({ distinctId: distinctId ? String(distinctId) : undefined, feature, traceId: crypto.randomUUID() }, call);

// Reports one provider call. Never throws and is never awaited by the caller's request.
export function captureAiGeneration({ model, input, output, usage, startedAt, error, httpStatus, requestUrl, spanName, maxTokens, distinctId, feature, traceId }) {
  if (!client) return;
  try {
    const ctx = contextStore.getStore() || {};
    const id = distinctId ?? ctx.distinctId;
    const properties = {
      $ai_trace_id: traceId || ctx.traceId || crypto.randomUUID(),
      $ai_session_id: null, // one-shot features: no multi-turn conversation to group
      $ai_span_name: spanName || feature || ctx.feature,
      $ai_model: model,
      $ai_provider: 'openai',
      $ai_input_tokens: Number(usage?.input_tokens || 0),
      $ai_output_tokens: Number(usage?.output_tokens || 0),
      $ai_latency: (Date.now() - startedAt) / 1000,
      $ai_base_url: 'https://api.openai.com/v1',
      $ai_request_url: requestUrl,
      $ai_http_status: httpStatus,
      $ai_is_error: Boolean(error),
      ...(maxTokens ? { $ai_max_tokens: maxTokens } : {}),
      ...(error ? { $ai_error: String(error) } : {}),
      ...(privacyMode ? {} : { $ai_input: input, $ai_output_choices: output }),
      ...(id ? {} : { $process_person_profile: false })
    };
    const send = client.captureAi ? client.captureAi.bind(client) : client.capture.bind(client);
    send({ distinctId: id || crypto.randomUUID(), event: '$ai_generation', properties });
  } catch {
    // Analytics must never affect the AI call.
  }
}

// Long-running server: flush buffered events in the existing shutdown path.
export async function shutdownAiObservability() {
  try { await client?.shutdown(3000); } catch { /* noop */ }
}
