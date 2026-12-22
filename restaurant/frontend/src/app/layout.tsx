import { PRODUCT_NAME, upstreamServicesEnabled } from '@shared/our-build';
import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import './globals.css';
import MenuActionHandler from '@/components/layout/MenuActionHandler';
import AuthGuard from '@/components/layout/AuthGuard';
import { HtmlLangSync } from '@/components/layout/HtmlLangSync';
import { AccentTheme } from '@/components/layout/AccentTheme';
import { ThemeSync } from '@/components/layout/ThemeSync';
import { NumberInputWheelGuard } from '@/components/layout/NumberInputWheelGuard';
import { DirectionalToaster } from '@/components/layout/DirectionalToaster';
import DesktopDragSurface from '@/components/layout/DesktopDragSurface';
import { I18nProvider } from '@/components/providers/I18nProvider';
import { PostHogBootstrap } from '@/components/analytics/PostHogBootstrap';
import { DemoBanner } from '@/components/demo/DemoBanner';

const geistSans = GeistSans;
const geistMono = GeistMono;

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: 'Point of sale for restaurants',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: PRODUCT_NAME,
  },
  icons: {
    icon: [
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#0f1b2d',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        {/* gh-513 FOUC guard: apply the last-resolved palette before first
            paint. Priority: ?theme= URL param (standalone windows opened by
            main with the current palette) → localStorage mirror → system
            matchMedia. try/catch: worst case is one light flash. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var p=new URLSearchParams(location.search).get('theme');" +
              "var t=(p==='dark'||p==='light')?p:localStorage.getItem('flo-theme-resolved');" +
              "if(t==='dark'||(t!=='light'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)){" +
              "document.documentElement.classList.add('dark');}}catch(e){}})();",
          }}
        />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <Suspense fallback={null}>{upstreamServicesEnabled() && <PostHogBootstrap />}</Suspense>
        <I18nProvider>
          <DesktopDragSurface />
          <MenuActionHandler />
          <HtmlLangSync />
          <ThemeSync />
          <AccentTheme />
          <NumberInputWheelGuard />
          <AuthGuard>{children}</AuthGuard>
          <DemoBanner />
          <DirectionalToaster />
        </I18nProvider>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', () => {
                  navigator.serviceWorker.register('/sw.js').catch(() => {});
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
