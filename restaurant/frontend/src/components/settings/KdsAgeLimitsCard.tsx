'use client';

import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslations } from 'use-intl';
import {
  SettingsSectionCard,
  SettingsSectionHeader,
} from '@/components/settings/SettingsSectionCard';
import { Button } from '@/components/ui/button';
import api from '@/lib/api';
import { DEFAULT_KDS_AGE_LIMITS, parseKdsAgeLimits, useKdsAgeStore } from '@/lib/kds-age';

const MAX_MINUTES = 240;

/** Minutes a kitchen ticket may wait before it turns amber, then red. */
export function KdsAgeLimitsCard({ canManage }: { canManage: boolean }) {
  const t = useTranslations('settings');
  const tCommon = useTranslations('common');
  const [draft, setDraft] = useState({
    warn: String(DEFAULT_KDS_AGE_LIMITS.warn),
    late: String(DEFAULT_KDS_AGE_LIMITS.late),
  });
  const [saved, setSaved] = useState(DEFAULT_KDS_AGE_LIMITS);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get('/settings/kds', { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const limits = parseKdsAgeLimits(data);
        setSaved(limits);
        setDraft({ warn: String(limits.warn), late: String(limits.late) });
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const warn = Number(draft.warn);
  const late = Number(draft.late);
  const valid =
    Number.isInteger(warn) &&
    Number.isInteger(late) &&
    warn >= 1 &&
    late > warn &&
    late <= MAX_MINUTES;
  const dirty = warn !== saved.warn || late !== saved.late;

  async function save() {
    if (!canManage || !valid) return;
    setSaving(true);
    try {
      const { data } = await api.put('/settings/kds', {
        kds_warn_minutes: warn,
        kds_late_minutes: late,
      });
      const limits = parseKdsAgeLimits(data);
      setSaved(limits);
      useKdsAgeStore.getState().setLimits(limits);
      toast.success(t('allSaved'));
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  const field = (key: 'warn' | 'late', label: string, swatch: string) => (
    <label className="flex flex-col gap-2 text-sm font-medium text-foreground">
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className={`size-4 shrink-0 rounded ${swatch}`} />
        {label}
      </span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_MINUTES}
        data-testid={`kds-age-${key}`}
        value={draft[key]}
        disabled={!canManage || saving}
        onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
        className="h-12 w-32 rounded-lg border border-input bg-background px-3 text-lg font-semibold tabular-nums outline-none focus:border-rd-blue-text disabled:opacity-60"
      />
    </label>
  );

  return (
    <SettingsSectionCard data-setting-section="kds-age-limits">
      <SettingsSectionHeader
        icon={<Timer size={20} />}
        title={t('kdsAgeTitle')}
        description={t('kdsAgeHint')}
        className="mb-5"
      />
      <div className="flex flex-wrap gap-6">
        {field('warn', t('kdsAgeWarn'), 'bg-rd-amber')}
        {field('late', t('kdsAgeLate'), 'bg-rd-red')}
      </div>
      {!valid && (
        <p role="alert" className="mt-3 text-sm text-rd-red-text">
          {t('kdsAgeInvalid')}
        </p>
      )}
      <div className="mt-5 flex justify-end border-t border-border pt-4">
        <Button
          type="button"
          size="touch"
          onClick={() => void save()}
          disabled={!canManage || !dirty || !valid || saving}
        >
          {saving ? tCommon('saving') : tCommon('save')}
        </Button>
      </div>
    </SettingsSectionCard>
  );
}
