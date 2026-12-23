/**
 * Plain names for the assistant's tools: tool chips, the AI tools list in Settings and the title of
 * a proposal card all read from here. A tool without a line here fails `npm run test:ai-show-me`.
 */
export const TOOL_LABEL_KEYS = {
  reports_sales_summary: 'toolReportsSalesSummary',
  reports_menu_performance: 'toolReportsMenuPerformance',
  reports_daily_summary: 'toolReportsDailySummary',
  shifts_summary: 'toolShiftsSummary',
  catalog_inspect: 'toolCatalogInspect',
  inventory_status: 'toolInventoryStatus',
  audit_filter: 'toolAuditFilter',
  catalog_describe: 'toolCatalogDescribe',
  catalog_propose: 'toolCatalogPropose',
  settings_text_propose: 'toolSettingsTextPropose',
  catalog_search: 'toolCatalogSearch',
  catalog_product_get: 'toolCatalogProductGet',
  catalog_categories_list: 'toolCatalogCategoriesList',
  inventory_history: 'toolInventoryHistory',
  supplies_list: 'toolSuppliesList',
  sales_records: 'toolSalesRecords',
  sales_transaction_get: 'toolSalesTransactionGet',
  sales_compare_periods: 'toolSalesComparePeriods',
  sales_trend: 'toolSalesTrend',
  sales_busiest_periods: 'toolSalesBusiestPeriods',
  sales_unusual_days: 'toolSalesUnusualDays',
  reports_performance_summary: 'toolReportsPerformanceSummary',
  products_margins: 'toolProductsMargins',
  inventory_restock: 'toolInventoryRestock',
  customers_search: 'toolCustomersSearch',
  customers_get: 'toolCustomersGet',
  customers_purchase_history: 'toolCustomersPurchaseHistory',
  customers_activity: 'toolCustomersActivity',
  customers_lapsed: 'toolCustomersLapsed',
  orders_list: 'toolOrdersList',
  orders_get: 'toolOrdersGet',
  bills_get: 'toolBillsGet',
  payments_get: 'toolPaymentsGet',
  business_info: 'toolBusinessInfo',
  settings_get: 'toolSettingsGet',
  staff_directory: 'toolStaffDirectory',
  ops_summary: 'toolOpsSummary',
  shifts_cash_status: 'toolShiftsCashStatus',
  reports_anomalies: 'toolReportsAnomalies',
  ops_drive_through_speed: 'toolDriveThroughSpeed',
  partners_costs: 'toolPartnersCosts',
  partners_mapping_candidates: 'toolPartnersMappingCandidates',
  partners_map_item: 'toolPartnersMapItem',
  marketing_draft: 'toolMarketingDraft',
  setup_checklist: 'toolSetupChecklist',
  setup_propose: 'toolSetupPropose',
  catalog_product_create: 'toolCatalogProductCreate',
  catalog_product_update: 'toolCatalogProductUpdate',
  catalog_addon_group_add: 'toolCatalogAddonGroupAdd',
  catalog_addon_save: 'toolCatalogAddonSave',
  catalog_product_price: 'toolCatalogProductPrice',
  catalog_category_create: 'toolCatalogCategoryCreate',
  catalog_category_update: 'toolCatalogCategoryUpdate',
  customers_create: 'toolCustomersCreate',
  customers_update: 'toolCustomersUpdate',
  inventory_adjust: 'toolInventoryAdjust',
  inventory_propose: 'toolInventoryPropose',
  menu_import_propose: 'toolMenuImportPropose',
  orders_create: 'toolOrdersCreate',
  orders_set_status: 'toolOrdersSetStatus',
  receipts_print: 'toolReceiptsPrint',
  invoices_export: 'toolInvoicesExport',
  actions_prepare: 'toolActionsPrepare',
  images_generate: 'toolImagesGenerate',
  images_edit: 'toolImagesEdit',
  images_remove_background: 'toolImagesRemoveBackground',
  images_propose: 'imageAttach',
  reports_read: 'toolReportsSalesSummary',
} as const;

export function toolLabelKey(name: string) {
  return (TOOL_LABEL_KEYS as Record<string, string | undefined>)[name] as
    | (typeof TOOL_LABEL_KEYS)[keyof typeof TOOL_LABEL_KEYS]
    | undefined;
}

/** Labels for the tools behind a proposal's changes, in order, without repeats. */
export function proposalTitleKeys(
  changes: readonly { tool: string }[],
): ((typeof TOOL_LABEL_KEYS)[keyof typeof TOOL_LABEL_KEYS] | 'toolGeneric')[] {
  const keys = changes.map(
    (change) => toolLabelKey(change.tool.replace(/\./g, '_')) ?? 'toolGeneric',
  );
  return [...new Set(keys)];
}
