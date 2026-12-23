import React, { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Animated launch screen that always uses the current admin-managed brand logo.
 * When the remote logo has not loaded yet, a neutral wordmark is shown instead
 * of falling back to an obsolete bundled mark.
 */
export default function BootSplash({
  logoSrc = '/icons/launch-app-icon.png',
  label = 'HDMarket',
  onDone,
  minDuration = 2400,
  waitUntil = false
}) {
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);
  const elapsed = useRef(false);
  const blocking = useRef(waitUntil);
  const completed = useRef(false);
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);
  const resolvedLogo = normalizeLogoSource(logoSrc);
  const [loadedLogo, setLoadedLogo] = useState('');
  const duration = Number.isFinite(Number(minDuration)) && Number(minDuration) > 0
    ? Math.min(Number(minDuration), 10000) : 2400;
  const finish = useCallback(() => {
    if (completed.current) return;
    completed.current = true;
    setGone(true);
    onDoneRef.current?.();
  }, []);

  useEffect(() => {
    let active = true;
    setLoadedLogo('');
    if (!resolvedLogo) return;
    const image = new Image();
    image.onload = async () => {
      try {
        await image.decode?.();
        if (active) setLoadedLogo(resolvedLogo);
      } catch { /* Keep the wordmark if the image cannot be decoded. */ }
    };
    image.src = resolvedLogo;
    return () => { active = false; image.onload = null; };
  }, [resolvedLogo]);

  // Mobile browsers can suppress transitionend when a tab is backgrounded
  // or animations are disabled. Completion must not depend on that event.
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(finish, 500);
    return () => clearTimeout(timer);
  }, [leaving, finish]);

  useEffect(() => {
    const deadline = Date.now() + duration + 3000;
    const resume = () => { if (Date.now() >= deadline) finish(); };
    const timer = setTimeout(finish, duration + 3000);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [duration, finish]);

  useEffect(() => {
    blocking.current = waitUntil;
    if (elapsed.current && !blocking.current) setLeaving(true);
  }, [waitUntil]);

  useEffect(() => {
    const timer = setTimeout(() => {
      elapsed.current = true;
      if (!blocking.current) setLeaving(true);
    }, duration);
    return () => clearTimeout(timer);
  }, [duration]);

  const handleTransitionEnd = (event) => {
    if (event.target !== event.currentTarget || event.propertyName !== 'opacity') return;
    if (!leaving || completed.current) return;
    finish();
  };

  if (gone) return null;

  return (
    <div
      className={`hd-boot-shell hdsplash${leaving ? ' is-leaving' : ''}`}
      onTransitionEnd={handleTransitionEnd}
      role="status"
      aria-label={`Chargement de ${label}`}
    >
      <div className="hd-boot-art" aria-hidden="true">
          <img src="/images/market-launch.webp" width="640" height="800" alt="" />
          <p>Vos prochaines<br />trouvailles.</p>
        </div>
      <div className="hd-boot-card">
        {resolvedLogo && loadedLogo === resolvedLogo ? (
          <img className="hdsplash-logo" src={resolvedLogo} alt={label} onError={() => setLoadedLogo('')} />
        ) : (
          <span className="hdsplash-wordmark">{label}</span>
        )}
        <p className="hd-boot-title">Chargement de {label}</p>
      </div>
    </div>
  );
}

const normalizeLogoSource = (value) => {
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object') return '';
  return String(value.secure_url || value.url || value.src || '').trim();
};
