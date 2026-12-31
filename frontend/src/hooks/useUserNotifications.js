import { createContext, useContext, useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { io } from 'socket.io-client';
import api, { isApiCanceledError } from '../services/api';
import { clearNotificationSnapshot, loadNotificationSnapshot, saveNotificationSnapshot } from '../utils/notificationSnapshots.js';

const DEFAULT_PREFERENCES = Object.freeze({
  product_comment: true,
  reply: true,
  favorite: true,
  favorite_product_updated: true,
  rating: true,
  product_approval: true,
  product_approved: true,
  product_rejection: true,
  product_rejected: true,
  promotional: true,
  onboarding: true,
  promo_expired: true,
  boost_expired: true,
  shop_review: true,
  shop_follow: true,
  payment_pending: true,
  payment_proof_submitted: true,
  payment_validated: true,
  order_placed: true,
  order_created: true,
  order_accepted: true,
  order_rejected: true,
  order_received: true,
  order_reminder: true,
  order_delivering: true,
  order_delivered: true,
  installment_due_reminder: true,
  installment_overdue_warning: true,
  installment_payment_submitted: true,
  installment_payment_validated: true,
  installment_sale_confirmation_required: true,
  installment_sale_confirmed: true,
  installment_completed: true,
  installment_product_suspended: true,
  review_reminder: true,
  order_address_updated: true,
  order_delivery_fee_updated: true,
  order_cancellation_window_skipped: true,
  order_message: true,
  order_cancelled: true,
  delivery_assigned: true,
  delivery_in_progress: true,
  delivery_completed: true,
  delivery_request_assigned: true,
  delivery_request_in_progress: true,
  delivery_request_delivered: true,
  dispute_created: true,
  dispute_seller_responded: true,
  dispute_deadline_near: true,
  dispute_under_review: true,
  dispute_resolved: true,
  feedback_read: true,
  complaint_created: true,
  improvement_feedback_created: true,
  admin_broadcast: true,
  account_restriction: true,
  account_restriction_lifted: true,
  validation_required: true,
  shop_conversion_approved: true,
  shop_conversion_rejected: true
});

const buildDefaultPreferences = () => ({ ...DEFAULT_PREFERENCES });

const normalizePreferences = (prefs = {}) => {
  const merged = buildDefaultPreferences();
  Object.keys(merged).forEach((key) => {
    if (typeof prefs?.[key] === 'boolean') {
      merged[key] = prefs[key];
    }
  });
  return merged;
};

const buildInitialState = () => ({
  commentAlerts: 0,
  alerts: [],
  unreadCount: 0,
  preferences: buildDefaultPreferences()
});

// Preserve local read state for stale responses, but allow a new grouped or
// deduplicated event (a later receivedAt) to reopen the same notification.
export const mergeNotificationSnapshot = (previousState, serverState) => {
  const previousAlerts = Array.isArray(previousState?.alerts) ? previousState.alerts : [];
  const serverAlerts = Array.isArray(serverState?.alerts) ? serverState.alerts : [];
  const locallyReadById = new Map(
    previousAlerts
      .filter((alert) => alert?._id && alert?.isNew === false)
      .map((alert) => [String(alert._id), alert])
  );
  let staleUnreadCount = 0;
  const alerts = serverAlerts.map((alert) => {
    const locallyRead = locallyReadById.get(String(alert?._id || ''));
    if (!locallyRead || alert?.isNew === false) return alert;
    const previousEventAt = new Date(locallyRead.receivedAt || locallyRead.createdAt || 0).getTime();
    const incomingEventAt = new Date(alert.receivedAt || alert.createdAt || 0).getTime();
    if (incomingEventAt > previousEventAt) return alert;
    staleUnreadCount += 1;
    return {
      ...alert,
      isNew: false,
      readAt: locallyRead.readAt || alert?.readAt || new Date().toISOString()
    };
  });

  return {
    ...serverState,
    alerts,
    unreadCount: Math.max(0, Number(serverState?.unreadCount || 0) - staleUnreadCount),
    commentAlerts: Math.max(0, Number(serverState?.commentAlerts || 0) - staleUnreadCount)
  };
};

const applyNotificationsPatch = (prev, patch = {}) => {
  const state = prev && typeof prev === 'object' ? prev : buildInitialState();
  const alerts = Array.isArray(state.alerts) ? state.alerts : [];
  const patchType = String(patch?.type || '').trim();

  if (patchType === 'reset') {
    return buildInitialState();
  }

  if (patchType === 'markAllRead') {
    return {
      ...state,
      alerts: alerts.map((alert) => ({ ...alert, isNew: false, readAt: alert?.readAt || new Date().toISOString() })),
      unreadCount: 0,
      commentAlerts: 0
    };
  }

  if (patchType === 'markRead') {
    const ids = Array.isArray(patch.notificationIds)
      ? patch.notificationIds.map((id) => String(id))
      : [];
    if (!ids.length) return state;
    const idSet = new Set(ids);
    const unreadToMark = alerts.filter((alert) => idSet.has(String(alert?._id)) && alert?.isNew).length;
    return {
      ...state,
      alerts: alerts.map((alert) =>
        idSet.has(String(alert?._id))
          ? { ...alert, isNew: false, readAt: alert?.readAt || new Date().toISOString() }
          : alert
      ),
      unreadCount: Math.max(0, Number(state.unreadCount || 0) - unreadToMark),
      commentAlerts: Math.max(0, Number(state.commentAlerts || 0) - unreadToMark)
    };
  }

  if (patchType === 'markReadRollback') {
    const ids = Array.isArray(patch.notificationIds)
      ? patch.notificationIds.map((id) => String(id))
      : [];
    if (!ids.length) return state;
    const idSet = new Set(ids);
    const readToRestore = alerts.filter(
      (alert) => idSet.has(String(alert?._id)) && alert?.isNew === false
    ).length;
    return {
      ...state,
      alerts: alerts.map((alert) =>
        idSet.has(String(alert?._id)) ? { ...alert, isNew: true, readAt: null } : alert
      ),
      unreadCount: Number(state.unreadCount || 0) + readToRestore,
      commentAlerts: Number(state.commentAlerts || 0) + readToRestore
    };
  }

  if (patchType === 'delete') {
    const notificationId = String(patch.notificationId || '').trim();
    if (!notificationId) return state;
    const removed = alerts.find((alert) => String(alert?._id) === notificationId);
    const wasUnread = Boolean(removed?.isNew);
    return {
      ...state,
      alerts: alerts.filter((alert) => String(alert?._id) !== notificationId),
      unreadCount: wasUnread ? Math.max(0, Number(state.unreadCount || 0) - 1) : Number(state.unreadCount || 0),
      commentAlerts: wasUnread
        ? Math.max(0, Number(state.commentAlerts || 0) - 1)
        : Number(state.commentAlerts || 0)
    };
  }

  return state;
};

const shouldRefreshOrdersFromNotification = (eventName) => {
  const normalized = String(eventName || '').trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized.startsWith('order_') ||
    normalized.startsWith('installment_') ||
    normalized.startsWith('delivery_request_')
  );
};

const FRESH_MS = 30_000;
const initial = enabled => ({ counts: buildInitialState(), loading: enabled, error: '', hasData: false, fromSnapshot: false, updatedAt: 0 });
const noop = () => {};
const empty = { ...initial(false), refresh: async () => buildInitialState(), refreshIfStale: async () => buildInitialState(), updateCounts: noop, beginMutation: () => noop };
export const NotificationContext = createContext(empty);
export default function useUserNotifications() {
  return useContext(NotificationContext);
}

// One store/transport per signed-in account and market, independent of route
// and notification overlay. In-flight reads are coalesced; optimistic actions
// can never be overwritten by a response started before them.
export function useNotificationStore({ enabled, scope, token, countryId, countryCode }) {
  const session = useMemo(() => ({}), [scope, token, countryId, countryCode]);
  const currentSession = useRef(session);
  currentSession.current = session;
  const [state, setState] = useState(() => ({ ...initial(enabled), session }));
  const stateRef = useRef(state);
  const active = useRef(false);
  const flight = useRef(null);
  const controller = useRef(null);
  const generation = useRef(0);
  const revision = useRef(0);
  const mutations = useRef(0);
  const queued = useRef(false);
  const refreshTimer = useRef(null);
  const refreshNeedsEvent = useRef(false);
  const refreshRef = useRef(null);

  const publish = useCallback(updater => {
    if (!active.current || currentSession.current !== session) return stateRef.current;
    const value = typeof updater === 'function' ? updater(stateRef.current) : updater;
    const next = { ...value, session };
    stateRef.current = next;
    setState(next);
    return next;
  }, [session]);

  const updateCounts = useCallback(updater => {
    if (!active.current || currentSession.current !== session) return;
    revision.current++;
    publish(prev => ({ ...prev, counts: typeof updater === 'function' ? updater(prev.counts) : updater }));
  }, [publish, session]);

  const flushQueued = useCallback(() => {
    if (!active.current || currentSession.current !== session || !queued.current || mutations.current || flight.current) return;
    queued.current = false;
    queueMicrotask(() => { if (active.current && currentSession.current === session) void refreshRef.current?.(); });
  }, [session]);

  const beginMutation = useCallback(() => {
    if (!active.current || currentSession.current !== session) return noop;
    mutations.current++;
    revision.current++;
    if (flight.current) queued.current = true;
    let finished = false;
    return () => {
      if (finished || currentSession.current !== session) return;
      finished = true;
      mutations.current = Math.max(0, mutations.current - 1);
      revision.current++;
      if (!active.current) return;
      if (!mutations.current && stateRef.current.hasData && !stateRef.current.fromSnapshot) {
        void saveNotificationSnapshot(scope, stateRef.current.counts);
      }
      flushQueued();
    };
  }, [scope, flushQueued, session]);

  const fetchData = useCallback((options = {}) => {
    if (!enabled || !active.current || currentSession.current !== session || !token) return Promise.resolve(buildInitialState());
    const force = options.force !== false;
    const event = options.event === true;
    if (!force && stateRef.current.updatedAt && Date.now() - stateRef.current.updatedAt < FRESH_MS) {
      return Promise.resolve(stateRef.current.counts);
    }
    if (mutations.current || flight.current) {
      if (event) queued.current = true;
      return flight.current || Promise.resolve(stateRef.current.counts);
    }

    const requestGeneration = ++generation.current;
    const startRevision = revision.current;
    const abort = new AbortController();
    controller.current = abort;
    const current = () => active.current && currentSession.current === session && generation.current === requestGeneration && !abort.signal.aborted;
    publish(prev => ({ ...prev, loading: true, error: '' }));
    const promise = api.get('/users/notifications', {
      signal: abort.signal, skipCache: true, skipDedupe: true, keepOnNavigation: true, silentGlobalError: true,
      matchesAuthSession: candidate => candidate === token,
      headers: {
        'x-skip-cache': '1',
        ...(countryId ? { 'x-country-id': countryId } : countryCode ? { 'x-country-code': countryCode } : {})
      }
    }).then(({ data }) => {
      if (!current()) return stateRef.current.counts;
      if (revision.current !== startRevision || mutations.current) {
        queued.current = true;
        return stateRef.current.counts;
      }
      if (!Array.isArray(data?.alerts)) throw new Error('Impossible de charger les notifications.');
      const unread = typeof data.unreadCount === 'number' ? data.unreadCount
        : typeof data.commentAlerts === 'number' ? data.commentAlerts
        : data.alerts.filter(alert => alert.isNew).length;
      const next = publish(prev => ({
        counts: mergeNotificationSnapshot(prev.counts, {
          alerts: data.alerts, unreadCount: unread, commentAlerts: unread,
          preferences: normalizePreferences(data.preferences)
        }),
        hasData: true, fromSnapshot: false, error: '', loading: false, updatedAt: Date.now()
      }));
      void saveNotificationSnapshot(scope, next.counts);
      return next.counts;
    }).catch(error => {
      if (!current()) return stateRef.current.counts;
      if (isApiCanceledError(error) && !error?.isTimeout) {
        if (!stateRef.current.hasData) publish(prev => ({ ...prev, error: 'Impossible de charger les notifications.' }));
        return stateRef.current.counts;
      }
      if ([401, 403].includes(Number(error?.response?.status))) {
        publish({ ...initial(false), error: 'Accès aux notifications indisponible.' });
        void clearNotificationSnapshot(scope);
      } else {
        publish(prev => ({ ...prev, error: error?.response?.data?.message || error.message || 'Impossible de charger les notifications.' }));
      }
      return stateRef.current.counts;
    }).finally(() => {
      if (generation.current !== requestGeneration) return;
      flight.current = null;
      controller.current = null;
      if (active.current) publish(prev => ({ ...prev, loading: false }));
      flushQueued();
    });
    flight.current = promise;
    return promise;
  }, [enabled, token, scope, countryId, countryCode, publish, flushQueued, session]);
  refreshRef.current = fetchData;
  const refreshIfStale = useCallback(() => fetchData({ force: false }), [fetchData]);

  useEffect(() => {
    active.current = true;
    mutations.current = 0;
    revision.current = 0;
    publish(initial(enabled));
    if (!enabled || !token) {
      publish(initial(false));
    } else {
      void loadNotificationSnapshot(scope).then(snapshot => {
        if (!active.current || currentSession.current !== session || !snapshot || stateRef.current.hasData || stateRef.current.updatedAt) return;
        if (stateRef.current.error === 'Accès aux notifications indisponible.') return;
        publish(prev => ({ ...prev, counts: { ...snapshot, preferences: normalizePreferences(snapshot.preferences) }, hasData: true, fromSnapshot: true }));
      });
      void fetchData();
    }
    return () => {
      active.current = false;
      generation.current++;
      controller.current?.abort('NOTIFICATION_SESSION_CHANGED');
      controller.current = null;
      flight.current = null;
      queued.current = false;
      clearTimeout(refreshTimer.current);
      refreshNeedsEvent.current = false;
    };
  }, [enabled, token, scope, fetchData, publish, session]);

  const scheduleRefresh = useCallback((event = true) => {
    if (!enabled || !active.current) return;
    refreshNeedsEvent.current = refreshNeedsEvent.current || event;
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      const force = refreshNeedsEvent.current;
      refreshNeedsEvent.current = false;
      void fetchData({ force, event: force });
    }, 120);
  }, [enabled, fetchData]);

  useEffect(() => {
    if (!enabled || !token || typeof window === 'undefined') return;
    let cancelled = false;
    let fallbackTimer = null;
    let source = null;
    const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5001/api';
    const origin = baseUrl.replace(/\/api\/?$/, '');
    const socket = io(`${origin}/notifications`, {
      auth: { token }, transports: ['websocket', 'polling'],
      reconnectionAttempts: 20, reconnectionDelay: 800
    });
    const closeSse = () => {
      if (source) { source.close(); source = null; }
    };
    const startSse = () => {
      if (cancelled || socket.connected || source || typeof EventSource !== 'function') return;
      const url = new URL('users/notifications/stream', baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
      url.searchParams.set('token', token);
      source = new EventSource(url.toString());
      source.onopen = () => scheduleRefresh(false);
      source.onmessage = event => {
        try { const payload=JSON.parse(event.data); if(payload?.type==='connected')return; if(['product_approval','product_approved','product_rejection','product_rejected'].includes(payload?.event))window.dispatchEvent(new Event('hdmarket:seller-listings-changed')); } catch {}
        scheduleRefresh();
        window.dispatchEvent(new Event('hdmarket:admin-counts-refresh'));
      };
      // Native EventSource retries automatically when the connection drops.
    };
    socket.on('connect', () => {
      clearTimeout(fallbackTimer);
      closeSse();
      scheduleRefresh(false);
    });
    socket.on('notification', () => { scheduleRefresh(); window.dispatchEvent(new Event('hdmarket:admin-counts-refresh')); });
    socket.on('notifications:refresh', payload => {
      scheduleRefresh();
      window.dispatchEvent(new Event('hdmarket:admin-counts-refresh'));
      if(['product_approval','product_approved','product_rejection','product_rejected'].includes(payload?.event))window.dispatchEvent(new Event('hdmarket:seller-listings-changed'));
      if (shouldRefreshOrdersFromNotification(payload?.event)) window.dispatchEvent(new Event('hdmarket:orders-refresh'));
    });
    socket.on('connect_error', startSse);
    socket.on('disconnect', startSse);
    fallbackTimer = setTimeout(startSse, 2500);
    return () => {
      cancelled = true;
      clearTimeout(fallbackTimer);
      closeSse();
      socket.disconnect();
      clearTimeout(refreshTimer.current);
    };
  }, [enabled, token, scheduleRefresh]);

  useEffect(() => {
    if (!enabled) return;
    const handler = event => {
      const detail = event?.detail && typeof event.detail === 'object' ? event.detail : null;
      const patchType = String(detail?.type || '').trim();
      if (patchType) updateCounts(prev => applyNotificationsPatch(prev, detail));
      if (patchType && ['markRead', 'markReadRollback', 'markAllRead', 'delete', 'reset'].includes(patchType) && detail?.refetch !== true) return;
      scheduleRefresh();
    };
    const refreshVisible = () => {
      if (document.visibilityState !== 'hidden') void refreshIfStale();
    };
    window.addEventListener('hdmarket:notifications-refresh', handler);
    window.addEventListener('online', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    const poll = setInterval(refreshVisible, 60_000);
    return () => {
      window.removeEventListener('hdmarket:notifications-refresh', handler);
      window.removeEventListener('online', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
      clearInterval(poll);
      clearTimeout(refreshTimer.current);
    };
  }, [enabled, scheduleRefresh, updateCounts, refreshIfStale]);

  const visibleState = state.session === session ? state : initial(enabled);
  return { ...visibleState, refresh: fetchData, refreshIfStale, updateCounts, beginMutation };
}

export const triggerNotificationsRefresh = (detail = null) => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('hdmarket:notifications-refresh', {
      detail: detail && typeof detail === 'object' ? detail : undefined
    })
  );
};
