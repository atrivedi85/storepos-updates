'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, Clock, StickyNote } from 'lucide-react';
import { useTranslations } from 'use-intl';
import KdsDriveThroughBadge from './KdsDriveThroughBadge';
import KdsPartnerBadge from './KdsPartnerBadge';
import { ElapsedTime } from '@/components/kds/ElapsedTime';
import { Ltr } from '@/components/layout/Ltr';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ORDER_TYPE_BADGE_STYLES,
  STATUS_CONFIG,
  STATUS_ORDER,
  normalizeKitchenStatus,
  type KdsOrder,
  type KdsOrderItem,
  type KitchenStatus,
} from '@/hooks/useKdsConnection';
import { kdsAgeStage, useKdsAgeStore, type KdsAgeStage } from '@/lib/kds-age';
import { ORDER_TYPE_LABEL_KEYS, type OrderType } from '@/lib/order-types';
import { formatItemHeading } from '@/lib/printer/item-heading';
import { cn, parseDbTimestamp } from '@/lib/utils';

const AGE_CHECK_MS = 5000;

const AGE_SURFACE: Record<KdsAgeStage, string> = {
  fresh: 'bg-card ring-border',
  warn: 'bg-rd-age-warn ring-rd-amber',
  late: 'bg-rd-age-late ring-rd-red-text',
};

const AGE_CLOCK: Record<KdsAgeStage, string> = {
  fresh: 'bg-secondary text-foreground',
  warn: 'bg-rd-amber text-rd-amber-ink',
  late: 'bg-rd-red text-white',
};

/** Food that has been handed over (or voided) is no longer waiting for anybody. */
function isWaiting(status: KitchenStatus): boolean {
  return status !== 'served' && status !== 'voided';
}

function useTicketAge(createdAt: string, status: KitchenStatus): KdsAgeStage {
  const limits = useKdsAgeStore((s) => s.limits);
  const [now, setNow] = useState(() => Date.now());
  const waiting = isWaiting(status);
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => setNow(Date.now()), AGE_CHECK_MS);
    return () => clearInterval(id);
  }, [waiting]);
  return waiting ? kdsAgeStage(parseDbTimestamp(createdAt).getTime(), now, limits) : 'fresh';
}

/** Matches "allergy" and its close relatives in the languages the app ships (alergia, allergie…). */
export function mentionsAllergy(note: string): boolean {
  return /all?erg|حساسية|एलर्जी|过敏|過敏|アレルギー|аллерг/i.test(note);
}

/** A kitchen note. Allergy notes get a solid amber band so nobody can read past them. */
export function KdsNote({ note, className }: { note: string; className?: string }) {
  const allergy = mentionsAllergy(note);
  const Icon = allergy ? AlertTriangle : StickyNote;
  return (
    <p
      data-testid={allergy ? 'kds-allergy-note' : 'kds-note'}
      className={cn(
        'flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-[17px] leading-snug break-words',
        allergy
          ? 'bg-rd-amber font-bold text-rd-amber-ink'
          : 'border border-rd-amber/60 bg-rd-amber-tint font-semibold text-rd-amber',
        className,
      )}
    >
      <Icon size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span className="min-w-0 flex-1">{note}</span>
    </p>
  );
}

/** One item on a ticket: quantity first, then the name in full, its modifiers and its note. */
export function KdsItemLine({ item, onOpen }: { item: KdsOrderItem; onOpen: () => void }) {
  const status = normalizeKitchenStatus(item.status);
  const voided = status === 'voided';
  return (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className="min-h-12 w-full px-1.5 py-2 text-start touch-manipulation hover:bg-white/5 active:bg-white/10"
    >
      <div className="flex items-start gap-2 text-xl leading-snug">
        <span
          className={cn(
            'min-w-8 shrink-0 font-bold tabular-nums',
            voided ? 'text-muted-foreground' : 'text-foreground',
          )}
        >
          {item.quantity}×
        </span>
        <span
          className={cn(
            'min-w-0 flex-1 break-words font-semibold',
            voided ? 'text-muted-foreground line-through' : 'text-foreground',
          )}
        >
          {formatItemHeading(item.product_name, item.variant_selection)}
        </span>
      </div>
      {item.addons && item.addons.length > 0 && (
        <ul className="ms-10 mt-0.5 space-y-0.5 text-[17px] font-medium leading-snug text-rd-blue-text">
          {item.addons.map((addon, i) => (
            <li key={`${addon.id ?? addon.name}-${i}`}>
              + {addon.name}
              {(addon.quantity || 1) > 1 ? ` ×${addon.quantity}` : ''}
            </li>
          ))}
        </ul>
      )}
      {item.special_instructions && (
        <KdsNote note={item.special_instructions} className="ms-10 mt-1.5" />
      )}
    </button>
  );
}

export interface KdsTicketProps {
  order: KdsOrder;
  status: KitchenStatus;
  items: KdsOrderItem[];
  onItemOpen: (item: KdsOrderItem) => void;
  /** Moves every item on this ticket to the next stage in one tap. */
  onBump?: (next: KitchenStatus) => void;
  busy?: boolean;
  children?: ReactNode;
}

/** A kitchen ticket: big table or order number, minutes waiting, items, notes and one bump button.
 * The whole card turns amber and then red as the order waits. */
export function KdsTicket({ order, status, items, onItemOpen, onBump, busy }: KdsTicketProps) {
  const t = useTranslations('kds');
  const tOrders = useTranslations('orders');
  const stage = useTicketAge(order.created_at, status);
  const next =
    status === 'voided' ? null : (STATUS_ORDER[STATUS_ORDER.indexOf(status) + 1] ?? null);
  const tableName = order.table?.name;
  const typeKey = ORDER_TYPE_LABEL_KEYS[order.type as OrderType];

  return (
    <div
      data-testid="kds-ticket"
      data-age={stage}
      className={cn(
        'flex flex-col rounded-xl border-t-[6px] p-3 ring-1 transition-colors',
        STATUS_CONFIG[status].border,
        AGE_SURFACE[stage],
      )}
    >
      <div className="mb-1.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          {tableName && (
            <p className="text-[26px] font-extrabold leading-tight tracking-tight text-foreground break-words">
              {t('tableLabel', { name: tableName })}
            </p>
          )}
          {!tableName && (
            <Ltr
              as="span"
              className="block font-extrabold tracking-tight text-[22px] leading-tight text-foreground break-words"
            >
              #{order.order_number}
            </Ltr>
          )}
        </div>
        <span
          data-testid="kds-ticket-clock"
          className={cn(
            'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-lg font-bold tabular-nums',
            AGE_CLOCK[stage],
          )}
        >
          {stage === 'late' ? (
            <AlertTriangle size={18} aria-hidden="true" />
          ) : (
            <Clock size={16} aria-hidden="true" />
          )}
          <Ltr>
            <ElapsedTime dateStr={order.created_at} />
          </Ltr>
        </span>
      </div>

      <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {tableName && (
          <Ltr
            as="span"
            className="font-extrabold tracking-tight text-[15px] leading-snug text-muted-foreground"
          >
            #{order.order_number}
          </Ltr>
        )}
        <Badge
          variant="outline"
          className={cn(
            'px-2.5 text-[15px] font-semibold',
            ORDER_TYPE_BADGE_STYLES[order.type] || 'bg-muted text-foreground',
          )}
        >
          {typeKey ? tOrders(typeKey) : order.type}
        </Badge>
        <KdsDriveThroughBadge info={order.drive_through} />
        <KdsPartnerBadge info={order.partner} />
      </div>

      {order.special_instructions && (
        <KdsNote note={order.special_instructions} className="mb-1.5" />
      )}

      <div className="-mx-1 divide-y divide-white/10">
        {items.map((item) => (
          <KdsItemLine key={item.id} item={item} onOpen={() => onItemOpen(item)} />
        ))}
      </div>

      {next && onBump && (
        <Button
          type="button"
          data-testid="kds-bump"
          variant={next === 'ready' ? 'success' : 'default'}
          size="2xl"
          disabled={busy}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onBump(next);
          }}
          className="mt-2 w-full whitespace-normal px-3 leading-tight"
        >
          {t('markAs', { status: t(STATUS_CONFIG[next].labelKey) })}
        </Button>
      )}
    </div>
  );
}
