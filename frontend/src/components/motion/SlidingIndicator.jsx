import React, { useLayoutEffect, useRef } from 'react';
import './micro-interactions.css';

// Separate decorative element; keyboard, accessible semantics and click
// targets remain owned by the existing tab links/buttons.
export default function SlidingIndicator({ containerRef, selection, variant = 'pill' }) {
  const indicatorRef = useRef(null);
  useLayoutEffect(() => {
    const indicator = indicatorRef.current;
    const parent = containerRef?.current || indicator?.parentElement;
    if (!parent || !indicator) return;
    let frame = 0;
    const measure = () => {
      const active = Array.from(parent.querySelectorAll('[data-hd-current="true"]')).find(el => el.getClientRects().length)
        || Array.from(parent.querySelectorAll('[aria-current="page"],[aria-current="step"]')).find(el => el.getClientRects().length);
      const target = active?.querySelector('[data-hd-tab-anchor]') || active;
      if (!target || !target.getClientRects().length) {
        indicator.style.opacity = '0';
        parent.removeAttribute('data-hd-slide-ready');
        return;
      }
      const box = target.getBoundingClientRect(), outer = parent.getBoundingClientRect();
      if (!box.width || !box.height) return;
      indicator.style.setProperty('--hd-slide-x', `${box.left - outer.left + parent.scrollLeft}px`);
      indicator.style.setProperty('--hd-slide-y', `${box.top - outer.top + parent.scrollTop}px`);
      indicator.style.setProperty('--hd-slide-w', `${box.width}px`);
      indicator.style.setProperty('--hd-slide-h', `${box.height}px`);
      indicator.style.opacity = '1';
      if (!parent.hasAttribute('data-hd-slide-ready')) {
        // No animation from the top-left corner on first paint.
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => parent.setAttribute('data-hd-slide-ready','true'));
      }
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(parent);
    parent.addEventListener('scroll',measure,{passive:true});
    window.addEventListener('resize',measure);
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); parent.removeEventListener('scroll',measure);window.removeEventListener('resize',measure); };
  },[containerRef,selection]);
  return <span ref={indicatorRef} aria-hidden="true" data-hd-slide-indicator="" className={`hd-slide-indicator hd-slide-${variant}`} />;
}
