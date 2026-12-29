import { beforeEach, describe, expect, it } from 'vitest';
import { productDetailPreviewKey, makeProductDetailPreview, saveProductDetailPreview, readProductDetailPreview, forgetProductDetailPreview, canRetainProductDetailPreview } from './productDetailPreview';
import { clearRouteViewCache } from './routeViewCache';

const product = {
  _id: 'product-id', title: 'Public listing', status: 'approved', slug: 'public-slug',
  description: 'A public description', images: ['https://example.invalid/cover.jpg'],
  price: 50000, stock: 3, payment: { private: true }, user: { phone: 'private' },
  attributes: [{ name: 'Size' }]
};
beforeEach(() => clearRouteViewCache());

describe('read-only detail preview', () => {
  it('never stores commerce state, user contact or unpublished listings', () => {
    expect(makeProductDetailPreview(product)).toEqual({
      title: product.title, description: product.description, images: product.images
    });
    expect(makeProductDetailPreview({ ...product, status: 'pending' })).toBeNull();
    expect(makeProductDetailPreview({ ...product, status: 'rejected' })).toBeNull();
    expect(makeProductDetailPreview({ ...product, images: ['data:image/png,large', 'javascript:bad'] }).images).toEqual([]);
  });
  it('keeps the preview scoped to exact viewer, market and identifier', () => {
    const key = productDetailPreviewKey('viewer-a:CG', 'public-slug');
    saveProductDetailPreview(key, product);
    expect(readProductDetailPreview(key)?.title).toBe(product.title);
    expect(readProductDetailPreview(productDetailPreviewKey('viewer-b:CG', 'public-slug'))).toBeNull();
    expect(readProductDetailPreview(productDetailPreviewKey('viewer-a:SN', 'public-slug'))).toBeNull();
    expect(readProductDetailPreview(productDetailPreviewKey('viewer-a:CG', 'other-slug'))).toBeNull();
    expect(readProductDetailPreview('product-details:public-slug')).toBeNull();
    forgetProductDetailPreview(key);
    expect(readProductDetailPreview(key)).toBeNull();
  });
  it('allows an explicitly read-only fallback on transient failures, not on permission or availability refusals', () => {
    for (const status of [408, 429, 500, 503]) expect(canRetainProductDetailPreview({ response: { status } })).toBe(true);
    expect(canRetainProductDetailPreview(new Error('Network error'))).toBe(true);
    for (const status of [400, 401, 403, 404, 410, 422]) expect(canRetainProductDetailPreview({ response: { status } })).toBe(false);
  });
});
