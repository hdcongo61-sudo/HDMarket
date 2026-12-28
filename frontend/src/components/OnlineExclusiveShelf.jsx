import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRightIcon, SparklesIcon } from '@heroicons/react/24/outline';
import ProductCard from './ProductCard';
import { buildProductPath } from '../utils/links';

export default function OnlineExclusiveShelf({ products, className = '' }) {
  const exclusive = (Array.isArray(products) ? products : []).filter(product => product.onlineExclusive === true);
  if (!exclusive.length) return null;
  const desktopColumns = exclusive.length >= 6 ? 'lg:grid-cols-4 xl:grid-cols-6' : exclusive.length === 5 ? 'lg:grid-cols-4 xl:grid-cols-5' : exclusive.length === 4 ? 'lg:grid-cols-4' : '';
  return (
    <section aria-label="Exclusivités HDMarket" className={`min-w-0 rounded-[22px] border border-[#f3dfcd] bg-[#fff7ee] px-3 pb-3 pt-3.5 text-stone-950 sm:px-5 sm:pb-5 sm:pt-4 dark:border-[#503022] dark:bg-[#211810] dark:text-white ${className}`}>
      <div className="mb-3">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.09em] text-[#a7400b] dark:text-orange-300">
          <SparklesIcon className="h-3.5 w-3.5" aria-hidden="true" /> En ligne uniquement
        </span>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h2 className="min-w-0 text-[20px] font-black leading-tight tracking-[-0.035em] sm:text-2xl">Exclusivités HDMarket</h2>
          <Link to="/products?onlineExclusive=true" className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-[#efd0b7] bg-white/70 px-2.5 text-xs font-extrabold text-[#a7400b] transition hover:bg-white active:scale-95 sm:px-4 sm:text-sm dark:border-[#6b402c] dark:bg-neutral-900 dark:text-orange-300">
            Voir tout <ChevronRightIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
        </div>
        <p className="text-[12px] font-medium leading-4 text-[#766250] dark:text-stone-300 sm:text-sm">Prix affiché, sans code promo.</p>
      </div>
      <div aria-label="Offres exclusives" tabIndex={exclusive.length > 2 ? 0 : undefined}
        className={`grid grid-flow-col auto-cols-[calc((100%_-_0.5rem)/2)] items-stretch gap-2 overflow-x-auto overscroll-x-contain snap-x snap-mandatory pb-1 [scrollbar-width:thin] [scrollbar-color:#eac7aa_transparent] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-700 sm:grid-flow-row sm:auto-cols-auto sm:grid-cols-3 sm:gap-3 sm:overflow-visible ${desktopColumns}`}>
        {exclusive.map(product => (
          <div className="min-w-0 snap-start" key={product._id}>
            <ProductCard p={product} productLink={buildProductPath(product)} homeFeed commerceFeed exclusiveShelf />
          </div>
        ))}
      </div>
    </section>
  );
}
