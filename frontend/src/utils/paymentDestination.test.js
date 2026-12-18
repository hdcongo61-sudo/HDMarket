import { describe, expect, it } from 'vitest';
import { paymentDestination } from './paymentDestination';

describe('Payment handoff', () => {
  it('keeps the checkout URL supplied by the provider', () => {
    const redirectUrl = 'https://checkout.example/pay?ref=123';
    expect(paymentDestination({ redirectUrl })).toBe(redirectUrl);
  });
  it.each(['http://checkout.example/', 'https://user:pass@checkout.example/', '/login', '', null])(
    'declines invalid provider destinations (%s)', redirectUrl => {
      expect(paymentDestination({ redirectUrl })).toBe('');
    }
  );
  it('retains only a checkout reference when recovering a pending payment', () => {
    const verificationUrl = '/payment/pawapay/return?checkoutCode=abc&unrelated=1';
    expect(paymentDestination({ pending: true, verificationUrl })).toBe('/payment/pawapay/return?checkoutCode=abc');
  });
  it.each(['/login', '/payment/pawapay/return', '//external.example/payment/pawapay/return?checkoutCode=x'])(
    'rejects unrelated pending payment destinations (%s)', verificationUrl => {
      expect(paymentDestination({ pending: true, verificationUrl })).toBe('');
    }
  );
});
