'use client';

import { useTranslations } from 'use-intl';
import type { TableTone } from '@/lib/table-tone';

/** The word shown for a table state, in the store's language. */
export function useTableToneLabel(): (tone: TableTone) => string {
  const tTables = useTranslations('tables');
  const tServer = useTranslations('serverApp');
  return (tone) => {
    switch (tone) {
      case 'open':
        return tServer('openOrder');
      case 'ready':
        return tServer('statusReady');
      case 'bill':
        return tTables('statusBillPrinted');
      case 'reserved':
        return tTables('statusReserved');
      case 'held':
        return tTables('statusHeld');
      case 'cleaning':
        return tTables('statusCleaning');
      default:
        return tTables('statusAvailable');
    }
  };
}
