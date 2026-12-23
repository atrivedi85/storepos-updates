'use client';

import { ArrowRight, Sparkles } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { openAssistant, useCanAskAi } from '@/store/ai-readiness';

/** One tap opens the assistant with a question about today typed in, ready to send or change. */
export function AskAiCard() {
  const t = useTranslations('ai');
  const canAsk = useCanAskAi();
  if (!canAsk) return null;
  const question = t('exampleToday');
  return (
    <button
      type="button"
      data-testid="dashboard-ask-ai"
      onClick={() => openAssistant(question)}
      className="mb-5 flex w-full items-center gap-4 rounded-2xl border border-brand/60 bg-brand/10 px-5 py-3 text-start transition-colors hover:bg-brand/20 active:bg-brand/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand text-white">
        <Sparkles size={20} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-foreground">{t('dashCardTitle')}</span>
        <span className="block text-sm text-muted-foreground">“{question}”</span>
      </span>
      <span className="hidden shrink-0 items-center gap-2 text-sm font-semibold text-brand sm:flex">
        {t('askAi')}
        <ArrowRight size={16} aria-hidden="true" className="rtl-flip" />
      </span>
    </button>
  );
}
