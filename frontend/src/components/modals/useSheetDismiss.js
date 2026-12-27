import { useEffect } from 'react';
import { sheetGestureIntent, shouldDismissSheet } from './sheetGesture';

const MOBILE = '(max-width: 639px)';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const ignoredContent = [
  'a', 'button', 'input', 'select', 'textarea', 'label', '[contenteditable]',
  '[role="button"]', '[role="slider"]', 'video', 'canvas', '.swiper',
  '[data-no-sheet-gesture]'
].join(',');

const scrollsVertically = element => {
  const { overflowY } = window.getComputedStyle(element);
  return /auto|scroll/.test(overflowY) && element.scrollHeight > element.clientHeight + 1;
};

function contentIsAtTop(panel, target) {
  // The handle must not discard the user's position within the scrollable
  // content. For nested scrolling areas, check the entire touched ancestry.
  if (Array.from(panel.querySelectorAll('.ui-modal-body')).some(body => body.scrollTop > 1)) return false;
  for (let node = target; node && node !== panel; node = node.parentElement) {
    if (scrollsVertically(node) && node.scrollTop > 1) return false;
  }
  return true;
}

/**
 * Opt-in only. Never bind to editing/payment dialogs or full-screen viewers.
 * Listeners are scoped to the panel; touch interception starts only once a
 * downward drag from the top is unambiguous.
 */
export default function useSheetDismiss({ enabled, panelRef, onCloseRef, isTop }) {
  useEffect(() => {
    const panel = panelRef.current;
    if (!enabled || !panel || typeof window === 'undefined') return undefined;
    const media = window.matchMedia(MOBILE);
    const reduced = window.matchMedia(REDUCED_MOTION);
    let drag = null;
    let closingTimer = null;
    let closing = false;

    function renderDrag(state, offset = 0) {
      panel.dataset.sheetDragState = state;
      panel.style.setProperty('--hd-sheet-offset', `${Math.max(0, offset)}px`);
    }

    function settle() {
      if (drag?.active) renderDrag('settling');
      drag = null;
    }

    function start(event) {
      if (closing || !media.matches || !isTop() || typeof onCloseRef.current !== 'function') return;
      // An open keyboard means the user is interacting with a field. Leave
      // touch handling to the OS until the viewport returns to normal.
      const viewport = window.visualViewport;
      if (viewport && window.innerHeight - viewport.height - viewport.offsetTop > 40) return;
      if (event.touches.length !== 1) { settle(); return; }
      const target = event.target instanceof Element ? event.target : null;
      if (!target || (!target.closest('[data-sheet-handle]') &&
          (!target.closest('.ui-modal-body') || target.closest(ignoredContent)))) return;
      if (!contentIsAtTop(panel, target)) return;
      const touch = event.touches[0];
      drag = { target, x: touch.clientX, y: touch.clientY, id: touch.identifier, time: event.timeStamp, distance: 0, active: false };
    }

    function move(event) {
      if (!drag) return;
      if (event.touches.length !== 1 || !isTop() || !media.matches) { settle(); return; }
      const touch = Array.from(event.touches).find(t => t.identifier === drag.id);
      if (!touch) { settle(); return; }
      const dx = touch.clientX - drag.x;
      const dy = touch.clientY - drag.y;
      if (!drag.active) {
        const intent = sheetGestureIntent(dx, dy);
        if (intent === 'pending') return;
        if (intent !== 'down' || !contentIsAtTop(panel, drag.target) || !event.cancelable) { settle(); return; }
        drag.active = true;
      }
      // If a native scroll has already won the interaction, do not attempt to
      // consume it or dismiss anything.
      if (!event.cancelable) { settle(); return; }
      event.preventDefault();
      drag.distance = Math.max(0, dy);
      renderDrag('dragging', drag.distance);
    }

    function finish(event) {
      if (!drag) return;
      const current = drag;
      if (event.touches.length || !current.active || !isTop() || !media.matches) { settle(); return; }
      if (event.cancelable) event.preventDefault();
      const duration = Math.max(1, event.timeStamp - current.time);
      if (!shouldDismissSheet({ distance: current.distance, duration, height: panel.offsetHeight })) { settle(); return; }
      drag = null;
      if (reduced.matches) {
        renderDrag('settling');
        onCloseRef.current?.();
        return;
      }
      closing = true;
      renderDrag('closing', panel.offsetHeight + 48);
      closingTimer = window.setTimeout(() => {
        closing = false;
        // A second dialog may have opened while the animation was running.
        if (isTop() && media.matches) onCloseRef.current?.();
        if (panel.isConnected) renderDrag('settling');
      }, 180);
    }

    function reset() {
      settle();
      if (closingTimer !== null) window.clearTimeout(closingTimer);
      closing = false;
      panel.removeAttribute('data-sheet-drag-state');
      panel.style.removeProperty('--hd-sheet-offset');
    }
    panel.addEventListener('touchstart', start, { passive: true });
    panel.addEventListener('touchmove', move, { passive: false });
    panel.addEventListener('touchend', finish, { passive: false });
    panel.addEventListener('touchcancel', settle);
    media.addEventListener('change', reset);
    return () => {
      panel.removeEventListener('touchstart', start);
      panel.removeEventListener('touchmove', move);
      panel.removeEventListener('touchend', finish);
      panel.removeEventListener('touchcancel', settle);
      media.removeEventListener('change', reset);
      reset();
    };
  }, [enabled, panelRef, onCloseRef, isTop]);
}
