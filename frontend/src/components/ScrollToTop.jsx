import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { NATIVE_TAB_RESTORE_KEY } from '../hooks/useNativeTabNavigation';

const storageKey = 'hdmarket:scroll-entries';
const positions = new Map();
try {
  for (const [key, y] of JSON.parse(sessionStorage.getItem(storageKey) || '[]')) {
    if (Number.isFinite(y) && y >= 0) positions.set(key, y);
  }
} catch {
  // Private browsing can disable session storage.
}

function currentY() {
  // BaseModal fixes the body at its previous offset, which makes scrollY zero.
  const locked = document.body.getAttribute('data-hdmarket-modal-scroll-y');
  return Math.max(0, Number(locked ?? window.scrollY));
}

function save(key, y) {
  positions.delete(key);
  positions.set(key, y);
  while (positions.size > 100) positions.delete(positions.keys().next().value);
  try {
    sessionStorage.setItem(storageKey, JSON.stringify([...positions]));
  } catch {
    // The in-memory history still works.
  }
}

export default function ScrollToTop() {
  const { key, pathname, search, hash, state } = useLocation();
  const restoreEntry = state?.[NATIVE_TAB_RESTORE_KEY];
  const navigation = useNavigationType();
  const previousPath = useRef(null);

  useLayoutEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    return () => { history.scrollRestoration = previous; };
  }, []);

  useLayoutEffect(() => {
    const entry = JSON.stringify([key, pathname, search, hash]);
    const samePage = previousPath.current === pathname;
    previousPath.current = pathname;
    const saved = navigation === 'POP'
      ? positions.get(entry)
      : typeof restoreEntry === 'string'
        ? positions.get(JSON.stringify([restoreEntry, pathname, search, hash]))
        : undefined;
    const preserve = samePage && navigation !== 'POP' && !hash && !restoreEntry;
    let anchor = hash.slice(1);
    try { anchor = decodeURIComponent(anchor); } catch { /* Keep malformed IDs literal. */ }

    let lastY = preserve ? currentY() : saved ?? 0;
    let pending = !preserve;
    let timer;
    let settleTimer;
    const restoreProduct = navigation === "POP" && saved > 0 && /^\/product\/[^/]+$/.test(pathname);
    let mutations;
    let resize;
    const main = document.getElementById('main-content');
    const finish = () => {
      pending = false;
      clearTimeout(timer);
      clearTimeout(settleTimer);
      mutations?.disconnect();
      resize?.disconnect();
      window.removeEventListener('wheel', interrupt);
      window.removeEventListener('touchstart', interrupt);
      window.removeEventListener('pointerdown', interrupt);
      window.removeEventListener('keydown', interrupt);
    };
    function interrupt() {
      finish();
      lastY = currentY();
    }
    const restore = () => {
      if (!pending) return;
      // Saved offsets and anchors need the destination content to be mounted.
      const marker = main?.querySelector('[data-scroll-entry]');
      if (document.body.hasAttribute('data-hdmarket-modal-scroll-y')) return;
      if ((anchor || saved > 0) && marker?.dataset.scrollEntry !== key) return;
      if (restoreProduct && !main?.querySelector('[data-product-scroll-ready="true"]')) return;
      if (anchor && saved === undefined) {
        const target = document.getElementById(anchor);
        if (!target) return;
        target.scrollIntoView({ block: 'start', behavior: 'instant' });
        interrupt();
        return;
      }
      if (!restoreProduct) mutations.disconnect();
      clearTimeout(settleTimer);
      const y = saved ?? 0;
      const limit = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const next = Math.min(y, limit);
      if (window.scrollY !== next || window.scrollX) {
        window.scrollTo({ top: next, left: 0, behavior: 'instant' });
      }
      if (limit >= y && Math.abs(window.scrollY - y) <= 1) {
        // Related products, comments, and the sticky header can shift the
        // restored page after its first paint. Reapply through a brief quiet
        // window, and stop immediately if the user interacts.
        if (restoreProduct) settleTimer = setTimeout(interrupt, 350);
        else interrupt();
      }
    };

    if (pending) {
      mutations = new MutationObserver(restore);
      mutations.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-scroll-entry', 'data-product-scroll-ready'] });
      mutations.observe(document.body, { attributes: true, attributeFilter: ['data-hdmarket-modal-scroll-y'] });
      resize = new ResizeObserver(restore);
      resize.observe(document.body);
      resize.observe(main);
      timer = setTimeout(interrupt, 8000);
      window.addEventListener('wheel', interrupt, { passive: true });
      window.addEventListener('touchstart', interrupt, { passive: true });
      window.addEventListener('pointerdown', interrupt);
      window.addEventListener('keydown', interrupt);
      restore();
    }

    // Keep the scroll handler free of storage writes and layout measurements.
    const track = () => { if (!pending) lastY = currentY(); };
    // Re-selecting the Home tab is a scroll-to-top gesture, not a new visit.
    // Handle all ordinary Home links (mobile tab, desktop nav, logo and footer),
    // but leave modified clicks and normal cross-route navigation alone.
    const onHomeClick = (event) => {
      if (pathname !== '/' || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a[href="/"]') : null;
      if (!link || link.hasAttribute('data-native-tab-link') || link.hasAttribute('download') ||
        (link.target && link.target !== '_self')) return;
      if (!search && !hash) event.preventDefault();
      interrupt();
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, left: 0, behavior: reducedMotion ? 'instant' : 'smooth' });
    };
    const persist = () => {
      // Strict Mode may clean up before a lazy route has rendered its anchor.
      if (!pending || saved !== undefined) save(entry, lastY);
    };
    const onVisibility = () => { if (document.hidden) persist(); };
    // A router link can replace a tall page before its last scroll event fires.
    document.addEventListener('click', track, true);
    document.addEventListener('click', onHomeClick, true);
    window.addEventListener('scroll', track, { passive: true });
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      persist();
      finish();
      document.removeEventListener('click', track, true);
      document.removeEventListener('click', onHomeClick, true);
      window.removeEventListener('scroll', track);
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [key, pathname, search, hash, navigation, restoreEntry]);

  return null;
}
