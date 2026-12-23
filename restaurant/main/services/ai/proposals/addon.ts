import type { AiProposalChange, AiProposalRecord, AiToolId } from '../../../../shared/ai';
import { containsUnsupportedClaim } from '../../../../shared/ai';
import { getDatabase } from '../../../db';
import {
  AddonInputError,
  archiveAddonGroupRecord,
  archiveAddonRecord,
  createAddonGroupRecord,
  createAddonRecord,
  effectiveMinSelection,
  setProductAddonGroupLink,
  updateAddonRecord,
} from '../../addon-writes';
import { AiError } from '../../ai-error';
import { normalizePrice } from './product';
import { auditSource, isPrimitiveOrNull, readRecordObject, readText } from './shared';
import type { ProposalAdapter, ProposalValue } from './types';

/** Add-on groups are called modifiers by many owners; both adapters live here. */
const MAX_NAME = 120;
const MAX_ADDONS = 25;
const GROUP_KEYS = new Set([
  'product_id',
  'addon_group_id',
  'name',
  'addons',
  'is_required',
  'max_selection',
]);
const ADDON_KEYS = new Set(['addon_group_id', 'name', 'price']);
const EDIT_FIELDS = new Set(['name', 'price']);
const CLAIM_MESSAGE =
  'Generated text contains an unverified dietary, allergen, nutrition, origin, or health claim';

type GroupRow = {
  id: string;
  name: string;
  is_required: number;
  min_selection: number;
  max_selection: number;
  is_active: number;
  updated_at: string | null;
};
type AddonRow = {
  id: string;
  addon_group_id: string;
  name: string;
  price: number;
  is_active: number;
  updated_at: string | null;
  group_name: string;
  group_active: number;
};
type Choice = { name: string; price: number };

/** Runs a shared add-on write and passes its own plain message on. */
function fromInput<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof AddonInputError) throw new AiError(error.status, error.message);
    throw error;
  }
}

const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

function loadGroup(groupId: string): GroupRow {
  const row = getDatabase()
    .prepare(
      'SELECT id, name, is_required, min_selection, max_selection, is_active, updated_at FROM addon_groups WHERE id = ? AND is_active = 1',
    )
    .get(groupId) as GroupRow | undefined;
  if (!row) throw new AiError(409, `Add-on group ${groupId} no longer exists`);
  return row;
}

function loadAddon(addonId: string): AddonRow {
  const row = getDatabase()
    .prepare(
      `SELECT a.id, a.addon_group_id, a.name, a.price, a.is_active, a.updated_at,
              g.name AS group_name, g.is_active AS group_active
       FROM addons a JOIN addon_groups g ON g.id = a.addon_group_id WHERE a.id = ?`,
    )
    .get(addonId) as AddonRow | undefined;
  if (!row || !row.is_active || !row.group_active) {
    throw new AiError(409, `Add-on ${addonId} no longer exists`);
  }
  return row;
}

function groupChoices(groupId: string): Choice[] {
  return getDatabase()
    .prepare(
      'SELECT name, price FROM addons WHERE addon_group_id = ? AND is_active = 1 ORDER BY sort_order, name',
    )
    .all(groupId) as Choice[];
}

/** Items that show a group now: linked themselves, or through their category. */
function itemsWithGroup(groupId: string): number {
  const row = getDatabase()
    .prepare(
      `SELECT COUNT(*) AS n FROM products p WHERE p.deleted_at IS NULL AND (
         EXISTS (SELECT 1 FROM addon_group_product l WHERE l.product_id = p.id AND l.addon_group_id = ?)
         OR EXISTS (SELECT 1 FROM category_addon_groups c WHERE c.category_id = p.category_id AND c.addon_group_id = ?))`,
    )
    .get(groupId, groupId) as { n: number };
  return Number(row.n);
}

function assertNameFree(groupId: string, name: string, ownId?: string): void {
  const taken = getDatabase()
    .prepare('SELECT id, name FROM addons WHERE addon_group_id = ? AND is_active = 1')
    .all(groupId) as { id: string; name: string }[];
  if (taken.some((addon) => addon.id !== ownId && sameName(addon.name, name))) {
    throw new AiError(409, 'This add-on group already has an add-on with that name');
  }
}

/** The groups an item already shows, so one is never offered to a guest twice. */
function groupsOnProduct(productId: string): { id: string; name: string }[] {
  return getDatabase()
    .prepare(
      `SELECT g.id, g.name FROM addon_groups g WHERE g.is_active = 1 AND (
         g.id IN (SELECT addon_group_id FROM addon_group_product WHERE product_id = ?)
         OR g.id IN (SELECT c.addon_group_id FROM category_addon_groups c
                     JOIN products p ON p.category_id = c.category_id WHERE p.id = ?))`,
    )
    .all(productId, productId) as { id: string; name: string }[];
}

function readChoices(raw: unknown): Choice[] {
  let list = raw;
  // A stored proposal holds the choices as JSON text, because records are flat.
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_ADDONS) {
    throw new AiError(400, `An add-on group needs 1-${MAX_ADDONS} add-ons`);
  }
  const choices = list.map((entry) => {
    const item = readRecordObject(entry, new Set(['name', 'price']), 'Add-on');
    return {
      name: readText(item.name, 'Add-on name', MAX_NAME, { required: true })!,
      price: normalizePrice(item.price),
    };
  });
  choices.forEach((choice, index) => {
    if (choices.findIndex((other) => sameName(other.name, choice.name)) !== index) {
      throw new AiError(400, `Two add-ons are both named "${choice.name}"`);
    }
  });
  return choices;
}

function normalizeGroupRecord(tool: AiToolId, raw: unknown): AiProposalRecord {
  if (tool !== 'catalog.addon_group.add') {
    throw new AiError(403, `Prohibited AI tool target: ${tool} cannot add add-on groups`);
  }
  const item = readRecordObject(raw, GROUP_KEYS, 'Add-on group');
  const productId = readText(item.product_id, 'product_id', 128, { required: true })!;
  const product = getDatabase()
    .prepare('SELECT 1 FROM products WHERE id = ? AND deleted_at IS NULL')
    .get(productId);
  if (!product) throw new AiError(404, `Product ${productId} was not found`);
  const onProduct = groupsOnProduct(productId);

  const existingId = readText(item.addon_group_id, 'addon_group_id', 128);
  if (existingId) {
    const group = loadGroup(existingId);
    if (onProduct.some((entry) => entry.id === existingId || sameName(entry.name, group.name))) {
      throw new AiError(409, 'This item already has that add-on group');
    }
    const addons = JSON.stringify(groupChoices(existingId));
    // The stored card is what the person checked; a group edited since then is proposed again.
    if (typeof item.addons === 'string' && item.addons !== addons) {
      throw new AiError(409, `Conflict: add-on group ${group.name} changed after this proposal`);
    }
    return {
      name: group.name,
      product_id: productId,
      addon_group_id: existingId,
      addons,
      is_required: effectiveMinSelection(group.is_required, group.min_selection) > 0,
      max_selection: group.max_selection,
    };
  }

  const name = readText(item.name, 'Add-on group name', MAX_NAME, { required: true })!;
  if (onProduct.some((entry) => sameName(entry.name, name))) {
    throw new AiError(409, 'This item already has an add-on group with that name');
  }
  const choices = readChoices(item.addons);
  const required = item.is_required ?? false;
  if (typeof required !== 'boolean') throw new AiError(400, 'is_required must be true or false');
  const max = item.max_selection ?? 1;
  if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > choices.length) {
    throw new AiError(400, `max_selection must be from 1 to ${choices.length}`);
  }
  return {
    name,
    product_id: productId,
    addon_group_id: null,
    addons: JSON.stringify(choices),
    is_required: required,
    max_selection: max,
  };
}

/**
 * Linking a group stamps the item, like the Products screen does. This person's other waiting
 * cards for the item were made from the same version, so they keep working.
 */
function carryWaitingEdits(userId: string, productId: string, from: string | null, to: string) {
  const db = getDatabase();
  const rows = db
    .prepare("SELECT id, changes_json FROM ai_proposals WHERE user_id = ? AND status = 'pending'")
    .all(userId) as { id: string; changes_json: string }[];
  for (const row of rows) {
    const changes = JSON.parse(row.changes_json) as AiProposalChange[];
    const stale = changes.filter(
      (change) =>
        change.entityType === 'product' &&
        change.entityId === productId &&
        change.expectedUpdatedAt === from,
    );
    if (stale.length === 0) continue;
    for (const change of stale) change.expectedUpdatedAt = to;
    db.prepare('UPDATE ai_proposals SET changes_json = ? WHERE id = ?').run(
      JSON.stringify(changes),
      row.id,
    );
  }
}

const productStamp = (productId: string): string | null =>
  (
    getDatabase().prepare('SELECT updated_at FROM products WHERE id = ?').get(productId) as
      | { updated_at: string | null }
      | undefined
  )?.updated_at ?? null;

const usedInOrders = (sql: string, id: string): boolean =>
  Boolean(getDatabase().prepare(sql).get(id));

/** A new add-on group on one item, or a group the restaurant already has put on one more item. */
export const addonGroupAdapter: ProposalAdapter = {
  entityType: 'addon_group',
  allowsTarget: (tool, field) => tool === 'catalog.addon_group.add' && field === 'record',
  isKnownField: (field) => field === 'record',
  requiredPermissions: () => ['catalog.manage'],
  normalizeRecord: normalizeGroupRecord,
  normalizeEdit() {
    throw new AiError(400, 'Add-on groups can only be added');
  },
  current() {
    throw new AiError(400, 'Add-on groups can only be added');
  },
  versionKey: (change) => `addon_group:${change.entityId}`,
  write() {
    throw new AiError(400, 'Add-on groups can only be added');
  },
  labels(change) {
    const id = change.record?.product_id;
    if (typeof id !== 'string') return {};
    const row = getDatabase().prepare('SELECT name FROM products WHERE id = ?').get(id) as
      | { name: string }
      | undefined;
    return row ? { [id]: row.name } : {};
  },
  create(change, ctx) {
    const record = change.record ?? {};
    const db = getDatabase();
    const source = auditSource(ctx);
    const productId = String(record.product_id);
    let groupId = typeof record.addon_group_id === 'string' ? record.addon_group_id : '';
    const stamp = productStamp(productId);
    // Two new groups of one proposal could share a name, so the check runs again here.
    if (groupsOnProduct(productId).some((entry) => sameName(entry.name, String(record.name)))) {
      throw new AiError(409, 'This item already has an add-on group with that name');
    }
    if (!groupId) {
      const choices = readChoices(record.addons);
      groupId = fromInput(() =>
        createAddonGroupRecord(
          db,
          {
            name: record.name,
            is_required: record.is_required,
            min_selection: record.is_required ? 1 : 0,
            max_selection: record.max_selection,
            addons: choices,
          },
          { actorUserId: ctx.userId, ...source },
        ),
      );
    }
    fromInput(() =>
      setProductAddonGroupLink(db, productId, groupId, true, {
        ...source,
        timestamp: ctx.timestamp,
      }),
    );
    carryWaitingEdits(ctx.userId, productId, stamp, ctx.timestamp);
    const group = loadGroup(groupId);
    return {
      entityId: groupId,
      updatedAt: group.updated_at ?? ctx.timestamp,
      entityName: group.name,
    };
  },
  assertArchivable(change) {
    const db = getDatabase();
    const record = change.record ?? {};
    const linked = db
      .prepare('SELECT 1 FROM addon_group_product WHERE addon_group_id = ? AND product_id = ?')
      .get(change.entityId, record.product_id);
    if (!linked) throw new AiError(409, 'Cannot undo: this add-on group changed afterwards');
    // An existing group is only taken off the item again; the group itself stays.
    if (record.addon_group_id) return;
    const group = db
      .prepare('SELECT name, is_active, updated_at FROM addon_groups WHERE id = ?')
      .get(change.entityId) as Pick<GroupRow, 'name' | 'is_active' | 'updated_at'> | undefined;
    if (
      !group ||
      !group.is_active ||
      group.name !== record.name ||
      group.updated_at !== change.expectedUpdatedAt ||
      JSON.stringify(groupChoices(change.entityId)) !== record.addons
    ) {
      throw new AiError(409, 'Cannot undo: this add-on group changed afterwards');
    }
    const elsewhere = db
      .prepare(
        `SELECT 1 FROM addon_group_product WHERE addon_group_id = ? AND product_id != ?
         UNION ALL SELECT 1 FROM category_addon_groups WHERE addon_group_id = ? LIMIT 1`,
      )
      .get(change.entityId, record.product_id, change.entityId);
    if (
      elsewhere ||
      usedInOrders(
        `SELECT 1 FROM order_item_addons o JOIN addons a ON a.id = o.addon_id
         WHERE a.addon_group_id = ? LIMIT 1`,
        change.entityId,
      )
    ) {
      throw new AiError(409, 'Cannot undo: this add-on group is used elsewhere or was ordered');
    }
  },
  archive(change, ctx) {
    const db = getDatabase();
    const record = change.record ?? {};
    const source = auditSource(ctx);
    const productId = String(record.product_id);
    const stamp = productStamp(productId);
    fromInput(() => {
      setProductAddonGroupLink(db, productId, change.entityId, false, {
        ...source,
        timestamp: ctx.timestamp,
      });
      if (!record.addon_group_id) archiveAddonGroupRecord(db, change.entityId, source);
    });
    carryWaitingEdits(ctx.userId, productId, stamp, ctx.timestamp);
  },
};

/** One add-on (choice) of a group: added, renamed or given a new price. */
export const addonAdapter: ProposalAdapter = {
  entityType: 'addon',
  allowsTarget: (tool, field) =>
    tool === 'catalog.addon.save' && (field === 'record' || EDIT_FIELDS.has(field)),
  isKnownField: (field) => field === 'record' || EDIT_FIELDS.has(field),
  requiredPermissions: () => ['catalog.manage'],
  normalizeRecord(tool, raw) {
    if (tool !== 'catalog.addon.save') {
      throw new AiError(403, `Prohibited AI tool target: ${tool} cannot create add-ons`);
    }
    const item = readRecordObject(raw, ADDON_KEYS, 'Add-on');
    const groupId = readText(item.addon_group_id, 'addon_group_id', 128, { required: true })!;
    const name = readText(item.name, 'Add-on name', MAX_NAME, { required: true })!;
    const price = normalizePrice(item.price);
    loadGroup(groupId);
    assertNameFree(groupId, name);
    return { name, price, addon_group_id: groupId };
  },
  normalizeEdit(item, field) {
    const entityId =
      typeof item.entityId === 'string' && item.entityId.trim() && item.entityId.length <= 128
        ? item.entityId.trim()
        : null;
    if (!entityId) throw new AiError(400, 'Add-on entityId is required');
    const before = item.before ?? null;
    if (!isPrimitiveOrNull(before) || typeof before === 'boolean') {
      throw new AiError(400, `Invalid before value for ${field}`);
    }
    if (field === 'price') return { entityId, before, after: normalizePrice(item.after) };
    const after = readText(item.after, 'Add-on name', MAX_NAME, { required: true })!;
    assertNameFree(loadAddon(entityId).addon_group_id, after, entityId);
    return { entityId, before, after };
  },
  assertSafeClaims(change) {
    if (change.field !== 'name') return;
    if (containsUnsupportedClaim(String(change.after ?? ''), [loadAddon(change.entityId).name])) {
      throw new AiError(400, CLAIM_MESSAGE);
    }
  },
  current(change) {
    const row = loadAddon(change.entityId);
    return {
      value: (change.field === 'price' ? row.price : row.name) as ProposalValue,
      updatedAt: row.updated_at ?? null,
      entityName: row.name,
    };
  },
  versionKey: (change) => `addon:${change.entityId}`,
  entityName(entityId) {
    const row = getDatabase()
      .prepare(
        `SELECT a.name, g.name AS group_name FROM addons a
         JOIN addon_groups g ON g.id = a.addon_group_id WHERE a.id = ?`,
      )
      .get(entityId) as { name: string; group_name: string } | undefined;
    return row ? `${row.name} (${row.group_name})` : undefined;
  },
  labels(change) {
    const db = getDatabase();
    const groupId = change.record
      ? change.record.addon_group_id
      : (
          db.prepare('SELECT addon_group_id FROM addons WHERE id = ?').get(change.entityId) as
            | { addon_group_id: string }
            | undefined
        )?.addon_group_id;
    if (typeof groupId !== 'string') return {};
    const group = db.prepare('SELECT name FROM addon_groups WHERE id = ?').get(groupId) as
      | { name: string }
      | undefined;
    // A shared group changes every item that uses it, so the card says how many.
    return { ...(group ? { [groupId]: group.name } : {}), items: String(itemsWithGroup(groupId)) };
  },
  write(change, value, ctx) {
    const db = getDatabase();
    const addon = loadAddon(change.entityId);
    if (change.field === 'name') assertNameFree(addon.addon_group_id, String(value), addon.id);
    fromInput(() =>
      updateAddonRecord(
        db,
        addon.addon_group_id,
        addon.id,
        { [change.field]: value },
        { actorUserId: ctx.userId, ...auditSource(ctx) },
      ),
    );
    // Every edit of one batch shares a version stamp, so the batch can be undone as a whole.
    db.prepare('UPDATE addons SET updated_at = ? WHERE id = ?').run(ctx.timestamp, addon.id);
    return { updatedAt: ctx.timestamp };
  },
  create(change, ctx) {
    const record = change.record ?? {};
    const db = getDatabase();
    const groupId = String(record.addon_group_id);
    assertNameFree(groupId, String(record.name));
    const next = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM addons WHERE addon_group_id = ?')
      .get(groupId) as { n: number };
    const id = fromInput(() =>
      createAddonRecord(
        db,
        groupId,
        { name: record.name, price: record.price, sort_order: next.n },
        { actorUserId: ctx.userId, ...auditSource(ctx) },
      ),
    );
    const row = loadAddon(id);
    return { entityId: id, updatedAt: row.updated_at ?? ctx.timestamp, entityName: row.name };
  },
  assertArchivable(change) {
    const row = getDatabase()
      .prepare('SELECT name, price, is_active, updated_at FROM addons WHERE id = ?')
      .get(change.entityId) as
      | Pick<AddonRow, 'name' | 'price' | 'is_active' | 'updated_at'>
      | undefined;
    if (
      !row ||
      !row.is_active ||
      row.updated_at !== change.expectedUpdatedAt ||
      row.name !== change.record?.name ||
      row.price !== change.record?.price
    ) {
      throw new AiError(409, 'Cannot undo: this add-on changed afterwards');
    }
    if (
      usedInOrders('SELECT 1 FROM order_item_addons WHERE addon_id = ? LIMIT 1', change.entityId)
    ) {
      throw new AiError(409, 'Cannot undo: this add-on has been ordered');
    }
  },
  archive(change, ctx) {
    const groupId = String(change.record?.addon_group_id);
    fromInput(() => archiveAddonRecord(getDatabase(), groupId, change.entityId, auditSource(ctx)));
  },
};
