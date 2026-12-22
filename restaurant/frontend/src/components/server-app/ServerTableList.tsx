'use client';

import { useTranslations } from 'use-intl';
import { useTableToneLabel } from '@/hooks/useTableToneLabel';
import { TABLE_TONE_STYLES, tableTone } from '@/lib/table-tone';
import type { Order, Table } from '@/lib/types';
import { cn } from '@/lib/utils';

export interface ServerTable {
  id: string;
  name?: string;
  number?: string;
  status?: string;
  activeOrder?: { status: string } | null;
  current_order?: { status: string } | null;
  bill_printed_at?: string | null;
}

/** Tables as a column on a wide tablet, and as one sideways strip when it stands upright. */
export function ServerTableList({
  tables,
  selectedTableId,
  disabled,
  onSelect,
}: {
  tables: ServerTable[];
  selectedTableId: string;
  disabled: boolean;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations('serverApp');
  const toneLabel = useTableToneLabel();
  return (
    <section
      aria-label={t('tables')}
      className="min-h-0 min-w-0 shrink-0 min-[900px]:overflow-y-auto"
    >
      <div className="flex gap-2 overflow-x-auto p-1 min-[900px]:flex-col min-[900px]:overflow-x-visible">
        {tables.map((table) => {
          const order = table.activeOrder || table.current_order;
          const status = order ? 'occupied' : ((table.status || 'available') as Table['status']);
          const tone = tableTone(
            status,
            order as Pick<Order, 'status'> | null | undefined,
            table.bill_printed_at,
          );
          const styles = TABLE_TONE_STYLES[tone];
          const selected = table.id === selectedTableId;
          return (
            <button
              key={table.id}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => onSelect(table.id)}
              className={cn(
                'flex min-h-16 w-32 shrink-0 flex-col items-start justify-center gap-1 rounded-xl border-2 px-3 py-2 text-start touch-manipulation active:bg-accent disabled:opacity-50 min-[900px]:w-full',
                styles.surface,
                selected && 'ring-3 ring-white/90',
              )}
            >
              <span className="block max-w-full truncate text-lg font-bold leading-tight text-foreground">
                {table.name || table.number}
              </span>
              <span
                className={cn(
                  'max-w-full truncate rounded-md px-1.5 py-0.5 text-sm font-semibold leading-tight',
                  styles.chip,
                )}
              >
                {toneLabel(tone)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
