'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { ACCOUNT_SETTINGS_PATH, type AccountNotice } from '@shared/trivedi-account';
import api from '@/lib/api';
import { tenantCan } from '@/lib/permissions';
import { ACCOUNT_CHANGED_EVENT, noticeKey } from '@/lib/trivedi-account';
import { useAuthStore } from '@/store/auth';

const REFRESH_MS = 60_000;

/** One slim line, shown only when the Trivedi account needs something. */
export function AccountBanner() {
  const t = useTranslations('trivediAccount');
  const canManage = useAuthStore((s) => tenantCan(s.currentTenant, 'settings.manage'));
  const [notice, setNotice] = useState<AccountNotice | null>(null);

  useEffect(() => {
    let current = true;
    const load = () =>
      void api
        .get<{ notice: AccountNotice }>('/trivedi-account/notice')
        .then(({ data }) => current && setNotice(data.notice))
        .catch(() => undefined);
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    window.addEventListener(ACCOUNT_CHANGED_EVENT, load);
    return () => {
      current = false;
      window.clearInterval(timer);
      window.removeEventListener(ACCOUNT_CHANGED_EVENT, load);
    };
  }, []);

  if (!notice || notice.phase === 'connected') return null;
  // The first two weeks are the owner's and manager's business, not the whole staff's.
  if (notice.phase === 'not_connected' && !notice.stopped && !canManage) return null;

  const serious = notice.stopped || notice.phase === 'off' || notice.phase === 'unlinked';
  const Icon = serious ? AlertCircle : AlertTriangle;
  return (
    <div
      role={serious ? 'alert' : 'status'}
      data-testid="account-banner"
      data-phase={notice.phase}
      data-stopped={notice.stopped}
      className={`flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-1.5 text-sm font-medium text-foreground ${
        serious ? 'border-destructive/60 bg-destructive/25' : 'border-amber-500/40 bg-amber-500/15'
      }`}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0">
        {t(noticeKey(notice))}{' '}
        {notice.stopped
          ? `${t('stopped')} ${t('stoppedHelp')}`
          : notice.daysLeft !== null && t('daysLeft', { days: notice.daysLeft })}
      </p>
      {canManage && (
        <Link
          href={ACCOUNT_SETTINGS_PATH}
          data-testid="account-banner-open"
          className="font-semibold underline underline-offset-2"
        >
          {t('title')}
        </Link>
      )}
    </div>
  );
}
