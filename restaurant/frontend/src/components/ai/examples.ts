import type { AiContextKind } from '@/store/ai-page-context';

export type AiExampleKey =
  | 'exampleBestSellers'
  | 'exampleBusy'
  | 'exampleToday'
  | 'starterInventoryLow'
  | 'examplePrice'
  | 'exampleAddon'
  | 'exampleCompare'
  | 'exampleMenu';

export type AiExample = {
  key: AiExampleKey;
  /** The tool that answers it. Without this tool the example is not offered to that person. */
  tool: string;
  /** Has a gap ("…") the person fills in first, so it is typed into the box instead of sent. */
  fill?: true;
};

/** Every example is checked against its tool in `tests/ai-examples.test.ts`. */
export const AI_EXAMPLES: readonly AiExample[] = [
  { key: 'exampleBestSellers', tool: 'reports_menu_performance' },
  { key: 'exampleBusy', tool: 'sales_busiest_periods' },
  { key: 'exampleToday', tool: 'ops_summary' },
  { key: 'starterInventoryLow', tool: 'inventory_restock' },
  { key: 'examplePrice', tool: 'catalog_product_price', fill: true },
  { key: 'exampleAddon', tool: 'catalog_addon_group_add', fill: true },
  { key: 'exampleCompare', tool: 'sales_compare_periods' },
  { key: 'exampleMenu', tool: 'catalog_search' },
];

export const AI_EXAMPLES_SHOWN = 6;
export const EXAMPLE_GAP = '…';

/** The examples this person can really use now; menu work comes first on the menu screens. */
export function availableExamples(tools: readonly string[], page?: AiContextKind): AiExample[] {
  const usable = AI_EXAMPLES.filter((example) => tools.includes(example.tool)).slice(
    0,
    AI_EXAMPLES_SHOWN,
  );
  if (page !== 'products') return usable;
  return [...usable.filter((item) => item.fill), ...usable.filter((item) => !item.fill)];
}
