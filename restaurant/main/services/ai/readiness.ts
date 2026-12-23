import type { AiAssistantReadiness } from '../../../shared/ai';
import { isDemoMode } from '../../demo/runtime';
import { AiError } from '../ai-error';
import { getPermittedAiToolDefinitions } from '../ai-tools';
import { resolveChatProviderSetup } from './chat-provider-policy';
import { setting, usesSavedProviders } from './chat-support';
import { resolveAiChatTarget } from './chat-target';
import { isTrivediAiProvider } from './trivediai';

/** Whether a question would reach an AI service now; nothing is sent to find out. */
function connection(): Pick<AiAssistantReadiness, 'ready' | 'service'> {
  if (isDemoMode()) return { ready: true, service: 'demo' };
  if (!usesSavedProviders()) {
    const ready = resolveChatProviderSetup().configured && setting('ai_consent') === 'true';
    return { ready, service: ready ? 'other' : null };
  }
  try {
    const { config } = resolveAiChatTarget();
    const ours = isTrivediAiProvider(config);
    if (!config.consented || (ours && !config.hasKey)) return { ready: false, service: null };
    return { ready: true, service: ours ? 'trivediai' : 'other' };
  } catch (error) {
    if (error instanceof AiError) return { ready: false, service: null };
    throw error;
  }
}

/** For the Ask AI button and the panel's welcome: is it connected, to what, and what can it do. */
export function assistantReadiness(userId: string): AiAssistantReadiness {
  return {
    ...connection(),
    tools: getPermittedAiToolDefinitions(userId).map((tool) => tool.function.name),
  };
}
