import React from 'react';
import { BanknotesIcon, CubeIcon, CurrencyDollarIcon, ReceiptPercentIcon } from '@heroicons/react/24/outline';

function Card({ icon: Icon, label, value, subtitle, featured = false }) {
  return (
    <div className={`min-w-0 rounded-2xl border p-3 sm:p-4 ${featured ? 'border-[#f1d5bc] bg-[#fff6ed]' : 'border-[#e6e1da] bg-white'}`}>
      <div className="flex items-center gap-2">
        <Icon aria-hidden="true" className="size-4 shrink-0 text-[#ad4600]" />
        <p className="min-w-0 text-xs font-medium leading-tight text-[#6d665e]">{label}</p>
      </div>
      <p className="mt-2 break-words text-xl font-bold leading-tight tabular-nums text-[#231f1b] sm:text-2xl">{value}</p>
      {subtitle && <p className="mt-1 break-words text-xs leading-snug text-[#6d665e]">{subtitle}</p>}
    </div>
  );
}

export default function SellerAnalyticsKpiCards({ summary, installment, formatCurrency, formatNumber }) {
  const overdue = Number(installment?.overdueCount || 0);
  return (
    <div className="grid min-w-0 grid-cols-2 gap-2.5 lg:grid-cols-3" data-testid="seller-analytics-kpis">
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <Card icon={CurrencyDollarIcon} label="Revenu" value={formatCurrency(summary?.revenue || 0)} subtitle="Période sélectionnée" featured />
      </div>
      <Card icon={CubeIcon} label="Commandes" value={formatNumber(summary?.orders || 0)} subtitle={`${formatNumber(summary?.views || 0)} vues produit`} />
      <Card icon={ReceiptPercentIcon} label="Conversion" value={`${Number(summary?.conversionRate || 0).toFixed(2)}%`} subtitle="Commandes / vues" />
      <div className="col-span-2 min-w-0 rounded-2xl border border-[#e6e1da] bg-white p-3 sm:p-4 lg:col-span-3">
        <div className="flex items-center gap-2">
          <BanknotesIcon aria-hidden="true" className="size-4 text-[#ad4600]" />
          <p className="text-sm font-semibold text-[#231f1b]">Paiement en tranches</p>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3">
          <div className="min-w-0 border-r border-[#eee9e3] pr-2"><dt className="text-xs text-[#6d665e]">Montant encaissé</dt><dd className="mt-1 break-words text-lg font-bold tabular-nums text-[#166447]">{formatCurrency(installment?.amountPaidSoFar || 0)}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-[#6d665e]">Reste à encaisser</dt><dd className="mt-1 break-words text-lg font-bold tabular-nums text-[#231f1b]">{formatCurrency(installment?.remainingAmount || 0)}</dd></div>
        </dl>
        <p className="mt-3 text-xs text-[#6d665e]">{formatNumber(installment?.totalInstallmentOrders || 0)} commandes · <span className={overdue > 0 ? 'font-semibold text-red-700' : ''}>{formatNumber(overdue)} en retard</span></p>
      </div>
    </div>
  );
}
