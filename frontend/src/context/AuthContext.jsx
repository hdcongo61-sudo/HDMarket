import { watchSession } from '../utils/watchSession';
import { disconnectPush } from '../utils/disconnectPush';
import { setRecentViewsUser } from '../utils/recentViews';
import React, { createContext, useEffect, useLayoutEffect, useState } from 'react';
import api, { abortPendingRequests, clearAllCache } from '../services/api';
import { jwtDecode } from 'jwt-decode';
import storage from '../utils/storage';
import indexedDB, { STORES } from '../utils/indexedDB';
import { clearSearchCache } from '../utils/searchCache';
import { clearUserDataOnLogout } from '../utils/clearUserDataOnLogout';
import { queryClient } from '../lib/queryClient';
import { clearSellerSessionMemory } from '../utils/sellerSessionMemory';
import { clearNotificationSnapshots } from '../utils/notificationSnapshots';
import { normalizeUser } from '../utils/normalizeUser';
import { appAlert } from '../utils/appDialog';
import { setErrorTrackingUser } from '../utils/errorTracking';

export const defaultAuthContextValue = {
  user: null,
  loading: false,
  login: async () => {},
  logout: async () => {},
  updateUser: async () => {}
};

const AuthContext = createContext(defaultAuthContextValue);

const isJwtExpired = (payload) => {
  const exp = Number(payload?.exp || 0);
  if (!Number.isFinite(exp) || exp <= 0) return false;
  return Date.now() >= exp * 1000;
};

const readPersistedUser = async () => {
  if (typeof window === 'undefined') return null;
  try {
    await storage.restoreTabSession();
    const token = await storage.get('qm_token');
    if (!token) { clearSellerSessionMemory(); return null; }

    const payload = jwtDecode(token);
    if (!payload.id || isJwtExpired(payload)) {
      clearSellerSessionMemory();
      void disconnectPush().catch(() => {});
      await storage.remove('qm_token');
      await storage.remove('qm_user');
      return null;
    }
    const stored = await storage.get('qm_user');
    const matches = stored && (stored.id || stored._id) &&
      (!stored.id || stored.id === payload.id) && (!stored._id || stored._id === payload.id);
    return normalizeUser({ ...(matches ? stored : {}), id: payload.id, _id: payload.id, role: payload.role, token });
  } catch {
    clearSellerSessionMemory();
    void disconnectPush().catch(() => {});
    await storage.remove('qm_token');
    await storage.remove('qm_user');
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loginPreview, setLoginPreview] = useState(null);
  useLayoutEffect(() => { setRecentViewsUser(user?._id || user?.id || null); }, [user?._id, user?.id]);
  const [loading, setLoading] = useState(true);

  // Load persisted user on mount
  useEffect(() => {
    let mounted = true;
    let resolved = false;
    const timeout = setTimeout(() => {
      if (!mounted || resolved) return;
      setLoading(false);
    }, 8000);

    readPersistedUser()
      .then((userData) => {
        if (!mounted) return;
        setUser(userData);
      })
      .finally(() => {
        resolved = true;
        clearTimeout(timeout);
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
      clearTimeout(timeout);
    };
  }, []);

  // Keeps the error tracker's user in sync for login, logout, and restore of a
  // persisted session alike. Id and role only — no name, email, or phone. No-op
  // unless VITE_SENTRY_DSN is set.
  useEffect(() => {
    setErrorTrackingUser(user?.id ? { id: user.id, role: user.role } : null);
  }, [user?.id, user?.role]);

  const persistUser = async (data) => {
    const { token: _token, ...rest } = data || {};
    try {
      await storage.set('qm_user', rest);
    } catch {}
  };

  const login = async (data, { rememberMe = true } = {}) => {
    storage.setRememberMe(rememberMe);
    if (!data?.token || !(await storage.set('qm_token', data.token))) {
      await Promise.allSettled([storage.remove('qm_token'), storage.remove('qm_user')]);
      throw Object.assign(new Error('Impossible d’enregistrer la session sur cet appareil.'), {
        code: 'SESSION_STORAGE_UNAVAILABLE'
      });
    }
    clearSellerSessionMemory();
    queryClient.clear();
    if (user?.token) abortPendingRequests('USER_LOGIN');
    await clearNotificationSnapshots();
    const userData = normalizeUser(data);
    await persistUser(userData);
    setUser(userData);
    setLoginPreview({ userId: userData._id || userData.id });
  };

  const signingOut = React.useRef(false);
  const logout = async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    setLoginPreview(null);
    const logoutToken = String(user?.token || '').trim();

    // 1. Clear UI state first (instant feedback)
    setUser(null);

    // 2. Clear client caches synchronously
    clearSellerSessionMemory();
    queryClient.clear();
    abortPendingRequests('USER_LOGOUT');

    // Finish local removal before navigating, even when the network is unavailable.
    await Promise.allSettled([
      storage.remove('qm_token'),
      storage.remove('qm_user'),
      clearNotificationSnapshots()
    ]);
    storage.setRememberMe(true);
    const authConfig = {
      timeout: 2000,
      silentGlobalError: true,
      headers: { Authorization: 'Bearer ' + logoutToken }
    };
    const tasks = [
      disconnectPush(),
      clearAllCache(),
      clearSearchCache(),
      indexedDB.clear(STORES.PRODUCTS),
      indexedDB.clear(STORES.SEARCH_RESULTS),
      indexedDB.clear(STORES.SHOP_DATA),
      clearUserDataOnLogout({ clearBrowserCaches: true })
    ];
    if (logoutToken) {
      tasks.push(api.post('/auth/logout', {}, authConfig), api.post('/users/logout-cache', {}, authConfig));
    }
    let timeout;
    await Promise.race([
      Promise.allSettled(tasks),
      new Promise(resolve => { timeout = setTimeout(resolve, 2500); })
    ]);
    clearTimeout(timeout);
    if (typeof window !== 'undefined') window.location.replace('/');
  };

  useEffect(() => {
    if (!user?.token) return undefined;
    return watchSession({
      token: user.token, api, readToken: () => storage.get('qm_token'),
      expire: logout,
      changed: () => {
        if (signingOut.current) return;
        setLoginPreview(null);
        setUser(null);
        clearSellerSessionMemory();
        queryClient.clear();
        abortPendingRequests('USER_CHANGED');
        window.location.replace('/');
      }
    });
    // The watcher belongs to one bearer session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.token]);

  useEffect(() => {
    if (!user?.token) return undefined;
    let cancelled = false;
    const fetchProfile = async () => {
      if (cancelled || !user?.token) return;
      try {
        const { data } = await api.get('/users/profile');
        if (cancelled) return;
        updateUser(data);
      } catch (e) {
        if (cancelled) return;
        if (
          e.response?.status === 403 &&
          ['ACCOUNT_BLOCKED', 'ACCOUNT_INACTIVE', 'ACCOUNT_LOCKED'].includes(
            e.response?.data?.code
          )
        ) {
          const message =
            e.response?.data?.message ||
            'Votre compte n’est plus actif. Contactez le support pour plus d’informations.';
          logout();
          appAlert(message);
        }
      }
    };
    const timer = setTimeout(fetchProfile, 900);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.token]);

  const updateUser = async (patch) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = normalizeUser({ ...prev, ...patch });
      persistUser(next);
      return next;
    });
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, updateUser, loginPreview, setLoginPreview }}>
      {children}
    </AuthContext.Provider>
  );
};

export default AuthContext;
