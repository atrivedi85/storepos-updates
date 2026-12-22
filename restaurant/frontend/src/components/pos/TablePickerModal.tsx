'use client';

import { X } from 'lucide-react';
import type { Table } from '@/lib/types';
import { useHeldOrdersStore } from '@/store/held-orders';
import { useTranslations } from 'use-intl';
import { TABLE_TONE_STYLES, tableTone } from '@/lib/table-tone';
import { useTableToneLabel } from '@/hooks/useTableToneLabel';
import { TableTurnoverBadge } from '@/components/tables/TableTurnoverBadge';
import { posTableStatus } from '@/lib/pos-home-view';
import { Overlay } from '@/components/ui/overlay';

export { posTableStatus };

interface Props {
  tables: Table[];
  selectedTableId: string | null;
  onSelectAvailable: (
    tableId: string,
    customer?: { id: string; name: string; phone: string } | null,
  ) => void;
  onSelectOccupied: (table: Table) => void;
  onSelectHeld: (tableId: string) => void;
  onPlaceOrder: () => void;
  onHoldTable: (tableId: string) => void;
  onClose: () => void;
}

export default function TablePickerModal({
  tables,
  selectedTableId,
  onSelectAvailable,
  onSelectOccupied,
  onSelectHeld,
  onPlaceOrder,
  onHoldTable,
  onClose,
}: Props) {
  const heldOrders = useHeldOrdersStore();
  const t = useTranslations('pos');
  const toneLabel = useTableToneLabel();

  const handleClick = (table: Table) => {
    if (heldOrders.hasHeldOrder(table.id)) {
      onSelectHeld(table.id);
      return;
    }
    const status = posTableStatus(table);
    if (status === 'occupied') {
      onSelectOccupied(table);
      return;
    }
    if (status === 'available' || status === 'reserved') {
      const customer =
        status === 'reserved' && table.reservation_customer_id
          ? {
              id: table.reservation_customer_id,
              name: table.reservation_customer_name ?? '',
              phone: table.reservation_customer_phone ?? '',
            }
          : null;
      onSelectAvailable(table.id, customer);
      return;
    }
  };

  return (
    <Overlay
      onEscape={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="table-picker-modal-title"
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
    >
      <div
        data-tour="pos-table-picker"
        className="bg-card border border-border shadow-xl rounded-2xl p-6 w-full max-w-2xl max-h-[88vh] overflow-y-auto"
      >
        <div className="flex justify-between items-center mb-4">
          <h2 id="table-picker-modal-title" className="text-lg font-bold">
            {t('selectTable')}
          </h2>
          <button
            onClick={onClose}
            className="touch-target rounded-full text-muted-foreground hover:text-foreground active:bg-muted"
            aria-label={t('close')}
          >
            <X size={20} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {tables.map((table) => {
            const isHeld = heldOrders.hasHeldOrder(table.id);
            const isSelected = selectedTableId === table.id;
            const status = posTableStatus(table);
            const tone = tableTone(
              isHeld && status !== 'occupied' ? 'held' : status,
              table.current_order || table.activeOrder,
              table.bill_printed_at,
            );
            const isDisabled = status === 'cleaning';

            return (
              <button
                key={table.id}
                onClick={() => !isDisabled && handleClick(table)}
                disabled={isDisabled}
                className={`flex min-h-28 flex-col items-center justify-center gap-1 rounded-xl border-2 p-3 text-center touch-manipulation transition-colors active:bg-accent ${
                  TABLE_TONE_STYLES[tone].surface
                } ${isSelected ? 'ring-3 ring-white/90' : ''} ${
                  isDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <p className="text-xl font-bold leading-tight text-foreground">{table.name}</p>
                <span
                  className={`rounded-md px-2 py-0.5 text-sm font-semibold ${TABLE_TONE_STYLES[tone].chip}`}
                >
                  {toneLabel(tone)}
                </span>
                <p className="text-sm text-muted-foreground">
                  {t('tableSeats', { count: table.capacity })}
                </p>
                {status === 'occupied' && (table.current_order || table.activeOrder) && (
                  <p className="text-sm text-muted-foreground">
                    #{(table.current_order || table.activeOrder)?.order_number}
                  </p>
                )}
                {status === 'occupied' && table.seated_at && (
                  <div className="mt-1">
                    <TableTurnoverBadge seatedAt={table.seated_at} />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {tables.length === 0 && (
          <p className="text-center text-muted-foreground py-8">{t('noTablesFound')}</p>
        )}

        {selectedTableId && (
          <div className="flex gap-3 mt-4 pt-4 border-t border-border">
            <button
              onClick={() => onHoldTable(selectedTableId)}
              className="touch-target flex-1 px-4 rounded-xl border-2 border-border text-foreground font-medium hover:bg-muted active:bg-muted transition-colors"
            >
              {t('holdTable')}
            </button>
            <button
              onClick={() => {
                onPlaceOrder();
                onClose();
              }}
              className="touch-target flex-1 px-4 rounded-xl bg-brand text-white font-medium hover:bg-brand/90 active:bg-brand/90 transition-colors"
            >
              {t('placeOrderButton')}
            </button>
          </div>
        )}
      </div>
    </Overlay>
  );
}
