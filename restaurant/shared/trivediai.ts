/**
 * TrivediAI: the AI service run by Trivedi, offered first in Settings > AI.
 * It speaks the OpenAI-compatible chat format, so it is saved as an
 * `openai-compatible` provider at this fixed address.
 */
export const TRIVEDIAI_NAME = 'TrivediAI';
export const TRIVEDIAI_BASE_URL = 'https://trivedipos.com/api/tai/v1';
export const TRIVEDIAI_HOST = 'trivedipos.com';
/** The server picks the best chat model that can call tools. */
export const TRIVEDIAI_MODEL = 'trivediai';
/** A "Restaurant Desk AI key": `rdk_` and 43 url-safe characters. */
export const TRIVEDIAI_KEY_PATTERN = /^rdk_[A-Za-z0-9_-]{43}$/;

/** What the Test button reports, in the order the settings screen explains them. */
export const TRIVEDIAI_TEST_STATES = [
  'ok',
  'wrong_key',
  'switched_off',
  'ai_offline',
  'busy',
  'timeout',
  'unreachable',
  'offline_mode',
] as const;
export type TrivediAiTestState = (typeof TRIVEDIAI_TEST_STATES)[number];

export type TrivediAiStatus = {
  connected: boolean;
  /** The assistant is switched on and uses TrivediAI for chat. */
  enabled: boolean;
  consented: boolean;
  keyLastFour: string | null;
  /** Another AI service is set for chat instead. */
  otherServiceInUse: boolean;
};

export type TrivediAiTestResult = {
  state: TrivediAiTestState;
  retryAfterSeconds?: number;
  /** The service's own short sentence (for example: update the program on the AI computer). */
  message?: string;
};

export function isTrivediAiKeyFormat(value: unknown): value is string {
  return typeof value === 'string' && TRIVEDIAI_KEY_PATTERN.test(value.trim());
}
