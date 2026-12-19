// Preserve the parent page ID alongside the individual record that triggered the alert.
const fields = {
  conversation: 'conversationId',
  dispute: 'disputeId',
  complaint: 'complaintId',
  deliveryRequest: 'deliveryRequestId',
  order: 'orderId',
  product: 'productId',
  shop: 'shopId',
  quotation: 'quotationId',
  payment: 'paymentId',
  refund: 'refundId',
  boost: 'boostId'
};

const idOf = value => {
  const id = String(value?._id ?? value ?? '').trim();
  return /^[a-f0-9]{24}$/i.test(id) ? id : '';
};

export function resolveNotificationTarget({ type, metadata, entityType, entityId, productId, shopId }) {
  const data = { ...metadata };
  const explicit = String(entityId || data.entityId || '').trim();
  if (productId) data.productId = idOf(productId) || data.productId;
  if (shopId) data.shopId = idOf(shopId) || data.shopId;
  if (type.startsWith('delivery_') && !data.deliveryRequestId && idOf(data.requestId)) {
    data.deliveryRequestId = idOf(data.requestId);
  }
  if (entityType && fields[entityType] && idOf(explicit)) data[fields[entityType]] = idOf(explicit);
  for (const field of Object.values(fields)) {
    if (idOf(data[field])) data[field] = idOf(data[field]);
  }
  const inferred = Object.keys(fields).find(key => idOf(data[fields[key]]));
  const kind = entityType || (!explicit ? inferred : '') || '';
  const id = explicit || idOf(data[fields[kind]]);
  if (kind) data.entityType = kind;
  if (id) data.entityId = id;
  return { metadata: data, entityType: kind, entityId: id };
}
