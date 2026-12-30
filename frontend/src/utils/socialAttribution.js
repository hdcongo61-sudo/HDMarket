import { hasAnalyticsConsent } from '../services/privacyPreferences';

// Stores the most recent valid social attribution (a /s/:socialCode visit)
// in localStorage so checkout can attach it later — matches the spec's
// "at minimum preserve the most recent valid social attribution before
// order creation" bar. Never sent as a bare channel string: the backend
// re-validates socialClickId against the real SocialClick record.
const STORAGE_KEY = 'hdmarket:social_attribution';
const TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days — a reasonable "did this click lead to a purchase" window

export const setSocialAttribution = ({ socialClickId, source, campaign, socialCode }) => {
  if (!socialClickId) return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ socialClickId, source: source || '', campaign: campaign || '', socialCode: socialCode || '', savedAt: Date.now() })
    );
  } catch {
    // Storage unavailable (private mode, quota) — attribution just won't persist.
  }
};

export const getSocialAttribution = () => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.socialClickId || !parsed?.savedAt || Date.now() - parsed.savedAt > TTL_MS) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

export const clearSocialAttribution = () => {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore.
  }
};

// Only store consented, bounded marketing signals for this browser tab.
// We deliberately do not retain raw URLs/referrers, ad click IDs or user IDs.
const MARKETING_STORAGE_KEY = 'hdmarket:marketing_attribution';
const MARKETING_TTL_MS = 24 * 60 * 60 * 1000;
const SOURCE_ALIASES = { facebook: 'facebook', fb: 'facebook', tiktok: 'tiktok', instagram: 'instagram', ig: 'instagram' };
const MARKETING_MEDIA = ['paid_social', 'organic_social', 'social', 'referral', 'unknown'];
const campaignPattern = /^[a-z][a-z0-9_-]{0,63}$/;
const normalizeToken = (value) => typeof value === 'string' ? value.trim().toLowerCase() : '';
const normalizeMarketing = (value) => {
  if (!value || !['utm', 'referrer'].includes(value.evidence)) return null;
  const source = normalizeToken(value.source);
  if (!['facebook', 'tiktok', 'instagram'].includes(source)) return null;
  if (value.evidence === 'referrer') return { source, evidence: 'referrer', medium: 'referral', campaign: '' };
  const medium = normalizeToken(value.medium);
  const campaign = normalizeToken(value.campaign);
  return { source, evidence: 'utm', medium: MARKETING_MEDIA.includes(medium) ? medium : 'unknown',
    campaign: campaignPattern.test(campaign) ? campaign : '' };
};

export const parseMarketingLanding = (search = '', referrer = '') => {
  const params = new URLSearchParams(search);
  // Unknown explicit sources must not be replaced by speculative attribution.
  if (params.has('utm_source')) {
    const source = SOURCE_ALIASES[normalizeToken(params.get('utm_source'))];
    return normalizeMarketing({ source, evidence: 'utm', medium: params.get('utm_medium'), campaign: params.get('utm_campaign') });
  }
  try {
    const url = new URL(referrer);
    if (!['https:', 'http:'].includes(url.protocol)) return null;
    const host = url.hostname.toLowerCase();
    const domains = { facebook: ['facebook.com', 'fb.com'], tiktok: ['tiktok.com'], instagram: ['instagram.com'] };
    const source = Object.keys(domains).find(key => domains[key].some(domain => host === domain || host.endsWith('.' + domain)));
    return normalizeMarketing({ source, evidence: 'referrer' });
  } catch { return null; }
};

export const clearMarketingAttribution = () => {
  try { window.sessionStorage.removeItem(MARKETING_STORAGE_KEY); } catch { /* No storage access. */ }
};

export const getMarketingAttribution = () => {
  if (!hasAnalyticsConsent()) { clearMarketingAttribution(); return null; }
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(MARKETING_STORAGE_KEY));
    const age = Date.now() - saved?.savedAt;
    const data = normalizeMarketing(saved);
    if (!data || !Number.isFinite(age) || age < 0 || age >= MARKETING_TTL_MS) {
      clearMarketingAttribution();
      return null;
    }
    return data;
  } catch { return null; }
};

export const captureMarketingLanding = (search, referrer) => {
  if (!hasAnalyticsConsent()) { clearMarketingAttribution(); return; }
  const data = parseMarketingLanding(search, referrer);
  if (!data) return;
  try { window.sessionStorage.setItem(MARKETING_STORAGE_KEY, JSON.stringify({ ...data, savedAt: Date.now() })); }
  catch { /* Private browsing or storage disabled. Never block checkout. */ }
};

// Keep existing verified smart-link IDs, and attach separately labelled marketing
// context only with the customer's current analytics consent.
export const getCheckoutAcquisitionPayload = () => {
  const attribution = getSocialAttribution();
  const marketing = getMarketingAttribution();
  return attribution?.socialClickId || marketing ? {
    ...(attribution?.socialClickId ? { socialClickId: attribution.socialClickId } : {}),
    ...(marketing ? { marketing } : {})
  } : undefined;
};
