'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import toast from 'react-hot-toast';
import type { TrivediAiStatus, TrivediAiTestResult } from '@shared/trivediai';
import { TRIVEDIAI_NAME } from '@shared/trivediai';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { readShowChangesPreference, writeShowChangesPreference } from '@/store/ai-show-me';
import { SettingsSectionCard, SettingsSectionHeader } from './SettingsSectionCard';

const INPUT =
  'min-h-12 w-full rounded-lg border border-border bg-background px-3 disabled:opacity-60';
const SWITCH_ROW =
  'flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-lg border border-border px-4 py-2';

function apiErrorMessage(error: unknown): string | undefined {
  const message = (error as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
  return typeof message === 'string' ? message : undefined;
}

/** The built-in AI service: paste the key, agree, Test, and one switch for the assistant. */
export function TrivediAiCard({
  isActive,
  onOtherServiceInUse,
}: {
  isActive: boolean;
  onOtherServiceInUse?: () => void;
}) {
  const t = useTranslations('ai');
  const tCommon = useTranslations('common');
  const tSettings = useTranslations('settings');
  const tGateway = useTranslations('gateway');

  const [status, setStatus] = useState<TrivediAiStatus | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TrivediAiTestResult | null>(null);
  const [showChanges, setShowChanges] = useState(() =>
    typeof window === 'undefined' ? true : readShowChangesPreference(),
  );

  useEffect(() => {
    if (!isActive) return;
    let cancelled = false;
    api
      .get('/ai/trivediai')
      .then(({ data }) => {
        if (cancelled) return;
        setStatus(data?.status ?? null);
        if (data?.status?.otherServiceInUse) onOtherServiceInUse?.();
      })
      .catch((error) => toast.error(apiErrorMessage(error) || tCommon('saveFailed')));
    return () => {
      cancelled = true;
    };
  }, [isActive, tCommon, onOtherServiceInUse]);

  const test = useCallback(async () => {
    setTesting(true);
    setResult(null);
    try {
      const { data } = await api.post('/ai/trivediai/test');
      setResult(data?.result ?? null);
      if (data?.status) setStatus(data.status);
    } catch (error) {
      toast.error(apiErrorMessage(error) || t('failed'));
    } finally {
      setTesting(false);
    }
  }, [t]);

  const run = async (action: () => Promise<{ data?: { status?: TrivediAiStatus } }>) => {
    setBusy(true);
    try {
      const { data } = await action();
      if (data?.status) setStatus(data.status);
      return true;
    } catch (error) {
      toast.error(apiErrorMessage(error) || tCommon('saveFailed'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    const ok = await run(() =>
      api.post('/ai/trivediai/connect', { apiKey: apiKey.trim(), consent: agreed }),
    );
    if (!ok) return;
    setApiKey('');
    // Connecting ends with a real check, so the owner knows at once whether it works.
    await test();
  };

  const resultText = (value: TrivediAiTestResult): string => {
    switch (value.state) {
      case 'ok':
        return t('taiTestOk');
      case 'wrong_key':
        return t('errCredentials');
      case 'switched_off':
        return t('errKeyOff');
      case 'ai_offline':
        return value.message || t('errAiOffline');
      case 'busy':
        return value.retryAfterSeconds
          ? t('errRateLimitedIn', { seconds: value.retryAfterSeconds })
          : t('errRateLimited');
      case 'timeout':
        return t('errTimeout');
      case 'offline_mode':
        return t('errOffline');
      default:
        return value.message || t('taiTestUnreachable');
    }
  };

  const connected = Boolean(status?.connected);
  const disabled = busy || testing || !status;

  return (
    <SettingsSectionCard as="section" className="space-y-4" data-testid="trivediai-card">
      <SettingsSectionHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {TRIVEDIAI_NAME}
            <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-semibold text-primary">
              {tSettings('currencyRecommended')}
            </span>
          </span>
        }
        description={t('taiIntro')}
      />

      {!connected ? (
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t('taiKeyLabel')}</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              disabled={disabled}
              data-testid="trivediai-key"
              className={INPUT}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <span className="mt-1 block text-muted-foreground">{t('taiKeyHint')}</span>
          </label>
          <label className="flex min-h-12 cursor-pointer items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1 size-5 shrink-0"
              disabled={disabled}
              checked={agreed}
              data-testid="trivediai-consent"
              onChange={(event) => setAgreed(event.target.checked)}
            />
            <span>
              <strong>{t('taiAgree')}</strong> {t('taiConsent')}
            </span>
          </label>
          <Button
            type="button"
            className="min-h-12 min-w-32"
            disabled={disabled || !agreed || !apiKey.trim()}
            data-testid="trivediai-connect"
            onClick={() => void connect()}
          >
            {tGateway('connect')}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm" data-testid="trivediai-connected">
            {t('taiConnected', { last: status?.keyLastFour ?? '••••' })}
          </p>
          <label className={SWITCH_ROW}>
            <span className="text-sm font-medium">{t('taiSwitch')}</span>
            <input
              type="checkbox"
              role="switch"
              className="size-6"
              disabled={disabled}
              checked={Boolean(status?.enabled)}
              aria-checked={Boolean(status?.enabled)}
              data-testid="trivediai-switch"
              onChange={(event) =>
                void run(() => api.put('/ai/trivediai/enabled', { enabled: event.target.checked }))
              }
            />
          </label>
          <p className="text-sm text-muted-foreground">{t('taiConsent')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="min-h-12 min-w-28"
              disabled={disabled}
              data-testid="trivediai-test"
              onClick={() => void test()}
            >
              {testing ? t('testing') : tSettings('test')}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-12"
              disabled={disabled}
              data-testid="trivediai-disconnect"
              onClick={() =>
                void run(() => api.delete('/ai/trivediai')).then(() => {
                  setResult(null);
                  setAgreed(false);
                })
              }
            >
              {tGateway('disconnect')}
            </Button>
          </div>
        </div>
      )}

      {result && (
        <p
          role="status"
          data-testid="trivediai-test-result"
          data-state={result.state}
          className={`rounded-lg border px-4 py-3 text-sm font-medium ${
            result.state === 'ok'
              ? 'border-emerald-500/50 bg-emerald-500/10 text-foreground'
              : 'border-destructive/50 bg-destructive/10 text-foreground'
          }`}
        >
          {resultText(result)}
        </p>
      )}

      <label className={SWITCH_ROW}>
        <span className="text-sm">
          <span className="block font-medium">{t('showSetting')}</span>
          <span className="block text-muted-foreground">{t('showSettingHint')}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="size-6 shrink-0"
          checked={showChanges}
          aria-checked={showChanges}
          data-testid="ai-show-setting"
          onChange={(event) => {
            setShowChanges(event.target.checked);
            writeShowChangesPreference(event.target.checked);
          }}
        />
      </label>
    </SettingsSectionCard>
  );
}
