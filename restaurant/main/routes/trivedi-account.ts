import { Router, type Request, type Response } from 'express';
import type { AccountAnswer } from '../../shared/trivedi-account';
import { withTxn } from '../db';
import { sanitizeLogTail } from '../lib/log-sanitizer';
import { recordAudit } from '../services/audit-log';
import { requirePermission } from '../services/authorization';
import { AccountError, trivediAccount } from '../services/trivedi-account';

const router = Router();
/** Owner and manager by default. */
const manage = requirePermission('settings.manage');

const handle =
  (fn: (req: Request, res: Response) => unknown) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof AccountError) {
        res.status(error.statusCode).json({ error: error.message, code: error.code });
        return;
      }
      console.error('[Account] Request failed:', sanitizeLogTail(String(error)));
      res.status(500).json({ error: 'Internal server error' });
    }
  };

const answer = (): AccountAnswer => ({
  status: trivediAccount().getStatus(),
  connect: trivediAccount().getConnect(),
});

const audit = (change: string) =>
  withTxn(() =>
    recordAudit({
      action: 'settings.updated',
      entityId: 'trivedi_account',
      entityName: 'trivedi_account',
      details: { area: 'trivedi_account', change },
    }),
  );

/** For the banner on every signed-in screen: the phase and the days left, nothing else. */
router.get(
  '/notice',
  handle((_req, res) => res.json({ notice: trivediAccount().getNotice() })),
);

router.get(
  '/',
  manage,
  handle((_req, res) => res.json(answer())),
);

router.post(
  '/connect',
  manage,
  handle(async (_req, res) => {
    await trivediAccount().startConnect();
    audit('connect started');
    res.json(answer());
  }),
);

router.delete(
  '/connect',
  manage,
  handle((_req, res) => {
    trivediAccount().cancelConnect();
    res.json(answer());
  }),
);

router.post(
  '/check',
  manage,
  handle(async (_req, res) => {
    await trivediAccount().heartbeat();
    res.json(answer());
  }),
);

router.delete(
  '/',
  manage,
  handle(async (_req, res) => {
    const { told } = await trivediAccount().disconnect();
    audit('disconnected');
    res.json({ ...answer(), told });
  }),
);

export const trivediAccountRoutes = router;
