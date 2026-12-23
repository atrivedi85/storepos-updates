import { AI_PROPOSAL_MAX_RECORDS, AI_TOOL_MAX_ROWS } from '../../../../../shared/ai';
import { executeProductUpdate } from '../../../ai-tools-catalog';
import {
  executeAddonGroupAdd,
  executeAddonSave,
  executeCategoryCreate,
  executeCategoryUpdate,
  executeProductCreate,
  executeProductPrice,
} from '../../proposals/tools';
import type { AiTool } from '../types';

const KINDS = ['general', 'products'] as const;
const REVIEW = 'Never changes the menu directly: a person reviews and applies the proposal.';
const NO_CLAIMS = 'Must not add unverified allergen, dietary, nutrition, origin, or health claims.';

const editItem = (idKey: string, idText: string, fields: string[], valueText: string) => ({
  type: 'array',
  minItems: 1,
  maxItems: AI_TOOL_MAX_ROWS,
  items: {
    type: 'object',
    additionalProperties: false,
    required: [idKey, 'field', 'value'],
    properties: {
      [idKey]: { type: 'string', description: idText },
      field: { type: 'string', enum: fields, description: 'The field to change.' },
      value: { description: valueText },
    },
  },
});

export const CATALOG_WRITE_TOOLS: readonly AiTool[] = [
  {
    id: 'catalog.product.create',
    family: 'catalog.product.create',
    tier: 1,
    chatOnly: true,
    switchable: true,
    permissions: ['ai.use', 'catalog.manage'],
    contexts: KINDS,
    description: `Prepare new menu products for review. The price must be the amount the user stated: never invent, estimate or default a price, and ask the user when it is missing. Tax, cost and stock are not set here. ${NO_CLAIMS} ${REVIEW}`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['products'],
      properties: {
        products: {
          type: 'array',
          minItems: 1,
          maxItems: AI_PROPOSAL_MAX_RECORDS,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['name', 'price'],
            properties: {
              name: { type: 'string', description: 'Product name (1-200 characters).' },
              price: {
                type: 'number',
                minimum: 0,
                description: 'Price in the store currency, exactly as the user stated it.',
              },
              description: {
                type: ['string', 'null'],
                description: 'Optional, up to 2000 characters.',
              },
              category_id: {
                type: ['string', 'null'],
                description: 'Optional existing category id (from catalog.categories.list).',
              },
              is_available: { type: 'boolean', description: 'Defaults to available.' },
            },
          },
        },
      },
    },
    run: executeProductCreate,
  },
  {
    id: 'catalog.product.update',
    family: 'catalog.product.update',
    tier: 1,
    chatOnly: true,
    switchable: true,
    permissions: ['ai.use', 'catalog.manage'],
    contexts: KINDS,
    description: `Prepare edits to existing products: name, description, category or availability. It cannot change tax, cost, stock or discount; for a new price use catalog_product_price. ${NO_CLAIMS} ${REVIEW}`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['changes'],
      properties: {
        changes: editItem(
          'product_id',
          'Existing product id.',
          ['name', 'description', 'category_id', 'is_available'],
          'New value: a string for name and description, a category id or null for category_id, a boolean for is_available.',
        ),
      },
    },
    run: executeProductUpdate,
  },
  {
    id: 'catalog.product.price',
    family: 'catalog.product.price',
    tier: 1,
    chatOnly: true,
    switchable: true,
    permissions: ['ai.use', 'catalog.manage'],
    contexts: KINDS,
    description: `Prepare a new menu price for one existing product. The price must be the amount the user stated: never invent, estimate, round or calculate a price, and ask the user when it is unclear. Find the product id with catalog_search first. ${REVIEW}`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['product_id', 'price'],
      properties: {
        product_id: { type: 'string', description: 'Existing product id.' },
        price: {
          type: 'number',
          minimum: 0,
          description: 'New price in the store currency, exactly as the user stated it.',
        },
      },
    },
    run: executeProductPrice,
  },
  {
    id: 'catalog.addon_group.add',
    family: 'catalog.addon_group.add',
    tier: 1,
    chatOnly: true,
    switchable: true,
    permissions: ['ai.use', 'catalog.manage'],
    contexts: KINDS,
    description: `Prepare an add-on group (modifiers such as Milk or Toppings) for ONE menu item: a new group with name and addons, or an existing one with addon_group_id only. Look up the item with catalog_product_get first; it lists the groups the item already has. Every add-on price must be the amount the user stated (0 only when they said it is free): never invent one, ask when it is missing. ${REVIEW}`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['product_id'],
      properties: {
        product_id: { type: 'string', description: 'Existing product id.' },
        addon_group_id: {
          type: 'string',
          description: 'An existing add-on group to put on this item. Leave out for a new group.',
        },
        name: { type: 'string', description: 'Name of a new group (1-120 characters).' },
        addons: {
          type: 'array',
          minItems: 1,
          maxItems: AI_PROPOSAL_MAX_RECORDS,
          description: 'The choices of a new group.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['name', 'price'],
            properties: {
              name: { type: 'string', description: 'Add-on name (1-120 characters).' },
              price: {
                type: 'number',
                minimum: 0,
                description: 'Extra price in the store currency, exactly as the user stated it.',
              },
            },
          },
        },
        is_required: {
          type: 'boolean',
          description: 'True when the guest must choose one (default false).',
        },
        max_selection: {
          type: 'integer',
          minimum: 1,
          description: 'How many different add-ons a guest may choose (default 1).',
        },
      },
    },
    run: executeAddonGroupAdd,
  },
  {
    id: 'catalog.addon.save',
    family: 'catalog.addon.save',
    tier: 1,
    chatOnly: true,
    switchable: true,
    permissions: ['ai.use', 'catalog.manage'],
    contexts: KINDS,
    description: `Prepare one add-on (modifier) of an existing add-on group. To rename or re-price an add-on give addon_id with the new name and/or price. To add an add-on give addon_group_id, name and price. Find the ids with catalog_search. A group can be on several items, so the change shows on all of them. The price must be the amount the user stated: never invent one. ${NO_CLAIMS} ${REVIEW}`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        addon_id: { type: 'string', description: 'Existing add-on to rename or re-price.' },
        addon_group_id: {
          type: 'string',
          description: 'Existing group a new add-on goes into. Leave out with addon_id.',
        },
        name: { type: 'string', description: 'The add-on name (1-120 characters).' },
        price: {
          type: 'number',
          minimum: 0,
          description: 'Extra price in the store currency, exactly as the user stated it.',
        },
      },
    },
    run: executeAddonSave,
  },
  {
    id: 'catalog.category.create',
    family: 'catalog.category.create',
    tier: 1,
    chatOnly: true,
    switchable: true,
    permissions: ['ai.use', 'catalog.manage'],
    contexts: KINDS,
    description: `Prepare new menu categories for review. ${NO_CLAIMS} ${REVIEW}`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['categories'],
      properties: {
        categories: {
          type: 'array',
          minItems: 1,
          maxItems: AI_PROPOSAL_MAX_RECORDS,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['name'],
            properties: {
              name: { type: 'string', description: 'Category name (1-200 characters).' },
              description: {
                type: ['string', 'null'],
                description: 'Optional, up to 2000 characters.',
              },
              parent_id: { type: ['string', 'null'], description: 'Optional parent category id.' },
            },
          },
        },
      },
    },
    run: executeCategoryCreate,
  },
  {
    id: 'catalog.category.update',
    family: 'catalog.category.update',
    tier: 1,
    chatOnly: true,
    switchable: true,
    permissions: ['ai.use', 'catalog.manage'],
    contexts: KINDS,
    description: `Prepare edits to existing categories: name, description or availability. It cannot delete or move a category. ${NO_CLAIMS} ${REVIEW}`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['changes'],
      properties: {
        changes: editItem(
          'category_id',
          'Existing category id.',
          ['name', 'description', 'is_available'],
          'New value: a string for name and description, a boolean for is_available.',
        ),
      },
    },
    run: executeCategoryUpdate,
  },
];
