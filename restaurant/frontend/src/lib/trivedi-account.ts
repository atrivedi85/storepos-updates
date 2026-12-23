import { useCallback, useEffect, useState } from 'react';
import type { AxiosRequestConfig } from 'axios';
import {
  ACCOUNT_OLD_ORDER_CODE,
  ACCOUNT_STOPPED_CODE,
  isRestaurantPage,
  type AccountAnswer,
  type AccountNotice,
} from '@shared/trivedi-account';
import api from '@/lib/api';

export const ACCOUNT_CHANGED_EVENT = 'trivedi-account-changed';
const WAITING_REFRESH_MS = 2_000;

/** The message for an order refused because new orders are stopped, or null for any other error. */
export function stoppedOrderKey(error: unknown): 'stopped' | 'stoppedOld' | null {
  const code = accountErrorCode(error);
  if (code === ACCOUNT_STOPPED_CODE) return 'stopped';
  return code === ACCOUNT_OLD_ORDER_CODE ? 'stoppedOld' : null;
}

export function noticeKey(notice: Pick<AccountNotice, 'phase'>) {
  switch (notice.phase) {
    case 'offline':
      return 'noticeOffline';
    case 'off':
      return 'noticeOff';
    case 'unlinked':
      return 'noticeUnlinked';
    default:
      return 'noticeNotConnected';
  }
}

/**
 * Opens a page of the restaurant website. In the program this goes through the window-open handler,
 * which hands it to the person's own web browser; on a tablet it opens a tab.
 */
export function openRestaurantPage(url: string | null | undefined): void {
  if (!url) return;
  // The POS server passes a stand-in on this computer only in a development build.
  const standIn = /^http:\/\/(localhost|127\.0\.0\.1):\d+\/restaurant\//.test(url);
  if (isRestaurantPage(url) || standIn) window.open(url, '_blank', 'noopener,noreferrer');
}

type Action = 'connect' | 'cancel' | 'check' | 'disconnect';

/** The account status, kept fresh while a connection is being made. */
export function useTrivediAccount(active: boolean, authToken?: string) {
  const [answer, setAnswer] = useState<AccountAnswer | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const config = useCallback(
    (): AxiosRequestConfig =>
      authToken ? { headers: { Authorization: `Bearer ${authToken}` } } : {},
    [authToken],
  );

  const waiting = answer?.connect.state === 'waiting';

  useEffect(() => {
    if (!active) return;
    let current = true;
    const load = () =>
      api
        .get<AccountAnswer>('/trivedi-account', config())
        .then(({ data }) => {
          if (!current) return;
          setAnswer(data);
          if (waiting && data.connect.state === 'connected') {
            window.dispatchEvent(new Event(ACCOUNT_CHANGED_EVENT));
          }
        })
        .catch(() => {
          if (current) setLoadFailed(true);
        });
    if (!waiting) {
      void load();
      return () => {
        current = false;
      };
    }
    const timer = window.setInterval(() => void load(), WAITING_REFRESH_MS);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [active, config, waiting]);

  const run = useCallback(
    async (action: Action) => {
      setBusy(true);
      try {
        const base = '/trivedi-account';
        const { data } =
          action === 'connect'
            ? await api.post(`${base}/connect`, {}, config())
            : action === 'cancel'
              ? await api.delete(`${base}/connect`, config())
              : action === 'check'
                ? await api.post(`${base}/check`, {}, config())
                : await api.delete(base, config());
        setAnswer(data as AccountAnswer);
        window.dispatchEvent(new Event(ACCOUNT_CHANGED_EVENT));
        return data as AccountAnswer & { told?: boolean };
      } finally {
        setBusy(false);
      }
    },
    [config],
  );

  return { answer, loadFailed, busy, run };
}

/** The machine code of a refused account request, such as `storage_unavailable`. */
export function accountErrorCode(error: unknown): string | undefined {
  const code = (error as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code;
  return typeof code === 'string' ? code : undefined;
}
