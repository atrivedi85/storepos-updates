// A bottom sheet for the phone layout: a titled panel of big buttons that slides up from the bottom.
import { el, esc, closeMenu } from './util';
import { icon } from './icons';
import type { SheetGroup } from './mobile-logic';

export interface SheetOpts {
  title: string;
  groups: SheetGroup[];
  onPick(id: string): void;
  /** 'grid' = icons with labels under them; 'list' = one row each. */
  layout?: 'grid' | 'list';
  active?: string;
  disabled?: string[];
  note?: string;
  head?: HTMLElement;
  foot?: HTMLElement | null;
}

let open: HTMLElement | null = null;
let opener: HTMLElement | null = null;

export const sheetOpen = () => !!open;

export function closeSheet() {
  if (!open) return;
  const s = open;
  open = null;
  s.remove();
  document.removeEventListener('keydown', onKey, true);
  opener?.focus?.({ preventScroll: true });
  opener = null;
}

function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && open) { e.stopPropagation(); closeSheet(); } }

export function openSheet(o: SheetOpts): HTMLElement {
  closeSheet(); closeMenu();
  opener = document.activeElement as HTMLElement | null;
  const back = el('div', 'msheet-bg');
  const box = el('div', 'msheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title });
  box.append(el('div', 'msheet-grab', { 'aria-hidden': 'true' }), el('h2', '', {}, esc(o.title)));
  if (o.head) box.append(o.head);
  for (const g of o.groups) {
    if (g.label && o.groups.length > 1) box.append(el('h3', '', {}, esc(g.label)));
    const wrap = el('div', o.layout === 'list' ? 'msheet-list' : 'msheet-grid');
    for (const item of g.items) {
      const b = el('button', `mh-tile${o.active === item.id ? ' on' : ''}${item.id === 'delete' ? ' danger' : ''}`,
        { type: 'button', 'data-id': item.id }, `<span class="sq">${icon(item.icon)}</span><span class="lb">${esc(item.label)}</span>`);
      if (o.active === item.id) b.setAttribute('aria-pressed', 'true');
      if (o.disabled?.includes(item.id)) b.disabled = true;
      b.onclick = () => { closeSheet(); o.onPick(item.id); };
      wrap.append(b);
    }
    box.append(wrap);
  }
  if (o.foot) box.append(o.foot);
  if (o.note) box.append(el('p', 'msheet-note', {}, esc(o.note)));
  back.append(box);
  back.onclick = (e) => { if (e.target === back) closeSheet(); };
  document.body.append(back);
  open = back;
  document.addEventListener('keydown', onKey, true);
  (box.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus({ preventScroll: true });
  box.scrollTop = 0;
  return back;
}
