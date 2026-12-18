import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';
import { buildProductPath } from '../utils/links';

const STORAGE_KEY = 'hdmarket:daily-deals-cache';

const readCache = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!parsed || Date.now() - Number(parsed.savedAt || 0) > 10 * 60 * 1000) return null;
    return Array.isArray(parsed.items) ? parsed.items : null;
  } catch {
    return null;
  }
};

export default function DailyDealsStrip() {
  const [items, setItems] = useState(readCache);


  useEffect(() => {
    let active = true;
    api
      .get('/products/public', { params: { sort: 'discount', limit: 6 } })
      .then(({ data }) => {
        if (!active) return;
        const fetched = Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : [];
        const deals = fetched.filter((product) => Number(product.discount) > 0).slice(0, 6);
        // Clear cached offers when the server returns no discounts.
        setItems(deals);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ items: deals, savedAt: Date.now() }));
        } catch {
          /* ignore */
        }
      })
      .catch(() => {
        /* strip is decorative — silent fail */
      });
    return () => {
      active = false;
    };
  }, []);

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
                <img src={product.images[0]} alt={product.title} loading="lazy" className="h-full w-full object-cover" />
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
