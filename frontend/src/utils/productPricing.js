import {
  getLowestOptionPricing,
  resolveProductImagePrice,
  resolveSelectedAttributesPrice
} from './productAttributes';

const toPrice = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

const summarize = (product, option) => {
  const currentPrice = option?.unitPrice ?? (toPrice(product?.priceAfterDiscount) || toPrice(product?.price));
  const rate = toPrice(option ? option.discount : product?.discount);
  const gross = toPrice(option ? option.originalPrice : product?.priceBeforeDiscount);
  const hasDiscount = rate > 0 && gross > currentPrice;
  return {
    currentPrice,
    originalPrice: hasDiscount ? gross : null,
    discount: hasDiscount ? rate : 0,
    productHasDiscount: toPrice(product?.discount) > 0,
    hasVariantPrice: Boolean(option),
    hasDiscount
  };
};

export const getProductCardPricing = (product = {}) =>
  summarize(product, getLowestOptionPricing(product?.attributes, product?.discount));

export const getSelectedProductPricing = ({
  product = {},
  productAttributes = product?.attributes || [],
  selectedAttributes = [],
  imageIndex = -1
} = {}) => {
  const discount = product?.discount;
  const variantPricing = resolveSelectedAttributesPrice({
    productAttributes, selectedAttributes, discount, basePrice: product?.price
  });
  const imagePricing = resolveProductImagePrice({ productAttributes, imageIndex, discount });
  const option = variantPricing.applied ? variantPricing : imagePricing.applied ? imagePricing : null;
  return { ...summarize(product, option), variantPricing, imagePricing };
};
