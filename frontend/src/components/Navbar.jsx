import AccountVerifiedBadge from './AccountVerifiedBadge';
import { PwaInstallMenuLink } from './HomePwaInstallCard';
import { normalizeSearchText, splitSearchHighlights } from '../utils/searchText';
import useCatalogCacheScope from '../hooks/useCatalogCacheScope';
import { createPortal } from 'react-dom';
import { searchIntentPath } from '../utils/aiSearchIntent';
import SearchMediaControls from './search/SearchMediaControls';
import useServiceAvailability from '../hooks/useServiceAvailability';
import React, { useContext, useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Link, NavLink, useNavigate, useLocation } from "react-router-dom";
import { io } from "socket.io-client";
import AuthContext from "../context/AuthContext";
import CartContext from "../context/CartContext";
import FavoriteContext from "../context/FavoriteContext";
import useAdminCounts from "../hooks/useAdminCounts";
import useUserNotifications, { triggerNotificationsRefresh } from "../hooks/useUserNotifications";
import api from "../services/api";
import storage from "../utils/storage";
import { buildProductPath, buildShopPath } from "../utils/links";
import { getCachedSearch, setCachedSearch } from "../utils/searchCache.js";
import { formatPriceWithStoredSettings } from "../utils/priceFormatter";
import { hasAnyPermission } from "../utils/permissions";
import { resolveUserProfileImage } from "../utils/userAvatar";
import { useAppSettings } from "../context/AppSettingsContext";
import useCategories, { populatedCategoryGroups } from '../hooks/useCategories';
import { subscribeToSettingsRefresh } from '../utils/settingsRefresh';
import useAppBrandLogo from '../hooks/useAppBrandLogo';
import { loadSearchSuggestions } from '../utils/searchSuggestions';
import { AdjustmentsHorizontalIcon, ArrowDownIcon, ArrowDownTrayIcon, ArrowLeftOnRectangleIcon, ArrowTrendingUpIcon, Bars3Icon, BellIcon, BoltIcon, BookmarkIcon, BookmarkSquareIcon, BuildingStorefrontIcon, CalendarIcon, CameraIcon, ChartBarIcon, ChatBubbleLeftIcon, ChatBubbleLeftRightIcon, CheckCircleIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, ClipboardDocumentListIcon, ClockIcon, Cog6ToothIcon, CubeIcon, DocumentTextIcon, EllipsisVerticalIcon, ExclamationCircleIcon, FilmIcon, FireIcon, FlagIcon, FunnelIcon, GiftIcon, HeartIcon, HomeIcon, MagnifyingGlassIcon, MapIcon, MapPinIcon, PencilIcon, PlusIcon, ReceiptPercentIcon, ShieldCheckIcon, ShoppingBagIcon, ShoppingCartIcon, SparklesIcon, Squares2X2Icon, StarIcon, TagIcon, TrashIcon, TruckIcon, UserCircleIcon, UserGroupIcon, UserIcon, UsersIcon, XMarkIcon } from '@heroicons/react/24/outline';
import VerifiedBadge from "./VerifiedBadge";
import CountrySelector from './settings/CountrySelector';
import VoiceSearchButton from './search/VoiceSearchButton';
import ImageSearchModal from './search/ImageSearchModal';
import { useCountry } from '../context/CountryContext';
import useNativeTabNavigation, { isNativeTab, isOrdinaryLinkActivation } from '../hooks/useNativeTabNavigation';
import './nativeNavigation.css';
import SlidingIndicator from './motion/SlidingIndicator';
import { motionRect, originVariables, prefersLessMotion } from '../utils/microMotion';
import { lightTap, mediumTap, heavyTap, successNotification, errorNotification, selectionChanged } from '../utils/haptic';

/**
 * 🎨 NAVBAR PREMIUM HDMarket - Version Mobile First
 * - Pour les admins: "Mes annonces" retiré de la navbar desktop, conservé dans le dropdown
 * - Lien profil utilisateur amélioré sur mobile
 * - Gestion des erreurs robuste
 * - Design responsive optimisé
 */

const formatRelativeTime = (value, tFn = null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const htmlLang =
    typeof document !== 'undefined' ? String(document.documentElement.getAttribute('lang') || '').toLowerCase() : '';
  const isEnglish = htmlLang.startsWith('en');
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffMins < 1) return tFn ? tFn('nav.justNow', "À l'instant") : "À l'instant";
  if (diffMins < 60) {
    if (isEnglish) return `${diffMins} min ${tFn ? tFn('nav.ago', 'ago') : 'ago'}`;
    return tFn ? `${tFn('nav.ago', 'Il y a')} ${diffMins} min` : `Il y a ${diffMins} min`;
  }
  if (diffHours < 24) {
    if (isEnglish) return `${diffHours} h ${tFn ? tFn('nav.ago', 'ago') : 'ago'}`;
    return tFn ? `${tFn('nav.ago', 'Il y a')} ${diffHours} h` : `Il y a ${diffHours} h`;
  }
  if (diffDays === 1) return tFn ? tFn('nav.yesterday', 'Hier') : 'Hier';
  if (diffDays < 7) {
    if (isEnglish) return `${diffDays} d ${tFn ? tFn('nav.ago', 'ago') : 'ago'}`;
    return tFn ? `${tFn('nav.ago', 'Il y a')} ${diffDays} j` : `Il y a ${diffDays} j`;
  }
  return date.toLocaleDateString(isEnglish ? 'en-US' : 'fr-FR', { day: 'numeric', month: 'short', year: diffDays > 365 ? 'numeric' : undefined });
};

const highlightText = (text, query) => {
  if (!query || !text) return text;
  return splitSearchHighlights(text, query).map((part, index) => part.match ? (
    <mark key={index} className="bg-neutral-200 text-gray-900 rounded px-0.5">{part.text}</mark>
  ) : part.text);
};

const formatCurrency = (value) => formatPriceWithStoredSettings(value);
const isTruthyFlag = (value) => {
  if (value === true || value === 1) return true;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'on';
  }
  return false;
};

const Cart = React.lazy(() => import('../pages/Cart'));
const loadNotificationPage = () => import('../pages/NotificationPage');
const NotificationPage = React.lazy(loadNotificationPage);

export default function Navbar({ hideMobileTabBar = false, pageSearch = false, home = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const isCourierRoute = location.pathname.startsWith('/delivery') || location.pathname.startsWith('/courier');
  const isShopProfileRoute = /^\/shop\/[^/]+\/?$/.test(location.pathname);
  // Product pages ship their own fixed bottom CTA bar (Ajouter/Acheter) ; the global
  // tab bar (z-50) was rendered on top of it and interceptait les taps.
  const isProductDetailRoute =
    location.pathname.startsWith('/product/') || location.pathname.startsWith('/product-preview/');
  // The videos feed is a full-screen swipe experience: the global tab bar
  // overlapped the video actions (Ajouter/Acheter) at the bottom.
  const isProductVideosRoute = location.pathname.startsWith('/videos');
  const { user, logout } = useContext(AuthContext);
  const { country: navigationCountry } = useCountry();
  const searchCacheScope = useCatalogCacheScope();
  const previousSearchScope = useRef(searchCacheScope);
  const nativeTabNavigation = useNativeTabNavigation([user?._id || user?.id || 'guest', navigationCountry?.id || navigationCountry?._id || navigationCountry?.code || 'unknown'].join(':'));
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const onCartRoute = /^\/cart\/?$/.test(location.pathname);
  const cartActive = cartOpen || onCartRoute;
  const CartIcon = cartActive ? XMarkIcon : ShoppingCartIcon;
  const navigationRef = useRef(null);
  const panelRef = useRef(null);
  const onNotificationsRoute = location.pathname === '/notifications';

  useEffect(() => {
    setNotificationsOpen(false);
    setCartOpen(false);
  }, [location.key, user?._id]);

  React.useLayoutEffect(() => {
    if (!notificationsOpen && !cartOpen) return;
    const nav = navigationRef.current;
    const panel = panelRef.current;
    if (!nav || !panel) return;
    const main = document.getElementById('main-content');
    const wasInert = main?.inert;
    if (main) main.inert = true;
    const positionPanel = () => { panel.style.top = `${nav.offsetHeight}px`; };
    positionPanel();
    const observer = new ResizeObserver(positionPanel);
    observer.observe(nav);
    const closeOnEscape = event => {
      if (event.key === 'Escape') {
        setNotificationsOpen(false);
        setCartOpen(false);
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      observer.disconnect();
      window.removeEventListener('keydown', closeOnEscape);
      if (main) main.inert = wasInert;
    };
  }, [notificationsOpen, cartOpen]);

  const { browseCategoryGroups: categoryGroups, loading: categoriesLoading } = useCategories();
  const { t, cities, isFeatureEnabled, getRuntimeValue, app, ui } = useAppSettings();
  const aiRecommendationsEnabled = isFeatureEnabled('enable_ai_recommendations', {
    defaultValue: true
  });
  const chatEnabled = isFeatureEnabled('enable_chat', { defaultValue: true });
  const productVideosEnabled = isFeatureEnabled('product_videos', { defaultValue: false });
  const platformDeliveryEnabled =
    ['true', '1', 'yes', 'on'].includes(
      String(getRuntimeValue('enable_platform_delivery', false)).trim().toLowerCase()
    ) &&
    !['false', '0', 'no', 'off'].includes(
      String(getRuntimeValue('enable_delivery_requests', true)).trim().toLowerCase()
    );
  const sellingEnabled = isTruthyFlag(getRuntimeValue('enable_selling', true));
  const shopConversionEnabled = isTruthyFlag(getRuntimeValue('enable_shop_conversion', true));
  const referralProgramEnabled = isTruthyFlag(getRuntimeValue('enable_referral_program', false));
  const { buyForMeEnabled, parcelDeliveryEnabled } = useServiceAvailability();
  // Admin-controlled search upgrades (Runtime settings → search category).
  const voiceSearchEnabled = isTruthyFlag(getRuntimeValue('enable_voice_search', false));
  const imageSearchEnabled = isTruthyFlag(getRuntimeValue('enable_image_search', false));
  const [imageSearchOpen, setImageSearchOpen] = useState(false);
  const { cart, displayQuantity } = useContext(CartContext);
  const { favorites } = useContext(FavoriteContext);
  const cartCount = displayQuantity ?? cart?.totals?.quantity ?? 0;
  const favoritesCount = favorites.length;
  const [activeOrders, setActiveOrders] = useState(0);
  const [sellerOrders, setSellerOrders] = useState(0);
  const [unreadOrderMessages, setUnreadOrderMessages] = useState(0);

  const normalizedRole = String(user?.role || '').trim().toLowerCase();
  const isAdmin = normalizedRole === 'admin';
  const isFounder = normalizedRole === 'founder';
  const isManager = normalizedRole === 'manager';
  const isAdminLike = isAdmin || isFounder;
  const canAccessBackOffice = isAdminLike || isManager;
  const canManageDelivery = isTruthyFlag(user?.canManageDelivery);
  const canManageProducts = isTruthyFlag(user?.canManageProducts);
  const canManageChatTemplates = isTruthyFlag(user?.canManageChatTemplates);
  const canReadFeedback = isTruthyFlag(user?.canReadFeedback);
  const canVerifyPayments = isTruthyFlag(user?.canVerifyPayments);
  const canManageComplaints = isTruthyFlag(user?.canManageComplaints);
  const canManageBoosts = isTruthyFlag(user?.canManageBoosts);
  const canUseCourierMode =
    normalizedRole === 'delivery_agent' ||
    (!canAccessBackOffice &&
      hasAnyPermission(user, [
        'courier_view_assignments',
        'courier_accept_assignment',
        'courier_update_status',
        'courier_upload_proof'
      ]));
  const canViewAdminDashboard = hasAnyPermission(user, ['view_admin_dashboard']);
  const adminLinkLabel = isManager
    ? t('nav.management', 'Gestion')
    : isFounder
      ? t('nav.founder', 'Founder')
      : t('nav.admin', 'Admin');

  // /admin/stats backend rule is permission-based (view_admin_dashboard)
  const shouldLoadAdminCounts = canViewAdminDashboard;
  const { counts } = useAdminCounts(shouldLoadAdminCounts);
  const waitingPayments = counts.waitingPayments || 0;
  const unreadFeedback = counts.unreadFeedback || 0;
  const pendingAdminTasks = Number(counts.pendingTasks || 0);
  const hasAdminMenuAccess = Boolean(
    canAccessBackOffice ||
      canManageProducts ||
      canManageDelivery ||
      canManageChatTemplates ||
      isAdminLike ||
      canReadFeedback ||
      canVerifyPayments ||
      canManageComplaints ||
      canManageBoosts
  );
  // Sum of every unconfirmed admin queue (payments awaiting verification, unread
  // feedback, and the task-center's own pending items — boosts, product/shop
  // validation, delivery ops, disputes, refunds, shop conversions, sponsored ads).
  // These three counters never overlap, so a plain sum is safe.
  const adminPendingTotal = hasAdminMenuAccess
    ? waitingPayments + unreadFeedback + pendingAdminTasks
    : 0;
  const { counts: userNotifications } = useUserNotifications();
  useEffect(() => {
    if (!user || navigator.connection?.saveData) return;
    // Warm the view after initial rendering, not during app startup.
    const warm = () => { void loadNotificationPage().catch(() => {}); };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warm, { timeout: 2000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(warm, 1200);
    return () => clearTimeout(id);
  }, [user?._id, user?.id]);
  const commentAlerts = userNotifications.commentAlerts || 0;
  const hasActiveOrders = activeOrders > 0;
  const activeOrdersBadge = activeOrders > 99 ? '99+' : activeOrders;
  const hasSellerOrders = sellerOrders > 0;
  const sellerOrdersBadge = sellerOrders > 99 ? '99+' : sellerOrders;
  const hasUnreadOrderMessages = unreadOrderMessages > 0;
  const unreadOrderMessagesBadge = unreadOrderMessages > 99 ? '99+' : unreadOrderMessages;

  // États
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [menuOrigin,setMenuOrigin]=useState(null);
  const [menuClosing,setMenuClosing]=useState(false);
  const menuCloseTimer=useRef(null);
  const dismissMenu=()=>{
    if(prefersLessMotion()){setIsMenuOpen(false);return;}
    if(menuCloseTimer.current)return;
    setMenuClosing(true);
    menuCloseTimer.current=window.setTimeout(()=>{menuCloseTimer.current=null;setIsMenuOpen(false);},150);
  };
  useEffect(()=>{if(!isMenuOpen){clearTimeout(menuCloseTimer.current);menuCloseTimer.current=null;setMenuClosing(false);}},[isMenuOpen]);
  useEffect(()=>()=>clearTimeout(menuCloseTimer.current),[]);
  const [searchOrigin,setSearchOrigin]=useState(null);
  const mobileTabRef=useRef(null);
  const originFor=rect=>originVariables(rect,{width:window.innerWidth,height:window.innerHeight});
  const menuDialogRef = useRef(null);
  useEffect(() => {
    const dialog = menuDialogRef.current;
    if (!isMenuOpen || !dialog) return;
    dialog.showModal();
    const desktop = window.matchMedia('(min-width: 768px)');
    const closeOnDesktop = () => { if (desktop.matches) setIsMenuOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => {
      desktop.removeEventListener('change', closeOnDesktop);
      dialog.close();
    };
  }, [isMenuOpen]);

  // Let interested pages react to the mobile menu opening/closing
  // (e.g. /videos pauses playback while the menu covers it).
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('hdmarket:mobile-menu', { detail: { open: isMenuOpen } }));
  }, [isMenuOpen]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState({ products: [], shops: [], categories: [], totals: { products: 0, shops: 0, categories: 0, total: 0 } });
  const [displayedResults, setDisplayedResults] = useState({ products: [], shops: [], categories: [], totals: { products: 0, shops: 0, categories: 0, total: 0 } });
  const [resultsLimit, setResultsLimit] = useState({ products: 5, shops: 3, categories: 3 }); // Initial display limits
  const [showResults, setShowResults] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [isHistoryPanelOpen, setIsHistoryPanelOpen] = useState(false);
  const [searchHistory, setSearchHistory] = useState([]);
  const [groupedHistory, setGroupedHistory] = useState({ pinned: [], today: [], yesterday: [], thisWeek: [], older: [] });
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [showHistoryGrouped, setShowHistoryGrouped] = useState(true);
  const [relatedSearches, setRelatedSearches] = useState([]);
  // Suggestions shown when a quick search returns nothing — never a dead end.
  const [searchSuggestions, setSearchSuggestions] = useState([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [popularSearchTerms, setPopularSearchTerms] = useState([]);
  const lastSuggestionsQueryRef = useRef('');
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState({
    category: '',
    minPrice: '',
    maxPrice: '',
    city: '',
    shopVerified: false,
    condition: ''
  });
  const availableCategories = useMemo(() => categoryGroups.flatMap(group => [
    { value: group.id, title: group.label },
    ...group.options.filter(option=>option.value!==group.id).map(option=>({ value: option.value, title: option.label }))
  ]), [categoryGroups]);
  const [shops, setShops] = useState([]);
  const [shopsLoading, setShopsLoading] = useState(false);
  const [shopsError, setShopsError] = useState("");
  const { isMobile: isMobileBrand, mobileLogo, desktopLogo } = useAppBrandLogo();
  const [failedBrandLogo, setFailedBrandLogo] = useState("");
  const [isShopMenuOpen, setIsShopMenuOpen] = useState(false);
  const [isCategoryMenuOpen, setIsCategoryMenuOpen] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [activeCategoryGroupId, setActiveCategoryGroupId] = useState(null);
  const shopMenuCloseRef = useRef(null);
  const categoryMenuCloseRef = useRef(null);
  const moreMenuCloseRef = useRef(null);
  const orderUnreadSocketRef = useRef(null);
  const [isMobileLayout, setIsMobileLayout] = useState(() =>
    typeof window === 'undefined' ? false : window.innerWidth < 1024
  );
  const shouldHideSearchBar = isMenuOpen && isMobileLayout;
  const historyPanelOpenRef = useRef(isHistoryPanelOpen);
  const searchInputRef = useRef(null);
  const searchOverlayRef = useRef(null);
  const [isSearchFullScreen, setIsSearchFullScreen] = useState(false);
  const [savedSearches, setSavedSearches] = useState([]);
  const buildDefaultSearchTemplates = useCallback(
    () => [
      { id: 'new_products', label: t('nav.newProducts', 'Nouveaux produits'), path: '/products?sort=new', icon: SparklesIcon },
      { id: 'top_deals', label: t('nav.bestDeals', 'Meilleures offres'), path: '/products?sort=price_asc', icon: FireIcon },
      { id: 'trending', label: t('nav.trending', 'Tendances'), path: '/products?sort=popular', icon: ArrowTrendingUpIcon }
    ],
    [t]
  );
  const [searchTemplates, setSearchTemplates] = useState(() => buildDefaultSearchTemplates());
  const [touchStartY, setTouchStartY] = useState(null);
  const [showBottomSheet, setShowBottomSheet] = useState(false);
  const [bottomBarExpanded, setBottomBarExpanded] = useState(false);
  const [bottomBarTouchStart, setBottomBarTouchStart] = useState(null);
  const [compactNavigation, setCompactNavigation] = useState(false);
  const navScrollTickRef = useRef(0);
  const [longPressTimer, setLongPressTimer] = useState(null);
  const [showQuickActions, setShowQuickActions] = useState(null); // ID of item showing quick actions
  // Disabled on mobile/PWA: long-press quick actions were creating accidental floating popups.
  const enableBottomBarQuickActions = false;
  const [customNavItems, setCustomNavItems] = useState(null); // Will be loaded from localStorage
  // The admin's square mobile and horizontal desktop assets are independent.
  // Never substitute the other viewport's artwork or the PWA install icon.
  const displayedBrandLogo = isMobileBrand ? mobileLogo : desktopLogo;
  const mobileBrandText = String(
    app?.information?.appName ||
      app?.app_name ||
      app?.name ||
      app?.brandName ||
      app?.brand_name ||
      ui?.app_name ||
      ui?.brandName ||
      ui?.brand_name ||
      getRuntimeValue('app_name', '') ||
      getRuntimeValue('brand_name', '') ||
      'HDMarket'
  ).trim() || 'HDMarket';

  const handleSearchBlur = () => {
    setTimeout(() => {
      if (!historyPanelOpenRef.current) {
        setShowResults(false);
      }
    }, 150);
  };

  useEffect(() => {
    if (!user) {
      setActiveOrders(0);
      return () => {};
    }

    let cancelled = false;
    let intervalId;

    const fetchOrders = async () => {
      try {
        const { data } = await api.get('/orders/summary', { skipCache: true, headers: { 'x-skip-cache': '1' } });
        if (!cancelled) {
          setActiveOrders(Number(data?.incompleteCount ?? 0));
        }
      } catch (error) {
        if (!cancelled) {
          setActiveOrders(0);
        }
      }
    };

    fetchOrders();
    intervalId = setInterval(fetchOrders, 60000);
    window.addEventListener('hdmarket:orders-refresh', fetchOrders);
    window.addEventListener('focus', fetchOrders);

    return () => {
      cancelled = true;
      if (intervalId) clearInterval(intervalId);
      window.removeEventListener('hdmarket:orders-refresh', fetchOrders);
      window.removeEventListener('focus', fetchOrders);
    };
  }, [user]);

  useEffect(() => {
    if (!user || isAdminLike) {
      setSellerOrders(0);
      return () => {};
    }

    let cancelled = false;
    let intervalId;

    const fetchSellerOrders = async () => {
      try {
        const { data } = await api.get('/orders/seller/summary', { skipCache: true, headers: { 'x-skip-cache': '1' } });
        if (!cancelled) {
          setSellerOrders(Number(data?.byGroup?.new || 0));
        }
      } catch (error) {
        if (!cancelled) {
          setSellerOrders(0);
        }
      }
    };

    fetchSellerOrders();
    intervalId = setInterval(fetchSellerOrders, 60000);
    window.addEventListener('hdmarket:orders-refresh', fetchSellerOrders);
    window.addEventListener('hdmarket:notifications-refresh', fetchSellerOrders);
    window.addEventListener('focus', fetchSellerOrders);

    return () => {
      cancelled = true;
      if (intervalId) clearInterval(intervalId);
      window.removeEventListener('hdmarket:orders-refresh', fetchSellerOrders);
      window.removeEventListener('hdmarket:notifications-refresh', fetchSellerOrders);
      window.removeEventListener('focus', fetchSellerOrders);
    };
  }, [user, isAdminLike]);

  useEffect(() => {
    if (!user) {
      setUnreadOrderMessages(0);
      return () => {};
    }

    let cancelled = false;
    let intervalId;

    const fetchUnreadOrderMessages = async () => {
      try {
        const { data } = await api.get('/conversations/unread', {
          skipCache: true,
          headers: { 'x-skip-cache': '1' }
        });
        if (!cancelled) {
          setUnreadOrderMessages(data?.unreadCount || 0);
        }
      } catch (error) {
        if (!cancelled) {
          setUnreadOrderMessages(0);
        }
      }
    };

    fetchUnreadOrderMessages();
    intervalId = setInterval(fetchUnreadOrderMessages, 30000); // Check every 30 seconds

    return () => {
      cancelled = true;
      if (intervalId) clearInterval(intervalId);
    };
  }, [user]);

  useEffect(() => {
    if (!user?._id) {
      if (orderUnreadSocketRef.current) {
        orderUnreadSocketRef.current.disconnect();
        orderUnreadSocketRef.current = null;
      }
      return () => {};
    }

    let cancelled = false;
    let mountedSocket = null;

    const initSocket = async () => {
      const token = await storage.get('qm_token');
      if (!token || cancelled) return;
      const apiBase = import.meta.env.VITE_API_URL || 'http://localhost:5001/api';
      const origin = apiBase.replace(/\/api\/?$/, '');
      const socket = io(origin, {
        auth: { token },
        transports: ['websocket', 'polling'],
        reconnectionAttempts: 20,
        reconnectionDelay: 800
      });
      mountedSocket = socket;
      if (cancelled) {
        socket.disconnect();
        return;
      }
      orderUnreadSocketRef.current = socket;

      socket.on('orders:unread:update', (payload) => {
        if (String(payload?.userId || '') !== String(user?._id)) return;
        setUnreadOrderMessages(Number(payload?.totalUnread || 0));
      });

      socket.on('orders:status:updated', (payload) => {
        // Handle order-specific events
        if (payload?.orderId) {
          window.dispatchEvent(
            new CustomEvent('hdmarket:orders-status-updated', {
              detail: payload
            })
          );
          window.dispatchEvent(new Event('hdmarket:orders-refresh'));
        }
        // Always refresh notifications count (covers comments, replies, ratings, etc.)
        window.dispatchEvent(new Event('hdmarket:notifications-refresh'));
      });
    };

    initSocket();

    return () => {
      cancelled = true;
      if (mountedSocket) {
        mountedSocket.disconnect();
      }
      if (orderUnreadSocketRef.current === mountedSocket) {
        orderUnreadSocketRef.current = null;
      }
    };
  }, [user?._id]);

  const clearShopMenuTimeout = useCallback(() => {
    if (shopMenuCloseRef.current) {
      clearTimeout(shopMenuCloseRef.current);
      shopMenuCloseRef.current = null;
    }
  }, []);

  const handleShopMenuOpen = useCallback(() => {
    clearShopMenuTimeout();
    setIsShopMenuOpen(true);
  }, [clearShopMenuTimeout]);

  const handleShopMenuDelayedClose = useCallback(() => {
    clearShopMenuTimeout();
    shopMenuCloseRef.current = setTimeout(() => {
      setIsShopMenuOpen(false);
      shopMenuCloseRef.current = null;
    }, 1500);
  }, [clearShopMenuTimeout]);

  const clearMoreMenuTimeout = useCallback(() => {
    if (moreMenuCloseRef.current) {
      clearTimeout(moreMenuCloseRef.current);
      moreMenuCloseRef.current = null;
    }
  }, []);

  const handleMoreMenuOpen = useCallback(() => {
    clearMoreMenuTimeout();
    setIsMoreMenuOpen(true);
  }, [clearMoreMenuTimeout]);

  const handleMoreMenuDelayedClose = useCallback(() => {
    clearMoreMenuTimeout();
    moreMenuCloseRef.current = setTimeout(() => {
      setIsMoreMenuOpen(false);
      moreMenuCloseRef.current = null;
    }, 600);
  }, [clearMoreMenuTimeout]);

  const clearCategoryMenuTimeout = useCallback(() => {
    if (categoryMenuCloseRef.current) {
      clearTimeout(categoryMenuCloseRef.current);
      categoryMenuCloseRef.current = null;
    }
  }, []);

  const handleCategoryMenuOpen = useCallback(() => {
    clearCategoryMenuTimeout();
    setIsCategoryMenuOpen(true);
  }, [clearCategoryMenuTimeout]);

  const handleCategoryMenuDelayedClose = useCallback(() => {
    clearCategoryMenuTimeout();
    categoryMenuCloseRef.current = setTimeout(() => {
      setIsCategoryMenuOpen(false);
      categoryMenuCloseRef.current = null;
    }, 1500);
  }, [clearCategoryMenuTimeout]);

  useEffect(() => {
    return () => {
      clearShopMenuTimeout();
      clearCategoryMenuTimeout();
    };
  }, [clearShopMenuTimeout, clearCategoryMenuTimeout]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateViewport = () => {
      setIsMobileLayout(window.innerWidth < 1024);
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (!isMobileLayout || isMenuOpen || isSearchFullScreen || bottomBarExpanded || cartOpen || notificationsOpen) {
      setCompactNavigation(false);
      return undefined;
    }
    // Hysteresis prevents tiny scroll bounces from making both bars flicker.
    // Accumulate small gestures so slow, intentional scrolls still work.
    let lastY = Math.max(0, window.scrollY);
    let travel = 0;
    const onScroll = () => {
      if (navScrollTickRef.current) return;
      navScrollTickRef.current = window.requestAnimationFrame(() => {
        navScrollTickRef.current = 0;
        const y = Math.max(0, window.scrollY);
        const delta = y - lastY;
        lastY = y;
        if (delta !== 0) {
          travel = Math.sign(delta) === Math.sign(travel) ? travel + delta : delta;
        }
        if (y < 72 || travel < -36) {
          setCompactNavigation(false);
        } else if (y > 120 && travel > 40) {
          setCompactNavigation(true);
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (navScrollTickRef.current) window.cancelAnimationFrame(navScrollTickRef.current);
      navScrollTickRef.current = 0;
    };
  }, [bottomBarExpanded, isMenuOpen, isMobileLayout, isSearchFullScreen, cartOpen, notificationsOpen]);

  useEffect(() => {
    if (shouldHideSearchBar) {
      setShowResults(false);
      setIsHistoryPanelOpen(false);
    }
  }, [shouldHideSearchBar]);

  useEffect(() => {
    historyPanelOpenRef.current = isHistoryPanelOpen;
  }, [isHistoryPanelOpen]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const body = document.body;
    if (isMenuOpen || isSearchFullScreen || notificationsOpen || cartOpen) {
      body.style.overflow = 'hidden';
      if (isMenuOpen) body.classList.add('menu-open');
    } else {
      body.style.overflow = '';
      body.classList.remove('menu-open');
    }
    return () => {
      body.style.overflow = '';
      body.classList.remove('menu-open');
    };
  }, [isMenuOpen, isSearchFullScreen, notificationsOpen, cartOpen]);

  useEffect(() => {
    const closeForNativeBack = event => {
      if (event.defaultPrevented) return;
      if (isSearchFullScreen) {
        setIsSearchFullScreen(false);
        setShowResults(false);
        setShowBottomSheet(false);
        setIsHistoryPanelOpen(false);
        searchInputRef.current?.blur();
      } else if (isMenuOpen) {
        setIsMenuOpen(false);
      } else if (bottomBarExpanded) {
        setBottomBarExpanded(false);
      } else if (cartOpen) {
        setCartOpen(false);
      } else if (notificationsOpen) {
        setNotificationsOpen(false);
      } else return;
      event.preventDefault();
    };
    window.addEventListener('hdmarket:native-back', closeForNativeBack);
    return () => window.removeEventListener('hdmarket:native-back', closeForNativeBack);
  }, [isSearchFullScreen, isMenuOpen, bottomBarExpanded, cartOpen, notificationsOpen]);

  // Keyboard shortcut: '/' to focus search
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleKeyDown = (e) => {
      // Only trigger if not typing in an input/textarea
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) {
        return;
      }
      // Check for '/' key
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (searchInputRef.current) {
          searchInputRef.current.focus();
          if (isMobileLayout) {
            setSearchOrigin(null);
            setIsSearchFullScreen(true);
          }
        }
      }
      // ESC to close search overlay
      if (e.key === 'Escape' && (isSearchFullScreen || showResults)) {
        setIsSearchFullScreen(false);
        setShowResults(false);
        setIsHistoryPanelOpen(false);
        if (searchInputRef.current) {
          searchInputRef.current.blur();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isMobileLayout, isSearchFullScreen, showResults]);

  // Load saved searches from localStorage (user only)
  useEffect(() => {
    if (!user) {
      setSavedSearches([]);
      return;
    }
    try {
      const saved = localStorage.getItem('hdmarket_saved_searches');
      if (saved) {
        setSavedSearches(JSON.parse(saved));
      }
    } catch (e) {
      console.error('Error loading saved searches:', e);
    }
  }, [user]);

  // Load quick filters from backend (Nouveaux produits, Meilleures offres, etc.)
  const QUICK_FILTER_ICONS = { sparkles: SparklesIcon, flame: FireIcon, 'shield-check': ShieldCheckIcon, 'trending-up': ArrowTrendingUpIcon };
  useEffect(() => {
    let cancelled = false;
    api.get('/search/quick-filters')
      .then(({ data }) => {
        if (cancelled || !Array.isArray(data) || data.length === 0) return;
        const withIcons = data
          .filter((template) => template?.id !== 'verified_shops')
          .map((t) => ({
            ...t,
            fromServer: true,
            icon: QUICK_FILTER_ICONS[t.icon] || SparklesIcon
          }));
        setSearchTemplates(withIcons);
      })
      .catch(() => { /* keep initial default templates */ });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setSearchTemplates((prev) => {
      const hasServerTemplates = prev.some((item) => item?.fromServer);
      if (hasServerTemplates) return prev;
      return buildDefaultSearchTemplates();
    });
  }, [buildDefaultSearchTemplates]);

  // Load custom navigation items from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('hdmarket_custom_nav_items');
      if (saved) {
        setCustomNavItems(JSON.parse(saved));
      }
    } catch (e) {
      console.error('Error loading custom nav items:', e);
    }
  }, []);

  // Default navigation items
  const cartLabel = cartActive ? t('nav.closeCart', 'Fermer le panier') : t('nav.cart', 'Panier');
  const defaultNavItems = [
    { id: 'home', label: t('nav.home', 'Accueil'), path: '/', icon: HomeIcon, badge: null, visible: true, order: 0 },
    { id: 'discover', label: t('nav.discover', 'Découvrir'), path: '/discover', icon: MapIcon, badge: null, visible: true, order: productVideosEnabled ? 5 : 1 },
    { id: 'videos', label: 'Vidéos', path: '/videos', icon: FilmIcon, badge: null, visible: productVideosEnabled, order: 1 },
    { id: 'favorites', label: t('nav.favorites', 'Favoris'), path: '/favorites', icon: HeartIcon, badge: favoritesCount, visible: true, order: 2 },
    { id: 'cart', label: cartLabel, path: '/cart', icon: CartIcon, badge: cartActive ? 0 : cartCount, visible: true, order: 3 },
    { id: 'menu', label: t('nav.menu', 'Menu'), path: null, icon: Bars3Icon, badge: adminPendingTotal, visible: true, order: 4, isButton: true },
    // Additional items for expanded view
    { id: 'shops', label: t('nav.shops', 'Boutiques'), path: '/shops/verified', icon: BuildingStorefrontIcon, badge: null, visible: true, order: 5 },
    { id: 'profile', label: t('nav.profile', 'Profil'), path: '/profile', icon: UserIcon, badge: null, visible: user ? true : false, order: 6 },
    { id: 'notifications', label: t('nav.notifications', 'Notifications'), path: '/notifications', icon: BellIcon, badge: commentAlerts, visible: user ? true : false, order: 7 },
    { id: 'orders', label: t('nav.orders', 'Commandes'), path: '/orders', icon: ClipboardDocumentListIcon, badge: activeOrders, visible: user ? true : false, order: 8 },
    { id: 'messages', label: t('nav.messages', 'Messages'), path: '/orders/messages', icon: ChatBubbleLeftRightIcon, badge: unreadOrderMessages, visible: user ? chatEnabled : false, order: 9 },
    { id: 'my', label: 'Espace vendeur', path: '/seller', icon: CubeIcon, badge: null, visible: user ? true : false, order: 10 },
    { id: 'saved-videos', label: 'Vidéos enregistrées', path: '/profile/saved-videos', icon: BookmarkIcon, badge: null, visible: Boolean(user) && productVideosEnabled, order: 10.2 },
    { id: 'seller-videos', label: 'Mes vidéos produit', path: '/seller/videos', icon: FilmIcon, badge: null, visible: Boolean(user) && user?.accountType === 'shop' && productVideosEnabled, order: 10.3 },
    { id: 'shop-assistant', label: t('nav.shopAssistant', 'Assistant'), path: '/seller/assistant', icon: UserGroupIcon, badge: null, visible: user ? true : false, order: 12 },
    { id: 'shop-conversion', label: t('nav.becomeShop', 'Devenir Boutique'), path: '/shop-conversion-request', icon: BuildingStorefrontIcon, badge: null, visible: user && user.accountType !== 'shop' && shopConversionEnabled ? true : false, order: 13 },
    { id: 'suggestions', label: t('nav.suggestions', 'Suggestions'), path: '/suggestions', icon: SparklesIcon, badge: null, visible: aiRecommendationsEnabled, order: 14 },
    { id: 'referrals', label: t('nav.referrals', 'Parrainage'), path: '/referrals', icon: GiftIcon, badge: null, visible: user ? referralProgramEnabled : false, order: 14.5 },
    { id: 'buy-for-me', label: t('nav.buyForMe', 'Acheter pour moi'), path: '/buy-for-me', icon: ShoppingBagIcon, badge: null, visible: user ? buyForMeEnabled : false, order: 14.6 },
    { id: 'my-buy-for-me', label: t('nav.myBuyForMe', 'Mes achats délégués'), path: '/buy-for-me/orders', icon: ClipboardDocumentListIcon, badge: null, visible: Boolean(user), order: 14.65 },
    { id: 'parcels', label: t('nav.parcels', 'Envoyer un colis'), path: '/parcels/new', icon: BoltIcon, badge: null, visible: user ? parcelDeliveryEnabled : false, order: 14.7 },
    { id: 'my-parcels', label: t('nav.myParcels', 'Mes colis'), path: '/parcels', icon: TruckIcon, badge: null, visible: user ? parcelDeliveryEnabled : false, order: 14.8 },
    { id: 'plans', label: t('nav.plans', 'Plans & tarifs'), path: '/plans', icon: ReceiptPercentIcon, badge: null, visible: true, order: 15 }
  ];

  const customItems = Array.isArray(customNavItems) ? customNavItems : [];
  const customItemsById = new Map(customItems.map((item) => [item?.id, item]));
  const mergedDefaultItems = defaultNavItems.map((defaultItem) => {
    const customItem = customItemsById.get(defaultItem.id);
    if (!customItem) return defaultItem;
    return {
      ...defaultItem,
      ...customItem,
      icon: defaultItem.icon,
      path: customItem.path || defaultItem.path
    };
  });
  const additionalCustomItems = customItems
    .filter((item) => item?.id && !defaultNavItems.some((defaultItem) => defaultItem.id === item.id))
    .map((item) => ({ ...item, icon: item.icon || MapIcon }));

  const navItems = [...mergedDefaultItems, ...additionalCustomItems].map((item) => {
    if (item?.id === 'suggestions') {
      return { ...item, visible: Boolean(item.visible) && aiRecommendationsEnabled };
    }
    if (item?.id === 'messages') {
      return { ...item, visible: Boolean(item.visible) && chatEnabled };
    }
    if (item?.id === 'parcels') {
      return {
        ...item,
        label: t('nav.parcels', 'Envoyer un colis'),
        path: '/parcels/new',
        visible: Boolean(user) && parcelDeliveryEnabled
      };
    }
    return item;
  });
  const primaryItems = navItems.filter(item => item.visible && item.order < 5).sort((a, b) => a.order - b.order);
  const secondaryItems = navItems.filter(item => item.visible && item.order >= 5).sort((a, b) => a.order - b.order);

  const createListingPath = '/seller/products?create=1';
  const sellLink = user ? { to: createListingPath } : { to: '/login', state: { from: createListingPath } };
  const closeNavigation = () => {
    setIsMenuOpen(false);
    setBottomBarExpanded(false);
  };
  const handleHomeLogoClick = (event) => {
    // ScrollToTop intentionally prevents same-route Home navigation. Still
    // dismiss overlays for a normal logo activation; modified clicks remain
    // regular links (e.g. open Home in a new tab).
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    closeNavigation();
    setShowQuickActions(null);
    setNotificationsOpen(false);
    setCartOpen(false);

    if (location.pathname === '/' && (notificationsOpen || cartOpen)) {
      // The current page is scroll-locked until the overlay closes. Ensure
      // the Home position is reset after React releases the lock.
      window.requestAnimationFrame(() => {
        if (window.location.pathname === '/') {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        }
      });
    }
  };
  const toggleCart = (event) => {
    if (event?.metaKey || event?.ctrlKey || event?.shiftKey || event?.altKey) return;
    event?.preventDefault();
    closeNavigation();
    setShowQuickActions(null);
    setNotificationsOpen(false);
    if (onCartRoute) {
      if (window.history.state?.idx > 0) navigate(-1);
      else navigate('/', { replace: true });
    } else {
      setCartOpen(open => !open);
    }
    triggerHaptic('light');
  };
  const toggleNotifications = () => {
    setCartOpen(false);
    closeNavigation();
    setShowQuickActions(null);

    if (onNotificationsRoute) {
      const returnTo = location.state?.from;
      const safeReturnTo = typeof returnTo === 'string' && returnTo.startsWith('/') && !returnTo.startsWith('//')
        ? returnTo
        : '/';
      navigate(safeReturnTo, { replace: true });
    } else {
      setNotificationsOpen(open => !open);
    }

    triggerHaptic('light');
  };
  if (sellingEnabled) {
    const favoriteIndex = primaryItems.findIndex((item) => item.id === 'favorites');
    if (favoriteIndex >= 0) secondaryItems.unshift(...primaryItems.splice(favoriteIndex, 1));
    primaryItems.splice(2, 0, { id: 'sell', label: t('nav.sell', 'Vendre'), icon: PlusIcon });
  }

  // Bottom bar swipe gesture handlers
  const handleBottomBarTouchStart = (e) => {
    if (!e.touches?.length) return;
    setBottomBarTouchStart(e.touches[0].clientY);
    if (!enableBottomBarQuickActions) return;

    // Resolve target id synchronously; currentTarget may be null inside async callback.
    const currentTarget = e.currentTarget;
    const targetNode = e.target instanceof Element ? e.target.closest('[data-item-id]') : null;
    const itemId =
      currentTarget?.dataset?.itemId ||
      targetNode?.dataset?.itemId ||
      null;

    if (longPressTimer) {
      clearTimeout(longPressTimer);
      setLongPressTimer(null);
    }

    // Long press detection
    const timer = setTimeout(() => {
      if (itemId) {
        setShowQuickActions(itemId);
        triggerHaptic('medium');
      }
    }, 500); // 500ms for long press
    setLongPressTimer(timer);
  };

  const handleBottomBarTouchMove = (e) => {
    if (bottomBarTouchStart === null) return;
    const touchY = e.touches[0].clientY;
    const diff = bottomBarTouchStart - touchY; // Negative for swipe up

    // Cancel long press if moved
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      setLongPressTimer(null);
    }

    // Swipe up to expand (only if not already expanded)
    if (!bottomBarExpanded && diff > 20) {
      setBottomBarExpanded(true);
      triggerHaptic('light');
    }
  };

  const handleBottomBarTouchEnd = (e) => {
    // Clear long press timer
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      setLongPressTimer(null);
    }
    setBottomBarTouchStart(null);
  };

  useEffect(() => {
    if (!enableBottomBarQuickActions && showQuickActions !== null) {
      setShowQuickActions(null);
    }
  }, [enableBottomBarQuickActions, showQuickActions]);

  // CheckIcon custom navigation items
  const saveCustomNavItems = (items) => {
    try {
      localStorage.setItem('hdmarket_custom_nav_items', JSON.stringify(items));
      setCustomNavItems(items);
      triggerHaptic('success');
    } catch (e) {
      console.error('Error saving custom nav items:', e);
    }
  };

  // Quick actions for navigation items
  async function handleMarkAllNotificationsReadQuickAction() {
    if (!user || commentAlerts < 1) {
      triggerHaptic('light');
      return;
    }
    try {
      await api.patch('/users/notifications/read');
      triggerNotificationsRefresh({ type: 'markAllRead', refetch: false });
      triggerHaptic('success');
    } catch (error) {
      console.error('Failed to mark all notifications as read:', error);
      triggerHaptic('warning');
    }
  }

  const getQuickActions = (itemId) => {
    const actions = {
      home: [
        { label: t('nav.search', 'Rechercher'), action: () => { if (searchInputRef.current) searchInputRef.current.focus(); triggerHaptic('light'); } },
        { label: t('nav.newProducts', 'Nouveaux produits'), action: () => { navigate('/products?sort=newest'); triggerHaptic('light'); } }
      ],
      favorites: [
        { label: t('nav.clearFavorites', 'Vider les favoris'), action: () => { /* Clear favorites */ triggerHaptic('warning'); } }
      ],
      cart: [
        { label: t('nav.clearCart', 'Vider le panier'), action: () => { /* Clear cart */ triggerHaptic('warning'); } },
        { label: t('nav.viewCart', 'Voir le panier'), action: () => toggleCart() }
      ],
      profile: [
        { label: t('nav.preferences', 'Paramètres'), action: () => { navigate('/profile'); triggerHaptic('light'); } },
        { label: t('nav.statistics', 'Statistiques'), action: () => { navigate('/stats'); triggerHaptic('light'); } }
      ],
      notifications: [
        { label: t('nav.markAllRead', 'Marquer tout lu'), action: () => { void handleMarkAllNotificationsReadQuickAction(); } },
        { label: t('nav.notificationSettings', 'Paramètres notifications'), action: () => { navigate('/profile'); triggerHaptic('light'); } }
      ]
    };
    return actions[itemId] || [];
  };

  // Swipe gesture handler for mobile
  const handleTouchStart = (e) => {
    if (!isMobileLayout || !isSearchFullScreen) return;
    setTouchStartY(e.touches[0].clientY);
  };

  const handleTouchMove = (e) => {
    if (!isMobileLayout || !isSearchFullScreen || touchStartY === null) return;
    const touchY = e.touches[0].clientY;
    const diff = touchY - touchStartY;
    // Only allow downward swipe
    if (diff > 0 && searchOverlayRef.current) {
      searchOverlayRef.current.style.transform = `translateY(${Math.min(diff, 100)}px)`;
      searchOverlayRef.current.style.opacity = `${1 - diff / 300}`;
    }
  };

  const handleTouchEnd = (e) => {
    if (!isMobileLayout || !isSearchFullScreen || touchStartY === null) return;
    const touchY = e.changedTouches[0].clientY;
    const diff = touchY - touchStartY;
    if (diff > 100) {
      // Swipe down threshold reached, close overlay
      setIsSearchFullScreen(false);
      setShowResults(false);
      setIsHistoryPanelOpen(false);
      if (searchInputRef.current) {
        searchInputRef.current.blur();
      }
      // Haptic feedback
      lightTap();
    } else if (searchOverlayRef.current) {
      // Reset position
      searchOverlayRef.current.style.transform = '';
      searchOverlayRef.current.style.opacity = '';
    }
    setTouchStartY(null);
  };

  // Unified, best-effort native haptics; web fallback obeys the same preference.
  const triggerHaptic = (pattern = 'light') => {
    if (pattern === 'success') return successNotification();
    if (pattern === 'error') return errorNotification();
    if (pattern === 'heavy') return heavyTap();
    if (pattern === 'medium' || pattern === 'warning') return mediumTap();
    return lightTap();
  };

  // CheckIcon search
  const handleSaveSearch = (query, filters = {}) => {
    if (!query.trim()) return;
    const newSaved = {
      id: Date.now().toString(),
      query: query.trim(),
      filters,
      createdAt: new Date().toISOString()
    };
    const updated = [newSaved, ...savedSearches.filter(s => s.query !== query.trim())].slice(0, 10);
    setSavedSearches(updated);
    try {
      localStorage.setItem('hdmarket_saved_searches', JSON.stringify(updated));
    } catch (e) {
      console.error('Error saving search:', e);
    }
    triggerHaptic(50);
  };

  // Delete saved search
  const handleDeleteSavedSearch = (id) => {
    const updated = savedSearches.filter(s => s.id !== id);
    setSavedSearches(updated);
    try {
      localStorage.setItem('hdmarket_saved_searches', JSON.stringify(updated));
    } catch (e) {
      console.error('Error deleting saved search:', e);
    }
    triggerHaptic(50);
  };

  // Apply search template
  const handleApplyTemplate = (template) => {
    setSearchQuery(template.query || '');
    setFilters(prev => ({ ...prev, ...template.filters }));
    if (searchInputRef.current) {
      searchInputRef.current.focus();
    }
    triggerHaptic(50);
  };

  // Quick action handlers (align with backend quick-filters paths)
  const handleQuickAction = (action) => {
    triggerHaptic(50);
    switch (action) {
      case 'new_products':
        navigate('/products?sort=new');
        break;
      case 'top_deals':
        navigate('/products?sort=price_asc');
        break;
      case 'verified_shops':
        navigate('/shops/verified');
        break;
      case 'trending':
        navigate('/products?sort=popular');
        break;
      default:
        break;
    }
    setIsSearchFullScreen(false);
    setShowResults(false);
  };

  // Recherche avec gestion d'erreur améliorée et cache
  useEffect(() => {
    if (previousSearchScope.current !== searchCacheScope) {
      previousSearchScope.current = searchCacheScope;
      const empty = { products: [], shops: [], categories: [], totals: { products: 0, shops: 0, categories: 0, total: 0 } };
      setSearchResults(empty);
      setDisplayedResults(empty);
      setRelatedSearches([]);
    }
    if (!searchQuery.trim() || !searchCacheScope) {
      setSearchResults({ products: [], shops: [], categories: [], totals: { products: 0, shops: 0, categories: 0, total: 0 } });
      setDisplayedResults({ products: [], shops: [], categories: [], totals: { products: 0, shops: 0, categories: 0, total: 0 } });
      setResultsLimit({ products: 5, shops: 3, categories: 3 }); // Reset limits
      setSearchError("");
      setSearching(false);
      return;
    }

    setIsHistoryPanelOpen(false);

    const controller = new AbortController();
    const cacheFilters = { ...filters, cacheScope: searchCacheScope };
    const timeout = setTimeout(async () => {
      setSearching(true);
      setSearchError("");

      try {
        // Check cache first
        const cachedResult = await getCachedSearch(searchQuery.trim(), cacheFilters);
        if (controller.signal.aborted) return;
        if (cachedResult) {
          setSearchResults(cachedResult);
          // Update displayed results from cache
          setDisplayedResults({
            products: cachedResult.products.slice(0, resultsLimit.products),
            shops: cachedResult.shops.slice(0, resultsLimit.shops),
            categories: cachedResult.categories.slice(0, resultsLimit.categories),
            totals: cachedResult.totals
          });
          setShowResults(true);
          setSearching(false);

          // Generate related searches from cached data
          const relatedTerms = new Set();
          const products = Array.isArray(cachedResult?.products) ? cachedResult.products : [];
          const categories = Array.isArray(cachedResult?.categories) ? cachedResult.categories : [];

          categories.slice(0, 3).forEach(cat => {
            if (cat.title && normalizeSearchText(cat.title) !== normalizeSearchText(searchQuery)) {
              relatedTerms.add(cat.title);
            }
          });

          products.slice(0, 5).forEach(product => {
            if (product.category && normalizeSearchText(product.category) !== normalizeSearchText(searchQuery)) {
              relatedTerms.add(product.category);
            }
            if (product.brand && normalizeSearchText(product.brand) !== normalizeSearchText(searchQuery)) {
              relatedTerms.add(product.brand);
            }
          });

          setRelatedSearches(Array.from(relatedTerms).slice(0, 5));

          // Still fetch fresh data in background to update cache
          // (don't await, let it run in background)
        }

        // Build query params with filters
        const params = new URLSearchParams();
        params.append('q', searchQuery.trim());

        if (filters.category) params.append('category', filters.category);
        if (filters.minPrice) params.append('minPrice', filters.minPrice);
        if (filters.maxPrice) params.append('maxPrice', filters.maxPrice);
        if (filters.city) params.append('city', filters.city);
        if (filters.shopVerified) params.append('shopVerified', 'true');
        if (filters.condition) params.append('condition', filters.condition);

        const { data } = await api.get(`/search?${params.toString()}`, {
          signal: controller.signal, skipCache: true, silentGlobalError: true,
          headers: { 'x-skip-cache': '1' }
        });
        if (controller.signal.aborted) return;

        const results = {
          products: Array.isArray(data?.products) ? data.products : [],
          shops: Array.isArray(data?.shops) ? data.shops : [],
          categories: Array.isArray(data?.categories) ? data.categories : [],
          totals: data?.totals || { products: 0, shops: 0, categories: 0, total: 0 }
        };

        // Only update if not cancelled and not using cached result
        // Cached results render immediately, then fresh results replace them in place.
        setSearchResults(results);
        setDisplayedResults({
          products: results.products.slice(0, resultsLimit.products),
          shops: results.shops.slice(0, resultsLimit.shops),
          categories: results.categories.slice(0, resultsLimit.categories),
          totals: results.totals
        });
        setShowResults(true);

        // Cache the results
        await setCachedSearch(searchQuery.trim(), cacheFilters, results);
        if (controller.signal.aborted) return;

        // Generate related searches based on results
        const relatedTerms = new Set();
        const products = Array.isArray(data?.products) ? data.products : [];
        const categories = Array.isArray(data?.categories) ? data.categories : [];

        // Add category names as related searches
        categories.slice(0, 3).forEach(cat => {
          if (cat.title && normalizeSearchText(cat.title) !== normalizeSearchText(searchQuery)) {
            relatedTerms.add(cat.title);
          }
        });

        // Add product categories and brand names
        products.slice(0, 5).forEach(product => {
          if (product.category && normalizeSearchText(product.category) !== normalizeSearchText(searchQuery)) {
            relatedTerms.add(product.category);
          }
          if (product.brand && normalizeSearchText(product.brand) !== normalizeSearchText(searchQuery)) {
            relatedTerms.add(product.brand);
          }
        });

        // Limit to 5 related searches
        if (!cachedResult) {
          setRelatedSearches(Array.from(relatedTerms).slice(0, 5));
        }
      } catch (error) {
        if (!controller.signal.aborted && error.name !== "CanceledError" && error.name !== "AbortError") {
          console.error("MagnifyingGlassIcon error:", error);
          // Try to use cached result on error
          const cachedResult = await getCachedSearch(searchQuery.trim(), cacheFilters);
          if (controller.signal.aborted) return;
          if (cachedResult) {
            setSearchResults(cachedResult);
            setDisplayedResults({
              products: cachedResult.products.slice(0, resultsLimit.products),
              shops: cachedResult.shops.slice(0, resultsLimit.shops),
              categories: cachedResult.categories.slice(0, resultsLimit.categories),
              totals: cachedResult.totals
            });
            setShowResults(true);
          } else {
            setSearchError("Erreur lors de la recherche. Veuillez réessayer.");
            setSearchResults({ products: [], shops: [], categories: [], totals: { products: 0, shops: 0, categories: 0, total: 0 } });
            setDisplayedResults({ products: [], shops: [], categories: [], totals: { products: 0, shops: 0, categories: 0, total: 0 } });
          }
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 300);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [searchQuery, filters, searchCacheScope]);

  const fetchSearchHistory = useCallback(async () => {
    if (!user) {
      setSearchHistory([]);
      setGroupedHistory({ pinned: [], today: [], yesterday: [], thisWeek: [], older: [] });
      return [];
    }
    setHistoryLoading(true);
    try {
      const params = new URLSearchParams();
      if (showHistoryGrouped) params.append('groupByDate', 'true');
      if (historySearchQuery.trim()) params.append('search', historySearchQuery.trim());

      const { data } = await api.get(`/users/search-history?${params.toString()}`);

      if (showHistoryGrouped && data && typeof data === 'object' && !Array.isArray(data)) {
        // Grouped format
        setGroupedHistory({
          pinned: Array.isArray(data.pinned) ? data.pinned : [],
          today: Array.isArray(data.today) ? data.today : [],
          yesterday: Array.isArray(data.yesterday) ? data.yesterday : [],
          thisWeek: Array.isArray(data.thisWeek) ? data.thisWeek : [],
          older: Array.isArray(data.older) ? data.older : []
        });
        // Flatten for backward compatibility
        const allHistory = [
          ...(data.pinned || []),
          ...(data.today || []),
          ...(data.yesterday || []),
          ...(data.thisWeek || []),
          ...(data.older || [])
        ];
        setSearchHistory(allHistory);
        return allHistory;
      } else {
        // Array format
        const normalized = Array.isArray(data) ? data : [];
        setSearchHistory(normalized);
        setGroupedHistory({ pinned: [], today: [], yesterday: [], thisWeek: [], older: [] });
        return normalized;
      }
    } catch {
      setSearchHistory([]);
      setGroupedHistory({ pinned: [], today: [], yesterday: [], thisWeek: [], older: [] });
      return [];
    } finally {
      setHistoryLoading(false);
    }
  }, [user, showHistoryGrouped, historySearchQuery]);

  const handleOpenHistoryPanel = async () => {
    if (!user) {
      navigate('/login', { state: { from: '/profile' } });
      return;
    }
    setHistorySearchQuery('');
    await fetchSearchHistory();
    setShowResults(true);
    setIsHistoryPanelOpen(true);
  };

  // Refresh history when search query changes (debounced)
  useEffect(() => {
    if (isHistoryPanelOpen && user && historySearchQuery !== undefined) {
      const timeout = setTimeout(() => {
        fetchSearchHistory();
      }, 300);
      return () => clearTimeout(timeout);
    }
  }, [historySearchQuery, isHistoryPanelOpen, user, fetchSearchHistory]);

  const handleCloseHistoryPanel = () => {
    setIsHistoryPanelOpen(false);
    setShowResults(false);
  };

  const handleDeleteHistoryEntry = async (id) => {
    if (!id) return;
    try {
      await api.delete(`/users/search-history/${id}`);
      setSearchHistory((prev) => prev.filter((entry) => entry._id !== id));
      // Update grouped history
      setGroupedHistory((prev) => {
        const updated = { ...prev };
        Object.keys(updated).forEach((key) => {
          updated[key] = updated[key].filter((entry) => entry._id !== id);
        });
        return updated;
      });
      // Refresh to re-group
      await fetchSearchHistory();
    } catch {
      // ignore
    }
  };

  const handleClearHistory = async (dateRange = null) => {
    if (!user) return;
    try {
      await api.delete('/users/search-history', {
        data: dateRange ? { dateRange } : {}
      });
      setSearchHistory([]);
      setGroupedHistory({ pinned: [], today: [], yesterday: [], thisWeek: [], older: [] });
      await fetchSearchHistory();
    } catch {
      // ignore
    }
  };

  const handleTogglePin = async (entryId) => {
    if (!user || !entryId) return;
    try {
      const { data } = await api.patch(`/users/search-history/${entryId}/pin`);
      // Update local state
      setSearchHistory((prev) =>
        prev.map((entry) =>
          entry._id === entryId ? { ...entry, isPinned: data.isPinned, pinnedAt: data.pinnedAt } : entry
        )
      );
      setGroupedHistory((prev) => {
        const updated = { ...prev };
        Object.keys(updated).forEach((key) => {
          updated[key] = updated[key].map((entry) =>
            entry._id === entryId ? { ...entry, isPinned: data.isPinned, pinnedAt: data.pinnedAt } : entry
          );
        });
        return updated;
      });
      // Refresh to re-group
      await fetchSearchHistory();
    } catch {
      // ignore
    }
  };

  const handleExportHistory = async (format = 'json') => {
    if (!user) return;
    try {
      const response = await api.get(`/users/search-history/export?format=${format}`, {
        responseType: 'blob'
      });
      const blob = new Blob([response.data]);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `search-history-${Date.now()}.${format}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error exporting history:', error);
    }
  };

  const getSearchEntryLink = (entry) => {
    const type = entry.metadata?.type;
    const targetSlug = entry.metadata?.targetSlug;
    const targetId = entry.metadata?.targetId;
    const hasSlug = Boolean(targetSlug);
    if (type === 'shop') {
      if (hasSlug || targetId) {
        return buildShopPath(hasSlug ? { slug: targetSlug } : { _id: targetId });
      }
      return '/shops/verified';
    }
    if (hasSlug) {
      return buildProductPath({ slug: targetSlug });
    }
    return '/shops/verified';
  };

  const handleSelectResult = (item) => {
    setShowResults(false);
    setIsSearchFullScreen(false);
    setIsHistoryPanelOpen(false);
    const term = searchQuery.trim();
    if (term && user) {
      try {
            api
              .post("/users/search-history", {
                query: term,
                metadata: {
                  type: item?.type,
                  targetId: item?._id,
                  targetSlug: item?.slug
                }
              })
          .then((response) => {
            const data = response.data;
            if (data) {
              setSearchHistory((prev) => [data, ...prev].slice(0, 20));
            }
          })
          .catch(() => {
            // ignore
          });
      } catch {
        // ignore
      }
    }
    setSearchQuery("");
    setSearchResults({ products: [], shops: [], categories: [], totals: { products: 0, shops: 0, categories: 0, total: 0 } });
    if (item?.type === 'shop') {
      navigate(buildShopPath(item));
      return;
    }
    if (item?.type === 'category') {
      navigate(`/products?category=${encodeURIComponent(item.title)}&search=${encodeURIComponent(searchQuery.trim())}`);
      return;
    }
    if (item?.slug) {
      navigate(buildProductPath(item));
    }
  };

  const openFullSearch = () => {
    const term = searchQuery.trim();
    if (!term) return;
    setShowResults(false);
    setIsSearchFullScreen(false);
    setIsHistoryPanelOpen(false);
    navigate(`/search?q=${encodeURIComponent(term)}`);
  };

  // Voice search result → straight to the full search page.
  const handleVoiceResult = (text, intent = {}) => {
    const term = String(text || '').trim();
    if (!term) return;
    triggerHaptic(50);
    setSearchQuery(term);
    setShowResults(false);
    setIsSearchFullScreen(false);
    setIsHistoryPanelOpen(false);
    navigate(searchIntentPath(term, intent));
  };

  const handleSearchKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      openFullSearch();
    }
    if (event.key === 'Escape') {
      setShowResults(false);
      setIsSearchFullScreen(false);
      setIsHistoryPanelOpen(false);
      event.currentTarget.blur();
    }
  };

  const handleCategorySelect = (category) => {
    setShowResults(false);
    setIsHistoryPanelOpen(false);
    const value = categoryGroups.flatMap(group => [{ value: group.id, label: group.label }, ...group.options])
      .find(item => item.value === category.slug || normalizeSearchText(item.label) === normalizeSearchText(category.title))?.value;
    navigate(value ? `/categories/${encodeURIComponent(value)}` : `/products?category=${encodeURIComponent(category.slug || category.title)}`);
    setIsSearchFullScreen(false);
    setSearchQuery("");
  };

  const handleHistoryEntryNavigate = (entry) => {
    if (!entry) return;
    const target = getSearchEntryLink(entry);
    if (!target) return;
    handleCloseHistoryPanel();
    navigate(target);
  };

  const handleFilterChange = (filterType, value) => {
    setFilters((prev) => ({
      ...prev,
      [filterType]: value
    }));
  };

  const clearFilters = () => {
    setFilters({
      category: '',
      minPrice: '',
      maxPrice: '',
      city: '',
      shopVerified: false,
      condition: ''
    });
  };

  const filterCityOptions = Array.from(
    new Set(
      [
        ...(Array.isArray(cities)
          ? cities
              .map((item) => String(typeof item === 'string' ? item : item?.name || '').trim())
              .filter(Boolean)
          : []),
        String(filters.city || '').trim()
      ].filter(Boolean)
    )
  );

  const hasActiveFilters = filters.category || filters.minPrice || filters.maxPrice || filters.city || filters.shopVerified || filters.condition;

  // Skeleton loader component
  const SearchResultSkeleton = () => (
    <div className="px-4 py-3 flex items-center gap-3 animate-pulse">
      <div className="h-12 w-12 rounded-lg bg-gray-200 dark:bg-gray-700"></div>
      <div className="flex-1 space-y-2">
        <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-3/4"></div>
        <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-1/2"></div>
      </div>
    </div>
  );

  const renderFilterPanel = (isBottomSheet = false) => {
    return (
      <div className={isBottomSheet ? '' : 'border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50'}>
        {!isBottomSheet && (
          <button
            type="button"
            onClick={() => {
              if (isMobileLayout) {
                setShowBottomSheet(true);
                triggerHaptic(50);
              } else {
                setShowFilters(!showFilters);
              }
            }}
            className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          >
            <div className="flex items-center gap-2">
              <FunnelIcon className="text-gray-600 dark:text-gray-400 h-4 w-4" />
              <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">{t('nav.filters', 'Filtres')}</span>
              {hasActiveFilters && (
                <span className="bg-[#0A0A0A] text-white text-xs font-bold px-2 py-0.5 rounded-full">
                  {[
                    filters.category && 1,
                    filters.minPrice && 1,
                    filters.maxPrice && 1,
                    filters.city && 1,
                    filters.shopVerified && 1,
                    filters.condition && 1
                  ].filter(Boolean).length}
                </span>
              )}
            </div>
            <ChevronDownIcon
className={`h-4 w-4 text-gray-500 transition-transform ${showFilters ? 'rotate-180' : ''}`} />
          </button>
        )}

        {(showFilters || isBottomSheet) && (
        <div className="px-4 py-3 space-y-4 border-t border-gray-200 dark:border-gray-700">
          {/* Category FunnelIcon */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">
              {t('nav.category', 'Catégorie')}
            </label>
            <select
              value={filters.category}
              onChange={(e) => handleFilterChange('category', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0A0A0A] focus:border-[#0A0A0A]"
            >
              <option value="">{t('nav.allCategories', 'Toutes les catégories')}</option>
              {categoriesLoading ? (
                <option disabled>{t('common.loading', 'Chargement...')}</option>
              ) : (
                availableCategories.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.title}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Price Range FunnelIcon */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">
              {t('nav.price', 'Prix')}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                placeholder={t('nav.min', 'Min')}
                value={filters.minPrice}
                onChange={(e) => handleFilterChange('minPrice', e.target.value)}
                className="flex-1 px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0A0A0A] focus:border-[#0A0A0A]"
                min="0"
              />
              <span className="text-gray-500">-</span>
              <input
                type="number"
                placeholder={t('nav.max', 'Max')}
                value={filters.maxPrice}
                onChange={(e) => handleFilterChange('maxPrice', e.target.value)}
                className="flex-1 px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0A0A0A] focus:border-[#0A0A0A]"
                min="0"
              />
            </div>
          </div>

          {/* City FunnelIcon */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">
              <MapPinIcon className="inline mr-1 h-3 w-3" />
              {t('settings.city', 'Ville')}
            </label>
            <select
              value={filters.city}
              onChange={(e) => handleFilterChange('city', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0A0A0A] focus:border-[#0A0A0A]"
            >
              <option value="">{t('nav.allCities', 'Toutes les villes')}</option>
              {filterCityOptions.map((cityName) => (
                <option key={cityName} value={cityName}>
                  {cityName}
                </option>
              ))}
            </select>
          </div>

          {/* Condition FunnelIcon */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">
              {t('nav.condition', 'État')}
            </label>
            <select
              value={filters.condition}
              onChange={(e) => handleFilterChange('condition', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0A0A0A] focus:border-[#0A0A0A]"
            >
              <option value="">{t('nav.allConditions', 'Tous les états')}</option>
              <option value="new">{t('nav.newCondition', 'Neuf')}</option>
              <option value="used">{t('nav.usedCondition', 'Occasion')}</option>
            </select>
          </div>

          {/* Shop Verification FunnelIcon */}
          <div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.shopVerified}
                onChange={(e) => handleFilterChange('shopVerified', e.target.checked)}
                className="w-4 h-4 text-[#0A0A0A] border-gray-300 rounded focus:ring-[#0A0A0A]"
              />
              <span className="text-sm text-gray-700 dark:text-gray-300">
                {t('nav.verifiedShopsOnly', 'Boutiques vérifiées uniquement')}
              </span>
            </label>
          </div>

          {/* Clear Filters Button */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="w-full px-3 py-2 text-sm font-semibold text-neutral-800 hover:text-red-700 dark:text-neutral-600 dark:hover:text-neutral-400 border border-neutral-300 dark:border-red-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-red-900/20 transition-colors"
            >
              {t('nav.clearFilters', 'Effacer les filtres')}
            </button>
          )}
        </div>
        )}
      </div>
    );
  };

  // Handle suggestion click
  const handleSuggestionClick = (query) => {
    setSearchQuery(query);
    setShowResults(true);

    // Track analytics for popular search click
    api.post('/search/analytics', {
      query: query,
      action: 'click'
    }).catch(() => {
      // ignore errors
    });
  };

  // Render search suggestions when input is empty
  const renderSearchSuggestions = () => {
    const recentSearches = searchHistory.slice(0, 5);
    const hasRecentSearches = recentSearches.length > 0;
    const topCategories = populatedCategoryGroups(categoryGroups).slice(0, 4).map(group => ({ value: group.id, title: group.label }));

    return (
      <div className="max-h-[400px] overflow-auto">
        {/* Recent Searches - Quick Access (Last 5) */}
        {user && hasRecentSearches && (
          <div className="border-b border-gray-100 dark:border-gray-700">
            <div className="px-4 py-2.5 bg-neutral-100 dark:bg-neutral-900/20">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ClockIcon className="text-[#0A0A0A] h-3.5 w-3.5" />
                  <span className="text-xs font-bold text-neutral-800 dark:text-neutral-300 uppercase tracking-wide">
                    {t('nav.recentSearches', 'Recherches récentes')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleOpenHistoryPanel}
                  className="text-[10px] font-semibold text-[#0A0A0A] hover:underline"
                >
                  {t('nav.viewAll', 'Voir tout')}
                </button>
              </div>
            </div>
            <div className="p-2 flex flex-wrap gap-2">
              {recentSearches.map((entry) => (
                <button
                  key={entry._id}
                  type="button"
                  onClick={() => handleSuggestionClick(entry.query)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gray-100 dark:bg-gray-800 text-sm text-gray-700 dark:text-gray-300 hover:bg-neutral-100 dark:hover:bg-neutral-900/40 hover:text-neutral-800 dark:hover:text-neutral-300 transition-colors"
                >
                  <ClockIcon className="text-gray-400 h-3 w-3" />
                  <span className="truncate max-w-[120px]">{entry.query}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Category Suggestions */}
        {topCategories.length > 0 && (
          <div className="border-b border-gray-100 dark:border-gray-700">
            <div className="px-4 py-2.5 bg-neutral-100 dark:bg-neutral-900/20">
              <div className="flex items-center gap-2">
                <TagIcon className="text-[#0A0A0A] h-3.5 w-3.5" />
                <span className="text-xs font-bold text-neutral-800 dark:text-neutral-300 uppercase tracking-wide">
                  {t('nav.categories', 'Catégories')}
                </span>
              </div>
            </div>
            <div className="p-2 grid grid-cols-2 gap-2">
              {topCategories.map((category) => (
                <button
                  key={category._id || category.value || category.title}
                  type="button"
                  onClick={() => {
                    setShowResults(false);
                    navigate(`/categories/${encodeURIComponent(category.value || category.title)}`);
                  }}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-[#0A0A0A]/40 hover:bg-[rgba(10,10,10,0.06)] transition-all text-left group"
                >
                  <div className="p-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-900/40 group-hover:bg-neutral-200 dark:group-hover:bg-neutral-800/40 transition-colors">
                    <TagIcon className="text-[#0A0A0A] h-3.5 w-3.5" />
                  </div>
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300 truncate">
                    {category.title}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Shop Suggestions (Verified Shops) — removed to avoid duplication with search results shops section */}
      </div>
    );
  };

  // Load more results (lazy loading)
  const loadMoreResults = useCallback((type) => {
    const currentLimit = resultsLimit[type] || 0;
    const allResults = searchResults[type] || [];
    const newLimit = Math.min(currentLimit + 5, allResults.length);

    setResultsLimit(prev => ({ ...prev, [type]: newLimit }));
    setDisplayedResults(prev => ({
      ...prev,
      [type]: allResults.slice(0, newLimit)
    }));
    triggerHaptic(50);
  }, [resultsLimit, searchResults]);

  const renderDesktopSearchResults = () => {
    const { products = [], shops = [], categories = [], totals = {} } = displayedResults || searchResults || {};
    const allProducts = searchResults?.products || [];
    const allShops = searchResults?.shops || [];
    const allCategories = searchResults?.categories || [];
    const hasMoreProducts = allProducts.length > products.length;
    const hasMoreShops = allShops.length > shops.length;
    const hasMoreCategories = allCategories.length > categories.length;
    const hasResults = (products?.length || 0) > 0 || (shops?.length || 0) > 0 || (categories?.length || 0) > 0;
    const totalCount = totals?.total || 0;

    // Show suggestions when search is empty
    if (!searchQuery.trim() && !isHistoryPanelOpen) {
      return renderSearchSuggestions();
    }

    return (
      <>
        {/* Loading State */}
        {searching && (
          <div className="py-2">
            {[1, 2, 3].map((i) => (
              <SearchResultSkeleton key={i} />
            ))}
          </div>
        )}

        {/* Error State */}
        {!searching && searchError && (
          <div className="px-4 py-3 flex items-center space-x-3 text-neutral-700 text-sm">
            <ExclamationCircleIcon className="h-4 w-4" />
            {searchError}
          </div>
        )}

        {/* Empty State — never a dead end: suggestions + popular searches */}
        {!searching && !searchError && !hasResults && searchQuery.trim() && (
          <div className="px-4 py-4">
            <p className="text-sm text-gray-500">{t('nav.noResultsFor', 'Aucun résultat pour')} « {searchQuery} »</p>
            <p className="text-xs mt-1 text-gray-400">{t('nav.tryOtherKeywords', "Essayez avec d'autres mots-clés")}</p>

            <div className="mt-4">
              <div className="flex items-center gap-1.5 mb-2">
                <SparklesIcon className="h-4 w-4 text-[#e85d00]" aria-hidden="true" />
                <span className="text-sm font-bold text-gray-800">{t('nav.suggestionsForYou', 'Suggestions pour vous')}</span>
              </div>
              {suggestionsLoading ? (
                <p className="py-3 text-xs text-gray-400" aria-live="polite">Chargement des suggestions…</p>
              ) : searchSuggestions.length > 0 ? (
                <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4">
                  {searchSuggestions.map((product) => (
                    <button
                      key={product._id}
                      type="button"
                      onClick={() => handleSelectResult(product)}
                      className="w-32 shrink-0 text-left rounded-xl border border-gray-200 bg-white overflow-hidden active:scale-95 transition"
                    >
                      <img
                        src={product.image || "/api/placeholder/60/60"}
                        alt={product.title || 'Suggestion'}
                        className="h-24 w-full object-cover bg-gray-100"
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.src = "/api/placeholder/60/60";
                        }}
                      />
                      <div className="p-2">
                        <p className="text-xs font-semibold text-gray-900 line-clamp-2 leading-snug">{product.title}</p>
                        {product.price ? (
                          <p className="text-xs font-bold text-[#e85d00] mt-0.5">{formatCurrency(product.price)}</p>
                        ) : null}
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}

              {popularSearchTerms.length > 0 && (
                <div className="mt-3">
                  <p className="text-[11px] uppercase tracking-wide font-black text-gray-400 mb-1.5">
                    {t('search.popularSearches', 'Recherches populaires')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {popularSearchTerms.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => setSearchQuery(term)}
                        className="px-2.5 py-1 rounded-full bg-gray-100 text-xs font-semibold text-gray-700 hover:bg-gray-200 transition"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Results */}
        {!searching && !searchError && hasResults && (
          <div className="max-h-96 overflow-auto scrollbar-thin scrollbar-thumb-gray-300 dark:scrollbar-thumb-gray-700">
            {/* Products Section */}
            {products.length > 0 && (
              <div className="border-b border-gray-200 dark:border-gray-700">
                <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800/50 border-b border-gray-200 dark:border-gray-700">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                      {t('nav.products', 'Produits')} ({(totals?.products || 0) > products.length ? `${products.length} ${t('nav.of', 'sur')} ${totals.products}` : products.length})
                    </span>
                  </div>
                </div>
                {products.map((product) => (
                  <button
                    key={product._id}
                    type="button"
                    onClick={() => handleSelectResult(product)}
                    className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 border-b border-gray-100 dark:border-gray-700 last:border-b-0 transition-colors"
                  >
                    <img
                      src={product.image || product.shopLogo || "/api/placeholder/60/60"}
                      alt={product.title}
                      className="h-12 w-12 rounded-lg object-cover border border-gray-200 dark:border-gray-600 flex-shrink-0"
                      onError={(e) => {
                        e.target.src = "/api/placeholder/60/60";
                      }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-gray-900 dark:text-white text-sm block truncate">
                        {highlightText(product.title, searchQuery)}
                      </div>
                      {product.description ? (
                        <p className="mt-0.5 truncate text-[11px] text-gray-500 dark:text-gray-400">
                          {highlightText(product.description, searchQuery)}
                        </p>
                      ) : null}
                      <div className="text-gray-500 text-xs flex items-center gap-2 mt-1 flex-wrap">
                        {product.price && (
                          <span className="font-semibold text-neutral-900 dark:text-neutral-300">
                            {formatCurrency(product.price)}
                            {product.discount > 0 && (
                              <span className="ml-1 text-neutral-800 dark:text-neutral-400">
                                (-{product.discount}%)
                              </span>
                            )}
                          </span>
                        )}
                        {product.rating > 0 && (
                          <span className="flex items-center gap-1">
                            <StarIcon className="fill-neutral-400 text-neutral-300 h-3 w-3" />
                            <span>{product.rating.toFixed(1)}</span>
                            {product.ratingCount > 0 && (
                              <span className="text-gray-400">({product.ratingCount})</span>
                            )}
                          </span>
                        )}
                        {product.condition && (
                          <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                            product.condition === 'new'
                              ? 'bg-neutral-100 text-neutral-700 dark:bg-neutral-900/40 dark:text-neutral-400'
                              : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400'
                          }`}>
                            {product.condition === 'new' ? t('nav.newCondition', 'Neuf') : t('nav.usedCondition', 'Occasion')}
                          </span>
                        )}
                        {product.shopName && (
                          <span className="flex items-center gap-1 truncate">
                            {product.shopName}
                            <VerifiedBadge verified={Boolean(product.shopVerified)} showLabel={false} />
                          </span>
                        )}
                        {product.category && (
                          <span className="truncate">{product.category}</span>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
                {hasMoreProducts && (
                  <button
                    type="button"
                    onClick={() => loadMoreResults('products')}
                    className="w-full px-4 py-2 text-sm font-medium text-[#0A0A0A] hover:bg-[rgba(10,10,10,0.06)] border-t border-gray-200 dark:border-gray-700 transition-colors"
                  >
                    {t('nav.viewMoreProducts', 'Voir plus de produits')} ({allProducts.length - products.length} {t('nav.remaining', 'restant')}{allProducts.length - products.length > 1 ? 's' : ''})
                  </button>
                )}
              </div>
            )}

            {/* Shops Section */}
            {shops.length > 0 && (
              <div className="border-b border-gray-200 dark:border-gray-700">
                <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800/50 border-b border-gray-200 dark:border-gray-700">
                  <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    {t('nav.shops', 'Boutiques')} ({(totals?.shops || 0) > shops.length ? `${shops.length} ${t('nav.of', 'sur')} ${totals?.shops || 0}` : shops.length})
                  </span>
                </div>
                {shops.map((shop) => (
                  <button
                    key={shop._id}
                    type="button"
                    onClick={() => handleSelectResult(shop)}
                    className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 border-b border-gray-100 dark:border-gray-700 last:border-b-0 transition-colors"
                  >
                    <img
                      src={shop.image || shop.shopLogo || "/api/placeholder/60/60"}
                      alt={shop.title}
                      className="h-12 w-12 rounded-lg object-cover border border-gray-200 dark:border-gray-600 flex-shrink-0"
                      onError={(e) => {
                        e.target.src = "/api/placeholder/60/60";
                      }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-gray-900 dark:text-white text-sm block truncate">
                        {highlightText(shop.title, searchQuery)}
                      </div>
                      <div className="text-gray-500 text-xs flex items-center gap-2 mt-1 flex-wrap">
                        <span className="flex items-center gap-1">
                          <CubeIcon className="h-3 w-3" />
                          <span>{shop.productCount || 0} {t('nav.product', 'produit')}{shop.productCount !== 1 ? 's' : ''}</span>
                        </span>
                        {shop.shopAddress && (
                          <span className="truncate">{shop.shopAddress}</span>
                        )}
                        <VerifiedBadge verified={Boolean(shop.shopVerified)} showLabel={false} />
                      </div>
                    </div>
                  </button>
                ))}
                {hasMoreShops && (
                  <button
                    type="button"
                    onClick={() => loadMoreResults('shops')}
                    className="w-full px-4 py-2 text-sm font-medium text-[#0A0A0A] hover:bg-[rgba(10,10,10,0.06)] border-t border-gray-200 dark:border-gray-700 transition-colors"
                  >
                    {t('nav.viewMoreShops', 'Voir plus de boutiques')} ({allShops.length - shops.length} {t('nav.remaining', 'restant')}{allShops.length - shops.length > 1 ? 's' : ''})
                  </button>
                )}
              </div>
            )}

            {/* Categories Section */}
            {categories.length > 0 && (
              <div>
                <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800/50 border-b border-gray-200 dark:border-gray-700">
                  <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    {t('nav.categories', 'Catégories')} ({categories.length})
                  </span>
                </div>
                {categories.map((category) => (
                  <button
                    key={category._id}
                    type="button"
                    onClick={() => handleCategorySelect(category)}
                    className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 border-b border-gray-100 dark:border-gray-700 last:border-b-0 transition-colors"
                  >
                    <div className="h-12 w-12 rounded-lg bg-neutral-100 dark:bg-neutral-900/40 flex items-center justify-center flex-shrink-0">
                      <TagIcon className="text-neutral-900 dark:text-neutral-400 h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-gray-900 dark:text-white text-sm">
                        {highlightText(category.title, searchQuery)}
                      </div>
                      <div className="text-gray-500 text-xs mt-1">
                        {t('nav.viewAllProductsInCategory', 'Voir tous les produits de cette catégorie')}
                      </div>
                    </div>
                  </button>
                ))}
                {hasMoreCategories && (
                  <button
                    type="button"
                    onClick={() => loadMoreResults('categories')}
                    className="w-full px-4 py-2 text-sm font-medium text-[#0A0A0A] hover:bg-[rgba(10,10,10,0.06)] border-t border-gray-200 dark:border-gray-700 transition-colors"
                  >
                    {t('nav.viewMoreCategories', 'Voir plus de catégories')} ({allCategories.length - categories.length} {t('nav.remaining', 'restant')}{allCategories.length - categories.length > 1 ? 's' : ''})
                  </button>
                )}
              </div>
            )}

            {/* People Also Searched For */}
            {relatedSearches.length > 0 && (
              <div className="border-t border-gray-100 dark:border-gray-700 bg-neutral-100 dark:bg-gray-800/50">
                <div className="px-4 py-2.5">
                  <div className="flex items-center gap-2 mb-2">
                    <UsersIcon className="text-gray-500 dark:text-gray-400 h-3.5 w-3.5" />
                    <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                      {t('nav.peopleAlsoSearch', 'Les gens recherchent aussi')}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {relatedSearches.map((term, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSuggestionClick(term)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-300 hover:border-[#0A0A0A]/40 hover:text-[#0A0A0A] hover:bg-[rgba(10,10,10,0.06)] transition-all"
                      >
                        <MagnifyingGlassIcon className="text-gray-400 h-2.5 w-2.5" />
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* View All Link – redirect to Products page with current search and show results */}
            {searchQuery.trim() && totalCount > 0 && (
              <div className="px-4 py-3 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-center sticky bottom-0">
                <Link
                  to={`/search?q=${encodeURIComponent(searchQuery.trim())}`}
                  className="font-semibold text-neutral-900 dark:text-neutral-300 hover:text-neutral-500 dark:hover:text-neutral-300 inline-flex items-center gap-2"
                  onClick={() => {
                    setIsHistoryPanelOpen(false);
                    setShowResults(false);
                    setIsSearchFullScreen(false);
                  }}
                >
                  {t('nav.viewAllResults', 'Voir tous les résultats')} ({totalCount})
                  <ChevronDownIcon className="rotate-[-90deg] h-4 w-4" />
                </Link>
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  const renderMobileSearchResults = () => {
    const { products = [], shops = [], categories = [], totals = {} } = displayedResults || searchResults || {};
    const allProducts = searchResults?.products || [];
    const allShops = searchResults?.shops || [];
    const allCategories = searchResults?.categories || [];
    const hasMoreProducts = allProducts.length > products.length;
    const hasMoreShops = allShops.length > shops.length;
    const hasMoreCategories = allCategories.length > categories.length;
    const hasResults = (products?.length || 0) > 0 || (shops?.length || 0) > 0 || (categories?.length || 0) > 0;
    const totalCount = totals?.total || 0;

    // Show suggestions when search is empty
    if (!searchQuery.trim() && !isHistoryPanelOpen) {
      return renderSearchSuggestions();
    }

    return (
      <>
        {/* FunnelIcon Panel */}
        {searchQuery.trim() && !isMobileLayout && renderFilterPanel()}
        {searchQuery.trim() && isMobileLayout && (
          <button
            type="button"
            onClick={() => {
              setShowBottomSheet(true);
              triggerHaptic(50);
            }}
            className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border-b border-gray-200 dark:border-gray-700"
          >
            <div className="flex items-center gap-2">
              <FunnelIcon className="text-gray-600 dark:text-gray-400 h-4 w-4" />
              <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">{t('nav.filters', 'Filtres')}</span>
              {hasActiveFilters && (
                <span className="px-2 py-0.5 bg-[#0A0A0A] text-white text-xs font-bold rounded-full">
                  {Object.values(filters).filter(Boolean).length}
                </span>
              )}
            </div>
            <ChevronDownIcon className="text-gray-500 dark:text-gray-400 h-4 w-4" />
          </button>
        )}

        {/* Loading State */}
        {searching && (
          <div className="py-2">
            {[1, 2, 3].map((i) => (
              <SearchResultSkeleton key={i} />
            ))}
          </div>
        )}

        {/* Error State */}
        {!searching && searchError && (
          <div className="px-4 py-3 flex items-center space-x-3 text-neutral-700 text-sm">
            <ExclamationCircleIcon className="h-4 w-4" />
            {searchError}
          </div>
        )}

        {/* Empty State — never a dead end: suggestions + popular searches */}
        {!searching && !searchError && !hasResults && searchQuery.trim() && (
          <div className="px-4 py-4">
            <p className="text-sm text-gray-500">{t('nav.noResultsFor', 'Aucun résultat pour')} « {searchQuery} »</p>
            <p className="text-xs mt-1 text-gray-400">{t('nav.tryOtherKeywords', "Essayez avec d'autres mots-clés")}</p>

            <div className="mt-4">
              <div className="flex items-center gap-1.5 mb-2">
                <SparklesIcon className="h-4 w-4 text-[#e85d00]" aria-hidden="true" />
                <span className="text-sm font-bold text-gray-800">{t('nav.suggestionsForYou', 'Suggestions pour vous')}</span>
              </div>
              {suggestionsLoading ? (
                <p className="py-3 text-xs text-gray-400" aria-live="polite">Chargement des suggestions…</p>
              ) : searchSuggestions.length > 0 ? (
                <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4">
                  {searchSuggestions.map((product) => (
                    <button
                      key={product._id}
                      type="button"
                      onClick={() => handleSelectResult(product)}
                      className="w-32 shrink-0 text-left rounded-xl border border-gray-200 bg-white overflow-hidden active:scale-95 transition"
                    >
                      <img
                        src={product.image || "/api/placeholder/60/60"}
                        alt={product.title || 'Suggestion'}
                        className="h-24 w-full object-cover bg-gray-100"
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.src = "/api/placeholder/60/60";
                        }}
                      />
                      <div className="p-2">
                        <p className="text-xs font-semibold text-gray-900 line-clamp-2 leading-snug">{product.title}</p>
                        {product.price ? (
                          <p className="text-xs font-bold text-[#e85d00] mt-0.5">{formatCurrency(product.price)}</p>
                        ) : null}
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}

              {popularSearchTerms.length > 0 && (
                <div className="mt-3">
                  <p className="text-[11px] uppercase tracking-wide font-black text-gray-400 mb-1.5">
                    {t('search.popularSearches', 'Recherches populaires')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {popularSearchTerms.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => setSearchQuery(term)}
                        className="px-2.5 py-1 rounded-full bg-gray-100 text-xs font-semibold text-gray-700 hover:bg-gray-200 transition"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Results */}
        {!searching && !searchError && hasResults && (
          <div className="max-h-80 overflow-auto scrollbar-thin scrollbar-thumb-gray-300 dark:scrollbar-thumb-gray-700">
            {/* Products Section */}
            {products.length > 0 && (
              <div className="border-b border-gray-200 dark:border-gray-700">
                <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800/50 border-b border-gray-200 dark:border-gray-700">
                  <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    {t('nav.products', 'Produits')} ({totals.products > products.length ? `${products.length} ${t('nav.of', 'sur')} ${totals.products}` : products.length})
                  </span>
                </div>
                {products.map((product) => {
                  const thumbnail = product.image || product.shopLogo || "/api/placeholder/60/60";
                  return (
                    <button
                      key={product._id}
                      type="button"
                      onClick={() => handleSelectResult(product)}
                      className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 transition-colors border-b border-gray-100 dark:border-gray-700 last:border-b-0"
                    >
                      <img
                        src={thumbnail}
                        alt={product.title || 'Résultat de recherche'}
                        className="w-14 h-14 rounded-xl object-cover border border-gray-200 dark:border-gray-600 flex-shrink-0"
                        onError={(event) => {
                          event.currentTarget.src = "/api/placeholder/60/60";
                        }}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-gray-900 dark:text-white text-sm truncate">
                          {highlightText(product.title, searchQuery)}
                        </p>
                        {product.description ? (
                          <p className="mt-0.5 truncate text-[11px] text-gray-500 dark:text-gray-400">
                            {highlightText(product.description, searchQuery)}
                          </p>
                        ) : null}
                        <div className="text-xs text-gray-500 flex items-center gap-2 mt-1 flex-wrap">
                          {product.price && (
                            <span className="font-semibold text-neutral-900 dark:text-neutral-300">
                              {formatCurrency(product.price)}
                              {product.discount > 0 && (
                                <span className="ml-1 text-neutral-800 dark:text-neutral-400">
                                  (-{product.discount}%)
                                </span>
                              )}
                            </span>
                          )}
                          {product.rating > 0 && (
                            <span className="flex items-center gap-1">
                              <StarIcon className="fill-neutral-400 text-neutral-300 h-3 w-3" />
                              <span>{product.rating.toFixed(1)}</span>
                              {product.ratingCount > 0 && (
                                <span className="text-gray-400">({product.ratingCount})</span>
                              )}
                            </span>
                          )}
                          {product.condition && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                              product.condition === 'new'
                                ? 'bg-neutral-100 text-neutral-700 dark:bg-neutral-900/40 dark:text-neutral-400'
                                : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400'
                            }`}>
                              {product.condition === 'new' ? t('nav.newCondition', 'Neuf') : t('nav.usedCondition', 'Occasion')}
                            </span>
                          )}
                          {product.shopName && (
                            <span className="flex items-center gap-1 truncate">
                              {product.shopName}
                              <VerifiedBadge verified={Boolean(product.shopVerified)} showLabel={false} />
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Shops Section */}
            {shops.length > 0 && (
              <div className="border-b border-gray-200 dark:border-gray-700">
                <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800/50 border-b border-gray-200 dark:border-gray-700">
                  <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    {t('nav.shops', 'Boutiques')} ({(totals?.shops || 0) > shops.length ? `${shops.length} ${t('nav.of', 'sur')} ${totals?.shops || 0}` : shops.length})
                  </span>
                </div>
                {shops.map((shop) => {
                  const thumbnail = shop.image || shop.shopLogo || "/api/placeholder/60/60";
                  return (
                    <button
                      key={shop._id}
                      type="button"
                      onClick={() => handleSelectResult(shop)}
                      className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 transition-colors border-b border-gray-100 dark:border-gray-700 last:border-b-0"
                    >
                      <img
                        src={thumbnail}
                        alt={shop.title || 'Boutique'}
                        className="w-14 h-14 rounded-xl object-cover border border-gray-200 dark:border-gray-600 flex-shrink-0"
                        onError={(event) => {
                          event.currentTarget.src = "/api/placeholder/60/60";
                        }}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-gray-900 dark:text-white text-sm truncate">
                          {highlightText(shop.title, searchQuery)}
                        </p>
                        <div className="text-xs text-gray-500 flex items-center gap-2 mt-1 flex-wrap">
                          <span className="flex items-center gap-1">
                            <CubeIcon className="h-3 w-3" />
                            <span>{shop.productCount || 0} {t('nav.product', 'produit')}{shop.productCount !== 1 ? 's' : ''}</span>
                          </span>
                          {shop.shopAddress && (
                            <span className="truncate">{shop.shopAddress}</span>
                          )}
                          <VerifiedBadge verified={Boolean(shop.shopVerified)} showLabel={false} />
                        </div>
                      </div>
                    </button>
                  );
                })}
                {hasMoreProducts && (
                  <button
                    type="button"
                    onClick={() => loadMoreResults('products')}
                    className="w-full px-4 py-2 text-sm font-medium text-[#0A0A0A] hover:bg-[rgba(10,10,10,0.06)] border-t border-gray-200 dark:border-gray-700 transition-colors"
                  >
                    {t('nav.viewMore', 'Voir plus')} ({allProducts.length - products.length} {t('nav.remaining', 'restant')}{allProducts.length - products.length > 1 ? 's' : ''})
                  </button>
                )}
              </div>
            )}

            {/* Categories Section */}
            {categories.length > 0 && (
              <div>
                <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800/50 border-b border-gray-200 dark:border-gray-700">
                  <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    {t('nav.categories', 'Catégories')} ({categories.length})
                  </span>
                </div>
                {categories.map((category) => (
                  <button
                    key={category._id}
                    type="button"
                    onClick={() => handleCategorySelect(category)}
                    className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 transition-colors border-b border-gray-100 dark:border-gray-700 last:border-b-0"
                  >
                    <div className="w-14 h-14 rounded-xl bg-neutral-100 dark:bg-neutral-900/40 flex items-center justify-center flex-shrink-0">
                      <TagIcon className="text-neutral-900 dark:text-neutral-400 h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-gray-900 dark:text-white text-sm">
                        {highlightText(category.title, searchQuery)}
                      </p>
                      <p className="text-xs text-gray-500 mt-1">
                        {t('nav.viewAllProducts', 'Voir tous les produits')}
                      </p>
                    </div>
                  </button>
                ))}
                {hasMoreProducts && (
                  <button
                    type="button"
                    onClick={() => loadMoreResults('products')}
                    className="w-full px-4 py-2 text-sm font-medium text-[#0A0A0A] hover:bg-[rgba(10,10,10,0.06)] border-t border-gray-200 dark:border-gray-700 transition-colors"
                  >
                    {t('nav.viewMore', 'Voir plus')} ({allProducts.length - products.length} {t('nav.remaining', 'restant')}{allProducts.length - products.length > 1 ? 's' : ''})
                  </button>
                )}
              </div>
            )}

            {/* People Also Searched For - Mobile */}
            {relatedSearches.length > 0 && (
              <div className="border-t border-gray-100 dark:border-gray-700 bg-neutral-100 dark:bg-gray-800/50">
                <div className="px-4 py-2.5">
                  <div className="flex items-center gap-2 mb-2">
                    <UsersIcon className="text-gray-500 dark:text-gray-400 h-3.5 w-3.5" />
                    <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                      {t('nav.peopleAlsoSearch', 'Les gens recherchent aussi')}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {relatedSearches.map((term, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSuggestionClick(term)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-300 hover:border-[#0A0A0A]/40 hover:text-[#0A0A0A] hover:bg-[rgba(10,10,10,0.06)] transition-all"
                      >
                        <MagnifyingGlassIcon className="text-gray-400 h-2.5 w-2.5" />
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* View All Link – redirect to Products page with current search and show results */}
            {searchQuery.trim() && totalCount > 0 && (
              <div className="px-4 py-3 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-center sticky bottom-0">
                <Link
                  to={`/search?q=${encodeURIComponent(searchQuery.trim())}`}
                  className="font-semibold text-neutral-900 dark:text-neutral-300 hover:text-neutral-500 dark:hover:text-neutral-300 inline-flex items-center gap-2"
                  onClick={() => {
                    setIsHistoryPanelOpen(false);
                    setShowResults(false);
                    setIsSearchFullScreen(false);
                  }}
                >
                  {t('nav.viewAllResults', 'Voir tous les résultats')} ({totalCount})
                  <ChevronDownIcon className="rotate-[-90deg] h-4 w-4" />
                </Link>
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  // Helper function to render a history entry
  const renderHistoryEntry = (entry, index = 0) => {
    const typeLabel = entry.metadata?.type === 'shop'
      ? t('nav.shop', 'Boutique')
      : entry.metadata?.type === 'category'
        ? t('nav.category', 'Catégorie')
        : t('nav.productCapitalized', 'Produit');
    const typeIcon = entry.metadata?.type === 'shop' ? (
      <BuildingStorefrontIcon className="text-neutral-500 h-3.5 w-3.5" />
    ) : entry.metadata?.type === 'category' ? (
      <TagIcon className="text-neutral-500 h-3.5 w-3.5" />
    ) : (
      <CubeIcon className="text-neutral-500 h-3.5 w-3.5" />
    );
    const typeBgColor = entry.metadata?.type === 'shop'
      ? 'bg-neutral-100 dark:bg-neutral-900/40'
      : entry.metadata?.type === 'category'
        ? 'bg-neutral-100 dark:bg-neutral-900/40'
        : 'bg-neutral-100 dark:bg-neutral-900/40';

    return (
      <div
        key={entry._id}
        role="button"
        tabIndex={0}
        onClick={() => handleHistoryEntryNavigate(entry)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            handleHistoryEntryNavigate(entry);
          }
        }}
        className={`group flex items-center gap-3 p-2.5 rounded-xl bg-white dark:bg-gray-800 border transition-all duration-200 cursor-pointer ${
          entry.isPinned
            ? 'border-neutral-300 dark:border-neutral-600/50 bg-neutral-50/50 dark:bg-neutral-900/10'
            : 'border-gray-100 dark:border-gray-700 hover:border-neutral-300 dark:hover:border-neutral-600'
        } hover:shadow-md hover:shadow-neutral-100 dark:hover:shadow-neutral-900/20`}
      >
        {/* MapPinIcon indicator */}
        {entry.isPinned && (
          <div className="flex-shrink-0">
            <MapPinIcon className="text-neutral-700 fill-neutral-700 h-3.5 w-3.5" />
          </div>
        )}

        {/* Icon */}
        <div className={`p-2 rounded-lg ${typeBgColor} flex-shrink-0`}>
          {typeIcon}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm text-gray-900 dark:text-white truncate group-hover:text-neutral-900 dark:group-hover:text-neutral-300 transition-colors">
            {highlightText(entry.query, historySearchQuery)}
          </p>
          <div className="flex items-center gap-2 mt-0.5">
            <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-medium ${
              entry.metadata?.type === 'shop'
                ? 'bg-neutral-100 text-neutral-800 dark:bg-neutral-900/40 dark:text-neutral-300'
                : entry.metadata?.type === 'category'
                  ? 'bg-neutral-100 text-neutral-800 dark:bg-neutral-900/40 dark:text-neutral-300'
                  : 'bg-neutral-100 text-neutral-800 dark:bg-neutral-900/40 dark:text-neutral-300'
            }`}>
              {typeLabel}
            </span>
            <span className="text-[10px] text-gray-400 dark:text-gray-500">
              {formatRelativeTime(entry.createdAt, t)}
            </span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              handleTogglePin(entry._id);
            }}
            className={`p-1.5 rounded-lg transition-colors ${
              entry.isPinned
                ? 'text-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900/40'
                : 'text-gray-400 hover:text-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-900/20'
            }`}
            title={entry.isPinned ? t('nav.unpin', 'Désépingler') : t('nav.pin', 'Épingler')}
          >
            {entry.isPinned ? <MapPinIcon className="h-3.5 w-3.5" /> : <MapPinIcon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              handleHistoryEntryNavigate(entry);
            }}
            className="p-1.5 text-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-900/40 rounded-lg transition-colors"
            title={t('nav.search', 'Rechercher')}
          >
            <MagnifyingGlassIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              handleDeleteHistoryEntry(entry._id);
            }}
            className="p-1.5 text-gray-400 hover:text-neutral-700 hover:bg-neutral-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
            title={t('nav.delete', 'Supprimer')}
          >
            <TrashIcon className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Arrow indicator */}
        <ChevronRightIcon className="text-gray-300 dark:text-gray-600 group-hover:text-neutral-300 transition-colors flex-shrink-0 h-3.5 w-3.5" />
      </div>
    );
  };

  const renderHistoryResults = () => {
    const hasHistory = searchHistory.length > 0;
    const hasGroupedHistory = showHistoryGrouped && (
      groupedHistory.pinned.length > 0 ||
      groupedHistory.today.length > 0 ||
      groupedHistory.yesterday.length > 0 ||
      groupedHistory.thisWeek.length > 0 ||
      groupedHistory.older.length > 0
    );

    return (
      <div className="text-sm text-gray-900 dark:text-white">
        {/* Modern Gradient Header */}
        <div className="bg-neutral-600 px-4 py-3 rounded-t-2xl">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-white/20 rounded-lg">
                <ClockIcon className="text-white h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">{t('nav.history', 'Historique')}</h3>
                <p className="text-[10px] text-neutral-100">
                  {hasHistory ? `${searchHistory.length} ${t('nav.searchItem', 'recherche')}${searchHistory.length > 1 ? 's' : ''}` : t('nav.noSearchHistory', 'Aucune recherche')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {hasHistory && (
                <>
                  <button
                    type="button"
                    onClick={() => handleExportHistory('json')}
                    className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                    title={t('nav.exportJson', 'Exporter (JSON)')}
                  >
                    <ArrowDownTrayIcon className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHistoryGrouped(!showHistoryGrouped)}
                    className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                    title={showHistoryGrouped ? t('nav.simpleView', 'Vue simple') : t('nav.groupedView', 'Vue groupée')}
                  >
                    <CalendarIcon className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label={t('nav.closeHistory', "Fermer l'historique")}
                onClick={handleCloseHistoryPanel}
                className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
              >
                <XMarkIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* MagnifyingGlassIcon within history */}
          {hasHistory && (
            <div className="relative">
              <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-white/60 h-3.5 w-3.5" />
              <input
                type="text"
                value={historySearchQuery}
                onChange={(e) => {
                  setHistorySearchQuery(e.target.value);
                  // Debounce search
                  setTimeout(() => fetchSearchHistory(), 300);
                }}
                placeholder={t('nav.searchHistoryPlaceholder', "Rechercher dans l'historique...")}
                className="w-full pl-9 pr-3 py-2 bg-white/20 border border-white/30 rounded-lg text-white placeholder:text-white/60 text-sm focus:outline-none focus:ring-2 focus:ring-white/50 focus:bg-white/30"
              />
              {historySearchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setHistorySearchQuery('');
                    fetchSearchHistory();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-white/60 hover:text-white"
                >
                  <XMarkIcon className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* History Content */}
        <div className="p-3 bg-gray-50 dark:bg-gray-900/50 rounded-b-2xl">
          {historyLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((item) => (
                <div key={item} className="flex items-center gap-3 p-3 rounded-xl bg-white dark:bg-gray-800 animate-pulse">
                  <div className="h-8 w-8 rounded-lg bg-gray-200 dark:bg-gray-700" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-3/4" />
                    <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : hasHistory ? (
            <div className="space-y-4 max-h-96 overflow-auto scrollbar-thin scrollbar-thumb-gray-300 dark:scrollbar-thumb-gray-700">
              {showHistoryGrouped && hasGroupedHistory ? (
                <>
                  {/* Pinned Section */}
                  {groupedHistory.pinned.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-2 px-1">
                        <div className="flex items-center gap-2">
                          <MapPinIcon className="text-neutral-700 fill-neutral-700 h-3 w-3" />
                          <span className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                            Épinglées ({groupedHistory.pinned.length})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleClearHistory('all')}
                          className="text-[10px] text-neutral-800 hover:text-red-700 dark:text-neutral-600"
                        >
                          Effacer
                        </button>
                      </div>
                      <div className="space-y-2">
                        {groupedHistory.pinned.map((entry, idx) => renderHistoryEntry(entry, idx))}
                      </div>
                    </div>
                  )}

                  {/* Today Section */}
                  {groupedHistory.today.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-2 px-1">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                          Aujourd'hui ({groupedHistory.today.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => handleClearHistory('today')}
                          className="text-[10px] text-neutral-800 hover:text-red-700 dark:text-neutral-600"
                        >
                          Effacer
                        </button>
                      </div>
                      <div className="space-y-2">
                        {groupedHistory.today.map((entry, idx) => renderHistoryEntry(entry, idx))}
                      </div>
                    </div>
                  )}

                  {/* Yesterday Section */}
                  {groupedHistory.yesterday.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-2 px-1">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                          Hier ({groupedHistory.yesterday.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => handleClearHistory('yesterday')}
                          className="text-[10px] text-neutral-800 hover:text-red-700 dark:text-neutral-600"
                        >
                          Effacer
                        </button>
                      </div>
                      <div className="space-y-2">
                        {groupedHistory.yesterday.map((entry, idx) => renderHistoryEntry(entry, idx))}
                      </div>
                    </div>
                  )}

                  {/* This Week Section */}
                  {groupedHistory.thisWeek.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-2 px-1">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                          Cette semaine ({groupedHistory.thisWeek.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => handleClearHistory('week')}
                          className="text-[10px] text-neutral-800 hover:text-red-700 dark:text-neutral-600"
                        >
                          Effacer
                        </button>
                      </div>
                      <div className="space-y-2">
                        {groupedHistory.thisWeek.map((entry, idx) => renderHistoryEntry(entry, idx))}
                      </div>
                    </div>
                  )}

                  {/* Older Section */}
                  {groupedHistory.older.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-2 px-1">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                          PlusIcon ancien ({groupedHistory.older.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => handleClearHistory('month')}
                          className="text-[10px] text-neutral-800 hover:text-red-700 dark:text-neutral-600"
                        >
                          Effacer
                        </button>
                      </div>
                      <div className="space-y-2">
                        {groupedHistory.older.map((entry, idx) => renderHistoryEntry(entry, idx))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                // Simple list view (not grouped)
                <div className="space-y-2">
                  {searchHistory.map((entry, idx) => renderHistoryEntry(entry, idx))}
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-8">
              <div className="inline-flex p-3 rounded-full bg-gray-100 dark:bg-gray-800 mb-3">
                <ClockIcon className="text-gray-400 h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {historySearchQuery ? t('nav.noResults', 'Aucun résultat') : t('nav.noHistory', 'Aucun historique')}
              </p>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                {historySearchQuery
                  ? t('nav.tryOtherKeywords', "Essayez avec d'autres mots-clés")
                  : t('nav.recentSearchesHint', 'Vos recherches récentes apparaîtront ici')}
              </p>
            </div>
          )}

          {/* Actions Footer */}
          {hasHistory && (
            <div className="mt-4 pt-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExportHistory('csv')}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-400 hover:text-neutral-900 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900/20 rounded-lg transition-colors"
                >
                  <ArrowDownTrayIcon className="h-3 w-3" />
                  {t('nav.exportCsv', 'Exporter CSV')}
                </button>
                <button
                  type="button"
                  onClick={() => handleExportHistory('json')}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-400 hover:text-neutral-900 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900/20 rounded-lg transition-colors"
                >
                  <ArrowDownTrayIcon className="h-3 w-3" />
                  Exporter JSON
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleClearHistory('all')}
                className="px-3 py-1.5 text-xs font-semibold text-neutral-800 hover:text-red-700 dark:text-neutral-600 dark:hover:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
              >
                Tout effacer
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Chargement des boutiques avec gestion d'erreur
  useEffect(() => {
    let cancelled = false;

    const loadShops = async () => {
      setShopsLoading(true);
      setShopsError("");

      try {
        const { data } = await api.get('/shops', {
          params: {
            verified: 'true',
            limit: 16,
            withViews: 'false',
            withRatings: 'false',
            withProductCounts: 'false'
          },
          silentGlobalError: true
        });
        if (!cancelled) {
          setShops(Array.isArray(data) ? data : []);
        }
      } catch (error) {
        if (!cancelled) {
          setShopsError("Impossible de charger les boutiques. Vérifiez votre connexion.");
          setShops([]);
        }
      } finally {
        if (!cancelled) {
          setShopsLoading(false);
        }
      }
    };

    const timer = window.setTimeout(loadShops, 1400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const quickSearchEmpty = !searching
    && !searchError
    && Boolean(searchQuery.trim())
    && !(searchResults?.products?.length || searchResults?.shops?.length || searchResults?.categories?.length);

  useEffect(() => {
    if (!quickSearchEmpty) return;
    const term = searchQuery.trim();
    if (lastSuggestionsQueryRef.current === term) return;
    lastSuggestionsQueryRef.current = term;
    let active = true;
    setSuggestionsLoading(true);
    loadSearchSuggestions({ limit: 8 })
      .then((result) => {
        if (!active) return;
        setSearchSuggestions(result.products.slice(0, 6));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSuggestionsLoading(false);
      });
    api
      .get('/search/popular', { params: { limit: 6 } })
      .then(({ data }) => {
        if (!active) return;
        const terms = Array.isArray(data)
          ? data
              .map((item) => (typeof item === 'string' ? item : item?.query || item?.term))
              .filter(Boolean)
              .slice(0, 6)
          : [];
        setPopularSearchTerms(terms);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [quickSearchEmpty, searchQuery]);

  // Render quick action buttons (from backend quick-filters; click navigates to path)
  const handleQuickFilterClick = (template) => {
    if (template.path) {
      navigate(template.path);
      setIsSearchFullScreen(false);
      setShowResults(false);
      triggerHaptic('light');
    } else {
      handleApplyTemplate(template);
    }
  };
  const renderQuickActions = () => (
    <div className="grid grid-cols-2 gap-2 mb-4">
      {searchTemplates.map((template) => {
        const Icon = template.icon || BoltIcon;
        return (
          <button
            key={template.id}
            type="button"
            onClick={() => handleQuickFilterClick(template)}
            className="flex items-center gap-2 px-4 py-3 bg-neutral-100 dark:bg-neutral-900/20 border border-neutral-200 dark:border-neutral-800 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-900/30 transition-all group"
          >
            <Icon className="text-neutral-900 dark:text-neutral-300 group-hover:scale-110 transition-transform h-[18px] w-[18px]" />
            <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">{template.label}</span>
          </button>
        );
      })}
    </div>
  );

  // Render saved searches
  const renderSavedSearches = () => {
    if (savedSearches.length === 0) return null;
    return (
      <div className="mb-4">
        <div className="flex items-center justify-between mb-2 px-1">
          <div className="flex items-center gap-2">
            <BookmarkSquareIcon className="text-neutral-900 dark:text-neutral-300 h-3.5 w-3.5" />
            <span className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
              Recherches sauvegardées
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {savedSearches.map((saved) => (
            <div
              key={saved.id}
              className="group flex items-center gap-2 px-3 py-2 bg-neutral-100 dark:bg-neutral-900/20 border border-neutral-200 dark:border-neutral-800 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900/40 transition-colors"
            >
              <button
                type="button"
                onClick={() => {
                  setSearchQuery(saved.query);
                  setFilters(prev => ({ ...prev, ...saved.filters }));
                  triggerHaptic(50);
                }}
                className="flex-1 text-left text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                {saved.query}
              </button>
              <button
                type="button"
                onClick={() => handleDeleteSavedSearch(saved.id)}
                className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-neutral-700 hover:text-red-700"
              >
                <XMarkIcon className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  };

  useEffect(() => {
    const openSearch = (event) => {
      setSearchOrigin(originVariables(event.detail?.rect,{width:window.innerWidth,height:window.innerHeight}));
      setIsSearchFullScreen(true);
      setShowResults(true);
    };
    window.addEventListener('hdmarket:open-search', openSearch);
    return () => window.removeEventListener('hdmarket:open-search', openSearch);
  }, []);

  return (
    <>
      {/* Full-screen search overlay for mobile */}
      {isSearchFullScreen && isMobileLayout && (
        <div
          ref={searchOverlayRef}
          className="hd-search-flow hd-origin-search hd-commerce-shell fixed inset-0 z-[100]"
          style={{ ...searchOrigin, paddingTop: 'env(safe-area-inset-top)' }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className="h-full flex flex-col">
            {/* Header */}
            <div className="hd-search-panel flex items-center gap-3 border-x-0 border-t-0 px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  setIsSearchFullScreen(false);
                  setShowResults(false);
                  setIsHistoryPanelOpen(false);
                  if (searchInputRef.current) searchInputRef.current.blur();
                  triggerHaptic(50);
                }}
                className="hd-soft-button -ml-2 p-2 text-gray-500"
              >
                <ArrowDownIcon className="h-5 w-5" />
              </button>
              <div className="flex-1 relative">
                <MagnifyingGlassIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-[#e85d00] h-[18px] w-[18px]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('nav.search', 'Rechercher')}
                  className={`hd-global-search w-full rounded-full py-3 pl-11 ${voiceSearchEnabled || imageSearchEnabled ? 'pr-36' : 'pr-10'} text-sm transition-all placeholder:text-gray-400`}
                  onKeyDown={handleSearchKeyDown}
                  autoFocus
                />
                <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1">
                  {imageSearchEnabled ? (
                    <button
                      type="button"
                      onClick={() => {
                        setImageSearchOpen(true);
                        triggerHaptic(30);
                      }}
                      aria-label={t('search.imageSearch', 'Recherche par image')}
                      title={t('search.imageSearch', 'Recherche par image')}
                      className="grid h-9 w-9 place-items-center rounded-full bg-orange-50 text-[#e85d00] hover:bg-orange-100"
                    >
                      <CameraIcon className="h-[18px] w-[18px]" />
                    </button>
                  ) : null}
                  {voiceSearchEnabled ? <VoiceSearchButton onResult={handleVoiceResult} className="bg-orange-50" /> : null}
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        triggerHaptic(50);
                      }}
                      className="rounded-full p-1 text-gray-400 hover:text-gray-700"
                    >
                      <XMarkIcon className="h-[18px] w-[18px]" />
                    </button>
                  )}
                </div>
              </div>
              {searchQuery.trim() ? (
                <div className="flex shrink-0 items-center gap-2">
                  {user ? (
                    <button
                      type="button"
                      onClick={() => handleSaveSearch(searchQuery, filters)}
                      className="grid h-11 w-11 place-items-center rounded-xl border border-neutral-200 bg-white text-[#e85d00] shadow-sm active:scale-95"
                      title={t('nav.saveSearch', 'Sauvegarder la recherche')}
                    >
                      <CheckIcon className="h-[18px] w-[18px]" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={openFullSearch}
                    className="grid h-11 w-11 place-items-center rounded-xl bg-black text-white shadow-sm active:scale-95"
                    title={t('nav.viewAllResults', 'Voir tous les résultats')}
                  >
                    <MagnifyingGlassIcon className="h-[18px] w-[18px]" />
                  </button>
                </div>
              ) : null}
            </div>

            {/* Quick Actions & Saved Searches & MagnifyingGlassIcon Suggestions */}
            <div className="flex-1 overflow-y-auto">
              {!searchQuery.trim() && (
                <>
                  <div className="px-4 py-3">
                    {renderQuickActions()}
                    {renderSavedSearches()}
                  </div>
                  {renderSearchSuggestions()}
                </>
              )}
              {showResults && (
                <div className="mt-4 px-4">
                  {isHistoryPanelOpen ? renderHistoryResults() : renderMobileSearchResults()}
                </div>
              )}
            </div>

            {/* Bottom Sheet for Filters on Mobile */}
            {showBottomSheet && (
              <div className="hd-search-panel fixed inset-x-0 bottom-0 z-[101] max-h-[80vh] overflow-y-auto rounded-t-[30px] border-x-0 border-b-0">
                <div className="sticky top-0 flex items-center justify-between border-b border-gray-200 bg-gray-50/95 px-4 py-3">
                  <h3 className="font-bold text-lg text-gray-900 dark:text-white">{t('nav.filters', 'Filtres')}</h3>
                  <button
                    type="button"
                    onClick={() => {
                      setShowBottomSheet(false);
                      triggerHaptic(50);
                    }}
                    className="hd-soft-button p-2 text-gray-500"
                  >
                    <XMarkIcon className="h-5 w-5" />
                  </button>
                </div>
                <div className="p-4">
                  {renderFilterPanel(true)}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 🎯 NAVBAR PRINCIPALE - Proposal A: Two-Tier Layout */}
      <nav
        ref={navigationRef}
        aria-label={t('nav.mainNavigation', 'Navigation principale')}
        className={`hd-main-nav fixed top-0 left-0 right-0 z-50 shadow-sm transition-transform duration-200 ${(isProductDetailRoute || isShopProfileRoute || isProductVideosRoute) && compactNavigation ? '-translate-y-full' : 'translate-y-0'}`}
        data-compact={compactNavigation}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        {/* Top Bar: Logo, MagnifyingGlassIcon, Actions */}
        <div className="mx-auto px-4 sm:px-6 lg:px-8 max-w-[1400px] 2xl:max-w-[1600px]">
          <div className="hd-native-top-row flex items-center justify-between h-16 gap-4 lg:gap-6">

            {/* === LOGO HDMarket === */}
            <Link
              to="/"
              onClick={handleHomeLogoClick}
              className="flex min-h-11 min-w-0 shrink-0 items-center group active:scale-95 transition-transform"
              aria-label={mobileBrandText}
            >
              {displayedBrandLogo && failedBrandLogo !== displayedBrandLogo ? (
                <img
                  key={displayedBrandLogo}
                  src={displayedBrandLogo}
                  alt={mobileBrandText}
                  onError={() => setFailedBrandLogo(displayedBrandLogo)}
                  className={isMobileBrand
                    ? "h-14 w-14 object-contain"
                    : "h-[62px] w-auto max-w-[200px] object-contain transition-transform duration-300 group-hover:scale-105"}
                />
              ) : (
                <span
                  className="inline-flex max-w-[136px] items-center truncate text-[27px] font-black leading-none tracking-normal text-[#e85d00] drop-shadow-sm md:max-w-[200px]"
                  title={mobileBrandText}
                >
                  {mobileBrandText}
                </span>
              )}
            </Link>

            <div className="hidden shrink-0 lg:block">
              {!isMobileLayout && <CountrySelector />}
            </div>

            {/* === SEARCH BAR (Centered in Top Bar) === */}
            <div className={pageSearch ? "hidden" : "hd-search-flow hidden lg:flex flex-1 min-w-0 max-w-3xl mx-4"}>
              <div className="relative w-full">
                <MagnifyingGlassIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-[#e85d00] h-5 w-5" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('nav.searchPlaceholderFull', 'Rechercher produits, boutiques, catégories...')}
                  className="hd-global-search w-full rounded-full py-3.5 pl-12 pr-44 text-sm font-semibold transition-all duration-200 placeholder:font-medium placeholder:text-gray-500"
                  onFocus={() => {
                    setShowResults(true);
                    if (isMobileLayout) setIsSearchFullScreen(true);
                    if (user && searchHistory.length === 0) fetchSearchHistory();
                  }}
                  onKeyDown={handleSearchKeyDown}
                  onBlur={() => setTimeout(() => setShowResults(false), 250)}
                />
                <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
                  {imageSearchEnabled ? (
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => setImageSearchOpen(true)}
                      className="grid h-8 w-8 place-items-center rounded-full bg-orange-50 text-[#e85d00] hover:bg-orange-100"
                      aria-label={t('search.imageSearch', 'Recherche par image')}
                      title={t('search.imageSearch', 'Recherche par image')}
                    >
                      <CameraIcon className="h-4 w-4" />
                    </button>
                  ) : null}
                  {voiceSearchEnabled ? <VoiceSearchButton onResult={handleVoiceResult} className="bg-orange-50" /> : null}
                  {searchQuery ? (
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => setSearchQuery('')}
                      className="grid h-8 w-8 place-items-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-950"
                      aria-label={t('search.clearQuery', 'Effacer la recherche')}
                    >
                      <XMarkIcon className="h-4 w-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={handleOpenHistoryPanel}
                    className="grid h-8 w-8 place-items-center rounded-full bg-orange-50 text-[#e85d00] hover:bg-orange-100"
                    aria-label={t('nav.history', 'Historique')}
                    title={t('nav.history', 'Historique')}
                  >
                    <ClockIcon className="h-4 w-4" />
                  </button>
                </div>
                {showResults && (
                  <div className="hd-search-panel absolute left-0 right-0 top-14 z-50 max-h-[min(70vh,620px)] w-full overflow-auto rounded-2xl scrollbar-thin scrollbar-thumb-orange-200">
                    {isHistoryPanelOpen ? renderHistoryResults() : renderDesktopSearchResults()}
                  </div>
                )}
              </div>
            </div>

            {/* === ACTIONS UTILISATEUR (Desktop) - Icons Only === */}
            <div className="hidden md:flex items-center gap-2">
              {/* Action Icons */}
              {user && (
                <>
                  <button
                    type="button"
                    onClick={toggleNotifications}
                    aria-expanded={notificationsOpen || onNotificationsRoute}
                    className="relative flex items-center justify-center w-10 h-10 rounded-full bg-gray-100 text-gray-500 hover:bg-orange-100 transition-all duration-200"
                    aria-label={notificationsOpen || onNotificationsRoute ? t('nav.closeNotifications', 'Fermer les notifications') : t('nav.notifications', 'Notifications')}
                  >
                    {notificationsOpen || onNotificationsRoute ? <XMarkIcon className="h-[18px] w-[18px]" /> : <BellIcon className="h-[18px] w-[18px]" />}
                    {commentAlerts > 0 && (
                      <span className="absolute -top-1 -right-1 bg-[#e85d00] text-white text-xs font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                        {commentAlerts > 99 ? '99+' : commentAlerts}
                      </span>
                    )}
                  </button>
                  {chatEnabled && (
                    <Link
                      to="/orders/messages"
                      className="relative flex items-center justify-center w-10 h-10 rounded-full bg-gray-100 text-gray-500 hover:bg-orange-100 transition-all duration-200"
                      aria-label={t('nav.messages', 'Messages')}
                    >
                      <ChatBubbleLeftRightIcon className="h-[18px] w-[18px]" />
                      {hasUnreadOrderMessages && (
                          <span className="absolute -top-1 -right-1 bg-[#e85d00] text-white text-xs font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center animate-pulse">
                          {unreadOrderMessagesBadge}
                        </span>
                      )}
                    </Link>
                  )}
                  <Link
                    to="/favorites"
                    className="relative flex items-center justify-center w-10 h-10 rounded-full bg-gray-100 text-gray-500 hover:bg-orange-100 transition-all duration-200"
                    aria-label={t('nav.favorites', 'Favoris')}
                  >
                    <HeartIcon className="h-[18px] w-[18px]" />
                    {favoritesCount > 0 && (
                      <span className="absolute -top-1 -right-1 bg-neutral-500 text-white text-xs font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                        {favoritesCount > 99 ? '99+' : favoritesCount}
                      </span>
                    )}
                  </Link>
                  <Link
                    to="/cart"
                    onClick={toggleCart}
                    aria-expanded={cartActive}
                    className="relative flex items-center justify-center w-10 h-10 rounded-full bg-gray-100 text-gray-500 hover:bg-orange-100 transition-all duration-200"
                    aria-label={cartLabel}
                  >
                    <CartIcon className="h-[18px] w-[18px]" />
                    {!cartActive && cartCount > 0 && (
                        <span className="absolute -top-1 -right-1 bg-[#e85d00] text-white text-xs font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                        {cartCount > 99 ? '99+' : cartCount}
                      </span>
                    )}
                  </Link>
                </>
              )}

              {/* Compte utilisateur */}
              {!user ? (
                <div className="flex items-center gap-2">
                  <NavLink to="/guest/track" className="hidden px-2 py-2 text-sm font-semibold text-orange-800 xl:block">
                    Suivre ma commande
                  </NavLink>
                  <NavLink
                    to="/login"
                    className="px-3 py-2 rounded-full border border-[#0A0A0A] text-[#0A0A0A] font-medium hover:bg-[rgba(10,10,10,0.06)] tap-feedback transition-all duration-200"
                  >
                    {t('nav.login', 'Connexion')}
                  </NavLink>
                  <NavLink
                    to="/register"
                    className="px-3 py-2 rounded-xl bg-black text-white font-medium hover:bg-neutral-700 shadow-sm hover:shadow-sm transition-all duration-200"
                  >
                    {t('nav.register', 'Inscription')}
                  </NavLink>
                </div>
              ) : (
                <div className="relative group">
                  <button className="hd-soft-button flex items-center gap-2 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#e85d00]/30 focus:ring-offset-2">
                    {resolveUserProfileImage(user) ? (
                      <img
                        src={resolveUserProfileImage(user)}
                        alt={user.name || t('nav.user', 'Utilisateur')}
                        className="h-8 w-8 rounded-full object-cover ring-1 ring-black/5 dark:ring-white/10"
                      />
                    ) : (
                      <div className="w-8 h-8 bg-neutral-700 rounded-full flex items-center justify-center shadow-inner">
                        <span className="text-white font-semibold text-sm">
                          {user.name?.charAt(0)?.toUpperCase() || 'U'}
                        </span>
                      </div>
                    )}
                    <span className="font-medium text-gray-700 dark:text-gray-200 max-w-24 truncate hidden lg:block">
                      {user.name || t('nav.myAccount', 'Mon compte')}
                    </span>
                    <ChevronDownIcon className="text-gray-500 hidden lg:block transition-transform group-hover:rotate-180 duration-200 h-4 w-4" />
                  </button>

                  {/* Dropdown panel: professional layout with sections */}
                  <div className="hd-menu-panel absolute right-0 mt-2 flex max-h-[min(28rem,calc(100vh-5rem))] w-72 flex-col overflow-hidden rounded-2xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50">
                    {/* UserIcon header (fixed at top) */}
                    <div className="flex-shrink-0 border-b border-gray-200 bg-gray-50 p-4">
                      <div className="flex items-center gap-3">
                        {resolveUserProfileImage(user) ? (
                          <img
                            src={resolveUserProfileImage(user)}
                            alt={user.name || t('nav.user', 'Utilisateur')}
                            className="h-12 w-12 rounded-xl object-cover ring-1 ring-black/5 dark:ring-white/10 flex-shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-neutral-600 flex items-center justify-center text-white font-bold text-lg shadow-md flex-shrink-0">
                            {user.name?.charAt(0)?.toUpperCase() || 'U'}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-gray-900 dark:text-white truncate">
                            {user.name || t('nav.user', 'Utilisateur')}
                          </p>
                          <AccountVerifiedBadge user={user} />
                    <AccountVerifiedBadge user={user} />
                          <p className="text-sm text-gray-500 dark:text-gray-400 truncate">{user.email}</p>
                        </div>
                      </div>
                    </div>

                    {/* Scrollable content: mode switch + sections */}
                    <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-gutter:stable]">
                    {/* Account mode switch (courier) */}
                    {platformDeliveryEnabled && canUseCourierMode && (
                      <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700/80 bg-gray-50/50 dark:bg-gray-800/30">
                        <p className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">
                          {t('nav.accountMode', 'Mode du compte')}
                        </p>
                        <div className="flex rounded-xl bg-gray-200/80 dark:bg-gray-700/50 p-1 gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (typeof window !== 'undefined') {
                                window.localStorage.setItem('hdmarket:courier-view-mode', 'normal');
                              }
                              if (isCourierRoute) navigate('/');
                            }}
                            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-all ${
                              !isCourierRoute
                                ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                            }`}
                          >
                            <UserIcon className="h-4 w-4" />
                            {t('nav.normalAccount', 'Normal')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (typeof window !== 'undefined') {
                                window.localStorage.setItem('hdmarket:courier-view-mode', 'courier');
                              }
                              if (!isCourierRoute) navigate('/delivery/dashboard');
                            }}
                            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-all ${
                              isCourierRoute
                                ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                            }`}
                          >
                            <TruckIcon className="h-4 w-4" />
                            {t('nav.courierMode', 'Mode livreur')}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Section: Mon compte */}
                    <div className="py-2">
                      <p className="px-4 py-1.5 text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">
                        Mon compte
                      </p>
                      <div className="px-2 space-y-0.5">
                        <Link
                          to="/profile"
                          className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors"
                        >
                          <UserIcon className="text-gray-500 dark:text-gray-400 shrink-0 h-[18px] w-[18px]" />
                          <span className="text-sm font-medium">{t('nav.myProfile', 'Mon profil')}</span>
                        </Link>
                        <Link
                          to="/settings/preferences"
                          className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors"
                        >
                          <Cog6ToothIcon className="text-gray-500 dark:text-gray-400 shrink-0 h-[18px] w-[18px]" />
                          <span className="text-sm font-medium">{t('nav.preferences', 'Préférences')}</span>
                        </Link>
                        <Link
                          to="/seller"
                          className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors"
                        >
                          <CubeIcon className="text-gray-500 dark:text-gray-400 shrink-0 h-[18px] w-[18px]" />
                          <span className="text-sm font-medium">Espace vendeur</span>
                        </Link>
                        <Link
                          to="/orders"
                          className="relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors"
                        >
                          <ClipboardDocumentListIcon className="text-gray-500 dark:text-gray-400 shrink-0 h-[18px] w-[18px]" />
                          <span className="text-sm font-medium">{t('nav.myOrders', 'Mes commandes')}</span>
                          {hasActiveOrders && (
                            <span className="ml-auto bg-neutral-800 text-white text-xs font-bold px-2 py-0.5 rounded-full min-w-[22px] text-center">
                              {activeOrdersBadge}
                            </span>
                          )}
                        </Link>
                        <Link
                          to="/my-quotations"
                          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700/60"
                        >
                          <DocumentTextIcon className="shrink-0 text-gray-500 dark:text-gray-400 h-[18px] w-[18px]" />
                          <span className="text-sm font-medium">Mes prix à débattre</span>
                        </Link>
                        <Link
                          to="/seller/orders"
                          className="relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors"
                        >
                          <CubeIcon className="text-gray-500 dark:text-gray-400 shrink-0 h-[18px] w-[18px]" />
                          <span className="text-sm font-medium">{t('nav.customerOrders', 'Commandes clients')}</span>
                          {hasSellerOrders && (
                            <span className="ml-auto bg-neutral-800 text-white text-xs font-bold px-2 py-0.5 rounded-full min-w-[22px] text-center">
                              {sellerOrdersBadge}
                            </span>
                          )}
                        </Link>
                      </div>
                    </div>

                    {/* Section: Administration (visible for admin/capabilities) */}
                    {(canAccessBackOffice || canManageProducts || canManageDelivery || canManageChatTemplates || isAdminLike || canReadFeedback || canVerifyPayments || canManageComplaints || canManageBoosts) && (
                      <div className="py-2 border-t border-gray-100 dark:border-gray-700/80">
                        <p className="px-4 py-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                          <ShieldCheckIcon className="h-3 w-3" />
                          Administration
                        </p>
                        <div className="px-2 space-y-0.5 bg-amber-50/30 dark:bg-amber-900/10 rounded-xl mx-2 py-1">
                          {isAdminLike && (
                            <Link
                              to="/admin"
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-800 dark:text-gray-100 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors font-medium"
                            >
                              <ChartBarIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm">Tableau de bord</span>
                            </Link>
                          )}
                          {(canAccessBackOffice || canManageProducts) && (
                            <Link
                              to="/admin/products"
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <CubeIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.products', 'Produits')}</span>
                            </Link>
                          )}
                          {platformDeliveryEnabled && (canAccessBackOffice || canManageDelivery) && (
                            <>
                              <Link
                                to="/admin/delivery-guys"
                                className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                              >
                                <TruckIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                                <span className="text-sm font-medium">{t('nav.deliveryGuys', 'Livreurs')}</span>
                              </Link>
                              <Link
                                to="/admin/delivery-requests"
                                className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                              >
                                <ClipboardDocumentListIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                                <span className="text-sm font-medium">{t('nav.deliveryRequests', 'Demandes livraison')}</span>
                              </Link>
                            </>
                          )}
                          {platformDeliveryEnabled && canUseCourierMode && (
                            <Link
                              to="/delivery/dashboard"
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <TruckIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.courierMode', 'Mode livreur')}</span>
                            </Link>
                          )}
                          {(isAdminLike || canManageChatTemplates) && (
                            <Link
                              to="/admin/chat-templates"
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <ChatBubbleLeftRightIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.chatTemplates', 'Chat templates')}</span>
                            </Link>
                          )}
                          {isAdminLike && (
                            <Link
                              to="/admin/settings"
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <AdjustmentsHorizontalIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.appSettings', 'App Cog6ToothIcon')}</span>
                            </Link>
                          )}
                          {(isAdminLike || canReadFeedback) && (
                            <Link
                              to="/admin/feedback"
                              className="relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <ChatBubbleLeftRightIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.feedback', 'Avis amélioration')}</span>
                              {unreadFeedback > 0 && (
                                <span className="ml-auto bg-amber-600 text-white text-xs font-bold px-2 py-0.5 rounded-full min-w-[22px] text-center">
                                  {unreadFeedback > 99 ? '99+' : unreadFeedback}
                                </span>
                              )}
                            </Link>
                          )}
                          {(isAdminLike || canVerifyPayments) && (
                            <Link
                              to="/admin/payment-verification"
                              className="relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <CheckCircleIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.verifyPayments', 'Vérifier paiements')}</span>
                              {waitingPayments > 0 && (
                                <span className="ml-auto flex items-center justify-center min-w-[22px] h-6 px-2 bg-amber-600 text-white text-xs font-bold rounded-full animate-pulse">
                                  {waitingPayments > 99 ? '99+' : waitingPayments}
                                </span>
                              )}
                            </Link>
                          )}
                          {(canAccessBackOffice || canManageComplaints) && (
                            <Link
                              to="/admin/complaints"
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <ExclamationCircleIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.handleComplaints', 'Traiter les réclamations')}</span>
                            </Link>
                          )}
                          {!isAdminLike && canManageBoosts && (
                            <Link
                              to="/admin/product-boosts"
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <SparklesIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.productBoosts', 'Boost produits')}</span>
                            </Link>
                          )}
                          {isAdminLike && (
                            <Link
                              to="/admin/payment-verification?panel=verifiers"
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <UsersIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.paymentVerifiers', 'Vérificateurs paiements')}</span>
                            </Link>
                          )}
                          {isAdminLike && (
                            <Link
                              to="/admin/product-boosts"
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <SparklesIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.productBoosts', 'Boost produits')}</span>
                            </Link>
                          )}
                          {isAdminLike && (
                            <Link
                              to="/admin/reports"
                              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 transition-colors"
                            >
                              <DocumentTextIcon className="text-amber-600 dark:text-amber-400 shrink-0 h-[18px] w-[18px]" />
                              <span className="text-sm font-medium">{t('nav.reports', 'Rapports')}</span>
                            </Link>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Section: Raccourcis (stats, favoris, panier) */}
                    <div className="py-2 border-t border-gray-100 dark:border-gray-700/80">
                      <p className="px-4 py-1.5 text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">
                        Raccourcis
                      </p>
                      <div className="px-2 space-y-0.5">
                        <Link
                          to="/stats"
                          className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors"
                        >
                          <ChartBarIcon className="text-gray-500 dark:text-gray-400 shrink-0 h-[18px] w-[18px]" />
                          <span className="text-sm font-medium">{t('nav.statistics', 'Statistiques')}</span>
                        </Link>
                        <Link
                          to="/favorites"
                          className="relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors"
                        >
                          <HeartIcon className="text-gray-500 dark:text-gray-400 shrink-0 h-[18px] w-[18px]" />
                          <span className="text-sm font-medium">{t('nav.favorites', 'Favoris')}</span>
                          {favoritesCount > 0 && (
                            <span className="ml-auto bg-neutral-500 text-white text-xs font-bold px-2 py-0.5 rounded-full min-w-[22px] text-center">
                              {favoritesCount}
                            </span>
                          )}
                        </Link>
                        <Link
                          to="/cart"
                          onClick={toggleCart}
                          aria-expanded={cartActive}
                          className="relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors"
                        >
                          <CartIcon className="text-gray-500 dark:text-gray-400 shrink-0 h-[18px] w-[18px]" />
                          <span className={cartActive ? "sr-only" : "text-sm font-medium"}>{cartLabel}</span>
                          {!cartActive && cartCount > 0 && (
                            <span className="ml-auto bg-neutral-800 text-white text-xs font-bold px-2 py-0.5 rounded-full min-w-[22px] text-center">
                              {cartCount}
                            </span>
                          )}
                        </Link>
                      </div>
                    </div>

                    </div>

                    {/* Logout (fixed at bottom) */}
                    <div className="flex-shrink-0 p-2 border-t border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50">
                      <button
                        onClick={logout}
                        className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 w-full text-left transition-colors font-medium text-sm"
                      >
                        <ArrowLeftOnRectangleIcon className="shrink-0 h-[18px] w-[18px]" />
                        <span>{t('nav.logout', 'Déconnexion')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* === CLUSTER MOBILE: Pays, Notifications, Bars3Icon === */}
            <div className="flex items-center gap-1.5 lg:hidden">
              {isMobileLayout && <CountrySelector compact />}
              {user && (
                <button
                  type="button"
                  onClick={toggleNotifications}
                  className="relative flex items-center justify-center w-10 h-10 rounded-full bg-gray-100 text-gray-500 hover:bg-orange-100 transition-all duration-200 active:scale-95"
                  aria-label={notificationsOpen || onNotificationsRoute ? t('nav.closeNotifications', 'Fermer les notifications') : t('nav.notifications', 'Notifications')}
                  aria-expanded={notificationsOpen || onNotificationsRoute}
                >
                  {notificationsOpen || onNotificationsRoute ? <XMarkIcon className="h-[18px] w-[18px]" /> : <BellIcon className="h-[18px] w-[18px]" />}
                  {commentAlerts > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 bg-[#e85d00] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center shadow-sm">
                      {commentAlerts > 99 ? '99+' : commentAlerts}
                    </span>
                  )}
                </button>
              )}
              <button
                onClick={(event) => {
                  if(!isMenuOpen)setMenuOrigin(originFor(motionRect(event.currentTarget)));
                  setIsMenuOpen((open) => !open);
                  setBottomBarExpanded(false);
                  setShowQuickActions(null);
                }}
                className={`flex items-center justify-center w-10 h-10 rounded-xl transition-all duration-300 active:scale-95 ${
                  isMenuOpen
                    ? 'bg-neutral-100 dark:bg-neutral-900/40 text-neutral-900 dark:text-neutral-300 shadow-md'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
                aria-label={isMenuOpen ? t('nav.closeMenu', 'Fermer le menu') : t('nav.openMenu', 'Ouvrir le menu')}
              >
                {isMenuOpen ? <XMarkIcon strokeWidth={2.5} className="h-5 w-5" /> : <Bars3Icon strokeWidth={2} className="h-5 w-5" />}
              </button>
            </div>
          </div>

          {/* === SEARCH BAR MOBILE (Row 2) === */}
          <div className={`hd-native-search-row ${pageSearch ? 'hidden' : isShopProfileRoute ? 'hidden items-center gap-1 pb-3 sm:flex lg:hidden' : home ? 'hidden items-center gap-1 pb-3 md:flex lg:hidden' : 'flex items-center gap-1 pb-3 lg:hidden'}`}>
            <button
              type="button"
              onClick={(event) => {
                setSearchOrigin(originFor(motionRect(event.currentTarget)));
                setIsSearchFullScreen(true);
                setShowResults(true);
                setTimeout(() => searchInputRef.current?.focus?.(), 60);
                triggerHaptic('light');
              }}
              className="hd-mobile-search-pill flex min-h-[48px] min-w-0 flex-1 items-center gap-2 rounded-full px-3.5 py-2.5 text-left text-sm font-medium text-gray-500"
              aria-label={t('nav.search', 'Rechercher')}
            >
              <MagnifyingGlassIcon className="h-4 w-4 shrink-0 text-[#e85d00]" />
              <span className="min-w-0 flex-1 truncate">{t('nav.searchMobile', `Rechercher sur ${mobileBrandText}`)}</span>
            </button>
            <SearchMediaControls />
          </div>
        </div>

        {/* === SECONDARY NAVIGATION BAR (Proposal A) === */}
        <div className="hd-secondary-nav hidden lg:block">
          <div className="mx-auto px-4 sm:px-6 lg:px-8 max-w-[1400px] 2xl:max-w-[1600px]">
            <div className="flex items-center gap-1 h-12">
              {/* Accueil */}
              <NavLink
                to="/"
                className={({ isActive }) =>
                  `rounded-full px-4 py-2 text-white font-semibold text-sm transition-all duration-200 ${
                    isActive ? 'bg-white/20' : 'hover:bg-white/10'
                  }`
                }
              >
                {t('nav.home', 'Accueil')}
              </NavLink>

              {/* Catégories with Mega Bars3Icon */}
              <div className="relative">
                <button
                  onMouseEnter={handleCategoryMenuOpen}
                  onMouseLeave={handleCategoryMenuDelayedClose}
                  className="flex items-center gap-1 rounded-full px-4 py-2 text-white font-semibold text-sm transition-all duration-200 hover:bg-white/10"
                >
                  {t('nav.categories', 'Catégories')}
                  <ChevronDownIcon
className={`h-4 w-4 transition-transform duration-200 ${isCategoryMenuOpen ? "rotate-180" : ""}`} />
                </button>

                {/* MEGA MENU CATÉGORIES — rail of univers + live subcategory panel */}
                {isCategoryMenuOpen && (() => {
                  const activeGroup =
                    categoryGroups.find((group) => group.id === activeCategoryGroupId) || categoryGroups[0];
                  return (
                    <div
                      className="hd-menu-panel glass-fade-in absolute left-0 z-50 mt-0 flex max-h-[440px] w-[760px] overflow-hidden rounded-2xl"
                      onMouseEnter={handleCategoryMenuOpen}
                      onMouseLeave={handleCategoryMenuDelayedClose}
                    >
                      {categoryGroups.length === 0 ? (
                        <div className="p-6 text-sm font-semibold text-gray-500">Chargement des catégories…</div>
                      ) : (
                        <>
                          {/* Left rail — the univers, always visible so switching is instant. Scrolls
                              internally so a long category list never stretches the right panel. */}
                          <div className="w-[260px] shrink-0 overflow-y-auto border-r border-gray-100 bg-gray-50/70 py-3 dark:border-gray-700 dark:bg-gray-900/40">
                            <p className="px-4 pb-2 text-[11px] font-black uppercase tracking-wide text-gray-400">
                              Univers
                            </p>
                            <ul>
                              {categoryGroups.map((group) => {
                                const Icon = group.icon;
                                const isActive = group.id === (activeGroup?.id);
                                return (
                                  <li key={group.id}>
                                    <Link
                                      to={`/categories/${group.id}`}
                                      onMouseEnter={() => setActiveCategoryGroupId(group.id)}
                                      onFocus={() => setActiveCategoryGroupId(group.id)}
                                      onClick={() => setIsCategoryMenuOpen(false)}
                                      className={`flex items-center gap-2.5 px-4 py-2.5 text-sm font-bold transition ${
                                        isActive
                                          ? 'bg-white text-[#e85d00] shadow-sm dark:bg-gray-800'
                                          : 'text-gray-700 hover:bg-white/70 dark:text-gray-200 dark:hover:bg-gray-800/60'
                                      }`}
                                    >
                                      <span
                                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                          isActive
                                            ? 'bg-orange-50 text-[#e85d00]'
                                            : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
                                        }`}
                                      >
                                        {Icon && <Icon className="w-4 h-4" />}
                                      </span>
                                      <span className="flex-1 truncate">{group.label}</span>
                                      <ChevronRightIcon
className={`h-3.5 w-3.5 ${isActive ? 'text-[#e85d00]' : 'text-gray-300 dark:text-gray-600'}`} />
                                    </Link>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>

                          {/* Right panel — subcategories of the hovered/active univers. Sits at its
                              natural height (not stretched to match the rail) so a short list
                              doesn't leave a hollow gap above the CTA. */}
                          <div className="flex-1 overflow-y-auto p-5">
                            {activeGroup && (
                              <>
                                <div className="mb-3 flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <h3 className="text-lg font-black text-gray-900 dark:text-white">
                                      {activeGroup.label}
                                    </h3>
                                    {activeGroup.description ? (
                                      <p className="mt-0.5 max-w-md text-xs font-semibold text-gray-500 dark:text-gray-400">
                                        {activeGroup.description}
                                      </p>
                                    ) : null}
                                  </div>
                                  <Link
                                    to={`/categories/${activeGroup.id}`}
                                    onClick={() => setIsCategoryMenuOpen(false)}
                                    className="shrink-0 rounded-full border border-gray-200 px-3 py-1.5 text-xs font-black text-gray-600 transition hover:border-[#e85d00] hover:text-[#e85d00] dark:border-gray-700 dark:text-gray-300"
                                  >
                                    Tout voir
                                  </Link>
                                </div>
                                <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                                  {activeGroup.options.map((option) => (
                                    <Link
                                      key={option.value}
                                      to={`/categories/${option.value}`}
                                      onClick={() => setIsCategoryMenuOpen(false)}
                                      className="truncate rounded-lg px-2 py-1.5 text-sm font-semibold text-gray-600 transition hover:bg-orange-50 hover:text-[#e85d00] dark:text-gray-300 dark:hover:bg-gray-800"
                                    >
                                      {option.label}
                                    </Link>
                                  ))}
                                </div>
                              </>
                            )}
                            <div className="mt-4 border-t border-gray-100 pt-4 dark:border-gray-700">
                              <Link
                                to="/products"
                                className="hd-primary-button inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-black"
                                onClick={() => setIsCategoryMenuOpen(false)}
                              >
                                {t('nav.viewAllCategories', 'Voir toutes les catégories →')}
                              </Link>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Boutiques with Enhanced Dropdown */}
              <div className="relative">
                <button
                  onMouseEnter={handleShopMenuOpen}
                  onMouseLeave={handleShopMenuDelayedClose}
                  className="flex items-center gap-1 rounded-full px-4 py-2 text-white font-semibold text-sm transition-all duration-200 hover:bg-white/10"
                >
                  {t('nav.shops', 'Boutiques')}
                  <ChevronDownIcon
className={`h-4 w-4 transition-transform duration-200 ${isShopMenuOpen ? "rotate-180" : ""}`} />
                </button>

                {/* ENHANCED BOUTIQUES MENU */}
                {isShopMenuOpen && (
                  <div
                    className="hd-menu-panel absolute left-0 z-50 mt-0 w-96 overflow-hidden rounded-2xl"
                    onMouseEnter={handleShopMenuOpen}
                    onMouseLeave={handleShopMenuDelayedClose}
                  >
                    <div className="p-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between gap-3">
                      <div>
                        <h3 className="font-bold text-gray-900 dark:text-white">{t('nav.ourShops', 'Nos Boutiques')}</h3>
                        <p className="text-sm text-gray-500 mt-1">{t('nav.discoverSellers', 'Découvrez nos vendeurs professionnels')}</p>
                      </div>
                      <Link
                        to="/shops/verified"
                        className="text-xs font-semibold text-neutral-900 hover:text-neutral-500"
                        onClick={() => setIsShopMenuOpen(false)}
                      >
                        {t('nav.seeAllArrow', 'Tout voir →')}
                      </Link>
                    </div>

                    <div className="max-h-96 overflow-auto scrollbar-thin scrollbar-thumb-gray-300 dark:scrollbar-thumb-gray-700">
                      {shopsLoading ? (
                        <div className="p-4 flex items-center justify-center">
                          <div className="animate-spin rounded-full h-6 w-6 border-2 border-neutral-600 border-t-transparent"></div>
                        </div>
                      ) : shopsError ? (
                        <div className="p-4 text-center text-neutral-700 text-sm flex items-center justify-center gap-2">
                          <ExclamationCircleIcon className="h-4 w-4" />
                          {shopsError}
                        </div>
                      ) : shops.length === 0 ? (
                        <div className="p-4 text-center text-gray-500 text-sm">
                          {t('nav.noShopYet', 'Aucune boutique enregistrée pour le moment.')}
                        </div>
                      ) : (
                        <div className="p-2">
                          {shops.map((shop) => (
                            <Link
                              key={shop._id}
                              to={buildShopPath(shop)}
                              className="flex items-center gap-3 rounded-xl p-3 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors group"
                              onClick={() => setIsShopMenuOpen(false)}
                            >
                              <img
                                src={shop.shopLogo || "/api/placeholder/60/60"}
                                alt={shop.shopName}
                                className="h-12 w-12 rounded-xl object-cover border border-gray-200 dark:border-gray-600 group-hover:border-neutral-300 transition-colors"
                                onError={(e) => {
                                  e.target.src = "/api/placeholder/60/60";
                                }}
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-gray-900 dark:text-white text-sm block group-hover:text-neutral-900 transition-colors">
                                    {shop.shopName}
                                  </span>
                                  <VerifiedBadge verified={Boolean(shop.shopVerified)} showLabel={false} />
                                </div>
                                <span className="text-xs text-gray-500 block mt-1 truncate">
                                  {shop.shopAddress || t('nav.addressNotProvided', 'Adresse non renseignée')}
                                </span>
                                <span className="text-xs text-neutral-900 font-semibold">
                                  {shop.productCount || 0} {t('nav.listing', 'annonce')}{shop.productCount > 1 ? "s" : ""}
                                </span>
                              </div>
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Parcours d'achat d'abord : Promotions et Nouveautés restent au premier niveau */}
              <NavLink
                to="/top-deals"
                className={({ isActive }) =>
                  `rounded-full px-4 py-2 text-white font-semibold text-sm transition-all duration-200 ${
                    isActive ? 'bg-white/20' : 'hover:bg-white/10'
                  }`
                }
              >
                {t('nav.promotions', 'Promotions')}
              </NavLink>

              <NavLink
                to="/top-new"
                className={({ isActive }) =>
                  `rounded-full px-4 py-2 text-white font-semibold text-sm transition-all duration-200 ${
                    isActive ? 'bg-white/20' : 'hover:bg-white/10'
                  }`
                }
              >
                {t('nav.newArrivals', 'Nouveautés')}
              </NavLink>

              {/* Infos & aide regroupées : ces pages n'ont pas à disputer la place au shopping */}
              <div className="relative">
                <button
                  type="button"
                  onMouseEnter={handleMoreMenuOpen}
                  onMouseLeave={handleMoreMenuDelayedClose}
                  onClick={() => (isMoreMenuOpen ? setIsMoreMenuOpen(false) : handleMoreMenuOpen())}
                  className={`flex items-center gap-1 rounded-full px-4 py-2 text-white font-semibold text-sm transition-all duration-200 ${
                    isMoreMenuOpen ? 'bg-white/20' : 'hover:bg-white/10'
                  }`}
                  aria-expanded={isMoreMenuOpen}
                >
                  {t('nav.more', 'PlusIcon')}
                  <ChevronDownIcon
className={`h-4 w-4 transition-transform duration-200 ${isMoreMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {isMoreMenuOpen && (
                  <div
                    className="hd-menu-panel absolute left-0 z-50 mt-0 w-72 overflow-hidden rounded-2xl"
                    onMouseEnter={handleMoreMenuOpen}
                    onMouseLeave={handleMoreMenuDelayedClose}
                  >
                    <div className="p-2">
                      {[
                        { to: '/plans', label: t('nav.plans', 'Plans & tarifs') },
                        { to: '/avantages', label: t('nav.benefits', 'Pourquoi HDMarket') },
                        { to: '/reclamations', label: t('nav.complaints', 'Réclamations') },
                        { to: '/avis-amelioration', label: t('nav.feedback', 'Avis amélioration') },
                        ...(user && parcelDeliveryEnabled
                          ? [
                              { to: '/parcels/new', label: t('nav.parcels', 'Envoyer un colis') },
                              { to: '/parcels', label: t('nav.myParcels', 'Mes colis') }
                            ]
                          : []),
                        ...(user && user.accountType !== 'shop' && shopConversionEnabled
                          ? [{ to: '/shop-conversion-request', label: t('nav.becomeShop', 'Devenir Boutique') }]
                          : [])
                      ].map((item) => (
                        <Link
                          key={item.to}
                          to={item.to}
                          onClick={() => setIsMoreMenuOpen(false)}
                          className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-orange-50 hover:text-[#e85d00] dark:text-gray-200 dark:hover:bg-gray-800"
                        >
                          {item.label}
                          <ChevronRightIcon className="text-gray-300 dark:text-gray-600 h-3.5 w-3.5" />
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Admin (desktop) */}
              {canAccessBackOffice && (
                <NavLink
                  to="/admin"
                  className={({ isActive }) =>
                    `relative flex items-center gap-1.5 rounded-full px-4 py-2 text-white font-semibold text-sm transition-all duration-200 ${
                      isActive ? 'bg-white/20' : 'hover:bg-white/10'
                    }`
                  }
                >
                  <Cog6ToothIcon className="h-4 w-4" />
                  {isManager ? t('nav.management', 'Gestion') : t('nav.admin', 'Admin')}
                  {adminPendingTotal > 0 && (
                    <span className="ml-1 min-w-[18px] rounded-full bg-white px-1.5 py-0.5 text-center text-[10px] font-bold text-[#e85d00]">
                      {adminPendingTotal > 99 ? '99+' : adminPendingTotal}
                    </span>
                  )}
                </NavLink>
              )}

              {/* Vendre Button */}
              {sellingEnabled && (
                <Link
                  {...sellLink}
                  className="hd-soft-button ml-auto flex items-center gap-2 px-4 py-2 text-sm font-bold"
                >
                  <PlusIcon className="h-4 w-4" />
                  {t('nav.sell', 'Vendre')}
                </Link>
              )}
            </div>
          </div>
        </div>

      </nav>
      {(cartOpen || (notificationsOpen && user)) && (
        <section
          ref={panelRef}
          aria-label={cartOpen ? t('nav.cart', 'Panier') : t('nav.notifications', 'Notifications')}
          className="hd-notification-panel fixed inset-x-0 bottom-0 z-[49] overflow-y-auto overscroll-contain bg-white pb-24 dark:bg-neutral-950 md:pb-0"
        >
          <React.Suspense fallback={<div role="status" className="p-6 text-center text-sm text-neutral-500">{cartOpen ? t('common.loading', 'Chargement…') : t('notifications.title', 'Notifications')}</div>}>
            {cartOpen ? <Cart onClose={() => setCartOpen(false)} /> : <NotificationPage onClose={() => setNotificationsOpen(false)} />}
          </React.Suspense>
        </section>
      )}

      {isMenuOpen && (
        <dialog
          ref={menuDialogRef}
          aria-label={t('nav.menu', 'Menu')}
          onCancel={(event) => {event.preventDefault();dismissMenu();}}
          onClick={(event) => { if (event.target === event.currentTarget) dismissMenu(); }}
          className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none border-0 bg-transparent p-0 backdrop:bg-stone-950/50"
        >
          <div style={menuOrigin || undefined} data-hd-menu-closing={menuClosing || undefined} className="hd-mobile-menu-sheet hd-origin-menu flex h-full w-[min(92vw,390px)] flex-col overflow-hidden bg-stone-50 shadow-xl dark:bg-neutral-950">
            <div className="flex shrink-0 items-center justify-between border-b border-stone-200 px-4 pb-2 pt-[max(8px,env(safe-area-inset-top))] dark:border-neutral-800">
              <h2 className="text-lg font-black text-stone-900 dark:text-white">Menu</h2>
              <button type="button" aria-label="Fermer le menu" onClick={dismissMenu} className="grid h-11 w-11 place-items-center rounded-full text-stone-700 dark:text-white">
                <XMarkIcon className="h-6 w-6" />
              </button>
            </div>
            <div className="hd-mobile-menu-list min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-3 pb-[max(24px,env(safe-area-inset-bottom))]">
              {sellingEnabled && (
                <div className="mb-3 rounded-2xl bg-gradient-to-br from-orange-600 to-orange-800 p-1 text-white">
                  <Link {...sellLink} onClick={closeNavigation} className="flex min-h-20 items-center gap-3 rounded-xl from-[#e85d00] px-3 text-white">
                    <CameraIcon className="h-7 w-7 shrink-0" />
                    <span className="flex-1"><strong className="block">Vendre un article</strong>
                      <span className="text-xs">Ajoutez vos photos et fixez votre prix</span>
                    </span>
                    <ChevronRightIcon className="h-5 w-5" />
                  </Link>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 pb-2 text-sm">
              {/* Actions communes */}
              <NavLink
                to="/favorites"
                onClick={() => setIsMenuOpen(false)}
                className="relative flex min-h-12 items-center justify-center gap-2 px-2 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              >
                <HeartIcon className="h-5 w-5" />
                {t('nav.favorites', 'Favoris')}
                {favoritesCount > 0 && (
                  <span className="ml-auto bg-neutral-500 text-white text-xs font-bold px-2 py-1 rounded-full">
                    {favoritesCount}
                  </span>
                )}
              </NavLink>

              <NavLink
                to="/cart"
                onClick={toggleCart}
                aria-expanded={cartActive}
                className="relative flex min-h-12 items-center justify-center gap-2 px-2 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              >
                <CartIcon className="h-5 w-5" />
                <span className={cartActive ? "sr-only" : undefined}>{cartLabel}</span>
                {!cartActive && cartCount > 0 && (
                  <span className="ml-auto bg-black text-white text-xs font-bold px-2 py-1 rounded-full">
                    {cartCount}
                  </span>
                )}
              </NavLink>

              </div>
              {/* UserIcon avatar / profile card */}
              {user ? (
                <Link
                  to="/profile"
                  onClick={() => setIsMenuOpen(false)}
                  className="mobile-profile-card mb-2 flex items-center gap-3 rounded-2xl border border-[#e2dcd2] bg-white px-4 py-3.5 text-[#231f1b] shadow-sm transition active:scale-[0.99] dark:border-neutral-800 dark:bg-neutral-900 dark:text-white"
                >
                  {resolveUserProfileImage(user) ? (
                    <img
                      src={resolveUserProfileImage(user)}
                      alt={user.name || t('nav.user', 'Utilisateur')}
                      className="h-11 w-11 flex-shrink-0 rounded-full object-cover ring-2 ring-[#fff2e6]"
                    />
                  ) : (
                    <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-[#fff2e6] text-lg font-black text-[#e85d00]">
                      {user.name?.charAt(0)?.toUpperCase() || 'U'}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-black">
                      {user.name || t('nav.user', 'Utilisateur')}
                    </p>
                    <p className="truncate text-sm font-medium text-[#8a8378]">{user.email}</p>
                  </div>
                </Link>
              ) : (
                <Link
                  to="/login"
                  onClick={() => setIsMenuOpen(false)}
                  className="mobile-profile-card mb-2 flex items-center gap-3 rounded-2xl border border-[#e2dcd2] bg-white px-4 py-3.5 shadow-sm transition active:scale-[0.99] dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0 text-[#e85d00]">
                    <UserIcon className="h-6 w-6" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-gray-900 dark:text-white">{t('nav.login', 'Connexion')}</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400">{t('nav.loginToAccount', 'Connectez-vous à votre compte')}</p>
                  </div>
                </Link>
              )}

              {!user && <Link to="/guest/track" onClick={() => setIsMenuOpen(false)}
                className="flex min-h-11 items-center rounded-xl px-4 font-semibold text-orange-800">
                Suivre ma commande
              </Link>}
              <h3 className="px-4 pb-1 pt-4 text-xs font-bold uppercase tracking-wider text-stone-500">Explorer</h3>
              {/* Navigation principale mobile */}
              <NavLink
                to="/"
                onClick={() => setIsMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                    isActive
                      ? 'bg-[#e85d00] text-white shadow-sm'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                  }`
                }
              >
                <HomeIcon className="h-5 w-5" />
                {t('nav.home', 'Accueil')}
              </NavLink>

              {/* Vidéos produits (HDMarket Videos) */}
              {productVideosEnabled && (
                <NavLink
                  to="/videos"
                  onClick={() => setIsMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                      isActive
                        ? 'bg-[#e85d00] text-white shadow-sm'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                    }`
                  }
                >
                  <FilmIcon className="h-5 w-5" />
                  {t('nav.videos', 'Vidéos')}
                </NavLink>
              )}

              {/* Assistant HDMarket (guided help chat) */}
              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    window.dispatchEvent(new CustomEvent('hdmarket:open-assistant-chat'));
                  }}
                  className="flex w-full items-center gap-3 rounded-xl bg-gray-100 px-4 py-3 text-left font-medium text-gray-700 transition-all duration-200 dark:bg-gray-800 dark:text-gray-200"
                >
                  <ChatBubbleLeftIcon className="h-5 w-5" />
                  {t('nav.assistantChat', 'Assistant HDMarket')}
                </button>
              )}

              {/* Boutiques mobile */}
              <NavLink
                to="/shops/verified"
                onClick={() => setIsMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                    isActive
                      ? 'bg-[#e85d00] text-white shadow-sm'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                  }`
                }
              >
                <BuildingStorefrontIcon className="h-5 w-5" />
                {t('nav.shops', 'Boutiques')}
              </NavLink>

              <NavLink
                to="/recent"
                onClick={() => setIsMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                    isActive
                      ? 'bg-[#e85d00] text-white shadow-sm'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                  }`
                }
              >
                <ClockIcon className="h-5 w-5" />
                {t('nav.recentlyViewed', 'Vus récemment')}
              </NavLink>

              <NavLink
                to="/plans"
                onClick={() => setIsMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                    isActive
                      ? 'bg-[#e85d00] text-white shadow-sm'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                  }`
                }
              >
                <ReceiptPercentIcon className="h-5 w-5" />
                {t('nav.plans', 'Plans & tarifs')}
              </NavLink>

              <NavLink
                to="/avantages"
                onClick={() => setIsMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                    isActive
                      ? 'bg-[#e85d00] text-white shadow-sm'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                  }`
                }
              >
                <SparklesIcon className="h-5 w-5" />
                {t('nav.benefits', 'Pourquoi HDMarket')}
              </NavLink>

              <PwaInstallMenuLink onNavigate={() => setIsMenuOpen(false)} />

              <NavLink
                to="/a-propos"
                onClick={() => setIsMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                    isActive
                      ? 'bg-[#e85d00] text-white shadow-sm'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                  }`
                }
              >
                <BuildingStorefrontIcon className="h-5 w-5" />
                {t('nav.about', 'À propos')}
              </NavLink>

              {aiRecommendationsEnabled && (
                <NavLink
                  to="/suggestions"
                  onClick={() => setIsMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                      isActive
                        ? 'bg-[#e85d00] text-white shadow-sm'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                    }`
                  }
                >
                  <SparklesIcon className="h-5 w-5" />
                  {t('nav.suggestions', 'Suggestions')}
                </NavLink>
              )}

              {/* Réclamations & Avis amélioration - all users (mobile) */}
              <Link
                to="/reclamations"
                onClick={() => setIsMenuOpen(false)}
                className="flex items-center gap-3 px-4 py-3 rounded-xl font-medium bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              >
                <ExclamationCircleIcon className="h-5 w-5" />
                {t('nav.complaints', 'Réclamations')}
              </Link>
              <Link
                to="/avis-amelioration"
                onClick={() => setIsMenuOpen(false)}
                className="flex items-center gap-3 px-4 py-3 rounded-xl font-medium bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              >
                <ChatBubbleLeftRightIcon className="h-5 w-5" />
                {t('nav.feedback', 'Avis amélioration')}
              </Link>

              {/* Utilisateur connecté mobile - sections alignées avec le dropdown desktop */}
              {user && (
                <>
                  <p className="px-4 pt-4 pb-1 text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">
                    Mon compte
                  </p>
                  <NavLink
                    to="/seller"
                    end
                    onClick={() => setIsMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-[#e85d00] text-white shadow-sm'
                          : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                      }`
                    }
                  >
                    <CubeIcon className="h-5 w-5" />
                    Espace vendeur
                  </NavLink>

                  <NavLink
                    to="/profile"
                    onClick={() => setIsMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-[#e85d00] text-white shadow-sm'
                          : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                      }`
                    }
                  >
                    <UserIcon className="h-5 w-5" />
                    {t('nav.myProfile', 'Mon profil')}
                  </NavLink>

                  <NavLink
                    to="/settings/preferences"
                    onClick={() => setIsMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-[#e85d00] text-white shadow-sm'
                          : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                      }`
                    }
                  >
                    <Cog6ToothIcon className="h-5 w-5" />
                    {t('nav.preferences', 'Préférences')}
                  </NavLink>

                  <NavLink
                    to="/stats"
                    onClick={() => setIsMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-[#e85d00] text-white shadow-sm'
                          : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                      }`
                    }
                  >
                    <ChartBarIcon className="h-5 w-5" />
                    {t('nav.statistics', 'Statistiques')}
                  </NavLink>

                  {user && user.accountType !== 'shop' && shopConversionEnabled && (
                    <NavLink
                      to="/shop-conversion-request"
                      onClick={() => setIsMenuOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                          isActive
                            ? 'bg-[#e85d00] text-white shadow-sm'
                            : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                        }`
                      }
                    >
                      <BuildingStorefrontIcon className="h-5 w-5" />
                      {t('nav.becomeShop', 'Devenir Boutique')}
                    </NavLink>
                  )}

                  {/* Shop Assistant */}
                  <NavLink
                    to="/seller/assistant"
                    onClick={() => setIsMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-[#e85d00] text-white shadow-sm'
                          : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                      }`
                    }
                  >
                    <UserGroupIcon className="h-5 w-5" />
                    {t('nav.shopAssistant', 'Assistant boutique')}
                  </NavLink>

                  <NavLink
                    to="/notifications"
                    onClick={(event) => {
                      event.preventDefault();
                      toggleNotifications();
                    }}
                    className="relative flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                  >
                    {notificationsOpen || onNotificationsRoute ? <XMarkIcon className="h-5 w-5" /> : <BellIcon className="h-5 w-5" />}
                    {notificationsOpen || onNotificationsRoute ? t('nav.closeNotifications', 'Fermer les notifications') : t('nav.notifications', 'Notifications')}
                    {commentAlerts > 0 && (
                      <span className="ml-auto bg-neutral-900 text-white text-xs font-bold px-2 py-1 rounded-full">
                        {commentAlerts}
                      </span>
                    )}
                  </NavLink>
                  <NavLink
                    to="/orders"
                    onClick={() => setIsMenuOpen(false)}
                    className="relative flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                  >
                    <ClipboardDocumentListIcon className="h-5 w-5" />
                    {t('nav.myOrders', 'Mes commandes')}
                    {hasActiveOrders && (
                      <span className="ml-auto bg-black text-white text-xs font-bold px-2 py-1 rounded-full">
                        {activeOrdersBadge}
                      </span>
                    )}
                  </NavLink>
                  <NavLink
                    to="/my-quotations"
                    onClick={() => setIsMenuOpen(false)}
                    className="flex items-center gap-3 rounded-xl bg-gray-100 px-4 py-3 font-medium text-gray-700 transition-colors hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                  >
                    <DocumentTextIcon className="h-5 w-5" />
                    Mes prix à débattre
                  </NavLink>
                  {chatEnabled && (
                    <NavLink
                      to="/orders/messages"
                      onClick={() => setIsMenuOpen(false)}
                      className="relative flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <ChatBubbleLeftRightIcon className="h-5 w-5" />
                      {t('nav.messages', 'Messages')}
                      {hasUnreadOrderMessages && (
                        <span className="ml-auto bg-neutral-900 text-white text-xs font-bold px-2 py-1 rounded-full animate-pulse">
                          {unreadOrderMessagesBadge}
                        </span>
                      )}
                    </NavLink>
                  )}
                  <NavLink
                    to="/seller/orders"
                    onClick={() => setIsMenuOpen(false)}
                    className="relative flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                  >
                    <CubeIcon className="h-5 w-5" />
                    {t('nav.customerOrders', 'Commandes clients')}
                    {hasSellerOrders && (
                      <span className="ml-auto bg-neutral-900 text-white text-xs font-bold px-2 py-1 rounded-full">
                        {sellerOrdersBadge}
                      </span>
                    )}
                  </NavLink>
                  {(canAccessBackOffice || canManageProducts || isAdminLike || canReadFeedback || canVerifyPayments || canManageComplaints || canManageChatTemplates || canManageBoosts) && (
                    <>
                      <p className="px-4 pt-4 pb-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                        <ShieldCheckIcon className="h-3 w-3" />
                        Administration
                      </p>
                      {isAdminLike && (
                        <NavLink
                          to="/admin"
                          onClick={() => setIsMenuOpen(false)}
                          className="flex items-center gap-3 px-4 py-3 rounded-xl font-medium bg-amber-50 dark:bg-amber-900/20 text-gray-800 dark:text-gray-100 hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors"
                        >
                          <ChartBarIcon className="h-5 w-5" />
                          Tableau de bord
                        </NavLink>
                      )}
                    </>
                  )}
                  {canAccessBackOffice && (
                    <NavLink
                      to="/admin/orders"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <ClipboardDocumentListIcon className="h-5 w-5" />
                      {t('nav.adminOrders', 'Commandes admin')}
                    </NavLink>
                  )}
                  {(isAdminLike || canReadFeedback) && (
                    <NavLink
                      to="/admin/feedback"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <ChatBubbleLeftRightIcon className="h-5 w-5" />
                      {t('nav.feedback', 'Avis amélioration')}
                      {unreadFeedback > 0 && (
                        <span className="ml-auto bg-neutral-800 text-white text-xs font-bold px-2 py-1 rounded-full">
                          {unreadFeedback > 99 ? '99+' : unreadFeedback}
                        </span>
                      )}
                    </NavLink>
                  )}
                  {(isAdminLike || canVerifyPayments) && (
                    <NavLink
                      to="/admin/payment-verification"
                      onClick={() => setIsMenuOpen(false)}
                      className="relative flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <CheckCircleIcon className="h-5 w-5" />
                      <span>{t('nav.verifyPayments', 'Vérifier paiements')}</span>
                      {waitingPayments > 0 && (
                        <span className="ml-auto flex items-center justify-center min-w-[22px] h-6 px-2 bg-neutral-900 text-white text-xs font-bold rounded-full shadow-sm border-2 border-white dark:border-gray-800 animate-pulse">
                          {waitingPayments > 99 ? '99+' : waitingPayments}
                        </span>
                      )}
                    </NavLink>
                  )}
                  {(canAccessBackOffice || canManageComplaints) && (
                    <NavLink
                      to="/admin/complaints"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <ExclamationCircleIcon className="h-5 w-5" />
                      {t('nav.handleComplaints', 'Traiter les réclamations')}
                    </NavLink>
                  )}
                  {(canAccessBackOffice || canManageChatTemplates) && (
                    <NavLink
                      to="/admin/chat-templates"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <ChatBubbleLeftRightIcon className="h-5 w-5" />
                      {t('nav.chatTemplates', 'Chat templates')}
                    </NavLink>
                  )}
                  {!isAdminLike && canManageBoosts && (
                    <NavLink
                      to="/admin/product-boosts"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <SparklesIcon className="h-5 w-5" />
                      {t('nav.productBoosts', 'Boost produits')}
                    </NavLink>
                  )}
                  {isAdminLike && (
                    <NavLink
                      to="/admin/payment-verification?panel=verifiers"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <UsersIcon className="h-5 w-5" />
                      {t('nav.paymentVerifiers', 'Vérificateurs paiements')}
                    </NavLink>
                  )}
                  {isAdminLike && (
                    <NavLink
                      to="/admin/product-boosts"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <SparklesIcon className="h-5 w-5" />
                      {t('nav.productBoosts', 'Boost produits')}
                    </NavLink>
                  )}
                  {isAdminLike && (
                    <NavLink
                      to="/admin/reports"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <DocumentTextIcon className="h-5 w-5" />
                      {t('nav.reports', 'Rapports')}
                    </NavLink>
                  )}
                  {(canAccessBackOffice || canManageProducts) && (
                    <NavLink
                      to="/admin/products"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <CubeIcon className="h-5 w-5" />
                      {t('nav.products', 'Produits')}
                    </NavLink>
                  )}
                  {platformDeliveryEnabled && (canAccessBackOffice || canManageDelivery) && (
                    <NavLink
                      to="/admin/delivery-guys"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <TruckIcon className="h-5 w-5" />
                      {t('nav.deliveryGuys', 'Livreurs')}
                    </NavLink>
                  )}
                  {platformDeliveryEnabled && (canAccessBackOffice || canManageDelivery) && (
                    <NavLink
                      to="/admin/delivery-requests"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                    >
                      <ClipboardDocumentListIcon className="h-5 w-5" />
                      {t('nav.deliveryRequests', 'Demandes livraison')}
                    </NavLink>
                  )}
                  {platformDeliveryEnabled && canUseCourierMode && (
                    <div className="px-2 py-2">
                      <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">
                        {t('nav.accountMode', 'Mode du compte')}
                      </p>
                      <div className="flex rounded-xl bg-gray-200 dark:bg-gray-700/50 p-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof window !== 'undefined') {
                              window.localStorage.setItem('hdmarket:courier-view-mode', 'normal');
                            }
                            if (isCourierRoute) navigate('/');
                            setIsMenuOpen(false);
                          }}
                          className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-semibold transition-colors ${
                            !isCourierRoute
                              ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                              : 'text-gray-600 dark:text-gray-400'
                          }`}
                        >
                          <UserIcon className="h-[18px] w-[18px]" />
                          {t('nav.normalAccount', 'Normal')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof window !== 'undefined') {
                              window.localStorage.setItem('hdmarket:courier-view-mode', 'courier');
                            }
                            if (!isCourierRoute) navigate('/delivery/dashboard');
                            setIsMenuOpen(false);
                          }}
                          className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-semibold transition-colors ${
                            isCourierRoute
                              ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                              : 'text-gray-600 dark:text-gray-400'
                          }`}
                        >
                          <TruckIcon className="h-[18px] w-[18px]" />
                          {t('nav.courierMode', 'Mode livreur')}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Admin mobile */}
              {canAccessBackOffice && (
                <>
                  <NavLink
                    to="/admin"
                    onClick={() => setIsMenuOpen(false)}
                    className="flex items-center gap-3 px-4 py-3 rounded-xl bg-neutral-100 dark:bg-neutral-900/20 text-neutral-700 dark:text-neutral-300 font-medium hover:bg-neutral-200 dark:hover:bg-neutral-900/40 transition-colors"
                  >
                    <Cog6ToothIcon className="h-5 w-5" />
                    {isManager ? t('nav.managerArea', 'Espace gestionnaire') : t('nav.administration', 'Administration')}
                    {waitingPayments > 0 && (
                      <span className="ml-auto bg-neutral-400 text-black text-xs font-bold px-2 py-1 rounded-full">
                        {waitingPayments}
                      </span>
                    )}
                  </NavLink>
                      {isAdminLike && (
                        <>
                          <NavLink
                            to="/admin/promo-codes"
                            onClick={() => setIsMenuOpen(false)}
                            className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-900/20 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors"
                          >
                            <TagIcon className="h-5 w-5" />
                            {t('nav.promoCodes', 'Codes promo')}
                          </NavLink>
                          <NavLink
                            to="/admin/settings"
                            onClick={() => setIsMenuOpen(false)}
                            className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-900/20 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors"
                          >
                            <AdjustmentsHorizontalIcon className="h-5 w-5" />
                            {t('nav.appSettings', 'App Cog6ToothIcon')}
                          </NavLink>
                          <NavLink
                            to="/admin/system-settings"
                            onClick={() => setIsMenuOpen(false)}
                            className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-900/20 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors"
                          >
                            <AdjustmentsHorizontalIcon className="h-5 w-5" />
                            {t('nav.systemSettings', 'Paramètres système')}
                          </NavLink>
                          <NavLink
                            to="/admin/features"
                            onClick={() => setIsMenuOpen(false)}
                            className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-100 dark:bg-gray-900/20 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors"
                          >
                            <FlagIcon className="h-5 w-5" />
                            Gestion des fonctionnalités
                          </NavLink>
                        </>
                      )}
                </>
              )}

              {/* Authentification mobile */}
              {!user ? (
                <div className="grid grid-cols-2 gap-3 pt-4 border-t border-gray-200 dark:border-gray-800">
                  <NavLink
                    to="/login"
                    onClick={() => setIsMenuOpen(false)}
                    className="px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-700 text-gray-900 dark:text-gray-100 text-center font-medium hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                  >
                    {t('nav.login', 'Connexion')}
                  </NavLink>
                  <NavLink
                    to="/register"
                    onClick={() => setIsMenuOpen(false)}
                    className="px-4 py-3 rounded-xl bg-[#e85d00] text-white text-center font-medium hover:bg-[#f45f00] transition-colors"
                  >
                    {t('nav.register', 'Inscription')}
                  </NavLink>
                </div>
              ) : (
                <div className="pt-4 border-t border-gray-200 dark:border-gray-800">
                  <button
                    onClick={() => {
                      logout();
                      setIsMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                  >
                    <ArrowLeftOnRectangleIcon className="h-5 w-5" />
                    {t('nav.logout', 'Déconnexion')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </dialog>
      )}

      {/* BARRE DE NAVIGATION FIXE MOBILE - DESIGN MODERNE ET AMÉLIORÉE */}
      {!hideMobileTabBar && !isProductDetailRoute && !isProductVideosRoute ? createPortal(
      <div
        role="navigation"
        aria-label={t('nav.mobileNavigation', 'Navigation principale mobile')}
        className="hd-mobile-tabbar md:hidden fixed bottom-0 left-0 right-0 z-50 min-h-[68px] border-t border-[#e2dcd2] bg-white/96 shadow-sm transition-all duration-200 dark:border-neutral-800 dark:bg-neutral-950/96"
        data-compact={compactNavigation}
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        onTouchStart={handleBottomBarTouchStart}
        onTouchMove={handleBottomBarTouchMove}
        onTouchEnd={handleBottomBarTouchEnd}
      >
        {!bottomBarExpanded && secondaryItems.length > 0 && (
          <button
            type="button"
            aria-label={bottomBarExpanded ? t('nav.hideMoreOptions', 'Masquer les options') : t('nav.showMoreOptions', 'Afficher plus d’options')}
            aria-expanded={bottomBarExpanded}
            onClick={() => {
              setBottomBarExpanded((expanded) => !expanded);
              triggerHaptic('medium');
            }}
            className="absolute -top-7 right-3 z-10 grid h-8 w-10 place-items-center rounded-full border border-[#e2dcd2] bg-white text-[#e85d00] shadow-sm transition hover:bg-[#fff2e6] dark:border-neutral-700 dark:bg-neutral-950"
          >
            {bottomBarExpanded ? <ChevronDownIcon className="h-4 w-4" /> : <ChevronUpIcon className="h-4 w-4" />}
          </button>
        )}

        <div className="hd-native-tab-inner mx-auto max-w-3xl px-2 py-2">
          {/* Primary Navigation Items */}
          <div ref={mobileTabRef} className="hd-native-primary-tabs hd-slide-tabs flex items-center justify-around">
            <SlidingIndicator containerRef={mobileTabRef} selection={`${location.pathname}:${nativeTabNavigation.active}:${isMenuOpen}:${cartOpen}:${notificationsOpen}`} />
            {primaryItems.map((item) => {
              const Icon = item.icon;
              const badge = item.badge || 0;
              const isActive = isNativeTab(item) ? nativeTabNavigation.active === item.id : location.pathname === item.path || (item.path !== '/' && location.pathname.startsWith(`${item.path}/`));

              if (item.id === 'sell') {
                return (
                  <Link key={item.id} {...sellLink} onClick={closeNavigation}
                    className="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-extrabold text-orange-800 dark:text-orange-300">
                    <span className="grid h-8 w-12 place-items-center rounded-xl bg-orange-600 text-white shadow-sm">
                      <PlusIcon className="h-6 w-6" strokeWidth={2.5} />
                    </span>
                    {item.label}
                  </Link>
                );
              }
              if (item.isButton) {
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-item-id={item.id} data-hd-current={isMenuOpen ? "true" : undefined} data-no-click-spinner="true"
                    onClick={(event) => {
                      if(!isMenuOpen)setMenuOrigin(originFor(motionRect(event.currentTarget)));
                      setIsMenuOpen((open) => !open);
                      setBottomBarExpanded(false);
                      setShowQuickActions(null);
                      triggerHaptic('light');
                    }}
                    onTouchStart={handleBottomBarTouchStart}
                    onTouchEnd={handleBottomBarTouchEnd}
                    className={`relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[#8a8378] transition active:scale-95 ${
                      isMenuOpen ? 'text-[#e85d00]' : ''
                    }`}
                  >
                    <div data-hd-tab-anchor="" className={`relative flex h-8 min-w-10 items-center justify-center rounded-full px-2 transition ${isMenuOpen ? 'bg-[#fff2e6]' : ''}`}>
                      {isMenuOpen ? (
                        <XMarkIcon className="text-[#e85d00] h-[22px] w-[22px]" strokeWidth={2.5} />
                      ) : (
                        <Icon strokeWidth={2} className="h-[22px] w-[22px]" />
                      )}
                    </div>
                    <span className={`text-xs leading-4 ${isMenuOpen ? 'font-extrabold text-[#c2410c]' : 'font-semibold'}`}>
                      {item.label}
                    </span>
                    {badge > 0 && (
                      <span className="absolute right-1 top-0 min-w-[18px] rounded-full bg-[#e85d00] px-1.5 py-0.5 text-center text-[10px] font-bold text-white">
                        {badge > 99 ? '99+' : badge}
                      </span>
                    )}
                    {/* Quick Actions Bars3Icon */}
                    {enableBottomBarQuickActions && showQuickActions === item.id && (
                      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-2 min-w-[150px] z-50">
                        {getQuickActions(item.id).map((action, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              action.action();
                              setShowQuickActions(null);
                            }}
                            className="w-full text-left px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
                          >
                            {action.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setShowQuickActions(null)}
                          className="w-full text-left px-3 py-2 text-sm text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors mt-1"
                        >
                          {t('common.cancel', 'Annuler')}
                        </button>
                      </div>
                    )}
                  </button>
                );
              }

              return (
                <Link
                  key={item.id}
                  to={item.path}
                  data-item-id={item.id} data-native-tab-link={isNativeTab(item) || undefined} data-hd-current={!isMenuOpen && (cartOpen ? item.id==='cart' : notificationsOpen ? item.id==='notifications' : isActive) ? 'true' : undefined} aria-current={isActive ? 'page' : undefined} aria-expanded={item.id === 'cart' ? cartActive : undefined}
                  onTouchStart={handleBottomBarTouchStart}
                  onTouchEnd={handleBottomBarTouchEnd}
                  className={`relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 transition ${
                      isActive
                        ? "text-[#e85d00]"
                        : "text-gray-600 hover:text-[#c2410c]"
                    }`
                  }
                  onClick={(event) => {
                    if (item.id === 'cart') {
                      toggleCart(event);
                      return;
                    }
                    if (item.id === 'notifications') {
                      event.preventDefault();
                      toggleNotifications();
                      return;
                    }
                    if (!isOrdinaryLinkActivation(event)) return;
                    closeNavigation();
                    setCartOpen(false);
                    setNotificationsOpen(false);
                    nativeTabNavigation.selectTab(event, item);
                    selectionChanged();
                  }}
                >
                  <>
                      <div data-hd-tab-anchor="" className={`relative flex h-8 min-w-10 items-center justify-center rounded-full px-2 transition ${isActive ? 'bg-orange-100 ring-1 ring-inset ring-orange-200' : ''}`}>
                        <Icon
                          className={`hd-tab-icon h-[22px] w-[22px] ${isActive ? 'text-orange-800' : ''}`}
                          strokeWidth={isActive ? 2.5 : 2}
                          fill={item.id === 'favorites' && isActive ? 'currentColor' : 'none'}
                        />
                      </div>
                      <span className={item.id === 'cart' && cartActive ? 'sr-only' : `text-xs leading-4 transition ${isActive ? 'font-extrabold text-[#c2410c]' : 'font-semibold'}`}>
                        {item.label}
                      </span>
                      {badge > 0 && (
                        <span className="absolute right-1 top-0 min-w-[18px] rounded-full bg-[#e85d00] px-1.5 py-0.5 text-center text-[10px] font-bold text-white">
                          {badge > 99 ? '99+' : badge}
                        </span>
                      )}
                      {/* Quick Actions Bars3Icon */}
                      {enableBottomBarQuickActions && showQuickActions === item.id && (
                        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-2 min-w-[150px] z-50">
                          {getQuickActions(item.id).map((action, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                action.action();
                                setShowQuickActions(null);
                              }}
                              className="w-full text-left px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
                            >
                              {action.label}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setShowQuickActions(null);
                            }}
                            className="w-full text-left px-3 py-2 text-sm text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors mt-1"
                          >
                            {t('common.cancel', 'Annuler')}
                          </button>
                        </div>
                      )}
                  </>
                </Link>
              );
            })}
          </div>

          {/* Secondary Navigation Items (Expanded) */}
          {bottomBarExpanded && secondaryItems.length > 0 && (
            <>
              <div className="absolute inset-x-0 bottom-full max-h-[min(65dvh,28rem)] overflow-y-auto overscroll-contain rounded-t-2xl border border-gray-200 bg-white p-2 shadow-lg dark:border-gray-700 dark:bg-neutral-950">
                <div className="flex items-center justify-between mb-2 px-2">
                  <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">{t('nav.moreOptions', "Plus d'options")}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setBottomBarExpanded(false);
                      triggerHaptic('light');
                    }}
                    aria-label={t('nav.hideMoreOptions', 'Masquer les options')}
                    className="grid h-11 w-11 place-items-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                  >
                    <ChevronUpIcon className="rotate-180 h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {secondaryItems.map((item) => {
                    const Icon = item.icon;
                    const badge = item.badge || 0;
                    const isActive = isNativeTab(item) ? nativeTabNavigation.active === item.id : location.pathname === item.path || (item.path !== '/' && location.pathname.startsWith(`${item.path}/`));

                    return (
                      <Link
                        key={item.id}
                        to={item.path}
                        data-item-id={item.id} data-native-tab-link={isNativeTab(item) || undefined} data-hd-current={!isMenuOpen && (cartOpen ? item.id==='cart' : notificationsOpen ? item.id==='notifications' : isActive) ? 'true' : undefined} aria-current={isActive ? 'page' : undefined} aria-expanded={item.id === 'cart' ? cartActive : undefined}
                        onTouchStart={handleBottomBarTouchStart}
                        onTouchEnd={handleBottomBarTouchEnd}
                        className={`relative flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-xl transition-all duration-300 ${
                            isActive
                              ? "text-neutral-900 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-900/20 scale-105"
                              : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                          }`
                        }
                        onClick={(event) => {
                          if (item.id === 'cart') {
                            toggleCart(event);
                            return;
                          }
                          if (item.id === 'notifications') {
                            event.preventDefault();
                            toggleNotifications();
                            return;
                          }
                          if (!isOrdinaryLinkActivation(event)) return;
                          closeNavigation();
                          setCartOpen(false);
                          setNotificationsOpen(false);
                          nativeTabNavigation.selectTab(event, item);
                          selectionChanged();
                        }}
                      >
                        <>
                            <div className="relative">
                              <Icon
                                className={`h-[18px] w-[18px] ${isActive ? 'text-neutral-900 dark:text-neutral-300' : ''}`}
                                strokeWidth={isActive ? 2.5 : 2}
                              />
                              {badge > 0 && (
                                <span className={`absolute -top-1 -right-1 text-white text-[9px] font-bold px-1 py-0.5 rounded-full min-w-[16px] text-center shadow-sm ${
                                  isActive ? 'bg-black' : 'bg-neutral-900'
                                }`}>
                                  {badge > 99 ? '99+' : badge}
                                </span>
                              )}
                            </div>
                            <span className={item.id === 'cart' && cartActive ? 'sr-only' : `text-[10px] font-medium transition-all truncate w-full text-center ${isActive ? 'text-neutral-900 dark:text-neutral-300' : ''}`}>
                              {item.label}
                            </span>
                            {isActive && (
                              <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-0.5 h-0.5 bg-black dark:bg-neutral-400 rounded-full" />
                            )}
                            {/* Quick Actions Bars3Icon */}
                            {enableBottomBarQuickActions && showQuickActions === item.id && (
                              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-2 min-w-[150px] z-50">
                                {getQuickActions(item.id).map((action, idx) => (
                                  <button
                                    key={idx}
                                    type="button"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      action.action();
                                      setShowQuickActions(null);
                                    }}
                                    className="w-full text-left px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
                                  >
                                    {action.label}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setShowQuickActions(null);
                                  }}
                                  className="w-full text-left px-3 py-2 text-sm text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors mt-1"
                                >
                                  {t('common.cancel', 'Annuler')}
                                </button>
                              </div>
                            )}
                        </>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </div>, document.body
      ) : null}

      <ImageSearchModal open={imageSearchOpen} onClose={() => setImageSearchOpen(false)} />

    </>
  );
}
