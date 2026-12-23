import { startCartCheckout } from '../utils/buyNow';
import { guestCartSelections } from '../utils/guestCart';
import RoutePageSkeleton from '../components/RoutePageSkeleton';
import RecentlyViewedShelf from '../components/RecentlyViewedShelf';
import ProductCard from '../components/ProductCard';
import { useCountry } from '../context/CountryContext';
import api from '../services/api';
import ComplementaryProducts from '../components/commerce-ai/ComplementaryProducts';
import { PLACEHOLDER_IMAGE } from '../utils/placeholderImage';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import CartContext from '../context/CartContext';
import AuthContext from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { buildProductPath } from '../utils/links';
import useDesktopExternalLink from '../hooks/useDesktopExternalLink';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';
import BaseModal, { ModalBody, ModalFooter, ModalHeader } from '../components/modals/BaseModal';
import SelectedAttributesList from '../components/orders/SelectedAttributesList';
import { useAppSettings } from '../context/AppSettingsContext';
import { validateSelectedAttributes } from '../utils/productAttributes';
import { buildCartItemMutationKey } from '../utils/cartPricing';
import CartDeliveryEstimate from '../components/CartDeliveryEstimate';

function EmptyCartSuggestions() {
  const { country } = useCountry();
  const [suggestions, setSuggestions] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    setSuggestions([]);
    api.get('/products/public', { params: { limit: 4 }, signal: controller.signal })
      .then(({ data }) => {
        const items = Array.isArray(data) ? data : data?.items;
        if (!controller.signal.aborted && Array.isArray(items)) setSuggestions(items.slice(0, 4));
      })
      .catch(() => {
        // Keep the cart usable if optional recommendations are offline.
        if (!controller.signal.aborted) setSuggestions([]);
      });
    return () => controller.abort();
  }, [country?.id, country?._id]);
  return (
    <div className="mt-4 space-y-5">
      <RecentlyViewedShelf max={6} />
      {suggestions.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-black">À découvrir</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {suggestions.map(product => <ProductCard key={product._id} p={product} homeFeed />)}
          </div>
        </section>
      )}
    </div>
  );
}

const TrashIcon = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M4 7h16" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
    <path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12" />
    <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
  </svg>
);

const ShoppingBagIcon = ({ className }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
  </svg>
);

const CloseIcon = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

const UndoIcon = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h11a5 5 0 0 1 0 10h-1" />
  </svg>
);

const formatPrice = (value) => formatPriceWithStoredSettings(value);

const lineKey = item => buildCartItemMutationKey({
  productId: item.product?._id || item.product, selectedAttributes: item.selectedAttributes
});

export default function Cart({ onClose }) {
  const { country } = useCountry();
  const { user } = useContext(AuthContext);
  const countryId = country?.id || country?._id;
  const scope = 'hdmarket:saved:' + (user?._id || user?.id || 'guest') + ':' + countryId;
  return <CartContent key={scope} onClose={onClose} scope={scope} countryId={countryId} />;
}

function CartContent({ scope, countryId, onClose }) {
  const navigate = useNavigate();
  const { cart, loading, error, addItem, updateItem, removeItem, clearCart } = useContext(CartContext);
  const { user } = useContext(AuthContext);
  const { showToast } = useToast();
  const { t } = useAppSettings();
  const [pending, setPending] = useState({});
  const [qtyPending, setQtyPending] = useState({});
  const [qtyDrafts, setQtyDrafts] = useState({});
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showDistanceWarning, setShowDistanceWarning] = useState(false);
  const [lastRemoved, setLastRemoved] = useState(null);
  const [restoring, setRestoring] = useState(false);
  const undoTimerRef = useRef(null);
  const externalLinkProps = useDesktopExternalLink();

  useEffect(() => () => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
  }, []);

  const items = cart.items || [];
  const [excluded, setExcluded] = useState([]);
  const [saved, setSaved] = useState(() => {
    try { return JSON.parse(localStorage.getItem(scope)) || []; } catch { return []; }
  });
  const [preview, setPreview] = useState(null);
  const [retry, setRetry] = useState(0);
  const chosen = useMemo(() => items.filter(item => !excluded.includes(lineKey(item))), [items, excluded]);
  const partial = chosen.length > 0 && chosen.length < items.length;
  const request = partial ? JSON.stringify(guestCartSelections({ items: chosen })) : '';
  useEffect(() => {
    if (!request) { setPreview(null); return; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const lines = JSON.parse(request);
        const { data } = await api.post('/cart/preview', { items: lines }, { signal: controller.signal });
        if (data.rejected?.length || data.items?.length !== lines.length || !data.totals) throw new Error();
        if (!controller.signal.aborted) setPreview({ request, data });
      } catch {
        if (!controller.signal.aborted) setPreview({ request, error: true });
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request, retry]);
  const quote = partial && preview?.request === request ? preview : null;
  const pricing = partial && !quote?.data;
  const priced = partial ? quote?.data?.items || [] : chosen;
  const totals = (partial ? quote?.data : chosen.length ? cart : null)?.totals || { quantity: 0, subtotal: 0 };
  const changeSaved = next => {
    localStorage.setItem(scope, JSON.stringify(next));
    setSaved(next);
  };
  const moveSaved = async (item, restore) => {
    const key = lineKey(item);
    const rest = saved.filter(entry => lineKey(entry) !== key);
    setRestoring(true);
    try {
      if (restore) {
        await addItem(item.product._id, item.quantity, item.selectedAttributes);
        changeSaved(rest);
        setExcluded(prev => prev.filter(id => id !== key));
      } else {
        const { _id, title, slug } = item.product;
        changeSaved([...rest, { product: { _id, title, slug }, quantity: item.quantity, selectedAttributes: item.selectedAttributes || [] }]);
        try { await removeItem(_id, item.selectedAttributes || [], item.selectionKey || ''); }
        catch (err) { changeSaved(saved); throw err; }
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Impossible de déplacer cet article.', { variant: 'error' });
    } finally { setRestoring(false); }
  };
  const incompleteOptionItems = useMemo(
    () =>
      chosen.filter((item) => {
        const attributes = item?.product?.attributes || [];
        if (!Array.isArray(attributes) || attributes.length === 0) return false;
        return !validateSelectedAttributes({
          productAttributes: attributes,
          selectedAttributes: item?.selectedAttributes || []
        }).valid;
      }),
    [chosen]
  );
  const buyerCity = useMemo(() => (user?.city || '').trim(), [user?.city]);
  const getCartItemKey = (item) =>
    String(item?.cartItemId || buildCartItemMutationKey({ productId: item?.product?._id, selectionKey: item?.selectionKey, selectedAttributes: item?.selectedAttributes }));

  const sellerCityData = useMemo(() => {
    const normalize = (value) => value?.toString().trim().toLowerCase();
    const buyer = normalize(buyerCity);
    const cityMap = new Map();
    const mismatched = new Set();

    chosen.forEach(({ product }) => {
      const rawCity = (product?.user?.city || product?.city || '').toString().trim();
      if (!rawCity) return;
      const normalized = normalize(rawCity);
      if (!cityMap.has(normalized)) {
        cityMap.set(normalized, rawCity);
      }
      if (buyer && normalized !== buyer) {
        mismatched.add(normalized);
      }
    });

    return {
      buyer,
      buyerDisplay: buyerCity?.toString().trim() || '',
      uniqueCities: Array.from(cityMap.values()),
      mismatchedCities: Array.from(mismatched).map((key) => cityMap.get(key) || key)
    };
  }, [chosen, buyerCity]);

  const changeQuantity = async (item, quantity) => {
    const productId = item?.product?._id;
    const cartItemKey = getCartItemKey(item);
    const parsedQuantity = Number.parseInt(String(quantity), 10);
    if (!productId || !cartItemKey || !Number.isFinite(parsedQuantity)) return;
    const value = Math.max(1, parsedQuantity);
    if (value === Number(item?.quantity || 0)) return;
    // Qty syncs are tracked separately from removals so the card never dims/locks
    // while stepping; the stepper shows the target value instantly instead.
    setQtyPending((prev) => ({ ...prev, [cartItemKey]: value }));
    try {
      await updateItem(productId, value, item?.selectedAttributes || [], item?.selectionKey || '');
    } catch (e) {
      showToast(e?.response?.data?.message || t('cartPage.updateError', 'Impossible de modifier la quantité.'), { variant: 'error' });
    } finally {
      setQtyPending((prev) => {
        const next = { ...prev };
        delete next[cartItemKey];
        return next;
      });
    }
  };

  // Direct typing edits a local draft; the server call happens once, on blur/Enter.
  const commitQtyDraft = (item) => {
    const cartItemKey = getCartItemKey(item);
    const raw = qtyDrafts[cartItemKey];
    setQtyDrafts((prev) => {
      const next = { ...prev };
      delete next[cartItemKey];
      return next;
    });
    if (raw === undefined || String(raw).trim() === '') return;
    changeQuantity(item, raw);
  };

  const handleRemove = async (item) => {
    const productId = item?.product?._id || item?.product;
    if (!productId) {
      showToast('Impossible de supprimer cet article : produit introuvable.', { variant: 'error' });
      return;
    }
    const cartItemKey = getCartItemKey(item);
    setPending((prev) => ({ ...prev, [cartItemKey]: true }));
    try {
      await removeItem(productId, item?.selectedAttributes || [], item?.selectionKey || '');
      // Offer a one-tap undo instead of an irreversible confirmation prompt.
      const snapshot = {
        productId,
        quantity: Number(item?.quantity || 1),
        selectedAttributes: item?.selectedAttributes || [],
        title: item?.product?.title || 'Article'
      };
      setLastRemoved(snapshot);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      undoTimerRef.current = setTimeout(() => setLastRemoved(null), 7000);
    } catch (e) {
      showToast(e?.response?.data?.message || t('cartPage.removeError', 'Impossible de retirer l\'article.'), { variant: 'error' });
    } finally {
      setPending((prev) => ({ ...prev, [cartItemKey]: false }));
    }
  };

  const handleUndoRemove = async () => {
    if (!lastRemoved || restoring) return;
    const snapshot = lastRemoved;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setRestoring(true);
    try {
      await addItem(snapshot.productId, snapshot.quantity, snapshot.selectedAttributes);
      setLastRemoved(null);
    } catch (e) {
      showToast(e?.response?.data?.message || t('cartPage.restoreError', 'Impossible de restaurer l\'article.'), { variant: 'error' });
    } finally {
      setRestoring(false);
    }
  };

  const handleClear = async () => {
    setPending({ all: true });
    try {
      await clearCart();
      setShowClearConfirm(false);
    } catch (e) {
      console.error(e);
    } finally {
      setPending({});
    }
  };

  const updatingCart = restoring || loading || Object.values(pending).some(Boolean) || Object.keys(qtyPending).length > 0;
  const checkoutDisabled = updatingCart || pricing || !chosen.length;
  const openCheckout = () => {
    if (checkoutDisabled) return;
    if (!partial) return navigate(user ? '/orders/checkout' : '/guest/checkout');
    try {
      navigate(startCartCheckout(JSON.parse(request), user?._id || user?.id, countryId));
    } catch {
      showToast('Impossible de préparer la sélection. Vérifiez le stockage du navigateur.', { variant: 'error' });
    }
  };
  const handleCheckoutClick = () => {
    if (checkoutDisabled) return;
    if (incompleteOptionItems.length > 0) {
      const firstItem = incompleteOptionItems[0];
      showToast(
        t('cartPage.chooseAllOptions', 'Choisissez toutes les options du produit avant de commander.'),
        { variant: 'warning' }
      );
      navigate(buildProductPath(firstItem.product), {
        state: { focusProductOptions: true, returnTo: '/cart' }
      });
      return;
    }
    if (sellerCityData.buyer && sellerCityData.mismatchedCities.length > 0) {
      setShowDistanceWarning(true);
      return;
    }
    openCheckout();
  };

  const handleProceedCheckout = () => {
    setShowDistanceWarning(false);
    openCheckout();
  };

  const handleCancelCheckout = () => {
    // Closing a delivery warning must never mutate the user's cart.
    setShowDistanceWarning(false);
  };

  const disableAll = restoring || Boolean(pending.all);

  // Calculate savings
  const totalSavings = priced.reduce((sum, item) => {
    if (item.variantPriceApplied) return sum;
    const discount = item.product.discount || 0;
    const originalPrice = item.product.priceBeforeDiscount || item.product.price;
    const savings = discount > 0 ? (originalPrice - item.product.price) * item.quantity : 0;
    return sum + savings;
  }, 0);
  const totalWholesaleSavings = priced.reduce(
    (sum, item) => sum + Number(item?.wholesale?.savingsAmount || 0),
    0
  );

  return ( 
    <div className="hd-products-flow min-h-screen">
      <div className="max-w-7xl mx-auto px-3 py-5 pb-24 sm:px-6 sm:py-8 lg:px-8 space-y-5 sm:space-y-7">
      <header className="flex min-h-[60px] items-center border-b border-[#f5f2ee] bg-white px-2 sm:rounded-2xl sm:border">
        <button type="button" onClick={onClose || (() => window.history.state?.idx > 0 ? navigate(-1) : navigate('/', { replace: true }))} className="inline-flex h-11 w-11 items-center justify-center text-[#231f1b]" aria-label={t('nav.closeCart', 'Fermer le panier')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
        <h1 className="min-w-0 flex-1 text-[17px] font-black text-[#231f1b]">
          {t('cartPage.title', 'Mon panier')} <span className="font-semibold text-[#8a8378]">({items.length})</span>
        </h1>
          {items.length > 0 && (
            <button onClick={() => setShowClearConfirm(true)} disabled={disableAll} className="inline-flex min-h-11 items-center px-3 text-[13px] font-bold text-[#8a8378] disabled:opacity-60">
              {t('cartPage.clear', 'Vider')}
            </button>
          )}
      </header>
      {!user && <div className="flex flex-wrap justify-between gap-2 rounded-xl bg-orange-50 p-3 text-sm text-orange-900">
        <span>Commandez sans créer de compte.</span>
        <Link className="font-bold underline" to="/guest/track">Suivre ma commande</Link>
      </div>}

      {items.length > 0 && <div className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-orange-100 bg-white p-3 shadow-sm">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-orange-700" checked={chosen.length === items.length}
            ref={node => { if (node) node.indeterminate = partial; }}
            onChange={e => setExcluded(e.target.checked ? [] : items.map(lineKey))} />
          Tout ({chosen.length}/{items.length})
        </label>
        <span aria-live="polite" className="text-sm font-bold tabular-nums">
          {quote?.error ? <button onClick={() => { setPreview(null); setRetry(n => n + 1); }} className="text-orange-800 underline">Recalculer</button>
            : pricing ? 'Calcul…' : <><span className="sr-only">Sous-total sélectionné </span>{formatPrice(totals.subtotal)}</>}
        </span>
        <button disabled={checkoutDisabled} onClick={handleCheckoutClick} className="min-h-11 rounded-full bg-orange-700 px-4 text-sm font-bold text-white disabled:opacity-50">Commander</button>
      </div>}
      {/* Clear Cart Confirmation Modal Enhanced */}
      <BaseModal
        isOpen={showClearConfirm}
        onClose={() => setShowClearConfirm(false)}
        size="md"
        mobileSheet
        initialFocusSelector="[data-cancel-clear]"
        ariaLabel={t('cartPage.clearTitle', 'Vider le panier')}
      >
        <ModalHeader
          title={t('cartPage.clearTitle', 'Vider le panier')}
          subtitle={t('cartPage.irreversible', 'Action irréversible')}
          onClose={() => setShowClearConfirm(false)}
        />
        <ModalBody className="space-y-4 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-red-100">
            <TrashIcon className="h-8 w-8 text-red-600" />
          </div>
          <p className="text-sm font-medium text-gray-600">
            {t('cartPage.clearConfirm', 'Êtes-vous sûr de vouloir supprimer tous les articles de votre panier ?')}
          </p>
        </ModalBody>
        <ModalFooter>
          <div className="flex gap-3">
            <button
              data-cancel-clear
              onClick={() => setShowClearConfirm(false)}
              className="flex-1 rounded-xl bg-stone-100 px-5 py-3 text-sm font-semibold text-stone-800 transition-all hover:bg-[rgba(120,120,128,0.18)]"
            >
              {t('common.cancel', 'Annuler')}
            </button>
            <button
              onClick={handleClear}
              disabled={pending.all}
              className="flex-1 rounded-xl bg-red-700 px-2 py-3 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:bg-red-800 active:scale-95 disabled:opacity-60"
            >
              {pending.all ? t('cartPage.clearing', 'Suppression...') : t('cartPage.clearTitle', 'Vider le panier')}
            </button>
          </div>
        </ModalFooter>
      </BaseModal>

      {/* Distance Warning Modal */}
      <BaseModal
        isOpen={showDistanceWarning}
        onClose={handleCancelCheckout}
        size="lg"
        mobileSheet
        ariaLabel={t('cartPage.distanceTitle', 'Attention à la distance')}
      >
        <ModalHeader
          title={t('cartPage.distanceTitle', 'Attention à la distance')}
          subtitle={t('cartPage.distanceSubtitle', 'Vérifiez les villes des vendeurs avant de confirmer')}
          onClose={handleCancelCheckout}
        />
        <ModalBody className="space-y-3">
          <p className="text-sm font-medium text-gray-700">
            {t('cartPage.distanceWarning', 'Certains vendeurs sont dans une autre ville. La livraison peut prendre plus de temps.')}
          </p>
          {sellerCityData.mismatchedCities.length > 0 ? (
            <p className="text-xs text-gray-600">
              {t('cartPage.sellers', 'Vendeurs')} : <span className="font-semibold text-gray-900">{sellerCityData.mismatchedCities.join(', ')}</span>
            </p>
          ) : null}
          {sellerCityData.buyerDisplay ? (
            <p className="text-xs text-gray-600">
              {t('cartPage.yourCity', 'Votre ville')} : <span className="font-semibold text-gray-900">{sellerCityData.buyerDisplay}</span>
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={handleCancelCheckout}
              disabled={pending.all}
              className="flex-1 rounded-xl bg-gray-100 px-5 py-3 text-sm font-semibold text-gray-700 transition-all hover:bg-gray-200 disabled:opacity-60"
            >
              {pending.all ? t('cartPage.cancelling', 'Annulation…') : t('common.cancel', 'Annuler')}
            </button>
            <button
              type="button"
              onClick={handleProceedCheckout}
              disabled={pending.all}
              className="flex-1 rounded-xl bg-amber-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:bg-amber-700 active:scale-95 disabled:opacity-60"
            >
              {t('cartPage.continueAnyway', 'Continuer quand même')}
            </button>
          </div>
        </ModalFooter>
      </BaseModal>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 shadow-sm sm:p-5">
          <p className="text-red-700 text-sm font-semibold">{error}</p>
        </div>
      )}

      {saved.length > 0 && <details open={!items.length} className="rounded-2xl border bg-white p-4">
        <summary className="cursor-pointer text-sm font-bold">Pour plus tard ({saved.length}) · sur cet appareil</summary>
        {saved.map(item => <div key={lineKey(item)} className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
          <div><Link className="font-bold" to={buildProductPath(item.product)}>{item.product.title} × {item.quantity}</Link>
            <SelectedAttributesList selectedAttributes={item.selectedAttributes} compact /></div>
          <div className="flex gap-3">
            <button disabled={updatingCart} className="min-h-11 font-bold text-orange-800" onClick={() => moveSaved(item, true)}>Remettre au panier</button>
            <button disabled={updatingCart} className="min-h-11" onClick={() => {
              try { changeSaved(saved.filter(entry => lineKey(entry) !== lineKey(item))); }
              catch { showToast('Suppression impossible.', { variant: 'error' }); }
            }}>Retirer</button>
          </div>
        </div>)}
      </details>}
      {loading && items.length === 0 ? (
        <RoutePageSkeleton />
      ) : items.length === 0 ? (
        <section>
        <div className="rounded-2xl border border-gray-200 bg-white px-5 py-6 text-center shadow-sm sm:py-16">
          <div className="w-24 h-24 bg-gray-100 rounded-2xl flex items-center justify-center mx-auto mb-6 ring-1 ring-gray-200">
            <ShoppingBagIcon className="w-12 h-12 text-[#e85d00]" />
          </div>
          <h2 className="text-2xl sm:text-3xl font-black text-gray-900 mb-3">{t('cartPage.emptyTitle', 'Panier vide')}</h2>
          <p className="text-gray-600 mb-8 max-w-sm mx-auto font-medium">
            {t('cartPage.emptySubtitle', 'Découvrez nos produits et ajoutez vos articles préférés.')}
          </p>
          <Link
            to="/products"
            className="bg-[#c2410c] text-white hover:bg-orange-800 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 py-3.5 font-black"
          >
            <ShoppingBagIcon className="w-5 h-5" />
            {t('cartPage.discover', 'Découvrir les produits')}
          </Link>
        </div>
        <EmptyCartSuggestions />
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_400px] xl:gap-7">
          {/* Cart Items Enhanced */}
          <div className="space-y-3 sm:space-y-4">
            {/* Undo banner — one-tap restore after a removal */}
            {lastRemoved && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white px-3.5 py-2.5 shadow-sm">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500">
                    <TrashIcon className="h-4 w-4" />
                  </span>
                  <p className="min-w-0 truncate text-sm font-semibold text-gray-700">
                    « {lastRemoved.title} » {t('cartPage.removed', 'retiré du panier')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleUndoRemove}
                  disabled={restoring}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#e85d00] px-4 py-2 text-xs font-black text-white transition hover:bg-[#f45f00] active:scale-95 disabled:opacity-60"
                >
                  <UndoIcon className="h-3.5 w-3.5" />
                  {restoring ? '…' : t('cartPage.undo', 'Annuler')}
                </button>
              </div>
            )}
            {items.map((item) => {
              const display = quote?.data?.items.find(line => lineKey(line) === lineKey(item)) || item;
              const { product, quantity, lineTotal, unitPrice } = display;
              const discount = product.discount || 0;
              const bundleApplied = Boolean(display.bundle?.applied);
              const bundleDiscountPercent = Number(display.bundle?.discountPercent || 0);
              const wholesaleEligible = Boolean(item.wholesale?.eligible) && !item.variantPriceApplied;
              const wholesaleApplied = wholesaleEligible && Boolean(item.wholesale?.applied);
              const wholesaleTier = wholesaleApplied ? item.wholesale?.tier : null;
              const nextWholesaleTier = wholesaleEligible ? item.wholesale?.nextTier : null;
              const wholesaleTiers = wholesaleEligible
                ? [...(Array.isArray(product.wholesaleTiers) ? product.wholesaleTiers : [])]
                    .filter((tier) => Number(tier?.minQty) > 0 && Number(tier?.unitPrice) > 0)
                    .sort((a, b) => Number(a.minQty) - Number(b.minQty))
                : [];
              const cartItemKey = getCartItemKey(item);
              
              const isRemoving = Boolean(pending[cartItemKey]);
              return (
                <div
                  key={cartItemKey}
                  className={`group relative rounded-2xl border border-gray-200 bg-white p-3 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-sm sm:p-5 ${isRemoving ? 'pointer-events-none opacity-50' : ''}`}
                >
                  <div className="mb-2 flex min-h-11 flex-wrap items-center justify-between gap-1 pr-10 text-xs font-bold">
                    <label className="flex min-h-11 cursor-pointer items-center gap-2">
                      <input type="checkbox" className="h-5 w-5 accent-orange-700" aria-label={'Sélectionner ' + product.title}
                        checked={!excluded.includes(lineKey(item))}
                        onChange={e => {
                          const checked = e.target.checked;
                          setExcluded(prev => checked ? prev.filter(key => key !== lineKey(item)) : [...prev, lineKey(item)]);
                        }} />
                      {excluded.includes(lineKey(item)) ? 'Non retenu' : 'Sélectionné'}
                    </label>
                    <button disabled={updatingCart} className="min-h-11 text-orange-800" onClick={() => moveSaved(item, false)}>Garder pour plus tard</button>
                  </div>
                  {/* One-tap remove — always visible in the corner */}
                  <button
                    type="button"
                    onClick={() => handleRemove(item)}
                    disabled={disableAll || isRemoving}
                    aria-label={t('cartPage.remove', 'Retirer du panier')}
                    title={t('cartPage.remove', 'Retirer du panier')}
                    className="absolute right-2 top-2 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-gray-400 shadow-sm ring-1 ring-gray-200 transition hover:bg-red-50 hover:text-red-600 hover:ring-red-200 active:scale-90 disabled:opacity-50"
                  >
                    {isRemoving ? (
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-red-500 border-t-transparent" />
                    ) : (
                      <CloseIcon className="h-4 w-4" />
                    )}
                  </button>
                  <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 sm:flex sm:gap-5 sm:pr-9">
                    {/* Product Image Enhanced - Much Smaller on Mobile */}
                    <div className="w-full shrink-0 sm:w-36 lg:w-40">
                      <Link
                        to={buildProductPath(product)}
                        {...externalLinkProps}
                        className="block relative overflow-hidden rounded-xl aspect-square bg-gray-100 transition-all duration-300"
                      >
                        <img
                          src={item.variantImage || product.images?.[0] || PLACEHOLDER_IMAGE}
                          alt={product.title}
                          className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                          loading="lazy"
                        />
                        {discount > 0 && !item.variantPriceApplied && (
                          <div className="absolute left-2 top-2 rounded-full bg-[#e85d00] px-2 py-1 text-[10px] font-black text-white shadow-sm">
                            -{discount}%
                          </div>
                        )}
                      </Link>
                    </div>

                    {/* Product Details Enhanced - Much Smaller on Mobile */}
                    <div className="contents sm:block sm:min-w-0 sm:flex-1 sm:space-y-3">
                      <div className="contents sm:flex sm:flex-col sm:gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0 flex-1 space-y-1.5 break-words pr-8 sm:space-y-3 sm:pr-0">
                  <Link
                    to={buildProductPath(product)}
                    {...externalLinkProps}
                    className="line-clamp-2 text-sm font-black text-gray-900 transition-colors hover:text-[#e85d00] sm:text-lg"
                  >
                            {product.title}
                          </Link>
                          {product.category && <p className="text-[11px] sm:text-sm text-gray-500 font-semibold">{t('cartPage.category', 'Catégorie')} : <span className="text-gray-800">{product.category}</span></p>}
                          <SelectedAttributesList
                            selectedAttributes={item.selectedAttributes}
                            compact
                            className="pt-1"
                          />
                          
                          {/* Price Display Enhanced - Much Smaller on Mobile */}
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                            <p className={`text-xs font-black ${wholesaleApplied ? 'text-emerald-700' : 'text-stone-600'}`}>
                              {formatPrice(unitPrice)} / {t('cartPage.unit', 'unité')}
                            </p>
                            {wholesaleApplied && Number(product.price || 0) > Number(unitPrice || 0) ? (
                              <span className="text-[10px] font-semibold text-gray-400 line-through">
                                {formatPrice(product.price)}
                              </span>
                            ) : null}
                          </div>
                          {wholesaleEligible ? (
                            <div className={`rounded-xl border px-3 py-2.5 ${wholesaleApplied ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className={`text-[11px] font-black ${wholesaleApplied ? 'text-emerald-800' : 'text-amber-900'}`}>
                                    {wholesaleApplied
                                      ? `${wholesaleTier?.label || 'Prix de gros appliqué'} · dès ${wholesaleTier?.minQty} unités`
                                      : 'Prix de gros disponible'}
                                  </p>
                                  {wholesaleApplied && Number(item.wholesale?.savingsAmount || 0) > 0 ? (
                                    <p className="mt-0.5 text-[10px] font-bold text-emerald-700">
                                      Vous économisez {formatPrice(item.wholesale.savingsAmount)} sur cet article.
                                    </p>
                                  ) : null}
                                  {nextWholesaleTier ? (
                                    <p className={`mt-0.5 text-[10px] font-semibold ${wholesaleApplied ? 'text-emerald-700' : 'text-amber-800'}`}>
                                      {Number(item.wholesale?.quantityToNextTier || 0) > 0
                                        ? `Ajoutez ${item.wholesale.quantityToNextTier} unité${item.wholesale.quantityToNextTier > 1 ? 's' : ''} pour payer ${formatPrice(nextWholesaleTier.unitPrice)} / unité.`
                                        : `Dès ${nextWholesaleTier.minQty} unités : ${formatPrice(nextWholesaleTier.unitPrice)} / unité.`}
                                    </p>
                                  ) : null}
                                </div>
                                {nextWholesaleTier ? (
                                  <button
                                    type="button"
                                    onClick={() => changeQuantity(item, nextWholesaleTier.minQty)}
                                    disabled={disableAll || isRemoving || qtyPending[cartItemKey] !== undefined}
                                    className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg bg-gray-950 px-3 text-[10px] font-black text-white transition active:scale-95 disabled:opacity-50"
                                  >
                                    Passer à {nextWholesaleTier.minQty}
                                  </button>
                                ) : null}
                              </div>
                              {wholesaleTiers.length > 1 ? (
                                <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5" aria-label="Paliers de prix de gros">
                                  {wholesaleTiers.map((tier) => {
                                    const active = Number(wholesaleTier?.minQty || 0) === Number(tier.minQty);
                                    return (
                                      <button
                                        key={`${cartItemKey}-wholesale-${tier.minQty}`}
                                        type="button"
                                        onClick={() => changeQuantity(item, tier.minQty)}
                                        disabled={disableAll || isRemoving || qtyPending[cartItemKey] !== undefined}
                                        className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-black transition disabled:opacity-50 ${active ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-gray-200 bg-white text-gray-600 hover:border-emerald-300'}`}
                                      >
                                        {tier.minQty}+ · {formatPrice(tier.unitPrice)}
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                          {bundleApplied && (
                            <p className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[10px] font-bold text-green-700">
                              🎁 {t('cartPage.bundleApplied', 'Prix du lot appliqué')} (-{bundleDiscountPercent}%)
                            </p>
                          )}
                        </div>

                        <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3 sm:border-0 sm:pt-0 lg:flex-col lg:items-end">
                          {/* Stepper compact (style Taobao) : − | qté | + , saisie directe validée au blur */}
                          {(() => {
                            const qtySyncing = qtyPending[cartItemKey] !== undefined;
                            const qtyDisplayed = qtyDrafts[cartItemKey] ?? qtyPending[cartItemKey] ?? quantity;
                            return (
                              <div className="inline-flex shrink-0 items-center overflow-hidden rounded-full border border-gray-200 bg-white shadow-sm">
                                <button
                                  type="button"
                                  onClick={() => (quantity <= 1 ? handleRemove(item) : changeQuantity(item, quantity - 1))}
                                  disabled={disableAll || isRemoving || qtySyncing}
                                  aria-label={quantity <= 1 ? t('cartPage.remove', 'Retirer du panier') : t('cartPage.decrease', 'Diminuer la quantité')}
                                  title={quantity <= 1 ? t('cartPage.remove', 'Retirer du panier') : t('cartPage.decrease', 'Diminuer la quantité')}
                                  className={`flex h-11 w-11 items-center justify-center transition active:bg-gray-100 disabled:opacity-40 ${quantity <= 1
                                    ? 'text-red-500 hover:bg-red-50'
                                    : 'text-gray-700 hover:bg-gray-50'}`}
                                >
                                  {quantity <= 1 ? <TrashIcon className="h-[18px] w-[18px]" /> : <span className="text-xl font-black leading-none">−</span>}
                                </button>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  aria-label={t('cartPage.quantity', 'Quantité')}
                                  value={qtyDisplayed}
                                  onChange={(e) => {
                                    const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 4);
                                    setQtyDrafts((prev) => ({ ...prev, [cartItemKey]: digits }));
                                  }}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onBlur={() => commitQtyDraft(item)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') e.currentTarget.blur();
                                  }}
                                  disabled={disableAll || isRemoving}
                                  className={`!h-11 !min-h-0 !w-12 !min-w-0 !rounded-none !border-y-0 !border-x !border-stone-200 !bg-transparent !p-0 !shadow-none text-center text-base font-black outline-none transition focus:bg-[#FFF7F0] disabled:text-gray-400 ${qtySyncing ? 'animate-pulse text-[#e85d00]' : 'text-gray-900'}`}
                                />
                                <button
                                  type="button"
                                  onClick={() => changeQuantity(item, quantity + 1)}
                                  disabled={disableAll || isRemoving || qtySyncing}
                                  aria-label={t('cartPage.increase', 'Augmenter la quantité')}
                                  className="flex h-11 w-11 items-center justify-center text-gray-700 transition hover:bg-gray-50 hover:text-[#e85d00] active:bg-gray-100 disabled:opacity-40"
                                >
                                  <span className="text-xl font-black leading-none">+</span>
                                </button>
                              </div>
                            );
                          })()}

                          {/* Line Total Enhanced - Much Smaller on Mobile */}
                          <div className="text-right">
                            <div className="whitespace-nowrap text-base font-black tabular-nums text-neutral-950 sm:text-lg">
                              {formatPrice(lineTotal)}
                            </div>
                          </div>
                        </div>
                      </div>

                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Order Summary Enhanced */}
          <div className="space-y-4">
            <div className="xl:sticky xl:top-32 rounded-2xl border border-[#e2dcd2] bg-white p-5 shadow-sm sm:p-6">
              <h2 className="mb-5 text-xl font-black text-[#231f1b]">{t('cartPage.summary', 'Résumé')}</h2>
              
              <div className="space-y-4">
                {/* Items Count Enhanced */}
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#6b6459]">{t('cartPage.subtotal', 'Sous-total')} ({totals.quantity} {t(totals.quantity > 1 ? 'cartPage.items' : 'cartPage.item', totals.quantity > 1 ? 'articles' : 'article')})</span>
                  <span className="whitespace-nowrap text-base font-black tabular-nums text-[#231f1b] sm:text-lg">{pricing ? '—' : formatPrice(totals.subtotal)}</span>
                </div>

                {/* Savings Enhanced */}
                {totalSavings > 0 && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-semibold text-[#6b6459]">{t('cartPage.savings', 'Économies')}</span>
                    <span className="text-lg font-black text-emerald-700">-{formatPrice(totalSavings)}</span>
                  </div>
                )}

                {totalWholesaleSavings > 0 && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-semibold text-[#6b6459]">Économies prix de gros</span>
                    <span className="text-lg font-black text-emerald-700">-{formatPrice(totalWholesaleSavings)}</span>
                  </div>
                )}

                {(totalSavings > 0 || totalWholesaleSavings > 0) && (
                  <p className="text-xs text-gray-500">Économies déjà incluses dans le sous-total.</p>
                )}

                {priced.length > 0 && <CartDeliveryEstimate key={cart.countryId} items={priced} subtotal={totals.subtotal} />}

                {/* Info Note Enhanced */}
                <div className="border-t border-[#f0ebe4] pt-4">
                  <p className="text-center text-xs font-semibold leading-relaxed text-[#6b6459]">
                    {t('cartPage.trust', 'Paiement sécurisé · Livraison suivie · Support HDMarket')}
                  </p>
                </div>

                {/* Action Buttons Enhanced */}
                <div className="space-y-3 pt-2">
                  {incompleteOptionItems.length > 0 ? (
                    <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-left">
                      <p className="text-sm font-black text-orange-900">
                        {t('cartPage.optionsMissing', 'Options de produit manquantes')}
                      </p>
                      <p className="mt-1 text-xs font-semibold leading-5 text-orange-800">
                        {t(
                          'cartPage.optionsMissingHint',
                          'Sélectionnez chaque option requise avant de passer la commande.'
                        )}
                      </p>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleCheckoutClick}
                    disabled={checkoutDisabled}
                    aria-busy={updatingCart}
                    className={`block min-h-[52px] w-full rounded-full py-4 text-center font-black ${
                      incompleteOptionItems.length > 0
                        ? 'bg-black text-white'
                        : 'hd-primary-button'
                    }`}
                  >
                    {updatingCart ? t('cartPage.updatingCart', 'Mise à jour…') : incompleteOptionItems.length > 0
                      ? t('cartPage.completeOptions', 'Compléter les options')
                      : t('cartPage.checkout', 'Passer la commande')}
                  </button>
                </div>
              </div>
            </div>

          </div>
          <div className="min-w-0 xl:col-span-2">
            {items.length > 0 && <ComplementaryProducts key={items.map(item => item.product?._id || item.product).join(',')} productId={items[0]?.product?._id || items[0]?.product} exclude={items.map(item => item.product?._id || item.product).filter(Boolean)} />}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
