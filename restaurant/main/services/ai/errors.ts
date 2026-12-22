import type { Response } from 'express';
import { sanitizeLogTail } from '../../lib/log-sanitizer';
import { OutboundUrlError } from '../../security/outbound-url';
import { AiError } from '../ai-error';
import { ProviderHttpError } from '../ai-provider-errors';

/** Every code a client can receive; the panel maps each to a message and a next step. */
export const AI_ERROR_CODES = [
  'invalid_credentials',
  'model_unavailable',
  'capability_unavailable',
  'tool_calling_unsupported',
  'rate_limited',
  'timeout',
  'provider_unreachable',
  'ai_offline',
  'context_limit',
  'budget_exceeded',
  'request_budget_exceeded',
  'insufficient_credits',
  'account_suspended',
  'credits_disabled',
  'credits_update_required',
  'credits_unavailable',
  'offline',
  'consent_required',
  'content_blocked',
  'forbidden',
  'cancelled',
  'invalid_request',
  'internal',
] as const;
export type AiErrorCode = (typeof AI_ERROR_CODES)[number];

/** The shape of every AI failure body and stream error event. `status` is the HTTP status. */
export type AiStructuredError = {
  code: AiErrorCode;
  message: string;
  retryable: boolean;
  status: number;
  provider?: string;
  details?: Record<string, string | number | boolean>;
};

const RETRYABLE_CODES = new Set<AiErrorCode>([
  'timeout',
  'provider_unreachable',
  'ai_offline',
  'rate_limited',
  'offline',
]);

const CONTEXT_RE =
  /context[_ ](length|window)|maximum context|too many tokens|token limit|reduce the length|prompt is too long|exceeds? the (model'?s )?(max|limit)/i;
const TOOLS_RE = /\b(tools?|tool_choice|functions?|function_call)\b/i;
const BLOCKED_RE = /content[_ ]?(policy|filter|blocked)|safety|moderation|blocked/i;
const MODEL_RE = /model[^.]{0,60}(not found|does not exist|unavailable|not supported|unknown)/i;

const PLAIN: Partial<Record<AiErrorCode, string>> = {
  invalid_credentials: 'The provider rejected this API key.',
  model_unavailable: 'This model is not available from the provider.',
  tool_calling_unsupported: 'This model cannot run actions.',
  timeout: 'The provider did not respond in time.',
  provider_unreachable: 'The provider could not be reached or did not respond.',
  ai_offline: 'The AI computer is not connected right now. The register keeps working.',
  context_limit: 'The conversation is too long for this model.',
  insufficient_credits: 'The provider account has no credit left.',
  content_blocked: 'The provider refused this request (content policy).',
};

function rateLimitedMessage(retryAfterMs: number | undefined): string {
  if (!retryAfterMs) return "The provider's rate limit was reached.";
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  return `The provider's rate limit was reached. Try again in about ${seconds} second${seconds === 1 ? '' : 's'}.`;
}

/** The `error.code` of an OpenAI-style error body; only compared against known codes, never shown. */
export function upstreamErrorCode(body: string): string {
  try {
    const code = (JSON.parse(body) as { error?: { code?: unknown } } | null)?.error?.code;
    return typeof code === 'string' ? code.slice(0, 64) : '';
  } catch {
    return '';
  }
}

/**
 * The service's own sentence for a 503, when it sent one that is short and plain. Used so a notice
 * such as "update the program on the AI computer" reaches the person; anything long, multi-line or
 * key-like is dropped and the fixed sentence is shown instead.
 */
export function upstreamServiceSentence(body: string): string | undefined {
  let message: unknown;
  try {
    message = (JSON.parse(body) as { error?: { message?: unknown } } | null)?.error?.message;
  } catch {
    return undefined;
  }
  if (typeof message !== 'string') return undefined;
  const text = sanitizeLogTail(message).replace(/\s+/g, ' ').trim();
  if (text.length < 8 || text.length > 200) return undefined;
  if (/[<>{}\\]|https?:|\b(rdk|sk|key|tok)[-_][A-Za-z0-9_-]{6,}/i.test(text)) return undefined;
  return text;
}

/** The HTTP status that goes with a contract error code, for errors that arrive inside a stream. */
export function statusForUpstreamCode(code: string): number {
  switch (code) {
    case 'invalid_api_key':
      return 401;
    case 'access_denied':
      return 403;
    case 'not_found':
      return 404;
    case 'request_too_large':
      return 413;
    case 'rate_limit_exceeded':
      return 429;
    case 'ai_offline':
      return 503;
    case 'ai_timeout':
      return 504;
    case 'invalid_request_error':
      return 400;
    default:
      return 502;
  }
}

const REGISTER_KEEPS_WORKING = 'The register keeps working.';

function fromProviderHttp(err: ProviderHttpError): {
  code: AiErrorCode;
  retryable: boolean;
  message?: string;
  details?: AiStructuredError['details'];
} {
  const status = err.upstreamStatus;
  const body = err.upstreamBody;
  // The contract word in `error.code` decides first; the HTTP status is the fallback.
  const upstreamCode = upstreamErrorCode(body);
  const rateLimited = () => ({
    code: 'rate_limited' as const,
    retryable: true,
    message: rateLimitedMessage(err.retryAfterMs),
    ...(err.retryAfterMs ? { details: { retryAfterMs: err.retryAfterMs } } : {}),
  });
  // The plain "not connected" case keeps the app's own translated sentence; anything else the
  // service says about a 503 (for example "update Trivedi Home on the Mac") is passed on.
  const raw =
    status === 503 || upstreamCode === 'ai_offline' ? upstreamServiceSentence(body) : undefined;
  const sentence = raw && !/not connected/i.test(raw) ? raw : undefined;
  const said = sentence
    ? { message: `${sentence} ${REGISTER_KEEPS_WORKING}`, details: { serviceMessage: true } }
    : {};
  switch (upstreamCode) {
    case 'invalid_api_key':
      return { code: 'invalid_credentials', retryable: false };
    case 'access_denied':
      // A key that was switched off needs a different next step than a mistyped one.
      return {
        code: 'invalid_credentials',
        retryable: false,
        message: 'This AI key is switched off, or the account no longer has the AI service.',
        details: { reason: 'switched_off' },
      };
    case 'rate_limit_exceeded':
      return rateLimited();
    case 'ai_offline':
      return { code: 'ai_offline', retryable: true, ...said };
    case 'ai_timeout':
      return { code: 'timeout', retryable: true };
    case 'request_too_large':
      return { code: 'context_limit', retryable: false };
    case 'not_found':
      return { code: 'model_unavailable', retryable: false };
    default:
      break;
  }
  if (status === 401 || status === 403) return { code: 'invalid_credentials', retryable: false };
  if (status === 504) return { code: 'timeout', retryable: true };
  if (status === 503) {
    return {
      code: 'provider_unreachable',
      retryable: true,
      ...said,
      details: { upstreamStatus: status, ...(sentence ? { serviceMessage: true } : {}) },
    };
  }
  if (status === 402) return { code: 'insufficient_credits', retryable: false };
  if (status === 429) return rateLimited();
  if (status === 413 || ((status === 400 || status === 422) && CONTEXT_RE.test(body))) {
    return { code: 'context_limit', retryable: false };
  }
  if (status === 404) return { code: 'model_unavailable', retryable: false };
  if (status === 400 || status === 422) {
    if (BLOCKED_RE.test(body)) return { code: 'content_blocked', retryable: false };
    if (MODEL_RE.test(body)) return { code: 'model_unavailable', retryable: false };
    if (TOOLS_RE.test(body)) return { code: 'tool_calling_unsupported', retryable: false };
    return {
      code: 'invalid_request',
      retryable: false,
      message: 'The provider did not accept this request.',
    };
  }
  return { code: 'provider_unreachable', retryable: true, details: { upstreamStatus: status } };
}

/** Classifies any failure into the structured error clients receive. Never echoes provider bodies. */
export function classifyAiError(err: unknown, provider?: string): AiStructuredError {
  if (err instanceof AiError) {
    const text = sanitizeLogTail(err.message);
    const named = provider ?? err.provider;
    const make = (
      code: AiErrorCode,
      retryable: boolean,
      message = text,
      details = err.details,
    ): AiStructuredError => ({
      code,
      message,
      retryable,
      status: err.statusCode,
      ...(named ? { provider: named } : {}),
      ...(details ? { details } : {}),
    });
    if (err instanceof ProviderHttpError) {
      const mapped = fromProviderHttp(err);
      return make(mapped.code, mapped.retryable, mapped.message ?? PLAIN[mapped.code] ?? text, {
        ...err.details,
        ...mapped.details,
      });
    }
    const code = err.code;
    if (code && (AI_ERROR_CODES as readonly string[]).includes(code)) {
      const known = code as AiErrorCode;
      // The credits gateway words its own insufficient_credits message; other providers use the plain one.
      const message = known === 'insufficient_credits' ? text : (PLAIN[known] ?? text);
      return make(known, err.retryable ?? RETRYABLE_CODES.has(known), message);
    }
    if (code === 'provider_error')
      return make('provider_unreachable', true, PLAIN.provider_unreachable);
    if (err.statusCode === 499) return make('cancelled', true);
    if (err.statusCode === 504) return make('timeout', true, PLAIN.timeout);
    if (err.statusCode === 403) return make('forbidden', false);
    if (err.statusCode === 429) return make('rate_limited', true);
    if (/Choose a provider/.test(err.message)) return make('capability_unavailable', false);
    if (/per-request budget|estimated cost is above the per-request/i.test(err.message)) {
      return make('request_budget_exceeded', false);
    }
    if (/budget/i.test(err.message)) return make('budget_exceeded', false);
    if (/consent/i.test(err.message)) return make('consent_required', false);
    if (/Offline mode|Optional network|offline/i.test(err.message)) return make('offline', true);
    if (err.statusCode === 502)
      return make('provider_unreachable', true, PLAIN.provider_unreachable);
    return make('invalid_request', false);
  }
  if (err instanceof OutboundUrlError) {
    return {
      code: 'invalid_request',
      message: sanitizeLogTail(err.message),
      retryable: false,
      status: 400,
      ...(provider ? { provider } : {}),
    };
  }
  return { code: 'internal', message: 'Internal server error', retryable: false, status: 500 };
}

/** The JSON body of a failed AI request; `error` repeats the message for older clients. */
export function aiErrorBody(failure: AiStructuredError) {
  return { error: failure.message, ...failure };
}

/** Sends the structured failure as the response; unexpected errors become a generic 500. */
export function respondAiError(res: Response, err: unknown, provider?: string): AiStructuredError {
  const failure = classifyAiError(err, provider);
  if (failure.status === 500) res.locals.postHogError = err;
  res.status(failure.status).json(aiErrorBody(failure));
  return failure;
}

/** Names the provider on a failure so the message and the notice can say which one. */
export function tagAiProvider(err: unknown, provider: string): void {
  if (err instanceof AiError && !err.provider) err.provider = provider;
}
