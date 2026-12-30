import { Capacitor } from '@capacitor/core';

let deferredPrompt = null;
let started = false;
let installedThisDocument = false;
let requesting = false;
const listeners = new Set();

const notify = () => listeners.forEach(listener => listener(Boolean(deferredPrompt)));
const onBeforeInstallPrompt = event => {
  if (pwaInstallService.isInstalled()) return;
  event.preventDefault();
  deferredPrompt = event;
  notify();
};
const onInstalled = () => {
  installedThisDocument = true;
  deferredPrompt = null;
  notify();
};
const displayModes = ['standalone', 'minimal-ui', 'window-controls-overlay'];

// Active app window, not merely a browser tab in which installation was
// completed. In particular, regular/shared browser tabs must not inherit
// the installed application's default sign-in preference.
export function isRunningAsApp() {
  if (typeof window === 'undefined') return false;
  return Capacitor.isNativePlatform() || window.navigator?.standalone === true ||
    displayModes.some(mode => window.matchMedia?.(`(display-mode: ${mode})`)?.matches);
}


const pwaInstallService = {
  start() {
    if (started || typeof window === 'undefined') return;
    started = true;
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onInstalled);
    displayModes.forEach(mode => {
      const query = window.matchMedia?.(`(display-mode: ${mode})`);
      if (query?.addEventListener) query.addEventListener('change', notify);
      else query?.addListener?.(notify);
    });
    window.addEventListener('focus', notify);
    document.addEventListener('visibilitychange', notify);
  },
  canInstall() {
    return Boolean(deferredPrompt) && !requesting && !this.isInstalled();
  },
  isInstalled() {
    if (typeof window === 'undefined') return false;
    return installedThisDocument || isRunningAsApp();
  },
  subscribe(listener) {
    this.start();
    listeners.add(listener);
    listener(this.canInstall());
    return () => listeners.delete(listener);
  },
  async requestInstall() {
    if (this.isInstalled()) return { outcome: 'installed' };
    if (!this.canInstall()) return { outcome: 'unavailable' };
    // The browser's event can only be prompted once, even after dismissal.
    // Consume before awaiting; rapid taps can never open a second dialog.
    const prompt = deferredPrompt;
    deferredPrompt = null;
    requesting = true;
    notify();
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      return choice || { outcome: 'dismissed' };
    } catch {
      return { outcome: 'unavailable' };
    } finally {
      requesting = false;
      notify();
    }
  }
};
export default pwaInstallService;
