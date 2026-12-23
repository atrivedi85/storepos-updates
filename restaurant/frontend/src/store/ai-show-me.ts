import { create } from 'zustand';
import type { WalkthroughPlan } from '@/lib/ai-walkthrough/registry';

/** Sent on the window after a shown change was saved, so the page behind reloads its figures. */
export const AI_SHOW_APPLIED_EVENT = 'rd:ai-show-applied';

const AI_CARD_SAVED_EVENT = 'rd:ai-card-saved';

/** A change was applied or undone from its card, so a list already on screen is out of date. */
export function announceAiCardSaved(): void {
  window.dispatchEvent(new Event(AI_CARD_SAVED_EVENT));
}

/** Runs `reload` after each change saved from a card; returns the clean-up for an effect. */
export function onAiCardSaved(reload: () => void): () => void {
  window.addEventListener(AI_CARD_SAVED_EVENT, reload);
  return () => window.removeEventListener(AI_CARD_SAVED_EVENT, reload);
}

const PREFERENCE_KEY = 'rd.ai.showChangesOnScreen';

/** "Show changes on screen" is on unless this device turned it off. */
export function readShowChangesPreference(): boolean {
  try {
    return window.localStorage.getItem(PREFERENCE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function writeShowChangesPreference(on: boolean): void {
  try {
    window.localStorage.setItem(PREFERENCE_KEY, on ? 'on' : 'off');
  } catch {
    // A device without storage keeps the default.
  }
}

export type AiShowRequest = {
  proposalId: string;
  plans: WalkthroughPlan[];
  /** The card's own apply: sends the shown changes through the normal proposal route. */
  onConfirm: (changeIds: string[]) => Promise<boolean>;
};

type AiShowMeState = {
  request: AiShowRequest | null;
  show: (request: AiShowRequest) => void;
  clear: () => void;
};

/** The walkthrough on screen right now, if any; the assistant panel steps aside while one runs. */
export const useAiShowMeStore = create<AiShowMeState>((set, get) => ({
  request: null,
  show: (request) => {
    if (!get().request && request.plans.length > 0) set({ request });
  },
  clear: () => set({ request: null }),
}));
