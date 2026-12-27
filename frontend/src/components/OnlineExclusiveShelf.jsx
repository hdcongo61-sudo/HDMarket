import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRightIcon, SparklesIcon } from '@heroicons/react/24/outline';
import ProductCard from './ProductCard';
import { buildProductPath } from '../utils/links';

export default function OnlineExclusiveShelf({ products, className = '' }) {
  const exclusive = (Array.isArray(products) ? products : []).filter(product => product.onlineExclusive === true);
  if (!exclusive.length) return null;
  return (
    <section aria-label="Exclusivités HDMarket" className={`rounded-2xl border border-orange-100 bg-white p-3 sm:p-5 dark:border-orange-950 dark:bg-neutral-950 ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-orange-700 dark:text-orange-300">
            <SparklesIcon className="h-4 w-4" aria-hidden="true" /> En ligne uniquement
          </p>
          <h2 className="mt-0.5 text-lg font-black leading-tight sm:text-2xl">Exclusivités HDMarket</h2>
          <p className="mt-1 text-xs text-stone-600 dark:text-stone-300">Prix affiché, sans code promo.</p>
        </div>
        <Link to="/products?onlineExclusive=true" className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-bold text-orange-700 dark:text-orange-300">
          Voir tout <ChevronRightIcon className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
      <div className="flex snap-x gap-2 overflow-x-auto pb-1 [scrollbar-width:thin] sm:grid sm:grid-cols-3 sm:gap-3 xl:grid-cols-6">
        {exclusive.map(product => (
          <div className="w-[166px] shrink-0 snap-start sm:w-auto" key={product._id}>
            <ProductCard p={product} productLink={buildProductPath(product)} homeFeed />
          </div>
        ))}
      </div>
    </section>
  );
}
