'use client';

import { PointerActivationConstraints, PointerSensor } from '@dnd-kit/dom';
import { DragDropProvider, useDraggable, type DragEndEvent } from '@dnd-kit/react';
import { memo, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { KdsColumn } from '@/components/kds/KdsColumn';
import { KdsItemModal } from '@/components/kds/KdsItemModal';
import { KdsTicket } from '@/components/kds/KdsTicket';
import {
  STATUS_CONFIG,
  STATUS_ORDER,
  normalizeKitchenStatus,
  type KitchenStatus,
  type KdsOrder,
  type KdsOrderItem,
} from '@/hooks/useKdsConnection';
import { useTranslations } from 'use-intl';
import { useConfirm } from '@/hooks/use-confirm';

export interface KdsKanbanBoardProps {
  orders: KdsOrder[];
  updating: number | null;
  updateItemStatus: (
    itemId: number,
    status: KitchenStatus,
    opts?: { silent?: boolean; expectedStatus?: KitchenStatus },
  ) => Promise<boolean>;
}

interface DropData {
  status: KitchenStatus;
}

interface DragData {
  itemIds: number[];
  fromStatus: KitchenStatus;
}

function statusOf(item: KdsOrderItem): KitchenStatus {
  return normalizeKitchenStatus(item.status);
}

// The 4 draggable stages; 'voided' is read-only and non-draggable
// to preserve manager-PIN void requirements.
type BoardStatus = Exclude<KitchenStatus, 'voided'>;

export function KdsKanbanBoard({ orders, updating, updateItemStatus }: KdsKanbanBoardProps) {
  const [modalItem, setModalItem] = useState<{ item: KdsOrderItem; orderNumber: string } | null>(
    null,
  );
  const resolvedModalItem = modalItem
    ? {
        ...modalItem,
        item:
          orders
            .flatMap((order) => order.items || [])
            .find((item) => item.id === modalItem.item.id) || modalItem.item,
      }
    : null;
  const t = useTranslations('kds');
  const { confirm, ConfirmDialog } = useConfirm();

  // Group by status, then by order. Default rendering matches the tabs view:
  // one card per order, with the order header and a list of items in that status.
  const groupsByStatus = useMemo(() => {
    const map: Record<BoardStatus, Array<{ order: KdsOrder; items: KdsOrderItem[] }>> = {
      pending: [],
      preparing: [],
      ready: [],
      served: [],
    };
    for (const order of orders) {
      const buckets: Record<BoardStatus, KdsOrderItem[]> = {
        pending: [],
        preparing: [],
        ready: [],
        served: [],
      };
      for (const item of order.items || []) {
        const status = statusOf(item);
        if (status in buckets) buckets[status as BoardStatus].push(item);
      }
      for (const status of STATUS_ORDER) {
        if (buckets[status].length > 0) map[status].push({ order, items: buckets[status] });
      }
    }
    return map;
  }, [orders]);

  // Voided items, grouped per order — read-only, struck through, and never a
  // drag source or drop target (see BoardStatus above).
  const voidedGroups = useMemo(() => {
    const groups: Array<{ order: KdsOrder; items: KdsOrderItem[] }> = [];
    for (const order of orders) {
      const items = (order.items || []).filter((item) => statusOf(item) === 'voided');
      if (items.length > 0) groups.push({ order, items });
    }
    return groups;
  }, [orders]);

  async function handleDragEnd(event: DragEndEvent) {
    if (event.canceled) return;
    const sourceData = event.operation.source?.data as DragData | undefined;
    const targetData = event.operation.target?.data as DropData | undefined;
    if (!event.operation.target || !sourceData || !targetData) return;
    if (sourceData.fromStatus === targetData.status) return;

    const sourceIdx = STATUS_ORDER.indexOf(sourceData.fromStatus as BoardStatus);
    const targetIdx = STATUS_ORDER.indexOf(targetData.status as BoardStatus);
    // Require confirmation when skipping stages forward to prevent accidental status jumps.
    const skipsStage = sourceIdx >= 0 && targetIdx > sourceIdx + 1;
    if (skipsStage) {
      const targetLabel = t(STATUS_CONFIG[targetData.status].labelKey);
      const proceed = await confirm(t('skipStageMessage', { status: targetLabel }), {
        title: t('skipStageTitle'),
        confirmLabel: t('markAs', { status: targetLabel }),
      });
      if (!proceed) return;
    }

    await moveItems(sourceData.itemIds, sourceData.fromStatus, targetData.status, !skipsStage);
  }

  async function moveItems(
    itemIds: number[],
    from: KitchenStatus,
    to: KitchenStatus,
    silent: boolean,
  ) {
    const results = await Promise.all(
      itemIds.map((id) => updateItemStatus(id, to, { silent, expectedStatus: from })),
    );
    const failed = results.filter((result) => !result).length;
    if (failed > 0) {
      toast.error(t('itemsUpdateFailed', { count: failed }));
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <DragDropProvider
        sensors={(defaults) => [
          ...defaults.filter((sensor) => sensor !== PointerSensor),
          PointerSensor.configure({
            activationConstraints: [new PointerActivationConstraints.Distance({ value: 6 })],
            preventActivation: () => false,
          }),
        ]}
        onDragEnd={handleDragEnd}
      >
        <div
          data-testid="kds-board"
          className="flex min-h-0 flex-1 gap-3 overflow-x-auto portrait:max-lg:grid portrait:max-lg:auto-rows-fr portrait:max-lg:grid-cols-2"
        >
          {STATUS_ORDER.map((status) => {
            const groups = groupsByStatus[status];
            return (
              <KdsColumn key={status} status={status} count={groups.length}>
                {groups.map(({ order, items }) => (
                  <KanbanOrderCard
                    key={`${order.id}-${status}`}
                    order={order}
                    status={status}
                    items={items}
                    updating={updating}
                    onItemOpen={(item) => setModalItem({ item, orderNumber: order.order_number })}
                    onBump={(itemIds, from, to) => moveItems(itemIds, from, to, true)}
                  />
                ))}
              </KdsColumn>
            );
          })}

          {voidedGroups.length > 0 && (
            <VoidedColumn
              groups={voidedGroups}
              onItemOpen={(item, orderNumber) => setModalItem({ item, orderNumber })}
            />
          )}
        </div>
      </DragDropProvider>

      {ConfirmDialog}

      {resolvedModalItem && (
        <KdsItemModal
          item={resolvedModalItem.item}
          orderNumber={resolvedModalItem.orderNumber}
          updating={updating === resolvedModalItem.item.id}
          onClose={() => setModalItem(null)}
          onUpdateStatus={async (itemId, status) => {
            const updated = await updateItemStatus(itemId, status, {
              expectedStatus: statusOf(resolvedModalItem.item),
            });
            if (updated) setModalItem(null);
          }}
        />
      )}
    </div>
  );
}

// The callbacks are intentionally ignored: they are recreated every render and only read their arguments.
function kanbanOrderCardPropsEqual(
  prev: { order: KdsOrder; status: KitchenStatus; items: KdsOrderItem[]; updating: number | null },
  next: { order: KdsOrder; status: KitchenStatus; items: KdsOrderItem[]; updating: number | null },
): boolean {
  return (
    prev.order === next.order &&
    prev.status === next.status &&
    prev.updating === next.updating &&
    prev.items.length === next.items.length &&
    prev.items.every((item, index) => item === next.items[index])
  );
}

const KanbanOrderCard = memo(function KanbanOrderCard({
  order,
  status,
  items,
  updating,
  onItemOpen,
  onBump,
}: {
  order: KdsOrder;
  status: KitchenStatus;
  items: KdsOrderItem[];
  updating: number | null;
  onItemOpen: (item: KdsOrderItem) => void;
  onBump: (itemIds: number[], from: KitchenStatus, to: KitchenStatus) => Promise<void>;
}) {
  const itemIds = items.map((i) => i.id);
  const [bumping, setBumping] = useState(false);
  const busy = bumping || items.some((i) => updating === i.id);
  const { ref, isDragging } = useDraggable({
    id: `order-${order.id}-${status}`,
    data: { itemIds, fromStatus: status },
  });

  return (
    <div
      ref={ref}
      className={`select-none cursor-grab active:cursor-grabbing transition ${
        isDragging ? 'opacity-40' : ''
      } ${busy ? 'pointer-events-none opacity-60' : ''}`}
    >
      <KdsTicket
        order={order}
        status={status}
        items={items}
        onItemOpen={onItemOpen}
        busy={busy}
        onBump={(next) => {
          setBumping(true);
          void onBump(itemIds, status, next).finally(() => setBumping(false));
        }}
      />
    </div>
  );
}, kanbanOrderCardPropsEqual);

// Read-only display column for voided items; drag-and-drop transitions are disabled.
function VoidedColumn({
  groups,
  onItemOpen,
}: {
  groups: Array<{ order: KdsOrder; items: KdsOrderItem[] }>;
  onItemOpen: (item: KdsOrderItem, orderNumber: string) => void;
}) {
  const t = useTranslations('kds');
  const config = STATUS_CONFIG.voided;
  const count = groups.reduce((sum, g) => sum + g.items.length, 0);

  return (
    <div className="flex min-h-0 min-w-[240px] flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-background portrait:max-lg:min-w-0">
      <div className={`flex min-h-12 items-center gap-2 px-3.5 ${config.bg}`}>
        <div className={`w-2.5 h-2.5 rounded-full ${config.color}`} />
        <span className={`text-lg font-bold ${config.text}`}>{t(config.labelKey)}</span>
        <span className="ms-auto min-w-8 rounded-full bg-background px-2.5 py-0.5 text-center text-base font-bold tabular-nums text-foreground">
          {count}
        </span>
      </div>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2">
        {groups.map(({ order, items }) => (
          <KdsTicket
            key={order.id}
            order={order}
            status="voided"
            items={items}
            onItemOpen={(item) => onItemOpen(item, order.order_number)}
          />
        ))}
        {count === 0 && (
          <div className="flex flex-col items-center justify-center py-8 text-base text-muted-foreground">
            <span>{t('emptyColumn')}</span>
          </div>
        )}
      </div>
    </div>
  );
}
