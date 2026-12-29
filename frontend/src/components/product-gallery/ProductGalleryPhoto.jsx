import React, { useEffect, useRef, useState, useId } from 'react';
import { prefersLessMotion, swipeTilt } from '../../utils/microMotion';
import '../motion/micro-interactions.css';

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
  const tiltTarget=useRef(null);
  const lastMotion=useRef(null);
  const motionAllowed=useRef(false);
  const resetTilt=()=>{tiltTarget.current?.style.removeProperty('--hd-swipe-tilt');lastMotion.current=null;};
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
      resetTilt();
      pointers.current.clear();
      releasePinch();
      clearTimeout(pulseTimer.current);
    };
  }, [active, imageProps.src]);

  const start = (event) => {
    if (event.button !== 0) return;
    if (pointers.current.size === 0) {
      resetTilt();
      tiltTarget.current=event.currentTarget;
      motionAllowed.current=!prefersLessMotion();
      lastMotion.current={x:event.clientX,y:event.clientY,time:event.timeStamp};
      releasePinch();
      suppressClick.current = false;
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size > 1) {
      resetTilt();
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
    const point={x:event.clientX,y:event.clientY,time:event.timeStamp};
    const swiper=event.currentTarget.closest('.swiper')?.swiper;
    if(active && !fullscreen && motionAllowed.current && pointers.current.size===1 && (swiper?.zoom?.scale || 1)===1 &&
      Math.abs(point.x-initial.x)>MOVE_TOLERANCE && Math.abs(point.x-initial.x)>Math.abs(point.y-initial.y)*1.2) {
      event.currentTarget.style.setProperty('--hd-swipe-tilt',`${swipeTilt(lastMotion.current,point)}deg`);
    } else event.currentTarget.style.removeProperty('--hd-swipe-tilt');
    lastMotion.current=point;
    if (distance(initial, { x: event.clientX, y: event.clientY }) > MOVE_TOLERANCE) {
      suppressClick.current = true;
      cancelTap();
    }
  };
  const end = (event) => {
    pointers.current.delete(event.pointerId);
    resetTilt();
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
        <button type="button" className="swiper-zoom-container hd-swipe-tilt product-photo-preview block w-full cursor-zoom-in select-none"
          aria-label={label} aria-description="Deux appuis pour ajouter ou retirer des favoris."
          tabIndex={active ? 0 : -1} {...gestureProps}>{image}</button>
      )}
      {pulse && (
        <span className="product-photo-favorite-heart" key={pulse.id} aria-hidden="true"
          data-gallery-favorite-pulse="" data-favorite-action={pulse.action}>
          <LiquidHeart />
        </span>
      )}
    </div>
  );
}

// Original animated fill constrained to the heart silhouette. Each mounted
// pulse gets its own SVG clipping ID, so multiple slides cannot interfere.
function LiquidHeart(){
  const clipId=`hd-heart-${useId().replace(/[^a-z0-9_-]/gi,'')}`;
  const path='M12 21C10.9 20.1 3.1 14.8 2.5 8.9 1.9 3.7 8 1.2 12 6c4-4.8 10.1-2.3 9.5 2.9C20.9 14.8 13.1 20.1 12 21Z';
  return <svg viewBox="0 0 24 24" className="hd-liquid-heart-svg" aria-hidden="true">
    <defs><clipPath id={clipId}><path d={path}/></clipPath></defs>
    <g clipPath={`url(#${clipId})`}><path className="hd-liquid-wave" d="M-4 3Q0 -1 5 3T14 3T24 3T29 3V29H-4Z"/></g>
    <path className="hd-liquid-outline" d={path}/>
    <g data-liquid-drops=""><circle className="hd-liquid-droplet" cx="3" cy="5" r=".7"/><circle className="hd-liquid-droplet" cx="21" cy="5" r=".7"/><circle className="hd-liquid-droplet" cx="12" cy="1" r=".6"/></g>
  </svg>;
}
