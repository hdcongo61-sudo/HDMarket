import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { PLACEHOLDER_IMAGE } from '../../utils/placeholderImage';

// Callers key each photo by its URL. A cached image can finish before the
// gallery's effects run, so never reset its readiness in a parent effect.
export default function CardPhoto({ src, srcSet, onReady, className, alt, ...props }) {
  const ref = useRef(null);
  const [status, setStatus] = useState('loading');
  const failed = status === 'failed';
  const ready = useCallback(image => {
    if (!image?.naturalWidth || failed) return;
    setStatus('loaded');
    onReady?.(image);
  }, [failed, onReady]);

  useLayoutEffect(() => {
    if (ref.current?.complete) ready(ref.current);
  }, [ready]);

  return (
    <>
      <img
        {...props}
        ref={ref}
        alt={alt}
        srcSet={failed ? undefined : srcSet}
        src={failed ? PLACEHOLDER_IMAGE : src}
        decoding="async"
        className={className}
        onLoad={event => ready(event.currentTarget)}
        onError={() => setStatus('failed')}
      />
      {status === 'loading' && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 animate-pulse bg-gradient-to-br from-neutral-200 via-neutral-100 to-neutral-300 dark:from-neutral-800 dark:via-neutral-900 dark:to-neutral-800" />
      )}
    </>
  );
}
