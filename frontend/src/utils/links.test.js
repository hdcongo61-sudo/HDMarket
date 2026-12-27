import { describe, expect, it } from 'vitest';
import { buildProductPath, buildProductImagePath, buildProductShareUrl, buildShopPath, buildShopShareUrl, getCanonicalShopSlug } from './links';

describe('internal link builders', () => {
  it('uses list pages instead of nonexistent empty detail routes', () => {
    expect(buildProductPath(null)).toBe('/products');
    expect(buildShopPath(null)).toBe('/shops/verified');
  });

  it('prefers usable slugs and falls back to ids', () => {
    expect(buildProductPath({ slug: 'telephone-pro', _id: 'product-id' })).toBe('/product/telephone-pro');
    expect(buildProductPath({ slug: '1782162322025', _id: 'product-id' })).toBe('/product/product-id');
    expect(buildShopPath({ slug: 'boutique-hd', _id: 'shop-id' })).toBe('/shop/boutique-hd');
  });

  it('uses the saved shop slug for links and sharing and preserves legacy ID fallback', () => {
    expect(buildShopPath({ slug: 'ets-hd-home-decor', _id: 'shop-id' })).toBe('/shop/ets-hd-home-decor');
    expect(buildShopPath({ slug: '1782162322025', _id: 'shop-id' })).toBe('/shop/shop-id');
    expect(buildShopPath({ shopSlug: 'ma-boutique', _id: 'shop-id' })).toBe('/shop/ma-boutique');
    expect(getCanonicalShopSlug({ slug: '6a292d1de184d0c7b655fa37' })).toBe('');
    expect(buildShopShareUrl({ slug: 'ma-boutique' })).toBe('https://www.hdmarket.store/shop/ma-boutique');
  });

  it('keeps a selected catalog photo when opening the detail while preserving query and hash', () => {
    expect(buildProductImagePath('/product/telephone-pro', 1)).toBe('/product/telephone-pro?image=1');
    expect(buildProductImagePath('/product/telephone-pro?ref=home#reviews', 2)).toBe('/product/telephone-pro?ref=home&image=2#reviews');
    expect(buildProductImagePath('/product/telephone-pro', 0)).toBe('/product/telephone-pro');
    expect(buildProductImagePath('/product/telephone-pro', 10)).toBe('/product/telephone-pro');
    expect(buildProductImagePath('/products', 2)).toBe('/products');
  });

  it('does not produce a broken share detail URL without a product', () => {
    expect(buildProductShareUrl(null, 'https://hdmarket.example')).toBe('https://hdmarket.example');
  });
});
