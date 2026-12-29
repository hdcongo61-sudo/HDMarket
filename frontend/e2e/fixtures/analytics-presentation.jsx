import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import TopProductsAnalyticsTable from '../../src/components/analytics/TopProductsAnalyticsTable';
import SellerAnalyticsKpiCards from '../../src/components/analytics/SellerAnalyticsKpiCards';
import RevenueByCityChart from '../../src/components/analytics/RevenueByCityChart';
import PeriodComparisonIndicator from '../../src/components/analytics/PeriodComparisonIndicator';
import SmartSuggestionsPanel from '../../src/components/analytics/SmartSuggestionsPanel';

const formatNumber = n => Number(n).toLocaleString('fr-FR');
const formatCurrency = n => `${formatNumber(n)} FCFA`;
const products = [
  {productId:'1',title:'Living beige dorée',views:18,orders:0,revenue:0,conversionRate:0,score:1.8,classification:'stable'},
  {productId:'2',title:'Commode de luxe 1,40 m avec miroir LED',views:15,orders:0,revenue:0,conversionRate:0,score:1.5,classification:'stable'},
  {productId:'3',title:'Tapis de salon grand format – Collection Prestige 200 × 290 cm',views:13,orders:0,revenue:0,conversionRate:0,score:1.3,classification:'stable'},
  {productId:'4',title:'Bibliothèque ' + 'TrèsLongSansEspaces'.repeat(5),views:8,orders:2,revenue:1987654321,conversionRate:25,score:99,classification:'high_performer'}
];
function Fixture(){
  return <main className="mx-auto max-w-6xl space-y-4 p-3 text-[#231f1b]">
    <h1 className="text-2xl font-bold">Analyse des ventes</h1>
    <SellerAnalyticsKpiCards summary={{revenue:1234567890,orders:24,views:194,conversionRate:12.37}} installment={{amountPaidSoFar:157890000,remainingAmount:150000,overdueCount:2,totalInstallmentOrders:8}} formatCurrency={formatCurrency} formatNumber={formatNumber}/>
    <RevenueByCityChart data={[]} formatCurrency={formatCurrency} formatNumber={formatNumber}/>
    <TopProductsAnalyticsTable products={products} formatCurrency={formatCurrency}/>
    <div className="grid gap-4 sm:grid-cols-2">
      <RevenueByCityChart data={[{city:'Brazzaville',revenue:1234567890,orders:17},{city:'Pointe-Noire',revenue:0,orders:0}]} formatCurrency={formatCurrency} formatNumber={formatNumber}/>
      <PeriodComparisonIndicator comparison={{revenue:{current:1234567890,previous:999999999,deltaPercent:23.46},orders:{current:5,previous:8,deltaPercent:-37.5}}} formatCurrency={formatCurrency} formatNumber={formatNumber}/>
    </div>
    <SmartSuggestionsPanel suggestions={[{type:'test',priority:'high',message:'Vérifiez les annonces les plus consultées.'}]}/>
  </main>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
