import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { formatPriceWithStoredSettings } from "../utils/priceFormatter";
import { ArrowLeftIcon, ArrowPathIcon, ArrowTrendingUpIcon, BoltIcon, BuildingStorefrontIcon, CalendarIcon, ChartBarIcon, ChatBubbleLeftIcon, CheckCircleIcon, ClockIcon, CubeIcon, CurrencyDollarIcon, DocumentArrowDownIcon, EyeIcon, HeartIcon, MapPinIcon, ShoppingBagIcon, SparklesIcon, StarIcon, TrophyIcon, UsersIcon, ViewfinderCircleIcon, XMarkIcon } from '@heroicons/react/24/outline';
import AuthContext from '../context/AuthContext';
import api from '../services/api';
import { buildProductPath, buildShopPath } from '../utils/links';
import SellerAnalyticsKpiCards from '../components/analytics/SellerAnalyticsKpiCards';
import RevenueByCityChart from '../components/analytics/RevenueByCityChart';
import TopProductsAnalyticsTable from '../components/analytics/TopProductsAnalyticsTable';
import SmartSuggestionsPanel from '../components/analytics/SmartSuggestionsPanel';
import PeriodComparisonIndicator from '../components/analytics/PeriodComparisonIndicator';
import BaseModal from '../components/modals/BaseModal';

const numberFormatter = new Intl.NumberFormat('fr-FR');
const STATS_REQUEST_TIMEOUT_MS = 25000;
const STATS_CLIENT_TIMEOUT_MS = 26000;
const formatNumber = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return '0';
  return numberFormatter.format(parsed);
};
const formatCurrency = (value) => formatPriceWithStoredSettings(value);
const formatRelativeTime = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffMins < 1) return "À l'instant";
  if (diffMins < 60) return `Il y a ${diffMins} min`;
  if (diffHours < 24) return `Il y a ${diffHours} h`;
  if (diffDays === 1) return 'Hier';
  if (diffDays < 7) return `Il y a ${diffDays} j`;
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: diffDays > 365 ? 'numeric' : undefined });
};

const formatInputDate = (date) => {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return '';
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, '0');
  const day = `${value.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const DEFAULT_STATS = {
  listings: { total: 0, approved: 0, pending: 0, rejected: 0, disabled: 0 },
  engagement: { favoritesReceived: 0, commentsReceived: 0, favoritesSaved: 0, shopsFollowed: 0 },
  performance: { views: 0, clicks: 0, conversion: 0 },
  breakdown: { categories: [], conditions: [] },
  timeline: [],
  topProducts: [],
  advertismentSpend: 0,
  orders: {
    purchases: {
      totalCount: 0,
      totalAmount: 0,
      paidAmount: 0,
      remainingAmount: 0,
      totalItems: 0,
      byStatus: {
        pending: { count: 0, totalAmount: 0, paidAmount: 0, remainingAmount: 0, items: 0 },
        confirmed: { count: 0, totalAmount: 0, paidAmount: 0, remainingAmount: 0, items: 0 },
        delivering: { count: 0, totalAmount: 0, paidAmount: 0, remainingAmount: 0, items: 0 },
        delivered: { count: 0, totalAmount: 0, paidAmount: 0, remainingAmount: 0, items: 0 },
        cancelled: { count: 0, totalAmount: 0, paidAmount: 0, remainingAmount: 0, items: 0 }
      }
    },
    sales: {
      totalCount: 0,
      totalAmount: 0,
      byStatus: {
        pending: { count: 0, totalAmount: 0 },
        confirmed: { count: 0, totalAmount: 0 },
        delivering: { count: 0, totalAmount: 0 },
        delivered: { count: 0, totalAmount: 0 },
        cancelled: { count: 0, totalAmount: 0 }
      }
    }
  }
};

const DEFAULT_SELLER_ANALYTICS = {
  period: {
    startDate: '',
    endDate: '',
    rangeDays: 0,
    previousStartDate: '',
    previousEndDate: ''
  },
  summary: {
    revenue: 0,
    orders: 0,
    views: 0,
    conversionRate: 0
  },
  revenueByCity: [],
  boost: {
    totalBoostSpend: 0,
    impressions: 0,
    clicks: 0,
    ctr: 0,
    boostedOrders: 0,
    boostedRevenue: 0,
    boostedViewToOrderConversion: 0,
    clickToOrderConversion: 0,
    byType: [],
    byCity: []
  },
  promo: {
    usageCount: 0,
    totalDiscountAmount: 0,
    netRevenueAfterDiscount: 0,
    codes: []
  },
  installment: {
    totalInstallmentOrders: 0,
    amountPaidSoFar: 0,
    remainingAmount: 0,
    overdueCount: 0
  },
  topProducts: [],
  scoring: {
    weights: {
      viewWeight: 0,
      conversionWeight: 0,
      revenueWeight: 0,
      refundPenalty: 0
    },
    formula: ''
  },
  suggestions: [],
  comparison: {
    revenue: { current: 0, previous: 0, deltaPercent: 0 },
    conversionRate: { current: 0, previous: 0, deltaPercent: 0 },
    orders: { current: 0, previous: 0, deltaPercent: 0 }
  },
  generatedAt: ''
};

const DEFAULT_DELIVERY_STATS_OVERVIEW = {
  ordersTotal: 0,
  pickupOrdersCount: 0,
  deliveryOrdersCount: 0,
  pickupRate: 0,
  deliveryRate: 0,
  freeDeliveryOrdersCount: 0,
  avgDeliveryFee: 0,
  totalDeliveryFeesCharged: 0,
  revenueByDeliverySource: {
    COMMUNE_FREE: { count: 0, amount: 0 },
    COMMUNE_FIXED: { count: 0, amount: 0 },
    SHOP_FREE: { count: 0, amount: 0 },
    PRODUCT_FEE: { count: 0, amount: 0 },
    PICKUP: { count: 0, amount: 0 }
  },
  topCommunesByOrders: [],
  pickupOnlyOrdersCount: 0
};

const StatCard = ({ icon: Icon, label, value, subtitle, accent = 'default', trend }) => {
  const accentMap = {
    default: 'bg-orange-50 text-[#e85d00]',
    good: 'bg-emerald-50 text-emerald-700',
    warning: 'bg-amber-50 text-amber-700',
    danger: 'bg-rose-700 text-white'
  };

  return (
    <div className="stats-kpi min-w-0 rounded-xl border border-neutral-200 bg-white p-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${accentMap[accent] || accentMap.default}`}>
          <Icon className="h-4 w-4" />
        </div>
        {trend ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-neutral-50 px-2 py-1 text-[11px] font-semibold text-neutral-700">
            <ArrowTrendingUpIcon className="h-3 w-3" />
            {trend}
          </span>
        ) : null}
      </div>
      <div className="mt-2">
        <p className="break-words text-xs font-semibold text-neutral-600">{label}</p>
        <p className="mt-1 break-words text-lg font-bold tabular-nums tracking-tight text-neutral-950 sm:text-2xl">{value}</p>
        {subtitle ? <p className="mt-1 break-words text-[11px] leading-4 text-neutral-500">{subtitle}</p> : null}
      </div>
    </div>
  );
};

const MetricCard = ({ title, value, subtitle, icon: Icon }) => (
  <div className="min-w-0 rounded-xl border border-neutral-100 bg-neutral-50 p-3 sm:p-4">
    <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-neutral-600">
      <Icon className="h-4 w-4 shrink-0 text-[#e85d00]" aria-hidden="true" />
      <span className="break-words">{title}</span>
    </div>
    <p className="mt-2 break-words text-base font-bold tabular-nums tracking-tight text-neutral-950 sm:text-lg">{value}</p>
    {subtitle ? <p className="mt-1 break-words text-[11px] leading-4 text-neutral-500">{subtitle}</p> : null}
  </div>
);

const ProgressRow = ({ label, value, helper, tone = 'neutral' }) => {
  const parsed = Math.max(0, Math.min(100, Number(value || 0)));
  const toneMap = {
    neutral: 'bg-neutral-950',
    good: 'bg-emerald-700',
    warning: 'bg-amber-600',
    danger: 'bg-rose-700'
  };
  return (
    <div className="space-y-2">
      <div className="flex min-w-0 items-center justify-between gap-2 text-xs">
        <span className="min-w-0 break-words font-medium text-neutral-700">{label}</span>
        <span className="shrink-0 font-semibold tabular-nums text-neutral-950">{parsed.toFixed(parsed % 1 === 0 ? 0 : 1)}%</span>
      </div>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={parsed} className="h-1.5 overflow-hidden rounded-full bg-neutral-100">
        <div className={`h-full rounded-full ${toneMap[tone] || toneMap.neutral}`} style={{ width: `${parsed}%` }} />
      </div>
      {helper ? <p className="text-xs leading-5 text-neutral-500">{helper}</p> : null}
    </div>
  );
};

const InsightCard = ({ icon: Icon, title, children, actionLabel, to }) => (
  <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4">
    <div className="mb-4 flex items-center gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-950 text-white">
        <Icon className="h-4 w-4" />
      </div>
      <h3 className="text-base font-semibold text-neutral-950">{title}</h3>
    </div>
    <div className="text-sm leading-6 text-neutral-600">{children}</div>
    {to && actionLabel ? (
      <Link to={to} className="mt-5 inline-flex text-sm font-semibold text-neutral-950 hover:text-neutral-600">
        {actionLabel}
      </Link>
    ) : null}
  </div>
);

export default function UserStats(props) {
  const { user } = useContext(AuthContext);
  return <UserStatsContent key={JSON.stringify([user?._id || user?.id || 'guest', user?.role || '', user?.selectedCountryId || ''])} {...props} />;
}

function UserStatsContent({ embedded = false }) {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [stats, setStats] = useState(DEFAULT_STATS);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastFetchAt, setLastFetchAt] = useState('');
  const [lastFetchError, setLastFetchError] = useState('');
  const [lastFetchStatus, setLastFetchStatus] = useState('');
  const [lastFetchMs, setLastFetchMs] = useState('');
  const [searchHistory, setSearchHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [showFollowedModal, setShowFollowedModal] = useState(false);
  const [showOrdersModal, setShowOrdersModal] = useState(false);
  const [orderedProducts, setOrderedProducts] = useState([]);
  const [orderedLoading, setOrderedLoading] = useState(false);
  const [orderedError, setOrderedError] = useState('');
  const [showSalesModal, setShowSalesModal] = useState(false);
  const [soldProducts, setSoldProducts] = useState([]);
  const [soldLoading, setSoldLoading] = useState(false);
  const [soldError, setSoldError] = useState('');
  const [sellerAnalytics, setSellerAnalytics] = useState(DEFAULT_SELLER_ANALYTICS);
  const [sellerAnalyticsLoading, setSellerAnalyticsLoading] = useState(true);
  const [sellerAnalyticsReady, setSellerAnalyticsReady] = useState(false);
  const [sellerAnalyticsRefreshing, setSellerAnalyticsRefreshing] = useState(false);
  const [sellerAnalyticsError, setSellerAnalyticsError] = useState('');
  const [deliveryStatsOverview, setDeliveryStatsOverview] = useState(DEFAULT_DELIVERY_STATS_OVERVIEW);
  const [deliveryStatsProducts, setDeliveryStatsProducts] = useState([]);
  const [deliveryStatsLoading, setDeliveryStatsLoading] = useState(true);
  const [deliveryStatsReady, setDeliveryStatsReady] = useState(false);
  const [deliveryStatsError, setDeliveryStatsError] = useState('');
  const [downloadingSellerReport, setDownloadingSellerReport] = useState(false);
  const [analyticsRange, setAnalyticsRange] = useState(() => {
    const today = new Date();
    const start = new Date(today.getTime() - 29 * 24 * 60 * 60 * 1000);
    return {
      dateFrom: formatInputDate(start),
      dateTo: formatInputDate(today)
    };
  });
  const userShopLink = user?.accountType === 'shop' ? buildShopPath(user) : null;
  const isMountedRef = useRef(true);
  const statsRequestInFlightRef = useRef(false);
  const sellerRequestRef = useRef(0);
  const deliveryRequestRef = useRef(0);
  const isSellerAnalyticsEnabled = Boolean(
    user && (user.accountType === 'shop' || ['boutique_owner', 'vendeur'].includes(String(user.role || '').toLowerCase()))
  );
  const debugEnabled =
    searchParams.get('debug') === '1' ||
    (typeof window !== 'undefined' && window.localStorage?.getItem('hdmarket_debug_stats') === '1');
  const apiBaseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5001/api';
  const directGet = useCallback(
    (url, config = {}) =>
      axios.get(`${apiBaseUrl}${url}`, {
        withCredentials: true,
        ...config,
        headers: {
          ...(config.headers || {}),
          ...(user?.token ? { Authorization: `Bearer ${user.token}` } : {})
        }
      }),
    [apiBaseUrl, user?.token]
  );

  useEffect(() => {
    // In React StrictMode (dev), effects are mounted/cleaned/mounted again.
    // Always reset to true on effect run so async guards don't stay false forever.
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!debugEnabled) return;
    console.log('[UserStats] debug enabled');
    console.log('[UserStats] user snapshot:', {
      id: user?._id || user?.id,
      role: user?.role,
      token: Boolean(user?.token),
      accountType: user?.accountType
    });
  }, [debugEnabled, user?._id, user?.id, user?.role, user?.token, user?.accountType]);

  const fetchStats = useCallback(async ({ showLoading = false } = {}) => {
    if (!user?.id && !user?._id) return;
    if (statsRequestInFlightRef.current) return;
    statsRequestInFlightRef.current = true;
    if (showLoading) {
      setLoading(true);
      setError('');
    } else {
      setRefreshing(true);
    }

    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    setLastFetchStatus('pending');
    setLastFetchError('');
    setLastFetchMs('—');
    try {
      if (debugEnabled) {
        console.log('[UserStats] fetching /users/profile/stats', {
          apiBase: import.meta.env.VITE_API_URL || 'http://localhost:5001/api'
        });
      }
      const requestPromise = directGet('/users/profile/stats', {
        timeout: STATS_REQUEST_TIMEOUT_MS,
        params: {}
      });
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
          const timeoutError = new Error('Timeout stats request');
          timeoutError.code = 'CLIENT_TIMEOUT';
          reject(timeoutError);
        }, STATS_CLIENT_TIMEOUT_MS);
      });
      const { data, status } = await Promise.race([requestPromise, timeoutPromise]);
      if (!isMountedRef.current) return;
      if (!data?.listings || !data?.engagement || !data?.performance || !data?.orders) throw new Error('Les statistiques sont indisponibles.');
      setStats((prev) => ({
        ...DEFAULT_STATS,
        ...data,
        listings: { ...DEFAULT_STATS.listings, ...(data?.listings || {}) },
        engagement: { ...DEFAULT_STATS.engagement, ...(data?.engagement || {}) },
        performance: { ...DEFAULT_STATS.performance, ...(data?.performance || {}) },
        breakdown: {
          categories: data?.breakdown?.categories || [],
          conditions: data?.breakdown?.conditions || []
        },
        timeline: data?.timeline || [],
        topProducts: data?.topProducts || [],
        advertismentSpend: data?.advertismentSpend ?? prev.advertismentSpend ?? 0,
        followedShops: Array.isArray(data?.followedShops) ? data.followedShops : [],
        orders: {
          ...DEFAULT_STATS.orders,
          ...(data?.orders || {}),
          purchases: {
            ...DEFAULT_STATS.orders.purchases,
            ...(data?.orders?.purchases || {}),
            byStatus: {
              ...DEFAULT_STATS.orders.purchases.byStatus,
              ...(data?.orders?.purchases?.byStatus || {})
            }
          },
          sales: {
            ...DEFAULT_STATS.orders.sales,
            ...(data?.orders?.sales || {}),
            byStatus: {
              ...DEFAULT_STATS.orders.sales.byStatus,
              ...(data?.orders?.sales?.byStatus || {})
            }
          }
        }
      }));
      setLastFetchAt(new Date().toISOString());
      setLastFetchError('');
      setLastFetchStatus(String(status || '200'));
      const elapsed = Math.round(
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
      );
      setLastFetchMs(`${elapsed}ms`);
    } catch (err) {
      if (!isMountedRef.current) return;
      const isClientTimeout = err?.code === 'CLIENT_TIMEOUT';
      const msg = isClientTimeout
        ? 'Impossible de charger les statistiques. Réessayez.'
        : err.response?.data?.message || err.message || 'Impossible de charger les statistiques.';
      const status = isClientTimeout
        ? 'timeout'
        : err?.response?.status
          ? String(err.response.status)
          : 'network';
      if (showLoading) {
        setError(msg);
      }
      setLastFetchError(msg);
      setLastFetchStatus(status);
      const elapsed = Math.round(
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
      );
      setLastFetchMs(`${elapsed}ms`);
      if (debugEnabled) {
        console.error('[UserStats] fetch error', {
          status: err?.response?.status,
          message: msg
        });
      }
    } finally {
      statsRequestInFlightRef.current = false;
      if (!isMountedRef.current) return;
      if (showLoading) {
        setLoading(false);
      } else {
        setRefreshing(false);
      }
    }
  }, [debugEnabled, directGet, user?.id, user?._id]);

  useEffect(() => {
    fetchStats({ showLoading: true });
  }, [fetchStats]);

  const fetchSellerAnalytics = useCallback(
    async ({ showLoading = false } = {}) => {
      const requestId = ++sellerRequestRef.current;
      const isCurrent = () => isMountedRef.current && sellerRequestRef.current === requestId;
      if (!isSellerAnalyticsEnabled) {
        setSellerAnalytics(DEFAULT_SELLER_ANALYTICS);
        setSellerAnalyticsReady(false);
        setSellerAnalyticsLoading(false);
        setSellerAnalyticsError('');
        return;
      }

      if (showLoading) {
        setSellerAnalyticsReady(false);
        setSellerAnalyticsLoading(true);
      } else {
        setSellerAnalyticsRefreshing(true);
      }
      setSellerAnalyticsError('');

      try {
        const { data } = await directGet('/users/profile/seller-analytics', {
          params: {
            dateFrom: analyticsRange.dateFrom || undefined,
            dateTo: analyticsRange.dateTo || undefined
          },
          timeout: 20000
        });
        if (!isCurrent()) return;
        if (!data?.summary || data.summary.revenue == null || data.summary.orders == null || data.summary.views == null) throw new Error("Aucun résumé reçu");
        setSellerAnalytics({
          ...DEFAULT_SELLER_ANALYTICS,
          ...(data || {}),
          summary: { ...DEFAULT_SELLER_ANALYTICS.summary, ...(data?.summary || {}) },
          boost: { ...DEFAULT_SELLER_ANALYTICS.boost, ...(data?.boost || {}) },
          promo: { ...DEFAULT_SELLER_ANALYTICS.promo, ...(data?.promo || {}) },
          installment: { ...DEFAULT_SELLER_ANALYTICS.installment, ...(data?.installment || {}) },
          comparison: {
            ...DEFAULT_SELLER_ANALYTICS.comparison,
            ...(data?.comparison || {})
          }
        });
        setSellerAnalyticsReady(true);
      } catch (err) {
        if (!isCurrent()) return;
        if ([401, 403].includes(Number(err?.response?.status))) setSellerAnalyticsReady(false);
        setSellerAnalyticsError(
          err.response?.data?.message || 'Impossible de charger les analytics vendeur.'
        );
      } finally {
        if (!isCurrent()) return;
        setSellerAnalyticsLoading(false);
        setSellerAnalyticsRefreshing(false);
      }
    },
    [analyticsRange.dateFrom, analyticsRange.dateTo, directGet, isSellerAnalyticsEnabled]
  );

  useEffect(() => {
    fetchSellerAnalytics({ showLoading: true });
  }, [fetchSellerAnalytics]);

  const fetchDeliveryStats = useCallback(
    async ({ showLoading = false } = {}) => {
      const requestId = ++deliveryRequestRef.current;
      const isCurrent = () => isMountedRef.current && deliveryRequestRef.current === requestId;
      if (!isSellerAnalyticsEnabled) {
        setDeliveryStatsOverview(DEFAULT_DELIVERY_STATS_OVERVIEW);
        setDeliveryStatsProducts([]);
        setDeliveryStatsReady(false);
        setDeliveryStatsLoading(false);
        setDeliveryStatsError('');
        return;
      }

      if (showLoading) { setDeliveryStatsReady(false); setDeliveryStatsLoading(true); }
      setDeliveryStatsError('');

      try {
        const params = {
          from: analyticsRange.dateFrom || undefined,
          to: analyticsRange.dateTo || undefined
        };
        const [overviewRes, productsRes] = await Promise.all([
          directGet('/orders/seller/delivery-stats/overview', { params, timeout: 15000 }),
          directGet('/orders/seller/delivery-stats/products', { params, timeout: 15000 })
        ]);
        if (!isCurrent()) return;
        if (!overviewRes?.data || overviewRes.data.ordersTotal == null || !Array.isArray(productsRes?.data)) throw new Error("Données livraison indisponibles");
        setDeliveryStatsOverview({
          ...DEFAULT_DELIVERY_STATS_OVERVIEW,
          ...(overviewRes?.data || {}),
          revenueByDeliverySource: {
            ...DEFAULT_DELIVERY_STATS_OVERVIEW.revenueByDeliverySource,
            ...(overviewRes?.data?.revenueByDeliverySource || {})
          }
        });
        setDeliveryStatsProducts(productsRes.data);
        setDeliveryStatsReady(true);
      } catch (err) {
        if (!isCurrent()) return;
        if ([401, 403].includes(Number(err?.response?.status))) setDeliveryStatsReady(false);
        setDeliveryStatsError(
          err.response?.data?.message || 'Impossible de charger les stats de livraison.'
        );
      } finally {
        if (!isCurrent()) return;
        setDeliveryStatsLoading(false);
      }
    },
    [analyticsRange.dateFrom, analyticsRange.dateTo, directGet, isSellerAnalyticsEnabled]
  );

  useEffect(() => {
    fetchDeliveryStats({ showLoading: true });
  }, [fetchDeliveryStats]);

  const handleRefresh = () => {
    if (refreshing || sellerAnalyticsRefreshing) return;
    fetchStats();
    fetchSellerAnalytics();
    fetchDeliveryStats();
  };

  const handleDownloadSellerReport = async () => {
    if (!isSellerAnalyticsEnabled) return;
    setDownloadingSellerReport(true);
    try {
      const response = await directGet('/users/profile/seller-analytics/report', {
        params: {
          dateFrom: analyticsRange.dateFrom || undefined,
          dateTo: analyticsRange.dateTo || undefined
        },
        responseType: 'blob',
        timeout: 30000
      });
      const disposition = response.headers?.['content-disposition'] || '';
      const nameMatch = disposition.match(/filename=\"?([^\";]+)\"?/i);
      const fileName = nameMatch?.[1] || 'hdmarket-seller-analytics.pdf';
      const blobUrl = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      setSellerAnalyticsError(err.response?.data?.message || 'Téléchargement du rapport impossible.');
    } finally {
      setDownloadingSellerReport(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    const loadHistory = async () => {
      if (!user) {
        setSearchHistory([]);
        return;
      }
      setHistoryLoading(true);
      try {
        const { data } = await api.get('/users/search-history');
        if (!mounted) return;
        setSearchHistory(Array.isArray(data) ? data : []);
      } catch (err) {
        if (!mounted) return;
        setSearchHistory([]);
      } finally {
        if (mounted) setHistoryLoading(false);
      }
    };
    loadHistory();
    return () => {
      mounted = false;
    };
  }, [user]);

  const followedShops = useMemo(
    () => (Array.isArray(stats.followedShops) ? stats.followedShops : []),
    [stats.followedShops]
  );

  useEffect(() => {
    if (!user && !loading) {
      navigate('/login');
    }
  }, [user, loading, navigate]);

  useEffect(() => {
    if (!showOrdersModal || !user) return;
    let active = true;

    const loadOrderedProducts = async () => {
      setOrderedLoading(true);
      setOrderedError('');
      try {
        const { data } = await api.get('/orders', { params: { limit: 500 } });
        if (!active) return;
        const orders = Array.isArray(data) ? data : data?.items || [];
        const productMap = new Map();

        orders.forEach((order) => {
          const items = Array.isArray(order.items) ? order.items : [];
          items.forEach((item) => {
            const productId = item.product?._id || item.product || '';
            const title = item.snapshot?.title || item.product?.title || 'Produit';
            const key = productId || title;
            const quantity = Number(item.quantity || 1);
            const price = Number(item.snapshot?.price || item.product?.price || 0);
            const lineTotal = price * quantity;
            const existing = productMap.get(key);
            if (existing) {
              existing.quantity += quantity;
              existing.totalSpent += lineTotal;
              return;
            }
            productMap.set(key, {
              key,
              product: item.product || null,
              title,
              image: item.snapshot?.image || item.product?.images?.[0] || null,
              quantity,
              totalSpent: lineTotal
            });
          });
        });

        const list = Array.from(productMap.values()).sort(
          (a, b) => b.totalSpent - a.totalSpent
        );
        setOrderedProducts(list);
      } catch (err) {
        if (!active) return;
        setOrderedError(
          err.response?.data?.message || 'Impossible de charger les produits commandés.'
        );
        setOrderedProducts([]);
      } finally {
        if (active) {
          setOrderedLoading(false);
        }
      }
    };

    loadOrderedProducts();
    return () => {
      active = false;
    };
  }, [showOrdersModal]);

  useEffect(() => {
    if (!showSalesModal) return;
    let active = true;

    const loadSoldProducts = async () => {
      setSoldLoading(true);
      setSoldError('');
      try {
        const { data } = await api.get('/orders/seller?limit=100');
        if (!active) return;
        const orders = Array.isArray(data) ? data : data?.items || [];
        const productMap = new Map();
        const userIdStr = user?.id || user?._id ? String(user.id || user._id) : null;

        orders.forEach((order) => {
          const items = Array.isArray(order.items) ? order.items : [];
          items.forEach((item) => {
            const itemShopId = item.snapshot?.shopId?._id || item.snapshot?.shopId;
            if (userIdStr && itemShopId && String(itemShopId) !== userIdStr) return;
            const productId = item.product?._id || item.product || '';
            const title = item.snapshot?.title || item.product?.title || 'Produit';
            const key = productId || title;
            const quantity = Number(item.quantity || 1);
            const price = Number(item.snapshot?.price || item.product?.price || 0);
            const lineTotal = price * quantity;
            const existing = productMap.get(key);
            if (existing) {
              existing.quantity += quantity;
              existing.totalEarned += lineTotal;
              return;
            }
            productMap.set(key, {
              key,
              product: item.product || null,
              title,
              image: item.snapshot?.image || item.product?.images?.[0] || null,
              quantity,
              totalEarned: lineTotal
            });
          });
        });

        const list = Array.from(productMap.values()).sort(
          (a, b) => b.totalEarned - a.totalEarned
        );
        setSoldProducts(list);
      } catch (err) {
        if (!active) return;
        setSoldError(
          err.response?.data?.message || 'Impossible de charger les produits vendus.'
        );
        setSoldProducts([]);
      } finally {
        if (active) {
          setSoldLoading(false);
        }
      }
    };

    loadSoldProducts();
    return () => {
      active = false;
    };
  }, [showSalesModal, user]);

  const categoryMax = useMemo(() => {
    return stats.breakdown.categories.reduce((max, item) => Math.max(max, item.count || 0), 0) || 1;
  }, [stats.breakdown.categories]);

  const timeline = useMemo(() => stats.timeline || [], [stats.timeline]);
  const purchaseStats = useMemo(
    () => stats.orders?.purchases || DEFAULT_STATS.orders.purchases,
    [stats.orders]
  );
  const salesStats = useMemo(
    () => stats.orders?.sales || DEFAULT_STATS.orders.sales,
    [stats.orders]
  );
  const performanceModel = useMemo(() => {
    const totalListings = Number(stats.listings.total || 0);
    const approvedListings = Number(stats.listings.approved || 0);
    const rejectedListings = Number(stats.listings.rejected || 0);
    const views = Number(stats.performance.views || sellerAnalytics.summary.views || 0);
    const clicks = Number(stats.performance.clicks || 0);
    const conversionRate = Number(
      sellerAnalytics.summary.conversionRate || stats.performance.conversion || 0
    );
    const salesCount = Number(salesStats.totalCount || sellerAnalytics.summary.orders || 0);
    const cancelledSales = Number(salesStats.byStatus?.cancelled?.count || 0);
    const deliveredSales = Number(salesStats.byStatus?.delivered?.count || 0);
    const deliveryOrders = Number(deliveryStatsOverview.deliveryOrdersCount || 0);
    const freeDeliveryOrders = Number(deliveryStatsOverview.freeDeliveryOrdersCount || 0);
    const approvalRate = totalListings ? (approvedListings / totalListings) * 100 : 0;
    const rejectionRate = totalListings ? (rejectedListings / totalListings) * 100 : 0;
    const clickRate = views ? (clicks / views) * 100 : 0;
    const completionRate = salesCount ? (deliveredSales / salesCount) * 100 : 0;
    const cancellationRate = salesCount ? (cancelledSales / salesCount) * 100 : 0;
    const freeDeliveryRate = deliveryOrders ? (freeDeliveryOrders / deliveryOrders) * 100 : 0;
    // Summary cards use lifetime totals; the date range applies to the sales report below.
    const revenue = Number(salesStats.totalAmount || 0);
    const avgOrderValue = salesCount ? revenue / salesCount : 0;
    const healthScore = Math.round(
      Math.max(
        0,
        Math.min(
          100,
          approvalRate * 0.3 +
            Math.min(conversionRate * 10, 30) +
            Math.max(0, 20 - cancellationRate) +
            Math.min(completionRate * 0.2, 20)
        )
      )
    );

    const priorities = [];
    if (Number(stats.listings.pending || 0) > 0) {
      priorities.push({
        title: 'Valider les annonces en attente',
        detail: `${formatNumber(stats.listings.pending)} annonce(s) attendent une action ou une validation.`
      });
    }
    if (rejectionRate > 10) {
      priorities.push({
        title: 'Réduire les rejets',
        detail: 'Revoyez les photos, descriptions et preuves demandées avant publication.'
      });
    }
    if (views > 50 && conversionRate < 2) {
      priorities.push({
        title: 'Transformer les vues en commandes',
        detail: 'Ajustez prix, photos principales, disponibilité livraison et réponses vendeur.'
      });
    }
    if (cancellationRate > 15) {
      priorities.push({
        title: 'Limiter les annulations',
        detail: 'Confirmez le stock et le délai avant d’accepter les commandes.'
      });
    }
    if (deliveryOrders > 0 && freeDeliveryRate < 20) {
      priorities.push({
        title: 'Tester une livraison plus attractive',
        detail: 'Une offre livraison claire peut augmenter les commandes hors boutique.'
      });
    }

    return {
      approvalRate,
      rejectionRate,
      clickRate,
      conversionRate,
      completionRate,
      cancellationRate,
      freeDeliveryRate,
      healthScore,
      avgOrderValue,
      priorities: priorities.slice(0, 4)
    };
  }, [deliveryStatsOverview, salesStats, sellerAnalytics.summary, stats]);

  if (!user) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full text-center space-y-6">
          <div className="mx-auto w-20 h-20 rounded-2xl bg-neutral-600 flex items-center justify-center shadow-sm">
            <ChartBarIcon className="w-10 h-10 text-white" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-gray-900 mb-2">Accès aux statistiques</h1>
            <p className="text-gray-600">Connectez-vous pour visualiser vos performances et insights personnalisés.</p>
          </div>
          <Link
            to="/login"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-neutral-600 text-white font-semibold hover:bg-neutral-700 shadow-sm hover:shadow-sm transition-all duration-200"
          >
            <ArrowLeftIcon className="w-4 h-4" />
            Se connecter
          </Link>
        </div>
      </div>
    );
  }

  const DebugPanel = () => {
    if (!debugEnabled) return null;
    return (
      <div className="max-w-7xl mx-auto px-4 pt-6">
        <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4 text-xs text-neutral-900 space-y-1">
          <p className="font-semibold">Debug /stats</p>
          <p>userId: {user?._id || user?.id || '—'}</p>
          <p>role: {user?.role || '—'} · accountType: {user?.accountType || '—'}</p>
          <p>token: {user?.token ? 'present' : 'missing'}</p>
          <p>api: {import.meta.env.VITE_API_URL || 'http://localhost:5001/api'}</p>
          <p>lastFetchAt: {lastFetchAt || '—'}</p>
          <p>lastFetchStatus: {lastFetchStatus || '—'}</p>
          <p>lastFetchMs: {lastFetchMs || '—'}</p>
          <p>lastFetchError: {lastFetchError || '—'}</p>
          <p>tip: add `?debug=1` to URL or set `localStorage.hdmarket_debug_stats=1`</p>
        </div>
      </div>
    );
  };

  const deliverySourceLabels = {
    COMMUNE_FREE: 'Commune gratuite',
    COMMUNE_FIXED: 'Commune fixe',
    SHOP_FREE: 'Boutique gratuite',
    PRODUCT_FEE: 'Frais vendeur',
    PICKUP: 'Retrait'
  };

  if (loading) {
    return (
      <div role="status" aria-label="Chargement des statistiques" className={embedded ? "rounded-2xl bg-[#f7f5f0]" : "min-h-screen bg-[#f7f5f0]"}>
        <div className="border-b border-neutral-200 bg-[#f7f5f0]/90">
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-200 animate-pulse" />
              <div>
                <div className="h-3 w-28 rounded bg-neutral-200 animate-pulse mb-2" />
                <div className="h-7 w-40 rounded-lg bg-neutral-200 animate-pulse" />
              </div>
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
          {/* KPI cards */}
          <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rounded-2xl border border-gray-100 bg-white p-5 animate-pulse">
                <div className="flex items-start justify-between">
                  <div className="space-y-3 flex-1">
                    <div className="h-3 w-16 rounded bg-gray-100" />
                    <div className="h-8 w-20 rounded-lg bg-gray-100" />
                    <div className="h-3 w-28 rounded bg-gray-100" />
                  </div>
                  <div className="h-10 w-10 rounded-xl bg-gray-100" />
                </div>
              </div>
            ))}
          </div>
          {/* Engagement grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="rounded-2xl border border-gray-100 bg-white p-4 animate-pulse">
                <div className="h-2 w-14 rounded bg-gray-100 mb-3" />
                <div className="h-6 w-12 rounded-lg bg-gray-100 mb-2" />
                <div className="h-2 w-20 rounded bg-gray-100" />
              </div>
            ))}
          </div>
          {/* Chart + table skeletons */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="rounded-2xl border border-gray-100 bg-white p-6 animate-pulse space-y-4">
                <div className="h-4 w-32 rounded bg-gray-100" />
                <div className="h-48 rounded-xl bg-gray-100" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`profile-statistics min-w-0 flex items-center justify-center px-3 py-8 ${embedded ? "" : "min-h-screen"}`}>
        <DebugPanel />
        <div className="max-w-md w-full bg-white rounded-2xl border border-neutral-200 shadow-sm p-8 text-center">
          <div className="mx-auto w-16 h-16 rounded-full bg-neutral-100 flex items-center justify-center mb-4">
            <XMarkIcon className="w-8 h-8 text-neutral-800" />
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">Erreur de chargement</h2>
          <p className="text-sm text-gray-600 mb-6">{error}</p>
          <button
            onClick={() => fetchStats({ showLoading: true })}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-neutral-600 text-white font-semibold hover:bg-neutral-700 transition-colors"
          >
            Réessayer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="profile-statistics min-w-0 max-w-full space-y-4">
      <DebugPanel />
      <header className="stats-overview min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#c94e00]"><ChartBarIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> Mon activité</p>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-neutral-950 sm:text-2xl">Mes statistiques</h2>
            <p className="mt-1 text-xs leading-5 text-neutral-500">{lastFetchAt ? `Mis à jour ${formatRelativeTime(lastFetchAt)}` : 'Vue d’ensemble de votre activité'}</p>
          </div>
          <button type="button" onClick={handleRefresh} disabled={refreshing} aria-label={refreshing ? 'Actualisation en cours' : 'Actualiser les statistiques'} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 text-sm font-semibold text-neutral-800 disabled:opacity-50">
            <ArrowPathIcon className={`h-4 w-4 ${refreshing ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" /> <span className="hidden sm:inline">{refreshing ? 'Actualisation…' : 'Actualiser'}</span>
          </button>
        </div>
        {lastFetchError && !error ? <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">Actualisation impossible. Les dernières données reçues restent affichées.</p> : null}
      </header>
      <nav aria-label="Sections des statistiques" className="flex min-w-0 flex-wrap gap-1.5">
        {[['stats-summary', 'Vue d’ensemble'], ...(isSellerAnalyticsEnabled ? [['stats-analytics', 'Analyse des ventes']] : []), ['stats-orders', 'Achats & ventes'], ['stats-activity', 'Activité']].map(([id, label]) => <a key={id} href={`#${id}`} className="inline-flex min-h-11 items-center rounded-xl border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 hover:border-orange-300 hover:text-[#c94e00]">{label}</a>)}
        <Link to="/seller/products" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3 text-xs font-semibold text-[#c94e00]"><CubeIcon className="h-4 w-4 shrink-0" aria-hidden="true" />Mes annonces</Link>
      </nav>
      <div className="min-w-0 pb-6">
        <section id="stats-summary" className="scroll-mt-28">
          <div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-sm font-bold text-neutral-900">L’essentiel</h3><span className="rounded-full bg-neutral-100 px-3 py-1 text-[11px] font-medium text-neutral-500">Depuis le début</span></div>
        <div className="mb-5 grid min-w-0 grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <StatCard
            icon={CubeIcon}
            label="Annonces"
            value={formatNumber(stats.listings.total)}
            subtitle={`${formatNumber(stats.listings.approved)} approuvées`}
            accent="default"
          />
          <StatCard
            icon={ShoppingBagIcon}
            label="Commandes"
            value={formatNumber(purchaseStats.totalCount + salesStats.totalCount)}
            subtitle={`${formatNumber(salesStats.totalCount)} ventes · ${formatNumber(purchaseStats.totalCount)} achats`}
            accent="good"
          />
          <StatCard
            icon={EyeIcon}
            label="Visibilité"
            value={formatNumber(stats.performance.views)}
            subtitle={`${Number(performanceModel.clickRate || 0).toFixed(1)}% clics / vues`}
            accent="warning"
          />
          <StatCard
            icon={CurrencyDollarIcon}
            label="Panier moyen"
            value={formatCurrency(performanceModel.avgOrderValue)}
            subtitle="Montant moyen par commande"
            accent="default"
          />
        </div>
        </section>
        <section className="mb-5 grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
          <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6">
            <div className="flex min-w-0 flex-col gap-4">
              <div>
                <p className="text-sm font-semibold text-neutral-500">Santé de votre activité</p>
                <div className="mt-1 flex items-end gap-2">
                  <span className="text-3xl font-bold tabular-nums tracking-tight text-neutral-950">{performanceModel.healthScore}</span>
                  <span className="pb-2 text-sm font-medium text-neutral-500">/100</span>
                </div>
                <p className="mt-1 max-w-xl text-xs leading-5 text-neutral-600">
                  Score basé sur validation des annonces, conversion, commandes livrées et annulations.
                </p>
              </div>
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
                <ProgressRow
                  label="Validation"
                  value={performanceModel.approvalRate}
                  helper={`${formatNumber(stats.listings.approved)} annonces approuvées`}
                  tone={performanceModel.approvalRate >= 70 ? 'good' : 'warning'}
                />
                <ProgressRow
                  label="Conversion"
                  value={performanceModel.conversionRate}
                  helper={`${Number(performanceModel.conversionRate || 0).toFixed(2)}% réel`}
                  tone={performanceModel.conversionRate >= 3 ? 'good' : 'warning'}
                />
                <ProgressRow
                  label="Non annulées"
                  value={Math.max(0, 100 - performanceModel.cancellationRate)}
                  helper={`${Number(performanceModel.cancellationRate || 0).toFixed(1)}% annulées`}
                  tone={performanceModel.cancellationRate <= 10 ? 'good' : 'danger'}
                />
              </div>
            </div>
          </div>

          <InsightCard icon={SparklesIcon} title="Actions prioritaires" to="/seller/products" actionLabel="Ouvrir mes annonces">
            {performanceModel.priorities.length ? (
              <div className="space-y-3">
                {performanceModel.priorities.slice(0, 2).map((item) => (
                  <div key={item.title} className="rounded-xl border border-neutral-100 bg-neutral-50 p-3">
                    <p className="font-semibold text-neutral-950">{item.title}</p>
                    <p className="mt-1 text-xs leading-5 text-neutral-500">{item.detail}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p>Vos indicateurs sont stables. Continuez à publier régulièrement et gardez vos délais de réponse courts.</p>
            )}
          </InsightCard>
        </section>


        {isSellerAnalyticsEnabled && (
          <section id="stats-analytics" className="mb-5 min-w-0 scroll-mt-28 space-y-3">
            <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4">
              <div className="flex min-w-0 flex-col gap-3">
                <div>
                  <h2 className="text-base font-bold text-gray-900">Analyse des ventes</h2>
                  <p className="text-sm text-gray-500">
                    Choisissez une période pour explorer vos ventes et vos revenus.
                  </p>
                </div>
                <div className="grid min-w-0 grid-cols-2 items-end gap-2 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))]">
                  <div className="col-span-2 grid grid-cols-4 gap-1 rounded-xl border border-neutral-200 bg-neutral-50 p-1 sm:col-span-full">
                    {[
                      { label: '7j', days: 7 },
                      { label: '30j', days: 30 },
                      { label: '90j', days: 90 },
                      { label: 'Année', days: 365 }
                    ].map((preset) => {
                      const today = new Date();
                      const presetStart = new Date(today.getTime() - (preset.days - 1) * 24 * 60 * 60 * 1000);
                      const isActive =
                        analyticsRange.dateFrom === formatInputDate(presetStart) &&
                        analyticsRange.dateTo === formatInputDate(today);
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            setAnalyticsRange({
                              dateFrom: formatInputDate(presetStart),
                              dateTo: formatInputDate(today)
                            })
                          }
                          aria-pressed={isActive}
                          className={`min-h-10 min-w-0 rounded-lg px-1 py-2 text-xs font-semibold transition-all ${
                            isActive
                              ? 'bg-[#e85d00] text-white shadow-sm'
                              : 'text-gray-500 hover:bg-white hover:text-gray-700'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <label className="min-w-0 text-xs font-semibold text-gray-600">
                    Du
                    <input
                      type="date"
                      value={analyticsRange.dateFrom}
                      onChange={(event) =>
                        setAnalyticsRange((prev) => ({ ...prev, dateFrom: event.target.value }))
                      }
                      className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-neutral-200 bg-white px-2 py-2 text-xs text-neutral-800"
                    />
                  </label>
                  <label className="min-w-0 text-xs font-semibold text-gray-600">
                    Au
                    <input
                      type="date"
                      value={analyticsRange.dateTo}
                      onChange={(event) =>
                        setAnalyticsRange((prev) => ({ ...prev, dateTo: event.target.value }))
                      }
                      className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-neutral-200 bg-white px-2 py-2 text-xs text-neutral-800"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => { fetchSellerAnalytics(); fetchDeliveryStats(); }}
                    disabled={sellerAnalyticsLoading || sellerAnalyticsRefreshing}
                    className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-2 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-100 disabled:opacity-60"
                  >
                    {sellerAnalyticsRefreshing || sellerAnalyticsLoading ? (
                      <ArrowPathIcon className="h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowPathIcon className="h-4 w-4" />
                    )}
                    Mettre à jour
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSellerReport}
                    disabled={downloadingSellerReport}
                    className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-2 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-100 disabled:opacity-60"
                  >
                    {downloadingSellerReport ? (
                      <ArrowPathIcon className="h-4 w-4 animate-spin" />
                    ) : (
                      <DocumentArrowDownIcon className="h-4 w-4" />
                    )}
                    Télécharger PDF
                  </button>
                </div>
              </div>
              {sellerAnalyticsError ? (
                <p role="status" className="mt-3 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-700">
                  {sellerAnalyticsError}
                </p>
              ) : null}
            </div>

            {sellerAnalyticsLoading ? (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="h-40 animate-pulse rounded-2xl border border-gray-100 bg-white" />
                <div className="h-40 animate-pulse rounded-2xl border border-gray-100 bg-white" />
                <div className="h-64 animate-pulse rounded-2xl border border-gray-100 bg-white lg:col-span-2" />
              </div>
            ) : !sellerAnalyticsReady ? (
              <div role="status" className="rounded-xl border border-neutral-200 bg-white p-4 text-sm text-neutral-600">Statistiques vendeur indisponibles pour cette période.</div>
            ) : (
              <>
                <SellerAnalyticsKpiCards
                  summary={sellerAnalytics.summary}
                  installment={sellerAnalytics.installment}
                  formatCurrency={formatCurrency}
                  formatNumber={formatNumber}
                />

                <div className="min-w-0 space-y-3">
                  <div className="min-w-0 space-y-3" data-user-analytics-primary="">
                    <RevenueByCityChart
                      data={sellerAnalytics.revenueByCity}
                      formatCurrency={formatCurrency}
                      formatNumber={formatNumber}
                    />
                    <TopProductsAnalyticsTable
                      products={sellerAnalytics.topProducts}
                      formatCurrency={formatCurrency}
                    />
                  </div>
                  <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3">
                    <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4">
                      <h3 className="mb-4 text-sm font-semibold text-gray-900">Performance des boosts</h3>
                      <div className="space-y-2 text-sm text-gray-700">
                        <p>
                          Dépense: <span className="font-semibold">{formatCurrency(sellerAnalytics.boost.totalBoostSpend)}</span>
                        </p>
                        <p>
                          Impressions: <span className="font-semibold">{formatNumber(sellerAnalytics.boost.impressions)}</span>
                        </p>
                        <p>
                          Clics: <span className="font-semibold">{formatNumber(sellerAnalytics.boost.clicks)}</span>
                        </p>
                        <p>
                          Taux de clic : <span className="font-semibold">{Number(sellerAnalytics.boost.ctr || 0).toFixed(2)}%</span>
                        </p>
                        <p>
                          Clics convertis en commandes :{' '}
                          <span className="font-semibold">
                            {Number(sellerAnalytics.boost.clickToOrderConversion || 0).toFixed(2)}%
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4">
                      <h3 className="mb-4 text-sm font-semibold text-gray-900">Impact des promotions</h3>
                      <div className="space-y-2 text-sm text-gray-700">
                        <p>
                          Usages: <span className="font-semibold">{formatNumber(sellerAnalytics.promo.usageCount)}</span>
                        </p>
                        <p>
                          Remises: <span className="font-semibold">{formatCurrency(sellerAnalytics.promo.totalDiscountAmount)}</span>
                        </p>
                        <p>
                          Revenu net: <span className="font-semibold">{formatCurrency(sellerAnalytics.promo.netRevenueAfterDiscount)}</span>
                        </p>
                      </div>
                    </div>

                    <PeriodComparisonIndicator
                      comparison={sellerAnalytics.comparison}
                      formatCurrency={formatCurrency}
                      formatNumber={formatNumber}
                    />

                    <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4">
                      <h3 className="mb-4 text-sm font-semibold text-gray-900">Livraison vs retrait</h3>
                      {deliveryStatsLoading ? (
                        <div className="space-y-2">
                          <div className="h-4 w-full animate-pulse rounded bg-gray-100" />
                          <div className="h-4 w-4/5 animate-pulse rounded bg-gray-100" />
                          <div className="h-4 w-3/5 animate-pulse rounded bg-gray-100" />
                        </div>
                      ) : !deliveryStatsReady || deliveryStatsError ? (
                        <p className="text-sm text-neutral-500">Données livraison indisponibles.</p>
                      ) : (
                        <div className="space-y-2 text-sm text-gray-700">
                          <p>
                            Commandes livraison:{' '}
                            <span className="font-semibold">
                              {formatNumber(deliveryStatsOverview.deliveryOrdersCount)} ({Number(deliveryStatsOverview.deliveryRate || 0).toFixed(1)}%)
                            </span>
                          </p>
                          <p>
                            Commandes retrait:{' '}
                            <span className="font-semibold">
                              {formatNumber(deliveryStatsOverview.pickupOrdersCount)} ({Number(deliveryStatsOverview.pickupRate || 0).toFixed(1)}%)
                            </span>
                          </p>
                          <p>
                            Livraison gratuite:{' '}
                            <span className="font-semibold">{formatNumber(deliveryStatsOverview.freeDeliveryOrdersCount)}</span>
                          </p>
                          <p>
                            Frais livraison moyens:{' '}
                            <span className="font-semibold">{formatCurrency(deliveryStatsOverview.avgDeliveryFee)}</span>
                          </p>
                          <p>
                            Frais livraison facturés:{' '}
                            <span className="font-semibold">{formatCurrency(deliveryStatsOverview.totalDeliveryFeesCharged)}</span>
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <SmartSuggestionsPanel suggestions={sellerAnalytics.suggestions} />

                <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4">
                  <h3 className="mb-4 text-sm font-semibold text-gray-900">Impact par source de frais</h3>
                  {deliveryStatsLoading ? <div className="h-20 rounded-xl bg-neutral-50 motion-safe:animate-pulse" role="status" aria-label="Chargement des frais" /> : !deliveryStatsReady || deliveryStatsError ? (
                    <p className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-700">
                      {deliveryStatsError || "Données indisponibles."}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {Object.entries(deliveryStatsOverview.revenueByDeliverySource || {}).map(
                        ([source, meta]) => (
                          <div
                            key={source}
                            className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-2"
                          >
                            <p className="text-xs font-semibold uppercase text-gray-500">
                              {deliverySourceLabels[source] || source}
                            </p>
                            <p className="text-sm font-semibold text-gray-900">
                              {formatNumber(meta?.count || 0)} commandes
                            </p>
                            <p className="text-xs text-gray-600">
                              {formatCurrency(meta?.amount || 0)}
                            </p>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>

                <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4">
                  <h3 className="mb-3 text-sm font-bold text-gray-900">Retrait et livraison par produit</h3>
                  {deliveryStatsLoading ? (
                    <div role="status" aria-label="Chargement des produits" className="h-20 rounded-xl bg-neutral-50 motion-safe:animate-pulse" />
                  ) : !deliveryStatsReady || deliveryStatsError ? (
                    <p className="text-sm text-neutral-500">Données produit indisponibles.</p>
                  ) : deliveryStatsProducts.length === 0 ? (
                    <p className="text-sm text-gray-500">Aucune donnée produit pour cette période.</p>
                  ) : (
                    <ul className="divide-y divide-neutral-100" data-delivery-product-list="">
                      {deliveryStatsProducts.slice(0, 10).map(row => (
                        <li key={row.productId || row.name} className="grid min-w-0 gap-2 py-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] sm:items-center">
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold text-neutral-950">{row.name}</p>
                            <span className="mt-1 inline-block rounded-md bg-neutral-100 px-2 py-1 text-[11px] font-medium text-neutral-700">{row.pickupOnly ? 'Retrait uniquement' : 'Livraison active'}</span>
                          </div>
                          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs sm:grid-cols-3">
                            <div className="min-w-0"><dt className="text-neutral-500">Retrait</dt><dd className="mt-1 break-words font-bold tabular-nums text-neutral-950">{formatNumber(row.ordersCountPickup)}</dd></div>
                            <div className="min-w-0"><dt className="text-neutral-500">Livraison</dt><dd className="mt-1 break-words font-bold tabular-nums text-neutral-950">{formatNumber(row.ordersCountDelivery)}</dd></div>
                            <div className="col-span-2 min-w-0 sm:col-span-1"><dt className="text-neutral-500">Revenu</dt><dd className="mt-1 break-words font-bold tabular-nums text-neutral-950">{formatCurrency(row.revenue || 0)}</dd></div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {/* Orders & Sales Section */}
        <div id="stats-orders" className="scroll-mt-28 grid min-w-0 grid-cols-1 xl:grid-cols-2 gap-3 mb-5">
          {/* Purchases */}
          <div className="min-w-0 bg-white rounded-2xl border border-neutral-200">
            <div className="rounded-t-2xl bg-neutral-50 border-b border-neutral-100 px-3 py-3 sm:px-4">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="shrink-0 p-2 rounded-lg bg-orange-50 text-[#e85d00]">
                    <ShoppingBagIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-gray-900">Mes commandes</h2>
                    <p className="text-sm text-gray-600">{formatNumber(purchaseStats.totalCount)} commande(s)</p>
                  </div>
                </div>
                {purchaseStats.totalItems > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowOrdersModal(true)}
                    className="inline-flex min-h-11 items-center text-xs font-semibold text-[#c94e00] hover:text-neutral-700"
                  >
                    Voir détails
                  </button>
                )}
              </div>
            </div>
            <div className="min-w-0 p-3 sm:p-4">
              <div className="grid min-w-0 grid-cols-2 gap-2 mb-2">
                <MetricCard
                  title="Total dépensé"
                  value={formatCurrency(purchaseStats.totalAmount)}
                  icon={CurrencyDollarIcon}
                  color="indigo"
                />
                <MetricCard
                  title="Acompte versé"
                  value={formatCurrency(purchaseStats.paidAmount)}
                  icon={CheckCircleIcon}
                  color="emerald"
                />
              </div>
              <div className="grid min-w-0 grid-cols-2 gap-2">
                <MetricCard
                  title="Reste à payer"
                  value={formatCurrency(purchaseStats.remainingAmount)}
                  icon={ViewfinderCircleIcon}
                  color="amber"
                />
                <div className="min-w-0 rounded-xl border border-gray-100 bg-gray-50 p-3">
                  <p className="text-xs font-semibold text-gray-700 uppercase tracking-wide mb-2">Statuts</p>
                  <div className="space-y-1 text-xs text-gray-600">
                    <div className="flex min-w-0 justify-between gap-1">
                      <span>En attente:</span>
                      <span className="font-semibold">{formatNumber(purchaseStats.byStatus?.pending?.count || 0)}</span>
                    </div>
                    <div className="flex min-w-0 justify-between gap-1">
                      <span>Confirmées:</span>
                      <span className="font-semibold">{formatNumber(purchaseStats.byStatus?.confirmed?.count || 0)}</span>
                    </div>
                    <div className="flex min-w-0 justify-between gap-1">
                      <span>En cours:</span>
                      <span className="font-semibold">{formatNumber(purchaseStats.byStatus?.delivering?.count || 0)}</span>
                    </div>
                    <div className="flex min-w-0 justify-between gap-1">
                      <span>Livrées:</span>
                      <span className="font-semibold">{formatNumber(purchaseStats.byStatus?.delivered?.count || 0)}</span>
                    </div>
                    <div className="flex min-w-0 justify-between gap-1 pt-1 border-t border-gray-200">
                      <span className="text-neutral-800">Annulées:</span>
                      <span className="font-semibold text-neutral-800">{formatNumber(purchaseStats.byStatus?.cancelled?.count || 0)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Sales */}
          <div className="min-w-0 bg-white rounded-2xl border border-neutral-200">
            <div className="rounded-t-2xl bg-neutral-50 border-b border-neutral-100 px-3 py-3 sm:px-4">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="shrink-0 p-2 rounded-lg bg-orange-50 text-[#e85d00]">
                    <ArrowTrendingUpIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-gray-900">Mes ventes</h2>
                    <p className="text-sm text-gray-600">{formatNumber(salesStats.totalCount)} commande(s)</p>
                  </div>
                </div>
                {salesStats.totalCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSalesModal(true)}
                    className="inline-flex min-h-11 items-center text-xs font-semibold text-[#c94e00] hover:text-neutral-700"
                  >
                    Voir détails
                  </button>
                )}
              </div>
            </div>
            <div className="min-w-0 p-3 sm:p-4">
              <div className="grid min-w-0 grid-cols-2 gap-2 mb-2">
                <MetricCard
                  title="Gains estimés"
                  value={formatCurrency(salesStats.totalAmount)}
                  icon={CurrencyDollarIcon}
                  color="emerald"
                />
                <MetricCard
                  title="Commandes"
                  value={formatNumber(salesStats.totalCount)}
                  icon={CubeIcon}
                  color="purple"
                />
              </div>
              <div className="min-w-0 rounded-xl border border-gray-100 bg-gray-50 p-3">
                <p className="text-xs font-semibold text-gray-700 uppercase tracking-wide mb-3">Répartition par statut</p>
                <div className="grid min-w-0 grid-cols-1 gap-2 text-xs min-[400px]:grid-cols-2">
                  <div className="flex min-w-0 justify-between gap-1 items-center p-2 rounded-lg bg-white">
                    <span className="text-gray-600">En attente</span>
                    <span className="font-bold text-gray-900">{formatNumber(salesStats.byStatus?.pending?.count || 0)}</span>
                  </div>
                  <div className="flex min-w-0 justify-between gap-1 items-center p-2 rounded-lg bg-white">
                    <span className="text-gray-600">Confirmées</span>
                    <span className="font-bold text-gray-900">{formatNumber(salesStats.byStatus?.confirmed?.count || 0)}</span>
                  </div>
                  <div className="flex min-w-0 justify-between gap-1 items-center p-2 rounded-lg bg-white">
                    <span className="text-gray-600">En cours</span>
                    <span className="font-bold text-gray-900">{formatNumber(salesStats.byStatus?.delivering?.count || 0)}</span>
                  </div>
                  <div className="flex min-w-0 justify-between gap-1 items-center p-2 rounded-lg bg-white">
                    <span className="text-gray-600">Livrées</span>
                    <span className="font-bold text-gray-900">{formatNumber(salesStats.byStatus?.delivered?.count || 0)}</span>
                  </div>
                  <div className="flex min-w-0 justify-between gap-1 items-center p-2 rounded-lg bg-neutral-50 border border-neutral-200 min-[400px]:col-span-2">
                    <span className="text-neutral-800 font-semibold">Annulées</span>
                    <span className="font-bold text-red-700">{formatNumber(salesStats.byStatus?.cancelled?.count || 0)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Engagement & Performance */}
        <div className="grid min-w-0 grid-cols-1 xl:grid-cols-2 gap-3 mb-5">
          {/* Followed Shops */}
          <div className="min-w-0 bg-white rounded-2xl border border-neutral-200">
            <div className="rounded-t-2xl bg-neutral-50 border-b border-neutral-100 px-3 py-3 sm:px-4">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="shrink-0 p-2 rounded-lg bg-orange-50 text-[#e85d00]">
                    <BuildingStorefrontIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-gray-900">Boutiques suivies</h2>
                    <p className="text-sm text-gray-600">{formatNumber(stats.engagement.shopsFollowed)} boutique(s)</p>
                  </div>
                </div>
                {followedShops.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowFollowedModal(true)}
                    className="inline-flex min-h-11 items-center text-xs font-semibold text-[#c94e00] hover:text-neutral-700"
                  >
                    Voir toutes
                  </button>
                )}
              </div>
            </div>
            <div className="min-w-0 p-3 sm:p-4">
              {loading ? (
                <div className="space-y-3">
                  {[1, 2].map((item) => (
                    <div key={item} className="h-16 rounded-xl bg-gray-100 animate-pulse" />
                  ))}
                </div>
              ) : followedShops.length ? (
                <div className="space-y-3">
                  {followedShops.slice(0, 3).map((shop) => (
                    <Link
                      key={shop._id || shop.id}
                      to={buildShopPath(shop)}
                      className="flex items-center gap-3 rounded-xl border border-gray-100 p-3 hover:border-neutral-200 hover:bg-neutral-50/50 transition-all group"
                    >
                      <div className="h-12 w-12 rounded-xl bg-gray-100 overflow-hidden flex-shrink-0">
                        {shop.shopLogo ? (
                          <img src={shop.shopLogo} alt={shop.shopName || shop.name} className="h-full w-full object-cover" />
                        ) : (
                          <div className="h-full w-full bg-neutral-100 flex items-center justify-center text-neutral-600 text-sm font-bold">
                            {(shop.shopName || shop.name)?.charAt(0) || 'B'}
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-gray-900 group-hover:text-neutral-600 transition-colors break-words">{shop.shopName || shop.name}</p>
                        <p className="text-xs text-gray-500">
                          {formatNumber(shop.followersCount || 0)} abonné(s)
                        </p>
                      </div>
                      {shop.shopVerified && (
                        <TrophyIcon className="w-5 h-5 text-neutral-600 flex-shrink-0" />
                      )}
                    </Link>
                  ))}
                  {followedShops.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowFollowedModal(true)}
                      className="w-full text-center text-sm font-semibold text-neutral-600 hover:text-neutral-700 py-2"
                    >
                      Voir {followedShops.length - 3} autre(s) boutique(s)
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-center py-8">
                  <BuildingStorefrontIcon className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                  <p className="text-sm text-gray-500 mb-4">Aucune boutique suivie</p>
                  <Link
                    to="/shops/verified"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-600 hover:text-neutral-700"
                  >
                    Explorer les boutiques
                    <ArrowLeftIcon className="w-4 h-4 rotate-180" />
                  </Link>
                </div>
              )}
            </div>
          </div>

          {/* Performance Metrics */}
          <div className="min-w-0 bg-white rounded-2xl border border-neutral-200">
            <div className="rounded-t-2xl bg-neutral-50 border-b border-neutral-100 px-3 py-3 sm:px-4">
              <div className="flex min-w-0 items-center gap-2">
                <div className="shrink-0 p-2 rounded-lg bg-orange-50 text-[#e85d00]">
                  <ChartBarIcon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-gray-900">Performance</h2>
                  <p className="text-sm text-gray-600">Indicateurs clés</p>
                </div>
              </div>
            </div>
            <div className="min-w-0 p-3 sm:p-4">
              <div className="grid min-w-0 grid-cols-2 gap-2">
                <MetricCard
                  title="Taux de conversion"
                  value={`${stats.performance.conversion}%`}
                  subtitle="Basé sur vos annonces"
                  icon={ViewfinderCircleIcon}
                  color="blue"
                />
                <MetricCard
                  title="Commentaires"
                  value={formatNumber(stats.engagement.commentsReceived)}
                  subtitle="Interactions clients"
                  icon={ChatBubbleLeftIcon}
                  color="purple"
                />
                <MetricCard
                  title="Favoris sauvegardés"
                  value={formatNumber(stats.engagement.favoritesSaved)}
                  subtitle="Dans votre liste"
                  icon={HeartIcon}
                  color="rose"
                />
                <div className="min-w-0 rounded-xl border border-neutral-100 bg-neutral-50 p-3">
                  <div className="flex items-center justify-between mb-2">
                    <div className="shrink-0 p-2 rounded-lg bg-orange-50 text-[#e85d00]">
                      <BoltIcon className="w-4 h-4 text-white" />
                    </div>
                  </div>
                  <p className="text-xs font-semibold text-gray-700 uppercase tracking-wide mb-1">Statut annonces</p>
                  <p className="text-sm text-gray-600">
                    {formatNumber(stats.listings.pending)} en attente
                  </p>
                  <p className="text-sm text-gray-600">
                    {formatNumber(stats.listings.rejected)} rejetées
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Categories & Timeline */}
        <div className="grid min-w-0 grid-cols-1 xl:grid-cols-2 gap-3 mb-5">
          {/* Categories */}
          <div className="min-w-0 bg-white rounded-2xl border border-neutral-200">
            <div className="rounded-t-2xl bg-neutral-50 border-b border-neutral-100 px-3 py-3 sm:px-4">
              <div className="flex min-w-0 items-center gap-2">
                <div className="shrink-0 p-2 rounded-lg bg-orange-50 text-[#e85d00]">
                  <ChartBarIcon className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="stats-activity" className="scroll-mt-28 text-lg font-bold text-gray-900">Catégories actives</h2>
                  <p className="text-sm text-gray-600">Répartition de vos annonces</p>
                </div>
              </div>
            </div>
            <div className="min-w-0 p-3 sm:p-4">
              {stats.breakdown.categories.length === 0 ? (
                <div className="text-center py-8">
                  <ChartBarIcon className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                  <p className="text-sm text-gray-500">Publiez des annonces pour voir vos catégories</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {stats.breakdown.categories.map((cat) => (
                    <div key={cat.category} className="space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <span className="min-w-0 break-words font-semibold text-gray-900 capitalize">{cat.category}</span>
                        <span className="shrink-0 text-gray-600 font-bold tabular-nums">{formatNumber(cat.count)}</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-gray-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#e85d00]"
                          style={{ width: `${Math.min((cat.count / categoryMax) * 100, 100)}%` }}
                        ></div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Timeline */}
          <div className="min-w-0 bg-white rounded-2xl border border-neutral-200">
            <div className="rounded-t-2xl bg-neutral-50 border-b border-neutral-100 px-3 py-3 sm:px-4">
              <div className="flex min-w-0 items-center gap-2">
                <div className="shrink-0 p-2 rounded-lg bg-orange-50 text-[#e85d00]">
                  <CalendarIcon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-gray-900">Activité mensuelle</h2>
                  <p className="text-sm text-gray-600">Publications récentes</p>
                </div>
              </div>
            </div>
            <div className="min-w-0 p-3 sm:p-4">
              {timeline.length === 0 ? (
                <div className="text-center py-8">
                  <CalendarIcon className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                  <p className="text-sm text-gray-500">Publiez vos premières annonces</p>
                </div>
              ) : (
                <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2">
                  {timeline.map((item) => (
                    <div key={`${item.year}-${item.month}`} className="min-w-0 rounded-xl border border-gray-100 bg-white p-3 text-left">
                      <p className="text-[11px] font-semibold text-gray-500 mb-1 break-words">{item.label}</p>
                      <p className="text-xl font-bold tabular-nums text-gray-900 mb-1 break-words">{formatNumber(item.count)}</p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
                        <span className="flex items-center gap-1">
                          <HeartIcon className="w-3 h-3 text-neutral-500" />
                          {formatNumber(item.favorites)}
                        </span>
                        <span className="flex items-center gap-1">
                          <ChatBubbleLeftIcon className="w-3 h-3 text-neutral-500" />
                          {formatNumber(item.clicks)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Top Products */}
        {stats.topProducts.length > 0 && (
          <div className="min-w-0 bg-white rounded-2xl border border-neutral-200">
            <div className="rounded-t-2xl bg-neutral-50 border-b border-neutral-100 px-3 py-3 sm:px-4">
              <div className="flex min-w-0 items-center gap-2">
                    <div className="shrink-0 p-2 rounded-lg bg-orange-50 text-[#e85d00]">
                  <StarIcon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-gray-900">Meilleures annonces</h2>
                  <p className="text-sm text-gray-600">Vos produits les plus performants</p>
                </div>
              </div>
            </div>
            <div className="min-w-0 p-3 sm:p-4">
              <div className="space-y-4">
                {stats.topProducts.map((product, index) => (
                  <div
                    key={product._id}
                    className="grid min-w-0 grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-2 rounded-xl border border-gray-100 p-2.5 sm:grid-cols-[auto_auto_minmax(0,1fr)_auto] sm:gap-3 group"
                  >
                    <div className="flex-shrink-0">
                      <div className="w-7 h-7 rounded-md bg-neutral-100 flex items-center justify-center text-neutral-700 font-semibold text-xs tabular-nums">
                        #{index + 1}
                      </div>
                    </div>
                    <img
                      src={product.image || '/api/placeholder/80/80'}
                      alt={product.title}
                      className="h-12 w-12 shrink-0 rounded-lg object-cover border border-gray-200 sm:h-14 sm:w-14"
                    />
                    <div className="flex-1 min-w-0">
                      <Link
                        to={buildProductPath(product)}
                        className="font-semibold text-gray-900 hover:text-neutral-600 transition-colors block break-words"
                      >
                        {product.title}
                      </Link>
                      <p className="text-xs text-gray-500 capitalize break-words">{product.category || 'Sans catégorie'}</p>
                      <p className="break-words text-sm font-bold tabular-nums text-gray-900 mt-1">
                        {formatCurrency(product.price || 0)}
                      </p>
                    </div>
                    <div className="col-start-3 flex min-w-0 flex-wrap items-center gap-3 text-xs sm:col-start-auto">
                      <div className="flex items-center gap-1 text-neutral-600">
                        <HeartIcon className="w-4 h-4" />
                        <span className="font-semibold">{formatNumber(product.favorites)}</span>
                      </div>
                      <div className="flex items-center gap-1 text-neutral-600">
                        <ChatBubbleLeftIcon className="w-4 h-4" />
                        <span className="font-semibold">{formatNumber(product.whatsappClicks)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Followed Shops Modal */}
      <BaseModal
        isOpen={showFollowedModal}
        onClose={() => setShowFollowedModal(false)}
        size="xl"
        mobileSheet
        ariaLabel="Boutiques suivies"
        panelClassName="profile-statistics sm:max-w-3xl max-h-[90vh]" swipeToDismiss
      >
            {/* Modal Header */}
            <div className="bg-white border-b border-neutral-200 text-neutral-950 px-3 py-3 sm:px-5 sm:py-4">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="shrink-0 p-2.5 rounded-xl bg-orange-50 text-[#e85d00]">
                    <BuildingStorefrontIcon className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-neutral-600">Boutiques suivies</p>
                    <h3 className="text-base font-bold break-words mt-1">
                      {followedShops.length ? `${followedShops.length} boutique(s)` : 'Aucune boutique suivie'}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFollowedModal(false)}
                  className="h-11 w-11 shrink-0 rounded-xl bg-neutral-50 border border-neutral-200 flex items-center justify-center text-neutral-700 hover:bg-neutral-100"
                  aria-label="Fermer"
                >
                  <XMarkIcon className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-5">
              {loading ? (
                <div className="space-y-4">
                  {[1, 2, 3, 4].map((item) => (
                    <div key={item} className="h-20 rounded-xl bg-gray-100 animate-pulse" />
                  ))}
                </div>
              ) : followedShops.length ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  {followedShops.map((shop) => (
                    <Link
                      key={shop._id || shop.id}
                      to={buildShopPath(shop)}
                      className="group flex min-w-0 items-center gap-2 rounded-xl border border-gray-100 bg-white p-2.5 transition-colors hover:border-neutral-300"
                      onClick={() => setShowFollowedModal(false)}
                    >
                      <div className="relative flex-shrink-0">
                        <div className="h-12 w-12 rounded-lg bg-gray-100 overflow-hidden ring-2 ring-gray-100 group-hover:ring-neutral-200 transition-all">
                          {shop.shopLogo ? (
                            <img src={shop.shopLogo} alt={shop.shopName || shop.name} className="h-full w-full object-cover" />
                          ) : (
                            <div className="h-full w-full bg-neutral-100 flex items-center justify-center text-neutral-600 text-lg font-bold">
                              {(shop.shopName || shop.name)?.charAt(0) || 'B'}
                            </div>
                          )}
                        </div>
                        {shop.shopVerified && (
                          <div className="absolute -top-1 -right-1 p-1 bg-white rounded-full shadow-md">
                            <TrophyIcon className="w-4 h-4 text-neutral-600" />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-gray-900 break-words group-hover:text-neutral-600 transition-colors">{shop.shopName || shop.name}</p>
                        <div className="flex items-center gap-3 mt-1 flex-wrap">
                          {shop.city && (
                            <div className="flex items-center gap-1">
                              <MapPinIcon className="w-3 h-3 text-gray-400" />
                              <p className="text-xs text-gray-500">{shop.city}</p>
                            </div>
                          )}
                          <div className="flex items-center gap-1">
                            <UsersIcon className="w-3 h-3 text-gray-400" />
                            <p className="text-xs text-gray-500">
                              {formatNumber(shop.followersCount || 0)} abonné(s)
                            </p>
                          </div>
                        </div>
                      </div>
                      <ArrowLeftIcon className="w-5 h-5 text-gray-300 group-hover:text-neutral-600 rotate-180 transition-colors flex-shrink-0" />
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="text-center py-12">
                  <div className="mx-auto w-20 h-20 rounded-2xl bg-neutral-100 flex items-center justify-center mb-4">
                    <BuildingStorefrontIcon className="w-10 h-10 text-neutral-600" />
                  </div>
                  <h4 className="text-lg font-bold text-gray-900 mb-2">Aucune boutique suivie</h4>
                  <p className="text-sm text-gray-500 mb-6">Commencez à suivre vos boutiques préférées pour les retrouver facilement</p>
                  <Link
                    to="/shops/verified"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-neutral-600 text-white font-semibold hover:bg-neutral-700 shadow-sm hover:shadow-sm transition-all"
                    onClick={() => setShowFollowedModal(false)}
                  >
                    <BuildingStorefrontIcon className="w-4 h-4" />
                    Explorer les boutiques
                  </Link>
                </div>
              )}
            </div>
      </BaseModal>

      {/* Ordered Products Modal */}
      <BaseModal
        isOpen={showOrdersModal}
        onClose={() => setShowOrdersModal(false)}
        size="xl"
        mobileSheet
        ariaLabel="Produits commandés"
        panelClassName="profile-statistics sm:max-w-4xl max-h-[90vh]" swipeToDismiss
      >
            {/* Modal Header */}
            <div className="bg-white border-b border-neutral-200 text-neutral-950 px-3 py-3 sm:px-5 sm:py-4">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="shrink-0 p-2.5 rounded-xl bg-orange-50 text-[#e85d00]">
                    <ShoppingBagIcon className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-neutral-600">Produits commandés</p>
                    <h3 className="text-base font-bold break-words mt-1">
                      {purchaseStats.totalItems
                        ? `${formatNumber(purchaseStats.totalItems)} produit(s)`
                        : 'Aucun produit commandé'}
                    </h3>
                    <p className="text-xs text-neutral-600 break-words mt-1">
                      Total dépensé: {formatCurrency(purchaseStats.totalAmount)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOrdersModal(false)}
                  className="h-11 w-11 shrink-0 rounded-xl bg-neutral-50 border border-neutral-200 flex items-center justify-center text-neutral-700 hover:bg-neutral-100"
                  aria-label="Fermer"
                >
                  <XMarkIcon className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-5">
              {orderedLoading ? (
                <div className="space-y-4">
                  {[1, 2, 3, 4, 5].map((item) => (
                    <div key={item} className="h-20 rounded-xl bg-gray-100 animate-pulse" />
                  ))}
                </div>
              ) : orderedError ? (
                <div className="text-center py-12">
                  <div className="mx-auto w-16 h-16 rounded-full bg-neutral-100 flex items-center justify-center mb-4">
                    <XMarkIcon className="w-8 h-8 text-neutral-800" />
                  </div>
                  <h4 className="text-lg font-bold text-gray-900 mb-2">Erreur de chargement</h4>
                  <p className="text-sm text-neutral-800">{orderedError}</p>
                </div>
              ) : orderedProducts.length ? (
                <div className="space-y-3">
                  {orderedProducts.map((product, index) => {
                    const content = (
                      <div className="group flex min-w-0 items-center gap-2 rounded-xl border border-gray-100 bg-white p-2.5 transition-colors hover:border-neutral-300">
                        <div className="flex-shrink-0">
                          <div className="w-7 h-7 rounded-md bg-neutral-100 flex items-center justify-center text-neutral-700 font-semibold text-xs tabular-nums">
                            #{index + 1}
                          </div>
                        </div>
                        <div className="h-12 w-12 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0 ring-2 ring-gray-100 group-hover:ring-neutral-200 transition-all">
                          {product.image ? (
                            <img src={product.image} alt={product.title} className="h-full w-full object-cover" />
                          ) : (
                            <div className="h-full w-full bg-neutral-100 flex items-center justify-center text-neutral-600 text-sm font-bold">
                              {product.title?.charAt(0) || 'P'}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-gray-900 break-words group-hover:text-neutral-600 transition-colors">{product.title}</p>
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-gray-500">
                            <span className="flex items-center gap-1">
                              <CubeIcon className="w-3 h-3" />
                              {formatNumber(product.quantity)} article(s)
                            </span>
                            <span className="flex items-center gap-1">
                              <CurrencyDollarIcon className="w-3 h-3" />
                              {formatCurrency(product.totalSpent)}
                            </span>
                          </div>
                        </div>
                        {product.product && (
                          <ArrowLeftIcon className="w-5 h-5 text-gray-300 group-hover:text-neutral-600 rotate-180 transition-colors flex-shrink-0" />
                        )}
                      </div>
                    );

                    if (!product.product) {
                      return <div key={product.key}>{content}</div>;
                    }

                    return (
                      <Link
                        key={product.key}
                        to={buildProductPath(product.product)}
                        className="block"
                      >
                        {content}
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-12">
                  <div className="mx-auto w-20 h-20 rounded-2xl bg-neutral-100 flex items-center justify-center mb-4">
                    <ShoppingBagIcon className="w-10 h-10 text-neutral-600" />
                  </div>
                  <h4 className="text-lg font-bold text-gray-900 mb-2">Aucun produit commandé</h4>
                  <p className="text-sm text-gray-500 mb-6">Vos produits commandés apparaîtront ici</p>
                  <Link
                    to="/orders"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-neutral-600 text-white font-semibold hover:bg-neutral-700 shadow-sm hover:shadow-sm transition-all"
                    onClick={() => setShowOrdersModal(false)}
                  >
                    <ShoppingBagIcon className="w-4 h-4" />
                    Voir mes commandes
                  </Link>
                </div>
              )}
            </div>
      </BaseModal>

      {/* Sold Products Modal */}
      <BaseModal
        isOpen={showSalesModal}
        onClose={() => setShowSalesModal(false)}
        size="xl"
        mobileSheet
        ariaLabel="Produits vendus"
        panelClassName="profile-statistics sm:max-w-4xl max-h-[90vh]" swipeToDismiss
      >
            {/* Modal Header */}
            <div className="bg-white border-b border-neutral-200 text-neutral-950 px-3 py-3 sm:px-5 sm:py-4">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="shrink-0 p-2.5 rounded-xl bg-orange-50 text-[#e85d00]">
                    <ArrowTrendingUpIcon className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-neutral-600">Produits vendus</p>
                    <h3 className="text-base font-bold break-words mt-1">
                      {salesStats.totalCount
                        ? `${formatNumber(salesStats.totalCount)} commande(s)`
                        : 'Aucune vente'}
                    </h3>
                    <p className="text-xs text-neutral-600 break-words mt-1">
                      Gains estimés: {formatCurrency(salesStats.totalAmount)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSalesModal(false)}
                  className="h-11 w-11 shrink-0 rounded-xl bg-neutral-50 border border-neutral-200 flex items-center justify-center text-neutral-700 hover:bg-neutral-100"
                  aria-label="Fermer"
                >
                  <XMarkIcon className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-5">
              {soldLoading ? (
                <div className="space-y-4">
                  {[1, 2, 3, 4, 5].map((item) => (
                    <div key={item} className="h-20 rounded-xl bg-gray-100 animate-pulse" />
                  ))}
                </div>
              ) : soldError ? (
                <div className="text-center py-12">
                  <div className="mx-auto w-16 h-16 rounded-full bg-neutral-100 flex items-center justify-center mb-4">
                    <XMarkIcon className="w-8 h-8 text-neutral-800" />
                  </div>
                  <h4 className="text-lg font-bold text-gray-900 mb-2">Erreur de chargement</h4>
                  <p className="text-sm text-neutral-800">{soldError}</p>
                </div>
              ) : soldProducts.length ? (
                <div className="space-y-3">
                  {soldProducts.map((product, index) => {
                    const content = (
                      <div className="group flex min-w-0 items-center gap-2 rounded-xl border border-gray-100 bg-white p-2.5 transition-colors hover:border-neutral-300">
                        <div className="flex-shrink-0">
                          <div className="w-7 h-7 rounded-md bg-neutral-100 flex items-center justify-center text-neutral-700 font-semibold text-xs tabular-nums">
                            #{index + 1}
                          </div>
                        </div>
                        <div className="h-12 w-12 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0 ring-2 ring-gray-100 group-hover:ring-neutral-200 transition-all">
                          {product.image ? (
                            <img src={product.image} alt={product.title} className="h-full w-full object-cover" />
                          ) : (
                            <div className="h-full w-full bg-neutral-100 flex items-center justify-center text-neutral-600 text-sm font-bold">
                              {product.title?.charAt(0) || 'P'}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-gray-900 break-words group-hover:text-neutral-600 transition-colors">{product.title}</p>
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-gray-500">
                            <span className="flex items-center gap-1">
                              <CubeIcon className="w-3 h-3" />
                              {formatNumber(product.quantity)} article(s)
                            </span>
                            <span className="flex items-center gap-1 font-semibold text-neutral-600">
                              <CurrencyDollarIcon className="w-3 h-3" />
                              {formatCurrency(product.totalEarned)}
                            </span>
                          </div>
                        </div>
                        {product.product && (
                          <ArrowLeftIcon className="w-5 h-5 text-gray-300 group-hover:text-neutral-600 rotate-180 transition-colors flex-shrink-0" />
                        )}
                      </div>
                    );

                    if (!product.product) {
                      return <div key={product.key}>{content}</div>;
                    }

                    return (
                      <Link
                        key={product.key}
                        to={buildProductPath(product.product)}
                        className="block"
                      >
                        {content}
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-12">
                  <div className="mx-auto w-20 h-20 rounded-2xl bg-neutral-100 flex items-center justify-center mb-4">
                    <ArrowTrendingUpIcon className="w-10 h-10 text-neutral-600" />
                  </div>
                  <h4 className="text-lg font-bold text-gray-900 mb-2">Aucun produit vendu</h4>
                  <p className="text-sm text-gray-500 mb-6">Vos produits vendus apparaîtront ici une fois que vous recevrez des commandes</p>
                  <Link
                    to="/seller/orders"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-neutral-600 text-white font-semibold hover:bg-neutral-700 shadow-sm hover:shadow-sm transition-all"
                    onClick={() => setShowSalesModal(false)}
                  >
                    <ArrowTrendingUpIcon className="w-4 h-4" />
                    Voir mes ventes
                  </Link>
                </div>
              )}
            </div>
      </BaseModal>
    </div>
  );
}
