import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPublicPlanPricing, getShopConversionPrice } from './publicPlanPricingService.js';
import { getRuntimeConfig } from './configService.js';

vi.mock('./configService.js', () => ({ getRuntimeConfig: vi.fn() }));

describe('public plan pricing shares current backend fee rules', () => {
  beforeEach(() => vi.resetAllMocks());
  it('reads the current country-specific rates each time, including zero commission', async () => {
    let value = { commission_rate: 0, shopConversionAmount: 43000 };
    getRuntimeConfig.mockImplementation(async key => value[key]);
    expect(await getPublicPlanPricing('cg')).toEqual({ commissionRate: 0, shopConversionAmount: 43000 });
    value = { commission_rate: 1.25, shopConversionAmount: 62000 };
    expect(await getPublicPlanPricing('cg')).toEqual({ commissionRate: 1.25, shopConversionAmount: 62000 });
    expect(getRuntimeConfig).toHaveBeenCalledWith('commission_rate', { countryId: 'cg', fallback: 3, fresh: true });
    expect(getRuntimeConfig).toHaveBeenCalledWith('shopConversionAmount', { countryId: 'cg', fallback: 50000, fresh: true });
  });
  it('uses the same positive conversion rule as the payment validator', async () => {
    getRuntimeConfig.mockResolvedValue(0);
    expect(await getShopConversionPrice('cg')).toBe(50000);
    getRuntimeConfig.mockResolvedValue('71000');
    expect(await getShopConversionPrice('cg')).toBe(71000);
  });
  it('rejects a failed config read instead of returning a fake quote', async () => {
    getRuntimeConfig.mockRejectedValue(new Error('DB unavailable'));
    await expect(getPublicPlanPricing('cg')).rejects.toThrow('DB unavailable');
  });
});
