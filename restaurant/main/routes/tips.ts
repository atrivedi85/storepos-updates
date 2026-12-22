import { Router, Request, Response } from 'express';
import { getDatabase } from '../db';
import { getCurrencyMinorUnitFactor } from '../countries';
import { requireAnyPermission, requirePermission } from '../services/authorization';
import { getTenantCurrency } from '../services/refund';
import { auditedSettings } from '../services/settings-audit';
import {
  getTipSettings,
  saveTipSettings,
  tipSettingsResponse,
  tipsByStaff,
} from '../services/tips';
import { reportDate, reportDayBounds, reportToday } from './reports';

function fail(res: Response, error: unknown): void {
  const status = (error as { statusCode?: number }).statusCode;
  if (!status) {
    res.locals.postHogError = error;
    console.error('[API] tips error:', error);
  }
  res
    .status(status || 500)
    .json({ error: status ? (error as Error).message : 'Internal server error' });
}

const settingsRouter = Router();

// Anyone who can take a payment needs the tip settings to offer the tip step.
settingsRouter.get(
  '/',
  requireAnyPermission('settings.view', 'payments.take', 'orders.create', 'bills.read'),
  (_req: Request, res: Response) => {
    try {
      res.json({ tips: tipSettingsResponse(getTipSettings(getDatabase())) });
    } catch (error) {
      fail(res, error);
    }
  },
);

settingsRouter.put('/', requirePermission('settings.manage'), (req: Request, res: Response) => {
  try {
    const saved = auditedSettings('tips', () => saveTipSettings(getDatabase(), req.body));
    res.json({ tips: tipSettingsResponse(saved) });
  } catch (error) {
    fail(res, error);
  }
});

const reportRouter = Router();

/** Tips over `from`..`to` (or `date`), tenant-local YYYY-MM-DD: cash versus non-cash, and per staff member. */
reportRouter.get('/', requirePermission('reports.view'), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const today = reportToday();
    const from = reportDate(req.query.from ?? req.query.date, today);
    const to = reportDate(req.query.to ?? req.query.date, today);
    const [start] = reportDayBounds(from);
    const [, end] = reportDayBounds(to);
    const factor = getCurrencyMinorUnitFactor(getTenantCurrency(db));
    const { staff, totals } = tipsByStaff(db, { start, end });
    res.json({
      from,
      to,
      enabled: getTipSettings(db).enabled,
      tips: {
        total: (totals.cashCents + totals.nonCashCents) / factor,
        cash: totals.cashCents / factor,
        non_cash: totals.nonCashCents / factor,
      },
      staff: staff.map((row) => ({
        staff_id: row.staff_id,
        name: row.name,
        tips: row.tip_cents / factor,
        cash_tips: row.cash_tip_cents / factor,
        non_cash_tips: row.non_cash_tip_cents / factor,
        payment_count: row.payment_count,
        estimated: row.estimated,
      })),
    });
  } catch (error) {
    fail(res, error);
  }
});

export { settingsRouter as tipSettingsRoutes, reportRouter as tipReportRoutes };
