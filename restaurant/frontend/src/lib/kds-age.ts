import { create } from 'zustand';

/** How long a kitchen ticket may wait, in minutes, before it turns amber and then red. */
export interface KdsAgeLimits {
  warn: number;
  late: number;
}

export type KdsAgeStage = 'fresh' | 'warn' | 'late';

export const DEFAULT_KDS_AGE_LIMITS: KdsAgeLimits = { warn: 8, late: 15 };

/** Reads the two limits out of a settings response; anything unusable falls back to the defaults. */
export function parseKdsAgeLimits(data: unknown): KdsAgeLimits {
  const source = (data ?? {}) as { kds_warn_minutes?: unknown; kds_late_minutes?: unknown };
  const warn = Number(source.kds_warn_minutes);
  const late = Number(source.kds_late_minutes);
  return Number.isInteger(warn) && Number.isInteger(late) && warn >= 1 && late > warn
    ? { warn, late }
    : DEFAULT_KDS_AGE_LIMITS;
}

export function kdsAgeStage(createdAtMs: number, nowMs: number, limits: KdsAgeLimits): KdsAgeStage {
  if (!Number.isFinite(createdAtMs)) return 'fresh';
  const minutes = (nowMs - createdAtMs) / 60_000;
  return minutes >= limits.late ? 'late' : minutes >= limits.warn ? 'warn' : 'fresh';
}

interface KdsAgeState {
  limits: KdsAgeLimits;
  setLimits: (limits: KdsAgeLimits) => void;
}

export const useKdsAgeStore = create<KdsAgeState>((set) => ({
  limits: DEFAULT_KDS_AGE_LIMITS,
  setLimits: (limits) => set({ limits }),
}));
