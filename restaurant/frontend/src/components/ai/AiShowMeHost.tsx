'use client';

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { useTranslations } from 'use-intl';
import { Button } from '@/components/ui/button';
import { pushEscapeLayer } from '@/components/ui/overlay';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import {
  TO_FIELD_MS,
  TO_ITEM_MS,
  WALKTHROUGH_IDLE,
  isWalkthroughActive,
  shouldSave,
  typedText,
  typingSteps,
  walkthroughEndNotice,
  walkthroughReducer,
  walkthroughTimerMs,
  type WalkthroughEvent,
  type WalkthroughState,
} from '@/lib/ai-walkthrough/machine';
import type { WalkthroughAnchor, WalkthroughPlan } from '@/lib/ai-walkthrough/registry';
import { AI_SHOW_APPLIED_EVENT, useAiShowMeStore, type AiShowRequest } from '@/store/ai-show-me';

type Box = { top: number; left: number; width: number; height: number };
type Found = { row: Box | null; field: Box };

const RING = 6;
const DOCK_WIDTH = 360;
const DOCK_HEIGHT = 240;
const EDGE = 12;
const LOOK_EVERY_MS = 120;
/** One notice at a time: a new show replaces what the last one said. */
const SHOW_TOAST_ID = 'ai-show-me';

function boxOf(element: Element): Box {
  const rect = element.getBoundingClientRect();
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
}

function onScreen(element: Element): boolean {
  return element.getClientRects().length > 0;
}

/**
 * Finds the item by comparing marker values; no selector is ever built from proposal text.
 * Only the markers named in the registry are looked at.
 */
function locate(anchor: WalkthroughAnchor): { row: Element | null; field: Element } | null {
  if (anchor.kind === 'element') {
    const field = document.getElementById(anchor.elementId);
    return field && onScreen(field) ? { row: null, field } : null;
  }
  const rows = document.querySelectorAll(`[${anchor.rowAttribute}]`);
  for (const row of Array.from(rows)) {
    if (row.getAttribute(anchor.rowAttribute) !== anchor.rowId || !onScreen(row)) continue;
    for (const field of Array.from(row.querySelectorAll('[data-ai-field]'))) {
      if (field.getAttribute('data-ai-field') === anchor.field && onScreen(field)) {
        return { row, field };
      }
    }
  }
  return null;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Our own pointer: a blue arrow with a soft ring, drawn with the theme colours. */
function Pointer({ x, y, glideMs }: { x: number; y: number; glideMs: number }) {
  return (
    <div
      aria-hidden="true"
      data-testid="ai-show-pointer"
      className="pointer-events-none fixed start-0 top-0 z-[2304]"
      style={{
        transform: `translate(${x}px, ${y}px)`,
        transition: glideMs > 0 ? `transform ${glideMs}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none',
      }}
    >
      <span className="absolute -start-4 -top-4 size-8 rounded-full bg-primary/25 ring-2 ring-primary/40" />
      <svg width="30" height="34" viewBox="0 0 30 34" className="relative drop-shadow-lg">
        <path
          d="M3 2 L3 26 L9.5 20.5 L14 31 L18.5 29 L14 18.5 L23 18.5 Z"
          fill="var(--primary)"
          stroke="white"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function Running({ request }: { request: AiShowRequest }) {
  const t = useTranslations('ai');
  const tCommon = useTranslations('common');
  const tSettings = useTranslations('settings');
  const router = useRouter();
  const formatCurrency = useFormatCurrency();
  const clear = useAiShowMeStore((s) => s.clear);
  const { plans, onConfirm } = request;

  const display = useCallback(
    (plan: WalkthroughPlan, value: string | number | null): string => {
      if (value === null || value === '') return '—';
      if (plan.format === 'money' && typeof value === 'number') return formatCurrency(value);
      if (plan.format === 'availability') {
        return Number(value) === 0 ? tCommon('inactive') : tCommon('active');
      }
      if (plan.format === 'onOff') {
        return Number(value) === 0 ? t('proposalOff') : t('proposalOn');
      }
      return String(value);
    },
    [formatCurrency, t, tCommon],
  );

  const stateRef = useRef<WalkthroughState>(WALKTHROUGH_IDLE);
  const savingRef = useRef(false);
  const [state, rawDispatch] = useReducer(walkthroughReducer, WALKTHROUGH_IDLE);
  const dispatch = useCallback(
    (event: WalkthroughEvent) => {
      const before = stateRef.current;
      const after = walkthroughReducer(before, event);
      stateRef.current = after;
      rawDispatch(event);
      // The only save: the person pressed Confirm, and it goes through the card's own apply.
      if (shouldSave(before, after) && !savingRef.current) {
        savingRef.current = true;
        void onConfirm(plans.map((plan) => plan.changeId))
          .catch(() => false)
          .then((ok) => dispatch({ type: ok ? 'saveOk' : 'saveFailed' }));
      }
    },
    [onConfirm, plans],
  );

  const plan = plans[Math.min(state.index, plans.length - 1)];
  const newText = display(plan, plan.after);
  const [found, setFound] = useState<Found | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const bannerRef = useRef<HTMLDivElement | null>(null);

  // Start once, from the first change. A notice left from an earlier show is taken away.
  useEffect(() => {
    toast.dismiss(SHOW_TOAST_ID);
    dispatch({
      type: 'start',
      count: plans.length,
      typeSteps: typingSteps(display(plans[0], plans[0].after)),
      reducedMotion: prefersReducedMotion(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one start per walkthrough
  }, []);

  // Go to the page of the current change, then look for the item until it is on screen.
  const index = state.index;
  const phase = state.phase;
  useEffect(() => {
    if (phase !== 'finding') return;
    router.push(plans[index].href);
    let scrolled = false;
    const timer = window.setInterval(() => {
      const hit = locate(plans[index].anchor);
      if (!hit) return;
      if (!scrolled) {
        scrolled = true;
        hit.field.scrollIntoView({ block: 'center', inline: 'nearest' });
        return;
      }
      window.clearInterval(timer);
      setFound({ row: hit.row ? boxOf(hit.row) : null, field: boxOf(hit.field) });
      dispatch({ type: 'found' });
    }, LOOK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [phase, index, plans, router, dispatch]);

  // Keep the highlight on the field if the page moves under it.
  const active = isWalkthroughActive(state);
  useEffect(() => {
    if (!active || phase === 'finding') return;
    const measure = () => {
      const hit = locate(plans[index].anchor);
      if (hit) setFound({ row: hit.row ? boxOf(hit.row) : null, field: boxOf(hit.field) });
    };
    const timer = window.setInterval(measure, 250);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [active, phase, index, plans]);

  // Each moving phase lasts a fixed time.
  useEffect(() => {
    const ms = walkthroughTimerMs(state);
    if (ms === null) return;
    const timer = window.setTimeout(() => dispatch({ type: 'timer' }), ms);
    return () => window.clearTimeout(timer);
  }, [state, dispatch]);

  // Any key from the person stops the show; it does not reach the page behind.
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as Node | null;
      const inside =
        target && (dockRef.current?.contains(target) || bannerRef.current?.contains(target));
      if (inside && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      dispatch({ type: stateRef.current.phase === 'ready' ? 'cancel' : 'touch' });
    };
    window.addEventListener('keydown', onKey, true);
    // Top of the shared Escape stack while the show runs, so no dialog underneath closes instead.
    const popEscapeLayer = pushEscapeLayer({
      current: () => dispatch({ type: stateRef.current.phase === 'ready' ? 'cancel' : 'touch' }),
    });
    return () => {
      window.removeEventListener('keydown', onKey, true);
      popEscapeLayer();
    };
  }, [active, dispatch]);

  // When it is over: say what happened, give the screen back, and bring the assistant back.
  const notice = walkthroughEndNotice(state);
  useEffect(() => {
    if (!notice) return;
    if (notice === 'saved') {
      const lines = plans.map((item) =>
        t('showSavedLine', {
          field:
            item.field === 'price'
              ? t('proposalFieldPrice')
              : item.field === 'name'
                ? t('proposalFieldName')
                : item.field === 'is_available'
                  ? t('proposalFieldAvailability')
                  : item.field === 'value'
                    ? t('proposalFieldValue')
                    : tSettings('footerMessage'),
          name: item.entityName,
          value: display(item, item.after),
        })
          .replace(/\s+/g, ' ')
          .trim(),
      );
      toast.success(lines.join(' · '), { id: SHOW_TOAST_ID, duration: 4000 });
      window.dispatchEvent(new Event(AI_SHOW_APPLIED_EVENT));
    } else if (notice === 'notFound') {
      toast(t('showNotFound'), { id: SHOW_TOAST_ID });
    } else if (notice === 'stopped') {
      toast(t('showStopped'), { id: SHOW_TOAST_ID });
    }
    clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one notice per ending
  }, [notice]);

  useLayoutEffect(() => {
    if (phase === 'ready') dockRef.current?.focus();
  }, [phase, index]);

  if (!active) return null;

  const field = found?.field ?? null;
  const row = found?.row ?? null;
  const showField = field && phase !== 'finding' && phase !== 'toItem';
  const showValue = field && (phase === 'typing' || phase === 'ready' || phase === 'saving');
  const waiting = phase === 'ready' || phase === 'saving';
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  // The box the new value is typed in: over the field, wide enough for the whole value.
  const typed = typedText(newText, state.typed, state.typeSteps);
  const alignEnd = plan.format === 'money';
  const last = state.index === state.count - 1;
  let chip: Box | null = null;
  if (field) {
    const width = Math.min(
      Math.max(field.width + RING * 2, Array.from(newText).length * 10 + 32),
      520,
      viewportWidth - EDGE * 2,
    );
    const left = alignEnd ? field.left + field.width + RING - width : field.left - RING;
    // Centred on the field, so a small line of text is covered evenly and its neighbours stay readable.
    const height = Math.max(32, field.height + RING * 2);
    chip = {
      top: field.top + field.height / 2 - height / 2,
      left: clamp(left, EDGE, viewportWidth - width - EDGE),
      width,
      height,
    };
  }

  // Pointer: waits at the side, glides to the item, then rests at the corner of the value box.
  let pointer = { x: viewportWidth - 160, y: viewportHeight / 2 };
  let glideMs = 0;
  if (field && phase === 'toItem') {
    const target = row ?? field;
    pointer = {
      x: target.left + Math.min(90, target.width / 2),
      y: target.top + target.height / 2,
    };
    glideMs = TO_ITEM_MS;
  } else if (chip && phase !== 'finding') {
    pointer = { x: chip.left + chip.width - 4, y: chip.top + chip.height - 2 };
    glideMs = TO_FIELD_MS;
  }
  if (state.reducedMotion) glideMs = 0;

  const dockBelow = chip ? chip.top + chip.height + 38 : 0;
  const dockTop = chip
    ? dockBelow + DOCK_HEIGHT <= viewportHeight - EDGE
      ? dockBelow
      : Math.max(64, chip.top - 14 - DOCK_HEIGHT)
    : 0;
  const dockLeft = chip
    ? clamp(
        alignEnd ? chip.left + chip.width - DOCK_WIDTH : chip.left,
        EDGE,
        viewportWidth - DOCK_WIDTH - EDGE,
      )
    : 0;

  return createPortal(
    <div data-testid="ai-show" data-phase={phase}>
      {/* The first touch only stops the show; it never lands on the page behind. */}
      <div
        data-testid="ai-show-shield"
        className="fixed inset-0 z-[2300]"
        onPointerDown={(event) => {
          event.preventDefault();
          dispatch({ type: 'touch' });
        }}
        onWheel={() => dispatch({ type: 'touch' })}
      />

      <div
        ref={bannerRef}
        role="status"
        data-testid="ai-show-banner"
        className="fixed start-1/2 top-[calc(var(--flo-sidebar-block-start,0px)+0.75rem)] z-[2305] flex -translate-x-1/2 items-center gap-3 rounded-full border border-primary bg-card py-1.5 ps-5 pe-1.5 text-sm font-medium text-foreground shadow-2xl rtl:translate-x-1/2"
      >
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full rounded-full bg-primary opacity-60 motion-safe:animate-ping" />
          <span className="relative inline-flex size-2.5 rounded-full bg-primary" />
        </span>
        <span>{t('showBanner')}</span>
        <Button
          type="button"
          variant="outline"
          className="min-h-12 min-w-20 rounded-full"
          data-testid="ai-show-stop"
          onClick={() => dispatch({ type: 'stop' })}
        >
          {t('stop')}
        </Button>
      </div>

      {row && phase !== 'finding' && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[2301] rounded-lg bg-primary/10 outline outline-1 outline-primary/50"
          style={{ top: row.top, left: row.left, width: row.width, height: row.height }}
        />
      )}

      {showField && !showValue && field && (
        <div
          aria-hidden="true"
          data-testid="ai-show-highlight"
          className="pointer-events-none fixed z-[2302] rounded-lg outline outline-2 outline-primary ring-4 ring-primary/30"
          style={{
            top: field.top - RING,
            left: field.left - RING,
            width: field.width + RING * 2,
            height: field.height + RING * 2,
          }}
        />
      )}

      {showValue && chip && (
        <div
          data-testid="ai-show-value"
          className={`pointer-events-none fixed z-[2303] flex items-center rounded-lg bg-card px-3 text-base font-semibold tabular-nums text-foreground outline outline-2 outline-primary ring-4 ring-primary/30 ${alignEnd ? 'justify-end' : 'justify-start'}`}
          style={{ top: chip.top, left: chip.left, width: chip.width, height: chip.height }}
        >
          <span className="truncate whitespace-pre">{typed}</span>
          {phase === 'typing' && (
            <span aria-hidden="true" className="ms-0.5 h-5 w-0.5 shrink-0 bg-primary" />
          )}
        </div>
      )}

      <Pointer x={pointer.x} y={pointer.y} glideMs={glideMs} />

      {waiting && field && (
        <div
          ref={dockRef}
          tabIndex={-1}
          role="dialog"
          aria-label={t('showBanner')}
          data-testid="ai-show-dock"
          className="fixed z-[2305] space-y-3 rounded-xl border border-primary bg-card p-4 text-foreground shadow-2xl outline-none"
          style={{ top: dockTop, left: dockLeft, width: DOCK_WIDTH }}
        >
          <div>
            <p className="truncate text-sm text-muted-foreground">{plan.entityName}</p>
            <p className="flex flex-wrap items-baseline gap-x-2 text-lg font-semibold tabular-nums">
              <span className="max-w-full truncate text-muted-foreground line-through">
                {display(plan, plan.before)}
              </span>
              <span aria-hidden="true" className="rtl-flip text-muted-foreground">
                →
              </span>
              <span className="max-w-full truncate" data-testid="ai-show-new">
                {newText}
              </span>
            </p>
          </div>
          {plan.bigChange && (
            <p
              role="alert"
              data-testid="ai-show-big-change"
              className="rounded-lg border border-amber-500/60 bg-amber-500/15 px-3 py-2 text-sm font-semibold text-amber-800 dark:text-amber-200"
            >
              {t('showBigChange')}
            </p>
          )}
          <p className="text-sm text-muted-foreground">{t('showNothingSaved')}</p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-12 flex-1"
              disabled={phase === 'saving'}
              data-testid="ai-show-cancel"
              onClick={() => dispatch({ type: 'cancel' })}
            >
              {tCommon('cancel')}
            </Button>
            {last ? (
              <Button
                type="button"
                className="min-h-12 flex-1"
                disabled={phase === 'saving'}
                data-testid="ai-show-confirm"
                onClick={() => dispatch({ type: 'confirm' })}
              >
                {tCommon('confirm')}
              </Button>
            ) : (
              <Button
                type="button"
                className="min-h-12 flex-1"
                data-testid="ai-show-next"
                onClick={() => {
                  const next = plans[state.index + 1];
                  dispatch({ type: 'next', typeSteps: typingSteps(display(next, next.after)) });
                }}
              >
                {t('showNext', { current: state.index + 2, total: state.count })}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

/** Draws the walkthrough over the app. Mounted once, next to the assistant panel. */
export function AiShowMeHost() {
  const request = useAiShowMeStore((s) => s.request);
  if (!request) return null;
  return <Running key={request.proposalId} request={request} />;
}

/** Reloads the page behind after a shown change was saved, so it shows the saved value. */
export function AiShowAppliedRefresh({ children }: { children: React.ReactNode }) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((value) => value + 1);
    window.addEventListener(AI_SHOW_APPLIED_EVENT, bump);
    return () => window.removeEventListener(AI_SHOW_APPLIED_EVENT, bump);
  }, []);
  return (
    <div key={version} className="contents">
      {children}
    </div>
  );
}
