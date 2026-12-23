'use client';

import { useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { useTranslations } from 'use-intl';
import type { AccountAnswer } from '@shared/trivedi-account';
import { Ltr } from '@/components/layout/Ltr';
import { Button } from '@/components/ui/button';
import {
  accountErrorCode,
  openRestaurantPage,
  type useTrivediAccount,
} from '@/lib/trivedi-account';

const NOTICE = 'rounded-lg border px-4 py-3 text-sm font-medium text-foreground';

function shortAddress(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\?.*$/, '');
}

function timeLeft(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The Connect button, then the address and code to use, until the website says yes. */
export function ConnectAccount({
  answer,
  busy,
  run,
  wide = false,
}: { answer: AccountAnswer; wide?: boolean } & Pick<
  ReturnType<typeof useTrivediAccount>,
  'busy' | 'run'
>) {
  const t = useTranslations('trivediAccount');
  const tCommon = useTranslations('common');
  const tSettings = useTranslations('settings');
  const tGateway = useTranslations('gateway');
  const [problem, setProblem] = useState<string | null>(null);
  const { status, connect } = answer;

  const start = async () => {
    setProblem(null);
    try {
      const next = await run('connect');
      openRestaurantPage(next.connect.url);
    } catch (error) {
      const code = accountErrorCode(error);
      setProblem(
        code === 'storage_unavailable'
          ? t('storageMissing')
          : code === 'offline_mode'
            ? t('offlineMode')
            : t('startFailed'),
      );
    }
  };

  if (connect.state === 'waiting' && connect.url) {
    return (
      <div className="space-y-4" data-testid="account-waiting">
        <p className="text-sm">{t('waitingHelp')}</p>
        <div className="space-y-2 rounded-lg border border-border bg-background p-4">
          <p className="break-all text-base font-semibold" data-testid="account-address">
            <Ltr>{shortAddress(connect.url)}</Ltr>
          </p>
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-sm text-muted-foreground">{t('code')}</span>
            <span className="text-3xl font-bold tabular-nums tracking-wider">
              <Ltr data-testid="account-code">{connect.code}</Ltr>
            </span>
          </p>
        </div>
        <p role="status" className="flex items-center gap-2 text-sm font-medium">
          <Loader2
            className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
            aria-hidden
          />
          <span>
            {connect.unreachable ? t('unreachable') : t('waiting')}{' '}
            <span className="tabular-nums text-muted-foreground" aria-hidden>
              <Ltr>{timeLeft(connect.expiresInSeconds)}</Ltr>
            </span>
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className="min-h-12"
            data-testid="account-open-page"
            onClick={() => openRestaurantPage(connect.url)}
          >
            <ExternalLink className="size-4" aria-hidden />
            {t('openAgain')}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-12"
            disabled={busy}
            data-testid="account-cancel"
            onClick={() => void run('cancel').catch(() => undefined)}
          >
            {tCommon('cancel')}
          </Button>
        </div>
      </div>
    );
  }

  const ended =
    connect.state === 'expired' ? t('expired') : connect.state === 'failed' ? t('failed') : null;
  const blocked = !status.storageAvailable
    ? t('storageMissing')
    : status.offlineMode
      ? t('offlineMode')
      : null;
  const message = blocked ?? problem ?? ended;

  return (
    <div className="space-y-4">
      {message && (
        <p
          role="alert"
          data-testid="account-problem"
          className={`${NOTICE} border-destructive/50 bg-destructive/10`}
        >
          {message}
        </p>
      )}
      <Button
        type="button"
        size="lg"
        className={`min-h-14 min-w-40 ${wide ? 'w-full' : ''}`}
        disabled={busy || blocked !== null}
        data-testid="account-connect"
        onClick={() => void start()}
      >
        {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {ended ? tSettings('retry') : tGateway('connect')}
      </Button>
    </div>
  );
}
