'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { KdsItemModal } from '@/components/kds/KdsItemModal';
import { KdsTicket } from '@/components/kds/KdsTicket';
import {
  STATUS_CONFIG,
  normalizeKitchenStatus,
  type KitchenStatus,
  type KdsOrder,
  type KdsOrderItem,
} from '@/hooks/useKdsConnection';
import { useTranslations } from 'use-intl';

export interface KdsTabsViewProps {
  orders: KdsOrder[];
  updating: number | null;
  updateItemStatus: (
    itemId: number,
    status: KitchenStatus,
    opts?: { silent?: boolean; expectedStatus?: KitchenStatus },
  ) => Promise<boolean>;
}

interface ModalItem {
  item: KdsOrderItem;
  orderNumber: string;
}

export function KdsTabsView({ orders, updating, updateItemStatus }: KdsTabsViewProps) {
  const t = useTranslations('kds');
  const [activeTab, setActiveTab] = useState<KitchenStatus>('pending');
  const [modalItem, setModalItem] = useState<ModalItem | null>(null);
  const [bumpingId, setBumpingId] = useState<number | null>(null);
  const resolvedModalItem = modalItem
    ? {
        ...modalItem,
        item:
          orders
            .flatMap((order) => order.items || [])
            .find((item) => item.id === modalItem.item.id) || modalItem.item,
      }
    : null;

  async function bumpTicket(orderId: number, items: KdsOrderItem[], next: KitchenStatus) {
    setBumpingId(orderId);
    try {
      const results = await Promise.all(
        items.map((item) =>
          updateItemStatus(item.id, next, { silent: true, expectedStatus: activeTab }),
        ),
      );
      const failed = results.filter((ok) => !ok).length;
      if (failed > 0) toast.error(t('itemsUpdateFailed', { count: failed }));
    } finally {
      setBumpingId(null);
    }
  }

  const statusLabel = (s: KitchenStatus) => t(STATUS_CONFIG[s].labelKey);

  const filteredOrders = orders
    .map((order) => ({
      ...order,
      items: (order.items || []).filter(
        (item) => normalizeKitchenStatus(item.status) === activeTab,
      ),
    }))
    .filter((order) => order.items.length > 0);

  const orderCounts = (status: KitchenStatus): number =>
    orders.reduce(
      (sum, order) =>
        sum +
        (order.items || []).filter((item) => normalizeKitchenStatus(item.status) === status).length,
      0,
    );

  return (
    <>
      <div className="mb-3 inline-flex shrink-0 flex-wrap items-center gap-1.5 rounded-xl bg-card p-1">
        {(Object.keys(STATUS_CONFIG) as KitchenStatus[]).map((status) => {
          const config = STATUS_CONFIG[status];
          const count = orderCounts(status);
          const isActive = activeTab === status;
          return (
            <button
              key={status}
              onClick={() => setActiveTab(status)}
              className={`flex min-h-12 items-center gap-2 rounded-lg px-4 text-base transition-colors ${
                isActive
                  ? 'bg-brand font-semibold text-white'
                  : 'font-medium text-foreground hover:bg-accent active:bg-accent'
              }`}
            >
              <div className={`size-2.5 rounded-full ${config.color}`} />
              {statusLabel(status)}
              <span
                className={`min-w-7 rounded-full px-2 py-0.5 text-center text-sm font-bold tabular-nums ${
                  isActive
                    ? 'bg-white/20 text-white'
                    : 'bg-background text-foreground'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {filteredOrders.map((order) => (
            <KdsTicket
              key={order.id}
              order={order}
              status={activeTab}
              items={order.items}
              busy={bumpingId === order.id || order.items.some((item) => item.id === updating)}
              onItemOpen={(item) => setModalItem({ item, orderNumber: order.order_number })}
              onBump={(next) => void bumpTicket(order.id, order.items, next)}
            />
          ))}
        </div>

        {filteredOrders.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
            <p className="text-lg">
              {t('emptyItems', { status: statusLabel(activeTab).toLowerCase() })}
            </p>
            <p className="text-sm">{t('emptyHint')}</p>
          </div>
        )}
      </div>

      {resolvedModalItem && (
        <KdsItemModal
          item={resolvedModalItem.item}
          orderNumber={resolvedModalItem.orderNumber}
          updating={updating === resolvedModalItem.item.id}
          onClose={() => setModalItem(null)}
          onUpdateStatus={async (itemId, status) => {
            const updated = await updateItemStatus(itemId, status, {
              expectedStatus: normalizeKitchenStatus(resolvedModalItem.item.status),
            });
            if (updated) setModalItem(null);
          }}
        />
      )}
    </>
  );
}
