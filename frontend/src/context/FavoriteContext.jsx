import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState
} from 'react';
import api from '../services/api';
import AuthContext from './AuthContext';
import { useToast } from './ToastContext';
import { createOptimisticMutationQueue } from '../utils/optimisticMutationQueue';
import { lightTap } from '../utils/haptic';
import { captureMonitoring } from '../services/productMonitoring';

const EMPTY_FAVORITES = [];
const FavoriteContext = createContext({
  favorites: EMPTY_FAVORITES,
  loading: false,
  mutating: false,
  refreshFavorites: () => Promise.resolve(),
  addFavorite: () => Promise.resolve(),
  removeFavorite: () => Promise.resolve(),
  toggleFavorite: () => Promise.resolve(),
  isFavorite: () => false
});

const getId = (item) => String(item?._id || '');
const withFavorite = (list, product) => list.some(item => getId(item) === getId(product))
  ? list : [{ ...product }, ...list];
const withoutFavorite = (list, id) => list.filter(item => getId(item) !== id);

export const FavoriteProvider = ({ children }) => {
  const { user } = useContext(AuthContext);
  const { showToast, dismissToasts } = useToast();
  const token = user?.token || '';
  // A fresh queue for every auth session (including A → B → A). A late
  // response or old Undo callback can never populate another account.
  const currentRef = useRef(null);
  const [view, setView] = useState(null);
  const [loadedSession, setLoadedSession] = useState(null);
  if (!currentRef.current || currentRef.current.token !== token) {
    const session = { token, toastScope: Symbol('favorites'), revision: new Map() };
    session.queue = createOptimisticMutationQueue(EMPTY_FAVORITES, (favorites, pending) => {
      if (currentRef.current === session) setView({ session, favorites, mutating: pending.length > 0 });
    });
    currentRef.current = session;
  }
  const session = currentRef.current;
  const favorites = view?.session === session ? view.favorites : EMPTY_FAVORITES;
  const mutating = view?.session === session ? view.mutating : false;
  const loading = Boolean(token) && loadedSession !== session;
  const requestOptions = useMemo(() => ({
    matchesAuthSession: candidate => (candidate || '') === token,
    silentGlobalError: true
  }), [token]);

  const fetchFavorites = useCallback(async () => {
    if (!token || currentRef.current !== session) return;
    try {
      await session.queue.refresh(async () => {
        if (currentRef.current !== session) return;
        const { data } = await api.get('/users/favorites', { ...requestOptions, skipCache: true, skipDedupe: true });
        return Array.isArray(data) ? data : [];
      });
    } catch (error) {
      // Transient network failures preserve the previously confirmed list.
      if ([401, 403].includes(Number(error?.response?.status))) session.queue.setConfirmed([]);
    } finally {
      if (currentRef.current === session) setLoadedSession(session);
    }
  }, [session, token, requestOptions]);

  useEffect(() => {
    if (token && !session.initialized) {
      session.initialized = true;
      void fetchFavorites();
    }
    return () => dismissToasts(session.toastScope);
  }, [fetchFavorites, session, token, dismissToasts]);

  const isFavorite = useCallback(
    (productId) => favorites.some(item => getId(item) === String(productId || '')),
    [favorites]
  );

  const setFavorite = useCallback(async (id, product, enabled, { offerUndo = true } = {}) => {
    if (!token || !id || currentRef.current !== session) throw new Error('Authentification requise');
    const queue = session.queue;
    const lastOperation = queue.getPending().filter(op => op.id === id).at(-1);
    const exists = queue.snapshot().some(item => getId(item) === id);
    if (exists === enabled) {
      // Replaying an explicit add (e.g. a pending login action)
      // waits for the original request and cannot increment the server twice.
      if (lastOperation?.enabled === enabled) await lastOperation.promise;
      return true;
    }
    const removed = !enabled ? queue.snapshot().find(item => getId(item) === id) : null;
    const revision = (session.revision.get(id) || 0) + 1;
    session.revision.set(id, revision);
    const apply = enabled ? list => withFavorite(list, product) : list => withoutFavorite(list, id);
    try {
      const pending = queue.enqueue({
        id, enabled, apply,
        run: async (confirmed) => {
          if (currentRef.current !== session) throw new Error('La session a changé.');
          if (enabled) {
            await api.post('/users/favorites', { productId: id }, requestOptions);
          } else {
            await api.delete(`/users/favorites/${id}`, requestOptions);
          }
          return apply(confirmed);
        }
      });
      lightTap();
      await pending;
      if (enabled) captureMonitoring('product_favorited');
      if (!enabled && removed && offerUndo && currentRef.current === session && session.revision.get(id) === revision) {
        showToast('Article retiré des favoris.', {
          variant: 'info', duration: 8000, scope: session.toastScope,
          action: { label: 'Annuler', onClick: async () => {
            if (currentRef.current !== session || session.revision.get(id) !== revision) return;
            await setFavorite(id, removed, true, { offerUndo: false });
            if (currentRef.current === session) showToast('Article remis dans les favoris.', { scope: session.toastScope });
          }}
        });
      }
      return true;
    } catch (error) {
      if (currentRef.current === session) {
        showToast(error?.response?.data?.message || 'Impossible de modifier les favoris. Réessayez.', {
          variant: 'error', scope: session.toastScope
        });
        if (error?.possiblyCommitted || !Number(error?.response?.status)) void fetchFavorites();
      }
      throw error;
    }
  }, [session, token, requestOptions, showToast, fetchFavorites]);

  const addFavorite = useCallback(product => setFavorite(getId(product), product, true), [setFavorite]);
  const removeFavorite = useCallback(productId => setFavorite(String(productId || ''), null, false), [setFavorite]);
  const toggleFavorite = useCallback(async (product) => {
    const id = getId(product);
    if (!id) return null;
    // Read the optimistic queue synchronously rather than a potentially stale
    // React render when multiple controls are activated in quick succession.
    const enabled = !session.queue.snapshot().some(item => getId(item) === id);
    await setFavorite(id, product, enabled);
    return enabled;
  }, [session, setFavorite]);

  const value = useMemo(() => ({
    favorites, loading, mutating, refreshFavorites: fetchFavorites, addFavorite, removeFavorite, toggleFavorite, isFavorite
  }), [favorites, loading, mutating, fetchFavorites, addFavorite, removeFavorite, toggleFavorite, isFavorite]);

  return <FavoriteContext.Provider value={value}>{children}</FavoriteContext.Provider>;
};

export default FavoriteContext;
