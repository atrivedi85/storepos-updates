/**
 * "Show me" as a small state machine, with no screen code in it, so every rule can be tested:
 * nothing is saved unless the person presses Confirm on the last step, and any touch or key while
 * the pointer is moving stops it at once.
 */

export type WalkthroughPhase =
  /** Nothing is being shown. */
  | 'idle'
  /** Going to the page and waiting for the item to be on screen. */
  | 'finding'
  /** The pointer glides to the item's row. */
  | 'toItem'
  /** The pointer glides to the field. */
  | 'toField'
  /** The new value is typed, one step per tick. */
  | 'typing'
  /** Waiting for the person: Confirm, Next or Cancel. */
  | 'ready'
  /** The person confirmed; the normal apply request is running. */
  | 'saving'
  | 'saved'
  | 'cancelled'
  | 'stopped'
  | 'failed';

export type WalkthroughStopReason = 'touch' | 'stop' | 'notFound' | 'saveFailed';

export type WalkthroughState = {
  phase: WalkthroughPhase;
  /** Which change is on screen, from 0. */
  index: number;
  /** How many changes this walkthrough shows. */
  count: number;
  /** Typing steps shown so far, and how many the current value needs. */
  typed: number;
  typeSteps: number;
  reducedMotion: boolean;
  reason?: WalkthroughStopReason;
};

export type WalkthroughEvent =
  /** `typeSteps`: how many characters the first new value has. */
  | { type: 'start'; count: number; typeSteps: number; reducedMotion: boolean }
  /** The item is on screen. */
  | { type: 'found' }
  | { type: 'notFound' }
  /** The current phase's time is up. */
  | { type: 'timer' }
  /** The person touched the screen or pressed a key somewhere else. */
  | { type: 'touch' }
  /** The Stop button in the banner. */
  | { type: 'stop' }
  /** "Next change": only offered while more changes remain. */
  | { type: 'next'; typeSteps: number }
  | { type: 'confirm' }
  | { type: 'cancel' }
  | { type: 'saveOk' }
  | { type: 'saveFailed' };

export const WALKTHROUGH_IDLE: WalkthroughState = {
  phase: 'idle',
  index: 0,
  count: 0,
  typed: 0,
  typeSteps: 0,
  reducedMotion: false,
};

/** How long the search for the item may take before giving up and going back to the card. */
export const FIND_TIMEOUT_MS = 6000;
export const TO_ITEM_MS = 800;
export const TO_FIELD_MS = 600;
/** The whole typing never takes longer than this, however long the text. */
export const TYPING_MAX_MS = 1200;
export const TYPING_MIN_MS = 600;
export const TYPING_MAX_STEPS = 24;

const MOVING: ReadonlySet<WalkthroughPhase> = new Set(['finding', 'toItem', 'toField', 'typing']);
const OVER: ReadonlySet<WalkthroughPhase> = new Set([
  'idle',
  'saved',
  'cancelled',
  'stopped',
  'failed',
]);

/** True while something is drawn over the screen. */
export function isWalkthroughActive(state: WalkthroughState): boolean {
  return !OVER.has(state.phase);
}

/** Typing steps for a value: one per character, capped so long text still finishes quickly. */
export function typingSteps(text: string): number {
  return Math.max(1, Math.min(TYPING_MAX_STEPS, Array.from(text).length));
}

/** The part of the new value visible after `typed` of `steps` steps. */
export function typedText(text: string, typed: number, steps: number): string {
  const chars = Array.from(text);
  if (steps <= 0 || typed >= steps) return text;
  return chars.slice(0, Math.floor((chars.length * Math.max(0, typed)) / steps)).join('');
}

function typingTickMs(steps: number): number {
  const total = Math.max(TYPING_MIN_MS, Math.min(TYPING_MAX_MS, steps * 90));
  return Math.round(total / Math.max(1, steps));
}

/** Milliseconds until a `timer` event is due for this state, or null when it waits for something else. */
export function walkthroughTimerMs(state: WalkthroughState): number | null {
  switch (state.phase) {
    case 'finding':
      return FIND_TIMEOUT_MS;
    case 'toItem':
      return TO_ITEM_MS;
    case 'toField':
      return TO_FIELD_MS;
    case 'typing':
      return typingTickMs(state.typeSteps);
    default:
      return null;
  }
}

/** Time the pointer and typing take once the item is on screen (0 with reduced motion). */
export function walkthroughShowMs(typeSteps: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  return TO_ITEM_MS + TO_FIELD_MS + typingTickMs(typeSteps) * typeSteps;
}

function end(
  state: WalkthroughState,
  phase: 'stopped' | 'failed' | 'cancelled' | 'saved',
  reason?: WalkthroughStopReason,
): WalkthroughState {
  return { ...state, phase, ...(reason ? { reason } : {}) };
}

/** The only place the walkthrough changes state. Events that do not fit the phase change nothing. */
export function walkthroughReducer(
  state: WalkthroughState,
  event: WalkthroughEvent,
): WalkthroughState {
  if (event.type === 'start') {
    if (isWalkthroughActive(state) || event.count < 1) return state;
    return {
      phase: 'finding',
      index: 0,
      count: Math.floor(event.count),
      typed: 0,
      typeSteps: Math.max(1, Math.floor(event.typeSteps)),
      reducedMotion: event.reducedMotion,
    };
  }
  if (!isWalkthroughActive(state)) return state;

  // Once the person has confirmed, only the result of the save matters.
  if (state.phase === 'saving') {
    if (event.type === 'saveOk') return end(state, 'saved');
    if (event.type === 'saveFailed') return end(state, 'failed', 'saveFailed');
    return state;
  }

  switch (event.type) {
    case 'stop':
      return end(state, 'stopped', 'stop');
    case 'touch':
      // While the pointer moves, or while a change waits, a touch elsewhere ends the show.
      return end(state, 'stopped', 'touch');
    case 'cancel':
      return state.phase === 'ready' ? end(state, 'cancelled') : end(state, 'stopped', 'stop');
    case 'notFound':
      return state.phase === 'finding' ? end(state, 'failed', 'notFound') : state;
    case 'found':
      if (state.phase !== 'finding') return state;
      // Reduced motion: jump straight to the highlighted field with the value in place.
      return state.reducedMotion
        ? { ...state, phase: 'ready', typed: state.typeSteps }
        : { ...state, phase: 'toItem' };
    case 'timer':
      if (!MOVING.has(state.phase)) return state;
      if (state.phase === 'finding') return end(state, 'failed', 'notFound');
      if (state.phase === 'toItem') return { ...state, phase: 'toField' };
      if (state.phase === 'toField') return { ...state, phase: 'typing', typed: 0 };
      return state.typed + 1 >= state.typeSteps
        ? { ...state, phase: 'ready', typed: state.typeSteps }
        : { ...state, typed: state.typed + 1 };
    case 'next':
      if (state.phase !== 'ready' || state.index + 1 >= state.count) return state;
      return {
        ...state,
        phase: 'finding',
        index: state.index + 1,
        typed: 0,
        typeSteps: Math.max(1, Math.floor(event.typeSteps)),
      };
    case 'confirm':
      // Confirm only exists on the last change, after every change has been shown.
      return state.phase === 'ready' && state.index === state.count - 1
        ? { ...state, phase: 'saving' }
        : state;
    default:
      return state;
  }
}

/** The one moment the normal apply request may be sent: the step from `ready` to `saving`. */
export function shouldSave(before: WalkthroughState, after: WalkthroughState): boolean {
  return before.phase === 'ready' && after.phase === 'saving';
}

export type WalkthroughNotice = 'saved' | 'stopped' | 'notFound' | 'saveFailed';

/**
 * What to tell the person when a walkthrough ends, or null while it runs. "Stopped" is only for a
 * person stopping or cancelling; a saved change never gets it.
 */
export function walkthroughEndNotice(state: WalkthroughState): WalkthroughNotice | null {
  switch (state.phase) {
    case 'saved':
      return 'saved';
    case 'cancelled':
    case 'stopped':
      return 'stopped';
    case 'failed':
      return state.reason === 'saveFailed' ? 'saveFailed' : 'notFound';
    default:
      return null;
  }
}
