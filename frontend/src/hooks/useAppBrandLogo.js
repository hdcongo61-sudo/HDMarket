import { useEffect, useMemo, useState } from 'react';
import useIsMobile from './useIsMobile';
import { fetchAppLogo, getCachedAppLogo } from '../utils/appLogoStore';
import { subscribeToSettingsRefresh } from '../utils/settingsRefresh';

const APP_LOGO_CACHE_KEY = 'hdmarket:brand-logos';

const readCachedLogos = () => {
  if (typeof window === 'undefined') return { mobile: '', desktop: '', auth: '' };
  const shared = getCachedAppLogo();
  if (shared) {
    return {
      mobile: shared.appLogoMobile || '',
      desktop: shared.appLogoDesktop || '',
      auth: shared.authLogo || ''
    };
  }
  try {
    const cached = JSON.parse(window.localStorage.getItem(APP_LOGO_CACHE_KEY) || '{}');
    return {
      mobile: String(cached?.mobile || ''),
      desktop: String(cached?.desktop || ''),
      auth: String(cached?.auth || '')
    };
  } catch {
    return { mobile: '', desktop: '', auth: '' };
  }
};

const cacheLogos = (logos) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(APP_LOGO_CACHE_KEY, JSON.stringify(logos));
  } catch {
    // Storage is an optimization; the API remains the source of truth.
  }
};

const getFallbackLogo = () => {
  if (typeof window === 'undefined') return '/favicon.svg';
  return `${window.location.origin}/favicon.svg`;
};

export default function useAppBrandLogo() {
  const isMobile = useIsMobile(767);
  const [logos, setLogos] = useState(readCachedLogos);

  useEffect(() => {
    let active = true;
    const onLogoUpdate = (event) => {
      if (!active) return;
      setLogos((prev) => {
        const next = {
          mobile: event?.detail?.appLogoMobile ?? prev.mobile,
          desktop: event?.detail?.appLogoDesktop ?? prev.desktop,
          auth: event?.detail?.authLogo ?? prev.auth
        };
        cacheLogos(next);
        return next;
      });
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('hdmarket:app-logo-updated', onLogoUpdate);
    }

    const loadLogos = (force = false) => fetchAppLogo({ force })
      .then((res) => {
        if (!active || !res) return;
        const next = {
          mobile: res.appLogoMobile || '',
          desktop: res.appLogoDesktop || '',
          auth: res.authLogo || ''
        };
        cacheLogos(next);
        setLogos(next);
      })
      .catch(() => {
        // silent fallback
      });
    loadLogos();
    const unsubscribe = subscribeToSettingsRefresh(() => loadLogos(true));

    return () => {
      active = false;
      unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('hdmarket:app-logo-updated', onLogoUpdate);
      }
    };
  }, []);

  const resolvedLogo = useMemo(() => {
    if (isMobile) {
      return logos.mobile || logos.desktop || getFallbackLogo();
    }
    return logos.desktop || logos.mobile || getFallbackLogo();
  }, [isMobile, logos.desktop, logos.mobile]);

  // Register/Login-only logo, set independently in Admin App Settings.
  // Falls back to the site-wide logo (then the favicon) when unset.
  const resolvedAuthLogo = logos.auth || resolvedLogo;

  return {
    isMobile,
    logoSrc: resolvedLogo,
    mobileLogo: logos.mobile || '',
    desktopLogo: logos.desktop || '',
    authLogoSrc: resolvedAuthLogo
  };
}
