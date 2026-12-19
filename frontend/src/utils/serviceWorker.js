/**
 * Service Worker registration utility
 */
/* global __HDMARKET_BUILD_ID__ */
import { Capacitor } from '@capacitor/core';

const isLocalHost = () => {
  if (typeof window === 'undefined') return false;
  return ['localhost', '127.0.0.1'].includes(window.location.hostname);
};

const isNativeApp = () => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

const shouldLogSwDebug =
  import.meta.env?.DEV === true && String(import.meta.env.VITE_DEBUG_SW) === 'true';
const allowLocalhostServiceWorker =
  String(import.meta.env.VITE_ENABLE_SW_ON_LOCALHOST || '').trim().toLowerCase() === 'true';
const SW_BUILD_ID =
  typeof __HDMARKET_BUILD_ID__ !== 'undefined'
    ? String(__HDMARKET_BUILD_ID__)
    : String(import.meta.env.VITE_APP_BUILD_ID || 'dev');

export const registerServiceWorker = async () => {
  if (isLocalHost() && !allowLocalhostServiceWorker && !isNativeApp()) {
    await unregisterServiceWorker();
    return null;
  }
  if ('serviceWorker' in navigator) {
    try {
      const nativeQuery = isNativeApp() ? '&native=1' : '';
      const swScriptUrl = `/sw.js?v=${encodeURIComponent(SW_BUILD_ID)}${nativeQuery}`;
      const registration = await navigator.serviceWorker.register(swScriptUrl, {
        scope: '/',
        updateViaCache: 'none'
      });
      
      if (shouldLogSwDebug) {
        console.log('Service Worker registered:', registration);
      }
      // Ensure new SW takes control immediately so users don't stay on stale UI bundles.
      let hasReloadedForControllerChange = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        const controller = navigator.serviceWorker.controller;
        // The first install and the worker for this page's own build need no reload.
        if (!controller || hasReloadedForControllerChange ||
            new URL(controller.scriptURL).searchParams.get('v') === SW_BUILD_ID) return;
        hasReloadedForControllerChange = true;
        window.location.reload();
      });

      const activateWaitingWorker = (worker) => {
        if (!worker) return;
        worker.postMessage({ type: 'SKIP_WAITING' });
      };

      const firebaseConfig = {
        apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
        authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
        projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
        storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
        messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
        appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
        measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || ''
      };
      const firebaseSdkBaseUrl = import.meta.env.VITE_FIREBASE_SW_SDK_BASE_URL || '';

      const postFirebaseConfig = async () => {
        if (!firebaseConfig.apiKey || !firebaseConfig.messagingSenderId) return;
        try {
          const readyReg = await navigator.serviceWorker.ready;
          const target = readyReg.active || registration.active;
          if (target) {
            target.postMessage({
              type: 'SET_FIREBASE_CONFIG',
              payload: {
                config: firebaseConfig,
                sdkBaseUrl: firebaseSdkBaseUrl
              }
            });
          }
        } catch (err) {
          console.warn('[HDMarket] Failed to send Firebase config to SW', err);
        }
      };

      postFirebaseConfig();
      if (registration.waiting) activateWaitingWorker(registration.waiting);
      
      // Check for updates
      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (newWorker) {
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              // New service worker available
              if (shouldLogSwDebug) {
                console.log('New service worker available');
              }
              postFirebaseConfig();
              activateWaitingWorker(registration.waiting || newWorker);
            }
          });
        }
      });
      registration.update().catch(() => {});
      
      return registration;
    } catch (error) {
      console.error('Service Worker registration failed:', error);
      return null;
    }
  }
  return null;
};

export const unregisterServiceWorker = async () => {
  if ('serviceWorker' in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
      if (typeof window !== 'undefined' && window.caches) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((key) => window.caches.delete(key)));
      }
      if (shouldLogSwDebug) {
        console.log('Service Worker unregistered');
      }
    } catch (error) {
      console.error('Service Worker unregistration failed:', error);
    }
  }
};

export const clearServiceWorkerCache = async () => {
  if ('serviceWorker' in navigator) {
    try {
      const registration = await navigator.serviceWorker.ready;
      if (registration.active) {
        registration.active.postMessage({ type: 'CLEAR_CACHE' });
      }
    } catch (error) {
      console.error('Failed to clear service worker cache:', error);
    }
  }
};
