/** Kitchen display settings: the default view, and how long a ticket may wait before it turns
 * amber (warn) and then red (late). Unset keys fall back to defaults, so no migration is needed. */
export const KDS_AGE_DEFAULTS = { warn: 8, late: 15 } as const;
export const KDS_AGE_MAX_MINUTES = 240;

export interface KdsSettings {
  kds_default_view: 'tabs' | 'kanban';
  kds_warn_minutes: number;
  kds_late_minutes: number;
}

function parseMinutes(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const minutes = typeof value === 'string' && !/^\d+$/.test(value) ? NaN : Number(value);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= KDS_AGE_MAX_MINUTES
    ? minutes
    : null;
}

export function readKdsSettings(stored: Record<string, string | null | undefined>): KdsSettings {
  const warn = parseMinutes(stored.kds_warn_minutes) ?? KDS_AGE_DEFAULTS.warn;
  const late = parseMinutes(stored.kds_late_minutes) ?? KDS_AGE_DEFAULTS.late;
  return {
    kds_default_view: stored.kds_default_view === 'tabs' ? 'tabs' : 'kanban',
    // A half-written or hand-edited pair must never make tickets skip the amber stage.
    ...(warn < late
      ? { kds_warn_minutes: warn, kds_late_minutes: late }
      : { kds_warn_minutes: KDS_AGE_DEFAULTS.warn, kds_late_minutes: KDS_AGE_DEFAULTS.late }),
  };
}

/** Checks a partial update against what is stored and returns the rows to write, or the reason not to. */
export function planKdsSettingsUpdate(
  body: Record<string, unknown> | null | undefined,
  stored: Record<string, string | null | undefined>,
): { error: string } | { updates: Record<string, string> } {
  const updates: Record<string, string> = {};
  const view = body?.kds_default_view;
  if (view !== undefined) {
    if (view !== 'tabs' && view !== 'kanban') {
      return { error: 'kds_default_view must be "tabs" or "kanban"' };
    }
    updates.kds_default_view = view;
  }
  if (body?.kds_warn_minutes !== undefined || body?.kds_late_minutes !== undefined) {
    const current = readKdsSettings(stored);
    const warn = parseMinutes(body.kds_warn_minutes ?? current.kds_warn_minutes);
    const late = parseMinutes(body.kds_late_minutes ?? current.kds_late_minutes);
    if (warn === null || late === null) {
      return {
        error: `kds_warn_minutes and kds_late_minutes must be whole minutes from 1 to ${KDS_AGE_MAX_MINUTES}`,
      };
    }
    if (warn >= late) return { error: 'kds_late_minutes must be more than kds_warn_minutes' };
    updates.kds_warn_minutes = String(warn);
    updates.kds_late_minutes = String(late);
  }
  return { updates };
}
