import { useContext, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import AuthContext from '../context/AuthContext';
import { hasAnalyticsConsent, subscribePrivacyPreference } from '../services/privacyPreferences';
import { captureMarketingLanding, clearMarketingAttribution } from '../utils/socialAttribution';

// Mounted once for the marketplace. Only the initial document may read the
// external referrer; internal navigation cannot keep refreshing that signal.
export default function CampaignAttribution() {
  const location = useLocation();
  const { user, loading } = useContext(AuthContext);
  const initialLocation = useRef(location.key);
  const previousIdentity = useRef(null);
  const lastCapturedLocation = useRef(null);
  useEffect(() => {
    if (loading) return;
    const identity = String(user?._id || user?.id || 'guest');
    const prior = previousIdentity.current;
    const isAccountSwitch = prior != null && prior !== 'guest' && prior !== identity;
    previousIdentity.current = identity;
    const internal = /^\/(?:admin|founder|seller|delivery)(?:\/|$)/.test(location.pathname) ||
      ['admin', 'founder'].includes(user?.role);
    if (isAccountSwitch || internal) {
      clearMarketingAttribution();
      lastCapturedLocation.current = location.key;
    }
    return subscribePrivacyPreference(() => {
      if (!hasAnalyticsConsent()) {
        clearMarketingAttribution();
        return;
      }
      if (isAccountSwitch || internal || lastCapturedLocation.current === location.key) return;
      captureMarketingLanding(location.search, location.key === initialLocation.current ? document.referrer : '');
      lastCapturedLocation.current = location.key;
    });
  }, [location.key, location.pathname, location.search, loading, user?._id, user?.id, user?.role]);
  return null;
}
