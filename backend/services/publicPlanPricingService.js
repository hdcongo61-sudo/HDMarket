import { getRuntimeConfig } from './configService.js';
import { getListingCommissionRate } from './listingCommissionService.js';

// Use the same fee as the conversion request's server-side validation.
// The default here is the existing backend business rule, not a UI fallback.
export const getShopConversionPrice = async (countryId, { fresh = true } = {}) => {
  const configured = Number(await getRuntimeConfig('shopConversionAmount', {
    countryId, fallback: 50000, fresh
  }));
  return Number.isFinite(configured) && configured > 0 ? configured : 50000;
};

export const getPublicPlanPricing = async (countryId) => {
  const [commissionRate, shopConversionAmount] = await Promise.all([
    getListingCommissionRate(countryId),
    getShopConversionPrice(countryId)
  ]);
  return { commissionRate, shopConversionAmount };
};
