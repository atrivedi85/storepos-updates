import { getSettingValue, upsertSettings, type getDatabase } from '../db';
import { TIP_SETTING_KEYS } from '../../shared/tips';

type Db = ReturnType<typeof getDatabase>;
type InsertProduct = (
  db: Db,
  id: string,
  categoryId: string,
  name: string,
  price: number,
  sortOrder: number,
) => void;

/** Currencies where a meal costs about ten of the unit, not hundreds. */
const SMALL_PRICE_CURRENCIES = new Set(['USD', 'CAD', 'AUD', 'NZD', 'EUR', 'GBP', 'CHF', 'SGD']);

/** The four starter products of the Express setup, at prices that make sense in the store's currency. */
export function insertExpressProducts(
  db: Db,
  insert: InsertProduct,
  names: { meal: string; snack: string; tea: string; coffee: string },
): void {
  const price = SMALL_PRICE_CURRENCIES.has(getSettingValue('currency') || '')
    ? { meal: 12, snack: 6, tea: 2.5, coffee: 3 }
    : { meal: 150, snack: 80, tea: 25, coffee: 40 };
  insert(db, 'prod-express-meal', 'cat-express-food', names.meal, price.meal, 1);
  insert(db, 'prod-express-snack', 'cat-express-food', names.snack, price.snack, 2);
  insert(db, 'prod-express-tea', 'cat-express-beverages', names.tea, price.tea, 1);
  insert(db, 'prod-express-coffee', 'cat-express-beverages', names.coffee, price.coffee, 2);
}

/** Guests in the United States expect to be asked for a tip; elsewhere the owner turns it on. */
export function applyCountryDefaults(country: string | undefined): void {
  if (country !== 'US' || getSettingValue(TIP_SETTING_KEYS.enabled) !== null) return;
  upsertSettings({ [TIP_SETTING_KEYS.enabled]: 'true' });
}
