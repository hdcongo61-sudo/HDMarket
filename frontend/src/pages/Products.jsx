import { searchSnapshotTerm } from '../utils/searchText';
import CatalogRefreshControl from '../components/ui/CatalogRefreshControl';
import useCatalogCacheScope from '../hooks/useCatalogCacheScope';
import ShoppingAssistant from '../components/commerce-ai/ShoppingAssistant';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { AdjustmentsHorizontalIcon, CreditCardIcon, MagnifyingGlassIcon, ShieldCheckIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { isApiCanceledError } from '../services/api';
import ProductMasonryGrid from '../components/ProductMasonryGrid';
import ProductCardSkeleton from '../components/ProductCardSkeleton';
import useCategories from '../hooks/useCategories';
import { recordProductView } from '../utils/recentViews';
import { dedupeProducts, mergeProducts } from '../utils/dedupeProducts';
import NetworkFallbackCard from '../components/ui/NetworkFallbackCard';
import useNetworkProfile from '../hooks/useNetworkProfile';
import { readCatalogPage } from '../utils/catalogPage';
import { readRouteViewCache, writeRouteViewCache } from '../utils/routeViewCache';

const SORT_OPTIONS = [
  { value: 'new', label: 'Plus récents' },
  { value: 'price_asc', label: 'Prix croissant' },
  { value: 'price_desc', label: 'Prix décroissant' },
  { value: 'popular', label: 'Tendances' },
  { value: 'discount', label: 'Meilleures remises' }
];

const PAGE_SIZE = 12;

const COLUMN_KEY = 'hdmarket:products:mobile-columns';

export default function Products() {
  const [mobileColumns, setMobileColumns] = useState(() => {
    try {
      return localStorage.getItem(COLUMN_KEY) === '1' ? 1 : 2;
    } catch {
      return 2;
    }
  });
  const chooseColumns = (count) => {
    setMobileColumns(count);
    try {
      localStorage.setItem(COLUMN_KEY, String(count));
    } catch {
      // Keep the current selection when browser storage is unavailable.
    }
  };
const [searchParams, setSearchParams] = useSearchParams();
const { getCategoryMeta } = useCategories();
const categoryParam = (searchParams.get('category') || '').trim();
const sortParam = searchParams.get('sort') || '';
const shopVerifiedParam = searchParams.get('shopVerified') === 'true';
const installmentOnlyParam = searchParams.has('installmentOnly') && ['', 'true', '1'].includes(searchParams.get('installmentOnly'));
const wholesaleOnly = searchParams.has('wholesaleOnly') && ['', 'true', '1'].includes(searchParams.get('wholesaleOnly'));
const onlineExclusiveOnly = searchParams.get('onlineExclusive') === 'true';
const quotationOnlyParam = searchParams.get('quotationOnly') === 'true';
const [items, setItems] = useState([]);
  const [offlineSnapshotActive, setOfflineSnapshotActive] = useState(false);
  const [loading, setLoading] = useState(true);
  const countryKey = useCatalogCacheScope();
  const [error, setError] = useState('');
  const [loadMoreError, setLoadMoreError] = useState('');
  const [sort, setSort] = useState(() => {
    const s = sortParam || 'new';
    return s === 'newest' ? 'new' : s;
  });
  const [shopVerified, setShopVerified] = useState(shopVerifiedParam);
  const [installmentOnly, setInstallmentOnly] = useState(installmentOnlyParam);
  const [quotationOnly, setQuotationOnly] = useState(quotationOnlyParam);
const pageParam = Number(searchParams.get('page'));
const initialPageRef = useRef(Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1);
const infiniteScrollLockRef = useRef(0);
const loadMoreSentinelRef = useRef(null);
const [page, setPage] = useState(initialPageRef.current);
const [isMobileView, setIsMobileView] = useState(() =>
  typeof window === 'undefined' ? false : window.innerWidth <= 767
);
const [showBackToTop, setShowBackToTop] = useState(false);
  const {
    offline,
    rapid3GActive,
    compactProductsPageSize,
    rapid3GBannerText
  } = useNetworkProfile();
  const [totalPages, setTotalPages] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState(categoryParam);
  const pageSize = compactProductsPageSize || PAGE_SIZE;
  const snapshotKey = useMemo(
    () =>
      [
        'products',
        countryKey,
        isMobileView ? 'mobile' : 'desktop',
        pageSize,
        categoryFilter || 'all',
        sort || 'new',
        searchSnapshotTerm(searchTerm),
        shopVerified ? 'verified' : 'all',
        installmentOnly ? 'installment' : 'standard',
        wholesaleOnly ? 'wholesale' : 'retail',
        onlineExclusiveOnly ? 'online-exclusive' : 'all-offers',
        quotationOnly ? 'quotation' : 'all-quotes'
      ].join(':'),
    [countryKey, pageSize, categoryFilter, installmentOnly, wholesaleOnly, onlineExclusiveOnly, isMobileView, quotationOnly, searchTerm, shopVerified, sort]
  );
  const productsRequestRef = useRef(null);
  const [activeSnapshotKey, setActiveSnapshotKey] = useState(snapshotKey);

  useEffect(() => {
    setCategoryFilter(categoryParam);
  }, [categoryParam]);

  useEffect(() => {
    const s = sortParam || 'new';
    setSort(s === 'newest' ? 'new' : s);
    setShopVerified(shopVerifiedParam);
    setInstallmentOnly(installmentOnlyParam);
    setQuotationOnly(quotationOnlyParam);
  }, [sortParam, shopVerifiedParam, installmentOnlyParam, quotationOnlyParam]);

  // Initialize search from URL parameter
  const searchParam = searchParams.get('search') || '';
  useEffect(() => {
    setSearchInput(searchParam);
    setSearchTerm(searchParam);
  }, [searchParam]);

const fetchProducts = useCallback(async (requestSignal, force = false, fromTop = false) => {
  const targetPage = fromTop ? 1 : page;
  if (!countryKey || activeSnapshotKey !== snapshotKey) return;
  const cachedView = readRouteViewCache(snapshotKey, 30 * 1000);
  if (!force && cachedView && Number(cachedView.page || 1) >= page) {
    setOfflineSnapshotActive(!navigator.onLine);
    setLoading(false);
    return;
  }
  setLoading(true);
  if (targetPage <= 1) {
    setError('');
  }
  setLoadMoreError('');
  try {
      const params = {
        sort,
        page: targetPage,
        limit: pageSize
      };
      if (searchTerm) params.q = searchTerm;
      if (categoryFilter) params.category = categoryFilter;
      if (shopVerified) params.shopVerified = 'true';
      if (installmentOnly) params.installmentOnly = 'true';
      if (wholesaleOnly) params.wholesaleOnly = 'true';
      if (onlineExclusiveOnly) params.onlineExclusive = 'true';
      if (quotationOnly) params.quotationOnly = 'true';
      const { data, stale } = await readCatalogPage(snapshotKey, params, requestSignal);
      if (requestSignal?.aborted) return;
      const responseItems = Array.isArray(data) ? data : data?.items || [];
      const fetchedItems = onlineExclusiveOnly ? responseItems.filter(product => product.onlineExclusive === true) : responseItems;
      const paginationMeta = Array.isArray(data) ? { pages: 1 } : data?.pagination || {};
      const nextTotalPages = Math.max(1, Number(paginationMeta.pages) || 1);
      if (stale) {
        setItems(prev => prev.length ? prev : dedupeProducts(fetchedItems));
        setOfflineSnapshotActive(true);
        return;
      }
      setItems((prev) => {
        const nextItems = targetPage > 1 ? mergeProducts(prev, fetchedItems) : dedupeProducts(fetchedItems);
        writeRouteViewCache(snapshotKey, {
          items: nextItems,
          page: targetPage,
          totalPages: nextTotalPages,
          offlineSnapshotActive: false
        });
        return nextItems;
      });
      setTotalPages(nextTotalPages);
      setOfflineSnapshotActive(false);
      if (fromTop && page !== targetPage) setPage(targetPage);
    } catch (e) {
      if (requestSignal?.aborted || isApiCanceledError(e)) {
        return;
      }
      const message = e.response?.data?.message || e.message || 'Impossible de charger les produits.';
      if (targetPage > 1) {
        setLoadMoreError(message);
      } else {
        setError(message);
      }
    } finally {
      if (!requestSignal?.aborted) setLoading(false);
    }
  }, [
    activeSnapshotKey,
    page,
    sort,
    searchTerm,
    categoryFilter,
    shopVerified,
    installmentOnly,
    wholesaleOnly,
    onlineExclusiveOnly,
    quotationOnly,
    isMobileView,
    pageSize,
    snapshotKey, countryKey
  ]);

  const runProductsFetch = useCallback((force = false, fromTop = false) => {
    productsRequestRef.current?.abort();
    const controller = new AbortController();
    productsRequestRef.current = controller;
    return fetchProducts(controller.signal, force, fromTop);
  }, [fetchProducts]);
  const retryProducts = useCallback(() => runProductsFetch(true, true), [runProductsFetch]);
  const retryPage = useCallback(() => runProductsFetch(true), [runProductsFetch]);

  useLayoutEffect(() => {
    productsRequestRef.current?.abort();
    const cached = countryKey ? readRouteViewCache(snapshotKey, 24 * 60 * 60 * 1000) : null;
    const nextPage = Math.max(1, Number(cached?.page || 1));
    initialPageRef.current = nextPage;
    setItems(Array.isArray(cached?.items) ? cached.items : []);
    setPage(nextPage);
    setTotalPages(Math.max(1, Number(cached?.totalPages || 1)));
    setOfflineSnapshotActive(Boolean(cached && !navigator.onLine));
    setError('');
    setLoadMoreError('');
    setLoading(!cached);
    setActiveSnapshotKey(snapshotKey);
  }, [snapshotKey, countryKey]);

  useEffect(() => {
    if (loading) return;
    if (loadMoreError) return;
    if (page >= totalPages) return;
    const handleScroll = () => {
      const now = Date.now();
      if (now - infiniteScrollLockRef.current < 400) return;
      const threshold = 200;
      if (
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - threshold
      ) {
        infiniteScrollLockRef.current = now;
        setPage((prev) => Math.min(prev + 1, totalPages));
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [loading, loadMoreError, page, totalPages]);

  // Back-to-top visibility
  useEffect(() => {
    if (!isMobileView) return;
    const handleBackToTop = () => setShowBackToTop(window.scrollY > 600);
    window.addEventListener('scroll', handleBackToTop, { passive: true });
    handleBackToTop();
    return () => window.removeEventListener('scroll', handleBackToTop);
  }, [isMobileView]);

  const scrollToTop = useCallback(() => window.scrollTo({ top: 0, behavior: 'smooth' }), []);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return undefined;
    if (loading || loadMoreError || page >= totalPages) return undefined;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        const now = Date.now();
        if (now - infiniteScrollLockRef.current < 400) return;
        infiniteScrollLockRef.current = now;
        setPage((prev) => Math.min(prev + 1, totalPages));
      },
      { rootMargin: '720px 0px 720px 0px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loading, loadMoreError, page, totalPages]);

  useEffect(() => {
    const handleResize = () => {
      if (typeof window === 'undefined') return;
      setIsMobileView(window.innerWidth <= 767);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const targetPage = page === 1 ? null : String(page);
    const currentInUrl = searchParams.get('page');
    if (currentInUrl === targetPage) return;

    if (page === initialPageRef.current) {
      setSearchParams((prev) => {
        const params = new URLSearchParams(prev);
        if (page === 1) {
          params.delete('page');
        } else {
          params.set('page', String(page));
        }
        return params;
      }, { replace: true });
    } else {
      setSearchParams((prev) => {
        const params = new URLSearchParams(prev);
        if (page === 1) {
          params.delete('page');
        } else {
          params.set('page', String(page));
        }
        return params;
      }, { replace: true });
    }
  }, [page, searchParams, setSearchParams]);

  useEffect(() => {
    runProductsFetch();
    return () => productsRequestRef.current?.abort();
  }, [runProductsFetch]);

  useEffect(() => {
    if (loading || !(offline || offlineSnapshotActive || error || loadMoreError)) return;
    window.addEventListener('online', retryProducts);
    return () => window.removeEventListener('online', retryProducts);
  }, [loading, offline, offlineSnapshotActive, error, loadMoreError, retryProducts]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const trimmedSearch = searchInput.trim();
    setSearchTerm(trimmedSearch);
    // Update URL with search parameter
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (trimmedSearch) {
        params.set('search', trimmedSearch);
      } else {
        params.delete('search');
      }
      params.delete('page'); // Reset to page 1 on new search
      return params;
    }, { replace: true });
  };

  const clearSearch = () => {
    setSearchInput('');
    setSearchTerm('');
    // Remove search parameter from URL
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      params.delete('search');
      params.delete('page'); // Reset to page 1
      return params;
    }, { replace: true });
  };

  const categoryMeta = useMemo(() => getCategoryMeta(categoryFilter), [categoryFilter]);

  const clearCategoryFilter = useCallback(() => {
    setCategoryFilter('');
    const next = new URLSearchParams(searchParams);
    next.delete('category');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleInstallmentFilterChange = useCallback(
    (enabled) => {
      setInstallmentOnly(enabled);
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (enabled) {
            params.set('installmentOnly', 'true');
          } else {
            params.delete('installmentOnly');
          }
          params.delete('page');
          return params;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const handleShopVerifiedChange = useCallback(
    (enabled) => {
      setShopVerified(enabled);
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (enabled) {
            params.set('shopVerified', 'true');
          } else {
            params.delete('shopVerified');
          }
          params.delete('page');
          return params;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const handleSortChange = useCallback(
    (value) => {
      setSort(value);
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (value && value !== 'new') {
            params.set('sort', value);
          } else {
            params.delete('sort');
          }
          params.delete('page');
          return params;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  return (
    <div className="hd-products-flow" data-catalog-refresh-root>
      <CatalogRefreshControl busy={loading} hasData={items.length > 0} offline={offline && items.length > 0} stale={offlineSnapshotActive || Boolean(error && items.length)} onRefresh={retryProducts} />
      <div className="max-w-7xl mx-auto px-2 sm:px-4 lg:px-8 py-4 sm:py-8 space-y-4 sm:space-y-6">
        <ShoppingAssistant />
        {/* Hero compact : le catalogue est une page outil, pas une page vitrine */}
        <header className="hd-products-hero home-shine-host home-anim-fade-up overflow-hidden rounded-2xl p-4 text-white sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-baseline gap-2">
              <h1 className="text-xl font-black leading-tight sm:text-2xl">{onlineExclusiveOnly ? "Exclusivités HDMarket" : "Tous les produits"}</h1>
              {!loading && !error && <span className="text-xs font-bold text-white/80">
                {items.length} affiché{items.length > 1 ? 's' : ''}
              </span>}
            </div>
            <form onSubmit={handleSearchSubmit} className="w-full lg:max-w-xl">
              <div className="hd-products-search flex items-center gap-2 rounded-full bg-white px-3 py-1">
                <MagnifyingGlassIcon className="h-5 w-5 shrink-0 text-[#e85d00]" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Rechercher un produit..."
                  className="min-h-0 flex-1 border-0 bg-transparent px-0 py-2 text-sm font-semibold text-gray-900 placeholder:text-gray-400 focus:ring-0"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-gray-100 text-gray-500"
                    aria-label="Effacer la recherche"
                  >
                    <XMarkIcon className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="submit"
                  className="hd-primary-button min-h-0 rounded-full px-4 py-2 text-sm font-black"
                >
                  <MagnifyingGlassIcon className="h-4 w-4 sm:hidden" />
                  <span className="sr-only sm:not-sr-only">Rechercher</span>
                </button>
              </div>
            </form>
          </div>
        </header>

        {rapid3GActive && <p className="px-4 py-2 text-xs text-sky-800">{rapid3GBannerText}</p>}

        {/* Barre outils sticky (tous écrans) : tri en chips à un tap + filtres toggle.
            Une seule rangée défilante sur mobile au lieu de trois rangées empilées. */}
        <section className="hd-products-toolbar home-anim-fade-up space-y-2 rounded-2xl px-3 py-2.5 sm:px-4" style={{ '--home-anim-delay': '90ms' }}>
          <div className="flex items-center gap-2">
            <div role="group" aria-label="Affichage des produits" className="flex shrink-0 rounded-xl bg-stone-100 p-0.5 sm:hidden dark:bg-neutral-800">
              {[1, 2].map(count => (
                <button key={count} type="button" aria-pressed={mobileColumns === count}
                  aria-label={count === 1 ? '1 produit par ligne' : '2 produits par ligne'}
                  onClick={() => chooseColumns(count)}
                  className={mobileColumns === count
                    ? 'grid h-11 w-11 place-items-center rounded-lg bg-orange-700 text-white'
                    : 'grid h-11 w-11 place-items-center rounded-lg text-stone-600 dark:text-stone-200'}>
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor">
                    {Array.from({ length: count * 2 }, (_, i) => (
                      <rect key={i} x={2 + (i % count) * 11} y={3 + Math.floor(i / count) * 10}
                        width={count === 1 ? 20 : 9} height="8" rx="1.5" />
                    ))}
                  </svg>
                </button>
              ))}
            </div>
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible">
            <button type="button"
              onClick={() => setSearchParams((prev) => {
                const params = new URLSearchParams(prev);
                if (onlineExclusiveOnly) params.delete('onlineExclusive');
                else params.set('onlineExclusive', 'true');
                params.delete('page');
                return params;
              }, { replace: true })}
              aria-pressed={onlineExclusiveOnly}
              className={`${onlineExclusiveOnly ? 'hd-products-chip-active' : 'hd-products-chip'} inline-flex min-h-11 shrink-0 items-center rounded-full px-3.5 py-2 text-xs font-black`}>
              Exclusivités
            </button>
            {SORT_OPTIONS.map((option, optionIndex) => (
              <button
                key={option.value}
                type="button"
                onClick={() => handleSortChange(option.value)}
                className={`${sort === option.value ? 'hd-products-chip-active' : 'hd-products-chip'} home-anim-pop flex-shrink-0 rounded-full px-3.5 py-2 text-xs font-black`}
                style={{ '--home-anim-delay': `${140 + optionIndex * 55}ms` }}
                aria-pressed={sort === option.value}
              >
                {option.label}
              </button>
            ))}
            <span className="mx-0.5 my-1 w-px flex-shrink-0 self-stretch bg-gray-200" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setSearchParams((prev) => {
                const params = new URLSearchParams(prev);
                if (wholesaleOnly) params.delete('wholesaleOnly');
                else params.set('wholesaleOnly', 'true');
                params.delete('page');
                return params;
              }, { replace: true })}
              className={`${wholesaleOnly ? 'hd-products-chip-active' : 'hd-products-chip'} inline-flex flex-shrink-0 items-center rounded-full px-3.5 py-2 text-xs font-black`}
              aria-pressed={wholesaleOnly}
            >
              Vente en gros
            </button>
            <button
              type="button"
              onClick={() => handleInstallmentFilterChange(!installmentOnly)}
              className={`${installmentOnly ? 'hd-products-chip-active' : 'hd-products-chip'} inline-flex flex-shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-black`}
              aria-pressed={installmentOnly}
            >
              <CreditCardIcon className="h-4 w-4" />
              Tranche
            </button>
            <button
              type="button"
              onClick={() => handleShopVerifiedChange(!shopVerified)}
              className={`${shopVerified ? 'hd-products-chip-active' : 'hd-products-chip'} inline-flex flex-shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-black`}
              aria-pressed={shopVerified}
            >
              <ShieldCheckIcon className="h-4 w-4" />
              Boutiques vérifiées
            </button>
            <Link
              to="/search"
              className="hd-products-chip inline-flex flex-shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-black"
            >
              <AdjustmentsHorizontalIcon className="h-4 w-4 text-[#e85d00]" />
              Recherche avancée
            </Link>
          </div>
          </div>
          {(searchTerm || categoryFilter) && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
              {searchTerm && (
                <button
                  type="button"
                  onClick={clearSearch}
                  className="hd-products-chip-active inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold"
                >
                  «&nbsp;{searchTerm}&nbsp;»
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {categoryFilter && (
                <button
                  type="button"
                  onClick={clearCategoryFilter}
                  className="hd-products-chip-active inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold"
                >
                  Catégorie&nbsp;:&nbsp;{categoryMeta?.label || categoryFilter}
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </div>
          )}
        </section>

        {error && !items.length && (
          <NetworkFallbackCard
            title="Impossible de charger les produits"
            message={error}
            onRetry={retryProducts}
            retryLabel="Réessayer"
            refreshLabel="Actualiser la page"
          />
        )}

        {error && !items.length ? null : loading && items.length === 0 ? (
          <ProductCardSkeleton mobileColumns={mobileColumns} count={10} viewMode="masonry" homeFeed />
        ) : items.length ? (
          <>
            <ProductMasonryGrid mobileColumns={mobileColumns} products={items} onProductClick={recordProductView} />
            {loading && page > 1 && (
              <div className="flex justify-center py-4">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-neutral-600 border-t-transparent" />
              </div>
            )}
            {loadMoreError && !loading && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-center">
                <p className="text-sm text-amber-800">{loadMoreError}</p>
                <button
                  type="button"
                  onClick={retryPage}
                  className="mt-2 inline-flex items-center rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-900 active:scale-95"
                >
                  Réessayer
                </button>
              </div>
            )}
            <div ref={loadMoreSentinelRef} className="h-8" aria-hidden="true" />
            {!loading && !loadMoreError && page < totalPages && (
              <div className="flex justify-center py-2">
                <button
                  type="button"
                  onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
                  className="rounded-full border border-gray-200 bg-white px-4 py-2 text-xs font-black text-gray-500 shadow-sm active:scale-95"
                >
                  Charger plus
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
            <ShieldCheckIcon className="mx-auto mb-3 h-10 w-10 text-[#e85d00]" />
            <p className="font-bold text-gray-900">Aucun produit ne correspond à votre recherche pour le moment.</p>
          </div>
        )}

      </div>

      {/* Back-to-Top FAB */}
      {showBackToTop && (
        <button
          type="button"
          onClick={scrollToTop}
          className="fixed bottom-24 right-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-neutral-900 text-white shadow-lg shadow-black/20 active:scale-90 transition-transform"
          aria-label="Retour en haut"
        >
          <svg className="h-5 w-5 -rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" /></svg>
        </button>
      )}
    </div>
  );
}
