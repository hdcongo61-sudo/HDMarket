import { describe, expect, it } from 'vitest';
import { buildShopQrDetails, SHOP_QR_CARD_WIDTH, SHOP_QR_CARD_HEIGHT } from './shopQrCard';

describe('shop QR card identity', () => {
  const origin = 'https://www.hdmarket.store';
  it('derives a distinct public catalog link and print filename for each shop', () => {
    const a = buildShopQrDetails({ slug: 'ets-hd-home-decor', shopName: 'ETS HD Home Decor' }, origin);
    const b = buildShopQrDetails({ slug: 'librairie-du-centre', shopName: 'Librairie du Centre' }, origin);
    expect(a.url).toBe(origin + '/shop/ets-hd-home-decor');
    expect(b.url).toBe(origin + '/shop/librairie-du-centre');
    expect(a.name).toBe('ETS HD Home Decor');
    expect(a.filename).not.toBe(b.filename);
  });
  it('falls back to shop id and escapes the path as a single segment', () => {
    expect(buildShopQrDetails({ _id: '123' }, origin)).toMatchObject({
      name: 'Boutique HDMarket', url: origin + '/shop/123'
    });
    expect(buildShopQrDetails({ slug: 'a/b?#' }, origin).url).toBe(origin + '/shop/a%2Fb%3F%23');
    expect(buildShopQrDetails({}, origin)).toBeNull();
  });
  it('keeps an A6 portrait aspect ratio', () => {
    expect(SHOP_QR_CARD_WIDTH / SHOP_QR_CARD_HEIGHT).toBeCloseTo(105 / 148, 3);
  });
});
