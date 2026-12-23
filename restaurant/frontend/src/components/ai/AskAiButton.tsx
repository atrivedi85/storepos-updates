'use client';

import { Sparkles } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/lib/utils';
import { openAssistant, useCanAskAi } from '@/store/ai-readiness';

/** "Ask AI", always with its words. Nothing is shown to people who cannot use it. */
export function AskAiButton({ compact = false }: { compact?: boolean }) {
  const t = useTranslations('ai');
  const canAsk = useCanAskAi();
  if (!canAsk) return null;
  return (
    <button
      type="button"
      data-testid="btn-ask-ai"
      onClick={() => openAssistant()}
      className={cn(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap border border-brand/60 bg-brand/15 font-semibold text-foreground transition-colors hover:bg-brand/30 active:bg-brand/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        compact
          ? 'h-7 gap-1.5 rounded-md px-2.5 text-xs'
          : 'touch-target gap-2 rounded-lg px-3.5 text-sm',
      )}
    >
      <Sparkles size={compact ? 14 : 18} aria-hidden="true" className="text-brand" />
      {t('askAi')}
    </button>
  );
}
