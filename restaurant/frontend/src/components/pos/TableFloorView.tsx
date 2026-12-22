'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Bike, Globe, ShoppingBag } from 'lucide-react';
import { useTranslations } from 'use-intl';
import type { Table } from '@/lib/types';
import { resolveFloorTableStatus, type PosFloorLayout } from '@/lib/pos-home-view';
import { TABLE_TONES, TABLE_TONE_STYLES, tableTone, type TableTone } from '@/lib/table-tone';
import { useTableToneLabel } from '@/hooks/useTableToneLabel';
import { useHeldOrdersStore } from '@/store/held-orders';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import { TableTurnoverBadge } from '@/components/tables/TableTurnoverBadge';
import { Ltr } from '@/components/layout/Ltr';
import {
  VIRTUAL_WIDTH,
  chairPoints,
  computeCanvasAspect,
  computeCanvasScale,
  shapeFor,
} from '@/components/tables/floorplan-geometry';

interface Props {
  tables: Table[];
  unsentItemCount: number;
  unsentTableName: string | null;
  onSelectFree: (table: Table) => void;
  onSelectOccupied: (table: Table) => void;
  onSelectHeld: (tableId: string) => void;
  onStartTakeaway: () => void;
  onStartDelivery: () => void;
  onStartOnline: () => void;
  onContinueOrder: () => void;
  layout: PosFloorLayout;
}

/** Chairs split across the four sides of a small top-down table drawing. */
function chairLayout(capacity: number) {
  const seats = Math.max(1, Math.min(capacity || 1, 12));
  const sides = seats >= 3 ? 1 : 0;
  const rest = seats - sides * 2;
  return { top: Math.ceil(rest / 2), bottom: Math.floor(rest / 2), sides };
}

function TableGlyph({ name, capacity, tone }: { name: string; capacity: number; tone: TableTone }) {
  const { top, bottom, sides } = chairLayout(capacity);
  const chair = `${TABLE_TONE_STYLES[tone].dot} opacity-60`;
  const row = (count: number) => (
    <div className="flex justify-center gap-1">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={`h-1.5 w-3.5 rounded-full ${chair}`} />
      ))}
    </div>
  );
  const side = (
    <span className={`h-4 w-1.5 shrink-0 rounded-full ${sides ? chair : 'invisible'}`} />
  );
  return (
    <div className="flex flex-col items-center gap-1" aria-hidden="true">
      {row(top)}
      <div className="flex items-center gap-1">
        {side}
        <div
          className={`flex h-12 items-center justify-center rounded-lg border-2 px-2 text-lg font-bold text-foreground ${TABLE_TONE_STYLES[tone].surface}`}
          style={{ minWidth: Math.max(top, bottom, 2) * 18 + 8 }}
        >
          <span className="max-w-28 truncate">
            <Ltr>{name}</Ltr>
          </span>
        </div>
        {side}
      </div>
      {bottom > 0 ? row(bottom) : <div className="h-1.5" />}
    </div>
  );
}

export default function TableFloorView({
  tables,
  unsentItemCount,
  unsentTableName,
  onSelectFree,
  onSelectOccupied,
  onSelectHeld,
  onStartTakeaway,
  onStartDelivery,
  onStartOnline,
  onContinueOrder,
  layout,
}: Props) {
  const t = useTranslations('pos');
  const tTables = useTranslations('tables');
  const heldOrders = useHeldOrdersStore();
  const formatCurrency = useFormatCurrency();
  const toneLabel = useTableToneLabel();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });

  const floors = useMemo(
    () => Array.from(new Set(tables.map((tb) => tb.floor?.trim() || ''))),
    [tables],
  );
  const [selectedFloor, setSelectedFloor] = useState<string>('');
  const floor = floors.includes(selectedFloor) ? selectedFloor : (floors[0] ?? '');
  const floorTables = tables.filter((tb) => (tb.floor?.trim() || '') === floor);
  const placed = floorTables.filter((tb) => tb.position_x != null && tb.position_y != null);
  const unplaced = floorTables.filter((tb) => tb.position_x == null || tb.position_y == null);
  const aspect = computeCanvasAspect(placed);
  // Fit the saved floor plan inside the free area, whichever of width or height runs out first.
  const canvasWidth = area.w > 0 ? Math.min(area.w, area.h > 0 ? area.h * aspect : area.w) : 0;
  const virtualHeight = Math.round(VIRTUAL_WIDTH / aspect);
  const canvasScale = computeCanvasScale(canvasWidth);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0) setArea({ w: el.clientWidth, h: el.clientHeight });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [placed.length, layout, floor]);

  const statusOf = (tb: Table): Table['status'] =>
    resolveFloorTableStatus(tb, heldOrders.hasHeldOrder(tb.id));

  const toneOf = (tb: Table): TableTone =>
    tableTone(statusOf(tb), tb.current_order || tb.activeOrder, tb.bill_printed_at);

  const counts = useMemo(() => {
    const result: Partial<Record<TableTone, number>> = {};
    for (const tb of tables) {
      const tone = tableTone(
        resolveFloorTableStatus(tb, heldOrders.hasHeldOrder(tb.id)),
        tb.current_order || tb.activeOrder,
        tb.bill_printed_at,
      );
      result[tone] = (result[tone] ?? 0) + 1;
    }
    return result;
  }, [tables, heldOrders]);

  const handleClick = (tb: Table) => {
    const status = statusOf(tb);
    if (status === 'held') onSelectHeld(tb.id);
    else if (status === 'occupied') onSelectOccupied(tb);
    else if (status === 'available' || status === 'reserved') onSelectFree(tb);
  };

  const renderTable = (tb: Table, index: number, scale: number) => {
    const status = statusOf(tb);
    const tone = toneOf(tb);
    const { w, h, round } = shapeFor(tb.capacity, scale);
    const chairs = chairPoints(tb.capacity, w, h, round);
    const order = tb.current_order || tb.activeOrder || null;
    const seatedAt = tb.seated_at || order?.created_at;
    const disabled = status === 'cleaning';
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => handleClick(tb)}
        data-testid={`pos-floor-table-${tb.name}`}
        aria-label={`${tb.name} — ${toneLabel(tone)}`}
        className={`group relative rounded-2xl p-[11px] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand animate-in fade-in zoom-in-75 duration-300 fill-mode-both ${
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
        }`}
        style={{ animationDelay: `${Math.min(index, 20) * 35}ms` }}
      >
        <div
          className="relative transition-transform duration-200 ease-out group-hover:scale-[1.06] group-active:scale-95"
          style={{ width: w, height: h }}
        >
          {chairs.map((c, i) => (
            <span
              key={i}
              className={`absolute h-[11px] w-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border transition-colors ${`${TABLE_TONE_STYLES[tone].dot} border-transparent ${
                tone === 'available' ? 'opacity-40' : 'opacity-80'
              }`}`}
              style={{ left: c.x, top: c.y }}
            />
          ))}
          <div
            className={`flex h-full w-full flex-col items-center justify-center gap-0.5 ${
              round ? 'rounded-full' : 'rounded-xl'
            } border-[3px] ${TABLE_TONE_STYLES[tone].surface}`}
          >
            <span className="max-w-full truncate text-lg font-bold leading-tight text-foreground">
              <Ltr>{tb.name}</Ltr>
            </span>
            {status === 'occupied' && order ? (
              <span className="max-w-full truncate text-sm font-bold tabular-nums text-foreground">
                {formatCurrency(Number(order.total) || 0)}
              </span>
            ) : null}
            {!(status === 'occupied' && order && tone === 'open') && (
              <span
                className={`max-w-full truncate rounded font-semibold leading-tight ${
                  round ? 'px-0.5 text-xs tracking-tight' : 'px-1 text-[13px]'
                } ${TABLE_TONE_STYLES[tone].chip}`}
              >
                {toneLabel(tone)}
              </span>
            )}
            {status === 'occupied' && seatedAt && (
              <div className="max-w-full truncate">
                <TableTurnoverBadge seatedAt={seatedAt} />
              </div>
            )}
            {status === 'reserved' && tb.reservation_customer_name && (
              <span className="max-w-full truncate text-xs font-medium text-rd-amber">
                {tb.reservation_customer_name}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  };

  const renderCard = (tb: Table, index: number) => {
    const status = statusOf(tb);
    const tone = toneOf(tb);
    const order = tb.current_order || tb.activeOrder || null;
    const seatedAt = tb.seated_at || order?.created_at;
    const disabled = status === 'cleaning';
    return (
      <button
        key={tb.id}
        type="button"
        disabled={disabled}
        onClick={() => handleClick(tb)}
        data-testid={`pos-floor-table-${tb.name}`}
        aria-label={`${tb.name} — ${toneLabel(tone)}`}
        className={`group flex min-h-[148px] flex-col justify-between gap-4 rounded-2xl border-2 p-3.5 text-start touch-manipulation transition-colors animate-in fade-in slide-in-from-bottom-2 fill-mode-both focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${TABLE_TONE_STYLES[tone].surface} ${
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer active:bg-accent'
        }`}
        style={{ animationDelay: `${Math.min(index, 24) * 25}ms` }}
      >
        <div className="flex items-start justify-between gap-2">
          <TableGlyph name={tb.name} capacity={tb.capacity} tone={tone} />
          <span
            className={`shrink-0 rounded-lg px-2.5 py-1 text-base font-bold ${TABLE_TONE_STYLES[tone].chip}`}
          >
            {toneLabel(tone)}
          </span>
        </div>
        <div className="flex items-end justify-between gap-2 text-base">
          <div className="min-w-0 space-y-0.5">
            <p className="truncate text-muted-foreground">
              {tb.section ? `${tb.section} · ` : ''}
              {tTables('capacitySeats', { count: tb.capacity })}
            </p>
            {status === 'occupied' && seatedAt && <TableTurnoverBadge seatedAt={seatedAt} />}
            {status === 'reserved' && tb.reservation_customer_name && (
              <p className="truncate text-sm font-medium text-rd-amber">
                {tb.reservation_customer_name}
              </p>
            )}
          </div>
          {order && status === 'occupied' && (
            <span className="shrink-0 text-lg font-bold tabular-nums text-foreground">
              {formatCurrency(Number(order.total) || 0)}
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3" data-testid="pos-table-floor">
      <div className="flex flex-wrap items-center gap-2">
        {floors.length > 1 && (
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-card p-1">
            {floors.map((f) => (
              <button
                key={f || '_unassigned'}
                type="button"
                onClick={() => setSelectedFloor(f)}
                className={`min-h-12 rounded-lg px-4 text-base font-semibold transition-colors ${
                  f === floor
                    ? 'bg-brand text-white'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {f || tTables('floorplanUnassigned')}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {TABLE_TONES.filter((s) => counts[s]).map((s) => (
            <span
              key={s}
              className="flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm text-muted-foreground"
            >
              <span className={`inline-block size-3 rounded-full ${TABLE_TONE_STYLES[s].dot}`} />
              {toneLabel(s)}
              <span className="font-semibold tabular-nums text-foreground">{counts[s]}</span>
            </span>
          ))}
        </div>
        <div className="ms-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onStartTakeaway}
            className="inline-flex h-12 items-center gap-2 rounded-xl border border-input bg-card px-4 text-base font-semibold text-foreground transition-colors hover:bg-accent active:bg-accent"
          >
            <ShoppingBag size={20} />
            {t('orderTypeTakeaway')}
          </button>
          <button
            type="button"
            onClick={onStartDelivery}
            className="inline-flex h-12 items-center gap-2 rounded-xl border border-input bg-card px-4 text-base font-semibold text-foreground transition-colors hover:bg-accent active:bg-accent"
          >
            <Bike size={20} />
            {t('orderTypeDelivery')}
          </button>
          <button
            type="button"
            onClick={onStartOnline}
            className="inline-flex h-12 items-center gap-2 rounded-xl border border-input bg-card px-4 text-base font-semibold text-foreground transition-colors hover:bg-accent active:bg-accent"
          >
            <Globe size={20} />
            {t('orderTypeOnline')}
          </button>
        </div>
      </div>

      {unsentItemCount > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rd-amber bg-rd-amber-tint ps-4 pe-1 text-base animate-in fade-in slide-in-from-top-1">
          <span className="font-medium text-rd-amber">
            {t('floorUnsentCart', { count: unsentItemCount })}
            {unsentTableName ? ` · ${unsentTableName}` : ''}
          </span>
          <button
            type="button"
            onClick={onContinueOrder}
            className="touch-target rounded-lg px-3 font-semibold text-rd-blue-text active:bg-accent"
          >
            {t('floorContinueOrder')}
          </button>
        </div>
      )}

      {layout === 'grid' ? (
        <div key={floor} className="flex-1 min-h-0 overflow-y-auto pb-2" data-layout="grid">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
            {floorTables.map((tb, i) => renderCard(tb, i))}
          </div>
        </div>
      ) : (
        <div
          key={floor}
          data-layout="floorplan"
          className="flex-1 min-h-0 flex flex-col overflow-y-auto rounded-2xl border border-border bg-card/50 p-6 text-muted-foreground/25 shadow-inner animate-in fade-in duration-300"
          style={{
            backgroundImage: 'radial-gradient(circle, currentColor 1px, transparent 1px)',
            backgroundSize: '26px 26px',
          }}
        >
          {placed.length > 0 && (
            <div ref={canvasRef} className="flex-1 min-h-[320px] flex items-center justify-center">
              <div
                className={`relative ${canvasWidth === 0 ? 'overflow-hidden' : ''}`}
                style={{ width: canvasWidth, height: canvasWidth / aspect }}
              >
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: VIRTUAL_WIDTH,
                    height: virtualHeight,
                    transform: `scale(${canvasScale})`,
                    transformOrigin: 'top left',
                  }}
                >
                  <div className="relative h-full w-full">
                    {placed.map((tb, i) => (
                      <div
                        key={tb.id}
                        className="absolute -translate-x-1/2 -translate-y-1/2"
                        style={{ left: `${tb.position_x}%`, top: `${tb.position_y}%` }}
                      >
                        {renderTable(tb, i, 1)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
          {unplaced.length > 0 && (
            <div
              className={`flex flex-wrap items-center justify-center ${
                placed.length > 0
                  ? 'mt-4 gap-x-10 gap-y-8 border-t border-dashed border-border pt-6'
                  : 'flex-1 content-center gap-x-16 gap-y-14 py-4'
              }`}
            >
              {unplaced.map((tb, i) =>
                renderTable(tb, placed.length + i, placed.length > 0 ? 1.1 : 1.6),
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
