import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { consumeModalNativeBack } from '../components/modals/BaseModal';
import { classifyEdgeBack, canUseIOSEdgeBack } from '../utils/nativeBack';

const EDGE_EXCLUDED = [
  'button', 'a', 'input', 'textarea', 'select', 'label', '[contenteditable]',
  '[role="button"]', '[role="slider"]', '[role="dialog"]', '[role="alertdialog"]',
  '[aria-modal="true"]', 'dialog[open]', '.swiper', 'video', 'canvas',
  '[data-no-native-back]'
].join(',');

const visibleModal = selector => Array.from(document.querySelectorAll(selector))
  .some(node => node.getClientRects().length > 0 && window.getComputedStyle(node).visibility !== 'hidden');

function canHandleNativeBack() {
  // A critical overlay that does not use BaseModal (confirmation or editor)
  // is deliberately left alone. Navigation below it would discard its work.
  if (visibleModal('[role="alertdialog"], [aria-modal="true"]:not(.ui-modal-panel)')) return true;
  if (consumeModalNativeBack()) return true;
  // A listener can dismiss non-modal navigation panels before route Back.
  if (!window.dispatchEvent(new CustomEvent('hdmarket:native-back', { cancelable: true }))) return true;
  return visibleModal('dialog[open], [role="dialog"]');
}

function hasRouterHistory() {
  // React Router owns only the history entries after its initial entry.
  // Never navigate out of the native app to a previous external document.
  return Number(window.history.state?.idx || 0) > 0;
}

/** Native-only gesture support. Safari and other browsers keep their own
 * history, edge gestures and Back behavior. */
export default function useNativeBack(navigate, pathname) {
  const routeRef = useRef(pathname);
  const navigateRef = useRef(navigate);
  routeRef.current = pathname;
  navigateRef.current = navigate;

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    const platform = Capacitor.getPlatform();
    if (platform === 'android' && Capacitor.isPluginAvailable('App')) {
      let mounted = true;
      let handle;
      NativeApp.addListener('backButton', ({ canGoBack }) => {
        if (!mounted || canHandleNativeBack()) return;
        if (canGoBack && hasRouterHistory()) navigateRef.current(-1);
        else NativeApp.minimizeApp().catch(() => {});
      }).then(listener => {
        if (mounted) handle = listener;
        else listener.remove().catch(() => {});
      }).catch(() => {});
      return () => {
        mounted = false;
        handle?.remove().catch(() => {});
      };
    }
    if (platform !== 'ios') return undefined;

    // A Capacitor WKWebView is not Safari; it does not enable native web
    // history swipe by default. Offer an edge-only fallback on browsing
    // routes, not on editable/checkout screens or within overlays/media.
    // Android uses the OS's own Back gesture above.
    let drag = null;
    function start(event) {
      drag = null;
      if (!canUseIOSEdgeBack(routeRef.current) || !hasRouterHistory() ||
          event.touches.length !== 1 || visibleModal('[aria-modal="true"], dialog[open]')) return;
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      if (!target || touch.clientX > 14 || target.closest(EDGE_EXCLUDED)) return;
      for (let node = target; node && node !== document.body; node = node.parentElement) {
        const { overflowX } = window.getComputedStyle(node);
        if (/auto|scroll/.test(overflowX) && node.scrollWidth > node.clientWidth + 1) return;
      }
      drag = { x: touch.clientX, y: touch.clientY, id: touch.identifier, distance: 0, active: false };
    }
    function move(event) {
      if (!drag) return;
      if (event.touches.length !== 1) { drag = null; return; }
      const touch = Array.from(event.touches).find(t => t.identifier === drag.id);
      if (!touch) { drag = null; return; }
      const dx = touch.clientX - drag.x;
      const dy = touch.clientY - drag.y;
      if (!drag.active) {
        const intent = classifyEdgeBack(dx, dy);
        if (intent === 'pending') return;
        if (intent !== 'back') { drag = null; return; }
        drag.active = true;
      }
      // An OS-level gesture may already own the interaction. Never compete.
      if (!event.cancelable) { drag = null; return; }
      event.preventDefault();
      drag.distance = dx;
    }
    function end(event) {
      const gesture = drag;
      drag = null;
      if (!gesture?.active || gesture.distance < 96 || event.touches.length ||
          !canUseIOSEdgeBack(routeRef.current) || !hasRouterHistory()) return;
      if (event.cancelable) event.preventDefault();
      if (!canHandleNativeBack()) navigateRef.current(-1);
    }
    const cancel = () => { drag = null; };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end, { passive: false });
    document.addEventListener('touchcancel', cancel);
    return () => {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', cancel);
    };
  }, []);
}
