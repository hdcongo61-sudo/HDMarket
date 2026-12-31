// Display the server's independent payment, fulfilment and order states.
// Never infer payment confirmation solely from delivery status or amounts.
export const getAdminPaymentBadge = (order = {}) => {
  if (order.escrowStatus === 'REFUNDED') return { label: 'Escrow remboursé', tone: 'neutral' };
  switch (order.paymentStatus) {
    case 'PAID_FULL': return { label: 'Paiement intégral', tone: 'green' };
    case 'PARTIAL': return { label: 'Paiement partiel', tone: 'amber' };
    case 'PENDING': return { label: 'Paiement en attente', tone: 'amber' };
    default: return { label: 'Paiement : à vérifier', tone: 'neutral' };
  }
};

export const getAdminDeliveryModeLabel = (order = {}) => {
  if (order.fulfillmentMethod === 'STORE_PICKUP' || order.deliveryMode === 'PICKUP') return 'Retrait en boutique';
  if (order.fulfillmentMethod === 'DELIVERY' || order.deliveryMode === 'DELIVERY') return 'Livraison';
  return 'Mode non renseigné';
};

export const getAdminFulfillmentLabel = (order = {}, statusLabels = {}) => {
  const status = order.paymentType === 'installment' && order.installmentSaleStatus
    ? order.installmentSaleStatus
    : order.status;
  return statusLabels[status] || status || 'Statut inconnu';
};

export const ADMIN_ORDER_GROUPS = new Set(['new', 'prepare', 'delivery', 'to_process', 'in_progress', 'finished', 'incidents']);
