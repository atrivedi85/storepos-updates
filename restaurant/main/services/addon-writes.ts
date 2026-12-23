import { randomUUID } from 'node:crypto';
import { getDatabase, getSettingValue, now, withTxn } from '../db';
import { recordAudit } from './audit-log';
import { adjustProductStock } from './inventory';
import { getActiveCountryPack, hasConfiguredTaxCategories } from './tax';

/**
 * Add-on groups ("modifiers") and their add-ons: the validation and writes shared by the
 * add-on routes and the assistant's confirmed proposals.
 */
const VALID_TAX_BEHAVIORS = ['country_default', 'inclusive', 'exclusive', 'exempt'];

export type FieldErrors = Record<string, string[]>;

/** A refused write. `kind` tells the route which diagnostic it records. */
export class AddonInputError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error: string } | { errors: FieldErrors },
    readonly kind?: 'input' | 'bounds',
  ) {
    super('error' in body ? body.error : (Object.values(body.errors)[0]?.[0] ?? 'Invalid add-on'));
  }
}

type AddonWriteOptions = {
  actorUserId?: string;
  audit?: Pick<Parameters<typeof recordAudit>[0], 'actor' | 'source'>;
  auditDetails?: Record<string, unknown>;
};

type Db = ReturnType<typeof getDatabase>;

function assertNoFieldErrors(errors: FieldErrors): void {
  if (Object.keys(errors).length > 0) throw new AddonInputError(400, { errors }, 'input');
}

function assertTaxFields(addons: Record<string, unknown>[]): void {
  const problem = invalidTaxBehavior(addons) ?? invalidTaxCategory(addons);
  if (problem) throw new AddonInputError(400, { error: problem }, 'input');
}

export function hasOwn(body: Record<string, unknown>, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, field);
}

export function toBoolean(value: unknown): boolean {
  return value === true || value === 1;
}

export function normalizeBoolean(value: unknown, defaultValue = true): boolean {
  if (value === undefined || value === null || value === '') return defaultValue;
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'y'].includes(normalized)) return true;
    if (['false', '0', 'no', 'n'].includes(normalized)) return false;
  }
  return Boolean(value);
}

export function parseName(value: unknown, field: string, errors: FieldErrors): string {
  if (typeof value !== 'string' || value.trim() === '') {
    errors[field] = [`${field} is required`];
    return '';
  }
  return value.trim();
}

export function parseNonNegativeNumber(
  value: unknown,
  field: string,
  errors: FieldErrors,
  defaultValue?: number,
): number {
  if ((value === undefined || value === null || value === '') && defaultValue !== undefined)
    return defaultValue;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    errors[field] = [`${field} must be a finite non-negative number`];
    return defaultValue ?? 0;
  }
  return numeric;
}

export function parseNonNegativeInteger(
  value: unknown,
  field: string,
  errors: FieldErrors,
  defaultValue: number,
): number {
  if (value === undefined || value === null || value === '') return defaultValue;
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < 0) {
    errors[field] = [`${field} must be a non-negative integer`];
    return defaultValue;
  }
  return numeric;
}

export function parseNullablePositiveInteger(
  value: unknown,
  field: string,
  errors: FieldErrors,
  defaultValue: number | null = null,
): number | null {
  if (value === undefined) return defaultValue;
  if (value === null || value === '') return null;
  const numeric =
    typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')
      ? Number(value)
      : Number.NaN;
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    errors[field] = [`${field} must be a positive integer or null`];
    return defaultValue;
  }
  return numeric;
}

interface AddonInventoryFields {
  track_inventory: boolean;
  stock_quantity: number;
  low_stock_threshold: number;
  /** False when the caller omitted stock, so an update keeps the stored quantity. */
  hasStockQuantity: boolean;
}

/** Falls back to the stored row so an omitted field keeps its current value on update. */
export function parseAddonInventoryFields(
  addon: Record<string, unknown>,
  prefix: string,
  errors: FieldErrors,
  existing?: Record<string, unknown>,
): AddonInventoryFields {
  const field = (name: string) => (prefix ? `${prefix}.${name}` : name);
  const track_inventory = hasOwn(addon ?? {}, 'track_inventory')
    ? normalizeBoolean(addon?.track_inventory, false)
    : Boolean(Number(existing?.track_inventory ?? 0));
  return {
    track_inventory,
    stock_quantity: parseNonNegativeNumber(
      addon?.stock_quantity,
      field('stock_quantity'),
      errors,
      Number(existing?.stock_quantity ?? 0),
    ),
    low_stock_threshold: parseNonNegativeNumber(
      addon?.low_stock_threshold,
      field('low_stock_threshold'),
      errors,
      Number(existing?.low_stock_threshold ?? 0),
    ),
    hasStockQuantity:
      hasOwn(addon ?? {}, 'stock_quantity') &&
      addon?.stock_quantity !== null &&
      addon?.stock_quantity !== undefined,
  };
}

/**
 * A stock change is a ledger event, never a silent overwrite: the add-on pool has
 * to reconcile against its own movements or restore validation rejects the store.
 */
export function applyAddonStockAdjustment(
  db: ReturnType<typeof getDatabase>,
  addonId: string,
  requestedStock: number,
  actorUserId: string,
  referenceType: 'opening_balance' | 'manual_adjustment',
): void {
  const current = db.prepare('SELECT stock_quantity FROM addons WHERE id = ?').get(addonId) as
    | { stock_quantity?: number }
    | undefined;
  if (!current) return;
  const quantityDelta = requestedStock - Number(current.stock_quantity ?? 0);
  if (quantityDelta === 0) return;
  adjustProductStock(db, {
    productId: null,
    addonId,
    quantityDelta,
    movementType: 'adjustment',
    referenceType,
    referenceId: addonId,
    reason:
      referenceType === 'opening_balance' ? 'Opening add-on stock' : 'Manual add-on stock update',
    actorUserId,
  });
}

export function invalidTaxBehavior(addons: any[] | undefined): string | null {
  if (!Array.isArray(addons)) return null;
  for (const addon of addons) {
    if (
      addon?.tax_behavior !== undefined &&
      addon.tax_behavior !== null &&
      !VALID_TAX_BEHAVIORS.includes(addon.tax_behavior)
    ) {
      return `tax_behavior must be one of: ${VALID_TAX_BEHAVIORS.join(', ')}`;
    }
  }
  return null;
}

export function invalidTaxCategory(addons: any[] | undefined): string | null {
  if (!Array.isArray(addons)) return null;
  const country = getSettingValue('country') || '';
  const businessType = getSettingValue('business_type') || 'restaurant';
  const pack = getActiveCountryPack(country);
  for (const addon of addons) {
    const categoryId = addon?.tax_category_id;
    if (categoryId === null || categoryId === undefined || categoryId === '') continue;
    if (typeof categoryId !== 'string') return 'tax_category_id must be a string or null';
    if (!hasConfiguredTaxCategories(pack, businessType)) {
      return `No configured tax categories are available for country ${country} and business type ${businessType}`;
    }
    if (!pack.categories.some((category) => category.id === categoryId)) {
      return `Unknown tax_category_id "${categoryId}" for country ${country}`;
    }
  }
  return null;
}

export function effectiveMinSelection(isRequired: boolean | number, minSelection: number): number {
  const min = Number(minSelection) || 0;
  return Boolean(isRequired) ? Math.max(1, min) : min;
}

export function validateSelectionBounds(
  minSelection: number,
  maxSelection: number,
  activeAddonCount: number,
  isRequired: boolean | number = false,
  options: { checkActiveAddonCount?: boolean } = {},
): Record<string, string[]> | null {
  const requiredMin = effectiveMinSelection(isRequired, minSelection);
  if (requiredMin > maxSelection) {
    return { min_selection: ['Minimum selection cannot exceed maximum selection'] };
  }
  if (options.checkActiveAddonCount !== false && requiredMin > activeAddonCount) {
    return {
      min_selection: [
        `Minimum selection cannot exceed the number of active add-ons (${activeAddonCount})`,
      ],
    };
  }
  return null;
}

// Guards against deactivating/deleting the last addon(s) that a group's effective min_selection depends on.
export function wouldBreakMinSelection(
  db: ReturnType<typeof getDatabase>,
  groupId: string,
  excludeAddonId: string,
): Record<string, string[]> | null {
  const group = db
    .prepare('SELECT is_required, min_selection FROM addon_groups WHERE id = ?')
    .get(groupId) as { is_required: number; min_selection: number } | undefined;
  if (!group) return null;

  const remaining = (
    db
      .prepare(
        'SELECT COUNT(*) as count FROM addons WHERE addon_group_id = ? AND is_active = 1 AND id != ?',
      )
      .get(groupId, excludeAddonId) as { count: number }
  ).count;

  const requiredMin = effectiveMinSelection(group.is_required, group.min_selection);
  if (remaining < requiredMin) {
    return {
      min_selection: [
        `Cannot remove this addon — only ${remaining} would remain active, below the group's minimum selection of ${requiredMin}. Lower the minimum selection first.`,
      ],
    };
  }
  return null;
}

export function auditAddonSnapshot(db: ReturnType<typeof getDatabase>, groupId: string) {
  return db
    .prepare(
      'SELECT id, name, price, max_quantity, is_active FROM addons WHERE addon_group_id = ? ORDER BY id',
    )
    .all(groupId) as {
    id: string;
    name: string;
    price: number;
    max_quantity: number | null;
    is_active: number;
  }[];
}

/** Validates and inserts one add-on group with its add-ons; returns the new id. */
export function createAddonGroupRecord(
  db: Db,
  body: Record<string, unknown>,
  options: AddonWriteOptions = {},
): string {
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
  } = body as Record<string, any>;

  const errors: FieldErrors = {};
  const groupName = parseName(name, 'name', errors);
  const min = parseNonNegativeInteger(min_selection, 'min_selection', errors, 0);
  const max = parseNonNegativeInteger(max_selection, 'max_selection', errors, 1);
  const order = parseNonNegativeInteger(sort_order, 'sort_order', errors, 0);
  if (addons !== undefined && !Array.isArray(addons)) {
    errors.addons = ['addons must be an array'];
  }
  const normalizedAddons = Array.isArray(addons)
    ? addons.map((addon: any, index: number) => {
        const addonErrors: FieldErrors = {};
        const addonName = parseName(addon?.name, `addons.${index}.name`, addonErrors);
        const price = parseNonNegativeNumber(addon?.price, `addons.${index}.price`, addonErrors, 0);
        const inventory = parseAddonInventoryFields(addon, `addons.${index}`, addonErrors);
        const maxQuantity = parseNullablePositiveInteger(
          addon?.max_quantity,
          `addons.${index}.max_quantity`,
          addonErrors,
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
    : [];
  const activeAddonCount = normalizedAddons.filter((a: any) => a.is_active).length;
  const isRequired = normalizeBoolean(is_required, false);
  assertNoFieldErrors(errors);
  const boundsError = validateSelectionBounds(min, max, activeAddonCount, isRequired);
  if (boundsError) throw new AddonInputError(400, { errors: boundsError }, 'bounds');
  assertTaxFields(normalizedAddons);

  const actorUserId = options.actorUserId ?? '';
  const groupId = randomUUID();
  withTxn(() => {
    db.prepare(`
        INSERT INTO addon_groups (id, name, description, is_required, min_selection, max_selection, allow_multiple_quantities, sort_order, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
      groupId,
      groupName,
      description || null,
      normalizeBoolean(is_required, false) ? 1 : 0,
      min,
      max,
      normalizeBoolean(allow_multiple_quantities, false) ? 1 : 0,
      order,
      normalizeBoolean(is_active, true) ? 1 : 0,
      now(),
      now(),
    );

    if (normalizedAddons.length > 0) {
      const insertAddon = db.prepare(`
          INSERT INTO addons (id, addon_group_id, name, price, max_quantity, tax_category_id, tax_behavior, inherit_parent_tax_category, track_inventory, stock_quantity, low_stock_threshold, is_active, sort_order, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
        `);
      normalizedAddons.forEach((addon: any, index: number) => {
        const addonId = randomUUID();
        insertAddon.run(
          addonId,
          groupId,
          addon.name,
          addon.price || 0,
          addon.max_quantity,
          addon.tax_category_id || null,
          addon.tax_behavior || 'country_default',
          addon.inherit_parent_tax_category !== false ? 1 : 0,
          addon.track_inventory ? 1 : 0,
          addon.low_stock_threshold,
          addon.is_active ? 1 : 0,
          index,
          now(),
          now(),
        );
        if (addon.has_stock_quantity) {
          applyAddonStockAdjustment(
            db,
            addonId,
            addon.stock_quantity,
            actorUserId,
            'opening_balance',
          );
        }
      });
    }

    recordAudit({
      action: 'addon_group.created',
      entityId: groupId,
      entityName: groupName,
      details: { addons: auditAddonSnapshot(db, groupId), ...options.auditDetails },
      ...options.audit,
    });
  });
  return groupId;
}

/** Validates and inserts one add-on in an active group; returns the new id. */
export function createAddonRecord(
  db: Db,
  groupId: string,
  body: Record<string, unknown>,
  options: AddonWriteOptions = {},
): string {
  const {
    name,
    price,
    tax_category_id,
    tax_behavior,
    inherit_parent_tax_category,
    max_quantity,
    is_active,
    sort_order,
  } = body as Record<string, any>;

  const errors: FieldErrors = {};
  const addonName = parseName(name, 'name', errors);
  const addonPrice = parseNonNegativeNumber(price, 'price', errors);
  const addonActive = normalizeBoolean(is_active, true);
  const addonSort = parseNonNegativeInteger(sort_order, 'sort_order', errors, 0);
  const inventory = parseAddonInventoryFields(body, '', errors);
  const maxQuantity = parseNullablePositiveInteger(max_quantity, 'max_quantity', errors);
  assertNoFieldErrors(errors);
  assertTaxFields([{ tax_behavior, tax_category_id }]);

  const group = db.prepare('SELECT * FROM addon_groups WHERE id = ?').get(groupId);
  if (!group) {
    throw new AddonInputError(404, { error: 'Addon group not found' });
  }
  if (!(group as any).is_active) {
    throw new AddonInputError(400, { error: 'Cannot add add-ons to an inactive group' }, 'input');
  }
  if (addonActive) {
    const activeAddonCount =
      (
        db
          .prepare(
            'SELECT COUNT(*) as count FROM addons WHERE addon_group_id = ? AND is_active = 1',
          )
          .get(groupId) as { count: number }
      ).count + 1;
    const boundsError = validateSelectionBounds(
      (group as any).min_selection,
      (group as any).max_selection,
      activeAddonCount,
      (group as { is_required: number }).is_required,
    );
    if (boundsError) {
      throw new AddonInputError(400, { errors: boundsError }, 'bounds');
    }
  }

  const addonId = randomUUID();
  withTxn(() => {
    db.prepare(`
        INSERT INTO addons (id, addon_group_id, name, price, max_quantity, tax_category_id, tax_behavior, inherit_parent_tax_category, track_inventory, stock_quantity, low_stock_threshold, is_active, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
      `).run(
      addonId,
      groupId,
      addonName,
      addonPrice,
      maxQuantity,
      tax_category_id || null,
      tax_behavior || 'country_default',
      inherit_parent_tax_category !== false ? 1 : 0,
      inventory.track_inventory ? 1 : 0,
      inventory.low_stock_threshold,
      addonActive ? 1 : 0,
      addonSort,
      now(),
      now(),
    );
    if (inventory.hasStockQuantity) {
      applyAddonStockAdjustment(
        db,
        addonId,
        inventory.stock_quantity,
        options.actorUserId ?? '',
        'opening_balance',
      );
    }
    recordAudit({
      action: 'addon.created',
      entityId: addonId,
      entityName: addonName,
      details: { addon_group_id: groupId, price: addonPrice, ...options.auditDetails },
      ...options.audit,
      eventData: { addon_group_id: groupId },
    });
  });
  return addonId;
}

/** Validates and saves edits of one add-on in an active group. */
export function updateAddonRecord(
  db: Db,
  groupId: string,
  addonId: string,
  body: Record<string, unknown>,
  options: AddonWriteOptions = {},
): void {
  const {
    name,
    price,
    tax_category_id,
    tax_behavior,
    inherit_parent_tax_category,
    max_quantity,
    is_active,
    sort_order,
  } = body as Record<string, any>;

  const errors: FieldErrors = {};
  const addonName = name === undefined ? null : parseName(name, 'name', errors);
  const addonPrice = price === undefined ? null : parseNonNegativeNumber(price, 'price', errors);
  const addonSort =
    sort_order === undefined ? null : parseNonNegativeInteger(sort_order, 'sort_order', errors, 0);
  const addonActive = is_active === undefined ? null : normalizeBoolean(is_active, true);
  const inventory = parseAddonInventoryFields(body, '', errors);
  const maxQuantity = parseNullablePositiveInteger(max_quantity, 'max_quantity', errors);
  assertNoFieldErrors(errors);
  assertTaxFields([{ tax_behavior, tax_category_id }]);

  const addon = db
    .prepare('SELECT * FROM addons WHERE id = ? AND addon_group_id = ?')
    .get(addonId, groupId) as { is_active: number } | undefined;
  if (!addon) {
    throw new AddonInputError(404, { error: 'Addon not found' });
  }
  const group = db.prepare('SELECT * FROM addon_groups WHERE id = ?').get(groupId);
  if (!group || !(group as any).is_active) {
    throw new AddonInputError(
      400,
      { error: 'Cannot update add-ons for an inactive group' },
      'input',
    );
  }

  const hasTaxCategoryId = 'tax_category_id' in body;
  withTxn(() => {
    const current = db
      .prepare('SELECT is_active FROM addons WHERE id = ? AND addon_group_id = ?')
      .get(addonId, groupId) as { is_active: number } | undefined;
    if (!current) throw new AddonInputError(404, { error: 'Addon not found' });
    if (addonActive === false && current.is_active) {
      const boundsError = wouldBreakMinSelection(db, groupId, addonId);
      if (boundsError) throw new AddonInputError(400, { errors: boundsError }, 'bounds');
    }

    db.prepare(`
        UPDATE addons SET name = COALESCE(?, name), price = COALESCE(?, price),
          max_quantity = CASE WHEN ? = 1 THEN ? ELSE max_quantity END,
          tax_category_id = CASE WHEN ? = 1 THEN ? ELSE tax_category_id END,
          tax_behavior = COALESCE(?, tax_behavior),
          inherit_parent_tax_category = COALESCE(?, inherit_parent_tax_category),
          track_inventory = COALESCE(?, track_inventory),
          low_stock_threshold = COALESCE(?, low_stock_threshold),
          is_active = COALESCE(?, is_active), sort_order = COALESCE(?, sort_order)
        WHERE id = ?
      `).run(
      addonName,
      addonPrice,
      hasOwn(body, 'max_quantity') ? 1 : 0,
      maxQuantity,
      hasTaxCategoryId ? 1 : 0,
      tax_category_id,
      tax_behavior,
      inherit_parent_tax_category === undefined ? null : inherit_parent_tax_category ? 1 : 0,
      hasOwn(body, 'track_inventory') ? (inventory.track_inventory ? 1 : 0) : null,
      hasOwn(body, 'low_stock_threshold') &&
        body.low_stock_threshold !== null &&
        body.low_stock_threshold !== undefined
        ? inventory.low_stock_threshold
        : null,
      addonActive === null ? null : addonActive ? 1 : 0,
      addonSort,
      addonId,
    );
    if (inventory.hasStockQuantity) {
      applyAddonStockAdjustment(
        db,
        addonId,
        inventory.stock_quantity,
        options.actorUserId ?? '',
        'manual_adjustment',
      );
    }
    const saved = db.prepare('SELECT * FROM addons WHERE id = ?').get(addonId) as {
      name: string;
      price: number;
    };
    recordAudit({
      action:
        Number((addon as { price?: number }).price) !== Number(saved.price)
          ? 'addon.price_changed'
          : 'addon.updated',
      entityId: addonId,
      entityName: saved.name,
      before: addon as unknown as Record<string, unknown>,
      after: saved,
      details: options.auditDetails,
      ...options.audit,
      eventData: { addon_group_id: groupId },
    });
  });
}

/** Switches one add-on off (soft delete), unless its group would fall below its minimum choice. */
export function archiveAddonRecord(
  db: Db,
  groupId: string,
  addonId: string,
  options: AddonWriteOptions = {},
): void {
  const group = db.prepare('SELECT * FROM addon_groups WHERE id = ?').get(groupId) as
    | { is_active: number }
    | undefined;
  if (!group || !group.is_active) {
    throw new AddonInputError(
      400,
      { error: 'Cannot delete add-ons from an inactive group' },
      'input',
    );
  }
  withTxn(() => {
    const addon = db
      .prepare('SELECT name, is_active FROM addons WHERE id = ? AND addon_group_id = ?')
      .get(addonId, groupId) as { name: string; is_active: number } | undefined;
    if (!addon) throw new AddonInputError(404, { error: 'Addon not found' });
    if (addon.is_active) {
      const boundsError = wouldBreakMinSelection(db, groupId, addonId);
      if (boundsError) throw new AddonInputError(400, { errors: boundsError }, 'bounds');
    }
    db.prepare('UPDATE addons SET is_active = 0, updated_at = ? WHERE id = ?').run(now(), addonId);
    recordAudit({
      action: 'addon.archived',
      entityId: addonId,
      entityName: addon.name,
      details: options.auditDetails,
      eventData: { addon_group_id: groupId },
      ...options.audit,
    });
  });
}

/** Switches a whole group off (soft delete); its rows stay for old orders. */
export function archiveAddonGroupRecord(
  db: Db,
  groupId: string,
  options: AddonWriteOptions = {},
): void {
  const group = db.prepare('SELECT name FROM addon_groups WHERE id = ?').get(groupId) as
    | { name: string }
    | undefined;
  if (!group) throw new AddonInputError(404, { error: 'Addon group not found' });
  withTxn(() => {
    db.prepare('UPDATE addon_groups SET is_active = 0, updated_at = ? WHERE id = ?').run(
      now(),
      groupId,
    );
    recordAudit({
      action: 'addon_group.archived',
      entityId: groupId,
      entityName: group.name,
      details: options.auditDetails,
      ...options.audit,
    });
  });
}

/** Links or unlinks one group on one item and records it as an edit of that item. */
export function setProductAddonGroupLink(
  db: Db,
  productId: string,
  groupId: string,
  linked: boolean,
  options: AddonWriteOptions & { timestamp?: string } = {},
): void {
  const product = db
    .prepare('SELECT name FROM products WHERE id = ? AND deleted_at IS NULL')
    .get(productId) as { name: string } | undefined;
  if (!product) throw new AddonInputError(404, { error: 'Product not found' });
  const group = db.prepare('SELECT name, is_active FROM addon_groups WHERE id = ?').get(groupId) as
    | { name: string; is_active: number }
    | undefined;
  if (!group || (linked && !group.is_active)) {
    throw new AddonInputError(404, { error: 'Addon group not found' });
  }
  withTxn(() => {
    const result = linked
      ? db
          .prepare(
            'INSERT OR IGNORE INTO addon_group_product (addon_group_id, product_id) VALUES (?, ?)',
          )
          .run(groupId, productId)
      : db
          .prepare('DELETE FROM addon_group_product WHERE addon_group_id = ? AND product_id = ?')
          .run(groupId, productId);
    if (result.changes !== 1) {
      throw new AddonInputError(409, {
        error: linked ? 'This item already has that add-on group' : 'That link no longer exists',
      });
    }
    db.prepare('UPDATE products SET updated_at = ? WHERE id = ?').run(
      options.timestamp ?? now(),
      productId,
    );
    recordAudit({
      action: 'product.updated',
      entityId: productId,
      entityName: product.name,
      details: {
        [linked ? 'addon_group_added' : 'addon_group_removed']: group.name,
        addon_group_id: groupId,
        ...options.auditDetails,
      },
      ...options.audit,
    });
  });
}
