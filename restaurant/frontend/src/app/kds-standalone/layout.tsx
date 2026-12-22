import type { Metadata } from 'next';
import '../globals.css';
import { KdsHtmlLang } from '@/components/kds/KdsHtmlLang';

export const metadata: Metadata = {
  title: 'Restaurant Desk Kitchen Display',
  description: 'Kitchen Display System',
  // The root manifest starts at /dashboard, which the KDS server cannot back.
  manifest: '/kds-manifest.json',
};

export default function KdsStandaloneLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh flex-col overflow-y-auto bg-background p-3">
      <KdsHtmlLang />
      {children}
    </div>
  );
}
