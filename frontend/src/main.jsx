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
import { refreshLaunchConfig } from './utils/launchConfig';
import pwaInstallService from './services/pwaInstallService';
import { subscribeToSettingsRefresh } from './utils/settingsRefresh';

initErrorTracking();
pwaInstallService.start();

// The HTML launch screen is already visible while the app bundle loads.
// Hand off once per document. Returning from the background is not a new launch.
function LaunchHandoff() {
  React.useEffect(() => {
    void refreshLaunchConfig();
    return subscribeToSettingsRefresh(refreshLaunchConfig);
  }, []);

  React.useEffect(() => {
    const splash = document.getElementById('launch-screen');
    const app = document.getElementById('root');
    if (!splash || splash.hidden || !app) return;
    const skip = document.getElementById('launch-skip');
    let frame, timer, revealed = false;
    const revealApp = () => {
      if (revealed) return;
      revealed = true;
      clearTimeout(timer);
      splash.hidden = true;
      app.inert = false;
      splash.querySelector('.hd-boot-recovery').hidden = true;
    };
    const ready = () => {
      // A chosen custom artwork may have an admin-configured duration, but
      // that duration runs from the start of the one HTML launch, not from
      // React mount. The bundled loader never adds an artificial wait.
      const remaining = Math.max(0, Number(splash.dataset.until || 0) - Date.now());
      if (remaining > 0 && skip) {
        skip.hidden = false;
        skip.addEventListener('click', revealApp);
        timer = setTimeout(revealApp, remaining);
      } else {
        revealApp();
      }
    };
    frame = requestAnimationFrame(() => { frame = requestAnimationFrame(ready); });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      skip?.removeEventListener('click', revealApp);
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
