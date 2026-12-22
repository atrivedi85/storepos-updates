'use client';

import { useEffect, useMemo, useRef } from 'react';
import { Search, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Category, Product, ProductVariant } from '@/lib/types';
import { useCartStore } from '@/store/cart';
import { usePosSettingsStore } from '@/store/pos-settings';
import { ProductTile } from './ProductTile';
import { useTranslations } from 'use-intl';
import { fractionalQuantityStep } from '@/lib/utils';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import { resolveScannedProduct } from '@/lib/scale-barcode';
import { subscribeToQuickSearch } from '@/lib/quick-search';
import { parseQuantitySearch } from '@/lib/quantity-search';
import {
  sortCategories,
  sortProducts,
  type PosCategorySort,
  type PosItemSort,
} from '@/lib/pos-sort';
import { categoryStripe, getCategoryColorClasses } from '@/lib/category-colors';
import CollapsiblePosChoices from './CollapsiblePosChoices';

/** The category chip shared by both category row modes. */
function CategoryChip({
  categoryName,
  categoryColor,
  isSelected,
  onSelect,
  wrap = false,
  dotClass,
}: {
  categoryName: string;
  categoryColor: string | null;
  isSelected: boolean;
  onSelect: () => void;
  wrap?: boolean;
  /** Colour dot that ties the button to its text tiles. */
  dotClass?: string;
}) {
  const colorClasses = getCategoryColorClasses(categoryColor);
  return (
    <button
      onClick={onSelect}
      title={categoryName}
      className={`${wrap ? `${isSelected ? 'max-w-80' : 'max-w-56'} shrink-0 line-clamp-2 break-words text-start leading-tight` : 'max-w-56 truncate whitespace-nowrap'} min-h-12 px-5 py-2 rounded-xl text-base font-semibold transition-colors touch-manipulation ${
        isSelected
          ? colorClasses
            ? `${colorClasses.activeBg} ${colorClasses.activeText}`
            : 'bg-brand text-white'
          : colorClasses
            ? `${colorClasses.bg} ${colorClasses.text} border ${colorClasses.border} hover:opacity-80`
            : 'bg-card text-foreground border border-input hover:bg-accent active:bg-accent'
      }`}
    >
      {dotClass && !isSelected && (
        <span
          aria-hidden="true"
          className={`me-2 inline-block size-2.5 rounded-full align-middle ${dotClass}`}
        />
      )}
      {categoryName}
    </button>
  );
}

/**
 * The category row. The cashier POS opts into the measured collapse row; the
 * Server App keeps the horizontal-scroll layout unchanged.
 */
function CategoryRow({
  className,
  collapse,
  categories,
  selectedCategory,
  setSelectedCategory,
  allLabel,
  resetKey,
  dotClassFor,
}: {
  className: string;
  collapse: boolean;
  categories: Category[];
  selectedCategory: Category['id'] | null;
  setSelectedCategory: (id: Category['id'] | null) => void;
  allLabel: string;
  resetKey: string | null;
  dotClassFor: (category: Category) => string | undefined;
}) {
  const allChip = (
    <button
      onClick={() => setSelectedCategory(null)}
      title={collapse ? allLabel : undefined}
      className={`${collapse ? 'min-w-0 truncate ' : ''}min-h-12 px-5 py-2 rounded-xl text-base font-semibold whitespace-nowrap transition-colors touch-manipulation ${
        !selectedCategory
          ? 'bg-brand text-white'
          : 'bg-card text-foreground border border-input hover:bg-accent active:bg-accent'
      }`}
    >
      {allLabel}
    </button>
  );

  const categoryChips = categories
    .filter((cat) => cat.id != null)
    .map((cat) => ({
      key: String(cat.id),
      render: () => (
        <CategoryChip
          categoryName={cat.name}
          categoryColor={cat.color}
          isSelected={selectedCategory != null && String(selectedCategory) === String(cat.id)}
          onSelect={() => setSelectedCategory(cat.id)}
          wrap={!collapse}
          dotClass={dotClassFor(cat)}
        />
      ),
    }));

  if (!collapse) {
    return (
      <div
        data-testid="pos-category-row"
        className={`flex flex-nowrap gap-2 ${className} overflow-x-auto`}
      >
        {allChip}
        {categoryChips.map((chip) => (
          <div key={chip.key} className="shrink-0">
            {chip.render()}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={className}>
      <CollapsiblePosChoices
        data-testid="pos-category-row"
        ariaLabel={allLabel}
        resetKey={resetKey}
        choices={[
          { key: 'all', node: allChip },
          ...categoryChips.map((chip) => ({
            key: chip.key,
            node: chip.render(),
          })),
        ]}
        mandatoryKeys={['all', ...(selectedCategory != null ? [String(selectedCategory)] : [])]}
      />
    </div>
  );
}

function isValidProductQuantity(product: Product, quantity: number): boolean {
  if (!Number.isFinite(quantity) || quantity <= 0) return false;
  if (Number.isInteger(quantity)) return true;
  const step = fractionalQuantityStep(product);
  return step !== null && Math.abs(quantity / step - Math.round(quantity / step)) <= 1e-8;
}

function filterProductsByCategoryAndQuery(
  products: Product[],
  filterCategoryId: string | null,
  query: string,
): Product[] {
  const normalizedQuery = query.toLowerCase();
  return products.filter((p) => {
    const matchCat =
      filterCategoryId === null ||
      (p.category_id != null && String(p.category_id) === filterCategoryId);
    const matchSearch = !normalizedQuery || p.name.toLowerCase().includes(normalizedQuery);
    return matchCat && matchSearch;
  });
}

interface Props {
  categories: Category[];
  products: Product[];
  selectedCategory: string | null;
  setSelectedCategory: (id: string | null) => void;
  search: string;
  setSearch: (s: string) => void;
  currency: string;
  onProductClick: (product: Product, quantity: number) => void;
  /** A scanned variant goes through the cart customizer, so required add-ons and sold-out gating still apply. */
  onScannedVariant: (product: Product, variant: ProductVariant, quantity: number) => void;
  sidebarOpen?: boolean;
  /** Overrides for hosts that keep their own cart, such as the Server App's tableside draft. */
  cartQuantities?: ReadonlyMap<Product['id'], number>;
  onScaledProduct: (product: Product, quantity: number) => void;
  formatPrice?: (amount: number) => string;
  showImages?: boolean;
  gridClassName?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  /** Cashier-POS opt-in: measured collapsed category row with a toggle. */
  collapseCategories?: boolean;
  categorySort?: PosCategorySort;
  itemSort?: PosItemSort;
}

export default function ProductGrid({
  categories,
  products,
  selectedCategory,
  setSelectedCategory,
  search,
  setSearch,
  onProductClick,
  onScannedVariant,
  cartQuantities: cartQuantitiesOverride,
  onScaledProduct,
  formatPrice,
  showImages,
  gridClassName,
  searchPlaceholder,
  disabled = false,
  collapseCategories = false,
  categorySort = 'saved',
  itemSort = 'saved',
}: Props) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const cart = useCartStore();
  const { showProductImages: showProductImagesSetting } = usePosSettingsStore();
  const showProductImages = showImages ?? showProductImagesSetting;
  const t = useTranslations('pos');
  const tCommon = useTranslations('common');
  const validateSelectionQuantity = (product: Product, quantity: number) => {
    if (isValidProductQuantity(product, quantity)) return true;
    toast.error(t('orderQuantityInvalid'));
    return false;
  };
  const tenantFmt = useFormatCurrency();
  const fmt = formatPrice ?? tenantFmt;
  useEffect(() => {
    const focusSearchInput = () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    return subscribeToQuickSearch(focusSearchInput);
  }, []);
  const cartStoreQuantities = useMemo(() => {
    const quantities = new Map<Product['id'], number>();
    for (const item of cart.items) {
      quantities.set(item.product.id, (quantities.get(item.product.id) || 0) + item.quantity);
    }
    return quantities;
  }, [cart.items]);
  const cartQuantities = cartQuantitiesOverride ?? cartStoreQuantities;

  const parsedSearch = useMemo(() => parseQuantitySearch(search), [search]);
  const activeQuery = parsedSearch ? parsedSearch.query : search;

  const categoryById = useMemo(
    () => new Map(categories.map((cat) => [String(cat.id), cat])),
    [categories],
  );
  const rootCategories = useMemo(
    () => categories.filter((cat) => cat.is_active !== false && !cat.parent_id),
    [categories],
  );
  const sortedCategories = useMemo(
    () => sortCategories(rootCategories, categorySort),
    [rootCategories, categorySort],
  );
  const selectedCategoryObj = selectedCategory ? categoryById.get(String(selectedCategory)) : null;
  const activeRootId = selectedCategoryObj
    ? selectedCategoryObj.parent_id && categoryById.has(String(selectedCategoryObj.parent_id))
      ? String(selectedCategoryObj.parent_id)
      : String(selectedCategoryObj.id)
    : selectedCategory;
  const activeSubcategoryId =
    selectedCategoryObj?.parent_id && categoryById.has(String(selectedCategoryObj.parent_id))
      ? String(selectedCategoryObj.id)
      : null;

  const activeSubcategories = useMemo(() => {
    if (!activeRootId) return [];
    const children = categories.filter(
      (cat) => cat.is_active !== false && String(cat.parent_id) === String(activeRootId),
    );
    return sortCategories(children, categorySort);
  }, [categories, activeRootId, categorySort]);

  const filterCategoryId = selectedCategory ? activeSubcategoryId || String(activeRootId) : null;

  const sortedProducts = useMemo(() => sortProducts(products, itemSort), [products, itemSort]);

  const filtered = filterProductsByCategoryAndQuery(sortedProducts, filterCategoryId, activeQuery);
  const menuHasPhotos = showProductImages && products.some((p) => p.has_image);
  const categoryStripeClass = (product: Product): string | null => {
    const own = product.category_id != null ? categoryById.get(String(product.category_id)) : null;
    if (!own) return null;
    const parent = own.parent_id != null ? categoryById.get(String(own.parent_id)) : null;
    return categoryStripe(own.color ?? parent?.color, rootCategories.indexOf(parent ?? own));
  };

  return (
    <div
      data-testid="pos-product-grid"
      className="flex-1 flex flex-col min-w-0 h-full overflow-hidden"
    >
      <div className="shrink-0 mb-2">
        <div className="relative mb-2">
          <Search
            size={20}
            className="absolute start-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.nativeEvent?.isComposing ||
                (e as { isComposing?: boolean }).isComposing ||
                e.keyCode === 229
              ) {
                return;
              }
              const currentSearch =
                typeof e.currentTarget?.value === 'string' ? e.currentTarget.value : search;
              if (e.key === 'Escape' && currentSearch) {
                e.stopPropagation?.();
                setSearch('');
                return;
              }
              if (e.key !== 'Enter' || disabled) return;
              // Typed or pasted barcode, or multiplier search (e.g. 3*latte)
              const trimmed = currentSearch.trim();
              if (!trimmed) return;
              const rawMatch = resolveScannedProduct(trimmed, products);
              const parsedQty = rawMatch ? null : parseQuantitySearch(trimmed);
              const targetCode = parsedQty ? parsedQty.query : trimmed;
              if (!targetCode) return;
              const quantityToAdd = parsedQty ? parsedQty.quantity : 1;
              const match = rawMatch ?? resolveScannedProduct(targetCode, products);
              if (match) {
                if (match.scaleBarcode) {
                  const matchedQuantity = match.quantity * quantityToAdd;
                  if (!validateSelectionQuantity(match.product, matchedQuantity)) return;
                  onScaledProduct(match.product, matchedQuantity);
                } else if (match.variant) {
                  if (!validateSelectionQuantity(match.product, quantityToAdd)) return;
                  onScannedVariant(match.product, match.variant, quantityToAdd);
                } else {
                  if (!validateSelectionQuantity(match.product, quantityToAdd)) return;
                  onProductClick(match.product, quantityToAdd);
                }
                setSearch('');
                return;
              }

              const liveFiltered =
                currentSearch === search
                  ? filtered
                  : filterProductsByCategoryAndQuery(sortedProducts, filterCategoryId, targetCode);
              const matchedProduct =
                liveFiltered.find((p) => p.name.toLowerCase() === targetCode.toLowerCase()) ||
                (liveFiltered.length === 1 ? liveFiltered[0] : null);

              if (matchedProduct) {
                if (!validateSelectionQuantity(matchedProduct, quantityToAdd)) return;
                onProductClick(matchedProduct, quantityToAdd);
                setSearch('');
              }
            }}
            placeholder={searchPlaceholder ?? `${t('searchProducts')} [/]`}
            data-testid="pos-product-search"
            className="w-full h-12 ps-11 pe-12 bg-card border border-input rounded-xl focus:border-rd-blue-text outline-none transition-colors text-base"
          />
          {search ? (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                searchInputRef.current?.focus();
              }}
              aria-label={tCommon('clear')}
              data-testid="pos-product-search-clear"
              className="touch-target absolute end-0 top-0 rounded-xl text-muted-foreground hover:text-foreground transition-colors"
            >
              <X size={20} />
            </button>
          ) : (
            <kbd className="hidden sm:inline-flex absolute end-3 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded border border-border bg-muted text-xs font-mono text-muted-foreground pointer-events-none">
              /
            </kbd>
          )}
        </div>
        <CategoryRow
          className="pb-1"
          collapse={collapseCategories}
          categories={sortedCategories}
          selectedCategory={activeRootId}
          setSelectedCategory={setSelectedCategory}
          allLabel={t('allCategories')}
          dotClassFor={(cat) =>
            menuHasPhotos ? undefined : categoryStripe(cat.color, rootCategories.indexOf(cat))
          }
          resetKey={
            collapseCategories
              ? cart.customer?.id == null
                ? null
                : String(cart.customer.id)
              : null
          }
        />
        {activeSubcategories.length > 0 && (
          <div
            data-testid="pos-subcategory-row"
            className="mt-1.5 flex flex-nowrap gap-2 overflow-x-auto pb-1"
          >
            {activeSubcategories.map((sub) => (
              <CategoryChip
                key={sub.id}
                categoryName={sub.name}
                categoryColor={sub.color}
                isSelected={activeSubcategoryId === String(sub.id)}
                wrap
                onSelect={() =>
                  setSelectedCategory(
                    activeSubcategoryId === String(sub.id) ? activeRootId : String(sub.id),
                  )
                }
              />
            ))}
          </div>
        )}
      </div>

      {/* min-h-0 overrides the content-based automatic minimum size, so a long
          catalog scrolls inside the grid instead of growing past the viewport. */}
      <div
        data-testid="pos-catalog-scroll"
        className="@container flex-1 min-h-0 overflow-y-auto pb-20 md:pb-0"
      >
        <div
          className={`grid gap-3 p-1 ${
            gridClassName ??
            'grid-cols-1 @[300px]:grid-cols-2 @[480px]:grid-cols-3 @[640px]:grid-cols-4 @[860px]:grid-cols-5 @[1080px]:grid-cols-6 @[1320px]:grid-cols-7'
          }`}
        >
          {filtered.map((product) => {
            const inCartQty = cartQuantities.get(product.id) || 0;

            return (
              <ProductTile
                key={product.id}
                data-testid="pos-product-card"
                product={product}
                inCartQty={inCartQty}
                showPhoto={menuHasPhotos}
                categoryStripeClass={categoryStripeClass(product)}
                disabled={disabled}
                formatPrice={fmt}
                onClick={() => {
                  if (disabled) return;
                  const quantity = parsedSearch?.quantity ?? 1;
                  if (!validateSelectionQuantity(product, quantity)) return;
                  onProductClick(product, quantity);
                }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
