import { describe, expect, it } from 'vitest';
import { canUseIOSEdgeBack, classifyEdgeBack } from './nativeBack';

describe('native-only iOS back gesture', () => {
  it('is limited to read-only browsing destinations', () => {
    for (const path of ['/', '/products', '/search', '/product/test', '/shop/test', '/shops/verified', '/categories/meubles']) {
      expect(canUseIOSEdgeBack(path), path).toBe(true);
    }
    for (const path of ['/seller/products', '/checkout', '/order/detail/test', '/cart', '/login', '/profile', '/product/test/edit', '/shop-conversion']) {
      expect(canUseIOSEdgeBack(path), path).toBe(false);
    }
  });
  it('rejects scrolling, reverse and diagonal gestures', () => {
    expect(classifyEdgeBack(4, 5)).toBe('pending');
    expect(classifyEdgeBack(-40, 0)).toBe('cancel');
    expect(classifyEdgeBack(18, 30)).toBe('cancel');
    expect(classifyEdgeBack(28, 17)).toBe('cancel');
    expect(classifyEdgeBack(35, 10)).toBe('back');
  });
});
