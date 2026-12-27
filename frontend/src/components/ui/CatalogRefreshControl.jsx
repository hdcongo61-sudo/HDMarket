import React, { useEffect, useRef, useState } from 'react';
import { ArrowPathIcon, CloudArrowDownIcon } from '@heroicons/react/24/outline';

const THRESHOLD = 68;
const MAX_PULL = 92;
const AXIS_TOLERANCE = 10;

export function getCatalogPullDistance(dx, dy, alreadyPulling = false) {
  if (!alreadyPulling && (dy <= 0 || Math.abs(dx) >= dy)) return 0;
  return Math.round(Math.max(0, Math.min(MAX_PULL, dy * 0.5)));
}

function obstructed() {
  return document.body.hasAttribute('data-hdmarket-modal-scroll-y') ||
    document.body.classList.contains('menu-open') ||
    Boolean(document.querySelector('[aria-modal="true"], dialog[open]'));
}

function isInteractive(target, root) {
  if (!(target instanceof Element)) return true;
  if (target.closest('button,input,textarea,select,[contenteditable="true"],[role="slider"],[data-no-pull-refresh]')) return true;
  for (let node = target; node && node !== root; node = node.parentElement) {
    const overflow = getComputedStyle(node);
    if ((overflow.overflowX === 'auto' || overflow.overflowX === 'scroll') &&
      node.scrollWidth > node.clientWidth + 4) return true;
  }
  return false;
}

/**
 * Native-style catalog pull gesture on small touch screens. The control is placed
 * first inside a data-catalog-refresh-root container. Horizontal gestures and
 * dialogs retain their own event handling. Native browser pull is suppressed only
 * while the catalog is mounted; normal vertical scrolling is otherwise untouched.
 */
export default function CatalogRefreshControl({ onRefresh, busy = false, hasData = true, stale = false, offline = false, label = 'Actualiser le catalogue' }) {
  const nodeRef = useRef(null);
  const gestureRef = useRef(null);
  const distanceRef = useRef(0);
  const refreshingRef = useRef(false);
  const latest = useRef({ onRefresh, busy });
  latest.current = { onRefresh, busy };
  const [distance, setDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    if (refreshingRef.current || latest.current.busy) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      await latest.current.onRefresh?.();
    } catch {
      // The catalog owns its error/retained-data indicator.
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  };
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    const root = nodeRef.current?.closest('[data-catalog-refresh-root]');
    if (!root) return undefined;
    const media = window.matchMedia('(max-width: 767px)');
    const reset = () => {
      gestureRef.current = null;
      distanceRef.current = 0;
      setDistance(0);
    };
    const touchStart = (event) => {
      reset();
      if (!media.matches || latest.current.busy || refreshingRef.current ||
        event.touches.length !== 1 || Math.max(window.scrollY, 0) > 2 ||
        obstructed() || isInteractive(event.target, root)) return;
      const { clientX, clientY } = event.touches[0];
      gestureRef.current = { x: clientX, y: clientY, locked: false };
    };
    const touchMove = (event) => {
      const gesture = gestureRef.current;
      if (!gesture) return;
      if (event.touches.length !== 1 || obstructed() || Math.max(window.scrollY, 0) > 2) {
        reset();
        return;
      }
      const dx = event.touches[0].clientX - gesture.x;
      const dy = event.touches[0].clientY - gesture.y;
      if (!gesture.locked) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_TOLERANCE) return;
        if (dy <= 0 || Math.abs(dx) >= dy) {
          reset();
          return;
        }
        gesture.locked = true;
      }
      if (event.cancelable) event.preventDefault();
      const next = getCatalogPullDistance(dx, dy, gesture.locked);
      distanceRef.current = next;
      setDistance(next);
    };
    const touchEnd = () => {
      const ready = Boolean(gestureRef.current?.locked && distanceRef.current >= THRESHOLD);
      reset();
      if (ready) void refreshRef.current();
    };
    const html = document.documentElement;
    const previousOverscroll = html.style.overscrollBehaviorY;
    const applyMedia = () => {
      html.style.overscrollBehaviorY = media.matches ? 'contain' : previousOverscroll;
      if (!media.matches) reset();
    };
    applyMedia();
    media.addEventListener?.('change', applyMedia);
    root.addEventListener('touchstart', touchStart, { passive: true });
    root.addEventListener('touchmove', touchMove, { passive: false });
    root.addEventListener('touchend', touchEnd, { passive: true });
    root.addEventListener('touchcancel', reset, { passive: true });
    return () => {
      html.style.overscrollBehaviorY = previousOverscroll;
      media.removeEventListener?.('change', applyMedia);
      root.removeEventListener('touchstart', touchStart);
      root.removeEventListener('touchmove', touchMove);
      root.removeEventListener('touchend', touchEnd);
      root.removeEventListener('touchcancel', reset);
    };
  }, []);

  const updating = refreshing || (busy && hasData);
  const status = distance >= THRESHOLD ? 'Relâchez pour actualiser' : 'Tirez pour actualiser';
  const visible = distance > 0 || updating || stale || offline;
  return (
    <div ref={nodeRef} data-catalog-refresh-control className="relative mx-auto max-w-7xl px-3">
      {!visible && (
        <button type="button" className="sr-only focus:not-sr-only focus:mx-auto focus:block focus:min-h-11 focus:rounded-full focus:px-3 focus:text-sm" disabled={busy} onClick={refresh}>{label}</button>
      )}
      {visible && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center justify-center gap-2 text-xs font-medium ${stale || offline ? 'text-amber-800 dark:text-amber-300' : 'text-neutral-600 dark:text-neutral-400'}`}
          style={{ minHeight: distance ? Math.max(32, distance) : 40 }}
        >
          {stale || offline ? <CloudArrowDownIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> : <ArrowPathIcon className={`h-4 w-4 shrink-0 ${updating ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />}
          <span>{distance ? status : updating ? 'Actualisation du catalogue…' : offline ? 'Hors ligne · les prix et stocks peuvent avoir changé.' : 'Produits enregistrés · mise à jour nécessaire (prix et stocks à vérifier).'}</span>
          {!updating && !distance && (
            <button type="button" className="inline-flex min-h-11 shrink-0 items-center px-2 font-bold underline" disabled={busy} onClick={refresh}>{label}</button>
          )}
        </div>
      )}
    </div>
  );
}
