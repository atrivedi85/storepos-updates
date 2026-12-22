'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import api from '@/lib/api';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';

interface TipsReport {
  tips: { total: number; cash: number; non_cash: number };
  staff: {
    staff_id: string;
    name: string;
    tips: number;
    cash_tips: number;
    non_cash_tips: number;
  }[];
}

/** Tips for the report range: cash versus card, and per staff member. Never part of sales. */
export function TipsCard({ startDate, endDate }: { startDate: string; endDate: string }) {
  const t = useTranslations('dashboard');
  const tCommon = useTranslations('common');
  const formatCurrency = useFormatCurrency();
  const [report, setReport] = useState<TipsReport | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .get('/reports/tips', { params: { from: startDate, to: endDate } })
      .then(({ data }) => alive && setReport(data?.tips ? data : null))
      .catch(() => alive && setReport(null));
    return () => {
      alive = false;
    };
  }, [startDate, endDate]);

  if (!report || !(report.tips.total > 0)) return null;
  return (
    <section className="rounded-xl border border-border bg-card p-4" data-testid="tips-card">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground">{t('tipsTitle')}</h2>
        <span data-testid="tips-total" className="text-lg font-bold tabular-nums text-foreground">
          {formatCurrency(report.tips.total)}
        </span>
      </div>
      <ul className="divide-y divide-border text-sm">
        <li className="flex items-center justify-between py-1.5">
          <span>{t('tipsCash')}</span>
          <span className="tabular-nums text-muted-foreground">
            {formatCurrency(report.tips.cash)}
          </span>
        </li>
        <li className="flex items-center justify-between py-1.5">
          <span>{t('tipsCard')}</span>
          <span className="tabular-nums text-muted-foreground">
            {formatCurrency(report.tips.non_cash)}
          </span>
        </li>
      </ul>
      {report.staff.length > 0 ? (
        <>
          <h3 className="mb-1 mt-3 text-sm font-semibold text-foreground">{t('tipsByStaff')}</h3>
          <ul className="divide-y divide-border text-sm" data-testid="tips-by-staff">
            {report.staff.map((row) => (
              <li key={row.staff_id} className="flex items-center justify-between py-1.5">
                <span>{row.name || tCommon('unknown')}</span>
                <span className="tabular-nums text-muted-foreground">
                  {formatCurrency(row.tips)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
