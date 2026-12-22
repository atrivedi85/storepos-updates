'use client';

import { SlidersHorizontal } from 'lucide-react';
import { useTranslations } from 'use-intl';
import type { Product } from '@/lib/types';
import api from '@/lib/api';
import { nameToColor } from '@/lib/image-utils';
import { productNeedsCustomizer } from '@/lib/product-variants';
import { parseDbTimestamp } from '@/lib/utils';
import TagBadge from './DietaryBadge';

export interface ProductTileProps {
  product: Product;
  /** How many of this product are already on the check. */
  inCartQty: number;
  /** Photo layout; off for menus without photos, where a text tile reads better. */
  showPhoto: boolean;
  /** Tailwind background class for the category colour edge, when the category has a colour. */
  categoryStripeClass: string | null;
  disabled: boolean;
  onClick: () => void;
  'data-testid': string;
  formatPrice: (amount: number) => string;
}

/** One menu button on the order screen: a photo tile, or a text tile with a category colour edge. */
export function ProductTile({
  product,
  inCartQty,
  showPhoto,
  categoryStripeClass,
  disabled,
  onClick,
  formatPrice,
  'data-testid': testId,
}: ProductTileProps) {
  const t = useTranslations('pos');
  const tracked = Boolean(product.track_inventory);
  const soldOut = tracked && product.stock_quantity <= 0;
  const lowStock =
    tracked && !soldOut && product.stock_quantity <= (product.low_stock_threshold || 0);
  const firstTag = product.tags && product.tags.length > 0 ? product.tags[0] : null;

  const stockBadge = soldOut ? (
    <span className="rounded-md bg-rd-red px-2 py-0.5 text-sm font-bold text-white pointer-events-none">
      {t('outOfStock')}
    </span>
  ) : lowStock ? (
    <span className="rounded-md bg-rd-amber px-2 py-0.5 text-sm font-bold text-rd-amber-ink pointer-events-none">
      {t('lowStock')}
    </span>
  ) : null;

  return (
    <button
      data-testid={testId}
      data-tour="pos-product-card"
      data-layout={showPhoto ? 'photo' : 'text'}
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`relative flex flex-col overflow-hidden rounded-2xl border border-input bg-card text-start transition-colors cursor-pointer touch-manipulation hover:border-rd-blue-text active:border-rd-blue-text active:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50 disabled:cursor-not-allowed ${
        showPhoto ? 'min-h-36 p-2.5' : 'min-h-24 justify-between gap-2 py-3 ps-4.5 pe-2.5'
      }`}
    >
      {!showPhoto && (
        <span
          aria-hidden="true"
          className={`absolute inset-y-0 start-0 w-2 ${categoryStripeClass ?? 'bg-rd-outline'}`}
        />
      )}
      {inCartQty > 0 && (
        <span className="absolute top-0 end-0 z-10 flex h-7 min-w-7 items-center justify-center rounded-es-xl bg-brand px-1.5 text-sm font-bold tabular-nums text-white">
          {inCartQty}
        </span>
      )}

      {showPhoto && (
        <div className="relative mb-2.5 aspect-[4/3] w-full shrink-0 overflow-hidden rounded-lg">
          {/* Always-visible background tile — no flash when image loads */}
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{ backgroundColor: nameToColor(product.name) }}
          >
            <span className="text-2xl font-bold text-white/80">
              {product.name.substring(0, 2).toUpperCase()}
            </span>
          </div>
          {product.has_image && (
            <img
              src={`${api.defaults.baseURL}/products/${product.id}/image?t=${product.updated_at ? parseDbTimestamp(product.updated_at).getTime() : 0}`}
              alt={product.name}
              className="absolute inset-0 h-full w-full rounded-lg object-cover"
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = 'none';
              }}
            />
          )}
          {stockBadge && <span className="absolute top-1.5 start-1.5 z-10">{stockBadge}</span>}
          {firstTag && (
            <span className="absolute bottom-1.5 end-1.5 z-10">
              <TagBadge tag={firstTag} />
            </span>
          )}
        </div>
      )}

      <div className="min-w-0">
        <h3
          className={`font-semibold leading-snug text-foreground ${
            showPhoto ? 'line-clamp-2 text-base' : 'line-clamp-3 text-[17px]'
          } ${!showPhoto && inCartQty > 0 ? 'pe-5' : ''}`}
        >
          {product.name}
        </h3>
        {product.requires_kitchen === false && (
          <p className="text-sm leading-snug text-muted-foreground">{t('readyMadeNoKitchen')}</p>
        )}
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <p className="text-[17px] font-bold tabular-nums text-rd-blue-text">
          {formatPrice(Number(product.price))}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          {!showPhoto && stockBadge}
          {!showPhoto && firstTag && <TagBadge tag={firstTag} />}
          {productNeedsCustomizer(product) && (
            <span
              className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground"
              title={t('customisable')}
              aria-label={t('customisable')}
            >
              <SlidersHorizontal size={18} />
            </span>
          )}
        </div>
      </div>
    </button>
  );
}
