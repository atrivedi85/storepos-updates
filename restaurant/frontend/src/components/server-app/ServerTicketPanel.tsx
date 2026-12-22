'use client';

import {
  ArrowRightLeft,
  Bell,
  CheckCircle2,
  Circle,
  Flame,
  Minus,
  Plus,
  SquarePen,
  Trash2,
} from 'lucide-react';
import { useTranslations, type AppConfig } from 'use-intl';
import { Ltr } from '@/components/layout/Ltr';
import { keepOpenLineVisible, useOpenCheckLine } from '@/hooks/useOpenCheckLine';
import { formatItemHeading } from '@/lib/printer/item-heading';
import type { CartItem } from '@/lib/types';
import { cn } from '@/lib/utils';

type ServerAppKey = keyof AppConfig['Messages']['serverApp'];

interface SentItem {
  id: number;
  product_name: string;
  quantity: number;
  status: string;
  variant_selection?: unknown;
}

export interface ServerTicketPanelProps {
  currentOrder: { items?: SentItem[] } | null;
  draft: CartItem[];
  sending: boolean;
  canMove: boolean;
  onMove: () => void;
  customer: {
    phone: string;
    name: string;
    matched: boolean;
    searched: boolean;
    onPhoneChange: (value: string) => void;
    onNameChange: (value: string) => void;
  };
  orderNotes: string;
  onOrderNotesChange: (value: string) => void;
  onRemoveLine: (id: string) => void;
  onChangeQty: (id: string, delta: number) => void;
  onEditLine: (line: CartItem) => void;
  formatPrice: (amount: number) => string;
}

const INPUT_CLASS =
  'h-12 min-w-0 rounded-xl border border-input px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-rd-blue-text focus:outline-none disabled:opacity-50';
const STEP_CLASS =
  'touch-target rounded-full text-foreground hover:bg-accent active:bg-accent disabled:opacity-50';

function itemStatusIcon(status: string, t: (key: ServerAppKey) => string) {
  if (status === 'preparing')
    return (
      <Flame
        size={18}
        className="text-rd-blue-text"
        aria-label={t('statusPreparing')}
      />
    );
  if (status === 'ready')
    return (
      <Bell
        size={18}
        className="text-rd-amber"
        aria-label={t('statusReady')}
      />
    );
  if (status === 'served')
    return (
      <CheckCircle2
        size={18}
        className="text-rd-green-text"
        aria-label={t('statusServed')}
      />
    );
  return (
    <Circle
      size={18}
      className="text-muted-foreground"
      aria-label={t('statusWaiting')}
    />
  );
}

/** The table's ticket: what the kitchen already has, then the new items not sent yet. */
export function ServerTicketPanel({
  currentOrder,
  draft,
  sending,
  canMove,
  onMove,
  customer,
  orderNotes,
  onOrderNotesChange,
  onRemoveLine,
  onChangeQty,
  onEditLine,
  formatPrice,
}: ServerTicketPanelProps) {
  const t = useTranslations('serverApp');
  const tPos = useTranslations('pos');
  const tCommon = useTranslations('common');
  const tTables = useTranslations('tables');
  const { openLineId, openLine } = useOpenCheckLine(draft);
  const heading = 'mb-1 text-sm font-semibold uppercase tracking-wide text-muted-foreground';

  return (
    <>
      <div className="flex min-h-12 items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{t('currentTicket')}</h2>
        {canMove && (
          <button
            type="button"
            disabled={sending}
            onClick={onMove}
            className="touch-target gap-1.5 rounded-xl border border-border px-3 text-base font-medium text-rd-blue-text active:bg-accent disabled:opacity-50"
          >
            <ArrowRightLeft size={18} />
            {tTables('moveTable')}
          </button>
        )}
      </div>

      {currentOrder?.items && currentOrder.items.length > 0 && (
        <div className="mt-2 border-t border-border pt-2">
          <p className={heading}>{t('kitchen')}</p>
          <ul className="space-y-1.5 text-base">
            {currentOrder.items.map((item) => (
              <li key={item.id} className="flex items-start gap-2">
                <span className="mt-1 shrink-0">{itemStatusIcon(item.status, t)}</span>
                <span className="min-w-0 flex-1 break-words text-muted-foreground">
                  <Ltr>{item.quantity}</Ltr> x{' '}
                  {formatItemHeading(item.product_name, item.variant_selection)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-2 border-t border-border pt-2">
        <p className={heading}>{t('newItems')}</p>
        {draft.length === 0 ? (
          <p className="py-6 text-center text-base text-muted-foreground">{t('emptyDraft')}</p>
        ) : (
          <div className="space-y-1">
            {draft.map((line) => {
              const open = line.id === openLineId;
              const unit =
                Number(line.variant?.price ?? line.product.price) +
                line.addons.reduce((sum, a) => sum + Number(a.price) * (a.quantity || 1), 0);
              return (
                <div
                  key={line.id}
                  ref={open ? keepOpenLineVisible : undefined}
                  className={cn('rounded-xl', open && 'bg-selected-row')}
                >
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => openLine(line.id)}
                    className="flex min-h-12 w-full items-start gap-2 rounded-xl px-2 py-2.5 text-start text-base touch-manipulation active:bg-accent"
                  >
                    <span className="min-w-7 shrink-0 font-bold tabular-nums text-rd-blue-text">
                      <Ltr>{line.quantity}×</Ltr>
                    </span>
                    <span className="min-w-0 flex-1 break-words">
                      <span className="block font-semibold leading-snug">
                        {line.variant
                          ? `${line.product.name} (${line.variant.name})`
                          : line.product.name}
                      </span>
                      {line.addons.map((addon) => (
                        <span
                          key={addon.id}
                          className="block text-sm leading-snug text-muted-foreground"
                        >
                          + {addon.name}
                          {(addon.quantity || 1) > 1 ? ` ×${addon.quantity}` : ''}
                        </span>
                      ))}
                      {line.special_instructions && (
                        <span className="block text-sm italic leading-snug text-rd-amber">
                          {line.special_instructions}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums">
                      <Ltr>{formatPrice(unit * line.quantity)}</Ltr>
                    </span>
                  </button>
                  {open && (
                    <div className="flex items-center gap-1 px-2 pb-2">
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => onRemoveLine(line.id)}
                        aria-label={tCommon('removeItem')}
                        className="touch-target rounded-xl text-rd-red-text active:bg-rd-red-tint disabled:opacity-50"
                      >
                        <Trash2 size={20} />
                      </button>
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => onEditLine(line)}
                        className="touch-target gap-1.5 rounded-xl px-3 text-base font-medium active:bg-accent disabled:opacity-50"
                      >
                        <SquarePen size={18} />
                        {tCommon('edit')}
                      </button>
                      <div className="ms-auto inline-flex items-center rounded-full border border-input bg-card">
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => onChangeQty(line.id, -1)}
                          aria-label={tPos('remove')}
                          className={STEP_CLASS}
                        >
                          <Minus size={20} />
                        </button>
                        <span className="min-w-7 text-center text-lg font-bold tabular-nums">
                          <Ltr>{line.quantity}</Ltr>
                        </span>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => onChangeQty(line.id, 1)}
                          aria-label={tPos('addItems')}
                          className={STEP_CLASS}
                        >
                          <Plus size={20} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {draft.length > 0 && (
        <div className="mt-3">
          <textarea
            value={orderNotes}
            disabled={sending}
            onChange={(event) => onOrderNotesChange(event.target.value)}
            placeholder={tPos('orderNotesPlaceholder')}
            rows={2}
            maxLength={200}
            className="w-full resize-none rounded-xl border border-input bg-background px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-rd-blue-text focus:outline-none disabled:opacity-50"
          />
          {orderNotes.length > 150 && (
            <p className="mt-0.5 text-end text-sm text-muted-foreground">
              <Ltr>{orderNotes.length}/200</Ltr>
            </p>
          )}
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <input
          value={customer.phone}
          disabled={sending}
          onChange={(event) => customer.onPhoneChange(event.target.value)}
          type="tel"
          dir="ltr"
          placeholder={t('phonePlaceholder')}
          className={cn(INPUT_CLASS, 'bg-background')}
        />
        <input
          value={customer.name}
          disabled={sending}
          onChange={
            customer.matched ? undefined : (event) => customer.onNameChange(event.target.value)
          }
          readOnly={customer.matched}
          placeholder={customer.matched ? '' : t('customerNamePlaceholder')}
          className={cn(INPUT_CLASS, customer.matched ? 'bg-muted' : 'bg-background')}
        />
      </div>
      {customer.searched && (
        <p
          className={cn(
            'mt-1 text-sm font-medium',
            customer.matched ? 'text-rd-green-text' : 'text-rd-red-text',
          )}
        >
          {customer.matched ? tPos('customerFound') : tPos('newCustomerEnterName')}
        </p>
      )}
    </>
  );
}
