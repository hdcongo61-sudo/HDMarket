// Pending payments must stay on the app's status page. Provider handoffs need TLS.
export const paymentDestination = ({ pending, verificationUrl, redirectUrl } = {}) => {
  try {
    if (pending) {
      const url = new URL(verificationUrl, 'https://hdmarket.invalid');
      if (url.origin !== 'https://hdmarket.invalid' || url.pathname !== '/payment/pawapay/return') return '';
      const key = url.searchParams.get('checkoutCode') ? 'checkoutCode' : 'checkoutId';
      const value = url.searchParams.get(key)?.trim();
      return value ? url.pathname + '?' + key + '=' + encodeURIComponent(value) : '';
    }
    const url = new URL(redirectUrl);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
};
