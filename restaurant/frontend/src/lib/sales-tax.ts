/** Countries whose menu prices are written without tax, so the owner must give the rate. */
const TAX_ADDED_COUNTRIES: ReadonlySet<string> = new Set(['US', 'CA']);

export function needsSalesTaxRate(country: string | null | undefined): boolean {
  return TAX_ADDED_COUNTRIES.has(String(country || '').toUpperCase());
}

/** The typed rate as a clean number string, or null when it cannot be a sales tax. 0 is a rate. */
export function parseSalesTaxRate(typed: string): string | null {
  const value = typed.trim().replace(',', '.').replace(/\s*%$/, '');
  if (!/^\d{1,2}(\.\d{1,4})?$/.test(value) || Number(value) > 30) return null;
  return String(Number(value));
}

/** One rate for everything, added on top of the menu price: the same as Settings, Manual Tax Rates. */
export function salesTaxPayload(name: string, rate: string) {
  const id = 'standard';
  return {
    inclusive: false,
    categories: [
      {
        tempId: id,
        label: 'Standard',
        components: [{ label: name, type: 'percent', value: rate }],
      },
    ],
    defaultProductCategoryTempId: id,
    packagingCategoryTempId: id,
    deliveryCategoryTempId: id,
    serviceChargeCategoryTempId: id,
  };
}
