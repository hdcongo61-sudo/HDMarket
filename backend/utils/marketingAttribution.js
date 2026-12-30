// Browser-provided acquisition context is indicative, not a verified ad click.
// Never retain URLs, referrer paths, click tokens, or other unbounded strings.
export const MARKETING_SOURCES = ['facebook', 'tiktok', 'instagram'];
export const MARKETING_MEDIA = ['paid_social', 'organic_social', 'social', 'referral', 'unknown'];
export const MARKETING_EVIDENCE = ['utm', 'referrer'];
export const MARKETING_CAMPAIGN_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;
const token = (value) => typeof value === 'string' ? value.trim().toLowerCase() : '';

export const normalizeMarketingAttribution = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = token(value.source);
  const evidence = token(value.evidence);
  if (!MARKETING_SOURCES.includes(source) || !MARKETING_EVIDENCE.includes(evidence)) return null;
  if (evidence === 'referrer') return { source, evidence, medium: 'referral', campaign: '' };
  const medium = token(value.medium);
  const campaign = token(value.campaign);
  return {
    source, evidence,
    medium: MARKETING_MEDIA.includes(medium) ? medium : 'unknown',
    campaign: MARKETING_CAMPAIGN_PATTERN.test(campaign) ? campaign : ''
  };
};

export const normalizeAttributionPayload = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const ids = Object.fromEntries(
    ['socialClickId', 'socialInteractionId', 'socialCampaignId']
      .filter(key => typeof value[key] === 'string' && /^[a-f0-9]{24}$/i.test(value[key]))
      .map(key => [key, value[key]])
  );
  const marketing = normalizeMarketingAttribution(value.marketing);
  return Object.keys(ids).length || marketing ? { ...ids, ...(marketing && { marketing }) } : undefined;
};
