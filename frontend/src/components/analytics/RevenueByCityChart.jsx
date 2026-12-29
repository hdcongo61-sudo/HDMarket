import React from 'react';
import { MapPinIcon } from '@heroicons/react/24/outline';
import { AnalyticsPanel, AnalyticsEmpty } from './AnalyticsPresentation';

export default function RevenueByCityChart({ data = [], formatCurrency, formatNumber }) {
  const maxRevenue = Math.max(1, ...data.map(item => Number(item?.revenue || 0)));
  return (
    <AnalyticsPanel title="Revenu par ville" icon={MapPinIcon}>
      {!data.length ? <AnalyticsEmpty>Aucune vente sur la période.</AnalyticsEmpty> : (
        <ul className="space-y-4">
          {data.slice(0, 8).map(item => {
            const revenue = Number(item?.revenue || 0);
            const width = Math.max(0, Math.min(100, revenue / maxRevenue * 100));
            return (
              <li key={`${item.city}-${item.orders}`} className="space-y-2">
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="min-w-0 break-words text-sm font-semibold text-[#231f1b]">{item.city || 'Non précisée'}</span>
                  <span className="min-w-0 break-words text-sm font-bold tabular-nums text-[#231f1b]">{formatCurrency(revenue)}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#f1ece5]" aria-hidden="true"><div className="h-full rounded-full bg-[#e85d00]" style={{ width: `${width}%` }} /></div>
                <p className="text-xs text-[#6d665e]">{formatNumber(item.orders || 0)} commandes</p>
              </li>
            );
          })}
        </ul>
      )}
    </AnalyticsPanel>
  );
}
