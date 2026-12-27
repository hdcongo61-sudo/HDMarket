import React, { useEffect, useRef, useState } from 'react';
import { HeartIcon } from '@heroicons/react/24/solid';
import { HeartIcon as HeartOutlineIcon } from '@heroicons/react/24/outline';

// A single activation opens the viewer; two quick, nearby taps toggle the
// product favorite instead. A drag/pinch never becomes a tap. Keyboard activation is
// immediate and the existing favorite button remains available to everyone.
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_DISTANCE = 44;
const MOVE_TOLERANCE = 9;

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export default function ProductGalleryPhoto({ active, fullscreen = false,
  imageProps, label, onOpen, onFavorite }) {
  const pending = useRef(null);
  const tapTimer = useRef(null);
  const pointers = useRef(new Map());
  const pinchLock = useRef(null);
  const pinchReleaseTimer = useRef(null);
  const suppressClick = useRef(false);
  const pulseTimer = useRef(null);
  const pulseSequence = useRef(0);
  const [pulse, setPulse] = useState(null);

  const releasePinch = () => {
    clearTimeout(pinchReleaseTimer.current);
    const lock = pinchLock.current;
    if (lock && !lock.swiper.destroyed) lock.swiper.allowTouchMove = lock.previous;
    pinchLock.current = null;
  };

  const cancelTap = () => {
    clearTimeout(tapTimer.current);
    tapTimer.current = null;
    pending.current = null;
  };
  useEffect(() => {
    if (!active) {
      cancelTap();
      clearTimeout(pulseTimer.current);
      setPulse(null);
    }
    return () => {
      cancelTap();
      pointers.current.clear();
      releasePinch();
      clearTimeout(pulseTimer.current);
    };
  }, [active, imageProps.src]);

  const start = (event) => {
    if (event.button !== 0) return;
    if (pointers.current.size === 0) {
      releasePinch();
      suppressClick.current = false;
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size > 1) {
      suppressClick.current = true;
      cancelTap();
      // Swiper's Zoom module tracks multiple pointers independently of its
      // slide gesture. Disable slide dragging until both fingers are released:
      // otherwise the first released finger can advance the gallery and reset zoom.
      const swiper = event.currentTarget.closest('.swiper')?.swiper;
      if (swiper && !swiper.destroyed && !pinchLock.current) {
        pinchLock.current = { swiper, previous: swiper.allowTouchMove };
        swiper.allowTouchMove = false;
      }
    }
  };
  const move = (event) => {
    const initial = pointers.current.get(event.pointerId);
    if (!initial) return;
    if (distance(initial, { x: event.clientX, y: event.clientY }) > MOVE_TOLERANCE) {
      suppressClick.current = true;
      cancelTap();
    }
  };
  const end = (event) => {
    pointers.current.delete(event.pointerId);
    if (pinchLock.current && pointers.current.size === 0) {
      // Let Swiper process pointerup/touchend before admitting a new slide swipe.
      pinchReleaseTimer.current = setTimeout(releasePinch, 0);
    }
  };
  const cancel = (event) => {
    end(event);
    suppressClick.current = true;
    cancelTap();
  };
  // A mouse can leave the control before releasing. Touch pointers are normally
  // implicitly captured by the browser; never cancel a pinch on pointerleave.
  const leave = (event) => {
    if (event.pointerType === 'mouse' && pointers.current.has(event.pointerId)) cancel(event);
  };

  const activate = (event) => {
    if (!active || event.defaultPrevented || event.button !== 0) return;
    if (event.detail === 0) {
      cancelTap();
      onOpen?.();
      return;
    }
    if (suppressClick.current) return;
    const now = performance.now();
    const point = { x: event.clientX, y: event.clientY, time: now };
    const previous = pending.current;
    if (previous && now - previous.time <= DOUBLE_TAP_MS &&
      distance(previous, point) <= DOUBLE_TAP_DISTANCE) {
      cancelTap();
      const action = onFavorite?.();
      if (action === 'add' || action === 'remove') {
        clearTimeout(pulseTimer.current);
        setPulse({ id: ++pulseSequence.current, action });
        pulseTimer.current = setTimeout(() => setPulse(null), 840);
      }
      return;
    }
    cancelTap();
    pending.current = point;
    tapTimer.current = setTimeout(() => {
      pending.current = null;
      tapTimer.current = null;
      onOpen?.();
    }, DOUBLE_TAP_MS + 10);
  };

  const gestureProps = {
    onPointerDownCapture: start,
    onPointerMoveCapture: move,
    onPointerUpCapture: end,
    onPointerCancelCapture: cancel,
    onPointerLeave: leave,
    onClick: activate,
    onDoubleClick: event => event.preventDefault()
  };
  const image = <img {...imageProps} draggable={false} />;
  return (
    <div aria-hidden={!active || undefined} className={`product-photo-slide relative ${fullscreen ? 'h-full' : ''}`}>
      {fullscreen ? (
        <div className="swiper-zoom-container select-none" data-gallery-viewer-photo=""
          {...gestureProps}>{image}</div>
      ) : (
        <button type="button" className="swiper-zoom-container product-photo-preview block w-full cursor-zoom-in select-none"
          aria-label={label} aria-description="Deux appuis pour ajouter ou retirer des favoris."
          tabIndex={active ? 0 : -1} {...gestureProps}>{image}</button>
      )}
      {pulse && (
        <span className="product-photo-favorite-heart" key={pulse.id} aria-hidden="true"
          data-gallery-favorite-pulse="" data-favorite-action={pulse.action}>
          {pulse.action === 'remove' ? <HeartOutlineIcon /> : <HeartIcon />}
        </span>
      )}
    </div>
  );
}
