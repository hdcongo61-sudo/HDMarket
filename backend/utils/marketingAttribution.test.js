import { describe, expect, it } from 'vitest';
import { normalizeAttributionPayload, normalizeMarketingAttribution } from './marketingAttribution.js';
describe('marketing payload normalization', () => {
  it('does not retain arbitrary metadata, provider URLs or unverified IDs', () => {
    const payload = normalizeAttributionPayload({ socialClickId: 'invalid', socialCampaignId: 'a'.repeat(24),
      channel: 'FACEBOOK_MESSENGER', marketing: { source: 'Facebook', evidence: 'utm', medium: 'paid_social', campaign: 'Lancement_HDMarket',
      url: 'https://foo.example?email=someone@example.com', clickId: 'secret' } });
    expect(payload).toEqual({ socialCampaignId: 'a'.repeat(24), marketing: {
      source: 'facebook', medium: 'paid_social', evidence: 'utm', campaign: 'lancement_hdmarket'
    } });
    expect(normalizeAttributionPayload({ marketing: { source: 'untrusted', evidence: 'utm' } })).toBeUndefined();
  });
  it('drops unsafe campaign labels and forces a referrer to have no specific campaign', () => {
    expect(normalizeMarketingAttribution({ source: 'tiktok', evidence: 'utm', medium: 'social', campaign: 'someone@mail.test' })).toMatchObject({ campaign: '' });
    expect(normalizeMarketingAttribution({ source: 'tiktok', evidence: 'referrer', medium: 'paid_social', campaign: 'campaign' })).toEqual({ source: 'tiktok', evidence: 'referrer', medium: 'referral', campaign: '' });
  });
});
