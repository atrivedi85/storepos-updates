import type { SettingsSearchEntry } from './settings-search';

export const TIPS_SEARCH_ENTRY: SettingsSearchEntry = {
  id: 'tips',
  tab: 'payments',
  groupLabelKey: 'navGroupGeneral',
  tabLabelKey: 'paymentMethods',
  titleKey: 'tipsTitle',
  hintKey: 'tipsEnabledHint',
  extraKeys: ['tipsPercentages', 'tipsBase'],
  keywords: ['tip', 'tips', 'gratuity', 'tip percentage', 'suggested tip', 'tip before tax'],
};
