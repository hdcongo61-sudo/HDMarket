import CatalogRefreshControl from '../components/ui/CatalogRefreshControl';
import useCatalogCacheScope from '../hooks/useCatalogCacheScope';
import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { mergeShopProducts, nextCatalogPage } from '../utils/shopCatalog';
import { loadRecentProductViews } from '../utils/recentViews';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowTrendingUpIcon, BuildingStorefrontIcon, CalendarIcon, ChatBubbleLeftIcon, ClockIcon, CubeIcon, PaperAirplaneIcon, ShieldCheckIcon, StarIcon, UsersIcon } from '@heroicons/react/24/outline';
import api, { getApiErrorMessage, isApiPossiblyCommittedError } from '../services/api';
import AuthContext from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useAppSettings } from '../context/AppSettingsContext';
import { useShopProfileLoad } from '../context/ShopProfileLoadContext';
import AppLoader from '../components/AppLoader';
import NetworkFallbackCard from '../components/ui/NetworkFallbackCard';
import useIsMobile from '../hooks/useIsMobile';
import useNetworkProfile from '../hooks/useNetworkProfile';
import { setPendingAction } from '../utils/pendingAction';
import { buildShopPath, buildShopShareUrl, getCanonicalShopSlug, getShopLinkIdentifier, isGeneratedTimestampSlug } from '../utils/links';
import { buildShopWhatsappLink } from '../utils/whatsapp';
import ShopOwnerTools from '../components/shop/ShopOwnerTools';
import ShopHero from '../components/shop/ShopHero';
import ShopImageViewer from '../components/shop/ShopImageViewer';
import ShopStickyHeader from '../components/shop/ShopStickyHeader';
import ShopAnnouncementBar from '../components/shop/ShopAnnouncementBar';
import ShopPromoBanner from '../components/shop/ShopPromoBanner';
import ShopQuickInfo from '../components/shop/ShopQuickInfo';
import ShopOpeningHoursCard from '../components/shop/ShopOpeningHoursCard';
import ShopActionsCard from '../components/shop/ShopActionsCard';
import ShopProductsSection from '../components/shop/ShopProductsSection';
import ShopAboutSection from '../components/shop/ShopAboutSection';
import ShopVideosSection from '../components/shop/ShopVideosSection';
import ShopReviewsSection from '../components/shop/ShopReviewsSection';
import ShopNotFound from '../components/shop/ShopNotFound';
import ShopLoadingSkeleton from '../components/shop/ShopLoadingSkeleton';
import ShopBottomActions from '../components/shop/ShopBottomActions';
import {
  buildAppleDirectionsUrl,
  buildGoogleDirectionsUrl,
  buildGoogleEmbedUrl,
  buildOsmDirectionsUrl,
  buildOsmEmbedUrl,
  coerceFlag,
  formatCount,
  getOpeningSummary,
  getTimeZone,
  parseGeoPoint,
  readShopSnapshot,
  writeShopSnapshot
} from '../components/shop/shopProfileHelpers';

const formatPercentLabel = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  if (parsed <= 1) return `${Math.round(parsed * 100)}%`;
  return `${Math.round(parsed)}%`;
};

const SHOP_THEME_COLOR = '#FF5000';
const SHOP_THEME_CONTRAST = '#FFFFFF';

const haversineDistanceKm = (from, to) => {
  if (!from || !to) return null;
  const toRad = (value) => (value * Math.PI) / 180;
  const earthRadius = 6371;
  const dLat = toRad(to.latitude - from.latitude);
  const dLon = toRad(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(from.latitude)) *
      Math.cos(toRad(to.latitude)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadius * c;
};

export default function ShopProfile() {
  const { slug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, updateUser } = useContext(AuthContext);
  const cacheScope = useCatalogCacheScope();
  const { showToast } = useToast();
  const { runtime, t, isFeatureEnabled } = useAppSettings();
  const shopLoad = useShopProfileLoad();
  const isMobile = useIsMobile(767);
  const {
    offline,
    rapid3GActive,
    compactProductsPageSize
  } =
    useNetworkProfile();

  const [activeCategory, setActiveCategory] = useState('all');
  const [promoOnly, setPromoOnly] = useState(false);
  const [productFeed, setProductFeed] = useState('all');
  const [productSearch, setProductSearch] = useState('');
  const [previewShop, setPreviewShop] = useState(false);
  const [shopImage, setShopImage] = useState(null);
  useEffect(() => setShopImage(null), [slug]);
  const [term, setTerm] = useState('');
  const [filters, setFilters] = useState({});
  const recentIds = useMemo(() => loadRecentProductViews(user?._id || user?.id || null)
    .map(view => String(view.id)).filter(id => /^[a-f0-9]{24}$/i.test(id)).slice(0, 30), [user?._id, user?.id, slug]);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(productSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [productSearch]);
  const catalogParams = {
    ...filters,
    ...(productFeed === 'recent' && { ids: recentIds.join(',') }),
    ...(term && { q: term }),
    ...(activeCategory !== 'all' && { category: activeCategory }),
    ...(promoOnly && { promo: '1' }),
    ...(productFeed !== 'all' && { feed: productFeed })
  };
  const filtering = Object.keys(catalogParams).length > 0;
  const [reviewForm, setReviewForm] = useState({ rating: 0, comment: '' });
  const [reviewSuccess, setReviewSuccess] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [isEditingReview, setIsEditingReview] = useState(true);
  const [showCommentsModal, setShowCommentsModal] = useState(false);
  const [viewerLocation, setViewerLocation] = useState(null);
  const [distanceKm, setDistanceKm] = useState(null);
  const [distanceLoading, setDistanceLoading] = useState(false);
  const [distanceError, setDistanceError] = useState('');
  const [shopLoaderTimedOut, setShopLoaderTimedOut] = useState(false);

  const mapProvider = useMemo(() => {
    const normalized = String(runtime?.map_provider || runtime?.mapProvider || '')
      .trim()
      .toLowerCase();
    return normalized === 'google' ? 'google' : 'osm';
  }, [runtime?.map_provider, runtime?.mapProvider]);

  useEffect(() => {
    if (!shopLoad) return;
    shopLoad.setShopLogo?.('');
    shopLoad.setShopName?.('');
    shopLoad.setShopProfileLoading?.(true);
  }, [shopLoad, slug]);

  const shopQuery = useQuery({
    queryKey: ['shop-profile', slug, rapid3GActive ? 'rapid3g' : 'default', cacheScope],
    enabled: Boolean(slug && cacheScope),
    initialData: () => cacheScope ? readShopSnapshot(slug, cacheScope) : undefined,
    initialDataUpdatedAt: 0,
    refetchOnMount: 'always',
    staleTime: 30 * 1000,
    gcTime: 10 * 60 * 1000,
    queryFn: async ({ signal }) => {
      const pageLimit = rapid3GActive ? Math.min(50, Math.max(12, Number(compactProductsPageSize || 8) * 2)) : 36;
      const cachedShopId = isGeneratedTimestampSlug(slug) ? readShopSnapshot(slug, cacheScope)?.shop?._id : null;
      const shopRequestId = cachedShopId || slug;
      const requestOptions = {
        skipCache: true, signal, silentGlobalError: true,
        headers: { 'x-skip-cache': '1' }
      };

      const { data: firstPageData } = await api.get(`/shops/${shopRequestId}`, {
        ...requestOptions,
        params: { page: 1, limit: pageLimit, summary: '1' }
      });

      signal.throwIfAborted?.();
      writeShopSnapshot(slug, firstPageData, cacheScope);
      return firstPageData;
    }
  });

  const shop = shopQuery.data?.shop || null;
  const shopColor = /^#[a-f0-9]{6}$/i.test(shop?.shopColor) ? shop.shopColor : SHOP_THEME_COLOR;
  const rgb = [1, 3, 5].map(i => parseInt(shopColor.slice(i, i + 2), 16));
  const shopColorContrast = rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114 > 155 ? '#171717' : SHOP_THEME_CONTRAST;
  const catalog = shopQuery.data?.catalog;
  const pagination = shopQuery.data?.pagination;
  const firstExtraPage = nextCatalogPage({ pagination });
  const moreProducts = useInfiniteQuery({
    queryKey: ['shop-more-products', shop?._id, slug, pagination?.limit, firstExtraPage, pagination?.total, cacheScope, catalogParams],
    enabled: Boolean(cacheScope && filtering && shop?._id),
    initialPageParam: filtering ? 1 : firstExtraPage,
    getNextPageParam: nextCatalogPage,
    retry: 1,
    gcTime: 0,
    queryFn: async ({ pageParam, signal }) => {
      const { data } = await api.get('/shops/' + encodeURIComponent(shop._id), {
        params: { ...catalogParams, catalogOnly: '1', page: pageParam, limit: pagination?.limit || 36 }, signal, skipCache: true, silentGlobalError: true
      });
      if (Number(data?.pagination?.page) !== pageParam || !Array.isArray(data.products)) {
        throw new Error('Page de produits indisponible');
      }
      return { products: data.products, pagination: data.pagination };
    }
  });
  const products = shopQuery.data?.products || [];
  const displayProducts = useMemo(() => mergeShopProducts(
    filtering ? [] : shopQuery.data?.products || [], moreProducts.data?.pages
  ), [filtering, shopQuery.data?.products, moreProducts.data?.pages]);
  const resultCount = filtering ? moreProducts.data?.pages[0]?.pagination?.total : pagination?.total;
  const refreshCatalog = async () => {
    if (navigator.onLine === false) return;
    await Promise.allSettled([
      shopQuery.refetch(),
      moreProducts.data || filtering ? moreProducts.refetch() : Promise.resolve()
    ]);
  };
  const recentReviews = useMemo(
    () => (Array.isArray(shopQuery.data?.recentReviews) ? shopQuery.data.recentReviews : []),
    [shopQuery.data?.recentReviews]
  );

  useEffect(() => {
    if (!shopLoad) return;
    const loading = Boolean(shopQuery.isLoading || shopQuery.isFetching) && !shop;
    shopLoad.setShopProfileLoading?.(loading);
  }, [shop, shopLoad, shopQuery.isFetching, shopQuery.isLoading]);

  useEffect(() => {
    if (!shopLoad || !shop) return;
    shopLoad.setShopLogo?.(shop.shopLogo || '');
    shopLoad.setShopName?.(shop.shopName || '');
  }, [shop?.shopLogo, shop?.shopName, shop, shopLoad]);

  useEffect(
    () => () => {
      shopLoad?.setShopProfileLoading?.(false);
    },
    [shopLoad]
  );

  useEffect(() => {
    // Canonicalize only fresh, successfully resolved server data. Keep old ID
    // and alias URLs valid, retain query/anchor/navigation state, and seed the
    // canonical view so the replacement doesn't flash an empty shop.
    const canonicalSlug = getCanonicalShopSlug(shop);
    if (!shopQuery.isSuccess || !shopQuery.isFetchedAfterMount || shopQuery.isFetching ||
        !canonicalSlug || canonicalSlug === slug) return;
    const key = ['shop-profile', canonicalSlug, rapid3GActive ? 'rapid3g' : 'default', cacheScope];
    queryClient.setQueryData(key, shopQuery.data);
    writeShopSnapshot(canonicalSlug, shopQuery.data, cacheScope);
    navigate(
      `${buildShopPath({ slug: canonicalSlug })}${location.search}${location.hash}`,
      { replace: true, state: location.state, preventScrollReset: true }
    );
  }, [navigate, queryClient, shop, slug, shopQuery.data, shopQuery.isSuccess, shopQuery.isFetchedAfterMount,
      shopQuery.isFetching, rapid3GActive, cacheScope, location.search, location.hash, location.state]);

  const shopIdentifier = getShopLinkIdentifier(shop) || slug;
  const shopProfileQueryKey = useMemo(
    () => ['shop-profile', slug, rapid3GActive ? 'rapid3g' : 'default', cacheScope],
    [rapid3GActive, slug, cacheScope]
  );
  const userScopeId = user?._id || user?.id;
  const introVideo = useMutation({
    mutationFn: videoId => api.patch('/shops/me/intro-video', { videoId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: shopProfileQueryKey }),
    onError: () => showToast('Vidéo indisponible.', { variant: 'error' })
  });
  const featureProduct = useMutation({
    mutationFn: product => api.patch('/shops/me/featured/' + product._id, { featured: !product.shopFeatured }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: shopProfileQueryKey }),
        moreProducts.data ? moreProducts.refetch() : Promise.resolve()
      ]);
    },
    onError: () => showToast('Impossible de modifier la sélection.', { variant: 'error' })
  });

  const userReviewQuery = useQuery({
    queryKey: ['shop-user-review', shopIdentifier, userScopeId],
    enabled: Boolean(shopIdentifier && userScopeId),
    staleTime: 15 * 1000,
    queryFn: async () => {
      const { data } = await api.get(`/shops/${shopIdentifier}/reviews/user`, {
        skipCache: true,
        headers: { 'x-skip-cache': '1' }
      });
      return data;
    }
  });

  const reviewId = new URLSearchParams(location.search).get('reviewId') || '';
  const reviewPages = useInfiniteQuery({
    queryKey: ['shop-reviews', shopIdentifier, 'all', reviewId],
    enabled: Boolean(showCommentsModal && shopIdentifier),
    initialPageParam: 1,
    getNextPageParam: nextCatalogPage,
    staleTime: 20000,
    queryFn: async ({ pageParam, signal }) => {
      const { data } = await api.get(`/shops/${shopIdentifier}/reviews`, {
        params: { page: pageParam, limit: 20, reviewId: pageParam === 1 && reviewId || undefined },
        signal, skipCache: true
      });
      return data;
    }
  });
  const allCommentsQuery = {
    ...reviewPages,
    data: Array.from(new Map((reviewPages.data?.pages || []).flatMap(page =>
      [page.focusedReview, ...(page.reviews || [])].filter(Boolean).map(review => [review._id, review])
    )).values())
  };

  const currentUserReview = userReviewQuery.data || null;

  useEffect(() => {
    if (currentUserReview) {
      setReviewForm({
        rating: Number(currentUserReview.rating || 0),
        comment: currentUserReview.comment || ''
      });
      setIsEditingReview(!Boolean(currentUserReview.comment?.trim()));
      return;
    }
    setReviewForm({ rating: 0, comment: '' });
    setIsEditingReview(true);
  }, [currentUserReview?._id, currentUserReview?.rating, currentUserReview?.comment]);

  useEffect(() => {
    setActiveCategory('all');
    setPromoOnly(false);
    setProductFeed('all');
    setProductSearch('');
    setPreviewShop(false);
    setTerm('');
    setFilters({});
    setReviewSuccess('');
    setReviewError('');
  }, [slug]);

  useEffect(() => {
    if (!shop) return;
    const params = new URLSearchParams(location.search);
    const reviewId = String(params.get('reviewId') || '').trim();
    const rawTarget = String(params.get('section') || location.hash || '').trim().toLowerCase();
    const targetId = rawTarget.replace(/^#/, '');
    if (!targetId && !reviewId) return;

    if (targetId === 'reviews' || reviewId) {
      if (reviewId) setShowCommentsModal(true);
      const reviewsNode = document.getElementById('reviews');
      if (reviewsNode) {
        setTimeout(() => {
          reviewsNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    } else if (targetId === 'products') {
      const productsNode = document.getElementById('products');
      if (productsNode) {
        setTimeout(() => {
          productsNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    }
  }, [location.hash, location.search, shop]);

  const categoryCounts = useMemo(() => {
    if (catalog?.groups) return Object.fromEntries(catalog.groups.filter(g => g._id).map(g => [g._id, g.count]));
    const counts = Object.create(null);
    for (const product of products) if (product.category) counts[product.category] = (counts[product.category] || 0) + 1;
    return counts;
  }, [catalog, products]);
  const categories = Object.keys(categoryCounts).sort((a, b) => categoryCounts[b] - categoryCounts[a]);
  const hasPromoProducts = catalog ? catalog.promoted > 0 : products.some(p => p.hasActivePromo);
  const promoProduct = useMemo(
    () => products.find((product) => Boolean(product?.hasActivePromo)) || null,
    [products]
  );

  const handleViewPromos = useCallback(() => {
    setProductFeed('all');
    setActiveCategory('all');
    setPromoOnly(true);
    const node = document.getElementById('products');
    if (node) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const isFollowing = useMemo(() => {
    if (!shop?._id || !Array.isArray(user?.followingShops)) return false;
    return user.followingShops.some((entry) => String(entry) === String(shop._id));
  }, [shop?._id, user?.followingShops]);

  const viewerUserId = user?._id || user?.id || null;
  const isOwnShop = useMemo(
    () => Boolean(viewerUserId && shop?._id && String(viewerUserId) === String(shop._id)),
    [shop?._id, viewerUserId]
  );

  const refreshFollowingState = useCallback(async () => {
    if (!shop?._id || !user) return null;
    try {
      const [{ data: followedShops }] = await Promise.all([
        api.get('/users/shops/following', {
          skipCache: true,
          silentGlobalError: true,
          headers: { 'x-skip-cache': '1' }
        }),
        queryClient.invalidateQueries({ queryKey: shopProfileQueryKey })
      ]);
      const normalizedList = Array.isArray(followedShops) ? followedShops : [];
      const followedIds = normalizedList.map((entry) => String(entry?._id || ''));
      if (typeof updateUser === 'function') {
        updateUser({ followingShops: followedIds.filter(Boolean) });
      }
      const match = normalizedList.find((entry) => String(entry?._id || '') === String(shop._id));
      return Boolean(match);
    } catch {
      return null;
    }
  }, [queryClient, shop?._id, shopProfileQueryKey, updateUser, user]);

  const verifyReviewMutation = useCallback(
    async ({ rating, comment, file, removeMedia }) => {
      if (!shopIdentifier || !userScopeId) return false;
      try {
        const normalizedComment = String(comment || '').trim();
        const [reviewResponse] = await Promise.all([
          api.get(`/shops/${shopIdentifier}/reviews/user`, {
            skipCache: true,
            silentGlobalError: true,
            headers: { 'x-skip-cache': '1' }
          }),
          queryClient.invalidateQueries({ queryKey: shopProfileQueryKey }),
          queryClient.invalidateQueries({ queryKey: ['shop-reviews', shopIdentifier] })
        ]);
        const confirmedReview = reviewResponse?.data || null;
        if (!confirmedReview) return false;
        const matches =
          (!file || (confirmedReview.media?.url && confirmedReview.media.url !== currentUserReview?.media?.url)) &&
          (!removeMedia || !confirmedReview.media) &&
          Number(confirmedReview.rating || 0) === Number(rating || 0) &&
          String(confirmedReview.comment || '').trim() === normalizedComment;
        if (matches) {
          queryClient.setQueryData(['shop-user-review', shopIdentifier, userScopeId], confirmedReview);
        }
        return matches;
      } catch {
        return false;
      }
    },
    [queryClient, shopIdentifier, shopProfileQueryKey, userScopeId, currentUserReview?.media?.url]
  );

  const followMutation = useMutation({
    mutationFn: async ({ shouldFollow }) => {
      if (!shop?._id) throw new Error('Boutique introuvable.');
      const { data } = shouldFollow
        ? await api.post(`/users/shops/${shop._id}/follow`, null, {
            silentGlobalError: true
          })
        : await api.delete(`/users/shops/${shop._id}/follow`, {
            silentGlobalError: true
          });
      return data;
    },
    onMutate: async ({ shouldFollow }) => {
      await queryClient.cancelQueries({ queryKey: shopProfileQueryKey });
      const previous = queryClient.getQueryData(shopProfileQueryKey);
      const previousFollowingShops = Array.isArray(user?.followingShops)
        ? user.followingShops.map((entry) => String(entry))
        : [];
      const shopId = String(shop?._id || '');
      const nextFollowingShops = shouldFollow
        ? Array.from(new Set([...previousFollowingShops, shopId]))
        : previousFollowingShops.filter((entry) => entry !== shopId);

      if (typeof updateUser === 'function' && shopId) {
        updateUser({ followingShops: nextFollowingShops });
      }

      queryClient.setQueryData(shopProfileQueryKey, (old) => {
        if (!old?.shop) return old;
        const currentFollowers = Number(old.shop.followersCount || 0);
        const nextFollowers = shouldFollow
          ? currentFollowers + 1
          : Math.max(0, currentFollowers - 1);
        return {
          ...old,
          shop: {
            ...old.shop,
            followersCount: nextFollowers
          }
        };
      });
      return { previous, previousFollowingShops, shouldFollow };
    },
    onError: async (err, _variables, context) => {
      if (isApiPossiblyCommittedError(err)) {
        const confirmedFollowing = await refreshFollowingState();
        if (confirmedFollowing !== null) {
          showToast(
            confirmedFollowing
              ? t('shop_profile.followed', 'Boutique suivie.')
              : t('shop_profile.unfollowed', 'Boutique désabonnée.'),
            { variant: 'success' }
          );
          return;
        }
      }
      if (context?.previous) queryClient.setQueryData(shopProfileQueryKey, context.previous);
      if (typeof updateUser === 'function' && Array.isArray(context?.previousFollowingShops)) {
        updateUser({ followingShops: context.previousFollowingShops });
      }
      showToast(
        getApiErrorMessage(err, t('shop_profile.follow_error', 'Impossible de suivre cette boutique.')),
        { variant: 'error' }
      );
    },
    onSuccess: (data, _variables, context) => {
      if (typeof updateUser === 'function' && shop?._id) {
        const current = Array.isArray(context?.previousFollowingShops)
          ? context.previousFollowingShops
          : Array.isArray(user?.followingShops)
            ? user.followingShops.map((entry) => String(entry))
            : [];
        const shouldFollow = Boolean(context?.shouldFollow);
        const next = shouldFollow
          ? Array.from(new Set([...current, String(shop._id)]))
          : current.filter((entry) => entry !== String(shop._id));
        updateUser({ followingShops: next });
      }
      queryClient.setQueryData(shopProfileQueryKey, (old) => {
        if (!old?.shop) return old;
        return {
          ...old,
          shop: {
            ...old.shop,
            followersCount: Number(data?.followersCount ?? old.shop.followersCount ?? 0)
          }
        };
      });
      showToast(
        data?.message ||
          (context?.shouldFollow
            ? t('shop_profile.followed', 'Boutique suivie.')
            : t('shop_profile.unfollowed', 'Boutique désabonnée.')),
        { variant: 'success' }
      );
    }
  });

  const reviewMutation = useMutation({
    mutationFn: async ({ rating, comment, file, removeMedia }) => {
      const payload = { rating, comment, removeMedia: Boolean(removeMedia) };
      const body = file ? new FormData() : payload;
      if (file) {
        body.append('rating', String(rating));
        body.append('comment', comment);
        body.append(file.type.startsWith('video/') ? 'video' : 'photo', file);
      }
      const { data } = await api.post(`/shops/${shopIdentifier}/reviews`, body, {
        silentGlobalError: true,
        ...(file && { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 90000 })
      });
      return data;
    },
    onSuccess: (data) => {
      setReviewSuccess(t('shop_profile.review_saved', 'Votre avis a été enregistré.'));
      setReviewForm({ rating: data.rating, comment: data.comment || '' });
      setReviewError('');
      setIsEditingReview(!Boolean(data?.comment?.trim()));
      queryClient.setQueryData(['shop-user-review', shopIdentifier, userScopeId], data);
      queryClient.invalidateQueries({ queryKey: shopProfileQueryKey });
      queryClient.invalidateQueries({ queryKey: ['shop-reviews', shopIdentifier] });
    },
    onError: async (err, variables) => {
      if (isApiPossiblyCommittedError(err)) {
        const confirmed = await verifyReviewMutation(variables || {});
        if (confirmed) {
          setReviewSuccess(t('shop_profile.review_saved', 'Votre avis a été enregistré.'));
          setReviewError('');
          return;
        }
      }
      setReviewSuccess('');
      setReviewError(getApiErrorMessage(err, t('shop_profile.review_error', "Impossible d'enregistrer votre avis pour l'instant.")));
    }
  });

  const goToMessage = useCallback(() => {
    if (!user) {
      navigate('/login', { state: { from: `/shop/${slug}` } });
      return;
    }
    if (!shop?._id) {
      navigate('/orders/messages');
      return;
    }
    const firstProduct = products[0];
    navigate('/orders/messages', {
      state: {
        startConversation: {
          sellerId: shop._id,
          sellerName: shop.shopName || shop.name,
          productId: firstProduct?._id,
          productTitle: firstProduct?.title,
          productImage: Array.isArray(firstProduct?.images) ? firstProduct.images[0] : firstProduct?.image,
          productSlug: firstProduct?.slug
        }
      }
    });
  }, [navigate, products, shop, slug, user]);

  const shopLocation = useMemo(
    () => parseGeoPoint(shop?.location || shop?.shopLocation),
    [shop?.location, shop?.shopLocation]
  );
  const googleDirectionsUrl = useMemo(
    () => buildGoogleDirectionsUrl({ destination: shopLocation, origin: viewerLocation }),
    [shopLocation, viewerLocation]
  );
  const osmDirectionsUrl = useMemo(
    () => buildOsmDirectionsUrl({ destination: shopLocation, origin: viewerLocation }),
    [shopLocation, viewerLocation]
  );
  const appleDirectionsUrl = useMemo(
    () => buildAppleDirectionsUrl({ destination: shopLocation }),
    [shopLocation]
  );
  const osmEmbedUrl = useMemo(() => buildOsmEmbedUrl(shopLocation), [shopLocation]);
  const googleEmbedUrl = useMemo(() => buildGoogleEmbedUrl(shopLocation), [shopLocation]);
  const activeDirectionsUrl = useMemo(
    () => (mapProvider === 'google' ? googleDirectionsUrl : osmDirectionsUrl),
    [googleDirectionsUrl, mapProvider, osmDirectionsUrl]
  );
  const activeEmbedUrl = useMemo(
    () => (mapProvider === 'google' ? googleEmbedUrl : osmEmbedUrl),
    [googleEmbedUrl, mapProvider, osmEmbedUrl]
  );

  const requestViewerLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setDistanceError(t('shop_profile.geo_unavailable', 'Géolocalisation indisponible sur cet appareil.'));
      return;
    }
    setDistanceLoading(true);
    setDistanceError('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = Number(position?.coords?.latitude);
        const longitude = Number(position?.coords?.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          setDistanceError(t('shop_profile.geo_invalid', 'Position actuelle invalide.'));
          setDistanceLoading(false);
          return;
        }
        setViewerLocation({ latitude, longitude });
        setDistanceLoading(false);
      },
      (error) => {
        const code = Number(error?.code || 0);
        const message =
          code === 1
            ? t('shop_profile.geo_denied', 'Permission de localisation refusée.')
            : code === 2
              ? t('shop_profile.geo_unavailable', 'Position indisponible.')
              : code === 3
                ? t('shop_profile.geo_timeout', 'Temps de localisation dépassé.')
                : t('shop_profile.geo_error', 'Impossible de récupérer votre position.');
        setDistanceError(message);
        setDistanceLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [t]);

  useEffect(() => {
    if (!shopLocation || !viewerLocation) {
      setDistanceKm(null);
      return;
    }
    const computedDistance = haversineDistanceKm(viewerLocation, shopLocation);
    setDistanceKm(Number.isFinite(computedDistance) ? computedDistance : null);
  }, [shopLocation, viewerLocation]);

  const handleDirections = useCallback(() => {
    const fallbackUrl =
      mapProvider === 'google'
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            shop?.shopAddress || shop?.shopName || 'HDMarket'
          )}`
        : `https://www.openstreetmap.org/search?query=${encodeURIComponent(
            shop?.shopAddress || shop?.shopName || 'HDMarket'
          )}`;
    const url = activeDirectionsUrl || fallbackUrl;
    if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
  }, [activeDirectionsUrl, mapProvider, shop?.shopAddress, shop?.shopName]);

  const handleShareShop = useCallback(async () => {
    const title = shop?.shopName || 'HDMarket';
    const text = t('shop_profile.share_text', `Découvrez ${title} sur HDMarket`);
    const url = buildShopShareUrl(shopIdentifier);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title, text, url });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        showToast(t('shop_profile.link_copied', 'Lien boutique copié.'), { variant: 'success' });
        return;
      }
      showToast(t('shop_profile.share_unavailable', 'Partage indisponible sur cet appareil.'), {
        variant: 'info'
      });
    } catch {
      // ignore share cancel
    }
  }, [shop?.shopName, shopIdentifier, showToast, t]);

  const handlePrimaryAction = useCallback(() => {
    if (isOwnShop) {
      navigate('/profile');
      return;
    }
    const node = document.getElementById('products');
    if (node) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [isOwnShop, navigate]);

  const shopVerifiedFlag =
    coerceFlag(shop?.shopVerified) ||
    coerceFlag(shop?.verified) ||
    coerceFlag(shop?.isVerified) ||
    coerceFlag(shop?.verificationStatus);
  const isCertifiedShop = shopVerifiedFlag;

  const handleFollowToggle = useCallback(async () => {
    if (followMutation.isPending) return;
    if (!shop?._id) {
      showToast(t('shop_profile.loading_retry', 'Chargement de la boutique en cours. Réessayez dans un instant.'), {
        variant: 'info'
      });
      shopQuery.refetch();
      return;
    }
    if (!user?.token) {
      setPendingAction({ type: 'followShop', payload: { shopId: shop._id } });
      navigate('/login', { state: { from: `/shop/${slug}` } });
      return;
    }
    if (isOwnShop) {
      showToast(t('shop_profile.follow_own_shop', 'Vous ne pouvez pas suivre votre propre boutique.'), {
        variant: 'info'
      });
      return;
    }
    if (!shopVerifiedFlag) {
      showToast(t('shop_profile.only_verified_follow', 'Seules les boutiques certifiées peuvent être suivies.'), {
        variant: 'info'
      });
      return;
    }
    const confirmedFollowing = await refreshFollowingState();
    const shouldFollow = !(confirmedFollowing ?? isFollowing);
    followMutation.mutate({ shouldFollow });
  }, [
    followMutation,
    isOwnShop,
    isFollowing,
    navigate,
    refreshFollowingState,
    shop?._id,
    shopQuery,
    shopVerifiedFlag,
    showToast,
    slug,
    t,
    user?.token
  ]);

  const handleSubmitReview = useCallback(
    (event) => {
      event.preventDefault();
      if (!user) {
        navigate('/login', { state: { from: `/shop/${slug}` } });
        return;
      }
      const rating = Number(reviewForm.rating || 0);
      const comment = String(reviewForm.comment || '').trim();
      if (!rating) {
        setReviewError('Choisissez une note de 1 à 5 étoiles.');
        return;
      }
      if (reviewForm.file?.size > 10 * 1024 * 1024) {
        setReviewError('Choisissez un fichier de 10 Mo maximum.');
        return;
      }
      reviewMutation.mutate({ ...reviewForm, rating, comment });
    },
    [navigate, reviewForm, reviewMutation, slug, user]
  );

  const ratingAverage = Number(shop?.ratingAverage || 0);
  const ratingCount = Number(shop?.ratingCount || 0);
  const followersCount = Number(shop?.followersCount || 0);
  const shopTimeZone = useMemo(() => getTimeZone(), []);
  const openingSummary = useMemo(
    () => getOpeningSummary(shop?.shopHours || [], shopTimeZone),
    [shop?.shopHours, shopTimeZone]
  );
  const hasActivePromo = Boolean(shop?.hasActivePromo && Number(shop?.activePromoCountNow || 0) > 0);
  const hasFreeDelivery = Boolean(shop?.freeDeliveryEnabled);
  const unitsSold = useMemo(
    () =>
      catalog?.sold ?? products.reduce((total, product) => {
        const count = Number(product?.salesCount || 0);
        return total + (Number.isFinite(count) && count > 0 ? count : 0);
      }, 0),
    [catalog, products]
  );
  const yearsActiveLabel = useMemo(() => {
    if (!shop?.createdAt) return t('shop_profile.new', 'Nouveau');
    const createdAt = new Date(shop.createdAt);
    if (Number.isNaN(createdAt.getTime())) return t('shop_profile.new', 'Nouveau');
    const today = new Date();
    const yearDiff = today.getFullYear() - createdAt.getFullYear();
    if (yearDiff <= 0) return t('shop_profile.new', 'Nouveau');
    return `${yearDiff} ${yearDiff > 1 ? t('shop_profile.years', 'ans') : t('shop_profile.year', 'an')}`;
  }, [shop?.createdAt, t]);
  const responseRateLabel = useMemo(
    () => formatPercentLabel(shop?.responseRate ?? shop?.replyRate ?? shop?.messageResponseRate),
    [shop?.messageResponseRate, shop?.replyRate, shop?.responseRate]
  );
  const responseTimeLabel = useMemo(() => {
    const raw =
      shop?.responseTimeLabel ||
      shop?.responseTime ||
      shop?.avgResponseTime ||
      shop?.averageResponseTime;
    if (!raw) return null;
    return String(raw);
  }, [shop?.averageResponseTime, shop?.avgResponseTime, shop?.responseTime, shop?.responseTimeLabel]);
  const shopCategoryLabel = String(shop?.shopCategory || shop?.category || '').trim();

  const deliveryAvailableLabel = hasFreeDelivery
    ? t('shop_profile.free_delivery', 'Livraison gratuite')
    : (catalog?.groups?.some(group => group.delivery) ?? products.some(product => product.deliveryAvailable !== false))
      ? t('shop_profile.delivery_available', 'Livraison disponible')
      : null;
  const pickupAvailableLabel = (catalog?.groups?.some(group => group.pickup) ?? products.some(product => product.pickupAvailable !== false))
    ? t('shop_profile.pickup_available', 'Retrait en boutique')
    : null;

  const trustQuickInfo = [
    {
      id: 'verification',
      icon: <ShieldCheckIcon className="text-emerald-600 h-3.5 w-3.5" />,
      label: t('shop_profile.badge_shop', 'Boutique'),
      value: isCertifiedShop ? t('shop_profile.verified', 'Vérifiée') : t('shop_profile.standard', 'Standard')
    },
    responseRateLabel
      ? {
          id: 'response-rate',
          icon: <ChatBubbleLeftIcon className="text-neutral-600 dark:text-neutral-300 h-3.5 w-3.5" />,
          label: t('shop_profile.response_rate', 'Taux réponse'),
          value: responseRateLabel
        }
      : null,
    responseTimeLabel
      ? {
          id: 'response-time',
          icon: <ClockIcon className="text-neutral-600 dark:text-neutral-300 h-3.5 w-3.5" />,
          label: t('shop_profile.response_time', 'Temps réponse'),
          value: responseTimeLabel
        }
      : null,
    deliveryAvailableLabel
      ? {
          id: 'delivery',
          icon: <PaperAirplaneIcon className="text-neutral-600 dark:text-neutral-300 h-3.5 w-3.5" />,
          label: t('shop_profile.delivery', 'Livraison'),
          value: deliveryAvailableLabel
        }
      : null,
    pickupAvailableLabel
      ? {
          id: 'pickup',
          icon: <BuildingStorefrontIcon className="text-slate-600 dark:text-slate-300 h-3.5 w-3.5" />,
          label: t('shop_profile.pickup', 'Retrait'),
          value: pickupAvailableLabel
        }
      : null,
    shopCategoryLabel
      ? {
          id: 'category',
          icon: <CubeIcon className="text-neutral-600 dark:text-neutral-300 h-3.5 w-3.5" />,
          label: t('shop_profile.category', 'Catégorie'),
          value: shopCategoryLabel
        }
      : null,
    {
      id: 'seniority',
      icon: <CalendarIcon className="text-slate-600 dark:text-slate-300 h-3.5 w-3.5" />,
      label: t('shop_profile.seniority', 'Ancienneté'),
      value: yearsActiveLabel
    }
  ].filter(Boolean);

  const phoneLabel = user && shop?.phone
    ? shop.phone
    : t('shop_profile.show_phone', 'Connectez-vous pour afficher le numéro');
  const whatsappLink = useMemo(
    () => buildShopWhatsappLink(shop, shop?.phone),
    [shop, shop?.phone]
  );

  const stats = [
    {
      icon: <CubeIcon className="text-neutral-600 h-4 w-4" />,
      label: t('shop_profile.products_count', 'Produits'),
      value: formatCount(pagination?.total ?? shop?.productCount ?? products.length)
    },
    {
      icon: <ArrowTrendingUpIcon className="text-neutral-600 h-4 w-4" />,
      label: t('shop_profile.units_sold', 'Articles vendus'),
      value: formatCount(unitsSold)
    },
    {
      icon: <StarIcon className="text-amber-500 h-4 w-4" />,
      label: t('shop_profile.reviews_count', 'Avis'),
      value: formatCount(ratingCount)
    },
    {
      icon: <UsersIcon className="text-neutral-600 h-4 w-4" />,
      label: t('shop_profile.followers', 'Abonnés'),
      value: formatCount(followersCount)
    }
  ];

  // Taobao-style announcement marquee — facts derived from live shop data.
  const announcementFacts = useMemo(() => {
    const facts = [];
    if (openingSummary?.isOpen != null && openingSummary.statusText) facts.push(openingSummary.statusText);
    if (isCertifiedShop) facts.push(t('shop_profile.verified', 'Boutique vérifiée'));
    if (deliveryAvailableLabel) facts.push(deliveryAvailableLabel);
    if (pickupAvailableLabel) facts.push(pickupAvailableLabel);
    if (hasActivePromo) facts.push(`${formatCount(shop?.activePromoCountNow || 0)} ${t('shop_profile.tab_promos', 'promos').toLowerCase()} en cours`);
    const location = [shop?.commune, shop?.city].filter(Boolean).join(', ');
    if (location) facts.push(location);
    return facts;
  }, [hasActivePromo, deliveryAvailableLabel, pickupAvailableLabel, isCertifiedShop, openingSummary, shop?.activePromoCountNow, shop?.city, shop?.commune, t]);

  const followPending = followMutation.isPending;
  const followDisabled = !shop?._id || !shopVerifiedFlag || isOwnShop;

  const isStaleCatalog = Boolean(shopQuery.isError || moreProducts.isError);
  const isNetworkErrorWithoutResponse = Boolean(shopQuery.isError && !shop && !shopQuery.error?.response);
  const statusCode = Number(shopQuery.error?.response?.status || 0);

  useEffect(() => {
    if (shop) {
      setShopLoaderTimedOut(false);
      return undefined;
    }
    const timeoutId = window.setTimeout(() => setShopLoaderTimedOut(true), 8000);
    return () => window.clearTimeout(timeoutId);
  }, [shop, slug]);

  if (statusCode === 404 || statusCode === 403) {
    return <ShopNotFound t={t} />;
  }

  if (!shop) {
    return (
      <>
        <ShopLoadingSkeleton />
        {shopQuery.isError && shopQuery.error?.response && (
          <div className="mx-auto max-w-7xl px-4 pb-4">
            <NetworkFallbackCard
              title={t('shop_profile.load_error', 'Impossible de charger la boutique')}
              message={shopQuery.error?.response?.data?.message || t('shop_profile.network_retry', 'Réessayez dans un instant.')}
              onRetry={() => {
                setShopLoaderTimedOut(false);
                shopQuery.refetch();
              }}
              retryLabel={t('common.retry', 'Réessayer')}
              refreshLabel={t('common.refresh', 'Actualiser')}
            />
          </div>
        )}
        <AppLoader
          visible={shopLoaderTimedOut || Boolean(shopQuery.isError)}
          label="HDMarket"
          timedOut={shopLoaderTimedOut || isNetworkErrorWithoutResponse || Boolean(shopQuery.isError)}
          onRetry={() => {
            setShopLoaderTimedOut(false);
            shopQuery.refetch();
          }}
        />
      </>
    );
  }

  return (
    <div
      data-catalog-refresh-root
      className={`w-full max-w-full sm:overflow-x-clip [overflow-wrap:anywhere] bg-[#F6F6F6] text-slate-900 dark:bg-neutral-950 dark:text-slate-100 ${
        isMobile ? 'pb-24' : 'pb-12'
      }`}
      style={{
        '--shop-mobile-header-height': '3.375rem',
        '--shop-color': shopColor,
        '--shop-color-contrast': shopColorContrast
      }}
    >
      <div className="mx-auto w-full max-w-7xl min-w-0 sm:overflow-x-clip px-0 py-0 sm:px-6 sm:py-5 lg:px-8">
        <CatalogRefreshControl busy={shopQuery.isFetching || moreProducts.isRefetching} hasData={Boolean(shop)} stale={isStaleCatalog} offline={offline} onRefresh={refreshCatalog} />

        <div className="min-w-0 space-y-2 sm:space-y-4">
          {isOwnShop && <ShopOwnerTools preview={previewShop} setPreview={setPreviewShop} />}
          <ShopHero
            shop={shop}
            isCertifiedShop={isCertifiedShop}
            openingSummary={openingSummary}
            ratingAverage={ratingAverage}
            ratingCount={ratingCount}
            stats={stats}
            hasActivePromo={hasActivePromo}
            hasFreeDelivery={hasFreeDelivery}
            yearsActiveLabel={yearsActiveLabel}
            followersCount={followersCount}
            unitsSold={unitsSold}
            isOwnShop={isOwnShop && !previewShop}
            isFollowing={isFollowing}
            followDisabled={followDisabled}
            followPending={followPending}
            onFollowToggle={handleFollowToggle}
            productSearch={productSearch}
            onProductSearchChange={setProductSearch}
            onBack={() => navigate(-1)}
            onShare={handleShareShop}
            onImageOpen={setShopImage}
            t={t}
          />

          {shop.shopIntroVideo && isFeatureEnabled('product_videos', { defaultValue: false }) && (
            <Link to={`/videos?video=${shop.shopIntroVideo}`}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-neutral-900 px-4 text-sm font-bold text-white">
              <span aria-hidden="true">▶</span> Découvrir la boutique en vidéo
            </Link>
          )}
          {catalog?.coupons?.length > 0 && (
            <div className="flex gap-3 overflow-x-auto px-3 py-1">
              {catalog.coupons.map(coupon => (
                <button key={coupon.code} type="button" className="flex min-h-12 shrink-0 items-center gap-4 rounded-xl border border-dashed border-orange-400 bg-orange-50 px-4 text-sm font-bold text-orange-900"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(coupon.code);
                      showToast('Code copié. Utilisez-le au paiement.', { variant: 'success' });
                    } catch { showToast('Code à saisir au paiement : ' + coupon.code); }
                  }}>
                  {coupon.discountType === 'percentage' && <span>−{coupon.discountValue}%</span>}
                  <span>{coupon.code}</span><span className="text-xs underline">Copier</span>
                </button>
              ))}
            </div>
          )}
          <ShopPromoBanner
            shop={shop}
            hasActivePromo={hasActivePromo}
            promoProduct={promoProduct}
            onViewPromos={handleViewPromos}
            t={t}
          />

          <div className="grid min-w-0 gap-2 sm:overflow-x-clip sm:gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-2 sm:overflow-x-clip sm:space-y-4">


              <ShopProductsSection
                recentIds={recentIds}
                onFeature={isOwnShop && !previewShop ? featureProduct.mutate : null}
                savingFeature={featureProduct.isPending}
                products={products}
                categories={categories}
                categoryCounts={categoryCounts}
                activeCategory={activeCategory}
                setActiveCategory={setActiveCategory}
                promoOnly={promoOnly}
                setPromoOnly={setPromoOnly}
                hasPromoProducts={hasPromoProducts}
                displayProducts={displayProducts}
                productFeed={productFeed}
                setProductFeed={setProductFeed}
                catalog={catalog}
                filters={filters}
                setFilters={setFilters}
                total={pagination?.total ?? products.length}
                resultCount={resultCount}
                loading={term !== productSearch.trim() || (!displayProducts.length && (shopQuery.isLoading || (filtering && moreProducts.isLoading)))}
                hasMore={moreProducts.data ? moreProducts.hasNextPage : Boolean(filtering || firstExtraPage)}
                loadingMore={moreProducts.isFetching}
                moreError={moreProducts.isError}
                onLoadMore={() => moreProducts.isError && !moreProducts.data ? moreProducts.refetch() : moreProducts.fetchNextPage({ cancelRefetch: false })}
                useCompactCards={isMobile}
                productSearch={productSearch}
                onClearProductSearch={() => setProductSearch('')}
                t={t}
                onGoReviews={() => {
                  const node = document.getElementById('reviews');
                  if (node) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              />

              <ShopAnnouncementBar items={announcementFacts} t={t} />
              <div className="lg:hidden">
              <ShopActionsCard
                isOwnShop={isOwnShop && !previewShop}
                slug={slug}
                user={user}
                shopPhone={shop.phone}
                whatsappLink={whatsappLink}
                isCertifiedShop={isCertifiedShop}
                isFollowing={isFollowing}
                followDisabled={followDisabled}
                followPending={followPending}
                onPrimaryAction={handlePrimaryAction}
                onShare={handleShareShop}
                onMessage={goToMessage}
                onDirections={handleDirections}
                onFollowToggle={handleFollowToggle}
                t={t}
              />
              </div>

              <ShopVideosSection shopId={shop?._id} t={t} introId={shop.shopIntroVideo}
                onIntroChange={isOwnShop && !previewShop ? introVideo.mutate : null} saving={introVideo.isPending} />

              <ShopQuickInfo
                openingSummary={openingSummary}
                trustQuickInfo={trustQuickInfo}
                hasFreeDelivery={hasFreeDelivery}
                t={t}
              />

              <div className="lg:hidden">
                <ShopOpeningHoursCard
                  openingSummary={openingSummary}
                  isCertifiedShop={isCertifiedShop}
                  t={t}
                />
              </div>

              <details className="rounded-xl bg-white p-4 text-sm dark:bg-neutral-900">
                <summary className="cursor-pointer font-bold">Livraison, retours et remboursements</summary>
                <p className="mt-3">{deliveryAvailableLabel || 'Contactez la boutique pour vérifier les options de livraison.'}</p>
                {shop.freeDeliveryEnabled && shop.freeDeliveryNote && <p>{shop.freeDeliveryNote}</p>}
                {pickupAvailableLabel && <p>{pickupAvailableLabel}</p>}
                <p className="mt-2">Vérifiez les frais et la zone desservie pour votre adresse avant de confirmer la commande.</p>
                <div className="mt-3 flex flex-wrap gap-4 font-semibold underline">
                  <Link to="/help">Centre d’aide</Link>
                  <Link to="/reclamations">Mes réclamations</Link>
                </div>
              </details>
              <ShopAboutSection
                shop={shop}
                isCertifiedShop={isCertifiedShop}
                shopCategoryLabel={shopCategoryLabel}
                phoneLabel={phoneLabel}
                shopLocation={shopLocation}
                activeEmbedUrl={activeEmbedUrl}
                activeDirectionsUrl={activeDirectionsUrl}
                appleDirectionsUrl={appleDirectionsUrl}
                mapProvider={mapProvider}
                onRequestLocation={requestViewerLocation}
                distanceLoading={distanceLoading}
                distanceKm={distanceKm}
                distanceError={distanceError}
                t={t}
              />

              <ShopReviewsSection
                ratingDistribution={shop.ratingDistribution}
                focusReviewId={reviewId}
                ratingCount={ratingCount}
                ratingAverage={ratingAverage}
                recentReviews={recentReviews}
                userScopeId={userScopeId}
                currentUserReview={currentUserReview}
                showReviewForm={!Boolean(currentUserReview?.comment?.trim()) || isEditingReview}
                setIsEditingReview={setIsEditingReview}
                reviewForm={reviewForm}
                setReviewForm={setReviewForm}
                reviewSuccess={reviewSuccess}
                reviewError={reviewError}
                onSubmitReview={handleSubmitReview}
                reviewPending={reviewMutation.isPending}
                user={user}
                showCommentsModal={showCommentsModal}
                setShowCommentsModal={setShowCommentsModal}
                allCommentsQuery={allCommentsQuery}
                t={t}
              />
            </div>

            <aside className="hidden lg:block">
              <div className="sticky top-28 space-y-4">
                <ShopOpeningHoursCard
                  openingSummary={openingSummary}
                  isCertifiedShop={isCertifiedShop}
                  t={t}
                />
                <ShopActionsCard
                  isOwnShop={isOwnShop && !previewShop}
                  slug={slug}
                  user={user}
                  shopPhone={shop.phone}
                  whatsappLink={whatsappLink}
                  isCertifiedShop={isCertifiedShop}
                  isFollowing={isFollowing}
                  followDisabled={followDisabled}
                  followPending={followPending}
                  onPrimaryAction={handlePrimaryAction}
                  onShare={handleShareShop}
                  onMessage={goToMessage}
                  onDirections={handleDirections}
                  onFollowToggle={handleFollowToggle}
                  t={t}
                />
              </div>
            </aside>
          </div>
        </div>
      </div>

      {isMobile && (
        <ShopStickyHeader
          shop={shop}
          isCertifiedShop={isCertifiedShop}
          followersCount={followersCount}
          isOwnShop={isOwnShop && !previewShop}
          isFollowing={isFollowing}
          followDisabled={followDisabled}
          followPending={followPending}
          onFollowToggle={handleFollowToggle}
          onBack={() => navigate(-1)}
          onShare={handleShareShop}
          onImageOpen={setShopImage}
          t={t}
        />
      )}

      {shopImage && <ShopImageViewer key={`${shopImage.kind}:${shopImage.src}`}
        image={shopImage} shopName={String(shop.shopName || shop.name || 'Boutique HDMarket')}
        onClose={() => setShopImage(null)} t={t} />}

      {isMobile && (
        <ShopBottomActions
          user={user}
          whatsappLink={whatsappLink}
          slug={slug}
          isOwnShop={isOwnShop && !previewShop}
          onMessage={goToMessage}
          onDirections={handleDirections}
          onShare={handleShareShop}
          onPrimaryAction={handlePrimaryAction}
          onFollowToggle={handleFollowToggle}
          isFollowing={isFollowing}
          followDisabled={followDisabled}
          followPending={followPending}
          onGoReviews={() => {
            const node = document.getElementById('reviews');
            if (node) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          t={t}
        />
      )}
    </div>
  );
}
