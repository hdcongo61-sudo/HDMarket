import { describe, expect, it, vi } from 'vitest';
import { buildShopQrDetails, SHOP_QR_CARD_WIDTH, SHOP_QR_CARD_HEIGHT } from './shopQrCard';

describe('shop QR card identity', () => {
  const origin = 'https://www.hdmarket.store';
  it('derives a distinct public catalog link and print filename for each shop', () => {
    const a = buildShopQrDetails({ slug: 'ets-hd-home-decor', shopName: 'ETS HD Home Decor' });
    const b = buildShopQrDetails({ slug: 'librairie-du-centre', shopName: 'Librairie du Centre' });
    expect(a.url).toBe(origin + '/shop/ets-hd-home-decor');
    expect(b.url).toBe(origin + '/shop/librairie-du-centre');
    expect(a.name).toBe('ETS HD Home Decor');
    expect(a.filename).not.toBe(b.filename);
  });
  it('falls back to shop id and escapes the path as a single segment', () => {
    expect(buildShopQrDetails({ _id: '123' })).toMatchObject({
      name: 'Boutique HDMarket', url: origin + '/shop/123'
    });
    expect(buildShopQrDetails({ slug: 'a/b?#' }).url).toBe(origin + '/shop/a%2Fb%3F%23');
    expect(buildShopQrDetails({ slug: '1782162322025', _id: 'abc123' }).url).toBe(origin + '/shop/abc123');
    expect(buildShopQrDetails({ shopSlug: 'ma-boutique', _id: 'abc123' }).url).toBe(origin + '/shop/ma-boutique');
    expect(buildShopQrDetails({})).toBeNull();
  });
  it('always prints a public link even when generated from another origin', () => {
    try {
      for (const appOrigin of ['http://localhost:5173', 'https://preview.example.com']) {
        vi.stubGlobal('window', { location: { origin: appOrigin } });
        expect(buildShopQrDetails({ slug: 'test-store' }).url).toBe(origin + '/shop/test-store');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('keeps an A6 portrait aspect ratio', () => {
    expect(SHOP_QR_CARD_WIDTH / SHOP_QR_CARD_HEIGHT).toBeCloseTo(105 / 148, 3);
  });
});
