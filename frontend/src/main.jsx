import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import './index.css';
import './styles/mobile-touch.css';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { FavoriteProvider } from './context/FavoriteContext';
import { ToastProvider } from './context/ToastContext';
import { AlertDialogProvider } from './context/AlertDialogContext';
import { AppSettingsProvider } from './context/AppSettingsContext';
import { CountryProvider } from './context/CountryContext';
import { queryClient } from './lib/queryClient';
import { registerServiceWorker, unregisterServiceWorker } from './utils/serviceWorker';
import { initErrorTracking } from './utils/errorTracking';
import GlobalErrorBoundary from './components/GlobalErrorBoundary';

initErrorTracking();

// The HTML launch screen is already visible while the app bundle loads.
function LaunchHandoff() {
  React.useEffect(() => {
    const splash = document.getElementById('launch-screen');
    const app = document.getElementById('root');
    if (!splash) return;
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    let frame;
    let timer;
    const cancel = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
    const revealApp = () => {
      splash.hidden = true;
      app.inert = false;
      splash.querySelector('.hd-boot-recovery').hidden = true;
    };
    const afterPaint = () => {
      cancel();
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => { timer = setTimeout(revealApp, 800); });
      });
    };
    const onVisibility = () => {
      if (document.hidden && standalone) {
        cancel();
        splash.hidden = false;
        app.inert = true;
      } else if (!document.hidden && !splash.hidden) {
        afterPaint();
      }
    };
    afterPaint();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  return null;
}

const root = createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <LaunchHandoff />
    <GlobalErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <CountryProvider>
            <AppSettingsProvider>
              <ToastProvider>
                <CartProvider>
                  <FavoriteProvider>
                    <AlertDialogProvider>
                      <App />
                    </AlertDialogProvider>
                  </FavoriteProvider>
                </CartProvider>
              </ToastProvider>
            </AppSettingsProvider>
          </CountryProvider>
        </AuthProvider>
      </QueryClientProvider>
    </GlobalErrorBoundary>
  </React.StrictMode>
);

// Register service worker for PWA (offline support + web push)
const swFlagRaw = String(import.meta.env.VITE_ENABLE_SW || '').trim().toLowerCase();
const enableServiceWorker =
  swFlagRaw === 'true' || (import.meta.env.PROD && swFlagRaw !== 'false');
if (enableServiceWorker) {
  registerServiceWorker();
} else if (typeof window !== 'undefined') {
  unregisterServiceWorker();
}
