'use client';

import toast from 'react-hot-toast';
import { useLocale, useTranslations } from 'use-intl';
import { ConnectAccount } from '@/components/account/ConnectAccount';
import { Ltr } from '@/components/layout/Ltr';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/hooks/use-confirm';
import { noticeKey, useTrivediAccount } from '@/lib/trivedi-account';
import { SettingsSectionCard, SettingsSectionHeader } from './SettingsSectionCard';

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="break-words font-medium text-foreground">{children}</dd>
    </div>
  );
}

/** Settings > Account: which restaurant this PC is connected to, and Connect or Disconnect. */
export function TrivediAccountCard() {
  const t = useTranslations('trivediAccount');
  const tGateway = useTranslations('gateway');
  const tSettings = useTranslations('settings');
  const locale = useLocale();
  const { answer, busy, run } = useTrivediAccount(true);
  const { confirm, ConfirmDialog } = useConfirm();

  if (!answer?.status.available) return null;
  const { status } = answer;
  const cut = status.phase === 'off' || status.phase === 'unlinked';

  const time = (value: string | null) =>
    value
      ? new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
      : '—';

  const disconnect = async () => {
    const ok = await confirm(t('disconnectConfirm'), {
      confirmLabel: tGateway('disconnect'),
      destructive: true,
    });
    if (!ok) return;
    try {
      const { told } = await run('disconnect');
      if (!told) toast(t('notTold'), { duration: 10_000 });
    } catch {
      toast.error(t('startFailed'));
    }
  };

  return (
    <SettingsSectionCard
      data-setting-section="trivedi-account"
      data-testid="trivedi-account-card"
      className="space-y-4"
    >
      <SettingsSectionHeader
        title={t('title')}
        description={status.linked ? undefined : t('intro')}
      />

      {status.phase !== 'connected' && (
        <p
          data-testid="account-notice"
          data-phase={status.phase}
          className={`rounded-lg border px-4 py-3 text-sm font-medium text-foreground ${
            status.stopped || cut
              ? 'border-destructive/50 bg-destructive/10'
              : 'border-amber-500/50 bg-amber-500/10'
          }`}
        >
          {t(noticeKey(status))}{' '}
          {status.stopped
            ? `${t('stopped')} ${t('stoppedHelp')}`
            : status.daysLeft !== null && t('daysLeft', { days: status.daysLeft })}
        </p>
      )}

      {status.linked && (
        <>
          <dl className="grid gap-4 sm:grid-cols-2" data-testid="account-facts">
            <Fact label={t('place')}>{status.placeName ?? '—'}</Fact>
            <Fact label={tSettings('account')}>
              {status.accountName && <span className="block">{status.accountName}</span>}
              <Ltr>{status.accountEmail ?? (status.accountName ? '' : '—')}</Ltr>
            </Fact>
            <Fact label={t('since')}>{time(status.connectedAt)}</Fact>
            <Fact label={t('lastContact')}>{time(status.lastContactAt)}</Fact>
          </dl>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              className="min-h-12"
              disabled={busy}
              data-testid="account-check"
              onClick={() => void run('check').catch(() => toast.error(t('startFailed')))}
            >
              {t('checkNow')}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-12"
              disabled={busy}
              data-testid="account-disconnect"
              onClick={() => void disconnect()}
            >
              {tGateway('disconnect')}
            </Button>
          </div>
        </>
      )}

      {(!status.linked || cut) && <ConnectAccount answer={answer} busy={busy} run={run} />}
      {ConfirmDialog}
    </SettingsSectionCard>
  );
}
