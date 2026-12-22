import type { SettingsSearchEntry } from './settings-search';

export const KDS_VIEW_SEARCH_ENTRY: SettingsSearchEntry = {
  id: 'kds-default-view',
  fallbackSectionId: 'kds-enable',
  tab: 'kds',
  groupLabelKey: 'navGroupOperations',
  tabLabelKey: 'tabKds',
  titleKey: 'kdsDefaultView',
  hintKey: 'kdsDefaultViewHint',
  extraKeys: [
    'kdsDefaultViewTabs',
    'kdsDefaultViewTabsHint',
    'kdsDefaultViewKanban',
    'kdsDefaultViewKanbanHint',
    'kdsAgeTitle',
    'kdsAgeHint',
  ],
  keywords: [
    'ticket colors',
    'kds default view',
    'kanban',
    'kanban board',
    'kds columns',
    'kds tabs',
    'chef view',
    'drag items',
  ],
};
