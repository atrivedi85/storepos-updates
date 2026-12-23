'use client';

import type { ReactNode } from 'react';
import { AskAiButton } from '@/components/ai/AskAiButton';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { useIsElectron } from '@/hooks/useIsElectron';
import { cn } from '@/lib/utils';
import { useCanAskAi } from '@/store/ai-readiness';

/**
 * The bar above a page. On a phone it opens the menu. In a browser it also holds Ask AI, which the
 * installed program keeps in its title bar and the register in its own top bar.
 */
export default function BrowserTopBar({
  pathname,
  children,
}: {
  pathname: string;
  children?: ReactNode;
}) {
  const isElectron = useIsElectron();
  const canAsk = useCanAskAi();
  const showAsk = canAsk && !isElectron && pathname !== '/pos' && pathname !== '/kds';
  return (
    <div
      className={cn(
        'flex shrink-0 items-center border-b border-border bg-card px-2 py-0.5',
        !showAsk && 'md:hidden',
      )}
    >
      {/* Below md the sidebar renders as a sheet with no opener of its own. */}
      <SidebarTrigger className="size-8 md:hidden" aria-label="Open navigation" />
      <div className="ms-auto flex items-center gap-1">
        {children}
        {showAsk && <AskAiButton />}
      </div>
    </div>
  );
}
