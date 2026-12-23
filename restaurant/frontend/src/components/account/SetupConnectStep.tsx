'use client';

import { useEffect, useRef } from 'react';
import { Check, Link2 } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Button } from '@/components/ui/button';
import { useTrivediAccount } from '@/lib/trivedi-account';
import { ConnectAccount } from './ConnectAccount';

/** The last step of the first-time setup. It can always be skipped. */
export function SetupConnectStep({ authToken, onDone }: { authToken: string; onDone: () => void }) {
  const t = useTranslations('trivediAccount');
  const tSetup = useTranslations('setup');
  const { answer, loadFailed, busy, run } = useTrivediAccount(true, authToken);
  const doneRef = useRef(false);

  // Nothing to connect to here (Demo mode) or no answer: setup itself is finished, so go on.
  const skip = loadFailed || answer?.status.available === false;
  useEffect(() => {
    if (!skip || doneRef.current) return;
    doneRef.current = true;
    onDone();
  }, [skip, onDone]);

  if (!answer || skip)
    return <p className="py-8 text-center text-sm">{tSetup('completingSetup')}</p>;
  const { status, connect } = answer;

  return (
    <div className="space-y-6" data-testid="setup-connect-step">
      <div className="text-center">
        <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl bg-primary/10">
          {status.linked ? (
            <Check className="size-5 text-primary" aria-hidden />
          ) : (
            <Link2 className="size-5 text-primary" aria-hidden />
          )}
        </div>
        <h2 className="mb-2 text-xl font-semibold">
          {status.linked
            ? t('connectedTo', { place: status.placeName ?? t('title') })
            : t('setupTitle')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {status.linked ? status.accountEmail : t('intro')}
        </p>
      </div>
      {!status.linked && <ConnectAccount answer={answer} busy={busy} run={run} wide />}
      <div className="border-t border-border pt-4">
        <Button
          type="button"
          size="lg"
          variant={status.linked ? 'default' : 'outline'}
          className="min-h-12 w-full"
          disabled={busy}
          data-testid="setup-connect-done"
          onClick={onDone}
        >
          {status.linked ? tSetup('continue') : t('later')}
        </Button>
        {!status.linked && connect.state !== 'waiting' && (
          <p className="mt-2 text-center text-sm text-muted-foreground">
            {t('laterHint')} {status.daysLeft !== null && t('daysLeft', { days: status.daysLeft })}
          </p>
        )}
      </div>
    </div>
  );
}
