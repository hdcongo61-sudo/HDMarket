import React from 'react';

export default function CheckoutDeliveryFee({ fee, pending, waived, formatCurrency, t }) {
  const showSavings = waived && !pending && fee > 0;
  return (
    <div aria-live="polite" className="rounded-xl bg-white px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-[#6b6459]">{t('checkout.delivery', 'Livraison')}</span>
        <span className="flex flex-wrap items-baseline gap-2">
          {showSavings && (
            <s className="text-sm text-slate-500">
              <span className="sr-only">{t('checkout.standardFee', 'Tarif habituel')} </span>
              {formatCurrency(fee)}
            </s>
          )}
          <strong className={waived ? 'text-emerald-700' : 'text-slate-950'}>
            {pending && !waived ? t('checkout.feePending', 'À confirmer') : formatCurrency(waived ? 0 : fee)}
          </strong>
        </span>
      </div>
      {waived && (pending || showSavings) && (
        <p className="mt-1 text-sm font-semibold text-emerald-700">
          {t('checkout.waivedForFullPayment', 'Livraison offerte pour un paiement à 100 %.')}
        </p>
      )}
    </div>
  );
}
