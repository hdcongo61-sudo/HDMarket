import { describe, expect, it } from 'vitest';
import { getAdminPaymentBadge, getAdminDeliveryModeLabel, getAdminFulfillmentLabel } from './adminOrderDisplay.js';

describe('admin order display', () => {
  it('does not infer payment from delivery or an amount', () => {
    expect(getAdminPaymentBadge({ status:'delivered' }).label).toBe('Paiement : à vérifier');
    expect(getAdminPaymentBadge({ status:'completed', paymentStatus:'PARTIAL' }).label).toBe('Paiement partiel');
    expect(getAdminPaymentBadge({ paymentStatus:'PAID_FULL', escrowStatus:'REFUNDED' }).label).toBe('Escrow remboursé');
    expect(getAdminPaymentBadge({ paymentStatus:'PAID_FULL' }).label).toBe('Paiement intégral');
  });
  it('keeps fulfilment independent of settled installments', () => {
    expect(getAdminFulfillmentLabel({ status:'completed', paymentType:'installment', installmentSaleStatus:'ready_for_pickup' }, { ready_for_pickup:'Prête au retrait' })).toBe('Prête au retrait');
    expect(getAdminDeliveryModeLabel({ deliveryMode:'PICKUP' })).toBe('Retrait en boutique');
    expect(getAdminDeliveryModeLabel({ fulfillmentMethod:'STORE_PICKUP' })).toBe('Retrait en boutique');
    expect(getAdminDeliveryModeLabel({})).toBe('Mode non renseigné');
  });
});
