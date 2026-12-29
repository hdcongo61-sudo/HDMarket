import React from 'react';
import { ArrowTrendingUpIcon } from '@heroicons/react/24/outline';
import { AnalyticsPanel, AnalyticsRankedTable } from './AnalyticsPresentation';

const classLabel = {
  high_potential: 'Haut potentiel',
  high_performer: 'Très performant',
  low_performer: 'Faible performance',
  stable: 'Stable'
};
const classStyle = {
  high_potential: 'bg-amber-50 text-amber-800',
  high_performer: 'bg-emerald-50 text-emerald-800',
  low_performer: 'bg-neutral-100 text-neutral-700',
  stable: 'bg-slate-100 text-slate-700'
};

export default function TopProductsAnalyticsTable({ products = [], formatCurrency }) {
  const columns = [
    { key: 'views', label: 'Vues', emphasis: true, render: item => item.views },
    { key: 'orders', label: 'Commandes', render: item => item.orders },
    { key: 'revenue', label: 'Revenu', render: item => formatCurrency(item.revenue || 0) },
    { key: 'conversion', label: 'Conversion', render: item => `${Number(item.conversionRate || 0).toFixed(2)}%` },
    { key: 'score', label: 'Score', render: item => Number(item.score || 0).toFixed(2) }
  ];
  return (
    <AnalyticsPanel title="Produits les plus vus" icon={ArrowTrendingUpIcon} subtitle="Classement par nombre de vues sur la période." data-testid="top-products-analytics">
      <AnalyticsRankedTable
        items={products.slice(0, 10)}
        columns={columns}
        title="Produits les plus vus"
        getKey={item => item.productId || item.title}
        getTitle={item => item.title}
        getImage={item => item.image}
        getBadge={item => <span className={`inline-block max-w-full rounded-md px-2 py-1 text-[11px] font-medium leading-tight ${classStyle[item.classification] || classStyle.stable}`}>{classLabel[item.classification] || classLabel.stable}</span>}
        empty="Aucun produit avec vue sur la période."
      />
    </AnalyticsPanel>
  );
}
