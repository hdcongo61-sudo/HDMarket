import { describe, it, expect } from 'vitest';
import { getSellerActivation } from './sellerActivation';

const owner = { _id: 'shop1', accountType: 'shop' };
const account = { ...owner, shopName: 'Mon enseigne', shopAddress: 'Brazzaville', shopDescription: 'Décoration', shopLogo: 'logo.png' };
const catalog = { _id: 'shop1', slug: 'mon-enseigne', productCount: 0 };
const step = (result, id) => result.steps.find(item => item.id === id);

describe('merchant setup checklist', () => {
  it('never applies shop setup to a personal, delegated, staff, blocked or missing account', () => {
    for (const user of [null, { ...owner, accountType: 'person' }, { ...owner, role: 'founder' }, { ...owner, role: 'admin' }, { ...owner, role: 'manager' }, { ...owner, isBlocked: true }, { ...owner, isActive: false }, { accountType: 'shop' }]) {
      expect(getSellerActivation({ user, publicShop: catalog })).toBeNull();
    }
  });
  it('tracks saved account identity, not owner name, drafts or the appearance of public fallbacks', () => {
    const result = getSellerActivation({ user: { ...owner, name: 'Owner', shopName: '  ', shopAddress: 'Pointe-Noire' }, publicShop: { ...catalog, shopName: 'Owner', shopDescription: 'fallback', shopLogo: 'fallback' }, listings: [] });
    expect(result.doneCount).toBe(0);
    expect(step(result, 'profile').to).toBe('/profile#profile-shop-information');
    expect(step(result, 'visual').to).toBe('/profile#profile-shop-visuals');
    expect(step(result, 'listing').to).toBe('/seller/products?create=1');
    expect(result.qrReady).toBe(false);
  });
  it('does not count pending or approved listings that are not actually public', () => {
    const result = getSellerActivation({ user: account, publicShop: catalog, listings: [{ status: 'approved' }, { status: 'pending' }] });
    expect(result.doneCount).toBe(2);
    expect(step(result, 'listing').to).toBe('/seller/products?status=pending');
    expect(result.qrReady).toBe(false);
  });
  it('uses the public catalog count as authoritative and does not require a banner', () => {
    const result = getSellerActivation({ user: { ...account, shopVerified: true }, publicShop: { ...catalog, productCount: 1 } });
    expect(result.complete).toBe(true);
    expect(result.firstPublicListing).toBe(true);
    expect(getSellerActivation({ user: account, publicShop: { ...catalog, productCount: 2 } }).firstPublicListing).toBe(false);
    expect(result.qrReady).toBe(true);
    expect(step(result, 'visual')).toMatchObject({ done: true, optional: true });
  });
  it('keeps valid QR access available for a public catalog even if some profile steps are missing', () => {
    const result = getSellerActivation({ user: { ...account, shopLogo: '' }, publicShop: { ...catalog, productCount: 1 } });
    expect(result.complete).toBe(false);
    expect(result.qrReady).toBe(true);
  });
  it('marks missing, mismatched, denied or malformed catalog status as unknown, not published', () => {
    for (const options of [{}, { publicShop: { ...catalog, _id: 'another', productCount: 9 } }, { publicShop: { ...catalog, productCount: null } }, { publicShop: { ...catalog, productCount: 1 }, shopUnavailable: true }]) {
      const result = getSellerActivation({ user: account, listings: [], ...options });
      expect(step(result, 'listing')).toMatchObject({ unknown: true, done: false, to: '/seller/products?create=1' });
      expect(result.qrReady).toBe(false);
    }
  });
  it('respects selling-disabled mode and excludes delegated listing records', () => {
    const result = getSellerActivation({ user: account, publicShop: catalog, selling: false, listings: [{ status: 'pending', user: 'another' }] });
    expect(step(result, 'listing').to).toBe('/seller/products');
    expect(result.doneCount).toBe(2);
  });
});
