import { create } from 'zustand';
import type { AiAssistantReadiness } from '@shared/ai';
import api from '@/lib/api';
import { tenantCan } from '@/lib/permissions';
import { useAuthStore } from '@/store/auth';

type AiReadinessState = { readiness: AiAssistantReadiness | null };

/** Whether an AI service is connected; null until the store has answered. */
export const useAiReadinessStore = create<AiReadinessState>(() => ({ readiness: null }));

let latest = 0;

export async function refreshAiReadiness(): Promise<void> {
  const request = ++latest;
  try {
    const { data } = await api.get('/ai/status');
    if (request !== latest || typeof data?.ready !== 'boolean') return;
    useAiReadinessStore.setState({
      readiness: {
        ready: data.ready,
        service: data.service ?? null,
        tools: Array.isArray(data.tools) ? data.tools : [],
      },
    });
  } catch {
    // The last known answer stays; the next screen asks again.
  }
}

/** Forgets the answer when the person changes: it is about their own permissions. */
export function clearAiReadiness(): void {
  latest += 1;
  useAiReadinessStore.setState({ readiness: null });
}

/**
 * Whether to offer Ask AI here. The owner always sees it, because the panel is also where the
 * assistant gets connected; anyone else sees it only once it works, never as a dead button.
 */
export function useCanAskAi(): boolean {
  const tenant = useAuthStore((state) => state.currentTenant);
  const ready = useAiReadinessStore((state) => state.readiness?.ready === true);
  return tenantCan(tenant, 'ai.use') && (ready || tenantCan(tenant, 'ai.manage'));
}

export const OPEN_ASSISTANT_EVENT = 'flo:open-ai-assistant';

/** Opens the assistant; `draft` is typed into its message box and waits for Send. */
export function openAssistant(draft?: string): void {
  window.dispatchEvent(
    draft
      ? new CustomEvent(OPEN_ASSISTANT_EVENT, { detail: { draft } })
      : new Event(OPEN_ASSISTANT_EVENT),
  );
}
