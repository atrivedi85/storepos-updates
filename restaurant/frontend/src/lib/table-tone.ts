import type { Order, Table } from '@/lib/types';

/** What a server needs to know about a table at a glance, from across the room. */
export type TableTone = 'available' | 'open' | 'ready' | 'bill' | 'reserved' | 'cleaning' | 'held';

export const TABLE_TONES: TableTone[] = [
  'available',
  'open',
  'ready',
  'bill',
  'reserved',
  'held',
  'cleaning',
];

interface TableToneStyle {
  /** Tile or card surface with its outline. */
  surface: string;
  /** Solid word label. */
  chip: string;
  /** Plain fill, for dots and chairs. */
  dot: string;
}

/** Each state differs by fill, not only by hue, and always carries its word (WCAG 1.4.1). */
export const TABLE_TONE_STYLES: Record<TableTone, TableToneStyle> = {
  available: {
    surface: 'border-rd-green bg-card',
    chip: 'bg-rd-green-tint text-rd-green-text',
    dot: 'bg-rd-green-text',
  },
  open: {
    surface: 'border-rd-blue-text bg-rd-blue-tint',
    chip: 'bg-rd-blue text-white',
    dot: 'bg-rd-blue-text',
  },
  ready: {
    surface: 'border-rd-amber bg-rd-age-warn',
    chip: 'bg-rd-amber text-rd-amber-ink',
    dot: 'bg-rd-amber',
  },
  bill: {
    surface: 'border-violet-400 bg-violet-950',
    chip: 'bg-violet-700 text-white',
    dot: 'bg-violet-400',
  },
  reserved: {
    surface: 'border-rd-amber bg-card',
    chip: 'bg-rd-amber-tint text-rd-amber',
    dot: 'bg-rd-amber',
  },
  held: {
    surface: 'border-dashed border-rd-blue-text bg-card',
    chip: 'bg-secondary text-rd-blue-text',
    dot: 'bg-rd-blue-text',
  },
  cleaning: {
    surface: 'border-border bg-background',
    chip: 'bg-secondary text-muted-foreground',
    dot: 'bg-rd-outline',
  },
};

/** Food waiting to be carried out beats a printed bill; both beat a plain open order. */
export function tableTone(
  status: Table['status'],
  order: Pick<Order, 'status'> | null | undefined,
  billPrintedAt?: string | null,
): TableTone {
  if (status !== 'occupied') return status;
  if (order?.status === 'ready') return 'ready';
  return billPrintedAt ? 'bill' : 'open';
}
