import { describe, it, expect } from 'vitest';
import { sellerTabForPath, sellerDailyPeriod, sellerSummaryCount, readSellerListingStatus } from './sellerWorkspace';
describe('seller workspace', () => {
  it('groups all old seller routes, retaining the selected tab on details', () => {
    expect(['/seller','/seller/dashboard','/seller/products/a','/seller/order/detail/id','/seller/quotations/id','/seller/disputes','/seller/analytics','/seller/videos','/seller/assistant/workspace','/seller/settlements'].map(sellerTabForPath))
      .toEqual(['home','home','products','orders','orders','orders','growth','growth','more','more']);
  });
  it('does not turn an unavailable counter into zero; counts only ready pickups', () => {
    expect(sellerSummaryCount(null,'ready_for_pickup')).toBeNull();
    expect(sellerSummaryCount({byStatus:{ready_for_pickup:2,picked_up_confirmed:9},byGroup:{pickup:11}},'ready_for_pickup')).toBe(2);
    expect(sellerSummaryCount({byStatus:{},byGroup:{}},'prepare')).toBe(0);
  });
  it('uses the exact recorded day, handles zero/no baseline and missing days', () => {
    const now = new Date('2026-12-27T14:00:00Z');
    const overview = { dailySales: [{date:'2026-12-26',revenue:100,orders:1},{date:'2026-12-27',revenue:150,orders:2}] };
    expect(sellerDailyPeriod(overview,1,now)).toMatchObject({revenue:150,orders:2,change:50});
    expect(sellerDailyPeriod(overview,7,now)).toBeNull();
    expect(sellerDailyPeriod({dailySales:[{date:'2026-12-27',revenue:0,orders:0}]},1,now)).toMatchObject({revenue:0,orders:0,change:null});
  });
  it('validates listing filter links', () => {
    expect(readSellerListingStatus('pending')).toBe('pending');
    expect(readSellerListingStatus('unknown')).toBeNull();
  });
});
