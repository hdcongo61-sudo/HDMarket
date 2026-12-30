import React from 'react';
import { Link } from 'react-router-dom';
import { BuildingStorefrontIcon, ChevronRightIcon } from '@heroicons/react/24/outline';

// Reuse the existing country-aware conversion switch. Do not advertise an
// action while runtime configuration is unknown or for existing shop/staff users.
export function canShowShopConversionInvite(user, enabled) {
  return Boolean(user && user.role === 'user' && user.accountType === 'person' &&
    user.isActive !== false && !user.isBlocked && !user.isLocked &&
    (enabled === true || enabled === 1 || ['true', '1', 'yes', 'oui', 'on'].includes(String(enabled).trim().toLowerCase())));
}

export default function ShopConversionInvite({ user, enabled, language = 'fr', className = '', profile = false }) {
  if (!canShowShopConversionInvite(user, enabled)) return null;
  const french = !String(language || 'fr').toLowerCase().startsWith('en');
  return (
    <section data-testid="shop-conversion-invite" aria-label={french ? 'Devenir une boutique' : 'Become a shop'}
      className={`grid min-w-0 gap-3 rounded-2xl border border-[#efdbca] bg-[#fff8f1] p-3.5 text-[#28221e] dark:border-orange-900/60 dark:bg-neutral-900 dark:text-white ${profile ? "" : "sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"} ${className}`}>
      <div className="flex min-w-0 items-start gap-3 sm:items-center">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#fce7d4] text-[#b54708] dark:bg-orange-950 dark:text-orange-300">
          <BuildingStorefrontIcon className="h-6 w-6" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-[#b54708] dark:text-orange-300">{french ? 'Vendez sur HDMarket' : 'Sell on HDMarket'}</p>
          <h2 className="mt-0.5 text-base font-extrabold leading-snug">{french ? 'Votre boutique, aussi en ligne' : 'Bring your shop online'}</h2>
          <p className="mt-1 text-xs leading-relaxed text-stone-600 dark:text-neutral-300">
            {french ? 'Créez votre catalogue, partagez votre QR code et gérez vos commandes.' : 'Create your catalog, share your QR code and manage orders.'}
          </p>
        </div>
      </div>
      <Link to="/shop-conversion-request" className="inline-flex h-11 min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#c2410c] px-3 text-sm font-bold text-white transition hover:bg-[#a63509] focus-visible:ring-2 focus-visible:ring-orange-600 sm:px-4">
        {french ? 'Devenir une boutique' : 'Become a shop'}<ChevronRightIcon className="h-4 w-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
