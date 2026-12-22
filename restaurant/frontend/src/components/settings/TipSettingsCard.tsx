'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslations } from 'use-intl';
import { DEFAULT_TIP_SETTINGS, parseTipPercentages, type TipCalculationBase } from '@shared/tips';
import api from '@/lib/api';
import { Input } from '@/components/ui/input';
import { SettingsSectionCard } from '@/components/settings/SettingsSectionCard';
import { cn } from '@/lib/utils';

interface TipSettingsState {
  enabled: boolean;
  percentages: string[];
  calculationBase: TipCalculationBase;
}

const BASES: { value: TipCalculationBase; labelKey: 'tipsBasePreTax' | 'tipsBasePostTax' }[] = [
  { value: 'pre_tax', labelKey: 'tipsBasePreTax' },
  { value: 'post_tax', labelKey: 'tipsBasePostTax' },
];

function fromResponse(tips: {
  enabled?: unknown;
  percentages?: unknown;
  calculation_base?: unknown;
}): TipSettingsState {
  return {
    enabled: tips?.enabled === true,
    percentages: (parseTipPercentages(tips?.percentages) ?? DEFAULT_TIP_SETTINGS.percentages).map(
      String,
    ),
    calculationBase: tips?.calculation_base === 'post_tax' ? 'post_tax' : 'pre_tax',
  };
}

/** Tips on or off, the three suggested percentages, and what they are worked out on. */
export function TipSettingsCard({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations('settings');
  const tDashboard = useTranslations('dashboard');
  const [state, setState] = useState<TipSettingsState | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .get('/settings/tips')
      .then(({ data }) => alive && setState(fromResponse(data?.tips ?? {})))
      .catch(() => alive && setState(null));
    return () => {
      alive = false;
    };
  }, []);

  const save = async (body: Record<string, unknown>, previous: TipSettingsState) => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      const { data } = await api.put('/settings/tips', body);
      setState(fromResponse(data?.tips ?? {}));
    } catch {
      setState(previous);
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const disabled = !isAdmin || saving || state === null;
  const savePercentages = () => {
    if (!state) return;
    const parsed = parseTipPercentages(state.percentages.map((value) => value.trim()));
    if (!parsed) {
      toast.error(t('saveFailed'));
      return;
    }
    void save({ percentages: parsed }, state);
  };

  return (
    <SettingsSectionCard data-setting-section="tips" className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 id="tips-enabled-label" className="text-base font-semibold text-foreground">
            {tDashboard('tipsTitle')}
          </h2>
          <p id="tips-enabled-hint" className="mt-1 text-sm text-muted-foreground">
            {t('tipsEnabledHint')}
          </p>
        </div>
        <input
          id="tips-enabled"
          type="checkbox"
          aria-labelledby="tips-enabled-label"
          aria-describedby="tips-enabled-hint"
          className="size-5 shrink-0 disabled:cursor-not-allowed"
          disabled={disabled}
          checked={state?.enabled ?? false}
          onChange={(event) => {
            if (!state) return;
            const enabled = event.target.checked;
            setState({ ...state, enabled });
            void save({ enabled }, state);
          }}
        />
      </div>

      {state?.enabled ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset className="space-y-2" disabled={disabled}>
            <legend className="text-sm font-medium text-foreground">{t('tipsPercentages')}</legend>
            <div className="flex items-center gap-2">
              {state.percentages.map((value, index) => (
                <div key={index} className="flex items-center gap-1">
                  <Input
                    data-testid={`tip-percentage-input-${index}`}
                    aria-label={`${t('tipsPercentages')} ${index + 1}`}
                    inputMode="numeric"
                    maxLength={3}
                    className="h-12 w-20 text-center text-base tabular-nums"
                    value={value}
                    onChange={(event) =>
                      setState({
                        ...state,
                        percentages: state.percentages.map((entry, i) =>
                          i === index ? event.target.value.replace(/\D/g, '') : entry,
                        ),
                      })
                    }
                    onBlur={savePercentages}
                  />
                  <span className="text-sm text-muted-foreground">%</span>
                </div>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2" disabled={disabled}>
            <legend className="text-sm font-medium text-foreground">{t('tipsBase')}</legend>
            <div className="flex flex-wrap gap-2">
              {BASES.map((base) => {
                const active = state.calculationBase === base.value;
                return (
                  <button
                    key={base.value}
                    type="button"
                    data-testid={`tip-base-${base.value}`}
                    aria-pressed={active}
                    onClick={() => {
                      if (active) return;
                      setState({ ...state, calculationBase: base.value });
                      void save({ calculation_base: base.value }, state);
                    }}
                    className={cn(
                      'h-12 rounded-[10px] border px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-input bg-card text-foreground hover:bg-accent',
                    )}
                  >
                    {t(base.labelKey)}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>
      ) : null}
    </SettingsSectionCard>
  );
}
