import { getCountryByCode, isValidTimeZone, type Country } from '@/lib/countries';

/** Restaurant Desk is sold in the United States: setup suggests it, the owner can still pick another. */
export const SUGGESTED_COUNTRY = 'US';

/** The time zone this PC is set to, or '' when it has no usable one (bare UTC is not a place). */
export function pcTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone.includes('/') && !zone.startsWith('Etc/') && isValidTimeZone(zone) ? zone : '';
  } catch {
    return '';
  }
}

/** The time zone to show for a country: this PC's own for the suggested one, else the country's main one. */
export function suggestedTimeZone(country: Country | undefined, own = pcTimeZone()): string {
  if (!country) return '';
  return (country.code === SUGGESTED_COUNTRY && own) || country.timezone || '';
}

/** What the setup form shows before anything is chosen. Nothing is saved until setup is finished. */
export function suggestedRegion(own = pcTimeZone()) {
  const country = getCountryByCode(SUGGESTED_COUNTRY);
  return {
    country: country?.code ?? '',
    currency: country?.currency ?? '',
    timezone: suggestedTimeZone(country, own),
  };
}
