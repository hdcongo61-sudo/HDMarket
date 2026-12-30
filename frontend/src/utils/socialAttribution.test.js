import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ allowed: vi.fn() }));
vi.mock('../services/privacyPreferences', () => ({ hasAnalyticsConsent: mocks.allowed }));
import { captureMarketingLanding, getCheckoutAcquisitionPayload, getMarketingAttribution, parseMarketingLanding, setSocialAttribution } from './socialAttribution';

const storage = () => {
  const records = new Map();
  return {
    getItem: key => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
    removeItem: key => records.delete(key)
  };
};
beforeEach(() => {
  vi.stubGlobal('window', { localStorage: storage(), sessionStorage: storage() });
  mocks.allowed.mockReturnValue(true);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('marketing channel capture', () => {
  const tags = '?utm_source=facebook&utm_medium=paid_social&utm_campaign=lancement_hdmarket&fbclid=secret&email=someone@example.com';
  const expected = { source: 'facebook', medium: 'paid_social', campaign: 'lancement_hdmarket', evidence: 'utm' };
  it('keeps only bounded campaign fields, and supplies them to checkout', () => {
    captureMarketingLanding(tags, '');
    expect(getCheckoutAcquisitionPayload()).toEqual({ marketing: expected });
    expect(JSON.stringify(window.sessionStorage.getItem('hdmarket:marketing_attribution'))).not.toContain('secret');
    captureMarketingLanding('', 'https://www.hdmarket.store/cart');
    expect(getMarketingAttribution()).toEqual(expected);
  });
  it('ignores malformed and unknown sources and arbitrary campaign strings', () => {
    expect(parseMarketingLanding('?utm_source=untrusted', 'https://facebook.com')).toBeNull();
    expect(parseMarketingLanding('', 'https://tiktok.com.evil.example')).toBeNull();
    expect(parseMarketingLanding('?utm_source=tiktok&utm_medium=http://bad.example&utm_campaign=person%40mail.com')).toEqual({
      source: 'tiktok', medium: 'unknown', campaign: '', evidence: 'utm'
    });
  });
  it('only infers the social origin from a recognized hostname (not a campaign)', () => {
    expect(parseMarketingLanding('', 'https://l.facebook.com/l.php?u=secret')).toEqual({
      source: 'facebook', medium: 'referral', campaign: '', evidence: 'referrer'
    });
    expect(parseMarketingLanding('', 'https://vm.tiktok.com/x')).toMatchObject({ source: 'tiktok', evidence: 'referrer' });
  });
  it('never writes optional attribution without consent; withdrawal removes it', () => {
    mocks.allowed.mockReturnValue(false);
    captureMarketingLanding(tags, '');
    expect(getCheckoutAcquisitionPayload()).toBeUndefined();
    mocks.allowed.mockReturnValue(true);
    captureMarketingLanding(tags, '');
    expect(getCheckoutAcquisitionPayload().marketing).toEqual(expected);
    mocks.allowed.mockReturnValue(false);
    expect(getCheckoutAcquisitionPayload()).toBeUndefined();
    expect(window.sessionStorage.getItem('hdmarket:marketing_attribution')).toBeNull();
  });
  it('expires after a day and preserves existing verified smart link ID separately', () => {
    vi.useFakeTimers();
    vi.setSystemTime(100000);
    captureMarketingLanding(tags, '');
    setSocialAttribution({ socialClickId: '507f1f77bcf86cd799439011', source: 'TIKTOK' });
    expect(getCheckoutAcquisitionPayload()).toEqual({ socialClickId: '507f1f77bcf86cd799439011', marketing: expected });
    vi.setSystemTime(100000 + 24 * 3600 * 1000);
    expect(getCheckoutAcquisitionPayload()).toEqual({ socialClickId: '507f1f77bcf86cd799439011' });
  });
});
