import { captureMonitoring } from '../services/productMonitoring';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import api from '../services/api';
import AuthContext from './AuthContext';
import { useCountry } from './CountryContext';
import { useToast } from './ToastContext';
import { readGuestCart, writeGuestCart, clearGuestCart, guestCartSelections } from '../utils/guestCart';
import {
  buildCartItemMutationKey, getCartItemProductId, getCartItemSelectionKey,
  patchCartItemQuantity, recalculateCart, projectCartQuantity
} from '../utils/cartPricing';
import { createOptimisticMutationQueue } from '../utils/optimisticMutationQueue';
import { lightTap } from '../utils/haptic';

const initialCart = {
  items: [], totals: { quantity: 0, subtotal: 0 }, countryId: '', currency: '', updatedAt: null
};

const CartContext = createContext({
  cart: initialCart, displayQuantity: 0, loading: false, mutating: false, error: '',
  addItem: async () => {}, updateItem: async () => {}, removeItem: async () => {},
  clearCart: async () => {}, refresh: async () => {}
});

const normalizeResponse = data => data ? recalculateCart(data, { preservePricing: true }) : initialCart;
const sameLine = (item, key) => buildCartItemMutationKey({
  productId: getCartItemProductId(item), selectionKey: getCartItemSelectionKey(item)
}) === key;
const normalizeMutationQuantity = (quantity, fallback) =>
  Number.isFinite(Number(quantity)) ? Math.max(0, Math.trunc(Number(quantity))) : fallback;

export const CartProvider = ({ children }) => {
  const { user } = useContext(AuthContext);
  const { country, loading: countryLoading } = useCountry();
  const { showToast, dismissToasts } = useToast();
  const countryId = String(country?.id || country?._id || '');
  const currency = country?.currency?.code || 'XAF';
  const userId = String(user?._id || user?.id || '');
  const token = user?.token || '';
  const activeRef = useRef(null);
  const guestQueue = useRef(Promise.resolve());
  const [view, setView] = useState(null);
  const [loadedSession, setLoadedSession] = useState(null);
  const [errorState, setErrorState] = useState(null);

  // Separate queues per account, country and auth session. Using identity in
  // the completion guards also protects A → B → A navigation.
  if (!activeRef.current || activeRef.current.userId !== userId ||
      activeRef.current.countryId !== countryId || activeRef.current.token !== token) {
    const session = {
      userId, countryId, token, toastScope: Symbol('cart'), revision: new Map(), clearRevision: 0
    };
    session.queue = createOptimisticMutationQueue(initialCart, (cart, pending, confirmed) => {
      if (activeRef.current === session) {
        setView({ session, cart, mutating: pending.length > 0, displayQuantity: projectCartQuantity(confirmed, pending) });
      }
    });
    activeRef.current = session;
  }
  const session = activeRef.current;
  const isActive = useCallback(() => activeRef.current === session, [session]);
  const setError = useCallback(message => {
    if (isActive()) setErrorState({ session, message: message || '' });
  }, [session, isActive]);
  const markLoaded = useCallback(() => {
    if (isActive()) setLoadedSession(session);
  }, [session, isActive]);
  const cart = view?.session === session ? view.cart : initialCart;
  const mutating = view?.session === session ? view.mutating : false;
  const displayQuantity = view?.session === session ? view.displayQuantity : 0;
  const error = errorState?.session === session ? errorState.message : '';
  const loading = loadedSession !== session || Boolean(countryLoading);
  const countryHeaders = useMemo(() => ({ headers: { 'x-country-id': countryId } }), [countryId]);
  const authOptions = useMemo(() => ({
    ...countryHeaders, matchesAuthSession: candidate => (candidate || '') === token, silentGlobalError: true
  }), [countryHeaders, token]);

  const ensureGuestMerged = useCallback(async () => {
    if (!userId) return;
    // Guest additions initiated before sign-in must finish saving before we
    // read the merge snapshot. An older response never clears a newer cart.
    await guestQueue.current.catch(() => {});
    if (!isActive()) return;
    const guest = readGuestCart(countryId);
    if (!guest.items?.length || !guest.mergeId) return;
    const { data } = await api.post('/cart/merge', {
      mergeId: guest.mergeId, items: guestCartSelections(guest)
    }, authOptions);
    clearGuestCart(countryId, guest.mergeId);
    if (data.rejected?.length) setError(`${data.rejected.length} article(s) ne sont plus disponibles. Les autres ont été conservés.`);
    return data;
  }, [userId, countryId, authOptions, isActive, setError]);

  const fetchCart = useCallback(async () => {
    if (!isActive()) return;
    if (!countryId) { markLoaded(); return; }
    try {
      await session.queue.refresh(async () => {
        if (!isActive()) return;
        setError('');
        if (!userId) {
          const guest = readGuestCart(countryId);
          // Show the local cart immediately, then reconcile with the API.
          session.queue.setConfirmed(normalizeResponse(guest));
          markLoaded();
          if (!guest.items.length) return normalizeResponse(guest);
          try {
            const { data } = await api.post('/cart/preview', { items: guestCartSelections(guest) }, {
              ...countryHeaders, silentGlobalError: true
            });
            if (!isActive() || readGuestCart(countryId).mergeId !== guest.mergeId) return;
            if (data.rejected?.length) setError('Certains articles ne sont plus disponibles et ont été retirés du panier.');
            return normalizeResponse(writeGuestCart(countryId, { ...data, mergeId: guest.mergeId }, { changed: false }));
          } catch { return normalizeResponse(readGuestCart(countryId)); }
        }
        const merged = await ensureGuestMerged();
        if (!isActive()) return;
        const { data } = merged ? { data: merged } : await api.get('/cart', { ...authOptions, skipCache: true, skipDedupe: true });
        return normalizeResponse(data);
      });
    } catch (e) {
      if (isActive()) {
        if (e.response?.status === 401) session.queue.setConfirmed(initialCart);
        else setError(e.response?.data?.message || e.message || 'Erreur lors du chargement du panier.');
      }
    } finally { markLoaded(); }
  }, [countryId, countryHeaders, authOptions, ensureGuestMerged, session, userId, isActive, setError, markLoaded]);

  useEffect(() => {
    if (!session.initialized) {
      session.initialized = true;
      void fetchCart();
    }
    return () => dismissToasts(session.toastScope);
  }, [session, fetchCart, dismissToasts]);

  const mutateGuest = useCallback(async (mutation) => {
    // The queue serializes previews; read the persisted cart at execution time
    // to include another tab's changes while never overwriting a newer merge.
    const current = readGuestCart(countryId);
    const next = await mutation(current);
    const latest = readGuestCart(countryId);
    if (latest.mergeId !== current.mergeId) {
      session.queue.setConfirmed(normalizeResponse(latest));
      throw new Error('Le panier a changé dans un autre onglet. Vérifiez-le avant de réessayer.');
    }
    return normalizeResponse(writeGuestCart(countryId, { ...next, countryId, currency }));
  }, [countryId, currency, session]);

  const previewGuest = useCallback(async (items) => {
    const { data } = await api.post('/cart/preview', { items }, { ...countryHeaders, silentGlobalError: true });
    return data;
  }, [countryHeaders]);

  const enqueue = useCallback(async (operation, fallbackError) => {
    if (!countryId) throw new Error('Choisissez votre pays avant d’ajouter un article.');
    if (!isActive()) throw new Error('La session a changé.');
    setError('');
    const work = session.queue.enqueue({
      ...operation,
      run: async (confirmed) => {
        let base = confirmed;
        if (userId) {
          if (!isActive()) throw new Error('La session a changé.');
          const merged = await ensureGuestMerged();
          if (!isActive()) throw new Error('La session a changé.');
          if (merged) {
            base = normalizeResponse(merged);
            session.queue.setConfirmed(base);
          }
        }
        return operation.run(base);
      }
    });
    if (!userId) guestQueue.current = Promise.allSettled([guestQueue.current, work]);
    lightTap();
    try {
      const result = await work;
      setError('');
      markLoaded();
      return result;
    } catch (e) {
      if (isActive()) {
        setError(e.response?.data?.message || e.message || fallbackError);
        // If a connection broke after the server might have committed the edit,
        // reread its authoritative cart rather than auto-retrying an addition.
        if (userId && (e?.possiblyCommitted || !Number(e?.response?.status))) void fetchCart();
      }
      throw e;
    }
  }, [countryId, session, userId, isActive, ensureGuestMerged, setError, markLoaded, fetchCart]);

  const addItem = useCallback(async (productId, quantity = 1, selectedAttributes = []) => {
    const safeQuantity = normalizeMutationQuantity(quantity, 1);
    if (!productId || safeQuantity < 1) throw new Error('Article ou quantité invalide.');
    const key = buildCartItemMutationKey({ productId, selectedAttributes });
    session.revision.set(key, (session.revision.get(key) || 0) + 1);
    await enqueue({
      key, type: 'add', quantity: safeQuantity,
      // The badge updates now; pricing and availability remain server-verified.
      apply: current => current,
      run: async () => {
        if (!userId) return mutateGuest(async current => {
          const data = await previewGuest([...guestCartSelections(current), { productId, quantity: safeQuantity, selectedAttributes }]);
          if (data.rejected?.some(item => String(item.productId) === String(productId))) {
            throw new Error('Ce produit ou cette option est indisponible.');
          }
          return data;
        });
        const { data } = await api.post('/cart/items', { productId, quantity: safeQuantity, selectedAttributes }, authOptions);
        return normalizeResponse(data);
      }
    }, 'Impossible d’ajouter l’article au panier.');
    if (isActive()) captureMonitoring('cart_item_added', { quantity: safeQuantity });
  }, [enqueue, session, userId, mutateGuest, previewGuest, authOptions, isActive]);

  const updateItem = useCallback(async (productId, quantity, selectedAttributes = [], selectionKey = '') => {
    const safeQuantity = normalizeMutationQuantity(quantity, 0);
    if (!productId) throw new Error('Article invalide.');
    const key = buildCartItemMutationKey({ productId, selectionKey, selectedAttributes });
    session.revision.set(key, (session.revision.get(key) || 0) + 1);
    const apply = current => patchCartItemQuantity(current, { productId, quantity: safeQuantity, selectedAttributes, selectionKey });
    await enqueue({
      key, type: 'update', quantity: safeQuantity, apply,
      run: async confirmed => {
        if (!userId) return mutateGuest(current => previewGuest(guestCartSelections(apply(current))));
        try {
          const { data } = safeQuantity > 0
            ? await api.put(`/cart/items/${productId}`, { quantity: safeQuantity, selectionKey, selectedAttributes }, authOptions)
            : await api.delete(`/cart/items/${productId}`, { ...authOptions, params: selectionKey ? { selectionKey } : undefined, data: { selectionKey, selectedAttributes } });
          return normalizeResponse(data);
        } catch (e) {
          if (safeQuantity === 0 && Number(e.response?.status || 0) === 404) return apply(confirmed);
          throw e;
        }
      }
    }, 'Impossible de mettre à jour le panier.');
  }, [enqueue, session, userId, mutateGuest, previewGuest, authOptions]);

  const removeItem = useCallback(async (productId, selectedAttributes = [], selectionKey = '', { offerUndo = true } = {}) => {
    const key = buildCartItemMutationKey({ productId, selectionKey, selectedAttributes });
    const latest = session.queue.getPending().filter(op => op.key === key).at(-1);
    if (latest?.type === 'remove') return latest.promise;
    const item = session.queue.snapshot().items.find(line => sameLine(line, key));
    const revision = (session.revision.get(key) || 0) + 1;
    const clearRevision = session.clearRevision;
    session.revision.set(key, revision);
    const apply = current => patchCartItemQuantity(current, { productId, quantity: 0, selectionKey, selectedAttributes });
    await enqueue({
      key, type: 'remove', apply,
      run: async confirmed => {
        if (!userId) return mutateGuest(current => previewGuest(guestCartSelections(apply(current))));
        try {
          const { data } = await api.delete(`/cart/items/${productId}`, {
            ...authOptions, params: selectionKey ? { selectionKey } : undefined, data: { selectionKey, selectedAttributes }
          });
          return normalizeResponse(data);
        } catch (e) {
          if (Number(e.response?.status || 0) === 404) return apply(confirmed);
          throw e;
        }
      }
    }, 'Impossible de retirer l’article.');
    const stillLatest = () => isActive() && session.revision.get(key) === revision &&
      session.clearRevision === clearRevision && !session.queue.snapshot().items.some(line => sameLine(line, key));
    if (item && offerUndo && stillLatest()) {
      showToast('Article retiré du panier.', {
        variant: 'info', duration: 8000, scope: session.toastScope,
        action: { label: 'Annuler', onClick: async () => {
          if (!stillLatest()) return;
          try {
            await addItem(productId, item.quantity, item.selectedAttributes || []);
            if (isActive()) showToast('Article remis au panier.', { scope: session.toastScope });
          } catch (e) {
            if (isActive()) showToast(e.response?.data?.message || 'Impossible de restaurer cet article.', { variant: 'error', scope: session.toastScope });
          }
        }}
      });
    }
  }, [enqueue, session, userId, mutateGuest, previewGuest, authOptions, isActive, addItem, showToast]);

  const clearCart = useCallback(async () => {
    session.clearRevision += 1;
    const apply = current => ({ ...current, items: [], totals: { quantity: 0, subtotal: 0 } });
    await enqueue({
      type: 'clear', apply,
      run: async () => {
        if (!userId) return mutateGuest(() => initialCart);
        const { data } = await api.delete('/cart', authOptions);
        return normalizeResponse(data);
      }
    }, 'Impossible de vider le panier.');
  }, [enqueue, session, userId, mutateGuest, authOptions]);

  const value = useMemo(() => ({
    cart, displayQuantity, loading: loading || mutating, mutating, error,
    addItem, updateItem, removeItem, clearCart, refresh: fetchCart
  }), [cart, displayQuantity, loading, mutating, error, addItem, updateItem, removeItem, clearCart, fetchCart]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export default CartContext;
