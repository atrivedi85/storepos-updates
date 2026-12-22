'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_TIP_SETTINGS, parseTipPercentages, type TipSettings } from '@shared/tips';
import api from '@/lib/api';
import { TipStepDialog } from '@/components/pos/TipStepDialog';
import { useCurrencyUnitAdapter } from '@/hooks/useCurrencyUnitAdapter';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import {
  applyTipToAttempt,
  planTipStep,
  remainingTipLimitMinor,
  suggestTips,
  type PaymentAttemptLine,
  type PendingPaymentAttempt,
  type TipStepPlan,
} from '@/lib/tip-step';

interface TipStepBill {
  total: number;
  tax_amount: number;
  tip_amount?: number;
}

interface OpenTipStep {
  attempt: PendingPaymentAttempt;
  plan: TipStepPlan;
  bill: TipStepBill;
  resolve: (attempt: PendingPaymentAttempt | null) => void;
}

/** Reads the store's tip settings; tips stay off until they load, or if loading fails. */
export function useTipSettings(): TipSettings {
  const [settings, setSettings] = useState<TipSettings>(DEFAULT_TIP_SETTINGS);
  useEffect(() => {
    let alive = true;
    api
      .get('/settings/tips')
      .then(({ data }) => {
        const tips = data?.tips;
        if (!alive || !tips) return;
        setSettings({
          enabled: tips.enabled === true,
          percentages: parseTipPercentages(tips.percentages) ?? DEFAULT_TIP_SETTINGS.percentages,
          calculationBase: tips.calculation_base === 'post_tax' ? 'post_tax' : 'pre_tax',
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return settings;
}

/**
 * Promise-based tip step for checkout. `addTip` resolves with the payment
 * request to send (the tip on the chosen line), or null when the cashier goes
 * back. With tips off, or nothing a tip can ride on, it returns the request as is.
 */
export function useTipStep(options: {
  minorFactor: number;
  remainingMinor: number;
  lineLabel: (line: PaymentAttemptLine) => string;
}): {
  addTip: (
    attempt: PendingPaymentAttempt,
    bill: TipStepBill,
  ) => Promise<PendingPaymentAttempt | null>;
  addTipToLines: <T extends PaymentAttemptLine>(
    lines: T[],
    walletAmount: number,
    bill: TipStepBill,
  ) => T[] | Promise<T[] | null>;
  TipDialog: ReactNode;
} {
  const { minorFactor, remainingMinor, lineLabel } = options;
  const settings = useTipSettings();
  const formatCurrency = useFormatCurrency();
  const unitAdapter = useCurrencyUnitAdapter();
  const [open, setOpen] = useState<OpenTipStep | null>(null);

  const addTip = useCallback(
    (attempt: PendingPaymentAttempt, bill: TipStepBill): Promise<PendingPaymentAttempt | null> => {
      const plan =
        settings.enabled && !attempt.zeroBalance
          ? planTipStep(attempt.lines, remainingMinor, minorFactor)
          : null;
      if (!plan) return Promise.resolve(attempt);
      return new Promise((resolve) => {
        setOpen((previous) => {
          previous?.resolve(null);
          return { attempt, plan, bill, resolve };
        });
      });
    },
    [settings.enabled, remainingMinor, minorFactor],
  );

  /** Pay-first checkout: no bill exists yet. Returns the lines at once while tips are off. */
  const addTipToLines = <T extends PaymentAttemptLine>(
    lines: T[],
    walletAmount: number,
    bill: TipStepBill,
  ): T[] | Promise<T[] | null> => {
    if (!settings.enabled) return lines;
    return addTip(
      {
        billId: '',
        key: '',
        operationId: null,
        zeroBalance: false,
        lines: walletAmount > 0 ? [...lines, { method: 'wallet', amount: walletAmount }] : lines,
        customerId: null,
      },
      bill,
    ).then((result) => (result ? (result.lines.slice(0, lines.length) as T[]) : null));
  };

  const close = (result: PendingPaymentAttempt | null) => {
    const resolve = open?.resolve;
    setOpen(null);
    resolve?.(result);
  };

  let TipDialog: ReactNode = null;
  if (open) {
    const { attempt, plan, bill } = open;
    const totalMinor = Math.round(Number(bill.total || 0) * minorFactor);
    const maxTipMinor = remainingTipLimitMinor(
      totalMinor,
      Math.round(Number(bill.tip_amount || 0) * minorFactor),
    );
    TipDialog = (
      <TipStepDialog
        suggestions={suggestTips(
          settings,
          { totalMinor, taxMinor: Math.round(Number(bill.tax_amount || 0) * minorFactor) },
          plan.paymentMinor,
          maxTipMinor,
        )}
        paymentMinor={plan.paymentMinor}
        maxTipMinor={maxTipMinor}
        minorFactor={minorFactor}
        maxDecimals={unitAdapter.maxDecimals}
        targets={plan.targets.map((target) => ({
          index: target.index,
          label: lineLabel(attempt.lines[target.index]),
        }))}
        defaultTargetIndex={plan.defaultIndex}
        formatMinor={(minor) => formatCurrency(minor / minorFactor)}
        onConfirm={(tipMinor, targetIndex) => {
          const target = plan.targets.find((entry) => entry.index === targetIndex);
          close(target ? applyTipToAttempt(attempt, target, tipMinor, minorFactor) : attempt);
        }}
        onCancel={() => close(null)}
      />
    );
  }
  return { addTip, addTipToLines, TipDialog };
}
