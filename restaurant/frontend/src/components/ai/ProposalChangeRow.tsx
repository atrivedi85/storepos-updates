'use client';

import { useTranslations } from 'use-intl';
import type { AiProposalChange } from '@shared/ai';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import { isBigPriceChange } from '@/lib/ai-walkthrough/registry';
import { formatChangeTarget } from './panel-helpers';

type AiTranslate = ReturnType<typeof useTranslations<'ai'>>;

const KIND_KEYS = {
  product: 'proposalKindProduct',
  category: 'proposalKindCategory',
  customer: 'proposalKindCustomer',
  charge: 'proposalKindCharge',
  addon: 'proposalKindAddon',
  addon_group: 'proposalKindAddonGroup',
} as const;

const FIELD_KEYS = {
  name: 'proposalFieldName',
  description: 'proposalFieldDescription',
  is_available: 'proposalFieldAvailability',
  price: 'proposalFieldPrice',
  category_id: 'proposalKindCategory',
  parent_id: 'proposalFieldParent',
  phone: 'proposalFieldPhone',
  email: 'proposalFieldEmail',
  address: 'proposalFieldAddress',
  notes: 'proposalFieldNotes',
  value: 'proposalFieldValue',
  order_types: 'proposalFieldOrderTypes',
  is_active: 'proposalFieldStatus',
  image_url: 'proposalFieldImage',
  product_id: 'proposalKindProduct',
  addon_group_id: 'proposalKindAddonGroup',
} as const;

/** Order of the fields shown for a new record. */
const RECORD_FIELDS = [
  'name',
  'price',
  'description',
  'category_id',
  'parent_id',
  'addon_group_id',
  'is_available',
  'phone',
  'email',
  'address',
  'notes',
  'value',
  'order_types',
] as const;

type FieldKey = keyof typeof FIELD_KEYS;

function fieldLabel(t: AiTranslate, field: string): string {
  return field in FIELD_KEYS ? t(FIELD_KEYS[field as FieldKey]) : field;
}

export function kindLabel(t: AiTranslate, change: AiProposalChange): string | null {
  return change.entityType in KIND_KEYS
    ? t(KIND_KEYS[change.entityType as keyof typeof KIND_KEYS])
    : null;
}

function chargeValue(
  type: unknown,
  value: unknown,
  formatCurrency: (amount: number) => string,
): string {
  if (typeof value !== 'number') return '—';
  return type === 'percentage' ? `${value}%` : formatCurrency(value);
}

function useValueFormatter(change: AiProposalChange) {
  const t = useTranslations('ai');
  const formatCurrency = useFormatCurrency();
  return (field: string, value: unknown): string => {
    if (value === null || value === undefined || value === '') return '—';
    if (field === 'image_url') return '';
    if (field === 'is_available') {
      return Number(value) === 0 || value === false
        ? t('proposalUnavailable')
        : t('proposalAvailable');
    }
    if (field === 'is_active') {
      return Number(value) === 0 || value === false ? t('proposalOff') : t('proposalOn');
    }
    if (field === 'price' && typeof value === 'number') return formatCurrency(value);
    if (field === 'order_types' && typeof value === 'string')
      return value.replaceAll('_', ' ').replaceAll(',', ', ');
    if (field.endsWith('_id') && typeof value === 'string') {
      return change.labels?.[value] ?? value;
    }
    return String(value);
  };
}

function ImageThumb({ value, label }: { value: unknown; label: string }) {
  return typeof value === 'string' && value.startsWith('data:image/') ? (
    // eslint-disable-next-line @next/next/no-img-element -- a stored data URI
    <img src={value} alt="" className="size-16 rounded-lg border border-border object-cover" />
  ) : (
    <span className="flex size-16 items-center justify-center rounded-lg border border-dashed border-border text-center text-[10px]">
      {label}
    </span>
  );
}

/** An add-on belongs to its group, so a change shows on every item with that group. */
function SharedAddonHint({ change }: { change: AiProposalChange }) {
  const t = useTranslations('ai');
  if (change.entityType !== 'addon' || !change.labels?.items) return null;
  return (
    <p data-testid="ai-addon-items" className="mt-1 text-muted-foreground">
      {t('proposalItemsWithAddon', { count: change.labels.items })}
    </p>
  );
}

type AddonChoice = { name: string; price: number };

function parseChoices(raw: unknown): AddonChoice[] {
  try {
    const list: unknown = JSON.parse(String(raw));
    return Array.isArray(list) ? (list as AddonChoice[]) : [];
  } catch {
    return [];
  }
}

/** A whole add-on group going onto one item: every choice with its price. */
function AddonGroupRecord({ change }: { change: AiProposalChange }) {
  const t = useTranslations('ai');
  const tProducts = useTranslations('products');
  const formatCurrency = useFormatCurrency();
  const record = change.record ?? {};
  const item = change.labels?.[String(record.product_id)] ?? String(record.product_id ?? '');
  return (
    <div data-testid="ai-proposal-create" className="min-w-0 flex-1 break-words">
      <div className="flex flex-wrap items-center gap-1.5">
        {!record.addon_group_id && (
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">
            {t('proposalNew')}
          </span>
        )}
        <span className="font-medium">
          {t('proposalKindAddonGroup')} · {String(record.name ?? '')}
        </span>
      </div>
      <dl className="mt-1 flex gap-2 text-muted-foreground">
        <dt>{t('proposalKindProduct')}</dt>
        <dd className="text-foreground">{item}</dd>
      </dl>
      <ul className="mt-1.5 divide-y divide-border rounded-lg border border-border">
        {parseChoices(record.addons).map((choice) => (
          <li key={choice.name} className="flex justify-between gap-3 px-2.5 py-1.5">
            <span className="min-w-0 break-words text-foreground">{choice.name}</span>
            <span className="shrink-0 tabular-nums text-foreground">
              +{formatCurrency(choice.price)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-muted-foreground">
        {record.is_required ? `${tProducts('required')} · ` : ''}
        {t('proposalChooseUpTo', { count: Number(record.max_selection) })}
      </p>
    </div>
  );
}

/** One reviewable change: a whole new record, or one edited field with before and after. */
export function ProposalChangeRow({ change }: { change: AiProposalChange }) {
  const t = useTranslations('ai');
  const show = useValueFormatter(change);
  const formatCurrency = useFormatCurrency();
  const kind = kindLabel(t, change);

  if (change.operation === 'create') {
    const record = change.record ?? {};
    if (change.entityType === 'addon_group') return <AddonGroupRecord change={change} />;
    return (
      <div data-testid="ai-proposal-create" className="min-w-0 flex-1 break-words">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">
            {t('proposalNew')}
          </span>
          <span className="font-medium">
            {kind} · {String(record.name ?? '')}
          </span>
        </div>
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-muted-foreground">
          {RECORD_FIELDS.filter(
            (field) => field !== 'name' && (field === 'price' || record[field] != null),
          ).map((field) => (
            <div key={field} className="contents">
              <dt>{fieldLabel(t, field)}</dt>
              <dd className="text-foreground">
                {field === 'value' && change.entityType === 'charge'
                  ? chargeValue(record.type, record.value, formatCurrency)
                  : show(field, record[field])}
              </dd>
            </div>
          ))}
        </dl>
        <SharedAddonHint change={change} />
        {change.entityType === 'customer' && (
          <p className="mt-1 text-[11px] text-muted-foreground">{t('proposalContactHint')}</p>
        )}
      </div>
    );
  }

  return (
    <div className="min-w-0 flex-1 break-words">
      <span className="font-medium">
        {kind
          ? `${kind} · ${change.entityName ?? change.entityId} · ${fieldLabel(t, change.field)}`
          : formatChangeTarget(change)}
      </span>
      {change.field === 'image_url' ? (
        <div className="flex items-center gap-2 text-muted-foreground" data-testid="ai-image-diff">
          <ImageThumb value={change.before} label={t('proposalNoImage')} />
          <span aria-hidden className="rtl-flip">
            →
          </span>
          <ImageThumb value={change.after} label={t('proposalNoImage')} />
        </div>
      ) : (
        <div className="text-muted-foreground">
          {show(change.field, change.before)} → {show(change.field, change.after)}
        </div>
      )}
      {change.field === 'price' && isBigPriceChange(change.before, change.after) && (
        <p
          role="alert"
          data-testid="ai-big-change"
          className="mt-1 rounded-md border border-amber-500/60 bg-amber-500/15 px-2 py-1 font-semibold text-amber-800 dark:text-amber-200"
        >
          {t('showBigChange')}
        </p>
      )}
      <SharedAddonHint change={change} />
      {change.entityType === 'customer' && (
        <p className="mt-1 text-[11px] text-muted-foreground">{t('proposalContactHint')}</p>
      )}
    </div>
  );
}

/** Short text for the undo card and the checkbox label. */
export function changeSummary(t: AiTranslate, change: AiProposalChange): string {
  const kind = kindLabel(t, change);
  if (change.operation === 'create') {
    return `${t('proposalNew')}: ${kind ?? change.entityType} ${String(change.record?.name ?? change.entityName ?? '')}`.trim();
  }
  if (kind)
    return `${kind} · ${change.entityName ?? change.entityId} · ${fieldLabel(t, change.field)}`;
  return formatChangeTarget(change);
}
