'use client';

import { useState } from 'react';
import type { CartItem } from '@/lib/types';

/** Line ids and quantities, used to notice which check line was just added or increased. */
function snapshot(items: CartItem[]) {
  return {
    key: items.map((i) => `${i.id}:${i.quantity}`).join('|'),
    qty: new Map(items.map((i) => [i.id, i.quantity])),
  };
}

/** One check line is open (showing its controls) at a time: the last one added or increased,
 * until someone taps another. */
export function useOpenCheckLine(items: CartItem[]) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [seen, setSeen] = useState(() => snapshot(items));
  const current = snapshot(items);
  if (current.key !== seen.key) {
    const touched = items.findLast((i) => (seen.qty.get(i.id) ?? 0) < i.quantity);
    setSeen(current);
    if (touched) setChosenId(touched.id);
  }
  const openLineId = items.some((i) => i.id === chosenId)
    ? chosenId
    : (items.at(-1)?.id ?? null);
  return { openLineId, openLine: setChosenId };
}

/** Ref callback: runs once when a line opens, so a just-added item is never below the fold. */
export function keepOpenLineVisible(node: HTMLDivElement | null) {
  node?.scrollIntoView?.({ block: 'nearest' });
}
