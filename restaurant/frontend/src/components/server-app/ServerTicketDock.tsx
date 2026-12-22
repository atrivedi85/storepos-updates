'use client';

import { ChevronUp, Send, ShoppingCart } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Ltr } from '@/components/layout/Ltr';
import { Button } from '@/components/ui/button';
import { DrawerTrigger } from '@/components/ui/drawer';

export interface ServerSendBarProps {
  total: string;
  sending: boolean;
  disabled: boolean;
  /** The table already has an open order, so the items join it. */
  addsToOrder: boolean;
  onSend: () => void;
}

function SendButton({ sending, disabled, addsToOrder, onSend }: Omit<ServerSendBarProps, 'total'>) {
  const t = useTranslations('serverApp');
  return (
    <Button
      type="button"
      size="2xl"
      onClick={onSend}
      disabled={disabled}
      className="flex-1 px-3 leading-tight whitespace-normal"
    >
      <Send />
      {sending ? t('sending') : addsToOrder ? t('addToOrder') : t('sendToKitchen')}
    </Button>
  );
}

/** Total and Send, pinned under the ticket. */
export function ServerSendBar({ total, ...send }: ServerSendBarProps) {
  const t = useTranslations('serverApp');
  return (
    <div className="shrink-0 space-y-2 border-t border-border bg-card p-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-base font-medium text-muted-foreground">{t('draftTotal')}</span>
        <span className="text-[28px] font-bold leading-none tabular-nums">
          <Ltr>{total}</Ltr>
        </span>
      </div>
      <div className="flex">
        <SendButton {...send} />
      </div>
    </div>
  );
}

/** The ticket as a bar along the bottom of an upright tablet: tap the left side to open it. */
export function ServerTicketDock({
  total,
  draftItemCount,
  sentItemCount,
  ...send
}: ServerSendBarProps & { draftItemCount: number; sentItemCount: number }) {
  const t = useTranslations('serverApp');
  return (
    <div
      data-testid="server-ticket-dock"
      className="flex shrink-0 items-stretch gap-2 border-t border-border bg-card p-2 min-[900px]:hidden"
    >
      <DrawerTrigger asChild>
        <button
          type="button"
          aria-label={t('currentTicket')}
          className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-xl border border-input bg-secondary px-3 text-start touch-manipulation active:bg-accent"
        >
          <span className="relative shrink-0">
            <ShoppingCart size={26} aria-hidden="true" />
            {draftItemCount > 0 && (
              <span
                key={draftItemCount}
                className="absolute -top-2.5 -end-3 flex h-6 min-w-6 items-center justify-center rounded-full bg-rd-amber px-1 text-sm font-bold tabular-nums text-rd-amber-ink animate-in zoom-in-50 duration-200"
              >
                <Ltr>{draftItemCount}</Ltr>
              </span>
            )}
          </span>
          <span className="min-w-0 flex-1 sm:ps-2">
            <span className="hidden truncate text-sm leading-tight text-muted-foreground sm:block">
              {t('currentTicket')}
              {sentItemCount > 0 && (
                <>
                  {' · '}
                  {t('kitchen')} <Ltr>{sentItemCount}</Ltr>
                </>
              )}
            </span>
            <span className="block truncate text-xl font-bold leading-tight sm:text-2xl tabular-nums">
              <Ltr>{total}</Ltr>
            </span>
          </span>
          <ChevronUp
            size={24}
            aria-hidden="true"
            className="hidden shrink-0 text-muted-foreground sm:block"
          />
        </button>
      </DrawerTrigger>
      <SendButton {...send} />
    </div>
  );
}
