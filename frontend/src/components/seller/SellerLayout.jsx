import RoutePageSkeleton from '../RoutePageSkeleton';
import SlidingIndicator from '../motion/SlidingIndicator';
import React, { useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeftIcon, BellIcon, BuildingStorefrontIcon, ChartBarIcon, CubeIcon, EllipsisHorizontalIcon, HomeIcon, ShoppingBagIcon } from '@heroicons/react/24/outline';
import AuthContext from '../../context/AuthContext';
import { useQueryClient } from '@tanstack/react-query';
import { NATIVE_TAB_RESTORE_KEY, isOrdinaryLinkActivation } from '../../hooks/useNativeTabNavigation';
import { sellerOrdersListOptions } from '../../hooks/useSellerOrdersListQuery';
import { orderQueryKeys } from '../../hooks/useOrderQueryKeys';
import { buildShopPath } from '../../utils/links';
import { normalizeOrderSummaryStats } from '../../utils/orderStatusEngine';
import { getSellerWorkspaceMemory } from '../../utils/sellerSessionMemory';
import { sellerSummaryCount, sellerTabForPath } from '../../utils/sellerWorkspace';
import useSellerResource, { useSellerScope, sellerResourceOptions, sellerResourceKey } from './useSellerResource';

const tabs = [
  { key: 'home', to: '/seller', label: 'Accueil', icon: HomeIcon },
  { key: 'products', to: '/seller/products', label: 'Annonces', icon: CubeIcon },
  { key: 'orders', to: '/seller/orders/all', label: 'Commandes', icon: ShoppingBagIcon },
  { key: 'growth', to: '/seller/growth', label: 'Croissance', icon: ChartBarIcon },
  { key: 'more', to: '/seller/more', label: 'Plus', icon: EllipsisHorizontalIcon }
];

export default function SellerLayout() {
  const mobileTabRef=useRef(null);
  const location = useLocation();
  const { pathname } = location;
  const navigate = useNavigate();
  const { user } = useContext(AuthContext);
  const scope = useSellerScope();
  const scopeKey = scope.key;
  const client = useQueryClient();
  const { tabMemory, lastTabs } = useMemo(() => getSellerWorkspaceMemory(scope), [scopeKey, scope.token]);
  const active = sellerTabForPath(pathname);
  const listingDetail = /^\/seller\/products\/[^/]+\/?$/.test(pathname);
  const orderDetail = /^\/seller\/orders?\/detail\/[^/]+\/?$/.test(pathname);
  const showMobileNavigation = !(listingDetail || orderDetail);
  const summaryRequest = useSellerResource('/orders/seller/summary', { poll: true });
  // Keep this shared observer alive through navigation, so returning to Annonces
  // cannot restart the first request or flash an empty list.
  useSellerResource('/products', { enabled: active === 'home' || active === 'products' });
  useLayoutEffect(() => {
    const primary = pathname === '/seller' || pathname === '/seller/products' ||
      pathname === '/seller/growth' || pathname === '/seller/more' ||
      /^\/seller\/orders\/[^/]+$/.test(pathname);
    if (primary && !location.search) lastTabs.set(active, { pathname, key: location.key });
  }, [location, pathname, active, lastTabs]);
  useEffect(() => {
    if (!scope.id || !scope.token) return undefined;
    const connection = navigator.connection;
    if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || '') || navigator.onLine === false) return undefined;
    // Idle warmup only inside the seller workspace. No duplicate data fetches:
    // queries use the same keys and are deduplicated by React Query.
    const warm = () => {
      import('../../pages/UserDashboard').catch(() => {});
      import('../../pages/SellerOrders').catch(() => {});
      import('../../pages/SellerWorkspace').catch(() => {});
      client.prefetchQuery(sellerResourceOptions(scope, '/products'));
      client.prefetchInfiniteQuery(sellerOrdersListOptions(scope));
      // Home already fetches analytics; warm it when entering at a different tab.
      if (user?.accountType === 'shop' || ['admin', 'founder'].includes(user?.role)) {
        client.prefetchQuery(sellerResourceOptions(scope, '/seller-analytics-v2/overview'));
      }
    };
    const idle = typeof window.requestIdleCallback === 'function';
    const timer = idle ? window.requestIdleCallback(warm, { timeout: 1200 }) : window.setTimeout(warm, 350);
    return () => idle ? window.cancelIdleCallback?.(timer) : window.clearTimeout(timer);
  }, [scopeKey, scope.token, client]);
  useEffect(() => {
    if (!scope.id || !scope.token) return undefined;
    const refreshOrders = () => {
      client.invalidateQueries({ queryKey: sellerResourceKey(scope, '/orders/seller/summary'), refetchType: 'active' }, { cancelRefetch: false });
      client.invalidateQueries({ queryKey: orderQueryKeys.listRoot('seller'), refetchType: 'active' }, { cancelRefetch: false });
      client.invalidateQueries({ queryKey: sellerResourceKey(scope, '/seller-analytics-v2/overview'), refetchType: 'active' }, { cancelRefetch: false });
      client.invalidateQueries({ queryKey: sellerResourceKey(scope, '/orders/seller/installment/analytics'), refetchType: 'active' }, { cancelRefetch: false });
    };
    const refreshNotifications = () => {
      client.invalidateQueries({ queryKey: sellerResourceKey(scope, '/orders/seller/summary'), refetchType: 'active' }, { cancelRefetch: false });
      client.invalidateQueries({ queryKey: sellerResourceKey(scope, '/quotations/seller', { status: 'PENDING' }), refetchType: 'active' }, { cancelRefetch: false });
    };
    const refreshListings = () => {
      client.invalidateQueries({ queryKey: sellerResourceKey(scope, '/products'), refetchType: 'active' });
      if (user?.accountType === 'shop') client.invalidateQueries({ queryKey: sellerResourceKey(scope, `/shops/${encodeURIComponent(scope.id)}`, { page: 1, limit: 1, summary: '1' }), refetchType: 'active' });
    };
    window.addEventListener('hdmarket:orders-refresh', refreshOrders);
    window.addEventListener('hdmarket:orders-status-updated', refreshOrders);
    window.addEventListener('hdmarket:seller-listings-changed', refreshListings);
    window.addEventListener('hdmarket:notifications-refresh', refreshNotifications);
    return () => {
      window.removeEventListener('hdmarket:orders-refresh', refreshOrders);
      window.removeEventListener('hdmarket:orders-status-updated', refreshOrders);
      window.removeEventListener('hdmarket:seller-listings-changed', refreshListings);
      window.removeEventListener('hdmarket:notifications-refresh', refreshNotifications);
    };
  }, [scopeKey, scope.token, client, user?.accountType]);
  const summary = summaryRequest.data && typeof summaryRequest.data.byStatus === 'object' && summaryRequest.data.byStatus !== null
    ? normalizeOrderSummaryStats(summaryRequest.data, 'seller') : null;
  const newOrders = sellerSummaryCount(summary, 'new');
  const ownerId = String(user?._id || user?.id || '');
  const shopRequest = useSellerResource(`/shops/${encodeURIComponent(ownerId)}`, {
    enabled: user?.accountType === 'shop' && Boolean(ownerId),
    params: { page: 1, limit: 1, summary: '1' }
  });
  const verifiedShop = shopRequest.data?.shop;
  const publicShop = verifiedShop && String(verifiedShop._id || verifiedShop.id) === ownerId ? verifiedShop : null;
  const shopPath = user?.accountType === 'shop' ? buildShopPath(publicShop || user) : '/';
  const onReselect = (event, item) => {
    if (!isOrdinaryLinkActivation(event)) return;
    const saved = lastTabs.get(item.key);
    if (active === item.key && (pathname === item.to || saved?.pathname === pathname)) {
      event.preventDefault();
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    } else if (active !== item.key && saved) {
      event.preventDefault();
      navigate(saved.pathname, { state: { [NATIVE_TAB_RESTORE_KEY]: saved.key } });
    }
  };
  const renderTab = ({ key, to, label, icon: Icon }, mobile) => {
    const selected = active === key;
    return <Link key={key} to={to} aria-current={selected ? 'page' : undefined}
      onClick={(e) => onReselect(e, { key, to })}
      className={mobile
        ? `relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 text-[10px] font-bold leading-tight ${selected ? 'text-[#e85d00] dark:text-orange-400' : 'text-[#706b63] dark:text-neutral-400'}`
        : `relative flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-bold transition ${selected ? 'bg-[#231f1b] text-white dark:bg-white dark:text-neutral-950' : 'text-[#6b6459] hover:bg-[#f5f2ee] dark:text-neutral-300 dark:hover:bg-neutral-800'}`}>
      <span data-hd-tab-anchor={mobile || undefined} className={mobile ? `relative grid h-8 w-12 place-items-center rounded-xl ${selected ? 'bg-[#fff0e4] dark:bg-orange-950' : ''}` : 'relative'}>
        <Icon className={mobile ? 'h-[22px] w-[22px]' : 'h-5 w-5'} strokeWidth={selected ? 2.2 : 1.8} />
        {key === 'orders' && newOrders > 0 && mobile && <span aria-label={`${newOrders} nouvelles commandes`} className="absolute -right-1 -top-1 grid min-h-[17px] min-w-[17px] place-items-center rounded-full border border-white bg-[#e85d00] px-1 text-[9px] font-black text-white">{newOrders > 99 ? '99+' : newOrders}</span>}
      </span>
      <span className="truncate">{label}</span>
      {key === 'orders' && newOrders > 0 && !mobile && <span className="ml-auto rounded-full bg-[#e85d00] px-2 py-0.5 text-xs text-white">{newOrders > 99 ? '99+' : newOrders}</span>}
    </Link>;
  };

  return (
    <div className="seller-workspace min-h-[100dvh] bg-[#f7f5f2] text-[#231f1b] dark:bg-neutral-950 dark:text-white lg:grid lg:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="hidden border-r border-[#eae6e1] bg-white dark:border-neutral-800 dark:bg-neutral-950 lg:block">
        <div className="sticky top-0 flex min-h-[100dvh] flex-col p-4">
          <Link to="/seller" className="flex items-center gap-2.5 px-2 py-2 text-sm font-black">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e85d00] text-base text-white">HD</span>
            <span>HDMarket Vendeur<span className="mt-0.5 block text-[11px] font-semibold text-[#8a8378]">Votre espace commercial</span></span>
          </Link>
          <nav className="mt-8 flex-1 space-y-1" aria-label="Navigation vendeur desktop">{tabs.map(item => renderTab(item, false))}</nav>
          <Link to="/" className="flex min-h-11 items-center gap-2 rounded-xl border border-[#e2dcd2] px-3 text-sm font-bold text-[#6b6459] dark:border-neutral-800 dark:text-neutral-300"><ArrowLeftIcon className="h-4 w-4" /> Marketplace</Link>
        </div>
      </aside>
      <div className={`min-w-0 ${showMobileNavigation ? "pb-[calc(64px+env(safe-area-inset-bottom,0px))] lg:pb-0" : ""}`}>
        {showMobileNavigation && <header className="sticky top-0 z-30 flex min-h-16 items-center gap-2.5 border-b border-[#eae6e1] bg-white/95 px-4 pb-2.5 pt-[calc(env(safe-area-inset-top,0px)+0.625rem)] backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/95 lg:hidden">
          <Link to="/seller" aria-label="Accueil de l'espace vendeur" className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-[#e85d00] text-base font-black text-white">HD</Link>
          <div className="min-w-0 flex-1"><p className="truncate text-[15px] font-black leading-tight">Espace vendeur</p><p className="truncate text-[11px] font-semibold text-[#8a8378]">{user?.shopName || 'Gérez votre activité'}</p></div>
          <Link to="/notifications" aria-label="Notifications" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#eae6e1] dark:border-neutral-800"><BellIcon className="h-5 w-5" /></Link>
          <Link to={shopPath} aria-label={user?.accountType === 'shop' ? 'Voir ma boutique' : 'Retour à la marketplace'} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#eae6e1] dark:border-neutral-800"><BuildingStorefrontIcon className="h-5 w-5" /></Link>
        </header>}
        <React.Suspense fallback={<RoutePageSkeleton />}><Outlet key={scopeKey} context={{ summary, summaryRequest, publicShop, shopRequest, tabMemory }} /></React.Suspense>
      </div>
      {showMobileNavigation && <nav ref={mobileTabRef} aria-label="Navigation vendeur mobile" className="hd-slide-tabs fixed inset-x-0 bottom-0 z-40 flex min-h-16 items-center border-t border-[#eae6e1] bg-white/95 px-2 pb-[max(0.375rem,env(safe-area-inset-bottom,0px))] pt-1.5 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/95 lg:hidden">
        <SlidingIndicator containerRef={mobileTabRef} selection={active} />
        {tabs.map(item => renderTab(item, true))}
      </nav>}
    </div>
  );
}
