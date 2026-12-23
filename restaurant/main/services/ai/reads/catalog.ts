import { AI_TOOL_MAX_ROWS } from '../../../../shared/ai';
import { getDatabase } from '../../../db';
import { AiError } from '../../ai-error';
import { listCatalogCategories, listCatalogProducts } from '../../ai-tools-catalog';
import { currencyMeta, parseOptionalBoolean, roundMoney } from '../../ai-tools-shared';
import { parseBoundedLimit, parseIdArg, parseOptionalString, type ToolArgs } from './common';
import { safeText } from './privacy';

const MAX_ADDON_MATCHES = 20;

type AddonMatch = {
  id: string;
  name: string;
  price: number;
  addon_group_id: string;
  group_name: string;
};

/** Add-ons (modifiers) whose own name or group name matches, with the ids a change needs. */
function findAddons(db: ReturnType<typeof getDatabase>, query: string, digits: number) {
  const like = `%${query.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  const rows = db
    .prepare(
      `SELECT a.id, a.name, a.price, a.addon_group_id, g.name AS group_name
       FROM addons a JOIN addon_groups g ON g.id = a.addon_group_id
       WHERE a.is_active = 1 AND g.is_active = 1
         AND (a.name LIKE ? ESCAPE '\\' OR g.name LIKE ? ESCAPE '\\')
       ORDER BY g.name, a.sort_order, a.name LIMIT ?`,
    )
    .all(like, like, MAX_ADDON_MATCHES + 1) as AddonMatch[];
  return rows.map((row) => ({
    id: row.id,
    name: safeText(row.name),
    price: roundMoney(Number(row.price || 0), digits),
    addonGroupId: row.addon_group_id,
    addonGroupName: safeText(row.group_name),
  }));
}

/** The add-on groups an item shows, its own and its category's, with their add-ons. */
function productAddonGroups(db: ReturnType<typeof getDatabase>, id: string, digits: number) {
  const groups = db
    .prepare(
      `SELECT g.id, g.name, g.is_required, g.min_selection, g.max_selection FROM addon_groups g
       WHERE g.is_active = 1 AND (
         g.id IN (SELECT addon_group_id FROM addon_group_product WHERE product_id = ?)
         OR g.id IN (SELECT c.addon_group_id FROM category_addon_groups c
                     JOIN products p ON p.category_id = c.category_id WHERE p.id = ?))
       ORDER BY g.sort_order, g.name LIMIT 20`,
    )
    .all(id, id) as Record<string, unknown>[];
  const addons = db.prepare(
    'SELECT id, name, price FROM addons WHERE addon_group_id = ? AND is_active = 1 ORDER BY sort_order, name LIMIT ?',
  );
  return groups.map((group) => ({
    id: group.id,
    name: safeText(group.name),
    required: Number(group.is_required) === 1 || Number(group.min_selection) > 0,
    maxSelection: group.max_selection,
    addons: (addons.all(group.id, AI_TOOL_MAX_ROWS) as Record<string, unknown>[]).map((addon) => ({
      id: addon.id,
      name: safeText(addon.name),
      price: roundMoney(Number(addon.price || 0), digits),
    })),
  }));
}

export function catalogSearch(_ctx: unknown, args: ToolArgs) {
  const db = getDatabase();
  const { currency, fractionDigits } = currencyMeta(db);
  const limit = parseBoundedLimit(args.limit, 20);
  const products = listCatalogProducts(
    db,
    {
      search: parseOptionalString(args.query, 'query', 100),
      categoryId: parseIdArg(args.category_id, 'category_id'),
      gap: 'all',
      includeInactive: parseOptionalBoolean(args.include_unavailable, 'include_unavailable', false),
      limit: limit + 1,
    },
    fractionDigits,
  );
  const query = parseOptionalString(args.query, 'query', 100);
  const addons = query ? findAddons(db, query, fractionDigits) : [];
  return {
    truncated: products.length > limit || addons.length > MAX_ADDON_MATCHES,
    data: {
      currency,
      products: products.slice(0, limit).map((product) => ({
        id: product.id,
        name: safeText(product.name),
        categoryName: safeText(product.categoryName),
        price: product.price,
        isAvailable: product.isAvailable,
        saleUnit: product.saleUnit,
        sku: product.sku,
      })),
      ...(addons.length > 0 ? { addons: addons.slice(0, MAX_ADDON_MATCHES) } : {}),
    },
  };
}

export function catalogProductGet(_ctx: unknown, args: ToolArgs) {
  const db = getDatabase();
  const { currency, fractionDigits } = currencyMeta(db);
  const id = parseIdArg(args.product_id, 'product_id');
  if (!id) throw new AiError(400, 'product_id is required');
  const product = db
    .prepare(
      `SELECT p.id, p.name, p.description, p.price, p.sku, p.sale_unit, p.is_active, p.tax_type,
        p.tax_rate, p.track_inventory, p.stock_quantity, p.low_stock_threshold, p.dietary_tags,
        p.tags, p.updated_at, c.name AS category_name,
        CASE WHEN p.image_url IS NOT NULL AND trim(p.image_url) != '' THEN 1 ELSE 0 END AS has_image
       FROM products p LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.id = ? AND p.deleted_at IS NULL`,
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!product) throw new AiError(404, 'Product not found');
  const variants = db
    .prepare(
      `SELECT id, name, price, sku, is_active FROM product_variants
       WHERE product_id = ? ORDER BY sort_order, name LIMIT ?`,
    )
    .all(id, AI_TOOL_MAX_ROWS + 1) as Record<string, unknown>[];
  const tracked = Boolean(product.track_inventory);
  const list = (raw: unknown): string[] => {
    try {
      const parsed: unknown = JSON.parse(String(raw || '[]'));
      return Array.isArray(parsed)
        ? parsed
            .filter((v): v is string => typeof v === 'string')
            .map((v) => safeText(v, 60))
            .slice(0, 20)
        : [];
    } catch {
      return [];
    }
  };
  return {
    truncated: variants.length > AI_TOOL_MAX_ROWS,
    data: {
      currency,
      product: {
        id: product.id,
        name: safeText(product.name),
        categoryName: product.category_name ? safeText(product.category_name) : null,
        description: product.description ? safeText(product.description, 500) : null,
        price: roundMoney(Number(product.price || 0), fractionDigits),
        saleUnit: product.sale_unit,
        sku: product.sku,
        isAvailable: Boolean(product.is_active),
        hasImage: Boolean(product.has_image),
        taxType: product.tax_type,
        taxRate: Number(product.tax_rate || 0),
        dietaryTags: list(product.dietary_tags),
        tags: list(product.tags),
        stock: tracked
          ? {
              quantity: Number(product.stock_quantity || 0),
              lowStockThreshold: product.low_stock_threshold ?? null,
            }
          : null,
        updatedAt: product.updated_at,
      },
      variants: variants.slice(0, AI_TOOL_MAX_ROWS).map((variant) => ({
        id: variant.id,
        name: safeText(variant.name),
        price: roundMoney(Number(variant.price || 0), fractionDigits),
        sku: variant.sku,
        isAvailable: Boolean(variant.is_active),
      })),
      addonGroups: productAddonGroups(db, id, fractionDigits),
    },
  };
}

export function catalogCategoriesList(_ctx: unknown, _args: ToolArgs) {
  const categories = listCatalogCategories(getDatabase());
  return {
    truncated: categories.length >= AI_TOOL_MAX_ROWS,
    data: {
      categories: categories.map((category) => ({ ...category, name: safeText(category.name) })),
    },
  };
}
