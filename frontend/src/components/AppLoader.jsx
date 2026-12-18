import React from 'react';

const normalizeLogoSource = (value) => {
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object') return '';
  return String(value.secure_url || value.url || value.src || '').trim();
};

export default function AppLoader({
  visible,
  logoSrc,
  label = 'HDMarket',
  timedOut = false,
  onRetry
}) {
  const [ready, setReady] = React.useState(false);
  const [failedLogo, setFailedLogo] = React.useState('');
  React.useEffect(() => {
    if (!visible) {
      setReady(false);
      return;
    }
    // Avoid flashing a full-screen overlay for cached shops.
    const timer = setTimeout(() => setReady(true), 180);
    return () => clearTimeout(timer);
  }, [visible]);

  if (!visible || (!ready && !timedOut)) return null;
  const logo = normalizeLogoSource(logoSrc);

  return (
    <div className="hd-boot-shell fixed inset-0 z-[90] overflow-y-auto">
      <div className="hd-boot-card">
        <div className="hd-boot-logo">
          <img
            src={logo && logo !== failedLogo ? logo : '/favicon.svg'}
            alt=""
            onError={() => setFailedLogo(logo)}
          />
        </div>
        <p className="hd-boot-title" role="status">Chargement de {label}</p>
        <div className="hd-boot-loader" aria-hidden="true" />
        {timedOut && (
          <div className="hd-boot-recovery">
            <div role="status">Le chargement prend plus de temps que prévu.</div>
            <button type="button" onClick={onRetry || (() => window.location.reload())}>
              Réessayer
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
