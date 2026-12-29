import React from 'react';
import { Link } from 'react-router-dom';
import { formatPriceWithStoredSettings } from '../../utils/priceFormatter';
import { buildProductPath } from '../../utils/links';
import { getProductCardImageUrl, getProductCardSrcSet } from '../../utils/productImageUrl';

// /home/feed already returns these discounted products. Rendering the shelf
// from that scoped response avoids a duplicate query and global disk cache.
export default function HomeDailyDealsStrip({ products }) {
  const items = (products || []).filter(product => Number(product.discount) > 0).slice(0, 6);
  if (!items?.length) return null;

  return (
    <section aria-label="Deals du jour" className="order-[-26] rounded-[22px] border border-[#eeeff3] bg-white p-[14px_12px] shadow-none">
      <div className="mb-2 flex items-center justify-between px-0.5">
        <p className="flex items-center gap-1.5 text-[13px] font-black text-[#231f1b]">
          🔥 Deals du jour
        </p>
        <Link to="/top-deals" className="text-xs font-bold text-orange-800">Voir tout</Link>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
        {items.map((product) => (
          <Link
            key={product._id || product.id}
            to={buildProductPath(product)}
            className={items.length === 1
              ? "flex w-full items-center gap-2 overflow-hidden rounded-2xl border border-stone-100 bg-white active:scale-[0.98]"
              : "w-[148px] shrink-0 overflow-hidden rounded-2xl border border-stone-100 bg-white active:scale-[0.98]"}
          >
            <div className={items.length === 1 ? "relative h-24 w-24 shrink-0 overflow-hidden" : "relative aspect-square overflow-hidden"}>
              {product.images?.[0] ? (
                <img src={getProductCardImageUrl(product.images[0])} srcSet={getProductCardSrcSet(product.images[0])} sizes="148px" alt={product.title} loading="lazy" className="h-full w-full object-cover" />
              ) : null}
              <span className="absolute left-1.5 top-1.5 rounded-full bg-[#e85d00] px-1.5 py-0.5 text-[10px] font-black text-white">
                -{Math.round(product.discount)}%
              </span>
            </div>
            <div className="p-1.5">
              <p className="line-clamp-2 min-h-5 text-sm font-semibold leading-5 text-[#231f1b]">
                {product.title}
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm font-black text-orange-700">
                  {formatPriceWithStoredSettings(product.price)}
                </span>
                {Number(product.priceBeforeDiscount) > 0 ? (
                  <span className="text-xs text-neutral-500 line-through">
                    {formatPriceWithStoredSettings(product.priceBeforeDiscount)}
                  </span>
                ) : null}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
