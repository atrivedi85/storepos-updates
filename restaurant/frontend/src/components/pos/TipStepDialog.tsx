'use client';

import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import TouchNumberPad from '@/components/pos/TouchNumberPad';
import { CHECKOUT_PRIMARY_CTA_CLASS } from '@/components/pos/checkout-ui';
import { cn } from '@/lib/utils';
import type { TipSuggestion } from '@/lib/tip-step';

export interface TipStepTargetOption {
  index: number;
  label: string;
}

interface Props {
  suggestions: TipSuggestion[];
  /** What this payment puts toward the bill, in minor units. */
  paymentMinor: number;
  maxTipMinor: number;
  minorFactor: number;
  /** Decimal places the currency allows on the number pad. */
  maxDecimals: number;
  /** Payment lines the tip can go on; a picker shows only when there are several. */
  targets: TipStepTargetOption[];
  defaultTargetIndex: number;
  formatMinor: (minor: number) => string;
  onConfirm: (tipMinor: number, targetIndex: number) => void;
  onCancel: () => void;
}

type Choice = { kind: 'percentage'; percentage: number } | { kind: 'other' } | { kind: 'none' };

const CHOICE_BASE =
  'flex flex-col items-center justify-center rounded-[14px] border text-center transition-colors select-none active:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const CHOICE_IDLE = 'border-input bg-card text-foreground hover:bg-accent';
const CHOICE_ACTIVE = 'border-primary bg-primary text-primary-foreground';

/**
 * The tip step of checkout: three suggested amounts, another amount, or no tip,
 * with the total shown before the payment is confirmed. It only chooses a tip;
 * the backend decides whether the tip is allowed.
 */
export function TipStepDialog({
  suggestions,
  paymentMinor,
  maxTipMinor,
  minorFactor,
  maxDecimals,
  targets,
  defaultTargetIndex,
  formatMinor,
  onConfirm,
  onCancel,
}: Props) {
  const t = useTranslations('pos');
  const tCommon = useTranslations('common');
  const tReceipt = useTranslations('receipt');
  const [choice, setChoice] = useState<Choice | null>(null);
  const [otherValue, setOtherValue] = useState('');
  const [targetIndex, setTargetIndex] = useState(defaultTargetIndex);

  const otherMinor = Math.min(
    maxTipMinor,
    Math.max(0, Math.round((parseFloat(otherValue) || 0) * minorFactor)),
  );
  const tipMinor =
    choice?.kind === 'percentage'
      ? (suggestions.find((item) => item.percentage === choice.percentage)?.tipMinor ?? 0)
      : choice?.kind === 'other'
        ? otherMinor
        : 0;
  const totalMinor = paymentMinor + tipMinor;

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        data-testid="tip-step"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full flex-col gap-3 overflow-y-auto rounded-[20px] p-5 sm:max-w-3xl sm:p-6"
      >
        <div className="flex items-end justify-between gap-4">
          <DialogTitle className="text-2xl font-semibold">{t('tipTitle')}</DialogTitle>
          <div className="text-end text-base text-muted-foreground">
            <span>{t('total')}</span>{' '}
            <span className="font-semibold tabular-nums text-foreground">
              {formatMinor(paymentMinor)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {suggestions.map((item) => {
            const active = choice?.kind === 'percentage' && choice.percentage === item.percentage;
            return (
              <button
                key={item.percentage}
                type="button"
                data-testid={`tip-percentage-${item.percentage}`}
                aria-pressed={active}
                onClick={() => setChoice({ kind: 'percentage', percentage: item.percentage })}
                className={cn(
                  CHOICE_BASE,
                  // Shorter while the number pad is open, so Pay stays on a 768px-high screen.
                  choice?.kind === 'other' ? 'min-h-16 px-2' : 'min-h-28 gap-1 px-2',
                  active ? CHOICE_ACTIVE : CHOICE_IDLE,
                )}
              >
                <span
                  className={cn(
                    'font-bold tabular-nums',
                    choice?.kind === 'other' ? 'text-xl' : 'text-3xl',
                  )}
                >
                  {item.percentage}%
                </span>
                <span
                  className={cn(
                    'text-lg font-semibold tabular-nums',
                    active ? 'text-primary-foreground' : 'text-muted-foreground',
                  )}
                >
                  {formatMinor(item.tipMinor)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            data-testid="tip-other"
            aria-pressed={choice?.kind === 'other'}
            onClick={() => setChoice({ kind: 'other' })}
            className={cn(
              CHOICE_BASE,
              'h-16 px-3 text-[17px] font-semibold',
              choice?.kind === 'other' ? CHOICE_ACTIVE : CHOICE_IDLE,
            )}
          >
            {t('tipOther')}
          </button>
          <button
            type="button"
            data-testid="tip-none"
            aria-pressed={choice?.kind === 'none'}
            onClick={() => setChoice({ kind: 'none' })}
            className={cn(
              CHOICE_BASE,
              'h-16 px-3 text-[17px] font-semibold',
              choice?.kind === 'none' ? CHOICE_ACTIVE : CHOICE_IDLE,
            )}
          >
            {t('tipNoTip')}
          </button>
        </div>

        {choice?.kind === 'other' ? (
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <div
              data-testid="tip-other-readout"
              className="flex flex-col justify-center rounded-[14px] border border-input bg-card px-4 py-3"
            >
              <span className="text-sm text-muted-foreground">{tReceipt('tip')}</span>
              <span className="text-[28px] font-bold tabular-nums">{formatMinor(otherMinor)}</span>
            </div>
            <TouchNumberPad
              value={otherValue}
              onChange={setOtherValue}
              ariaLabel={t('numericKeypad')}
              clearLabel={t('clearAmount')}
              backspaceLabel={t('backspaceAmount')}
              allowDecimal={maxDecimals > 0}
              max={maxTipMinor / minorFactor}
              className="[&_button]:min-h-14"
            />
          </div>
        ) : null}

        {targets.length > 1 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">{t('tipAddTo')}</span>
            {targets.map((target) => (
              <button
                key={target.index}
                type="button"
                data-testid={`tip-target-${target.index}`}
                aria-pressed={targetIndex === target.index}
                onClick={() => setTargetIndex(target.index)}
                className={cn(
                  CHOICE_BASE,
                  'h-12 min-w-24 px-4 text-base font-semibold',
                  targetIndex === target.index ? CHOICE_ACTIVE : CHOICE_IDLE,
                )}
              >
                {target.label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-4 rounded-[14px] border border-border bg-card px-4 py-3">
          <div className="flex flex-col">
            <span className="text-base font-semibold">{t('tipTotalWithTip')}</span>
            <span className="text-sm tabular-nums text-muted-foreground">
              {tReceipt('tip')} {formatMinor(tipMinor)}
            </span>
          </div>
          <span data-testid="tip-total" className="text-[32px] font-bold leading-none tabular-nums">
            {formatMinor(totalMinor)}
          </span>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
          <Button
            type="button"
            variant="outline"
            data-testid="tip-back"
            onClick={onCancel}
            className="h-16 rounded-[10px] text-[17px] font-semibold"
          >
            {tCommon('back')}
          </Button>
          <Button
            type="button"
            data-testid="tip-confirm"
            disabled={choice === null}
            onClick={() => onConfirm(tipMinor, targetIndex)}
            className={cn(
              'h-16 rounded-[10px] text-[17px] font-semibold tabular-nums',
              CHECKOUT_PRIMARY_CTA_CLASS,
            )}
          >
            {t('pay')} {formatMinor(totalMinor)}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
