import { Router, Request, Response } from 'express';
import expressRateLimit from 'express-rate-limit';
import { isAllowedPrivateIp } from '../middleware/security';
import { getDatabase, now, withTxn } from '../db';
import { randomUUID } from 'crypto';
import { hasPermission, requirePermission } from '../services/authorization';
import {
  AddonInputError,
  applyAddonStockAdjustment,
  archiveAddonGroupRecord,
  archiveAddonRecord,
  auditAddonSnapshot,
  createAddonGroupRecord,
  createAddonRecord,
  hasOwn,
  invalidTaxBehavior,
  invalidTaxCategory,
  normalizeBoolean,
  parseAddonInventoryFields,
  parseName,
  parseNonNegativeInteger,
  parseNonNegativeNumber,
  parseNullablePositiveInteger,
  toBoolean,
  updateAddonRecord,
  validateSelectionBounds,
  type FieldErrors,
} from '../services/addon-writes';
import { cloudSync } from '../services/cloud-sync';
import { serializeOperationFailure } from '../lib/operation-failure';
import { recordAudit } from '../services/audit-log';

export {
  applyAddonStockAdjustment,
  auditAddonSnapshot,
  effectiveMinSelection,
  wouldBreakMinSelection,
} from '../services/addon-writes';

const router = Router();

function captureSelectionBoundsRejection(): void {
  const failure = serializeOperationFailure({
    capture_point: 'fc.backend.addon_group.selection_bounds',
    outcome: 'not_applied',
  });
  try {
    if (failure) cloudSync.captureOperationFailure(failure);
  } catch {
    // Diagnostics cannot change the add-on selection response.
  }
}

function captureAddonGroupInputValidation(): void {
  const failure = serializeOperationFailure({
    capture_point: 'fc.backend.addon_group.input_validation',
    outcome: 'not_applied',
  });
  try {
    if (failure) cloudSync.captureOperationFailure(failure);
  } catch {
    // Diagnostics cannot change add-on validation responses.
  }
}

const addonGroupReadRateLimit = expressRateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req: Request) => isAllowedPrivateIp(req.ip || req.socket.remoteAddress || ''),
});
const configuredAddonGroupWriteLimit = Number.parseInt(
  process.env.FLO_ADDON_GROUP_WRITE_RATE_LIMIT_MAX || '',
  10,
);
const addonGroupWriteRateLimit = expressRateLimit({
  windowMs: 60 * 1000,
  limit:
    Number.isFinite(configuredAddonGroupWriteLimit) && configuredAddonGroupWriteLimit > 0
      ? configuredAddonGroupWriteLimit
      : 60,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req: Request) => isAllowedPrivateIp(req.ip || req.socket.remoteAddress || ''),
});

function validationErrorResponse(res: Response, errors: FieldErrors): Response | null {
  if (Object.keys(errors).length === 0) return null;
  captureAddonGroupInputValidation();
  return res.status(400).json({ errors });
}

/** Sends a refused add-on write with the body and diagnostics it always had. */
function refuse(res: Response, error: AddonInputError): void {
  if (error.kind === 'input') captureAddonGroupInputValidation();
  if (error.kind === 'bounds') captureSelectionBoundsRejection();
  res.status(error.status).json(error.body);
}

function actorOf(req: Request): string {
  return String((req as Request & { user?: { userId?: string } }).user?.userId || '');
}

function serializeAddon(addon: any): any {
  if (!addon) return addon;
  return {
    ...addon,
    is_active: toBoolean(addon.is_active),
    inherit_parent_tax_category: toBoolean(addon.inherit_parent_tax_category),
    track_inventory: toBoolean(addon.track_inventory),
    stock_quantity: Number(addon.stock_quantity ?? 0),
    low_stock_threshold: Number(addon.low_stock_threshold ?? 0),
  };
}

function serializeAddonGroup(group: any): any {
  if (!group) return group;
  return {
    ...group,
    is_required: toBoolean(group.is_required),
    allow_multiple_quantities: toBoolean(group.allow_multiple_quantities),
    is_active: toBoolean(group.is_active),
    addons: Array.isArray(group.addons) ? group.addons.map(serializeAddon) : group.addons,
  };
}

router.get(
  '/',
  addonGroupReadRateLimit,
  requirePermission('catalog.view'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const includeInactive =
        req.query.include_inactive === 'true' &&
        hasPermission(
          (req as Request & { user?: { userId?: string } }).user?.userId || '',
          'catalog.manage',
        );
      const groups = db
        .prepare(`
      SELECT * FROM addon_groups ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY sort_order, name
    `)
        .all();

      const groupsWithAddons = groups.map((group: any) => {
        const addons = db
          .prepare(
            'SELECT * FROM addons WHERE addon_group_id = ? AND is_active = 1 ORDER BY sort_order, name',
          )
          .all(group.id);
        return serializeAddonGroup({ ...group, addons });
      });

      res.json({ addon_groups: groupsWithAddons });
    } catch (error: any) {
      res.locals.postHogError = error;
      console.error('[API] Internal error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
);

router.get(
  '/:id',
  addonGroupReadRateLimit,
  requirePermission('catalog.view'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const group = db.prepare('SELECT * FROM addon_groups WHERE id = ?').get(req.params.id);
      if (!group) {
        return res.status(404).json({ error: 'Addon group not found' });
      }

      const addons = db
        .prepare('SELECT * FROM addons WHERE addon_group_id = ? ORDER BY sort_order, name')
        .all(req.params.id);
      res.json({ addon_group: serializeAddonGroup({ ...(group as any), addons }) });
    } catch (error: any) {
      res.locals.postHogError = error;
      console.error('[API] Internal error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
);

router.post(
  '/',
  addonGroupWriteRateLimit,
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const groupId = createAddonGroupRecord(db, req.body ?? {}, { actorUserId: actorOf(req) });
      const group = db.prepare('SELECT * FROM addon_groups WHERE id = ?').get(groupId);
      const groupAddons = db.prepare('SELECT * FROM addons WHERE addon_group_id = ?').all(groupId);
      res.status(201).json({
        addon_group: serializeAddonGroup(Object.assign({}, group, { addons: groupAddons })),
      });
    } catch (error: any) {
      if (error instanceof AddonInputError) return refuse(res, error);
      res.locals.postHogError = error;
      console.error('[API] Internal error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
);

router.put(
  '/:id',
  addonGroupWriteRateLimit,
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const group = db.prepare('SELECT * FROM addon_groups WHERE id = ?').get(req.params.id);
      if (!group) {
        return res.status(404).json({ error: 'Addon group not found' });
      }

      const {
        name,
        description,
        is_required,
        min_selection,
        max_selection,
        allow_multiple_quantities,
        sort_order,
        is_active,
        addons,
      } = req.body;

      const errors: FieldErrors = {};
      const groupName = name === undefined ? null : parseName(name, 'name', errors);
      const effectiveMin = parseNonNegativeInteger(
        min_selection,
        'min_selection',
        errors,
        (group as any).min_selection,
      );
      const effectiveMax = parseNonNegativeInteger(
        max_selection,
        'max_selection',
        errors,
        (group as any).max_selection,
      );
      const order = parseNonNegativeInteger(
        sort_order,
        'sort_order',
        errors,
        (group as any).sort_order,
      );
      if (addons !== undefined && !Array.isArray(addons)) {
        errors.addons = ['addons must be an array'];
      }
      const existingAddonRows = db
        .prepare('SELECT * FROM addons WHERE addon_group_id = ?')
        .all(req.params.id) as any[];
      const existingAddonIds = new Set(existingAddonRows.map((addon) => addon.id));
      const existingAddonById = new Map(existingAddonRows.map((addon) => [addon.id, addon]));
      const normalizedAddons = Array.isArray(addons)
        ? addons.map((addon: any, index: number) => {
            const addonErrors: FieldErrors = {};
            const addonName = parseName(addon?.name, `addons.${index}.name`, addonErrors);
            const price = parseNonNegativeNumber(
              addon?.price,
              `addons.${index}.price`,
              addonErrors,
              0,
            );
            if (
              addon?.id !== undefined &&
              (typeof addon.id !== 'string' || !existingAddonIds.has(addon.id))
            ) {
              addonErrors[`addons.${index}.id`] = ['addon id must belong to this group'];
            }
            const inventory = parseAddonInventoryFields(
              addon,
              `addons.${index}`,
              addonErrors,
              addon?.id ? existingAddonById.get(addon.id) : undefined,
            );
            const maxQuantity = parseNullablePositiveInteger(
              addon?.max_quantity,
              `addons.${index}.max_quantity`,
              addonErrors,
              addon?.id ? (existingAddonById.get(addon.id)?.max_quantity ?? null) : null,
            );
            Object.assign(errors, addonErrors);
            return {
              ...addon,
              name: addonName,
              price,
              is_active: normalizeBoolean(addon?.is_active, true),
              track_inventory: inventory.track_inventory,
              stock_quantity: inventory.stock_quantity,
              low_stock_threshold: inventory.low_stock_threshold,
              has_stock_quantity: inventory.hasStockQuantity,
              max_quantity: maxQuantity,
            };
          })
        : null;
      const validationResponse = validationErrorResponse(res, errors);
      if (validationResponse) return validationResponse;
      const activeAddonCount = Array.isArray(addons)
        ? normalizedAddons!.filter((a: any) => a.is_active).length
        : (
            db
              .prepare(
                'SELECT COUNT(*) as count FROM addons WHERE addon_group_id = ? AND is_active = 1',
              )
              .get(req.params.id) as { count: number }
          ).count;
      const groupFlags = group as { is_required: number; is_active: number };
      const nextRequired =
        is_required === undefined
          ? Boolean(groupFlags.is_required)
          : normalizeBoolean(is_required, false);
      const nextActive =
        is_active === undefined ? Boolean(groupFlags.is_active) : normalizeBoolean(is_active, true);
      const boundsError = validateSelectionBounds(
        effectiveMin,
        effectiveMax,
        activeAddonCount,
        nextRequired,
        { checkActiveAddonCount: nextActive },
      );
      if (boundsError) {
        captureSelectionBoundsRejection();
        return res.status(400).json({ errors: boundsError });
      }
      const taxBehaviorError = invalidTaxBehavior(normalizedAddons || undefined);
      if (taxBehaviorError) {
        captureAddonGroupInputValidation();
        return res.status(400).json({ error: taxBehaviorError });
      }
      const taxCategoryError = invalidTaxCategory(normalizedAddons || undefined);
      if (taxCategoryError) {
        captureAddonGroupInputValidation();
        return res.status(400).json({ error: taxCategoryError });
      }

      const reqName = groupName;
      const hasDescription = hasOwn(req.body, 'description');
      const reqDesc =
        description === undefined || description === null || description === ''
          ? null
          : description;
      const reqReq =
        is_required === undefined ? null : normalizeBoolean(is_required, false) ? 1 : 0;
      const reqMin = min_selection === undefined ? null : effectiveMin;
      const reqMax = max_selection === undefined ? null : effectiveMax;
      const reqAllowMult =
        allow_multiple_quantities === undefined
          ? null
          : normalizeBoolean(allow_multiple_quantities, false)
            ? 1
            : 0;
      const reqSort = sort_order === undefined ? null : order;
      const reqActive = is_active === undefined ? null : normalizeBoolean(is_active, true) ? 1 : 0;
      const actorUserId = String(
        (req as Request & { user?: { userId?: string } }).user?.userId || '',
      );

      const { updated, updatedAddons } = withTxn(() => {
        const addonsBefore = auditAddonSnapshot(db, String(req.params.id));
        db.prepare(`
        UPDATE addon_groups SET name = COALESCE(?, name), description = CASE WHEN ? = 1 THEN ? ELSE description END,
          is_required = COALESCE(?, is_required), min_selection = COALESCE(?, min_selection),
          max_selection = COALESCE(?, max_selection), allow_multiple_quantities = COALESCE(?, allow_multiple_quantities),
          sort_order = COALESCE(?, sort_order), is_active = COALESCE(?, is_active), updated_at = ?
        WHERE id = ?
      `).run(
          reqName,
          hasDescription ? 1 : 0,
          reqDesc,
          reqReq,
          reqMin,
          reqMax,
          reqAllowMult,
          reqSort,
          reqActive,
          now(),
          req.params.id,
        );

        if (normalizedAddons) {
          const touchedIds = new Set<string>();
          const updateAddon = db.prepare(`
          UPDATE addons SET name = ?, price = ?, max_quantity = ?, tax_category_id = ?, tax_behavior = ?,
            inherit_parent_tax_category = ?, track_inventory = ?, low_stock_threshold = ?,
            is_active = ?, sort_order = ?, updated_at = ?
          WHERE id = ? AND addon_group_id = ?
        `);
          const insertAddon = db.prepare(`
          INSERT INTO addons (id, addon_group_id, name, price, max_quantity, tax_category_id, tax_behavior, inherit_parent_tax_category, track_inventory, stock_quantity, low_stock_threshold, is_active, sort_order, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
        `);
          normalizedAddons.forEach((addon: any, index: number) => {
            const addonId = addon.id || randomUUID();
            touchedIds.add(addonId);
            const values = [
              addon.name,
              addon.price,
              addon.max_quantity,
              addon.tax_category_id || null,
              addon.tax_behavior || 'country_default',
              addon.inherit_parent_tax_category !== false ? 1 : 0,
              addon.track_inventory ? 1 : 0,
              addon.low_stock_threshold,
              addon.is_active ? 1 : 0,
              index,
              now(),
            ];
            if (addon.id) {
              updateAddon.run(...values, addonId, req.params.id);
            } else {
              insertAddon.run(addonId, req.params.id, ...values.slice(0, -1), now(), now());
            }
            if (addon.has_stock_quantity) {
              applyAddonStockAdjustment(
                db,
                addonId,
                addon.stock_quantity,
                actorUserId,
                addon.id ? 'manual_adjustment' : 'opening_balance',
              );
            }
          });
          for (const existingAddon of existingAddonRows) {
            if (!touchedIds.has(existingAddon.id) && existingAddon.is_active) {
              db.prepare('UPDATE addons SET is_active = 0, updated_at = ? WHERE id = ?').run(
                now(),
                existingAddon.id,
              );
            }
          }
        }

        const saved = db.prepare('SELECT * FROM addon_groups WHERE id = ?').get(req.params.id) as {
          name: string;
        };
        const addonsAfter = auditAddonSnapshot(db, String(req.params.id));
        const addonsChanged = JSON.stringify(addonsBefore) !== JSON.stringify(addonsAfter);
        const priceChanged = addonsAfter.some((addon) =>
          addonsBefore.some(
            (previous) => previous.id === addon.id && previous.price !== addon.price,
          ),
        );
        recordAudit({
          action: priceChanged ? 'addon.price_changed' : 'addon_group.updated',
          entityId: String(req.params.id),
          entityName: saved.name,
          before: {
            ...(group as Record<string, unknown>),
            ...(addonsChanged ? { addons: addonsBefore } : {}),
          },
          after: { ...saved, ...(addonsChanged ? { addons: addonsAfter } : {}) },
          events: priceChanged ? ['menu.addon_group.updated'] : undefined,
        });

        return {
          updated: db.prepare('SELECT * FROM addon_groups WHERE id = ?').get(req.params.id),
          updatedAddons: db
            .prepare('SELECT * FROM addons WHERE addon_group_id = ?')
            .all(req.params.id),
        };
      });

      res.json({
        addon_group: serializeAddonGroup(Object.assign({}, updated, { addons: updatedAddons })),
      });
    } catch (error: any) {
      res.locals.postHogError = error;
      console.error('[API] Internal error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
);

router.delete(
  '/:id',
  addonGroupWriteRateLimit,
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    try {
      // Soft delete to avoid dangling references in historical records.
      archiveAddonGroupRecord(getDatabase(), String(req.params.id));
      res.json({ message: 'Addon group deleted' });
    } catch (error: any) {
      if (error instanceof AddonInputError) return refuse(res, error);
      res.locals.postHogError = error;
      console.error('[API] Internal error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
);

// Addon management within a group
router.post(
  '/:groupId/addons',
  addonGroupWriteRateLimit,
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const addonId = createAddonRecord(db, String(req.params.groupId), req.body ?? {}, {
        actorUserId: actorOf(req),
      });
      const addon = db.prepare('SELECT * FROM addons WHERE id = ?').get(addonId);
      res.status(201).json({ addon: serializeAddon(addon) });
    } catch (error: any) {
      if (error instanceof AddonInputError) return refuse(res, error);
      res.locals.postHogError = error;
      console.error('[API] Internal error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
);

router.put(
  '/:groupId/addons/:addonId',
  addonGroupWriteRateLimit,
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const addonId = String(req.params.addonId);
      updateAddonRecord(db, String(req.params.groupId), addonId, req.body ?? {}, {
        actorUserId: actorOf(req),
      });
      const updated = db.prepare('SELECT * FROM addons WHERE id = ?').get(addonId);
      res.json({ addon: serializeAddon(updated) });
    } catch (error: any) {
      if (error instanceof AddonInputError) return refuse(res, error);
      res.locals.postHogError = error;
      console.error('[API] Internal error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
);

router.delete(
  '/:groupId/addons/:addonId',
  addonGroupWriteRateLimit,
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    try {
      archiveAddonRecord(getDatabase(), String(req.params.groupId), String(req.params.addonId));
      res.json({ message: 'Addon deleted' });
    } catch (error: any) {
      if (error instanceof AddonInputError) return refuse(res, error);
      res.locals.postHogError = error;
      console.error('[API] Internal error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
);

export const addonGroupRoutes = router;
