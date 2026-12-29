import React from 'react';
import { ArrowDownRightIcon, ArrowUpRightIcon, CalendarDaysIcon } from '@heroicons/react/24/outline';
import { AnalyticsPanel } from './AnalyticsPresentation';

const DeltaChip = ({ value }) => {
  const delta = Number(value || 0);
  const positive = delta > 0;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold tabular-nums ${positive ? 'bg-emerald-50 text-emerald-800' : delta < 0 ? 'bg-red-50 text-red-800' : 'bg-[#f5f2ee] text-[#6d665e]'}`}>
      {positive ? <ArrowUpRightIcon aria-hidden="true" className="size-3.5" /> : delta < 0 ? <ArrowDownRightIcon aria-hidden="true" className="size-3.5" /> : null}
      {positive ? '+' : ''}{delta.toFixed(2)}%
    </span>
  );
};

const Row = ({ label, current, previous, delta, formatter }) => (
  <div className="border-b border-[#eee9e3] pb-3 last:border-0 last:pb-0">
    <div className="mb-2 flex items-center justify-between gap-2">
      <p className="text-sm font-semibold text-[#231f1b]">{label}</p>
      <DeltaChip value={delta} />
    </div>
    <dl className="grid grid-cols-2 gap-3 text-xs">
      <div className="min-w-0"><dt className="text-[#6d665e]">Période actuelle</dt><dd className="mt-1 break-words font-semibold tabular-nums text-[#231f1b]">{formatter(current)}</dd></div>
      <div className="min-w-0"><dt className="text-[#6d665e]">Précédente</dt><dd className="mt-1 break-words tabular-nums text-[#6d665e]">{formatter(previous)}</dd></div>
    </dl>
  </div>
);
export default function PeriodComparisonIndicator({ comparison, formatCurrency, formatNumber }) {
  return (
    <AnalyticsPanel title="Comparaison des périodes" icon={CalendarDaysIcon} subtitle="Évolution par rapport à la période précédente.">
      <div className="space-y-3">
        <Row label="Revenu" current={comparison?.revenue?.current || 0} previous={comparison?.revenue?.previous || 0} delta={comparison?.revenue?.deltaPercent || 0} formatter={formatCurrency} />
        <Row label="Conversion" current={comparison?.conversionRate?.current || 0} previous={comparison?.conversionRate?.previous || 0} delta={comparison?.conversionRate?.deltaPercent || 0} formatter={value => `${Number(value || 0).toFixed(2)}%`} />
        <Row label="Commandes" current={comparison?.orders?.current || 0} previous={comparison?.orders?.previous || 0} delta={comparison?.orders?.deltaPercent || 0} formatter={formatNumber} />
      </div>
    </AnalyticsPanel>
  );
}
