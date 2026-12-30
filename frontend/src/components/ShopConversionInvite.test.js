import { describe, expect, it } from 'vitest';
import { canShowShopConversionInvite } from './ShopConversionInvite';

const buyer={ role:'user', accountType:'person', isActive:true };
describe('shop conversion promotion eligibility',()=>{
  it.each([true, 1, 'true', 'oui'])('promotes eligible personal accounts for enabled flag %s', enabled=>{
    expect(canShowShopConversionInvite(buyer,enabled)).toBe(true);
  });
  it.each([undefined, false, 0, 'false', 'no', null])('does not promote while unavailable (%s)', enabled=>{
    expect(canShowShopConversionInvite(buyer,enabled)).toBe(false);
  });
  it.each([null, {...buyer,accountType:'shop'}, {...buyer,role:'founder'}, {...buyer,role:'delivery_agent'}, {...buyer,isBlocked:true}, {...buyer,isLocked:true}, {...buyer,isActive:false}])('excludes ineligible accounts (%j)', user=>{
    expect(canShowShopConversionInvite(user,true)).toBe(false);
  });
});
