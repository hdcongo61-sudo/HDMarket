const toTrimmedString = (value) => String(value == null ? '' : value).trim();

// Keep photo prices even when the seller has not supplied an option label.
export const buildImageVariantAttribute = (imageVariants = {}, name = '') => {
  const entries = Object.entries(imageVariants)
    .map(([index, entry]) => ({
      index: Number(index), label: toTrimmedString(entry?.label),
      discount: entry?.discount, price: Number(entry?.price), outOfStock: Boolean(entry?.outOfStock)
    }))
    .filter(entry => Number.isInteger(entry.index) && entry.index >= 0 &&
      (entry.label || (Number.isFinite(entry.price) && entry.price > 0) || entry.outOfStock))
    .sort((a, b) => a.index - b.index);
  if (!entries.length) return null;
  const reserved = new Set(entries.map(entry => entry.label.toLowerCase()).filter(Boolean));
  const seen = new Set();
  const options = [], optionPrices = {}, optionDiscounts = {}, optionImages = {}, optionOutOfStock = {};
  entries.forEach(entry => {
    let label = entry.label || `Photo ${entry.index + 1}`;
    let suffix = 2;
    while (seen.has(label.toLowerCase()) || (!entry.label && reserved.has(label.toLowerCase()))) {
      label = `${entry.label || `Photo ${entry.index + 1}`} (${suffix++})`;
    }
    const key = label.toLowerCase();
    seen.add(key);
    options.push(label);
    optionImages[key] = entry.index;
    if (Number.isFinite(entry.price) && entry.price > 0) optionPrices[key] = entry.price;
    if (optionPrices[key] && String(entry.discount ?? '').trim()) optionDiscounts[key] = Number(entry.discount);
    if (entry.outOfStock) optionOutOfStock[key] = true;
  });
  return {
    name: toTrimmedString(name) || 'Variante', type: 'select', options,
    required: Object.keys(optionPrices).length > 0, defaultValue: '', optionImages,
    ...(Object.keys(optionDiscounts).length ? { optionDiscounts } : {}),
    ...(Object.keys(optionPrices).length ? { optionPrices } : {}),
    ...(Object.keys(optionOutOfStock).length ? { optionOutOfStock } : {})
  };
};

// Optional per-option unit prices (e.g. size → price), keys lowercased.

// Option prices are gross. The persisted base price is already discounted.
const normalizeOptionDiscounts = (input, prices) => {
  if (!prices || !input || typeof input !== 'object' || Array.isArray(input)) return null;
  const entries = Object.entries(input).flatMap(([label, raw]) => {
    const key = label.trim().toLowerCase();
    if (!Object.hasOwn(prices, key) || !['number', 'string'].includes(typeof raw) || !String(raw).trim()) return [];
    const rate = Number(raw);
    return rate >= 0 && rate <= 99.99 ? [[key, Math.round(rate * 100) / 100]] : [];
  });
  return entries.length ? Object.fromEntries(entries) : null;
};

export function optionPricing(attribute, key, discount = 0) {
  const price = Number(attribute.optionPrices?.[key]);
  if (!(price > 0) || !Number.isFinite(price)) return null;
  const rate = Number(attribute.optionDiscounts?.[key] ?? discount);
  if (!(rate > 0 && rate < 100)) return { unitPrice: price, applied: true };
  const retained = 10000 - Math.round(rate * 100);
  const unitPrice = Math.max(0.01, Math.round(Math.round(price * 100) * retained / 10000) / 100);
  return { unitPrice, applied: true, originalPrice: price, discount: rate };
}

const normalizeOptionPrices = (input, options = []) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const allowed = new Set(options.map((option) => option.toLowerCase()));
  const normalized = {};
  Object.entries(input).forEach(([key, raw]) => {
    const optionKey = toTrimmedString(key).toLowerCase();
    const price = Number(raw);
    if (!allowed.has(optionKey) || !Number.isFinite(price) || price <= 0) return;
    normalized[optionKey] = Math.round(price * 100) / 100;
  });
  return Object.keys(normalized).length ? normalized : null;
};

// Optional per-option image link (lowercased option label → product image index).
const normalizeOptionImages = (input, options = []) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const allowed = new Set(options.map((option) => option.toLowerCase()));
  const normalized = {};
  Object.entries(input).forEach(([key, raw]) => {
    const optionKey = toTrimmedString(key).toLowerCase();
    const index = Number(raw);
    if (!allowed.has(optionKey) || !Number.isInteger(index) || index < 0 || index > 29) return;
    normalized[optionKey] = index;
  });
  return Object.keys(normalized).length ? normalized : null;
};

const normalizeOptionOutOfStock = (input, options = []) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const allowed = new Set(options.map((option) => option.toLowerCase()));
  const normalized = {};
  Object.entries(input).forEach(([key, raw]) => {
    const optionKey = toTrimmedString(key).toLowerCase();
    const unavailable = raw === true || raw === 1 || String(raw).trim().toLowerCase() === 'true';
    if (!allowed.has(optionKey) || !unavailable) return;
    normalized[optionKey] = true;
  });
  return Object.keys(normalized).length ? normalized : null;
};

export const normalizeProductAttributes = (input) => {
  const list = Array.isArray(input) ? input : [];
  return list
    .map((entry, index) => {
      if (!entry || typeof entry !== 'object') return null;
      const type = ['select', 'text', 'number'].includes(String(entry.type || '').toLowerCase())
        ? String(entry.type).toLowerCase()
        : 'select';
      const name = toTrimmedString(entry.name || entry.label || `Option ${index + 1}`);
      if (!name) return null;
      const options = Array.isArray(entry.options)
        ? entry.options.map((option) => toTrimmedString(option)).filter(Boolean)
        : [];
      const optionPrices = type === 'select' ? normalizeOptionPrices(entry.optionPrices, options) : null;
      const optionDiscounts = normalizeOptionDiscounts(entry.optionDiscounts, optionPrices);
      const optionImages = type === 'select' ? normalizeOptionImages(entry.optionImages, options) : null;
      const optionOutOfStock = type === 'select' ? normalizeOptionOutOfStock(entry.optionOutOfStock, options) : null;
      return {
        key: toTrimmedString(entry.key) || name.toLowerCase().replace(/\s+/g, '_'),
        name,
        type,
        options,
        required: Boolean(entry.required),
        defaultValue: toTrimmedString(entry.defaultValue),
        ...(optionPrices ? { optionPrices } : {}),
        ...(optionDiscounts ? { optionDiscounts } : {}),
        ...(optionImages ? { optionImages } : {}),
        ...(optionOutOfStock ? { optionOutOfStock } : {})
      };
    })
    .filter(Boolean);
};

// Rebuild ProductForm's per-photo update state from persisted attributes so
// colors/labels, prices, image links and availability remain visible.
export const hydrateImageVariantsFromAttributes = (input) => {
  const attributes = normalizeProductAttributes(input);
  const imageLinkedAttribute = attributes.find(
    (attribute) => attribute.optionImages && Object.keys(attribute.optionImages).length > 0
  ) || null;
  const imageVariants = {};

  imageLinkedAttribute?.options.forEach((option) => {
    const key = option.toLowerCase();
    const index = Number(imageLinkedAttribute.optionImages?.[key]);
    if (!Number.isInteger(index) || index < 0) return;
    imageVariants[index] = {
      label: option,
      ...(imageLinkedAttribute.optionDiscounts?.[key] != null ? { discount: imageLinkedAttribute.optionDiscounts[key] } : {}),
      price: imageLinkedAttribute.optionPrices?.[key] ?? '',
      outOfStock: Boolean(imageLinkedAttribute.optionOutOfStock?.[key])
    };
  });

  return { attributes, imageLinkedAttribute, imageVariants };
};

// Mirror of the backend rule: the image linked to the current selection.
export const resolveSelectedAttributesImage = ({
  productAttributes = [],
  selectedAttributes = [],
  images = []
}) => {
  const attributes = normalizeProductAttributes(productAttributes);
  const selected = normalizeSelectedAttributes(selectedAttributes);
  const list = Array.isArray(images) ? images : [];
  const selectedByName = new Map(
    selected.map((entry) => [entry.name.toLowerCase(), entry.value.toLowerCase()])
  );
  let imageIndex = -1;
  attributes.forEach((attribute) => {
    if (attribute.type !== 'select' || !attribute.optionImages) return;
    let value = selectedByName.get(attribute.name.toLowerCase()) || '';
    if (!value && attribute.defaultValue) value = attribute.defaultValue.toLowerCase();
    if (!value) return;
    const candidate = attribute.optionImages[value];
    if (Number.isInteger(candidate) && candidate >= 0 && candidate < list.length) {
      imageIndex = candidate;
    }
  });
  return {
    applied: imageIndex >= 0,
    imageIndex,
    image: imageIndex >= 0 ? list[imageIndex] : null
  };
};

// Mirror of the backend rule: a selected (or defaulted) option with a defined
// price replaces the base price; last priced attribute in order wins.
export const resolveSelectedAttributesPrice = ({
  productAttributes = [],
  selectedAttributes = [],
  discount = 0,
  basePrice = 0
}) => {
  const attributes = normalizeProductAttributes(productAttributes);
  const selected = normalizeSelectedAttributes(selectedAttributes);
  const selectedByName = new Map(
    selected.map((entry) => [entry.name.toLowerCase(), entry.value.toLowerCase()])
  );
  let result = { unitPrice: Number(basePrice) || 0, applied: false };
  attributes.forEach((attribute) => {
    if (attribute.type !== 'select' || !attribute.optionPrices) return;
    let value = selectedByName.get(attribute.name.toLowerCase()) || '';
    if (!value && attribute.defaultValue) value = attribute.defaultValue.toLowerCase();
    if (!value) return;
    const optionPrice = attribute.optionPrices[value];
    if (Number.isFinite(optionPrice) && optionPrice > 0) {
      result = optionPricing(attribute, value, discount);
    }
  });
  return result;
};

// Total across every selected combination for multi-choice ("Choix multiple")
// selections. Each combination is priced with the single-value rule above and
// added to its own cart line, so the buyer-facing total is the sum of the
// selected options. With a single combination this matches the single-value
// rule exactly.
export const resolveSelectedCombinationsTotal = ({
  productAttributes = [],
  selectedCombinations = [],
  discount = 0,
  basePrice = 0
}) => {
  const combinations = Array.isArray(selectedCombinations) ? selectedCombinations : [];
  let total = 0;
  combinations.forEach((selectedAttributes) => {
    const { unitPrice } = resolveSelectedAttributesPrice({
      productAttributes,
      selectedAttributes,
      discount,
      basePrice
    });
    total += Number(unitPrice) || 0;
  });
  if (total <= 0) return { total: Number(basePrice) || 0, applied: false };
  return { total: Math.round(total * 100) / 100, applied: true };
};

// Resolve the price attached to a gallery image. Photo-linked variants store
// their image indexes in optionImages and their prices in optionPrices.
export const resolveProductImagePrice = ({ productAttributes = [], imageIndex = -1, discount = 0 }) => {
  if (!Number.isInteger(imageIndex) || imageIndex < 0) return { unitPrice: 0, applied: false };
  const attributes = normalizeProductAttributes(productAttributes);
  let result = { unitPrice: 0, applied: false };
  attributes.forEach((attribute) => {
    if (attribute.type !== 'select' || !attribute.optionImages || !attribute.optionPrices) return;
    Object.entries(attribute.optionImages).forEach(([optionKey, linkedIndex]) => {
      const price = Number(attribute.optionPrices?.[optionKey]);
      if (linkedIndex === imageIndex && Number.isFinite(price) && price > 0) {
        result = optionPricing(attribute, optionKey, discount);
      }
    });
  });
  return result;
};

// A gallery choice is also a purchase choice when the seller links the photo
// to an option. Preserve unrelated groups; replace only the mapped groups.
export const selectAttributesForImage = ({ productAttributes = [], selectedAttributes = [], imageIndex = -1 }) => {
  const mapped = [];
  normalizeProductAttributes(productAttributes).forEach((attribute) => {
    const options = (attribute.options || []).filter((option) => attribute.optionImages?.[String(option).trim().toLowerCase()] === imageIndex);
    if (attribute.type === 'select' && options.length) mapped.push({ name: attribute.name, value: options[options.length - 1] });
  });
  const names = new Set(mapped.map((entry) => entry.name.toLowerCase()));
  return { mapped, selectedAttributes: [...normalizeSelectedAttributes(selectedAttributes).filter((entry) => !names.has(entry.name.toLowerCase())), ...mapped] };
};

export const getHighestProductPrice = ({ productAttributes = [], basePrice = 0 }) => {
  let highest = Number(basePrice) || 0;
  normalizeProductAttributes(productAttributes).forEach((attribute) => {
    Object.values(attribute.optionPrices || {}).forEach((rawPrice) => {
      const price = Number(rawPrice);
      if (Number.isFinite(price) && price > highest) highest = price;
    });
  });
  return highest;
};

// Product cards advertise the lowest available photo/variant price. The base
// price is used only when no photo-linked option has its own valid price.
export const getLowestOptionPricing = (productAttributes, discount) => {
  let lowest = null;
  for (const attribute of normalizeProductAttributes(productAttributes)) {
    for (const key of Object.keys(attribute.optionImages || {})) {
      if (attribute.optionOutOfStock?.[key]) continue;
      const price = optionPricing(attribute, key, discount);
      if (price && (!lowest || price.unitPrice < lowest.unitPrice)) lowest = price;
    }
  }
  return lowest;
};

export const getLowestProductPrice = ({ productAttributes = [], basePrice = 0, discount = 0 } = {}) =>
  getLowestOptionPricing(productAttributes, discount)?.unitPrice ?? (Number(basePrice) || 0);

export const normalizeSelectedAttributes = (input) => {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set();
  return list
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const name = toTrimmedString(entry.name || entry.label || entry.key);
      const value = toTrimmedString(entry.value);
      if (!name || !value) return null;
      const key = name.toLowerCase();
      if (seen.has(key)) return null;
      seen.add(key);
      return { name, value };
    })
    .filter(Boolean);
};

export const buildSelectedAttributesSelectionKey = (selectedAttributes = []) =>
  normalizeSelectedAttributes(selectedAttributes)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }))
    .map((entry) => `${entry.name.toLowerCase()}:${entry.value.toLowerCase()}`)
    .join('|');

export const getDefaultSelectedAttributes = (productAttributes = []) =>
  normalizeProductAttributes(productAttributes)
    .filter((attribute) => attribute.defaultValue)
    .map((attribute) => ({ name: attribute.name, value: attribute.defaultValue }));

// Every declared select group represents a purchase decision (color, size,
// storage, etc.). It must be selected even when an older product record did
// not explicitly persist `required: true`. Free-form fields keep honoring the
// seller's required flag.
export const isProductAttributeSelectionRequired = (attribute = {}) =>
  Boolean(attribute.required) ||
  (attribute.type === 'select' && Array.isArray(attribute.options) && attribute.options.length > 0);

export const validateSelectedAttributes = ({
  productAttributes = [],
  selectedAttributes = []
}) => {
  const attributes = normalizeProductAttributes(productAttributes);
  const normalizedSelected = normalizeSelectedAttributes(selectedAttributes);
  const selectedMap = new Map(
    normalizedSelected.map((entry) => [entry.name.toLowerCase(), entry.value])
  );
  const normalized = [];
  const missing = [];

  attributes.forEach((attribute) => {
    let value = selectedMap.get(attribute.name.toLowerCase()) || '';
    if (!value && attribute.defaultValue) value = attribute.defaultValue;

    if (!value) {
      if (isProductAttributeSelectionRequired(attribute)) missing.push(attribute.name);
      return;
    }

    if (attribute.type === 'select') {
      const matchedOption = attribute.options.find(
        (option) => option.toLowerCase() === value.toLowerCase()
      );
      if (!matchedOption) {
        missing.push(attribute.name);
        return;
      }
      normalized.push({ name: attribute.name, value: matchedOption });
      return;
    }

    if (attribute.type === 'number') {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) {
        missing.push(attribute.name);
        return;
      }
      normalized.push({ name: attribute.name, value: String(parsed) });
      return;
    }

    normalized.push({ name: attribute.name, value });
  });

  return {
    valid: missing.length === 0,
    missing,
    selectedAttributes: normalized,
    selectionKey: buildSelectedAttributesSelectionKey(normalized)
  };
};

export const formatPhysicalSpecs = (physical = {}) => {
  const rows = [];
  const weightValue = Number(physical?.weight?.value);
  if (Number.isFinite(weightValue) && weightValue > 0) {
    rows.push({
      label: 'Poids',
      value: `${weightValue} ${toTrimmedString(physical?.weight?.unit) || 'kg'}`
    });
  }

  const length = Number(physical?.dimensions?.length);
  const width = Number(physical?.dimensions?.width);
  const height = Number(physical?.dimensions?.height);
  if ([length, width, height].every((item) => Number.isFinite(item) && item > 0)) {
    rows.push({
      label: 'Dimensions',
      value: `${length} × ${width} × ${height} ${toTrimmedString(physical?.dimensions?.unit) || 'cm'}`
    });
  }

  return rows;
};
