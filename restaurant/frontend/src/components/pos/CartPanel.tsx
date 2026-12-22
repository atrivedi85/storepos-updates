'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ShoppingCart,
  Globe,
  Plus,
  Minus,
  Trash2,
  Pause,
  MapPin,
  SquarePen,
  Tag,
  Users,
  StickyNote,
  CalendarClock,
  CreditCard,
  ChevronRight,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import api from '@/lib/api';
import DriveThroughPanel from './DriveThroughPanel';
import {
  ORDER_TYPES,
  makeTypeFilter,
  orderTypeIcons,
  supportsSendToPayment,
  useDriveThroughConfig,
  type OrderType,
} from '@/lib/pos-order-types';
import type { CustomPaymentMethod } from '@/lib/payment-methods';
import { useCartStore } from '@/store/cart';
import { useHeldOrdersStore } from '@/store/held-orders';
import { useAuthStore } from '@/store/auth';
import { isPrepaidBilling, usePosSettingsStore } from '@/store/pos-settings';
import { useTranslations } from 'use-intl';
import toast from 'react-hot-toast';
import type { Table, Order, OrderItem, CartItem } from '@/lib/types';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import { cartLineUnitPrice, cartVariantUnitPrice } from '@/lib/cart-price';
import { tenantCan } from '@/lib/permissions';
import { CartItemQuantityControl } from '@/components/pos/CartItemQuantityControl';
import { CartPriceOverrideModal } from '@/components/pos/CartPriceOverrideModal';
import { OrderDetailsDrawer } from '@/components/pos/OrderDetailsDrawer';
import { CHECKOUT_PRIMARY_CTA_CLASS } from './checkout-ui';
import { calculateAppliedCharges } from '@/lib/charges';
import { chargesForOrderType, useChargesStore } from '@/store/charges';
import { getCurrencyFractionDigits } from '@countries';
import { isTerminalItemStatus } from '../../../../shared/order-item-status';
import { formatScheduledInstantForDisplay, parseScheduledForInput } from '@/lib/scheduled-time';
import { addonStockCeiling } from '@/lib/addon-inventory';

interface Props {
  tables: Table[];
  currency: string;
  submitting: boolean;
  onPlaceOrder: () => void;
  onSendToPayment?: () => void;
  onOpenPaymentQueue?: () => void;
  counterRole?: 'ordering' | 'payment' | 'combined' | null;
  multiCounterEnabled?: boolean;
  scheduledOrdersEnabled?: boolean;
  onEditItem?: (item: CartItem) => void;
  onModalOpenChange?: (open: boolean) => void;
  variant?: 'sidebar' | 'drawer';
  existingOrder?: Order | null;
  storeTimezone?: string;
  onCancelExistingOrderMode?: () => void;
  /** Table-first POS fixes the order type before the menu opens, so the type tabs are hidden. */
  hideOrderTypeTabs?: boolean;
}

const ORDER_TYPE_ICON_PX = 13;
const TRACK_GAP_UNITS = 0.5;
const FULL_MODE_PADDING_X_UNITS = 0.5;
const FULL_MODE_GAP_UNITS = 0.5;
const SUBPIXEL_FIT_GUARD_PX = 1;

export function resolveFullModeOrderTypeChromePx(
  fullModeButtonStyle: Pick<
    CSSStyleDeclaration,
    'paddingLeft' | 'paddingRight' | 'columnGap'
  > | null,
  trackStyle: Pick<CSSStyleDeclaration, 'columnGap'> | null,
  rootFontSizePx: number,
): number {
  if (fullModeButtonStyle) {
    const padLeft = Number.parseFloat(fullModeButtonStyle.paddingLeft);
    const padRight = Number.parseFloat(fullModeButtonStyle.paddingRight);
    const colGap = Number.parseFloat(fullModeButtonStyle.columnGap);
    if (Number.isFinite(padLeft) && Number.isFinite(padRight) && Number.isFinite(colGap)) {
      return padLeft + padRight + colGap + ORDER_TYPE_ICON_PX + SUBPIXEL_FIT_GUARD_PX;
    }
  }
  const safeRootFontSize =
    Number.isFinite(rootFontSizePx) && rootFontSizePx > 0 ? rootFontSizePx : 16;
  const parsedTrackGap = trackStyle ? Number.parseFloat(trackStyle.columnGap) : Number.NaN;
  const spacingUnitPx =
    Number.isFinite(parsedTrackGap) && parsedTrackGap > 0
      ? parsedTrackGap / TRACK_GAP_UNITS
      : safeRootFontSize * 0.25;
  const fullSpacingUnits = 2 * FULL_MODE_PADDING_X_UNITS + FULL_MODE_GAP_UNITS;
  return fullSpacingUnits * spacingUnitPx + ORDER_TYPE_ICON_PX + SUBPIXEL_FIT_GUARD_PX;
}

/** Line ids and quantities, used to notice which check line was just added or increased. */
function cartLineSnapshot(items: CartItem[]) {
  return {
    key: items.map((i) => `${i.id}:${i.quantity}`).join('|'),
    qty: new Map(items.map((i) => [i.id, i.quantity])),
  };
}

/** Ref callback: runs once when a line opens, so a just-added item is never below the fold. */
function keepOpenLineVisible(node: HTMLDivElement | null) {
  node?.scrollIntoView?.({ block: 'nearest' });
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export default function CartPanel({
  tables,
  submitting,
  onPlaceOrder,
  onSendToPayment,
  onOpenPaymentQueue,
  counterRole,
  multiCounterEnabled = false,
  scheduledOrdersEnabled = false,
  onEditItem,
  onModalOpenChange,
  variant = 'sidebar',
  existingOrder,
  storeTimezone,
  onCancelExistingOrderMode,
  hideOrderTypeTabs = false,
}: Props) {
  const cart = useCartStore();
  const heldOrders = useHeldOrdersStore();
  const { user, currentTenant } = useAuthStore();
  const canOverridePrice = tenantCan(currentTenant, 'orders.item.price_override');
  const [priceOverrideState, setPriceOverrideState] = useState<{
    userId: string | number | undefined;
    itemId: string;
  } | null>(null);
  const priceOverrideItemId =
    canOverridePrice && priceOverrideState && priceOverrideState.userId === user?.id
      ? priceOverrideState.itemId
      : null;
  const setPriceOverrideItemId = (itemId: string | null) =>
    setPriceOverrideState(itemId ? { userId: user?.id, itemId } : null);
  const priceOverrideTarget =
    canOverridePrice && priceOverrideItemId
      ? cart.items.find((i) => i.id === priceOverrideItemId)
      : undefined;
  const priceOverrideOpen = Boolean(priceOverrideTarget);
  const [detailsDrawerOpen, setDetailsDrawerOpen] = useState(false);
  const [orderNotesExpanded, setOrderNotesExpanded] = useState(false);
  const [activeLineId, setActiveLineId] = useState<string | null>(null);
  const [seenLines, setSeenLines] = useState(() => cartLineSnapshot(cart.items));
  const currentLines = cartLineSnapshot(cart.items);
  if (currentLines.key !== seenLines.key) {
    const touched = cart.items.findLast((i) => (seenLines.qty.get(i.id) ?? 0) < i.quantity);
    setSeenLines(currentLines);
    if (touched) setActiveLineId(touched.id);
  }
  const openLineId = cart.items.some((i) => i.id === activeLineId)
    ? activeLineId
    : (cart.items.at(-1)?.id ?? null);
  const effectiveDetailsDrawerOpen = detailsDrawerOpen && !existingOrder;
  useEffect(() => {
    onModalOpenChange?.(priceOverrideOpen || effectiveDetailsDrawerOpen);
    return () => onModalOpenChange?.(false);
  }, [priceOverrideOpen, effectiveDetailsDrawerOpen, onModalOpenChange]);
  const billingType = usePosSettingsStore((s) => s.billingType);
  const serviceModel = usePosSettingsStore((s) => s.serviceModel);
  const t = useTranslations('pos');
  const tCommon = useTranslations('common');
  const tOrders = useTranslations('orders');
  const tPrintKot = useTranslations('print.kot');
  const isRestaurant = (currentTenant?.business_type ?? 'restaurant') === 'restaurant';
  const orderTypeTrackRef = useRef<HTMLDivElement | null>(null);
  const orderTypeLabelRefs = useRef<Partial<Record<OrderType, HTMLSpanElement | null>>>({});
  const [isOrderTypeCompact, setIsOrderTypeCompact] = useState(false);
  const [truncatedOrderTypes, setTruncatedOrderTypes] = useState<
    Partial<Record<OrderType, boolean>>
  >({});
  const dtConfig = useDriveThroughConfig();
  const typeShown = makeTypeFilter(isRestaurant, dtConfig.enabled);
  const orderTypeLabels: Record<OrderType, string> = {
    dine_in: t('orderTypeDineIn'),
    takeaway: t('orderTypeTakeaway'),
    delivery: t('orderTypeDelivery'),
    online: t('orderTypeOnline'),
    drive_through: t('orderTypeDriveThrough'),
  };

  const addonMinusBlocked = (
    item: CartItem,
    group: NonNullable<CartItem['product']['addon_groups']>[number],
  ) => {
    const requiredMin = group.is_required
      ? Math.max(1, group.min_selection || 1)
      : group.min_selection || 0;
    const groupTotal = item.addons
      .filter((entry) => entry.addon_group_id === group.id)
      .reduce((sum, entry) => sum + (entry.quantity || 1), 0);
    return groupTotal - 1 < requiredMin;
  };

  const stepCartAddon = (item: CartItem, addonId: string, delta: 1 | -1) => {
    const addon = item.addons.find((entry) => entry.id === addonId);
    if (!addon) return;
    const group = item.product.addon_groups?.find((entry) => entry.id === addon.addon_group_id);
    if (!group?.allow_multiple_quantities) return;
    const current = addon.quantity || 1;
    const next = current + delta;
    if (delta < 0 && addonMinusBlocked(item, group)) return;
    if (next <= 0) {
      cart.updateItemDetails(
        item.id,
        item.quantity,
        item.addons.filter((entry) => entry.id !== addonId),
        item.special_instructions,
        item.variant,
      );
      return;
    }
    const groupTotal = item.addons
      .filter((entry) => entry.addon_group_id === group.id)
      .reduce((sum, entry) => sum + (entry.quantity || 1), 0);
    const stock = addonStockCeiling(addon);
    if (
      delta > 0 &&
      ((group.max_selection && groupTotal >= group.max_selection) ||
        (addon.max_quantity != null && current >= addon.max_quantity) ||
        (stock != null && next * item.quantity > stock))
    ) {
      return;
    }
    cart.updateItemDetails(
      item.id,
      item.quantity,
      item.addons.map((entry) => (entry.id === addonId ? { ...entry, quantity: next } : entry)),
      item.special_instructions,
      item.variant,
    );
  };
  const visibleOrderTypes = ORDER_TYPES.filter(typeShown);
  const orderTypeMeasureKey = `${isRestaurant ? '1' : '0'}:${visibleOrderTypes.map((type) => orderTypeLabels[type]).join('|')}`;

  useIsomorphicLayoutEffect(() => {
    const track = orderTypeTrackRef.current;
    if (!track) return;

    const measure = () => {
      const currentTrack = orderTypeTrackRef.current;
      if (!currentTrack || currentTrack.clientWidth <= 0) return;

      const style = window.getComputedStyle(currentTrack);
      const inlinePadding =
        (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      const rootFontSize =
        typeof document !== 'undefined'
          ? Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16
          : 16;
      const parsedGap = Number.parseFloat(style.columnGap);
      const gap = Number.isFinite(parsedGap) ? parsedGap : 0.125 * rootFontSize;
      const availableWidth = currentTrack.clientWidth - inlinePadding;
      if (availableWidth <= 0) return;

      const types = ORDER_TYPES.filter(typeShown);
      const sampleFullModeButton = !isOrderTypeCompact
        ? (orderTypeLabelRefs.current[types[0]]?.parentElement ?? null)
        : null;
      const fullModeSegmentChromePx = resolveFullModeOrderTypeChromePx(
        sampleFullModeButton ? window.getComputedStyle(sampleFullModeButton) : null,
        style,
        rootFontSize,
      );

      let requiredFullWidth = Math.max(0, types.length - 1) * gap;
      for (const type of types) {
        const span = orderTypeLabelRefs.current[type];
        let labelWidth = span?.scrollWidth ?? 0;
        if (span && typeof document.createRange === 'function') {
          const range = document.createRange();
          range.selectNodeContents(span);
          labelWidth = Math.max(labelWidth, range.getBoundingClientRect().width);
        }
        requiredFullWidth += fullModeSegmentChromePx + Math.ceil(labelWidth);
      }

      const nextCompact = requiredFullWidth > availableWidth;
      setIsOrderTypeCompact((prev) => (prev === nextCompact ? prev : nextCompact));

      const nextTruncated: Partial<Record<OrderType, boolean>> = {};
      for (const type of types) {
        const span = orderTypeLabelRefs.current[type];
        if (
          span &&
          !span.classList.contains('sr-only') &&
          span.scrollWidth > span.clientWidth + 1
        ) {
          nextTruncated[type] = true;
        }
      }
      setTruncatedOrderTypes((prev) => {
        const unchanged = ORDER_TYPES.every(
          (type) => Boolean(prev[type]) === Boolean(nextTruncated[type]),
        );
        return unchanged ? prev : nextTruncated;
      });
    };

    measure();

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => measure());
      observer.observe(track);
      for (const type of ORDER_TYPES) {
        const span = orderTypeLabelRefs.current[type];
        if (span) observer.observe(span);
      }
    }

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [isRestaurant, orderTypeMeasureKey, cart.orderType, isOrderTypeCompact]);
  const fmt = useFormatCurrency();
  const effectiveTimezone = storeTimezone || currentTenant?.timezone || 'UTC';
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(interval);
  }, []);
  const canScheduleCart =
    Boolean(scheduledOrdersEnabled) &&
    !existingOrder &&
    (cart.orderType === 'takeaway' || cart.orderType === 'delivery');
  const scheduleValidation =
    canScheduleCart && cart.scheduledFor.trim().length > 0
      ? parseScheduledForInput({
          input: cart.scheduledFor,
          timezone: effectiveTimezone,
          nowMs,
        })
      : null;
  const scheduleErrorMessage =
    scheduleValidation && !scheduleValidation.ok
      ? scheduleValidation.code === 'PAST_SCHEDULED_TIME'
        ? t('scheduledPastTimeError', { timezone: effectiveTimezone })
        : scheduleValidation.code === 'DST_NONEXISTENT_TIME'
          ? t('scheduledDstSkippedError', { timezone: effectiveTimezone })
          : scheduleValidation.code === 'DST_AMBIGUOUS_TIME'
            ? t('scheduledDstAmbiguousError', { timezone: effectiveTimezone })
            : t('scheduledInvalidTimeError', { timezone: effectiveTimezone })
      : null;
  const canHold =
    isRestaurant &&
    cart.orderType === 'dine_in' &&
    cart.tableId &&
    cart.items.length > 0 &&
    !isPrepaidBilling(billingType, serviceModel, cart.orderType);

  const isDeliveryOrder = cart.orderType === 'delivery';
  const [customPaymentMethods, setCustomPaymentMethods] = useState<CustomPaymentMethod[]>([]);
  useEffect(() => {
    if (!isDeliveryOrder || existingOrder) return;
    api
      .get('/payment-methods')
      .then((res) => setCustomPaymentMethods(res.data.payment_methods || []))
      .catch(() => setCustomPaymentMethods([]));
  }, [isDeliveryOrder, existingOrder]);

  const charges = useChargesStore((s) => s.charges);
  const loadCharges = useChargesStore((s) => s.load);
  useEffect(() => {
    void loadCharges();
  }, [loadCharges]);

  // Preview only: the backend recomputes and persists the authoritative amounts.
  const applicableCharges = chargesForOrderType(charges, cart.orderType);
  const appliedCharges = calculateAppliedCharges({
    definitions: applicableCharges,
    orderType: cart.orderType,
    subtotal: cart.subtotal(),
    discountAmount: 0,
    waivedIds: cart.waivedChargeIds,
    optedInIds: cart.optedInChargeIds,
    currencyDecimals: getCurrencyFractionDigits(currentTenant?.currency || ''),
  });
  const chargeTotal = appliedCharges.reduce(
    (sum, charge) => sum + (charge.waived ? 0 : charge.amount),
    0,
  );
  // A charge the merchant left off by default is never applied until the cashier
  // adds it, so it has to be listed here or there is no way to add it.
  const addableCharges = applicableCharges.filter(
    (charge) => !charge.is_default_active && !cart.optedInChargeIds.has(charge.id),
  );

  const handleHold = async () => {
    if (!cart.tableId) {
      toast.error(t('selectTableFirst'));
      return;
    }
    if (cart.items.length === 0) {
      toast.error(t('cartEmpty'));
      return;
    }
    const tableName = tables.find((t) => t.id === cart.tableId)?.name || cart.tableId;
    try {
      await heldOrders.holdOrder(
        cart.tableId,
        cart.items,
        cart.customerId,
        cart.guestCount,
        cart.orderNotes,
        [...cart.waivedChargeIds],
        [...cart.optedInChargeIds],
      );
      cart.clearCart();
      toast.success(t('orderHeldFor', { table: tableName }));
    } catch {
      toast.error(t('holdOrderFailed'));
    }
  };

  const isDrawer = variant === 'drawer';

  const expectedPaymentSummaryLabel =
    cart.expectedPaymentMethodId !== null
      ? customPaymentMethods.find((m) => m.id === cart.expectedPaymentMethodId)?.name ||
        cart.expectedPaymentMethod ||
        tCommon('unknown')
      : cart.expectedPaymentMethod === 'pending'
        ? tOrders('pending')
        : cart.expectedPaymentMethod === 'cash'
          ? t('methodCash')
          : cart.expectedPaymentMethod === 'card'
            ? t('methodCard')
            : tCommon('unknown');

  const orderNotesShortLabel =
    t('orderNotesPlaceholder')
      .replace(/\s*\([^)]*\)\s*$/, '')
      .trim() || t('orderNotesPlaceholder');

  return (
    <div
      data-testid="cart-shell"
      data-tour="pos-cart"
      className={
        isDrawer
          ? 'flex flex-col w-full'
          : 'pos-cart-shell w-full h-full bg-card rounded-2xl border border-border flex flex-col overflow-hidden'
      }
    >
      {/* Order Type + Compact OrderDetailsSummary */}
      <div className="px-3 py-2 border-b border-border space-y-2">
        {existingOrder &&
          existingOrder.release_status &&
          existingOrder.release_status !== 'released' && (
            <div
              data-testid="cart-scheduled-existing-banner"
              className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 text-sm text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <CalendarClock size={16} className="shrink-0" />
                <span className="truncate font-medium">
                  {t('scheduledAddingToBanner', {
                    number: existingOrder.order_number,
                    time: existingOrder.scheduled_for
                      ? formatScheduledInstantForDisplay(
                          existingOrder.scheduled_for,
                          effectiveTimezone,
                        )
                      : '',
                  })}
                </span>
              </span>
              {onCancelExistingOrderMode && (
                <button
                  type="button"
                  onClick={onCancelExistingOrderMode}
                  aria-label={t('close')}
                  className="rounded p-0.5 hover:bg-blue-100 dark:hover:bg-blue-900/50 shrink-0"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          )}

        {!hideOrderTypeTabs && (
          <TooltipProvider delayDuration={150}>
            <div
              ref={orderTypeTrackRef}
              role="group"
              aria-label={tPrintKot('type')}
              data-testid="pos-order-type-tabs"
              data-tour="pos-order-types"
              data-compact={isOrderTypeCompact ? 'true' : 'false'}
              className="flex h-12 w-full min-w-0 items-center gap-0.5 rounded-xl bg-background p-1"
            >
              {visibleOrderTypes.map((type) => {
                const Icon = orderTypeIcons[type];
                const label = orderTypeLabels[type];
                const isSelected = cart.orderType === type;
                const isCompactIconOnly = isOrderTypeCompact && !isSelected;
                const isLabelTruncated = !isCompactIconOnly && Boolean(truncatedOrderTypes[type]);
                const showTooltip = isCompactIconOnly || isLabelTruncated;
                return (
                  <Tooltip key={type} open={showTooltip ? undefined : false}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        disabled={Boolean(existingOrder && existingOrder.type !== type)}
                        onClick={() => cart.setOrderType(type)}
                        className={`touch-target relative h-10 min-h-10 ${
                          isCompactIconOnly
                            ? 'flex-none min-w-8 px-2.5'
                            : isOrderTypeCompact
                              ? 'flex-1 min-w-0 gap-1.5 px-2'
                              : 'flex-auto min-w-0 gap-0.5 px-0.5'
                        } whitespace-nowrap rounded-lg text-sm font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed aria-pressed:forced-colors:outline-1 aria-pressed:forced-colors:outline-[Highlight] ${
                          isSelected
                            ? 'bg-brand text-white shadow-sm'
                            : 'text-muted-foreground hover:text-foreground active:bg-accent'
                        }`}
                      >
                        <Icon size={ORDER_TYPE_ICON_PX} aria-hidden="true" className="shrink-0" />
                        <span
                          ref={(node) => {
                            orderTypeLabelRefs.current[type] = node;
                          }}
                          className={isCompactIconOnly ? 'sr-only' : 'min-w-0 truncate'}
                        >
                          {label}
                        </span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent
                      side="bottom"
                      sideOffset={4}
                      aria-hidden="true"
                      hidden={!showTooltip}
                    >
                      {label}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          </TooltipProvider>
        )}

        {!existingOrder && cart.orderType === 'dine_in' && (
          <div
            data-testid="pos-order-details-summary"
            className="flex min-h-12 items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/50 px-2.5"
          >
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Users size={16} className="shrink-0" />
              <span className="font-medium text-foreground">{t('pax')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="inline-flex items-center rounded-full border border-input bg-secondary">
                <button
                  type="button"
                  aria-label={t('decreasePax')}
                  onClick={() => cart.setGuestCount(Math.max(1, cart.guestCount - 1))}
                  className="touch-target h-12 w-12 min-h-12 min-w-12 rounded-full text-foreground transition-colors hover:bg-accent active:bg-accent"
                >
                  <Minus size={18} />
                </button>
                <input
                  aria-label={t('pax')}
                  inputMode="numeric"
                  type="number"
                  min="1"
                  max="99"
                  value={cart.guestCount}
                  onChange={(e) =>
                    cart.setGuestCount(Math.min(99, Math.max(1, Number(e.target.value) || 1)))
                  }
                  className="w-8 text-center text-base font-bold tabular-nums border-0 outline-none bg-transparent"
                />
                <button
                  type="button"
                  aria-label={t('increasePax')}
                  onClick={() => cart.setGuestCount(Math.min(99, cart.guestCount + 1))}
                  className="touch-target h-12 w-12 min-h-12 min-w-12 rounded-full text-foreground transition-colors hover:bg-accent active:bg-accent"
                >
                  <Plus size={18} />
                </button>
              </div>
              <button
                type="button"
                data-testid="pos-order-details-edit-btn"
                onClick={() => setDetailsDrawerOpen(true)}
                className="touch-target -me-1 px-1 inline-flex items-center gap-0.5 text-sm font-medium text-brand hover:underline"
              >
                <span>{tCommon('edit')}</span>
                <ChevronRight size={16} className="rtl-flip" />
              </button>
            </div>
          </div>
        )}

        {!existingOrder && cart.orderType === 'takeaway' && scheduledOrdersEnabled && (
          <div data-testid="pos-schedule-section">
            <div
              data-testid="pos-order-details-summary"
              role="button"
              tabIndex={0}
              onClick={() => setDetailsDrawerOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setDetailsDrawerOpen(true);
                }
              }}
              className="flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/50 px-2.5 py-0.5 text-sm transition-colors hover:bg-muted"
            >
              <div className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
                <CalendarClock size={16} className="shrink-0 text-muted-foreground" />
                {scheduleErrorMessage ? (
                  <span
                    role="alert"
                    data-testid="pos-schedule-error"
                    className="truncate font-medium text-red-600 dark:text-red-400"
                  >
                    {scheduleErrorMessage}
                  </span>
                ) : cart.scheduledFor && scheduleValidation?.ok ? (
                  <span className="truncate font-medium text-brand">
                    {t('sendToKitchenAt')} ·{' '}
                    {formatScheduledInstantForDisplay(scheduleValidation.isoUtc, effectiveTimezone)}
                  </span>
                ) : (
                  <span className="truncate text-muted-foreground">
                    <span className="font-medium text-foreground">{t('sendToKitchenAt')}</span> ·{' '}
                    {t('sendImmediately')}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {cart.scheduledFor && (
                  <button
                    type="button"
                    data-testid="pos-schedule-clear-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      cart.setScheduledFor('');
                    }}
                    aria-label={t('sendImmediately')}
                    title={t('sendImmediately')}
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
                  >
                    <X size={18} />
                  </button>
                )}
                <button
                  type="button"
                  data-testid="pos-order-details-edit-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDetailsDrawerOpen(true);
                  }}
                  className="touch-target -me-1 shrink-0 gap-0.5 px-1 font-medium text-brand hover:underline"
                >
                  <span>{tCommon('edit')}</span>
                  <ChevronRight size={16} className="rtl-flip" />
                </button>
              </div>
            </div>
          </div>
        )}

        <DriveThroughPanel config={dtConfig} active={!existingOrder} />
        {!existingOrder && cart.orderType === 'delivery' && (
          <div data-testid={scheduledOrdersEnabled ? 'pos-schedule-section' : undefined}>
            <div
              data-testid="pos-order-details-summary"
              role="button"
              tabIndex={0}
              onClick={() => setDetailsDrawerOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setDetailsDrawerOpen(true);
                }
              }}
              className="flex min-h-12 cursor-pointer items-center justify-between gap-1.5 rounded-lg border border-border/60 bg-muted/50 px-2.5 py-0.5 text-sm transition-colors hover:bg-muted"
            >
              <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
                <span className="inline-flex min-w-0 flex-1 items-center gap-1 truncate">
                  <MapPin
                    size={16}
                    className={
                      cart.deliveryAddress.trim()
                        ? 'shrink-0 text-muted-foreground'
                        : 'shrink-0 text-amber-600 dark:text-amber-400'
                    }
                  />
                  {cart.deliveryAddress.trim() ? (
                    <span className="truncate font-medium text-foreground">
                      {cart.deliveryAddress}
                    </span>
                  ) : (
                    <span className="truncate rounded bg-amber-500/15 px-1 py-0.5 text-sm font-medium text-amber-700 dark:text-amber-300">
                      {t('deliveryAddress')}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-muted-foreground/60">·</span>
                <span className="max-w-16 shrink-0 truncate rounded border border-border/50 bg-background/80 px-1 py-0.5 text-sm text-muted-foreground">
                  {expectedPaymentSummaryLabel}
                </span>
                {scheduledOrdersEnabled && (
                  <>
                    <span className="shrink-0 text-muted-foreground/60">·</span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-sm">
                      <CalendarClock size={16} className="shrink-0 text-muted-foreground" />
                      <span className="sr-only">{t('sendToKitchenAt')}</span>
                      {scheduleErrorMessage ? (
                        <span
                          role="alert"
                          data-testid="pos-schedule-error"
                          className="max-w-20 truncate font-medium text-red-600 dark:text-red-400"
                        >
                          {scheduleErrorMessage}
                        </span>
                      ) : cart.scheduledFor && scheduleValidation?.ok ? (
                        <span className="max-w-20 truncate font-medium text-brand">
                          {formatScheduledInstantForDisplay(
                            scheduleValidation.isoUtc,
                            effectiveTimezone,
                          )}
                        </span>
                      ) : (
                        <span className="max-w-14 truncate text-muted-foreground">
                          {t('sendImmediately')}
                        </span>
                      )}
                    </span>
                  </>
                )}
                {cart.deliveryNote.trim().length > 0 && (
                  <StickyNote
                    size={16}
                    className="shrink-0 text-brand"
                    aria-label={cart.deliveryNote}
                  />
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {scheduledOrdersEnabled && cart.scheduledFor && (
                  <button
                    type="button"
                    data-testid="pos-schedule-clear-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      cart.setScheduledFor('');
                    }}
                    aria-label={t('sendImmediately')}
                    title={t('sendImmediately')}
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
                  >
                    <X size={18} />
                  </button>
                )}
                <button
                  type="button"
                  data-testid="pos-order-details-edit-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDetailsDrawerOpen(true);
                  }}
                  className="touch-target -me-1 shrink-0 gap-0.5 px-1 font-medium text-brand hover:underline"
                >
                  <span>{tCommon('edit')}</span>
                  <ChevronRight size={16} className="rtl-flip" />
                </button>
              </div>
            </div>
          </div>
        )}

        {!existingOrder && cart.orderType === 'online' && (
          <div
            data-testid="pos-order-details-summary"
            role="button"
            tabIndex={0}
            onClick={() => setDetailsDrawerOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setDetailsDrawerOpen(true);
              }
            }}
            className="flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/50 px-2.5 py-0.5 text-sm transition-colors hover:bg-muted"
          >
            <div className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
              <Globe size={16} className="shrink-0 text-muted-foreground" />
              {cart.onlinePlatform.trim() ? (
                <span className="truncate font-medium text-foreground">
                  {cart.onlinePlatform}
                  {cart.externalOrderId.trim() ? ` · #${cart.externalOrderId.trim()}` : ''}
                </span>
              ) : (
                <span className="truncate text-muted-foreground">
                  {t('onlinePlatformPlaceholder')}
                  {cart.externalOrderId.trim() ? ` · #${cart.externalOrderId.trim()}` : ''}
                </span>
              )}
            </div>
            <button
              type="button"
              data-testid="pos-order-details-edit-btn"
              onClick={(e) => {
                e.stopPropagation();
                setDetailsDrawerOpen(true);
              }}
              className="touch-target -me-1 shrink-0 gap-0.5 px-1 font-medium text-brand hover:underline"
            >
              <span>{tCommon('edit')}</span>
              <ChevronRight size={16} className="rtl-flip" />
            </button>
          </div>
        )}
      </div>

      {/* Cart Items */}
      {/* min-h-0 overrides the content-based automatic minimum size, so a long
          cart scrolls its rows instead of pushing the totals and checkout out. */}
      <div
        data-testid="cart-items-scroll"
        className={
          isDrawer
            ? 'overflow-y-auto px-3 py-2 max-h-[40vh]'
            : 'pos-cart-items flex-1 min-h-0 overflow-y-auto px-3 py-2'
        }
      >
        {/* Previously ordered items (add-items mode) */}
        {existingOrder &&
          existingOrder.items &&
          existingOrder.items.filter((i: OrderItem) => !isTerminalItemStatus(i.status)).length >
            0 && (
            <div className="mb-2.5 pb-2.5 border-b border-dashed border-border">
              <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">
                {t('alreadyOrdered')}
              </p>
              <div className="space-y-1">
                {existingOrder.items
                  .filter((i: OrderItem) => !isTerminalItemStatus(i.status))
                  .map((item: OrderItem) => (
                    <div key={item.id} className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">
                        {item.quantity}× {item.product_name}
                      </span>
                      <span className="text-sm text-muted-foreground tabular-nums">
                        {fmt(Number(item.total))}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}

        {cart.items.length === 0 ? (
          <div
            className={`flex flex-col items-center justify-center text-muted-foreground ${existingOrder ? 'py-4' : isDrawer ? 'py-8' : 'h-full'}`}
          >
            <ShoppingCart size={existingOrder ? 24 : 40} />
            <p className="mt-2 text-sm">{existingOrder ? t('addNewItemsAbove') : t('cartEmpty')}</p>
          </div>
        ) : (
          <div className="space-y-1">
            {cart.items.map((item) => {
              const onlineSelected =
                cart.orderType === 'online' && cart.onlinePlatform.trim().length > 0;
              const unitPrice = cartLineUnitPrice(item, onlineSelected);
              const addonUnitTotal = item.addons.reduce(
                (sum, a) => sum + Number(a.price) * (a.quantity || 1),
                0,
              );
              const effectiveUnitPrice = unitPrice + addonUnitTotal;
              const lineTotal = effectiveUnitPrice * item.quantity;
              const hasSubtext = item.addons.length > 0 || Boolean(item.special_instructions);
              const isActive = item.id === openLineId;
              return (
                <div
                  key={item.id}
                  data-testid="cart-item"
                  data-tour="pos-cart-item"
                  data-active={isActive ? 'true' : 'false'}
                  ref={isActive ? keepOpenLineVisible : undefined}
                  className={`rounded-xl transition-colors ${isActive ? 'bg-selected-row' : ''}`}
                >
                  {/* Tap a line to open its controls; one line is open at a time. */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isActive}
                    data-testid="cart-item-toggle"
                    onClick={() => setActiveLineId(item.id)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        setActiveLineId(item.id);
                      }
                    }}
                    className="flex min-h-12 cursor-pointer items-start gap-2 rounded-xl px-2 py-2.5 touch-manipulation active:bg-accent"
                  >
                    <span
                      data-testid={isActive ? undefined : 'cart-item-qty'}
                      className="min-w-7 shrink-0 text-base font-bold tabular-nums text-rd-blue-text"
                    >
                      {item.quantity}×
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-base font-semibold leading-snug text-foreground">
                        {item.variant
                          ? `${item.product.name} (${item.variant.name})`
                          : item.product.name}
                      </p>
                      {item.product.requires_kitchen === false && (
                        <p className="text-sm text-muted-foreground leading-snug">
                          {t('readyMadeNoKitchen')}
                        </p>
                      )}
                      {item.price_override && (
                        <p className="text-sm text-rd-amber leading-snug break-words">
                          {tOrders('priceOverriddenMenu', {
                            price: fmt(cartVariantUnitPrice(item, onlineSelected)),
                          })}
                        </p>
                      )}
                      {hasSubtext && (
                        <div className="mt-0.5 space-y-0.5 text-sm text-muted-foreground leading-snug break-words">
                          {item.addons.map((a) => {
                            const group = item.product.addon_groups?.find(
                              (entry) => entry.id === a.addon_group_id,
                            );
                            const multiple = Boolean(group?.allow_multiple_quantities);
                            const current = a.quantity || 1;
                            const groupTotal = item.addons
                              .filter((entry) => entry.addon_group_id === group?.id)
                              .reduce((sum, entry) => sum + (entry.quantity || 1), 0);
                            const stock = addonStockCeiling(a);
                            const plusDisabled =
                              Boolean(group?.max_selection && groupTotal >= group.max_selection) ||
                              (a.max_quantity != null && current >= a.max_quantity) ||
                              (stock != null && (current + 1) * item.quantity > stock);
                            return (
                              <div key={a.id} className="flex items-center gap-1.5">
                                <span className="min-w-0 flex-1">
                                  {`+ ${a.name}${current > 1 ? ` ×${current}` : ''}${
                                    Number(a.price) > 0
                                      ? ` (${fmt(Number(a.price) * current)})`
                                      : ''
                                  }`}
                                </span>
                                {multiple && isActive && (
                                  <span className="inline-flex shrink-0 items-center rounded border border-border bg-card">
                                    <button
                                      type="button"
                                      className="touch-target min-h-12 min-w-12 disabled:opacity-40"
                                      disabled={group ? addonMinusBlocked(item, group) : false}
                                      onClick={() => stepCartAddon(item, a.id, -1)}
                                      aria-label={t('decreaseAddonQuantity', { name: a.name })}
                                    >
                                      <Minus size={16} className="mx-auto" />
                                    </button>
                                    <span className="min-w-5 text-center font-semibold tabular-nums">
                                      {current}
                                    </span>
                                    <button
                                      type="button"
                                      className="touch-target min-h-12 min-w-12 disabled:opacity-40"
                                      disabled={plusDisabled}
                                      onClick={() => stepCartAddon(item, a.id, 1)}
                                      aria-label={t('increaseAddonQuantity', { name: a.name })}
                                    >
                                      <Plus size={16} className="mx-auto" />
                                    </button>
                                  </span>
                                )}
                              </div>
                            );
                          })}
                          {item.special_instructions && (
                            <span className="block italic text-rd-amber">
                              {item.special_instructions}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="shrink-0 text-end">
                      <span className="block text-base font-bold tabular-nums text-foreground">
                        {fmt(lineTotal)}
                      </span>
                      {item.quantity > 1 && (
                        <span className="block text-sm text-muted-foreground tabular-nums">
                          {fmt(effectiveUnitPrice)}
                        </span>
                      )}
                    </div>
                  </div>
                  {isActive && (
                    <div className="flex items-center gap-1 px-2 pb-2">
                    <button
                      type="button"
                      data-testid="cart-item-remove-btn"
                      onClick={() => cart.removeItem(item.id)}
                      className="touch-target h-12 w-12 min-h-12 min-w-12 shrink-0 rounded-lg text-rd-red-text transition-colors hover:bg-rd-red-tint active:bg-rd-red-tint"
                      aria-label={t('remove')}
                      title={t('remove')}
                    >
                      <Trash2 size={18} />
                    </button>
                      <div className="ms-auto flex items-center gap-1 shrink-0">
                        {canOverridePrice && (
                          <button
                            type="button"
                            onClick={() => setPriceOverrideItemId(item.id)}
                            className="touch-target h-12 w-12 min-h-12 min-w-12 shrink-0 rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-accent"
                            aria-label={tOrders('overridePrice')}
                            title={tOrders('overridePrice')}
                          >
                            <Tag size={18} />
                          </button>
                        )}
                        {onEditItem && (
                          <button
                            type="button"
                            onClick={() => onEditItem(item)}
                            className="touch-target h-12 w-12 min-h-12 min-w-12 shrink-0 rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-accent"
                            aria-label={tCommon('edit')}
                            title={tCommon('edit')}
                          >
                            <SquarePen size={18} />
                          </button>
                        )}
                        <div className="inline-flex items-center rounded-full border border-input bg-card">
                          <CartItemQuantityControl
                            item={item}
                            updateQuantity={cart.updateQuantity}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Cart Footer */}
      <div
        data-testid="cart-footer"
        data-tour="pos-cart-footer"
        className="px-3 pt-2 pb-3 border-t border-border bg-card space-y-2"
      >
        {/* Order Notes (shown only when non-empty or toggled open) */}
        {(cart.orderNotes.length > 0 || orderNotesExpanded) && (
          <div className="relative flex items-center">
            <StickyNote
              size={16}
              className="pointer-events-none absolute start-2 text-muted-foreground"
            />
            <input
              data-testid="pos-order-notes-input"
              type="text"
              value={cart.orderNotes}
              onChange={(e) => cart.setOrderNotes(e.target.value.slice(0, 200))}
              onBlur={() => {
                if (!cart.orderNotes.trim()) {
                  setOrderNotesExpanded(false);
                }
              }}
              placeholder={t('orderNotesPlaceholder')}
              maxLength={200}
              className="w-full h-12 ps-8 pe-12 text-base border border-input bg-background rounded-lg focus:outline-none focus:ring-1 focus:ring-brand/30 focus:border-brand"
            />
            <button
              type="button"
              onClick={() => {
                cart.setOrderNotes('');
                setOrderNotesExpanded(false);
              }}
              aria-label={tCommon('clear')}
              className="touch-target absolute end-0 h-12 w-12 rounded-lg text-muted-foreground hover:text-foreground"
            >
              <X size={18} />
            </button>
          </div>
        )}
        <div className="flex items-end justify-between gap-x-2 text-sm">
          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <span>
              {t('items')}{' '}
              <span className="ms-0.5 font-semibold text-foreground tabular-nums">
                {cart.itemCount()}
              </span>
            </span>
            {cart.orderNotes.length === 0 && !orderNotesExpanded && (
              <button
                type="button"
                data-testid="pos-order-note-toggle-btn"
                onClick={() => setOrderNotesExpanded(true)}
                className="touch-target h-12 min-h-12 gap-1 rounded-lg border border-border px-3 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-accent"
              >
                <span>+ {orderNotesShortLabel}</span>
              </button>
            )}
          </span>
          <span className="ms-auto flex flex-col items-end gap-1 min-w-0">
            <span className="text-sm font-semibold text-muted-foreground">{t('subtotal')}</span>
            <span data-testid="cart-subtotal" className="text-[32px] leading-none font-bold text-foreground tabular-nums">
              {fmt(cart.subtotal())}
            </span>
          </span>
        </div>
        {(appliedCharges.length > 0 || addableCharges.length > 0) && (
          <div className="space-y-1 text-sm leading-tight" data-testid="cart-charges">
            {appliedCharges.map((charge) => {
              const definition = applicableCharges.find((c) => c.id === charge.id);
              const isOptional = definition?.is_optional ?? false;
              return (
                <div
                  key={charge.id}
                  className="flex items-center justify-between gap-2 text-sm leading-tight"
                >
                  <span
                    className={
                      charge.waived ? 'text-muted-foreground line-through' : 'text-muted-foreground'
                    }
                  >
                    {charge.name}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span
                      className={
                        charge.waived ? 'text-muted-foreground line-through' : 'font-medium'
                      }
                    >
                      {fmt(charge.amount)}
                    </span>
                    {isOptional && (
                      <button
                        type="button"
                        onClick={() => cart.toggleWaiveCharge(charge.id)}
                        aria-pressed={charge.waived}
                        className="touch-target min-h-12 px-3 text-sm rounded-lg border border-border text-muted-foreground hover:text-foreground active:bg-accent"
                      >
                        {charge.waived ? t('applyCharge') : t('waiveCharge')}
                      </button>
                    )}
                    {!definition?.is_default_active && (
                      <button
                        type="button"
                        onClick={() => cart.toggleOptedInCharge(charge.id)}
                        aria-pressed={!cart.optedInChargeIds.has(charge.id)}
                        className="touch-target min-h-12 px-3 text-sm rounded-lg border border-border text-muted-foreground hover:text-foreground active:bg-accent"
                      >
                        {cart.optedInChargeIds.has(charge.id) ? t('removeCharge') : t('addCharge')}
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
            {addableCharges.map((charge) => (
              <div
                key={charge.id}
                className="flex items-center justify-between gap-2 text-sm leading-tight"
              >
                <span className="text-muted-foreground">{charge.name}</span>
                <button
                  type="button"
                  onClick={() => cart.toggleOptedInCharge(charge.id)}
                  className="touch-target min-h-12 px-3 text-sm rounded-lg border border-border text-muted-foreground hover:text-foreground active:bg-accent"
                >
                  {t('addCharge')}
                </button>
              </div>
            ))}
            {appliedCharges.length > 0 && (
              <div className="flex justify-between text-sm leading-tight font-medium">
                <span>{t('chargesTotal')}</span>
                <span>{fmt(chargeTotal)}</span>
              </div>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2 [&>button]:h-14 [&>button]:rounded-xl [&>button]:text-[17px] [&>button]:font-semibold">
          {canHold && (
            <Button
              variant="warning"
              onClick={handleHold}
              data-tour="pos-hold"
              className="shrink-0 px-4"
            >
              <Pause size={18} className="me-1 shrink-0" />
              <span className="truncate">{t('holdButton')}</span>
              <span
                aria-hidden="true"
                className="hidden sm:inline-flex shrink-0 ms-1 px-1 rounded border border-current/40 text-xs font-mono opacity-70"
              >
                F8
              </span>
            </Button>
          )}
          {existingOrder ? (
            <Button
              onClick={onPlaceOrder}
              disabled={submitting || cart.items.length === 0 || Boolean(scheduleErrorMessage)}
              className={`flex-1 min-w-0 px-3 ${CHECKOUT_PRIMARY_CTA_CLASS}`}
              data-tour="pos-place-order"
              data-testid="pos-append-existing-order-btn"
            >
              <span className="truncate">{submitting ? t('placing') : t('placeOrderButton')}</span>
              {!submitting && (
                <span
                  aria-hidden="true"
                  className="hidden sm:inline-flex shrink-0 ms-1.5 px-1.5 py-0.5 rounded bg-white/20 text-xs font-mono font-medium"
                >
                  Space
                </span>
              )}
            </Button>
          ) : multiCounterEnabled && counterRole === 'payment' ? (
            cart.items.length === 0 ? (
              <Button
                type="button"
                onClick={onOpenPaymentQueue}
                className={`flex-1 min-w-0 px-3 ${CHECKOUT_PRIMARY_CTA_CLASS}`}
                data-testid="pos-open-payment-queue-btn"
              >
                <CreditCard className="me-2 h-4 w-4 shrink-0" />
                <span className="truncate">{t('paymentQueue')}</span>
              </Button>
            ) : (
              <>
                {onOpenPaymentQueue && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onOpenPaymentQueue}
                    className="flex-1 min-w-0 px-3"
                    data-testid="pos-open-payment-queue-btn"
                  >
                    <CreditCard className="me-2 h-4 w-4 shrink-0" />
                    <span className="truncate">{t('paymentQueue')}</span>
                  </Button>
                )}
                <Button
                  onClick={onPlaceOrder}
                  disabled={submitting || Boolean(scheduleErrorMessage)}
                  className={`flex-1 min-w-0 px-3 ${CHECKOUT_PRIMARY_CTA_CLASS}`}
                  data-tour="pos-place-order"
                >
                  <span className="truncate">
                    {submitting ? t('placing') : t('placeOrderButton')}
                  </span>
                  {!submitting && (
                    <span
                      aria-hidden="true"
                      className="hidden sm:inline-flex shrink-0 ms-1.5 px-1.5 py-0.5 rounded bg-white/20 text-xs font-mono font-medium"
                    >
                      Space
                    </span>
                  )}
                </Button>
              </>
            )
          ) : multiCounterEnabled &&
            onSendToPayment &&
            counterRole === 'ordering' &&
            supportsSendToPayment(cart.orderType) ? (
            <Button
              onClick={onSendToPayment}
              disabled={submitting || cart.items.length === 0 || Boolean(scheduleErrorMessage)}
              className={`flex-1 min-w-0 px-3 ${CHECKOUT_PRIMARY_CTA_CLASS}`}
              data-tour="pos-place-order"
              data-testid="pos-send-to-payment-btn"
            >
              <span className="truncate">{submitting ? t('placing') : t('sendToPayment')}</span>
              {!submitting && (
                <span
                  aria-hidden="true"
                  className="hidden sm:inline-flex shrink-0 ms-1.5 px-1.5 py-0.5 rounded bg-white/20 text-xs font-mono font-medium"
                >
                  Space
                </span>
              )}
            </Button>
          ) : multiCounterEnabled &&
            onSendToPayment &&
            counterRole === 'combined' &&
            supportsSendToPayment(cart.orderType) ? (
            <>
              <Button
                variant="outline"
                onClick={onSendToPayment}
                disabled={submitting || cart.items.length === 0 || Boolean(scheduleErrorMessage)}
                className="flex-1 min-w-0 px-3"
                data-testid="pos-send-to-payment-btn"
              >
                <span className="truncate">{t('sendToPayment')}</span>
              </Button>
              <Button
                onClick={onPlaceOrder}
                disabled={submitting || cart.items.length === 0 || Boolean(scheduleErrorMessage)}
                className={`flex-1 min-w-0 px-3 ${CHECKOUT_PRIMARY_CTA_CLASS}`}
                data-tour="pos-place-order"
              >
                <span className="truncate">
                  {submitting ? t('placing') : t('placeOrderButton')}
                </span>
                {!submitting && (
                  <span
                    aria-hidden="true"
                    className="hidden sm:inline-flex shrink-0 ms-1.5 px-1.5 py-0.5 rounded bg-white/20 text-xs font-mono font-medium"
                  >
                    Space
                  </span>
                )}
              </Button>
            </>
          ) : (
            <Button
              onClick={onPlaceOrder}
              disabled={submitting || cart.items.length === 0 || Boolean(scheduleErrorMessage)}
              className={`flex-1 min-w-0 px-3 ${CHECKOUT_PRIMARY_CTA_CLASS}`}
              data-tour="pos-place-order"
            >
              <span className="truncate">{submitting ? t('placing') : t('placeOrderButton')}</span>
              {!submitting && (
                <span
                  aria-hidden="true"
                  className="hidden sm:inline-flex shrink-0 ms-1.5 px-1.5 py-0.5 rounded bg-white/20 text-xs font-mono font-medium"
                >
                  Space
                </span>
              )}
            </Button>
          )}
        </div>
      </div>
      {priceOverrideTarget && (
        <CartPriceOverrideModal
          item={priceOverrideTarget}
          onlinePlatformSelected={
            cart.orderType === 'online' && cart.onlinePlatform.trim().length > 0
          }
          onApply={(override) => cart.setItemPriceOverride(priceOverrideTarget.id, override)}
          onClose={() => setPriceOverrideItemId(null)}
        />
      )}
      <OrderDetailsDrawer
        open={effectiveDetailsDrawerOpen}
        onOpenChange={setDetailsDrawerOpen}
        effectiveTimezone={effectiveTimezone}
        scheduleErrorMessage={scheduleErrorMessage}
        customPaymentMethods={customPaymentMethods}
        scheduledOrdersEnabled={scheduledOrdersEnabled}
      />
    </div>
  );
}
