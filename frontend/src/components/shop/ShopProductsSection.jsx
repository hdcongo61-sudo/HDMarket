import React, { useState, useId, useRef, useEffect } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ClockIcon, FireIcon, SparklesIcon, Squares2X2Icon, StarIcon, TagIcon, XMarkIcon } from '@heroicons/react/24/outline';
import ShopCatalogTools from './ShopCatalogTools';
import ProductCardSkeleton from '../ProductCardSkeleton';
import ProductCard from '../ProductCard';
import { formatCount } from './shopProfileHelpers';

export default function ShopProductsSection({
  products,
  categories,
  categoryCounts,
  activeCategory,
  setActiveCategory,
  promoOnly,
  setPromoOnly,
  hasPromoProducts,
  displayProducts,
  productFeed,
  setProductFeed,
  catalog, filters, setFilters, total, resultCount,
  recentIds = [], onFeature, savingFeature,
  loading,
  hasMore,
  loadingMore,
  moreError,
  onLoadMore,
  useCompactCards,
  productSearch = '',
  onClearProductSearch,
  t,
  onGoReviews
}) {
  const tabId = useId();
  const reduced = useReducedMotion();
  const gridRef = useRef(null);
  const [single, setSingle] = useState(false);
  const productGridClass = single && useCompactCards ? 'grid grid-cols-1 gap-4' : useCompactCards
    ? 'grid w-full grid-cols-2 gap-3'
    : 'grid grid-cols-2 gap-3 sm:grid-cols-3';

  const promoCount = catalog?.promoted ?? products.filter(p => p.hasActivePromo).length;
  const featured = catalog?.featured ?? products.filter(p => p.boosted).length;
  const popular = catalog?.groups?.some(group => group.sold > 0) ?? products.some(p => p.salesCount > 0);
  const activeTabId = promoOnly
    ? 'promos'
    : productFeed === 'latest'
      ? 'latest'
      : productFeed === 'featured'
        ? 'featured'
        : productFeed === 'popular'
          ? 'popular'
          : 'products';

  useEffect(() => {
    if (reduced || !gridRef.current) return;
    const animations = Array.from(gridRef.current.children).slice(0, 6).map((card, i) =>
      card.animate?.([{ opacity: 0.55, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }],
        { duration: 240, delay: i * 28, easing: 'ease-out', fill: 'backwards' })
    );
    return () => animations.forEach(animation => animation?.cancel());
  }, [activeCategory, productFeed, promoOnly, reduced, loading]);

  const centerChoice = event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const rail = event.currentTarget;
    const offset = button.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    rail.scrollBy({ left: offset + (button.offsetWidth - rail.clientWidth) / 2, behavior: reduced ? 'instant' : 'smooth' });
  };

  const goAll = () => {
    setActiveCategory('all');
    setPromoOnly(false);
    setProductFeed('all');
  };

  const TABS = [
    {
      id: 'products',
      label: t('shop_profile.tab_products', 'Produits'),
      icon: Squares2X2Icon,
      count: total,
      onSelect: goAll
    },
    {
      id: 'latest',
      label: t('shop_profile.tab_new', 'Nouveautés'),
      icon: ClockIcon,

      onSelect: () => {
        setActiveCategory('all');
        setPromoOnly(false);
        setProductFeed('latest');
      }
    },
    {
      id: 'promos',
      label: t('shop_profile.tab_promos', 'Promos'),
      icon: SparklesIcon,
      count: promoCount,
      disabled: !hasPromoProducts,
      onSelect: () => {
        setProductFeed('all');
        setActiveCategory('all');
        setPromoOnly(true);
      }
    },
    { id: 'reviews', label: t('shop_profile.tab_reviews', 'Avis'), icon: StarIcon, onSelect: onGoReviews }
  ];

  const activeChip =
    'hd-shop-catalog-chip inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-[#FF5000] px-3.5 text-[11px] font-bold text-white transition';
  const inactiveChip =
    'hd-shop-catalog-chip inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-gray-200 bg-white px-3.5 text-[11px] font-semibold text-gray-600 transition active:scale-95 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300';

  const searchQuery = String(productSearch || '').trim();

  return (
    <section className="scroll-mt-24 rounded-none bg-white shadow-sm sm:rounded-2xl sm:ring-1 sm:ring-gray-200 dark:bg-neutral-950 dark:ring-neutral-800" id="products">
      {/* ── Taobao tab row ── */}
      <div className="border-b border-gray-100 px-1 pt-1 sm:px-2 sm:pt-2 dark:border-neutral-800">
        <div onClick={centerChoice} className="overflow-x-auto pb-0.5 sm:pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="grid w-full grid-cols-4 gap-0 sm:flex sm:w-max sm:gap-1">
            {TABS.map((tab) => {
              const isActive = activeTabId === tab.id && tab.id !== 'reviews';
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  disabled={tab.disabled}
                  aria-pressed={tab.id === 'reviews' ? undefined : isActive}
                  onClick={tab.onSelect}
                  className={`hd-shop-catalog-tab relative inline-flex min-h-11 min-w-0 items-center justify-center gap-0.5 rounded-t-lg px-0.5 text-[11px] transition sm:shrink-0 sm:gap-1.5 sm:px-3 sm:text-[13px] ${
                    isActive
                      ? 'font-black text-[#FF5000] dark:text-[#FF6A00]'
                      : 'font-semibold text-gray-500 active:scale-95 dark:text-neutral-400'
                  } ${tab.disabled ? 'cursor-not-allowed opacity-40' : ''}`}
                >
                  <Icon className="hidden h-[13px] w-[13px] sm:inline" />
                  <span className="min-w-0 break-words">{tab.label}</span>
                  {typeof tab.count === 'number' && tab.count > 0 && (
                    <span className={`text-[10px] font-bold ${isActive ? 'text-[#FF5000]' : 'text-gray-400'}`}>
                      {formatCount(tab.count)}
                    </span>
                  )}
                  {isActive && (
                    <motion.span layoutId={reduced ? undefined : tabId} transition={{ duration: 0.22, ease: 'easeOut' }}
                      className="absolute inset-x-1 bottom-0 sm:inset-x-3 h-0.5 rounded-full bg-[#FF5000]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Category chips ── */}
      <div className="sticky top-[calc(var(--shop-mobile-header-height)+env(safe-area-inset-top,0px))] z-30 flex items-center bg-white sm:top-16 dark:bg-neutral-950">
      <ShopCatalogTools filters={filters} setFilters={setFilters} single={single} setSingle={setSingle} mobile={useCompactCards} />
      <div onClick={centerChoice} className="min-w-0 flex-1 overflow-x-auto border-b border-gray-100 px-2 py-1 sm:px-4 sm:py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-neutral-800">
        <div className="flex w-max items-center gap-1.5">
          <button
            type="button"
            onClick={() => { setActiveCategory('all'); setPromoOnly(false); setProductFeed('all'); }}
            aria-pressed={activeCategory === 'all' && !promoOnly && productFeed === 'all'}
            className={activeCategory === 'all' && !promoOnly && productFeed === 'all' ? activeChip : inactiveChip}
          >
            <Squares2X2Icon className="h-[11px] w-[11px]" />
            <span>{t('shop_profile.tab_all', 'Tous')}</span>
          </button>

          {recentIds.length > 0 && (
            <button type="button" aria-pressed={productFeed === 'recent'}
              className={productFeed === 'recent' ? activeChip : inactiveChip}
              onClick={() => { setActiveCategory('all'); setPromoOnly(false); setProductFeed('recent'); }}>
              <ClockIcon className="h-4 w-4" /> Vus récemment
            </button>
          )}
          {categories.length > 0 && (
            <span className="mx-0.5 h-5 w-px bg-gray-200 dark:bg-neutral-700" />
          )}

          {categories.map((category) => {
            const isActive = activeCategory === category && !promoOnly;
            return (
              <button
                key={category}
                type="button"
                onClick={() => { setActiveCategory(category); setPromoOnly(false); setProductFeed('all'); }}
                aria-pressed={isActive && productFeed === 'all'}
                className={isActive && productFeed === 'all' ? activeChip : inactiveChip}
              >
                <span className="whitespace-nowrap">{category}</span>
                <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-black ${
                  isActive ? 'bg-white/20' : 'bg-gray-200 text-gray-500 dark:bg-neutral-700 dark:text-neutral-400'
                }`}>
                  {formatCount(categoryCounts[category] || 0)}
                </span>
              </button>
            );
          })}

          {(featured > 0 || popular > 0) && (
            <span className="mx-0.5 h-5 w-px bg-gray-200 dark:bg-neutral-700" />
          )}
          {featured > 0 && (
            <button
              type="button"
              onClick={() => { setActiveCategory('all'); setPromoOnly(false); setProductFeed('featured'); }}
              aria-pressed={productFeed === 'featured'}
              className={productFeed === 'featured' ? activeChip : inactiveChip}
            >
              <FireIcon className="h-[11px] w-[11px]" />
              <span>{t('shop_profile.tab_featured', 'Recommandés')}</span>
            </button>
          )}
          {popular > 0 && (
            <button
              type="button"
              onClick={() => { setActiveCategory('all'); setPromoOnly(false); setProductFeed('popular'); }}
              aria-pressed={productFeed === 'popular'}
              className={productFeed === 'popular' ? activeChip : inactiveChip}
            >
              <TagIcon className="h-[11px] w-[11px]" />
              <span>{t('shop_profile.tab_popular', 'Populaires')}</span>
            </button>
          )}
        </div>
      </div>

      </div>
      {/* ── Product Grid ── */}
      <div className="px-3 pb-6 sm:px-4">

      {searchQuery && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-orange-50 px-3 py-2 text-xs font-semibold text-[#FF3D00] dark:bg-orange-500/10">
          <span className="min-w-0 truncate">
            {t('shop_profile.search_results', 'Résultats pour')} «{searchQuery}» ({loading ? '…' : formatCount(resultCount ?? displayProducts.length)})
          </span>
          <button
            type="button"
            onClick={onClearProductSearch}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2 py-1 text-[11px] font-bold text-gray-500 ring-1 ring-gray-200 transition active:scale-95 dark:bg-neutral-900 dark:ring-neutral-700 dark:text-neutral-300"
          >
            <XMarkIcon className="h-[11px] w-[11px]" />
            {t('shop_profile.search_clear', 'Effacer')}
          </button>
        </div>
      )}

      {loading && <ProductCardSkeleton count={6} />}

      {!loading && displayProducts.length > 0 && (
        <div ref={gridRef} className={`mt-3 ${productGridClass}`}>
          {displayProducts.map((product) => (
            <div key={`${product._id}-${useCompactCards ? 'compact' : 'regular'}`} className="flex min-w-0 flex-col">
              {onFeature && (
                <button type="button" disabled={savingFeature} aria-pressed={Boolean(product.shopFeatured)}
                  className="mb-1 min-h-11 rounded-xl bg-orange-50 px-2 text-xs font-bold text-orange-900 disabled:opacity-50"
                  onClick={() => onFeature(product)}>
                  {product.shopFeatured ? '★ Retirer de la sélection' : '☆ Mettre en avant'}
                </button>
              )}
              {/* Same card style as the home page's product grid (ProductCard
                  homeFeed) — the old shopProfileCompact variant hid badges
                  and the favorite button just to save space in a way that
                  made the shop's own catalog look different from the rest
                  of the app. */}
              <ProductCard p={product} singleColumn={single && useCompactCards} homeFeed={useCompactCards} taobaoStyle />
            </div>
          ))}
        </div>
      )}

      {!loading && hasMore && (
        <div className="mt-4 space-y-2 text-center">
          <p role="status" className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            {moreError ? t('shop_profile.more_error', 'Chargement interrompu. Vos articles restent visibles.')
              : t('shop_profile.loaded_products', 'Produits chargés') + ' · ' + formatCount(displayProducts.length) + ' / ' + formatCount(resultCount || total)}
          </p>
          <button type="button" onClick={onLoadMore} disabled={loadingMore}
            className="min-h-11 rounded-full bg-orange-50 px-6 text-sm font-bold text-orange-800 ring-1 ring-orange-200 motion-safe:transition-transform motion-safe:active:scale-95">
            {loadingMore ? t('common.loading', 'Chargement…') : moreError ? t('common.retry', 'Réessayer') : t('shop_profile.load_more', 'Voir plus de produits')}
          </button>
        </div>
      )}

      {!loading && !moreError && displayProducts.length === 0 && (
        <div className="mt-4 rounded border border-dashed border-gray-200 bg-gray-50 px-4 py-10 text-center text-sm font-semibold text-gray-500 dark:border-neutral-800 dark:bg-neutral-900/40 dark:text-neutral-400">
          {hasMore
            ? t('shop_profile.no_loaded_results', 'Aucun résultat parmi les produits chargés.')
            : searchQuery || Object.keys(filters).length || activeCategory !== 'all' || activeTabId !== 'products'
            ? t('shop_profile.no_search_results', 'Aucun produit ne correspond à cette recherche')
            : t('shop_profile.no_products', "Cette boutique n'a pas encore de produits")}
          {(Object.keys(filters).length > 0 || searchQuery || activeCategory !== 'all' || activeTabId !== 'products') && (
            <button type="button" onClick={() => { goAll(); setFilters({}); onClearProductSearch?.(); }}
              className="mx-auto mt-2 block min-h-11 px-3 font-bold text-orange-700 dark:text-orange-300">
              {t('shop_profile.reset_filters', 'Effacer les filtres')}
            </button>
          )}
        </div>
      )}

      </div>
    </section>
  );
}
