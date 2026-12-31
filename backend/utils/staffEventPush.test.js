import { expect, it } from 'vitest';
import { buildPushPayload, resolveNotificationClickUrl } from './pushService.js';
it('renders only generic staff copy and preserves exact checkout link', () => {
  const deepLink = '/admin/pawapay?queue=failed&search=checkout-uuid';
  const notification = { type: 'staff_event', deepLink, entityType:'payment', entityId:'checkout-uuid',
    metadata: { title:'Paiement à rapprocher', message:'Une vérification est requise.', deepLink } };
  expect(buildPushPayload({ notification, actorName:'PRIVATE PERSON', productTitle:'PRIVATE PRODUCT', shopName:'PRIVATE SHOP' }))
    .toEqual({ title:'Paiement à rapprocher', body:'Une vérification est requise.' });
  expect(resolveNotificationClickUrl({ notification })).toBe(deepLink);
});
