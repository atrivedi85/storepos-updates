import type { Metadata } from 'next';
import { GeistSans } from 'geist/font/sans';
import '../globals.css';
import { DirectionalToaster } from '@/components/layout/DirectionalToaster';
import { KdsHtmlLang } from '@/components/kds/KdsHtmlLang';

const inter = GeistSans;

export const metadata: Metadata = {
  title: 'Restaurant Desk Server',
  description: 'Tableside ordering for Restaurant Desk',
  // The root manifest starts at /dashboard, which the Server App cannot back.
  manifest: '/server-manifest.json',
};

export default function ServerStandaloneLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className="h-full">
      <body className={`${inter.className} h-full bg-slate-50 dark:bg-background`}>
        <KdsHtmlLang />
        <DirectionalToaster />
        {children}
      </body>
    </html>
  );
}
