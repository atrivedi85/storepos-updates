'use client';

import { useDroppable } from '@dnd-kit/react';
import { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { STATUS_CONFIG, type KitchenStatus } from '@/hooks/useKdsConnection';

export interface KdsColumnProps {
  status: KitchenStatus;
  count: number;
  children: ReactNode;
}

export function KdsColumn({ status, count, children }: KdsColumnProps) {
  const t = useTranslations('kds');
  const config = STATUS_CONFIG[status];
  const statusLabel = t(config.labelKey);

  const { ref, isDropTarget } = useDroppable({
    id: `column-${status}`,
    data: { status },
  });

  return (
    <div
      data-tour="kds-column"
      className="flex min-h-0 min-w-[240px] flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-background portrait:max-lg:min-w-0"
    >
      <div className={`flex min-h-12 items-center gap-2 px-3.5 ${config.bg}`}>
        <div className={`w-2.5 h-2.5 rounded-full ${config.color}`} />
        <span className={`text-lg font-bold ${config.text}`}>{statusLabel}</span>
        <span className="ms-auto min-w-8 rounded-full bg-background px-2.5 py-0.5 text-center text-base font-bold tabular-nums text-foreground">
          {count}
        </span>
      </div>
      <div
        ref={ref}
        data-testid={`kds-dropzone-${status}`}
        className={`min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2 transition-colors ${
          isDropTarget ? 'bg-rd-blue-tint ring-2 ring-rd-blue-text ring-inset' : ''
        }`}
      >
        {children}
        {count === 0 && (
          <div className="flex flex-col items-center justify-center py-8 text-base text-muted-foreground">
            <span>{t('emptyColumn')}</span>
          </div>
        )}
      </div>
    </div>
  );
}
