import usePhotoFrame from '../hooks/usePhotoFrame';
import QuickPreview from './product-card/QuickPreview';
import { animateCartAddition } from '../utils/cartMotion';
import React, { memo, useContext, useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { PLACEHOLDER_IMAGE } from '../utils/placeholderImage';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { ArrowPathIcon, ArrowTrendingUpIcon, BoltIcon, ChatBubbleLeftIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon, CubeIcon, EyeIcon, HeartIcon, MapPinIcon, ShieldCheckIcon, ShoppingCartIcon, StarIcon, TrophyIcon, TruckIcon } from '@heroicons/react/24/outline';
import AuthContext from '../context/AuthContext';
import CartContext from '../context/CartContext';
import FavoriteContext from '../context/FavoriteContext';
import api from '../services/api';
import { buildWhatsappLink } from '../utils/whatsapp';
import { buildProductPath, buildProductImagePath, buildShopPath } from '../utils/links';
import { recordProductView } from '../utils/recentViews';
import { setPendingAction } from '../utils/pendingAction';
import VerifiedBadge from './VerifiedBadge';
import useDesktopExternalLink from '../hooks/useDesktopExternalLink';
import useIsMobile from '../hooks/useIsMobile';
import { useAppSettings } from '../context/AppSettingsContext';
import useNetworkProfile from '../hooks/useNetworkProfile';
import { trackEvent } from '../services/analytics';
import { getProductCardImageUrl, getProductCardSrcSet } from '../utils/productImageUrl';
import { getProductCardPricing } from '../utils/productPricing';
import ProductCardGallery from './product-card/ProductCardGallery';
import { resolveProductCardGalleryConfig } from '../utils/productCardGalleryConfig';

let detailPageRequest;
function preloadProductDetails() {
  const connection = navigator.connection;
  if (connection?.saveData || /2g/.test(connection?.effectiveType || '')) return;
  detailPageRequest ??= import('../pages/ProductDetails').catch(() => { detailPageRequest = undefined; });
}

function ProductDetailLink({ disabled = false, children, onClick, to, target, rel, ...props }) {
  if (disabled) {
    return (
      <div {...props} aria-disabled="true">
        {children}
      </div>
    );
  }

  return (
    <Link to={to} target={target} rel={rel} onClick={onClick} onPointerEnter={preloadProductDetails} onFocus={preloadProductDetails} onPointerDown={preloadProductDetails} {...props}>
      {children}
    </Link>
  );
}

/**
 * 🎨 PRODUCT CARD PREMIUM HDMarket
 * Design aligné avec la page d'accueil HDMarket.
 * Éléments visuels modernes avec dégradés et SVG
 * Interactions utilisateur optimisées
 * Mobile-first et responsive
 */

function ProductCard({
  p,
  hideMobileDiscountBadge = false,
  productLink,
  onProductClick,
  compactMobile = false,
  shopProfileCompact = false,
  categoryListing = false,
  commerceFeed = false,
  viewMode = 'grid',
  disableProductNavigation = false,
  enableImageCarousel,
  compactCartAction = false,
  homeFeed = false,
  exclusiveShelf = false,
  singleColumn = false,
  priority = false,
  taobaoStyle = false
}) {
  const { user } = useContext(AuthContext);
  const { formatPrice, runtime, featureFlags } = useAppSettings();
  const { addItem, cart } = useContext(CartContext);
  const navigate = useNavigate();
  const location = useLocation();
  const [adding, setAdding] = useState(false);
  const [previewId, setPreviewId] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [addError, setAddError] = useState('');
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const carouselIntervalRef = useRef(null);
  const touchStartX = useRef(0);
  const touchEndX = useRef(0);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [imagesLoaded, setImagesLoaded] = useState({});
  const cardRef = useRef(null);
  const impressionTrackedRef = useRef(false);
  const isMobile = useIsMobile();
  const { rapid3GActive } = useNetworkProfile();
  const imageSizes = singleColumn ? 'calc(100vw - 16px)' : '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw';
  // ShopProfile already decides when compact mode must be enforced.
  const useCompactMobile = Boolean(compactMobile);
  const isShopProfileCompact = Boolean(useCompactMobile && shopProfileCompact);
  const useLiteImageMode = Boolean(rapid3GActive);
  const isListCard = viewMode === 'list';
  
  const inCart = Boolean(p._id && cart?.items?.some(item =>
    String(item.product?._id || item.productId || item.product) === String(p._id)
  ));
  const { toggleFavorite, isFavorite } = useContext(FavoriteContext);
  const isInFavorites = isFavorite(p._id);
  const [whatsappClicks, setWhatsappClicks] = useState(p.whatsappClicks || 0);
  const [favoriteCount, setFavoriteCount] = useState(p.favoritesCount || 0);
  const [favoritePending, setFavoritePending] = useState(false);
  const externalLinkProps = useDesktopExternalLink();
  const resolvedProductLink = productLink || buildProductPath(p);
  const handleProductClick = onProductClick || recordProductView;
  const favoriteActive = isInFavorites;

  // Get all product images
  const productImages = useMemo(() => {
    const images = Array.isArray(p.images) ? p.images.filter(Boolean) : [];
    return images.length > 0 ? images : [PLACEHOLDER_IMAGE];
  }, [p.images]);

  const hasMultipleImages = productImages.length > 1;
  const [photoAspect, measureCover] = usePhotoFrame(productImages[0], p.imageRatios?.[0]);
  const galleryConfig = useMemo(() => resolveProductCardGalleryConfig({
    runtime,
    featureFlags,
    carouselOverride: enableImageCarousel
  }), [enableImageCarousel, featureFlags, runtime]);
  const showMultiImageGallery = Boolean(hasMultipleImages && galleryConfig.enabled);
  const galleryViewedCountRef = useRef(1);
  const galleryCurrentIndexRef = useRef(0);
  const changeGalleryIndex = useCallback(index => {
    galleryCurrentIndexRef.current = index;
    setCurrentImageIndex(index);
  }, []);
  const shouldShowCarousel = hasMultipleImages; // Enable carousel for multiple images
  // The modern gallery owns its one-shot auto preview. Keep the unreachable
  // legacy branch from starting a second interval in the background.
  const shouldAutoCarousel = false;
  const hideDenseMobileBadges = Boolean(isShopProfileCompact || (useCompactMobile && hideMobileDiscountBadge));
  const mediaFrameClass = isShopProfileCompact
    ? `ui-media-frame relative overflow-hidden aspect-[3/2] ${hasMultipleImages ? 'touch-pan-y' : ''}`
    : useCompactMobile
    ? `ui-media-frame relative overflow-hidden aspect-[4/3] ${hasMultipleImages ? 'touch-pan-y' : ''}`
    : `ui-media-frame ui-media-frame-square relative overflow-hidden ${hasMultipleImages ? 'touch-pan-y' : ''}`;

  // Navigate to next/previous image
  const goToNextImage = useCallback(() => {
    if (isTransitioning) return;
    setIsTransitioning(true);
    setCurrentImageIndex((prev) => (prev + 1) % productImages.length);
    setTimeout(() => setIsTransitioning(false), 500);
  }, [isTransitioning, productImages.length]);

  const goToPreviousImage = useCallback(() => {
    if (isTransitioning) return;
    setIsTransitioning(true);
    setCurrentImageIndex((prev) => (prev - 1 + productImages.length) % productImages.length);
    setTimeout(() => setIsTransitioning(false), 500);
  }, [isTransitioning, productImages.length]);

  useEffect(() => {
    setCurrentImageIndex((previousIndex) => (
      Math.min(previousIndex, Math.max(0, productImages.length - 1))
    ));
  }, [productImages.length]);

  const cover = productImages[0];
  const previousCover = useRef(cover);
  useEffect(() => {
    if (previousCover.current === cover) return;
    previousCover.current = cover;
    setImageError(false);
    setImageLoaded(false);
    setCurrentImageIndex(0);
    galleryCurrentIndexRef.current = 0;
  }, [cover]);

  useEffect(() => {
    galleryViewedCountRef.current = 1;
    galleryCurrentIndexRef.current = 0;
  }, [p._id]);

  // Auto carousel for multiple images (both mobile and desktop)
  useEffect(() => {
    if (!shouldAutoCarousel) return;
    
    carouselIntervalRef.current = setInterval(() => {
      setCurrentImageIndex((prev) => {
        if (isTransitioning) return prev;
        setIsTransitioning(true);
        setTimeout(() => setIsTransitioning(false), 500);
        return (prev + 1) % productImages.length;
      });
    }, 4000); // Change image every 4 seconds

    return () => {
      if (carouselIntervalRef.current) {
        clearInterval(carouselIntervalRef.current);
      }
    };
  }, [shouldAutoCarousel, productImages.length, isTransitioning]);

  // Reset carousel on hover pause
  const handleMouseEnter = () => {
    if (carouselIntervalRef.current) {
      clearInterval(carouselIntervalRef.current);
    }
  };

  const handleMouseLeave = () => {
    if (shouldAutoCarousel && !isMobile) {
      carouselIntervalRef.current = setInterval(() => {
        setCurrentImageIndex((prev) => {
          if (isTransitioning) return prev;
          setIsTransitioning(true);
          setTimeout(() => setIsTransitioning(false), 500);
          return (prev + 1) % productImages.length;
        });
      }, 4000);
    }
  };

  // Touch handlers for swipe on mobile
  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchMove = (e) => {
    touchEndX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = () => {
    if (!touchStartX.current || !touchEndX.current) return;
    
    const distance = touchStartX.current - touchEndX.current;
    const minSwipeDistance = 50;

    if (Math.abs(distance) > minSwipeDistance) {
      if (distance > 0) {
        // Swipe left - next image
        goToNextImage();
      } else {
        // Swipe right - previous image
        goToPreviousImage();
      }
    }

    touchStartX.current = 0;
    touchEndX.current = 0;
  };


  
  const whatsappLink = useMemo(
    () => buildWhatsappLink(p, p?.user?.phone || p?.contactPhone),
    [p]
  );
  // === EFFETS DE SYNCHRONISATION ===
  useEffect(() => {
    setWhatsappClicks(p.whatsappClicks || 0);
  }, [p._id, p.whatsappClicks]);

  useEffect(() => {
    setFavoriteCount(p.favoritesCount || 0);
    setFavoritePending(false);
  }, [p._id, p.favoritesCount]);

  // === LOGIQUE D'AUTHENTIFICATION ===
  const currentPath = `${location.pathname}${location.search}${location.hash}`;
  const redirectToLogin = () => {
    navigate('/login', { state: { from: currentPath || '/' } });
  };
  
  const requireAuth = () => {
    if (!user) {
      redirectToLogin();
      return false;
    }
    return true;
  };

  useEffect(() => {
    if (!inCart) {
      setFeedback('');
    }
  }, [inCart]);

  // === CALCULS ET DÉRIVATIONS ===
  const cardPricing = getProductCardPricing(p);
  const hasDiscount = cardPricing.hasDiscount;
  const promoPercent = Number(p?.promoPercent || 0);
  const hasActivePromo = Boolean(p?.hasActivePromo && promoPercent > 0);
  const hasActiveBoost = Boolean(p?.boosted || p?.isBoosted || p?.activeBoostRequestId);
  const promoPercentLabel = Math.max(1, Math.round(promoPercent));
  const promoScopeLabel = p?.promoScope === 'product' ? 'Produit' : 'Boutique';
  const installmentAvailable = useMemo(() => {
    if (p?.installmentAvailable) return true;
    if (!p?.installmentEnabled) return false;
    const start = p?.installmentStartDate ? new Date(p.installmentStartDate) : null;
    const end = p?.installmentEndDate ? new Date(p.installmentEndDate) : null;
    if (!start || Number.isNaN(start.getTime()) || !end || Number.isNaN(end.getTime())) return false;
    const now = new Date();
    return now >= start && now <= end;
  }, [p]);
  const wholesaleEnabled = useMemo(() => {
    if (!p?.wholesaleEnabled) return false;
    if (!Array.isArray(p?.wholesaleTiers)) return false;
    return p.wholesaleTiers.some((tier) => Number(tier?.minQty || 0) > 0);
  }, [p?.wholesaleEnabled, p?.wholesaleTiers]);
  const wholesaleMinQty = useMemo(() => {
    if (!wholesaleEnabled) return null;
    const tiers = Array.isArray(p?.wholesaleTiers) ? p.wholesaleTiers : [];
    if (!tiers.length) return null;
    const minTierQty = tiers.reduce((min, tier) => {
      const qty = Number(tier?.minQty || 0);
      if (!Number.isFinite(qty) || qty <= 0) return min;
      if (min == null) return qty;
      return qty < min ? qty : min;
    }, null);
    return Number.isFinite(minTierQty) && minTierQty > 0 ? minTierQty : null;
  }, [p?.wholesaleTiers, wholesaleEnabled]);
  const pickupOnly = p?.deliveryAvailable === false && p?.pickupAvailable !== false;
  const freeDeliveryAvailable = Boolean(
    (p?.deliveryAvailable !== false && (p?.user?.freeDeliveryEnabled || p?.shopFreeDeliveryEnabled)) ||
      (p?.deliveryAvailable !== false &&
        (p?.deliveryFeeEnabled === false || (typeof p?.deliveryFee === 'number' && p.deliveryFee === 0)))
  );
  const discountedPrice = formatPrice(cardPricing.currentPrice);
  const formattedParts = String(discountedPrice).split(/(FCFA|XAF|XOF)/g).map((part, index) => /^(FCFA|XAF|XOF)$/.test(part) ? <span key={index} className="text-[0.6em] font-bold">{part}</span> : part);
  // Reserve more room for longer amounts and the optional starting-price label.
  const priceWidthEm = String(discountedPrice).length * 0.65 + (cardPricing.hasVariantPrice ? 3.5 : 0);
  const priceDisplay = (
    <span className="inline-block whitespace-nowrap" style={{ fontSize: `min(1em, calc(100cqi / ${priceWidthEm}))` }}>
      {cardPricing.hasVariantPrice && <small className="font-medium">À partir de </small>}
      {formattedParts}
    </span>
  );
  const originalPrice = cardPricing.originalPrice
    ? formatPrice(cardPricing.originalPrice)
    : null;
  
  const ratingAverage = Number(p.ratingAverage || 0).toFixed(1);
  const ratingCount = p.ratingCount || 0;
  const commentCount = p.commentCount || 0;
  const sellerAccountType = String(p?.user?.accountType || p?.accountType || '').trim().toLowerCase();
  const isShopSeller = Boolean(p?.user && typeof p.user === 'object' && sellerAccountType === 'shop');
  const isShopVerified = Boolean(isShopSeller && (p.user?.shopVerified ?? p.shopVerified));
  const shopLogoSrc = p.user?.shopLogo || p.shopLogo || null;
  const productCity = useMemo(() => String(p?.user?.city || p?.city || '').trim(), [p?.user?.city, p?.city]);

  // Calcul de la date de publication
  const { publishedLabel, daysSince, isNew } = useMemo(() => {
    if (!p?.createdAt) return { publishedLabel: '', daysSince: null, isNew: false };
    const created = new Date(p.createdAt);
    if (Number.isNaN(created.getTime())) return { publishedLabel: '', daysSince: null, isNew: false };
    
    const diffMs = Date.now() - created.getTime();
    const days = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
    const isNewProduct = days <= 7; // Considéré comme nouveau pendant 7 jours
    
    if (days === 0) return { publishedLabel: "Aujourd'hui", daysSince: 0, isNew: isNewProduct };
    if (days === 1) return { publishedLabel: 'Hier', daysSince: 1, isNew: isNewProduct };
    
    return { 
      publishedLabel: `Il y a ${days}j`, 
      daysSince: days, 
      isNew: isNewProduct 
    };
  }, [p.createdAt]);

  const ownerId = p?.user?._id || p?.user;
  const isOwner = Boolean(user && ownerId && String(ownerId) === String(user._id || user.id));
  const hasOptions = Array.isArray(p.attributes) && p.attributes.length > 0;

  useEffect(() => {
    if (!p?.activeBoostRequestId) return;
    api.post('/boosts/track/impressions', { requestIds: [p.activeBoostRequestId] }).catch(() => {});
  }, [p?._id, p?.activeBoostRequestId]);

  const trackBoostClick = useCallback(() => {
    if (!p?.activeBoostRequestId) return;
    api.post(`/boosts/requests/${p.activeBoostRequestId}/click`).catch(() => {});
  }, [p?.activeBoostRequestId]);

  const trackCardInteraction = useCallback((action, extra = {}) => {
    if (!action || !p?._id) return;
    trackEvent('product_card_interaction', {
      action,
      product_id: String(p._id),
      category: p?.category || '',
      city: p?.city || p?.user?.city || '',
      card_view_mode: viewMode,
      boosted: Boolean(p?.boosted || p?.isBoosted || p?.activeBoostRequestId),
      has_discount: Boolean(typeof p?.discount === 'number' && p.discount > 0),
      gallery_enabled: Boolean(showMultiImageGallery),
      gallery_variant: galleryConfig.variant,
      gallery_mode: galleryConfig.defaultDisplayMode,
      gallery_image_count: productImages.length,
      ...extra
    }).catch(() => {});
  }, [galleryConfig.defaultDisplayMode, galleryConfig.variant, p, productImages.length, showMultiImageGallery, viewMode]);

  const trackGalleryAnalytics = useCallback((eventName, details = {}) => {
    if (!eventName || !showMultiImageGallery) return;
    if (eventName === 'image_view') {
      galleryViewedCountRef.current = Math.max(
        galleryViewedCountRef.current,
        Number(details.unique_images_viewed || 1)
      );
      galleryCurrentIndexRef.current = Math.max(0, Number(details.image_index || 1) - 1);
    }
    const payload = {
      product_id: String(p?._id || ''),
      event_name: eventName,
      variant: galleryConfig.variant,
      display_mode: galleryConfig.defaultDisplayMode,
      card_view_mode: viewMode,
      ...details
    };
    trackEvent(`product_gallery_${eventName}`, payload).catch(() => {});
  }, [galleryConfig.defaultDisplayMode, galleryConfig.variant, p?._id, showMultiImageGallery, viewMode]);

  useEffect(() => {
    if (!cardRef.current || impressionTrackedRef.current || !p?._id) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      impressionTrackedRef.current = true;
      trackCardInteraction('impression');
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || impressionTrackedRef.current) return;
        impressionTrackedRef.current = true;
        trackCardInteraction('impression', {
          visible_ratio: Number(entry.intersectionRatio || 0).toFixed(2)
        });
        observer.disconnect();
      },
      { threshold: 0.45 }
    );

    observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, [p?._id, trackCardInteraction]);
  
  const conditionLabel = p?.condition === 'new' ? 'Neuf' : 'Occasion';
  const conditionColor = p?.condition === 'new' 
    ? 'bg-neutral-900' 
    : 'bg-amber-600';

  // === GESTION DES INTERACTIONS ===
  const animateFavorite = element => {
    if (!element?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    element.animate(
      [{ scale: 1 }, { scale: 1.35, rotate: '-10deg' }, { scale: 0.92 }, { scale: 1 }],
      { duration: 360, easing: 'ease-out' }
    );
  };

  const handleFavoriteToggle = async (event) => {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!user) {
      trackCardInteraction('favorite_auth_redirect');
      setPendingAction({ type: 'addFavorite', payload: { product: p } });
      redirectToLogin();
      return;
    }
    if (favoritePending) return;
    const nextFavoriteState = !favoriteActive;
    if (nextFavoriteState) animateFavorite(event?.currentTarget?.querySelector('svg'));
    setFavoritePending(true);
    setFavoriteCount((prev) =>
      nextFavoriteState ? prev + 1 : Math.max(0, prev - 1)
    );
    try {
      trackCardInteraction(nextFavoriteState ? 'favorite_add' : 'favorite_remove');
      const result = await toggleFavorite(p);
      if (typeof result === 'boolean' && result !== nextFavoriteState) {
        setFavoriteCount((prev) =>
          result ? prev + 1 : Math.max(0, prev - 1)
        );
      }
    } catch (error) {
      setFavoriteCount((prev) =>
        nextFavoriteState ? Math.max(0, prev - 1) : prev + 1
      );
      console.warn('Impossible de modifier les favoris.', error?.code || error?.response?.status);
    } finally {
      setFavoritePending(false);
    }
  };

  const handleAddToCart = async (button, image) => {
    const thumbnail = image || button?.closest('article')?.querySelector('img')?.currentSrc || productImages[0];
    if (hasOptions) {
      trackCardInteraction('cart_options_required');
      navigate(resolvedProductLink, {
        state: {
          focusProductOptions: true
        }
      });
      return;
    }
    if (inCart) return;
    trackCardInteraction('cart_add');
    setAdding(true);
    setAddError('');
    try {
      await addItem(p._id, 1);
      animateCartAddition(button, thumbnail);
      setFeedback('Ajouté au panier !');
    } catch (e) {
      setAddError(e.response?.data?.message || e.message || "Impossible d'ajouter cet article.");
    } finally {
      setAdding(false);
    }
  };

  const handleWhatsappClick = async (e) => {
    if (!requireAuth()) {
      e.preventDefault();
      return;
    }
    try {
      const target = p.slug || p._id;
      const { data } = await api.post(`/products/public/${target}/whatsapp-click`);
      setWhatsappClicks((prev) =>
        typeof data?.whatsappClicks === 'number' ? data.whatsappClicks : (prev || 0) + 1
      );
    } catch (error) {
      console.error('Impossible de comptabiliser le clic WhatsApp', error);
    }
  };

  // Calculate sales indicators - Use real sales data if available, otherwise estimate based on engagement
  const salesCount = useMemo(() => {
    // If product has a real salesCount field, use it
    if (typeof p.salesCount === 'number' && p.salesCount > 0) {
      return p.salesCount;
    }
    
    // Otherwise, estimate based on engagement metrics
    // This is an approximation, not real sales data
    const views = p.views || 0;
    const favorites = p.favoritesCount || 0;
    const comments = p.commentCount || 0;
    const whatsapp = whatsappClicks || 0;
    
    // More realistic estimation: lower conversion rates
    const estimatedSales = Math.floor(
      (views * 0.02) + // 2% view-to-sale conversion
      (favorites * 1.5) + // Favorites indicate interest
      (comments * 2) + // Comments show engagement
      (whatsapp * 0.8) // WhatsApp clicks are strong signals
    );
    
    return estimatedSales;
  }, [p.views, p.favoritesCount, p.commentCount, p.salesCount, whatsappClicks]);
  
  const hasRealSalesData = typeof p.salesCount === 'number' && p.salesCount > 0;

  const formatSalesCount = (count) => {
    if (count >= 10000) return `${(count / 1000).toFixed(0)}k+`;
    if (count >= 1000) return `${(count / 1000).toFixed(1)}k+`;
    return `${count}`;
  };

  const isHotSale = salesCount >= 3000;
  const isBestSeller = salesCount >= 10000;

  const useModernProductCard = true;

  if (useModernProductCard) {
    const sellerName = p.user?.shopName || p.shop?.name || p.user?.name;
    const stock = Number(p.stock ?? p.quantity ?? p.availableStock ?? NaN);
    const soldOut = singleColumn && Number.isFinite(stock) && stock <= 0;
    const primaryImageOriginal = productImages[0] || PLACEHOLDER_IMAGE;
    const primaryImage = getProductCardImageUrl(primaryImageOriginal, {
      width: singleColumn ? 840 : isListCard ? 420 : categoryListing ? 520 : 640,
      lite: useLiteImageMode
    });
    const primaryImageSrcSet = getProductCardSrcSet(primaryImageOriginal, { lite: useLiteImageMode });
    const shopName = p?.user?.shopName || 'Boutique HDMarket';
    const useCommerceMobileCard = Boolean((isMobile || commerceFeed) && !isListCard && !isShopProfileCompact);
    const useHomeFeed = Boolean(homeFeed && useCommerceMobileCard);
    const mobilePromoLabel = hasActivePromo
      ? `${promoScopeLabel} -${promoPercentLabel}%`
      : hasDiscount
        ? `Officiel -${cardPricing.discount}%`
        : hasActiveBoost
          ? 'Sélection HDMarket'
          : freeDeliveryAvailable
            ? 'Livraison offerte'
            : isNew
              ? 'Nouveau'
              : '';
    const mobileInterestCount = Number(salesCount || p.views || favoriteCount || whatsappClicks || 0);
    const mobileInterestLabel = mobileInterestCount > 0
      ? `${formatSalesCount(mobileInterestCount)}+ intéressés`
      : productCity || conditionLabel;
    // One photo badge only: the image stays scannable and product-first.
    const primaryBadge = hasDiscount
      ? { key: 'discount', label: `-${cardPricing.discount}%` }
      : isNew
        ? { key: 'new', label: 'Nouveau' }
        : p.certified
          ? { key: 'certified', label: 'Certifié' }
          : null;
    const homeMetadata = [
      ratingAverage > 0 ? '★ ' + ratingAverage : '',
      hasRealSalesData ? formatSalesCount(salesCount) + (salesCount === 1 ? ' vendu' : ' vendus') : ''
    ].filter(Boolean).join(' · ');
    const cardRadius = useHomeFeed ? 'rounded-[18px]' : useCommerceMobileCard ? 'rounded-[14px]' : isShopProfileCompact ? 'rounded-2xl' : 'rounded-2xl';
    const imageAspect = isListCard ? 'h-auto min-h-[132px] w-[38%] shrink-0' : 'w-full';
    const bodyPadding = exclusiveShelf ? 'px-2 pb-2 pt-2' : singleColumn ? 'border-t border-stone-100 p-4 dark:border-neutral-800' : isShopProfileCompact
      ? 'p-2'
      : useHomeFeed
        ? 'px-2 pb-2 pt-2'
      : useCommerceMobileCard
        ? 'px-2.5 pb-2.5 pt-2'
      : useCompactMobile
        ? 'p-2.5'
        : 'p-3 sm:p-3.5';
    const titleClass = isShopProfileCompact
      ? 'line-clamp-1 [overflow-wrap:anywhere] text-[11px]'
      : useCompactMobile
        ? 'line-clamp-2 [overflow-wrap:anywhere] text-xs'
        : 'line-clamp-2 [overflow-wrap:anywhere] text-sm';
    const priceClass = isShopProfileCompact
      ? 'text-[17px]'
      : useCompactMobile
        ? 'text-[18px]'
        : 'text-[20px]';
    const trustLabel = freeDeliveryAvailable
      ? 'Livraison offerte'
      : pickupOnly
        ? isShopSeller
          ? 'Retrait boutique'
          : 'Retrait vendeur'
        : isShopVerified
          ? 'Boutique vérifiée'
          : '';

    const previewButton = !disableProductNavigation && p._id && (
      <button type="button" aria-haspopup="dialog" aria-label={'Aperçu rapide · ' + p.title}
        title="Aperçu rapide"
        className={exclusiveShelf
          ? 'no-ui-btn grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#f1e1d4] bg-[#fff7ee] text-[#a7400b] dark:border-neutral-700 dark:bg-neutral-800 dark:text-orange-300'
          : useHomeFeed && !singleColumn
          ? 'no-ui-btn grid h-11 w-11 place-items-center rounded-xl bg-orange-50 text-orange-800 dark:bg-neutral-800 dark:text-orange-300'
          : 'no-ui-btn -mr-1 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-stone-100 text-stone-700 hover:bg-orange-50 hover:text-orange-800 motion-safe:transition motion-safe:active:scale-90 dark:bg-neutral-800 dark:text-neutral-200'}
        onClick={event => {
          event.stopPropagation();
          setAddError('');
          setPreviewId(p._id);
          recordProductView(p);
        }}>
        <EyeIcon className="h-5 w-5" />
      </button>
    );

    return (
      <>
        <article
          ref={cardRef}
          className={`hd-product-card group relative flex h-full min-w-0 overflow-hidden transition duration-200 hover:-translate-y-0.5 dark:border-neutral-800 dark:bg-neutral-950 ${useHomeFeed ? 'hd-home-product-card' : ''} ${exclusiveShelf ? 'hd-exclusive-product-card' : ''} ${cardRadius} ${
            useCommerceMobileCard
              ? useHomeFeed
                ? 'border-0 bg-white shadow-none hover:shadow-none'
                : 'border-0 bg-white shadow-sm hover:shadow-sm'
              : 'border hover:shadow-sm'
          } ${
            isListCard ? 'flex-row' : 'flex-col'
          }`}
        >
          <ProductDetailLink
            disabled={disableProductNavigation}
            to={showMultiImageGallery ? buildProductImagePath(resolvedProductLink, currentImageIndex) : resolvedProductLink}
            {...externalLinkProps}
            onClick={(event) => {
              if (event.defaultPrevented) return;
              trackBoostClick();
              trackCardInteraction('image_open', {
                gallery_current_image: galleryCurrentIndexRef.current + 1,
                gallery_images_viewed: galleryViewedCountRef.current
              });
              if (showMultiImageGallery) {
                trackGalleryAnalytics('card_click', {
                  image_index: galleryCurrentIndexRef.current + 1,
                  unique_images_viewed: galleryViewedCountRef.current,
                  image_count: productImages.length
                });
              }
              handleProductClick?.(p);
            }}
            style={isListCard ? undefined : { aspectRatio: exclusiveShelf ? '5 / 4' : photoAspect }}
            className={`relative block shrink-0 overflow-hidden ${useHomeFeed ? 'bg-[#f1ece4]' : 'bg-neutral-100 dark:bg-neutral-900'} ${imageAspect}`}
          >
            {showMultiImageGallery ? (
              <ProductCardGallery
                onCoverLoad={measureCover}
                priority={priority}
                images={productImages}
                title={p.title || 'Produit'}
                currentIndex={currentImageIndex}
                onIndexChange={changeGalleryIndex}
                onAnalytics={trackGalleryAnalytics}
                config={galleryConfig}
                imageWidth={singleColumn ? 840 : isListCard ? 420 : categoryListing ? 520 : 640}
                lite={useLiteImageMode}
                sizes={imageSizes}
                reserveBottomSpace={useHomeFeed ? false : Boolean((productCity && !useCommerceMobileCard) || installmentAvailable || wholesaleEnabled)}
                compact={Boolean(isShopProfileCompact || useHomeFeed)}
                photoFirst={useHomeFeed}
              />
            ) : (
              <>
                <img
                  src={imageError ? PLACEHOLDER_IMAGE : primaryImage}
                  srcSet={imageError ? undefined : primaryImageSrcSet}
                  alt={p.title}
                  className="h-full w-full object-contain bg-white"
                  onLoad={event => {
                    if (!imageError) measureCover(event.currentTarget);
                    setImageLoaded(true);
                  }}
                  onError={() => setImageError(true)}
                  loading={priority ? "eager" : "lazy"}
                  decoding="async"
                  fetchpriority={priority ? "high" : "auto"}
                  sizes={imageSizes}
                />
                {!imageLoaded && <div className="absolute inset-0 animate-pulse bg-neutral-200 dark:bg-neutral-800" />}
              </>
            )}

            {primaryBadge ? (
              <span className={`absolute left-2 top-2 inline-flex bg-[#e85d00] px-2 py-1 text-white shadow-sm ${useHomeFeed ? 'rounded-lg text-[10.5px] font-extrabold' : 'rounded-md text-[10px] font-black'}`}>
                {primaryBadge.label}
              </span>
            ) : null}

            <button
              type="button"
              onClick={handleFavoriteToggle}
              disabled={favoritePending}
              className={`absolute items-center justify-center rounded-full transition active:scale-95 disabled:cursor-wait ${
                useHomeFeed
                  ? '-m-[5px] right-[3px] top-[3px] inline-flex h-11 w-11 bg-transparent p-[5px] shadow-none'
                  : `right-1.5 top-1.5 inline-flex shadow-sm sm:right-2 sm:top-2 ${favoriteActive ? 'bg-[#e85d00] text-white shadow-sm' : 'bg-white/94 text-neutral-700 hover:bg-gray-100 hover:text-[#e85d00] dark:bg-neutral-950/90 dark:text-neutral-200'} ${isShopProfileCompact ? 'h-8 w-8' : 'h-11 w-11'}`
              } ${favoritePending ? 'scale-95 opacity-80' : ''}`}
              data-favorite-toggle="" aria-pressed={favoriteActive}
              aria-label={[favoriteActive ? 'Retirer des favoris' : 'Ajouter aux favoris', p.title].filter(Boolean).join(' — ')}
            >
              <span className={`${useHomeFeed ? `inline-flex h-[34px] w-[34px] motion-safe:transition-transform motion-safe:active:scale-90 items-center justify-center rounded-full ${favoriteActive ? 'bg-[#e85d00] text-white' : 'bg-white/94 text-[#57534e] dark:bg-neutral-950/90 dark:text-neutral-200'}` : 'contents'}`}>
                <HeartIcon
                  className={`${useHomeFeed ? 'h-[17px] w-[17px]' : 'h-4 w-4'} transition-transform duration-150 ${favoritePending ? 'scale-90' : favoriteActive ? 'scale-110' : ''}`}
                  fill={favoriteActive ? 'currentColor' : 'none'}
                />
              </span>
            </button>

            {productCity && !useCommerceMobileCard ? (
              <span className="absolute bottom-1.5 left-1.5 inline-flex max-w-[calc(100%-0.75rem)] items-center gap-1 rounded-full bg-white/92 px-2 py-0.5 text-[10px] font-semibold text-neutral-700 shadow-sm dark:bg-neutral-950/90 dark:text-neutral-200 sm:bottom-2 sm:left-2 sm:px-2.5 sm:py-1 sm:text-[11px]">
                <MapPinIcon className="h-3 w-3 shrink-0" />
                <span className="truncate">{productCity}</span>
              </span>
            ) : null}

            {installmentAvailable && !useHomeFeed ? (
              <span
                className={`absolute z-20 inline-flex items-center gap-1 rounded-full bg-sky-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm ${
                  useCommerceMobileCard ? 'bottom-1.5 left-1.5 sm:bottom-2 sm:left-2' : 'bottom-1.5 right-1.5 sm:bottom-2 sm:right-2'
                }`}
              >
                <ClockIcon className="h-3 w-3 shrink-0" />
                Tranche
              </span>
            ) : null}

            {wholesaleEnabled && !useHomeFeed ? (
              <span
                className={`absolute z-20 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm ${
                  useCommerceMobileCard
                    ? installmentAvailable
                      ? 'bottom-8 left-1.5 sm:bottom-9 sm:left-2'
                      : 'bottom-1.5 left-1.5 sm:bottom-2 sm:left-2'
                    : installmentAvailable
                      ? 'bottom-8 right-1.5 sm:bottom-9 sm:right-2'
                      : 'bottom-1.5 right-1.5 sm:bottom-2 sm:right-2'
                }`}
              >
                <CubeIcon className="h-3 w-3 shrink-0" />
                En gros
              </span>
            ) : null}
          </ProductDetailLink>

          <div className={`flex flex-1 flex-col ${singleColumn ? 'gap-2.5' : useHomeFeed ? 'gap-1' : 'gap-2'} ${bodyPadding}`}>
            <div className="flex items-start gap-1">
              <div className="min-w-0 flex-1">
                {useCommerceMobileCard ? (
                  <ProductDetailLink
                    disabled={disableProductNavigation}
                    to={resolvedProductLink}
                    {...externalLinkProps}
                    onClick={() => {
                      trackBoostClick();
                      trackCardInteraction('title_open');
                      handleProductClick?.(p);
                    }}
                    className={exclusiveShelf
                      ? 'hd-home-product-title h-[2.6em] overflow-hidden text-[13px] font-semibold leading-[1.3] text-[#25211d] dark:text-white'
                      : singleColumn
                      ? 'block text-lg font-bold leading-snug text-stone-950 [overflow-wrap:anywhere] dark:text-white'
                      : useHomeFeed
                      ? 'hd-home-product-title overflow-hidden text-[13px] font-semibold leading-[1.35] text-[#141210] transition hover:text-[#57534e] dark:text-white dark:hover:text-neutral-200'
                      : 'line-clamp-2 [overflow-wrap:anywhere] text-[13px] font-black leading-[1.15] text-slate-950 transition hover:text-slate-800'}
                  >
                    {p.title}
                  </ProductDetailLink>
                ) : (
                  <ProductDetailLink
                    disabled={disableProductNavigation}
                    to={resolvedProductLink}
                    {...externalLinkProps}
                    onClick={() => {
                      trackBoostClick();
                      trackCardInteraction('title_open');
                      handleProductClick?.(p);
                    }}
                    className={`font-semibold leading-tight text-neutral-950 transition hover:text-neutral-700 dark:text-neutral-50 ${titleClass}`}
                  >
                    {p.title}
                  </ProductDetailLink>
                )}
              </div>
              {(!useHomeFeed || singleColumn) && previewButton}
            </div>
            <div className={`[container-type:inline-size] flex ${exclusiveShelf ? 'flex-col items-start gap-0.5' : 'flex-wrap items-baseline gap-1.5'} ${singleColumn ? 'order-first [overflow-wrap:anywhere]' : useHomeFeed ? 'hd-feed-pricing' : useCommerceMobileCard ? '-mt-0.5' : ''}`}>
              <span className={`${exclusiveShelf ? 'text-[19px] leading-tight tracking-[-0.025em]' : singleColumn ? 'text-2xl leading-tight' : useHomeFeed ? 'text-[20px] leading-tight tracking-[-0.02em]' : useCommerceMobileCard ? 'text-[18px] leading-tight' : priceClass} hd-product-price font-black tracking-tight text-[#e85d00] dark:text-orange-400`}>
                {priceDisplay}
              </span>
              {!exclusiveShelf && originalPrice && !isShopProfileCompact && (!useCommerceMobileCard || useHomeFeed) ? (
                <span className="text-xs font-medium text-stone-500 line-through dark:text-neutral-400">{originalPrice}</span>
              ) : null}
            </div>

            {exclusiveShelf && (
              <div className="min-h-7 text-[10.5px] leading-[14px]">
                {originalPrice && hasDiscount ? (
                  <>
                    <p className="font-medium text-stone-500 line-through dark:text-neutral-400">{originalPrice}</p>
                    <p className="font-bold text-[#a7400b] dark:text-orange-300">Éco. {formatPrice(cardPricing.originalPrice - cardPricing.currentPrice)}</p>
                  </>
                ) : <p className="font-semibold text-[#a7400b] dark:text-orange-300">Prix exclusif en ligne</p>}
              </div>
            )}
            {!exclusiveShelf && p.onlineExclusive === true && (
              <div className="flex flex-wrap items-center gap-1 text-[11px] font-bold leading-tight text-orange-800 dark:text-orange-300">
                <span className="rounded-md bg-orange-50 px-1.5 py-1 dark:bg-orange-950/50">Exclusivité HDMarket</span>
                {hasDiscount && cardPricing.originalPrice > cardPricing.currentPrice && (
                  <span>Éco. {formatPrice(cardPricing.originalPrice - cardPricing.currentPrice)}</span>
                )}
              </div>
            )}

            {singleColumn && (
              <>
                {typeof p.description === 'string' && p.description.trim() && (
                  <p className="line-clamp-2 text-sm leading-5 text-stone-600 [overflow-wrap:anywhere] dark:text-neutral-300">{p.description}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  {p.condition && <span className="rounded-lg bg-stone-100 px-2 py-1 text-stone-700">{conditionLabel}</span>}
                  {soldOut ? <span className="text-red-600">Rupture de stock</span> : stock > 0 && stock <= 3 ? (
                    <span className="text-amber-800 dark:text-amber-300">Stock restant : {stock}</span>
                  ) : null}
                  {homeMetadata && <span className="text-stone-600 dark:text-neutral-300">{homeMetadata}</span>}
                  {(freeDeliveryAvailable || pickupOnly) && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-emerald-800">
                      {freeDeliveryAvailable ? <TruckIcon className="h-4 w-4" /> : <CubeIcon className="h-4 w-4" />}{trustLabel}
                    </span>
                  )}
                </div>
                {(sellerName || productCity) && (
                  <div className="flex items-center gap-3 border-t border-stone-100 pt-3 dark:border-neutral-800">
                    {sellerName && (shopLogoSrc && typeof shopLogoSrc === 'string'
                      ? <img src={shopLogoSrc} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                      : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-orange-50 font-black text-orange-800">{sellerName.charAt(0).toUpperCase()}</span>)}
                    <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                      {sellerName && <p className="font-bold text-stone-900 dark:text-white">{sellerName} {isShopVerified && <ShieldCheckIcon aria-label="Boutique vérifiée" className="inline h-4 w-4 text-emerald-600" />}</p>}
                      {productCity && <p className="flex items-center gap-1 text-xs text-stone-600 dark:text-neutral-300"><MapPinIcon className="h-4 w-4 shrink-0" />{productCity}</p>}
                    </div>
                  </div>
                )}
              </>
            )}
            {useHomeFeed ? (
              <div className="mt-auto grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 break-words text-xs font-medium leading-4 text-stone-600 dark:text-neutral-300">
                {!singleColumn && <>
                {!exclusiveShelf && homeMetadata && <p className="col-span-2">{homeMetadata}</p>}
                {trustLabel && <p className={exclusiveShelf
                  ? "hd-delivery-label col-span-2 inline-flex min-w-0 items-center gap-1 text-[10.5px] font-semibold leading-4 text-emerald-800 dark:text-emerald-300"
                  : "hd-delivery-label col-span-2 mb-1 inline-flex w-fit items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-emerald-800"}>
                  {freeDeliveryAvailable ? <TruckIcon className="h-3.5 w-3.5 shrink-0" /> : pickupOnly ? <CubeIcon className="h-3.5 w-3.5 shrink-0" /> : <ShieldCheckIcon className="h-3.5 w-3.5 shrink-0" />}
                  {trustLabel}
                </p>}
                <p className={`flex min-w-0 items-center gap-1 ${exclusiveShelf ? 'text-[10.5px] text-stone-500 dark:text-neutral-400' : ''} ${!isOwner ? 'col-span-2' : ''}`}>
                  {productCity && <MapPinIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
                  <span className="truncate">{productCity || conditionLabel}</span>
                </p>
                </>}
                <div className="col-span-2 mt-1 flex items-center gap-1">
                  {!singleColumn && previewButton}
                  {!isOwner && !soldOut ? (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        handleAddToCart(event.currentTarget);
                      }}
                      disabled={adding || inCart}
                      className={`no-ui-btn hd-cart-action min-w-0 flex-1 inline-flex min-h-11 items-center justify-center rounded-xl px-1 font-bold transition active:scale-95 disabled:cursor-default ${exclusiveShelf ? 'gap-1 text-[11px] hd-exclusive-cart-action' : 'gap-1.5 text-[13px]'} ${inCart ? 'bg-emerald-50 text-emerald-800' : exclusiveShelf ? 'bg-[#c54b05] text-white hover:bg-[#b44304]' : 'bg-gradient-to-r from-[#d34506] to-[#bd3808] text-white shadow-sm hover:brightness-110'}`}
                      aria-label={[inCart ? 'Déjà dans le panier' : (singleColumn || exclusiveShelf) && hasOptions ? 'Choisir les options' : 'Ajouter au panier', p.title].filter(Boolean).join(' — ')}
                    >
                      <span className={`inline-flex min-w-0 items-center ${exclusiveShelf ? "gap-1" : "gap-1.5"}`}>
                        {adding ? <ArrowPathIcon className="h-[17px] w-[17px] animate-spin" /> : inCart ? <CheckIcon className="h-[17px] w-[17px]" /> : <ShoppingCartIcon className="h-[17px] w-[17px]" />}
                        {adding ? 'Ajout…' : inCart ? 'Au panier' : singleColumn ? (hasOptions ? 'Choisir les options' : 'Ajouter au panier') : exclusiveShelf && hasOptions ? 'Choisir' : 'Ajouter'}
                      </span>
                    </button>
                  ) : (
                    <ProductDetailLink
                      disabled={disableProductNavigation}
                      to={resolvedProductLink}
                      {...externalLinkProps}
                      className="ml-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-transparent p-1 text-white"
                      aria-label="Voir le produit"
                    >
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#e85d00]">
                        <ChevronRightIcon className="h-[17px] w-[17px]" />
                      </span>
                    </ProductDetailLink>
                  )}
                </div>
              </div>
            ) : null}

            {taobaoStyle && (freeDeliveryAvailable || installmentAvailable || wholesaleEnabled) ? (
              <div className="flex flex-wrap items-center gap-1">
                {freeDeliveryAvailable ? (
                  <span className="inline-flex items-center rounded border border-[#FF5000]/40 px-1 py-px text-[9px] font-bold leading-3 text-[#FF5000]">
                    Livraison offerte
                  </span>
                ) : null}
                {installmentAvailable ? (
                  <span className="inline-flex items-center rounded border border-[#FF5000]/40 px-1 py-px text-[9px] font-bold leading-3 text-[#FF5000]">
                    Tranche
                  </span>
                ) : null}
                {wholesaleEnabled ? (
                  <span className="inline-flex items-center rounded border border-emerald-600/40 px-1 py-px text-[9px] font-bold leading-3 text-emerald-700 dark:text-emerald-400">
                    En gros{wholesaleMinQty ? ` dès ${wholesaleMinQty}` : ''}
                  </span>
                ) : null}
              </div>
            ) : null}

            {useCommerceMobileCard && !useHomeFeed ? (
              <div className="flex min-w-0 items-center gap-2 text-[11px] font-semibold text-[#8a8378]">
                {ratingAverage > 0 ? <span className="inline-flex items-center gap-1"><StarIcon className={`h-3 w-3 fill-current ${useHomeFeed ? 'text-[#ffb300]' : 'text-[#e85d00]'}`} />{ratingAverage}</span> : null}
                {hasRealSalesData ? <span>{formatSalesCount(salesCount)} vendus</span> : null}
                {productCity ? <span className="truncate">{productCity}</span> : null}
              </div>
            ) : null}

            {!isShopProfileCompact && !useCommerceMobileCard ? (
            <div className="flex min-w-0 items-center justify-between gap-2 text-[11px] text-neutral-500">
              {isShopSeller ? (
                <Link
                  to={buildShopPath(p.user)}
                  {...externalLinkProps}
                  onClick={() => trackCardInteraction('shop_open')}
                  className="flex min-w-0 items-center gap-1.5 font-semibold text-neutral-600 hover:text-neutral-900 dark:text-neutral-300"
                >
                  {shopLogoSrc ? (
                    <img src={shopLogoSrc} alt="" className="h-5 w-5 shrink-0 rounded-full object-cover" loading="lazy" />
                  ) : (
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-neutral-100 text-[10px] text-neutral-500 dark:bg-neutral-800">
                      {shopName.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="truncate">{shopName}</span>
                  {isShopVerified ? <VerifiedBadge verified showLabel={false} className="shrink-0 text-[8px]" /> : null}
                </Link>
              ) : (
                <span className="min-w-0 truncate text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  {productCity || conditionLabel}
                </span>
              )}
              {ratingAverage > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-neutral-700 dark:text-neutral-200">
                  <StarIcon className="h-3 w-3 fill-current" />
                  {ratingAverage}
                </span>
              ) : null}
            </div>
            ) : null}

            {trustLabel && !isShopProfileCompact && !useCommerceMobileCard ? (
              <div className="inline-flex w-fit max-w-full items-center gap-1 rounded-full bg-gray-100 px-2 py-1 text-[10px] font-bold text-gray-500 dark:bg-neutral-900 dark:text-orange-300">
                <ShieldCheckIcon className="h-3 w-3 shrink-0" />
                <span className="truncate">{trustLabel}</span>
              </div>
            ) : null}

            {!useHomeFeed ? <div className="mt-auto grid grid-cols-1 items-center gap-2 border-t border-neutral-100 pt-2 dark:border-neutral-800">
              {!isOwner ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleAddToCart(e.currentTarget);
                  }}
                  disabled={adding || inCart}
                  className={`inline-flex w-full items-center justify-center rounded-full bg-neutral-950 font-extrabold text-white transition active:scale-[0.98] disabled:bg-neutral-100 disabled:text-neutral-500 dark:bg-white dark:text-neutral-950 dark:disabled:bg-neutral-800 dark:disabled:text-neutral-400 ${
                    compactCartAction
                      ? 'min-h-8 gap-1 px-2 text-[10px]'
                      : 'min-h-[40px] gap-1.5 px-3 text-xs'
                  }`}
                  aria-label={inCart ? 'Déjà dans le panier' : 'Ajouter au panier'}
                >
                  <ShoppingCartIcon className={compactCartAction ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
                  {inCart ? (compactCartAction ? 'Ajouté' : 'Dans le panier') : adding ? 'Ajout…' : compactCartAction ? 'Ajouter' : 'Ajouter au panier'}
                </button>
              ) : (
                <ProductDetailLink
                  disabled={disableProductNavigation}
                  to={resolvedProductLink}
                  {...externalLinkProps}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-full bg-neutral-950 px-3 text-xs font-extrabold text-white dark:bg-white dark:text-neutral-950"
                >
                  Voir le produit
                </ProductDetailLink>
              )}
            </div> : null}

            {addError ? <p className="text-[10px] font-semibold text-red-600">{addError}</p> : null}
            <span role="status" className="sr-only">{feedback}</span>
          </div>
        </article>

        {previewId && previewId === p._id && (
          <QuickPreview product={p} images={productImages} price={cardPricing.hasVariantPrice ? `À partir de ${discountedPrice}` : discountedPrice} originalPrice={originalPrice}
            city={productCity} owner={isOwner} inCart={inCart} adding={adding} error={addError}
            onAdd={handleAddToCart} onClose={() => setPreviewId(null)} to={resolvedProductLink} />
        )}
      </>
    );
  }

  return (
    <>
      <div
      className={`ui-card ui-card-interactive ui-hover-scale ui-card-fade-in group relative flex h-full w-full flex-col overflow-hidden ${
        isShopProfileCompact ? '!rounded-xl' : ''
      }`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {/* 🖼️ SECTION IMAGE AVEC CAROUSEL */}
      <ProductDetailLink
        disabled={disableProductNavigation}
        to={resolvedProductLink}
        {...externalLinkProps}
        onClick={(event) => {
          trackBoostClick();
          handleProductClick?.(p);
        }}
        className={mediaFrameClass}
        {...(hasMultipleImages && {
          onTouchStart: handleTouchStart,
          onTouchMove: handleTouchMove,
          onTouchEnd: handleTouchEnd
        })}
      >
        {shouldShowCarousel ? (
          /* Image Carousel with smooth sliding - Only when multiple images */
          <div className="relative w-full h-full overflow-hidden">
            {useLiteImageMode ? (
              <div
                className="relative h-full w-full"
              >
                {imagesLoaded[currentImageIndex] !== true && imagesLoaded[currentImageIndex] !== false && (
                  <div className="absolute inset-0 bg-gray-200 animate-pulse z-10"></div>
                )}
                <img
                  src={
                    imagesLoaded[currentImageIndex] === false
                      ? PLACEHOLDER_IMAGE
                      : productImages[currentImageIndex]
                  }
                  alt={`${p.title} - Image ${currentImageIndex + 1}`}
                  className="ui-media-img ui-media-img-contain"
                  onLoad={() => {
                    setImagesLoaded((prev) => {
                      if (prev[currentImageIndex] === true) return prev;
                      return { ...prev, [currentImageIndex]: true };
                    });
                    if (currentImageIndex === 0) setImageLoaded(true);
                  }}
                  onError={() => {
                    setImagesLoaded((prev) => {
                      if (prev[currentImageIndex] === false) return prev;
                      return { ...prev, [currentImageIndex]: false };
                    });
                    if (currentImageIndex === 0) setImageError(true);
                  }}
                  loading="lazy"
                  decoding="async"
                  fetchpriority="low"
                  sizes={imageSizes}
                />
              </div>
            ) : (
              <div
                className="flex h-full transition-transform duration-500 ease-in-out"
                style={{
                  transform: `translateX(-${currentImageIndex * 100}%)`,
                  width: '100%',
                  willChange: 'transform'
                }}
              >
                {productImages.map((image, index) => {
                  const isImageError = imagesLoaded[index] === false;
                  const imageSrc = isImageError ? PLACEHOLDER_IMAGE : image;
                  const isImageLoaded = imagesLoaded[index] === true;

                  return (
                    <div
                      key={`${p._id}-img-${index}-${image}`}
                      className="relative w-full h-full flex-shrink-0"
                      style={{
                        minWidth: '100%',
                        width: '100%'
                      }}
                    >
                      {!isImageLoaded && !isImageError && (
                        <div className="absolute inset-0 bg-gray-200 animate-pulse z-10"></div>
                      )}

                      <img
                        src={imageSrc}
                        alt={`${p.title} - Image ${index + 1}`}
                        className="ui-media-img ui-media-img-contain"
                        style={{
                          opacity: 1,
                          visibility: 'visible',
                          display: 'block'
                        }}
                        onLoad={() => {
                          if (!isImageError) {
                            setImagesLoaded((prev) => {
                              if (prev[index] === true) return prev;
                              return { ...prev, [index]: true };
                            });
                          }
                          if (index === 0) setImageLoaded(true);
                        }}
                        onError={() => {
                          setImagesLoaded((prev) => {
                            if (prev[index] === false) return prev;
                            return { ...prev, [index]: false };
                          });
                          if (index === 0) setImageError(true);
                        }}
                        loading="lazy"
                        decoding="async"
                        fetchpriority="low"
                        sizes={imageSizes}
                      />
                    </div>
                  );
                })}
              </div>
            )}


            {/* Carousel Indicators - Only for multiple images */}
            <div className="absolute bottom-2 sm:bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 sm:gap-2 z-30 bg-black/40 px-2 sm:px-3 py-1 sm:py-1.5 rounded-full">
              {productImages.map((_, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isTransitioning) {
                      setIsTransitioning(true);
                      setCurrentImageIndex(index);
                      setTimeout(() => setIsTransitioning(false), 500);
                    }
                  }}
                  className={`rounded-full transition-all duration-300 ${
                    index === currentImageIndex
                      ? 'w-2 h-2 max-[375px]:w-1.5 max-[375px]:h-1.5 sm:w-2.5 sm:h-2.5 bg-white shadow-sm'
                      : 'w-1.5 h-1.5 max-[375px]:w-1 max-[375px]:h-1 sm:w-2 sm:h-2 bg-white/60 hover:bg-white/80'
                  }`}
                  aria-label={`Go to image ${index + 1}`}
                />
              ))}
            </div>

            {/* Navigation arrows (desktop only) */}
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  goToPreviousImage();
                }}
                className="absolute left-1 top-1/2 -translate-y-1/2 z-30 hidden h-7 w-7 items-center justify-center rounded-full bg-white/90 shadow-sm transition-all hover:scale-105 hover:bg-white sm:flex sm:opacity-0 sm:group-hover:opacity-100"
                aria-label="Previous image"
              >
                <ChevronLeftIcon className="h-3 w-3 text-gray-700" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  goToNextImage();
                }}
                className="absolute right-1 top-1/2 -translate-y-1/2 z-30 hidden h-7 w-7 items-center justify-center rounded-full bg-white/90 shadow-sm transition-all hover:scale-105 hover:bg-white sm:flex sm:opacity-0 sm:group-hover:opacity-100"
                aria-label="Next image"
              >
                <ChevronRightIcon className="h-3 w-3 text-gray-700" />
              </button>
            </>
          </div>
        ) : (
          /* Single Image - No carousel */
          <div
            className="relative w-full h-full"
          >
            <img
              src={imageError ? PLACEHOLDER_IMAGE : productImages[0]}
              alt={p.title}
              className="ui-media-img ui-media-img-contain"
              onLoad={() => setImageLoaded(true)}
              onError={() => setImageError(true)}
              loading="lazy"
              decoding="async"
              fetchpriority="low"
              sizes={imageSizes}
            />

            
            {/* Skeleton loader */}
            {!imageLoaded && <div className="ui-skeleton absolute inset-0 z-10" />}
          </div>
        )}

        {/* 🔖 BADGES PROMOTIONNELS TAOBAO STYLE */}
        {!isShopProfileCompact && (
          <div className="absolute top-1.5 sm:top-2 left-1.5 sm:left-2 z-20 flex flex-col gap-1 sm:gap-1.5">
          {/* Badge Promo code (boutique/produit) */}
          {hasActivePromo && !hideDenseMobileBadges && (
            <div className="bg-black text-white px-1.5 sm:px-2 py-0.5 sm:py-1 rounded sm:rounded-md text-[9px] sm:text-[10px] font-black shadow-sm border border-white/20">
              Promo {promoScopeLabel} -{promoPercentLabel}%
            </div>
          )}
          {hasActiveBoost && !useCompactMobile && (
            <div className="inline-flex items-center gap-0.5 sm:gap-1 bg-white/95 text-neutral-900 px-1.5 sm:px-2 py-0.5 rounded text-[8px] sm:text-[9px] font-semibold shadow-md">
              <BoltIcon className="w-2 h-2 sm:w-2.5 sm:h-2.5" />
              Boost
            </div>
          )}
          {/* Badge Promotion Principal */}
          {hasDiscount && !hideDenseMobileBadges && (
            <div className="bg-neutral-900 text-white px-1.5 sm:px-2 py-0.5 sm:py-1 rounded sm:rounded-md text-[9px] sm:text-[10px] font-black shadow-sm border border-white/20">
              -{cardPricing.discount}%
            </div>
          )}
          
          {/* Badge 年货补贴周 Style */}
          {(hasDiscount || isNew) && !useCompactMobile && (
            <div className="bg-neutral-700 text-white px-1.5 sm:px-2 py-0.5 rounded text-[8px] sm:text-[9px] font-bold shadow-md">
              {isNew ? 'Nouveau' : 'Promo'}
            </div>
          )}

          {/* Badge Certifié */}
          {p.certified && (!useCompactMobile || hideDenseMobileBadges || (!hasActivePromo && !hasDiscount)) && (
            <div className="inline-flex items-center gap-0.5 sm:gap-1 bg-neutral-900 text-white px-1.5 sm:px-2 py-0.5 rounded text-[8px] sm:text-[9px] font-bold shadow-md">
              <ShieldCheckIcon className="w-2 h-2 sm:w-2.5 sm:h-2.5" />
              Certifié
            </div>
          )}
          {installmentAvailable && (
            <div className="inline-flex items-center gap-0.5 sm:gap-1 bg-neutral-800 text-white px-1.5 sm:px-2 py-0.5 rounded text-[8px] sm:text-[9px] font-bold shadow-md">
              <ClockIcon className="w-2 h-2 sm:w-2.5 sm:h-2.5" />
              Paiement en tranche
            </div>
          )}
          {wholesaleEnabled && (
            <div className="inline-flex items-center gap-0.5 sm:gap-1 bg-emerald-700 text-white px-1.5 sm:px-2 py-0.5 rounded text-[8px] sm:text-[9px] font-bold shadow-md">
              <CubeIcon className="w-2 h-2 sm:w-2.5 sm:h-2.5" />
              Vente en gros{wholesaleMinQty ? ` dès ${wholesaleMinQty}` : ''}
            </div>
          )}
          {pickupOnly && !useCompactMobile && (
            <div className="inline-flex items-center gap-0.5 sm:gap-1 bg-slate-700 text-white px-1.5 sm:px-2 py-0.5 rounded text-[8px] sm:text-[9px] font-bold shadow-md">
              <CubeIcon className="w-2 h-2 sm:w-2.5 sm:h-2.5" />
              Retrait boutique
            </div>
          )}
          {freeDeliveryAvailable && !hideDenseMobileBadges && (
            <div className="inline-flex items-center gap-0.5 sm:gap-1 bg-neutral-900 text-white px-1.5 sm:px-2 py-0.5 rounded text-[8px] sm:text-[9px] font-bold shadow-md">
              <ShieldCheckIcon className="w-2 h-2 sm:w-2.5 sm:h-2.5" />
              Livraison gratuite
            </div>
          )}
          </div>
        )}

        {/* Ultra-compact shop-profile cards hide the whole promo badge stack above,
            but the installment badge stays visible on its own — purchase-affecting
            info shouldn't disappear just because the grid is dense. */}
        {isShopProfileCompact && installmentAvailable && (
          <div className="absolute top-1 left-1 z-20 inline-flex items-center gap-0.5 rounded bg-neutral-800 px-1 py-0.5 text-[7px] font-bold text-white shadow-md">
            <ClockIcon className="w-2 h-2" />
            Tranche
          </div>
        )}

        {/* ❤️ BOUTON FAVORI */}
        {!isShopProfileCompact && (
          <button
            type="button"
            onClick={(event) => handleFavoriteToggle(event)}
            data-favorite-toggle="" aria-pressed={favoriteActive}
            disabled={favoritePending}
            className={`absolute top-1.5 sm:top-2 right-1.5 sm:right-2 z-30 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-2 shadow-sm transition-all duration-150 tap-feedback sm:min-h-0 sm:min-w-0 sm:p-1.5 ${
              favoriteActive
                ? 'bg-[#e85d00] text-white shadow-sm'
                : 'bg-white/95 text-gray-600 hover:scale-110 hover:bg-gray-100 hover:text-[#e85d00] hover:shadow-sm'
            } ${favoritePending ? 'scale-95 cursor-wait opacity-85' : ''}`}
            aria-label={favoriteActive ? 'Retirer des favoris' : 'Ajouter aux favoris'}
          >
            <HeartIcon
              className={`h-3.5 w-3.5 sm:w-4 sm:h-4 transition-all duration-300 ${
                favoriteActive
                  ? 'scale-110 text-white'
                  : 'text-current'
              }`}
              strokeWidth={2}
              fill={favoriteActive ? 'currentColor' : 'none'}
            />
          </button>
        )}

        {/* 📊 INDICATEURS DE VENTE TAOBAO STYLE */}
        {!useCompactMobile && (
          <div className="absolute bottom-1.5 sm:bottom-2 left-1.5 sm:left-2 right-1.5 sm:right-2 z-20">
            <div className="flex items-center gap-1 sm:gap-2 flex-wrap">
              {/* Badge Vendu/Engagement */}
              {salesCount > 0 && (
                <div className="bg-black/70 text-white px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-[9px] sm:text-[10px] font-bold">
                  {hasRealSalesData ? 'Vendu' : 'Engagement'} {formatSalesCount(salesCount)}
                </div>
              )}
              
              {/* Badge Hot Sale */}
              {isHotSale && (
                <div className="bg-neutral-700 text-white px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-[9px] sm:text-[10px] font-bold">
                  Tendance {formatSalesCount(salesCount)}
                </div>
              )}

              {/* Badge Best Seller */}
              {isBestSeller && (
                <div className="bg-black text-white px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-[9px] sm:text-[10px] font-bold flex items-center gap-0.5 sm:gap-1">
                  <TrophyIcon className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                  TOP VENTE
                </div>
              )}
            </div>
          </div>
        )}
      </ProductDetailLink>

      {/* 📦 INFOS PRODUIT TAOBAO STYLE */}
      <div
        className={`flex-1 flex flex-col min-h-0 ${
          isShopProfileCompact
            ? 'px-1.5 py-1.5 space-y-0.5'
            : useCompactMobile
              ? 'px-1.5 py-1.5 space-y-1'
              : 'px-2 sm:px-3 py-2 sm:py-3 space-y-1.5 sm:space-y-2'
        }`}
      >
        {/* Titre du produit */}
        <h3
          className={`font-bold text-gray-900 [overflow-wrap:anywhere] leading-tight ${
            isShopProfileCompact
              ? 'text-[10px] line-clamp-1'
              : useCompactMobile
              ? 'text-[11px] line-clamp-2'
              : 'text-xs sm:text-sm line-clamp-2'
          }`}
        >
          {p.title}
        </h3>

        {/* Prix avec réduction */}
        <div className={`[container-type:inline-size] flex items-baseline flex-wrap ${isShopProfileCompact ? 'gap-0.5' : useCompactMobile ? 'gap-1' : 'gap-1.5 sm:gap-2'}`}>
          <span className={`${isShopProfileCompact ? 'text-[17px]' : useCompactMobile ? 'text-[18px]' : 'text-lg sm:text-xl'} font-black text-[#e85d00] dark:text-orange-400`}>
            {priceDisplay}
          </span>
          {originalPrice && (
            <span className="text-[10px] sm:text-xs text-gray-400 line-through">{originalPrice}</span>
          )}
          {hasDiscount && !useCompactMobile && (
            <span className="text-[9px] sm:text-[10px] font-bold text-neutral-700 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800 px-1 sm:px-1.5 py-0.5 rounded">
              Prix promo
            </span>
          )}
        </div>

        {/* Stats Row */}
        {!useCompactMobile && (
          <div className="flex items-center gap-2 sm:gap-3 text-[9px] sm:text-[10px] text-gray-500 flex-wrap">
            {ratingAverage > 0 && (
              <div className="flex items-center gap-0.5 sm:gap-1">
                <StarIcon className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-neutral-700 fill-neutral-700 dark:text-neutral-200 dark:fill-neutral-200" />
                <span className="font-semibold text-gray-700">{ratingAverage}</span>
                {ratingCount > 0 && (
                  <span className="text-gray-500 hidden sm:inline">({formatSalesCount(ratingCount)})</span>
                )}
              </div>
            )}
            {commentCount > 0 && (
              <div className="flex items-center gap-0.5 sm:gap-1">
                <ChatBubbleLeftIcon className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                <span>{formatSalesCount(commentCount)}</span>
              </div>
            )}
            {salesCount > 0 && (
              <div className="flex items-center gap-0.5 sm:gap-1 text-neutral-700 dark:text-neutral-300">
                <ArrowTrendingUpIcon className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                <span className="font-semibold">
                  {hasRealSalesData ? 'Vendu' : 'Engagement'} {formatSalesCount(salesCount)}
                </span>
              </div>
            )}
          </div>
        )}

        {productCity && (
          <div
            className={`inline-flex w-fit max-w-full items-center gap-1 rounded-full border border-neutral-200 bg-white px-2 py-0.5 font-semibold text-neutral-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 ${
              isShopProfileCompact ? 'text-[8px]' : useCompactMobile ? 'text-[8px]' : 'text-[9px]'
            }`}
          >
            <MapPinIcon className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">{productCity}</span>
          </div>
        )}

        {installmentAvailable && !useCompactMobile && (
          <div className="inline-flex w-fit items-center gap-1 rounded-full border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 text-[9px] font-semibold text-neutral-700 dark:text-neutral-200">
            Paiement en plusieurs fois disponible
          </div>
        )}
        {wholesaleEnabled && !useCompactMobile && (
          <div className="inline-flex w-fit items-center gap-1 rounded-full border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 px-2 py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
            <CubeIcon className="h-2.5 w-2.5" />
            Vente en gros disponible{wholesaleMinQty ? ` dès ${wholesaleMinQty} pièces` : ''}
          </div>
        )}
        {pickupOnly && !useCompactMobile && (
          <div className="inline-flex w-fit items-center gap-1 rounded-full border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-2 py-0.5 text-[9px] font-semibold text-neutral-700 dark:text-neutral-200">
            Retrait boutique uniquement
          </div>
        )}

        {/* Badges de fonctionnalités */}
        {p.certified && !useCompactMobile && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-100 px-2 py-0.5 rounded text-[9px] font-semibold border border-neutral-200 dark:border-neutral-700">
              <ShieldCheckIcon className="w-2.5 h-2.5" />
              Garanti authentique
            </span>
            {conditionLabel === 'Neuf' && (
              <span className="bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 px-2 py-0.5 rounded text-[9px] font-semibold border border-neutral-200 dark:border-neutral-700">
                Neuf
              </span>
            )}
          </div>
        )}

        {/* Boutique info */}
        {isShopSeller && !useCompactMobile && (
          <div className="flex items-center gap-1.5 pt-1">
            {shopLogoSrc && (
              <img
                src={shopLogoSrc}
                alt={p.user?.shopName || 'Logo boutique'}
                className="h-4 w-4 rounded-full border border-gray-200 object-cover"
                loading="lazy"
              />
            )}
            <Link
              to={buildShopPath(p.user)}
              {...externalLinkProps}
              className="text-[10px] font-semibold text-[#8E8E93] truncate hover:text-neutral-700 dark:text-neutral-200"
            >
              {p.user?.shopName || 'Boutique HDMarket'}
            </Link>
            {isShopVerified ? <VerifiedBadge verified showLabel={false} className="text-[8px]" /> : null}
          </div>
        )}

        {/* 🛒 BOUTON AJOUTER AU PANIER */}
        {!isOwner && (
          <div className={`${isShopProfileCompact ? 'pt-1' : useCompactMobile ? 'pt-1.5' : 'pt-2'} border-t border-gray-100 dark:border-neutral-800`}>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleAddToCart(e.currentTarget);
              }}
              disabled={adding || inCart}
              className={`w-full inline-flex items-center justify-center ${
                compactCartAction
                  ? 'min-h-8 gap-1 px-2 rounded-full text-[10px]'
                  : isShopProfileCompact
                  ? 'min-h-[40px] gap-1 px-2 rounded-full text-[9px]'
                  : useCompactMobile
                  ? 'min-h-[40px] gap-1 px-2 rounded-full text-[9px]'
                  : 'min-h-[40px] gap-1.5 sm:gap-2 px-3 sm:px-4 rounded-full text-[10px] sm:text-xs'
              } font-semibold transition-all duration-200 active:scale-95 shadow-sm ${
                inCart
                  ? 'bg-gray-100 text-gray-500 cursor-not-allowed opacity-60'
                : adding
                  ? 'bg-neutral-700 text-white cursor-wait'
                  : 'bg-neutral-950 text-white hover:bg-neutral-800'
              }`}
            >
              <ShoppingCartIcon size={compactCartAction ? 13 : 12} className={compactCartAction ? '' : 'sm:w-4 sm:h-4'} />
              <span>
                {inCart ? (compactCartAction ? 'Ajouté' : 'Dans le panier') : adding ? 'Ajout...' : compactCartAction ? 'Ajouter' : 'Ajouter au panier'}
              </span>
            </button>
          </div>
        )}

        {/* Messages de feedback */}
        <span role="status" className="sr-only">{feedback}</span>
        {addError && !isShopProfileCompact && (
          <p className="text-[10px] text-neutral-950 dark:text-white">{addError}</p>
        )}
      </div>
      </div>

    </>
  );
}

export default memo(ProductCard);
