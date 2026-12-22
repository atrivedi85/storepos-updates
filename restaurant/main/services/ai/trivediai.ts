import { app } from 'electron';
import {
  isTrivediAiKeyFormat,
  TRIVEDIAI_BASE_URL,
  TRIVEDIAI_MODEL,
  TRIVEDIAI_NAME,
  type TrivediAiStatus,
  type TrivediAiTestResult,
} from '../../../shared/trivediai';
import type { AiProviderSummary } from '../../../shared/ai';
import { getDatabase, now, withTxn } from '../../db';
import { isDemoMode } from '../../demo/runtime';
import { isLocalDevelopmentUrl } from '../../security/outbound-url';
import { AiError } from '../ai-error';
import { normalizeAiBaseUrl } from '../ai-credentials';
import { isOfflineMode } from '../offline-mode';
import { listAiAssignments, setAiAssignment } from './assignments';
import { createAiChatProvider } from './chat-target';
import { classifyAiError } from './errors';
import {
  createAiProviderConfig,
  listAiProviderConfigs,
  removeAiProviderConfig,
  updateAiProviderConfig,
} from './registry';

const KIND = 'openai-compatible';
/** Fixed text so a test never carries store data. */
const TEST_PROMPT = 'Reply with the single word OK.';
const TEST_TIMEOUT_MS = 45_000;

/**
 * The service address. A development build may point it at a stand-in on this
 * computer (loopback only); the installed program always uses the real address.
 */
export function trivediAiBaseUrl(): string {
  const override = process.env.RESTAURANT_DESK_TAI_URL;
  if (override && !app.isPackaged) {
    try {
      if (isLocalDevelopmentUrl(new URL(override), true)) return normalizeAiBaseUrl(KIND, override);
    } catch {
      // An unreadable override is ignored.
    }
  }
  return TRIVEDIAI_BASE_URL;
}

export function isTrivediAiProvider(config: Pick<AiProviderSummary, 'kind' | 'baseUrl'>): boolean {
  return config.kind === KIND && config.baseUrl === normalizeAiBaseUrl(KIND, trivediAiBaseUrl());
}

function findProvider(): AiProviderSummary | null {
  return listAiProviderConfigs().find(isTrivediAiProvider) ?? null;
}

export function getTrivediAiStatus(): TrivediAiStatus {
  const provider = findProvider();
  const chat = listAiAssignments().find((item) => item.capability === 'chat');
  const usesUs = Boolean(provider && chat && chat.providerId === provider.id);
  return {
    connected: Boolean(provider?.hasKey),
    enabled: Boolean(usesUs && chat?.enabled && provider?.consented && provider.hasKey),
    consented: Boolean(provider?.consented),
    keyLastFour: provider?.keyLastFour ?? null,
    otherServiceInUse: Boolean(chat && chat.enabled && !usesUs),
  };
}

function assign(providerId: string, enabled: boolean): void {
  setAiAssignment('chat', {
    providerId,
    model: TRIVEDIAI_MODEL,
    enabled,
    // The service itself promises a tool-calling chat model behind this name.
    acknowledged: true,
  });
}

/** Saves the key in the encrypted vault, records the owner's consent and switches the assistant on. */
export function connectTrivediAi(input: { apiKey?: unknown; consent?: unknown }): TrivediAiStatus {
  if (isDemoMode()) throw new AiError(400, 'The demo cannot be connected to TrivediAI');
  if (input.consent !== true) {
    throw new AiError(400, 'Tick the box to agree before connecting TrivediAI');
  }
  if (!isTrivediAiKeyFormat(input.apiKey)) {
    throw new AiError(
      400,
      'That does not look like a Restaurant Desk AI key. Copy it again from trivedipos.com > My account.',
    );
  }
  const apiKey = input.apiKey.trim();
  withTxn(() => {
    const existing = findProvider();
    const provider = existing
      ? updateAiProviderConfig(existing.id, { apiKey, consent: true })
      : createAiProviderConfig({
          name: TRIVEDIAI_NAME,
          kind: KIND,
          baseUrl: trivediAiBaseUrl(),
          apiKey,
          consent: true,
          isDefault: true,
        });
    assign(provider.id, true);
  });
  return getTrivediAiStatus();
}

/** The one switch: the assistant on or off. The key stays saved when it is off. */
export function setTrivediAiEnabled(enabled: unknown): TrivediAiStatus {
  if (typeof enabled !== 'boolean') throw new AiError(400, 'Choose on or off');
  const provider = findProvider();
  if (!provider?.hasKey) throw new AiError(409, 'Connect TrivediAI first');
  withTxn(() => {
    if (enabled && !provider.consented) updateAiProviderConfig(provider.id, { consent: true });
    assign(provider.id, enabled);
  });
  return getTrivediAiStatus();
}

/** Removes the saved key and the connection. */
export function disconnectTrivediAi(): TrivediAiStatus {
  const provider = findProvider();
  if (provider) removeAiProviderConfig(provider.id, { confirmed: true });
  return getTrivediAiStatus();
}

/** Sends one fixed short message with the saved key and says, as a plain state, what happened. */
export async function testTrivediAi(): Promise<TrivediAiTestResult> {
  const provider = findProvider();
  if (!provider?.hasKey) throw new AiError(409, 'Connect TrivediAI first');
  if (!provider.consented) throw new AiError(400, 'Agree to the TrivediAI notice first');
  if (isOfflineMode() || process.env.FLO_E2E_SKIP_OPTIONAL_NETWORK === '1') {
    return { state: 'offline_mode' };
  }
  let result: TrivediAiTestResult;
  try {
    const reply = await createAiChatProvider({
      config: provider,
      transport: KIND,
      model: TRIVEDIAI_MODEL,
    }).chat({
      messages: [{ role: 'user', content: TEST_PROMPT }],
      model: TRIVEDIAI_MODEL,
      toolChoice: 'none',
      timeoutMs: TEST_TIMEOUT_MS,
    });
    result = { state: reply.text.trim() ? 'ok' : 'unreachable' };
  } catch (error) {
    const failure = classifyAiError(error);
    const retryAfterMs = Number(failure.details?.retryAfterMs);
    switch (failure.code) {
      case 'invalid_credentials':
        result = {
          state: failure.details?.reason === 'switched_off' ? 'switched_off' : 'wrong_key',
        };
        break;
      case 'ai_offline':
        result = {
          state: 'ai_offline',
          ...(failure.details?.serviceMessage ? { message: failure.message } : {}),
        };
        break;
      case 'rate_limited':
        result = {
          state: 'busy',
          ...(retryAfterMs > 0 ? { retryAfterSeconds: Math.ceil(retryAfterMs / 1000) } : {}),
        };
        break;
      case 'timeout':
        result = { state: 'timeout' };
        break;
      case 'offline':
        result = { state: 'offline_mode' };
        break;
      default:
        result = {
          state: 'unreachable',
          ...(failure.details?.serviceMessage ? { message: failure.message } : {}),
        };
    }
  }
  getDatabase()
    .prepare('UPDATE ai_providers SET last_test_at = ?, last_test_result = ? WHERE id = ?')
    .run(now(), result.state, provider.id);
  return result;
}
