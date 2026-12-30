// The update form sends a permutation of retained images followed by uploads.
// Validate before saving (and before uploading) rather than silently ignoring it.
export function parseProductImageOrder(value, expectedCount) {
  let order;
  try {
    order = typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return null;
  }
  if (!Array.isArray(order) || order.length > 20 ||
      (expectedCount !== undefined && order.length !== expectedCount) ||
      new Set(order).size !== order.length ||
      !order.every(index => Number.isInteger(index) && index >= 0 && index < order.length)) {
    return null;
  }
  return order;
}

// Preserve variant identity: the label, price, discount and stock all stay
// attached to the original photo, even when that photo becomes the cover.
export function remapProductPhotoVariants(attributes, order) {
  const newPositions = new Map(order.map((oldIndex, newIndex) => [oldIndex, newIndex]));
  return attributes.map(attribute => {
    const plain = typeof attribute.toObject === 'function' ? attribute.toObject() : attribute;
    if (!plain.optionImages) return plain;
    const optionImages = Object.fromEntries(Object.entries(plain.optionImages)
      .filter(([, index]) => newPositions.has(index))
      .map(([label, index]) => [label, newPositions.get(index)]));
    return { ...plain, optionImages: Object.keys(optionImages).length ? optionImages : undefined };
  });
}

export function applyProductImageOrder(product, order) {
  const images = Array.from(product.images || []);
  const descriptions = Array.from(product.imageDescriptions || []);
  product.images = order.map(index => images[index]);
  product.imageDescriptions = order.map(index => descriptions[index] ?? '');
  product.attributes = remapProductPhotoVariants(Array.from(product.attributes || []), order);
}
