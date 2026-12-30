import React from 'react';
import { getProductCardPricing } from '../utils/productPricing';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';

// A price in a discovery card represents the lowest offered variant, not
// the price of a buyer's actual selection. Never mix the base product's
// markdown with a different variant's price.
export default function CatalogPrice({
  product,
  pricing = getProductCardPricing(product),
  formatPrice = formatPriceWithStoredSettings,
  showOriginal = true,
  className = '',
  originalClassName = 'text-[0.8em] font-medium text-neutral-500 line-through'
}) {
  return (
    <span className={`inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1.5 ${className}`} data-catalog-price="">
      <span className="min-w-0 break-words">
        {pricing.hasVariantPrice && <span className="text-[0.8em] font-medium">À partir de </span>}
        {formatPrice(pricing.currentPrice)}
      </span>
      {showOriginal && pricing.hasDiscount && (
        <span className={originalClassName}>{formatPrice(pricing.originalPrice)}</span>
      )}
    </span>
  );
}
