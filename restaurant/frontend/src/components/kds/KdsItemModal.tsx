'use client';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useTranslations } from 'use-intl';
import {
  STATUS_CONFIG,
  STATUS_ORDER,
  normalizeKitchenStatus,
  type KitchenStatus,
  type KdsOrderItem,
} from '@/hooks/useKdsConnection';
import { formatItemHeading } from '@/lib/printer/item-heading';
import { KdsNote } from '@/components/kds/KdsTicket';
import { Overlay } from '@/components/ui/overlay';

export interface KdsItemModalProps {
  item: KdsOrderItem;
  orderNumber: string;
  updating: boolean;
  onClose: () => void;
  onUpdateStatus: (itemId: number, status: KitchenStatus) => void;
}

export function KdsItemModal({
  item,
  orderNumber,
  updating,
  onClose,
  onUpdateStatus,
}: KdsItemModalProps) {
  const t = useTranslations('kds');
  const tCommon = useTranslations('common');
  const statusLabel = (s: KitchenStatus) => t(STATUS_CONFIG[normalizeKitchenStatus(s)].labelKey);
  const currentStatus = normalizeKitchenStatus(item.status);
  // 'voided' status is locked and excluded from sequential status transitions.
  const isVoided = currentStatus === 'voided';
  const currentIdx = isVoided
    ? -1
    : STATUS_ORDER.indexOf(currentStatus as Exclude<KitchenStatus, 'voided'>);
  const next = !isVoided ? (STATUS_ORDER[currentIdx + 1] ?? null) : null;
  const prev = !isVoided ? (STATUS_ORDER[currentIdx - 1] ?? null) : null;

  return (
    <Overlay
      onEscape={updating ? undefined : onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={updating ? undefined : onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="kds-item-modal-title"
    >
      <div
        className="bg-popover rounded-2xl border border-border w-full max-w-md p-5 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-sm text-muted-foreground font-medium mb-1">
              {t('modalOrderNumber', { orderNumber })}
            </p>
            <h2
              id="kds-item-modal-title"
              className={`text-2xl font-bold leading-tight ${isVoided ? 'text-muted-foreground line-through' : 'text-foreground'}`}
            >
              {formatItemHeading(item.product_name, item.variant_selection)}
            </h2>
            <div className="flex items-center gap-2 mt-1.5">
              <span className={`text-sm font-bold ${STATUS_CONFIG[currentStatus].text}`}>
                {item.quantity}×
              </span>
              <span
                className={`inline-flex items-center gap-1 text-sm font-medium px-2 py-0.5 rounded-full ${STATUS_CONFIG[currentStatus].bg} ${STATUS_CONFIG[currentStatus].text}`}
              >
                <div className={`w-1.5 h-1.5 rounded-full ${STATUS_CONFIG[currentStatus].color}`} />
                {statusLabel(currentStatus)}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={updating}
            className="touch-target rounded-full bg-secondary text-muted-foreground hover:bg-muted/80 hover:text-foreground shrink-0"
            aria-label={tCommon('close')}
          >
            <X size={22} />
          </button>
        </div>

        {item.addons && item.addons.length > 0 && (
          <div className="bg-blue-50 dark:bg-blue-950/60 border-s-4 border-blue-500 rounded-e-xl p-3">
            <p className="text-sm font-semibold text-blue-900 dark:text-blue-200 mb-1.5 uppercase tracking-wide">
              {t('addonsLabel')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {item.addons.map((addon, i) => (
                <span
                  key={`${addon.id ?? addon.name}-${i}`}
                  className="text-sm bg-blue-100/90 text-blue-900 dark:bg-blue-900/60 dark:text-blue-200 px-2.5 py-1 rounded-lg font-medium"
                >
                  + {addon.name}
                  {(addon.quantity || 1) > 1 ? ` ×${addon.quantity}` : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {item.special_instructions && (
          <KdsNote note={item.special_instructions} className="text-lg" />
        )}

        {!isVoided && (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {STATUS_ORDER.map((s, i) => {
              const isCurrent = currentStatus === s;
              const isPast = currentIdx > i;
              return (
                <div key={s} className="flex items-center gap-1.5">
                  <div
                    className={`flex items-center gap-1 text-sm px-2 py-1 rounded-full ${
                      isCurrent
                        ? `${STATUS_CONFIG[s].bg} ${STATUS_CONFIG[s].text} shadow-xs ring-1 ring-border/60 font-semibold`
                        : isPast
                          ? 'bg-muted text-muted-foreground line-through font-medium'
                          : 'bg-muted text-muted-foreground font-medium'
                    }`}
                  >
                    {statusLabel(s)}
                  </div>
                  {i < STATUS_ORDER.length - 1 && (
                    <ChevronRight
                      size={12}
                      className="text-muted-foreground shrink-0 rtl-flip"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-col gap-3">
          {isVoided ? (
            <div className="text-center py-4 text-red-700 dark:text-red-300 text-base font-medium">
              {t('itemVoidedLocked')}
            </div>
          ) : (
            <>
              {next && (
                <button
                  onClick={() => onUpdateStatus(item.id, next)}
                  disabled={updating}
                  className={`min-h-16 w-full rounded-xl px-4 text-xl font-bold text-white transition-colors disabled:opacity-50 ${STATUS_CONFIG[next].color} hover:brightness-90`}
                >
                  {updating ? t('updating') : t('markAs', { status: statusLabel(next) })}
                </button>
              )}
              {prev && (
                <button
                  onClick={() => onUpdateStatus(item.id, prev)}
                  disabled={updating}
                  className="min-h-14 w-full rounded-xl text-foreground text-base font-semibold border border-input bg-secondary hover:bg-accent transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <ChevronLeft size={18} className="rtl-flip" />
                  {t('backTo', { status: statusLabel(prev) })}
                </button>
              )}
              {!next && (
                <div className="text-center py-4 text-muted-foreground text-base font-medium">
                  {t('deliveredDone')}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Overlay>
  );
}
