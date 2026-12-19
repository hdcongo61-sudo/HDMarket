import { describe, it, expect } from 'vitest';
import { authReturnPath, safeInternalPath } from './internalPath';

describe('Internal navigation', () => {
  it.each(['//other.test/', 'https://other.test', '/\\other.test', '/%5cother.test',
    '/%2fother.test', '/a/..//other.test', '/\n/other.test', '/%zz', 'orders', null])(
    'uses the fallback for malformed or external path %j', value => {
      expect(safeInternalPath(value)).toBe('/orders');
      expect(authReturnPath({ from: value })).toBe('/');
    }
  );
  it('keeps valid account return routes without unrelated router state', () => {
    const from = { pathname: '/buy-for-me', search: '?q=caf%C3%A9', hash: '#details', state: { ignored: true } };
    expect(authReturnPath({ from })).toBe('/buy-for-me?q=caf%C3%A9#details');
    const checkout = '/orders/checkout?buy=buy-cart-lines-abc-123';
    expect(authReturnPath({ from: authReturnPath({ from: checkout }) })).toBe(checkout);
    expect(authReturnPath('/guest/track?ref=ABC')).toBe('/guest/track?ref=ABC');
    expect(authReturnPath({ from: '/orders/checkout' })).toBe('/orders/checkout');
  });
});
