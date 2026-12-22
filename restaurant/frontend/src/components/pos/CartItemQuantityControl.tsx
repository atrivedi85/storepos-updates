'use client';

import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';
import type { CartItem } from '@/lib/types';
import { fractionalQuantityStep, roundToQuantityPrecision } from '@/lib/utils';

/** Minus / quantity / plus for one check line, sized for fingers (48px targets). */
export function CartItemQuantityControl({
  item,
  updateQuantity,
}: {
  item: CartItem;
  updateQuantity: (cartItemId: string, quantity: number) => void;
}) {
  const t = useTranslations('pos');
  const step = fractionalQuantityStep(item.product);
  const [draft, setDraft] = useState(() => String(item.quantity));
  const [lastQuantity, setLastQuantity] = useState(item.quantity);
  if (lastQuantity !== item.quantity) {
    setLastQuantity(item.quantity);
    setDraft(String(item.quantity));
  }

  const commitDraft = () => {
    if (step == null) return;
    const parsed = Number(draft);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraft(String(item.quantity));
      return;
    }
    const rounded = Math.max(step, roundToQuantityPrecision(parsed, step));
    updateQuantity(item.id, rounded);
    setDraft(String(rounded));
  };

  const stepBy = (sign: 1 | -1) => {
    if (step == null) {
      updateQuantity(item.id, item.quantity + sign);
      return;
    }
    const next = roundToQuantityPrecision(item.quantity + sign * step, step);
    updateQuantity(item.id, next);
    setDraft(String(next));
  };

  if (step == null) {
    return (
      <>
        <button
          type="button"
          onClick={() => stepBy(-1)}
          className="touch-target h-12 w-12 min-h-12 min-w-12 rounded-full text-foreground transition-colors hover:bg-accent active:bg-accent"
          aria-label={t('remove')}
        >
          <Minus size={18} />
        </button>
        <span
          data-testid="cart-item-qty"
          className="min-w-7 px-1 text-center text-base font-bold tabular-nums text-foreground"
        >
          {item.quantity}
        </span>
        <button
          type="button"
          onClick={() => stepBy(1)}
          data-tour="pos-cart-plus"
          className="touch-target h-12 w-12 min-h-12 min-w-12 rounded-full text-foreground transition-colors hover:bg-accent active:bg-accent"
          aria-label={t('addItems')}
        >
          <Plus size={18} />
        </button>
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => stepBy(-1)}
        className="touch-target h-12 w-12 min-h-12 min-w-12 rounded-full text-foreground transition-colors hover:bg-accent active:bg-accent"
        aria-label={t('remove')}
      >
        <Minus size={18} />
      </button>
      <input
        type="number"
        inputMode="decimal"
        min={step}
        step={step}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commitDraft();
        }}
        aria-label={t('quantity')}
        className="w-14 text-center text-base font-bold tabular-nums border-0 bg-transparent px-0.5 outline-none focus:ring-1 focus:ring-brand/30 rounded"
      />
      <button
        type="button"
        onClick={() => stepBy(1)}
        data-tour="pos-cart-plus"
        className="touch-target h-12 w-12 min-h-12 min-w-12 rounded-full text-foreground transition-colors hover:bg-accent active:bg-accent"
        aria-label={t('addItems')}
      >
        <Plus size={18} />
      </button>
    </>
  );
}
