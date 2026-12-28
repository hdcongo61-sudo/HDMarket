import { describe, expect, it } from 'vitest';
import { parsePlanPricing, getBoostPriceGroups } from './planPricing';

describe('public plan pricing', () => {
  it('preserves live zero commission and country amount', () => {
    const payload = { fees: { commissionRate: 0, shopConversionAmount: 46250 }, currency: { code: 'XAF' } };
    expect(parsePlanPricing(payload)).toEqual(payload);
  });
  it.each([null, '', undefined, false, -5, 101])('rejects unconfirmed commission rate %s', rate => {
    expect(() => parsePlanPricing({ fees: { commissionRate: rate, shopConversionAmount: 50000 }, currency: { code: 'XAF' } })).toThrow();
  });
  it('uses effective backend prices and keeps different billing units separate', () => {
    const groups = getBoostPriceGroups([
      { city: null, priceType: 'per_day', effectiveUnitPrice: 3000, basePrice: 1000 },
      { city: 'Brazzaville', priceType: 'per_day', effectiveUnitPrice: 1800, campaign: { name: 'Fêtes' } },
      { city: 'Pointe-Noire', priceType: 'per_week', effectiveUnitPrice: 7000 },
      { city: 'Ouesso', priceType: 'fixed', effectiveUnitPrice: 0 },
      { city: 'Oyo', priceType: 'fixed', effectiveUnitPrice: null }
    ]);
    expect(groups.map(g => [g.period, g.rows.map(r => r.amount)])).toEqual([
      ['per_day', [1800, 3000]], ['per_week', [7000]], ['fixed', [0]]
    ]);
  });
});
