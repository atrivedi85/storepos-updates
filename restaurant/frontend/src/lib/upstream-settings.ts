import { upstreamServicesEnabled } from '@shared/our-build';

/** Settings-search entries that only serve FloCafe's own online services; hidden in our build. */
const UPSTREAM_ONLY_ENTRIES: ReadonlySet<string> = new Set([
  'revflo-mobile',
  'account-contact-email',
  'privacy-telemetry',
  'cloud-services',
  'cloud-privacy-controls',
  'software-updates',
  'auto-update-check',
  'beta-channel',
  'more-apps',
  'qr-menu-publish',
  'google-drive-backup',
]);

export function isHiddenUpstreamSetting(id: string): boolean {
  return UPSTREAM_ONLY_ENTRIES.has(id) && !upstreamServicesEnabled();
}
