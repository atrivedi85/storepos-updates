'use client';

import { QrCode, Smartphone } from 'lucide-react';
import { useTranslations } from 'use-intl';
import {
  SettingsSectionCard,
  SettingsSectionHeader,
} from '@/components/settings/SettingsSectionCard';
import { SettingsTabShell } from '@/components/settings/SettingsTabShell';
import {
  PRODUCT_NAME,
  PRODUCT_WEBSITE,
  UPSTREAM_CREDIT,
  upstreamServicesEnabled,
} from '@shared/our-build';

export interface MoreApp {
  id: string;
  name: string;
  tagline: string;
  available: boolean;
  ios_url: string | null;
  android_url: string | null;
  qr_data_url: string | null;
}

export interface AboutSettingsTabProps {
  moreApps: MoreApp[];
  moreAppsLoading: boolean;
}

export function AboutSettingsTab({ moreApps, moreAppsLoading }: AboutSettingsTabProps) {
  const t = useTranslations('settings');

  return (
    <SettingsTabShell>
      <SettingsSectionCard data-setting-section="about-flocafe">
        <SettingsSectionHeader title={PRODUCT_NAME} className="mb-4" />
        <div className="space-y-3">
          <a
            href={PRODUCT_WEBSITE}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-brand hover:underline"
          >
            {PRODUCT_WEBSITE.replace('https://', '')}
          </a>
          <p className="text-sm text-muted-foreground" data-testid="upstream-credit">
            {UPSTREAM_CREDIT}
          </p>
          <a
            href="https://github.com/receipt-print-hq/escpos-printer-db"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-sm text-muted-foreground hover:underline"
          >
            {t('printerProfileCredit')}
          </a>
        </div>
      </SettingsSectionCard>

      {(upstreamServicesEnabled() || moreApps.length > 0) && (
        <SettingsSectionCard data-setting-section="more-apps">
          <SettingsSectionHeader
            icon={<Smartphone size={20} />}
            title={t('moreApps')}
            description={t('moreAppsHint')}
            className="mb-5"
          />

          {moreAppsLoading && (
            <div className="flex items-center justify-center py-10">
              <div className="w-6 h-6 border-2 border-brand border-t-transparent rounded-full animate-spin" />
            </div>
          )}

          {!moreAppsLoading && (
            <div className="space-y-4">
              {moreApps.map((app) => (
                <div
                  key={app.id}
                  className="flex flex-col sm:flex-row gap-5 items-start border border-border rounded-xl p-5"
                >
                  <div className="shrink-0">
                    {app.qr_data_url ? (
                      <img
                        src={app.qr_data_url}
                        alt={t('appQrAlt', { name: app.name })}
                        className="w-32 h-32 rounded-lg border border-border"
                      />
                    ) : (
                      <div className="w-32 h-32 rounded-lg border border-border flex items-center justify-center text-muted-foreground">
                        <QrCode size={36} />
                      </div>
                    )}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <h3 className="font-semibold text-foreground">{app.name}</h3>
                      {!app.available && (
                        <span className="text-xs font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                          {t('comingSoon')}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground mb-3">{app.tagline}</p>
                    <div className="flex gap-3 text-sm">
                      {app.ios_url && (
                        <a
                          href={app.ios_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-brand hover:underline"
                        >
                          {t('downloadForIos')}
                        </a>
                      )}
                      {app.android_url && (
                        <a
                          href={app.android_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-brand hover:underline"
                        >
                          {t('downloadForAndroid')}
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {moreApps.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-10">
                  {t('noAppsToShow')}
                </p>
              )}
            </div>
          )}
        </SettingsSectionCard>
      )}
    </SettingsTabShell>
  );
}

export default AboutSettingsTab;
