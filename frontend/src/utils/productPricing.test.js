import { buildImageVariantAttribute, hydrateImageVariantsFromAttributes } from './productAttributes';
import { getOptimisticCartLinePricing } from './cartPricing';
import { describe, expect, it } from 'vitest';
import { getProductCardPricing, getSelectedProductPricing } from './productPricing';

describe('product pricing summaries', () => {
  const discountedProduct = {
    price: 90000,
    priceBeforeDiscount: 100000,
    discount: 10,
    attributes: [{
      name: 'Modèle',
      type: 'select',
      options: ['Base', 'Miroir'],
      optionImages: { base: 0, miroir: 1 },
      optionPrices: { miroir: 45000 }
    }]
  };

  it('applies the base discount to a photo-priced variant', () => {
    const pricing = getSelectedProductPricing({
      product: discountedProduct,
      productAttributes: discountedProduct.attributes,
      selectedAttributes: [{ name: 'Modèle', value: 'Miroir' }],
      imageIndex: 1
    });

    expect(pricing.currentPrice).toBe(40500);
    expect(pricing.originalPrice).toBe(45000);
    expect(pricing.hasDiscount).toBe(true);
  });

  it('keeps the base discount when no priced variant is selected', () => {
    const pricing = getSelectedProductPricing({
      product: discountedProduct,
      productAttributes: discountedProduct.attributes,
      selectedAttributes: [{ name: 'Modèle', value: 'Base' }],
      imageIndex: 0
    });

    expect(pricing.currentPrice).toBe(90000);
    expect(pricing.originalPrice).toBe(100000);
    expect(pricing.hasDiscount).toBe(true);
  });

  it('shows the lowest photo price on cards with its matching original price', () => {
    const pricing = getProductCardPricing(discountedProduct);
    expect(pricing.currentPrice).toBe(40500);
    expect(pricing.originalPrice).toBe(45000);
  });
});


it('preserves overrides through editing and ranks by final price', () => {
  const attribute = buildImageVariantAttribute({
    0: { label: 'A', price: 10000, discount: '0' },
    1: { label: 'B', price: 12000, discount: '25' },
    2: { label: 'C', price: 15000, discount: '' }
  });
  const { imageVariants } = hydrateImageVariantsFromAttributes([attribute]);
  expect(buildImageVariantAttribute(imageVariants).optionDiscounts).toEqual({ a: 0, b: 25 });
  const product = { price: 18000, discount: 10, attributes: [attribute],
    wholesaleEnabled: true, wholesaleTiers: [{ minQty: 2, unitPrice: 5000 }] };
  expect(getProductCardPricing(product)).toMatchObject({ currentPrice: 9000, originalPrice: 12000, discount: 25 });
  expect(getSelectedProductPricing({ product, imageIndex: 0 })).toMatchObject({ currentPrice: 10000, hasDiscount: false });
  expect(getSelectedProductPricing({ product, imageIndex: 2 }).currentPrice).toBe(13500);
  expect(getOptimisticCartLinePricing(product, 2, [{ name: 'Variante', value: 'B' }])).toMatchObject({
    unitPrice: 9000, lineTotal: 18000, wholesale: { applied: false }
  });
});

it('never advertises a discounted photo price for an unavailable option', () => {
  const product = { price: 35000, discount: 10, priceBeforeDiscount: 40000, onlineExclusive: true,
    attributes: [{name:'Modèle', type:'select', options:['Petit','Grand'],
      optionPrices:{petit:25000, grand:40000}, optionDiscounts:{petit:20, grand:25},
      optionImages:{petit:0, grand:1}, optionOutOfStock:{petit:true}}] };
  expect(getProductCardPricing(product)).toMatchObject({
    hasVariantPrice:true,currentPrice:30000,originalPrice:40000,discount:25,hasDiscount:true
  });
  expect(getProductCardPricing({ price:25000, onlineExclusive:true })).toMatchObject({ currentPrice:25000,originalPrice:null,hasDiscount:false,hasVariantPrice:false });
});
