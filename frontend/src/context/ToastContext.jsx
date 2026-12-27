import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

const ToastContext = createContext({ showToast: () => {}, dismissToasts: () => {} });

const VARIANT_STYLES = {
  success: 'border-green-200 bg-white text-green-700',
  error: 'border-red-200 bg-white text-red-700',
  info: 'border-neutral-200 bg-white text-neutral-700'
};

const VARIANT_ICON_BG = {
  success: 'bg-green-100 text-green-600',
  error: 'bg-red-100 text-red-600',
  info: 'bg-neutral-100 text-neutral-800'
};

export const ToastProvider = ({ children }) => {
  const [connectionError, setConnectionError] = useState(false);
  const [toasts, setToasts] = useState([]);
  useEffect(() => {
    if (!connectionError) return undefined;
    const clear = () => setConnectionError(false);
    window.addEventListener('online', clear);
    const timer = window.setTimeout(clear, 15000);
    return () => {
      window.removeEventListener('online', clear);
      window.clearTimeout(timer);
    };
  }, [connectionError]);

  const lastGlobalErrorToastRef = useRef({ key: '', at: 0 });
  const toastTimers = useRef(new Map());
  const invokedActions = useRef(new Set());

  const clearToastTimer = useCallback((id) => {
    clearTimeout(toastTimers.current.get(id));
    toastTimers.current.delete(id);
  }, []);

  const removeToast = useCallback((id) => {
    clearToastTimer(id);
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, [clearToastTimer]);

  const dismissToasts = useCallback((scope) => {
    setToasts((prev) => prev.filter((toast) => {
      if (toast.scope !== scope) return true;
      clearToastTimer(toast.id);
      return false;
    }));
  }, [clearToastTimer]);

  const scheduleExpiry = useCallback((id, duration) => {
    clearToastTimer(id);
    if (Number.isFinite(duration) && duration > 0) {
      toastTimers.current.set(id, setTimeout(() => removeToast(id), duration));
    }
  }, [clearToastTimer, removeToast]);

  const showToast = useCallback(
    (message, options = {}) => {
      if (!message) return;
      const normalized =
        typeof options === 'string'
          ? { variant: options }
          : Array.isArray(options)
          ? {}
          : options;

      const { variant = 'success', duration = 4000, scope = null, action = null } = normalized;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const validAction = action?.label && typeof action?.onClick === 'function' ? action : null;
      setToasts((prev) => [...prev, { id, message, variant, duration, scope, action: validAction }]);
      scheduleExpiry(id, duration);
    },
    [scheduleExpiry]
  );

  const runAction = useCallback(async (toast) => {
    if (!toast.action || invokedActions.current.has(toast.id)) return;
    invokedActions.current.add(toast.id);
    removeToast(toast.id);
    try {
      await toast.action.onClick();
    } catch {
      // Mutation providers report failed undo with context-specific errors.
    } finally {
      invokedActions.current.delete(toast.id);
    }
  }, [removeToast]);

  useEffect(() => () => {
    toastTimers.current.forEach(clearTimeout);
    toastTimers.current.clear();
  }, []);

  const contextValue = useMemo(
    () => ({
      showToast, dismissToasts, connectionError, setConnectionError
    }),
    [showToast, dismissToasts, connectionError]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleGlobalError = (event) => {
      const message = String(
        event?.detail?.message || 'Une erreur est survenue. Veuillez réessayer.'
      ).trim();
      if (!message) return;
      const code = String(event?.detail?.code || 'GLOBAL_ERROR');
      const requestId = String(event?.detail?.requestId || '').trim();
      if (code === 'ERR_NETWORK' || message.startsWith('Connexion indisponible.')) {
        setConnectionError(true);
        return;
      }
      const throttleKey = `${code}:${message}`;
      const now = Date.now();
      const previous = lastGlobalErrorToastRef.current;
      if (previous.key === throttleKey && now - previous.at < 6000) {
        return;
      }
      lastGlobalErrorToastRef.current = { key: throttleKey, at: now };
      const suffix = requestId ? ` (ref: ${requestId.slice(0, 12)})` : '';
      showToast(`${message}${suffix}`, { variant: 'error' });
    };

    window.addEventListener('hdmarket:api-error', handleGlobalError);
    window.addEventListener('hdmarket:query-error', handleGlobalError);
    window.addEventListener('hdmarket:ui-error', handleGlobalError);
    return () => {
      window.removeEventListener('hdmarket:api-error', handleGlobalError);
      window.removeEventListener('hdmarket:query-error', handleGlobalError);
      window.removeEventListener('hdmarket:ui-error', handleGlobalError);
    };
  }, [showToast]);

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div className="pointer-events-none fixed top-24 left-4 right-4 z-[1050] flex flex-col gap-3 sm:left-auto sm:w-96">
        {toasts.map((toast) => {
          const style = VARIANT_STYLES[toast.variant] || VARIANT_STYLES.success;
          const iconStyle = VARIANT_ICON_BG[toast.variant] || VARIANT_ICON_BG.success;
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-center gap-3 rounded-2xl border px-4 py-3 shadow-sm transition-all motion-reduce:transition-none ${style}`}
              onFocusCapture={() => clearToastTimer(toast.id)}
              onBlurCapture={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) scheduleExpiry(toast.id, toast.duration);
              }}
              onMouseEnter={() => clearToastTimer(toast.id)}
              onMouseLeave={(event) => {
                if (!event.currentTarget.contains(document.activeElement)) scheduleExpiry(toast.id, toast.duration);
              }}
            >
              <div className={`mt-0.5 flex h-8 w-8 items-center justify-center rounded-full ${iconStyle}`}>
                <span aria-hidden="true" className="text-sm font-semibold">{toast.variant === 'success' ? '✓' : '!'}</span>
              </div>
              <div className="flex-1 text-sm leading-relaxed" role={toast.variant === 'error' ? 'alert' : 'status'}>{toast.message}</div>
              {toast.action && (
                <button type="button" onClick={() => runAction(toast)}
                  className="min-h-11 shrink-0 rounded-lg px-2 text-sm font-bold text-orange-800 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600">
                  {toast.action.label}
                </button>
              )}
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                className="min-h-11 shrink-0 px-1 text-xs font-semibold uppercase tracking-wide text-gray-600 hover:text-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600"
              >
                Fermer
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast doit être utilisé à l’intérieur de ToastProvider.');
  }
  return context;
};
