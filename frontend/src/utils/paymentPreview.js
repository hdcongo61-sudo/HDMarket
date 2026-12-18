export function paymentPreview(percent, { subtotal, deliveryFee, deliveryPending, freeOnFull }) {
  const waived = percent === 100 && freeOnFull;
  if (deliveryPending && !waived) return null;
  const total = Number((Number(subtotal) + (waived ? 0 : Number(deliveryFee))).toFixed(2));
  return Math.round(total * percent / 100);
}
