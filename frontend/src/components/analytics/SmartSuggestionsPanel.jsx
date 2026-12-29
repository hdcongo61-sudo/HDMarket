import React from 'react';
import { LightBulbIcon } from '@heroicons/react/24/outline';
import { AnalyticsPanel, AnalyticsEmpty } from './AnalyticsPresentation';
const priorities = {
  high: { label: 'Prioritaire', style: 'bg-red-50 text-red-800' },
  medium: { label: 'À suivre', style: 'bg-amber-50 text-amber-800' },
  low: { label: 'Conseil', style: 'bg-[#f5f2ee] text-[#6d665e]' }
};
export default function SmartSuggestionsPanel({ suggestions = [] }) {
  return (
    <AnalyticsPanel title="Recommandations" icon={LightBulbIcon} subtitle="Pistes d’amélioration d’après les indicateurs disponibles.">
      {!suggestions.length ? <AnalyticsEmpty>Aucune recommandation particulière sur cette période.</AnalyticsEmpty> : (
        <ul className="divide-y divide-[#eee9e3]">
          {suggestions.slice(0, 8).map((item, index) => {
            const priority = priorities[item.priority] || priorities.medium;
            return (
              <li key={`${item.type}-${index}`} className="py-3 first:pt-0 last:pb-0">
                <span className={`inline-block rounded-md px-2 py-1 text-xs font-semibold ${priority.style}`}>{priority.label}</span>
                <p className="mt-2 break-words text-sm leading-relaxed text-[#231f1b]">{item.message}</p>
              </li>
            );
          })}
        </ul>
      )}
    </AnalyticsPanel>
  );
}
