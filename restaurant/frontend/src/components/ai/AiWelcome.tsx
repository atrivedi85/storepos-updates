'use client';

import { ArrowRight, Check, PencilLine, Settings, Sparkles } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { TRIVEDIAI_NAME } from '@shared/trivediai';
import { Button } from '@/components/ui/button';
import type { AiExample } from './examples';

function Mark() {
  return (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand text-white">
      <Sparkles size={22} aria-hidden="true" />
    </span>
  );
}

/** An empty conversation: what the assistant is for, and questions that work with one tap. */
export function AiWelcome({
  examples,
  disabled,
  poweredByTrivediAi,
  onPick,
}: {
  examples: readonly AiExample[];
  disabled: boolean;
  poweredByTrivediAi: boolean;
  onPick: (example: AiExample, text: string) => void;
}) {
  const t = useTranslations('ai');
  return (
    <div data-testid="ai-welcome" className="space-y-4">
      <div className="flex items-start gap-3">
        <Mark />
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-foreground">{t('welcomeTitle')}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{t('welcomeText')}</p>
        </div>
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {examples.map((example) => {
          const text = t(example.key);
          const Icon = example.fill ? PencilLine : ArrowRight;
          return (
            <li key={example.key} className="flex">
              <button
                type="button"
                disabled={disabled}
                data-testid={`ai-example-${example.key}`}
                onClick={() => onPick(example, text)}
                className="flex min-h-14 w-full items-center justify-between gap-2 rounded-xl border border-input bg-background px-3 py-2 text-start text-sm font-medium text-foreground transition-colors hover:bg-accent active:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
              >
                <span className="min-w-0 break-words">{text}</span>
                <Icon
                  size={16}
                  aria-hidden="true"
                  className={`shrink-0 text-muted-foreground ${example.fill ? '' : 'rtl-flip'}`}
                />
              </button>
            </li>
          );
        })}
      </ul>
      {poweredByTrivediAi && (
        <p data-testid="ai-powered-by" className="text-xs text-muted-foreground">
          {t('poweredBy', { name: TRIVEDIAI_NAME })}
        </p>
      )}
    </div>
  );
}

/** No AI service is connected: the owner gets the way to connect it, anyone else a plain sentence. */
export function AiNotConnected({
  canManage,
  onOpenSettings,
}: {
  canManage: boolean;
  onOpenSettings: () => void;
}) {
  const t = useTranslations('ai');
  if (!canManage) {
    return (
      <p data-testid="ai-ask-owner" className="text-sm text-muted-foreground">
        {t('setupAskOwner')}
      </p>
    );
  }
  return (
    <div data-testid="ai-not-connected" className="space-y-4">
      <div className="flex items-start gap-3">
        <Mark />
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-foreground">{t('setupTitle')}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{t('setupText')}</p>
        </div>
      </div>
      <ul className="space-y-2.5 rounded-xl border border-border bg-background p-4 text-sm">
        {(['setupCanAnswer', 'setupCanPrepare', 'setupCanSafe'] as const).map((key) => (
          <li key={key} className="flex items-start gap-2.5">
            <Check size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-brand" />
            <span>{t(key)}</span>
          </li>
        ))}
      </ul>
      <Button type="button" className="h-12 w-full" onClick={onOpenSettings}>
        <Settings size={18} aria-hidden="true" />
        {t('openAiSettings')}
      </Button>
    </div>
  );
}
