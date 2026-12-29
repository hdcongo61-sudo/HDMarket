import React, { useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftIcon, ArrowPathIcon, ArrowTrendingUpIcon, ChartBarIcon, CubeIcon,
  CurrencyDollarIcon, EyeIcon, ShoppingCartIcon, UsersIcon, MapPinIcon, ClockIcon, CalendarDaysIcon
} from '@heroicons/react/24/outline';
import { AiReportPanel } from '../components/commerce-ai/AiPanel';
import { AnalyticsPanel, AnalyticsEmpty, AnalyticsRankedTable } from '../components/analytics/AnalyticsPresentation';
import useSellerResource from '../components/seller/useSellerResource';
import AuthContext from '../context/AuthContext';
import { useAppSettings } from '../context/AppSettingsContext';
import api from '../services/api';

const TABS = [
  { key: 'overview', label: 'Synthèse', icon: ChartBarIcon },
  { key: 'products', label: 'Produits', icon: CubeIcon },
  { key: 'customers', label: 'Clients', icon: UsersIcon }
];

const StatCard = ({ label, value, change, icon: Icon, featured = false }) => {
  const delta = Number(change);
  return (
    <div className={`min-w-0 rounded-2xl border p-3 sm:p-4 ${featured ? 'col-span-2 border-[#f1d5bc] bg-[#fff6ed] lg:col-span-1' : 'border-[#e6e1da] bg-white'}`}>
      <div className="flex min-w-0 items-start gap-2">
        <Icon aria-hidden="true" className="size-4 shrink-0 text-[#ad4600]" />
        <span className="min-w-0 break-words text-xs font-medium leading-tight text-[#6d665e]">{label}</span>
      </div>
      <p className="mt-2 break-words text-xl font-bold leading-tight text-[#231f1b] tabular-nums sm:text-2xl">{value}</p>
      {change != null && Number.isFinite(delta) && (
        <p className={`mt-2 text-xs font-semibold tabular-nums ${delta > 0 ? 'text-emerald-800' : delta < 0 ? 'text-red-800' : 'text-[#6d665e]'}`}>
          {delta > 0 ? '+' : ''}{delta}% <span className="font-normal text-[#6d665e]">vs période précédente</span>
        </p>
      )}
    </div>
  );
};

function HorizontalBreakdown({ rows, labelKey, valueKey, empty }) {
  const max = Math.max(1, ...rows.map(row => Number(row[valueKey]) || 0));
  if (!rows.length) return <AnalyticsEmpty>{empty}</AnalyticsEmpty>;
  return (
    <ul className="space-y-3">
      {rows.map(row => (
        <li key={row[labelKey]} className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 break-words font-medium text-[#4d4842]">{row[labelKey]}</span>
            <span className="font-bold tabular-nums">{row[valueKey]}</span>
          </div>
          <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[#f1ece5]"><div className="h-full rounded-full bg-[#e85d00]" style={{ width: `${Math.max(0, Math.min(100, Number(row[valueKey]) / max * 100))}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

function SalesChart({ days, formatPrice }) {
  if (!days.length || !days.some(day => day.revenue > 0 || day.orders > 0)) return <AnalyticsEmpty>Aucune vente sur les 14 derniers jours.</AnalyticsEmpty>;
  const max = Math.max(1, ...days.map(day => Number(day.revenue) || 0));
  const total = days.reduce((sum, day) => sum + Number(day.revenue || 0), 0);
  return (
    <div>
      <p className="text-xs text-[#6d665e]">Revenu sur les 14 derniers jours</p>
      <p className="mt-1 break-words text-2xl font-bold tabular-nums">{formatPrice(total)}</p>
      <div className="mt-4 flex h-28 items-end gap-1 border-b border-[#e6e1da]" aria-hidden="true">
        {days.map(day => <div className="flex h-full min-w-0 flex-1 items-end rounded-t bg-[#f8f6f3]" key={day.date}><div className="w-full rounded-t bg-[#e85d00]" style={{ height: `${Math.max(0, Math.min(100, day.revenue / max * 100))}%` }} /></div>)}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex justify-between text-xs text-[#6d665e]"><span>{days[0].date.slice(5).split('-').reverse().join('/')}</span><span>{days.at(-1).date.slice(5).split('-').reverse().join('/')}</span></div>
      <details className="mt-3 rounded-xl border border-[#eee9e3]">
        <summary className="cursor-pointer px-3 py-3 text-sm font-semibold text-[#ad4600]">Voir le détail par jour</summary>
        <ul className="divide-y divide-[#eee9e3] px-3">
          {days.map(day => <li key={day.date} className="flex flex-wrap justify-between gap-2 py-2 text-xs"><span>{day.date.slice(5).split('-').reverse().join('/')} · {day.orders} cmd</span><span className="font-semibold tabular-nums">{formatPrice(day.revenue)}</span></li>)}
        </ul>
      </details>
    </div>
  );
}

export default function SellerAnalyticsV2() {
  const { user } = useContext(AuthContext);
  const { formatPrice, t } = useAppSettings();
  const [tab, setTab] = useState('overview');
  const [assistantState, setAssistantState] = useState(null);
  const isShop = user?.accountType === 'shop';
  const userId = user?._id || user?.id;
  // Do not show the previous account's shop data while checking a new assistant.
  const assistantShop = assistantState?.userId === userId ? assistantState.shop : null;
  const isAssistant = Boolean(assistantShop?._id);
  const canView = isShop || isAssistant;
  const checkingAssistant = Boolean(userId && !isShop && assistantState?.userId !== userId);

  useEffect(() => {
    if (!userId || isShop) return;
    const controller = new AbortController();
    api.get('/shops/me/assistant-shop', { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const shop = data?.data?.shop;
        setAssistantState({ userId, shop: shop ? { _id: shop._id, shopName: shop.shopName || shop.name } : null });
      })
      .catch(() => { if (!controller.signal.aborted) setAssistantState({ userId, shop: null }); });
    return () => controller.abort();
  }, [userId, isShop]);

  // Reuse seller-workspace scoped, stale-while-revalidate resources. Load the
  // selected section independently rather than blocking on the other tabs.
  const overview = useSellerResource('/seller-analytics-v2/overview', { enabled: canView && tab === 'overview' });
  const products = useSellerResource('/seller-analytics-v2/products', { enabled: canView && tab === 'products' });
  const customers = useSellerResource('/seller-analytics-v2/customers', { enabled: canView && tab === 'customers' });
  const current = { overview, products, customers }[tab];
  const payload = current.data;
  const valid = tab === 'overview'
    ? Boolean(payload?.revenue && payload?.orders && payload?.views && payload?.conversion)
    : tab === 'products' ? Array.isArray(payload?.items)
      : payload?.totalCustomers != null && payload?.totalOrders != null;
  const data = valid ? payload : null;
  const productColumns = [
    { key: 'price', label: 'Prix', render: p => formatPrice(p.price) },
    { key: 'sales', label: 'Ventes', render: p => p.salesCount },
    { key: 'views', label: 'Vues', render: p => p.views, emphasis: true },
    { key: 'conversion', label: 'Cmd/vues (30 j)', render: p => p.conversionRate == null ? '—' : `${p.conversionRate}%` },
    { key: 'revenue', label: 'Revenu 30 j', render: p => formatPrice(p.revenue30), emphasis: true }
  ];

  return (
    <div className="mx-auto min-w-0 max-w-6xl px-3 pb-6 pt-4 text-[#231f1b] sm:px-6 sm:pt-6 dark:text-neutral-100">
      <header className="mb-4 flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link to="/seller/growth" aria-label="Retour à Croissance" className="grid size-11 shrink-0 place-items-center rounded-full border border-[#e6e1da] bg-white text-[#6d665e]"><ArrowLeftIcon className="size-5" /></Link>
          <div className="min-w-0">
            <h1 className="break-words text-xl font-bold leading-tight sm:text-2xl">{t('analytics.title', 'Statistiques')}</h1>
            <p className="truncate text-xs text-[#6d665e] dark:text-neutral-300">{isAssistant ? assistantShop?.shopName : user?.shopName || user?.name}{isAssistant ? ' · Assistant' : ''}</p>
          </div>
        </div>
        {canView && <button type="button" disabled={current.refreshing} aria-label="Actualiser les statistiques" onClick={() => current.refresh()} className="grid size-11 shrink-0 place-items-center rounded-full border border-[#e6e1da] bg-white text-[#6d665e] disabled:opacity-50"><ArrowPathIcon className={`size-5 ${current.refreshing ? 'animate-spin motion-reduce:animate-none' : ''}`} /></button>}
      </header>
      {checkingAssistant ? <p role="status" className="text-sm text-[#6d665e]">Vérification de l’accès…</p> : !canView ? <AnalyticsEmpty>Réservé aux boutiques et assistants.</AnalyticsEmpty> : (
        <>
          {isAssistant && <p className="mb-3 rounded-xl border border-[#e6e1da] bg-white p-3 text-xs leading-relaxed">Vue boutique : <strong>{assistantShop.shopName}</strong>. <Link to="/stats" className="font-semibold text-[#ad4600] underline">Mes statistiques personnelles</Link></p>}
          <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl border border-[#e6e1da] bg-[#f2eee9] p-1" role="group" aria-label="Sections statistiques">
            {TABS.map(({ key, label, icon: Icon }) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)} className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs font-semibold sm:flex-row sm:gap-2 ${tab === key ? 'bg-white text-[#ad4600] shadow-sm' : 'text-[#6d665e]'}`}><Icon aria-hidden="true" className="size-4 shrink-0" />{label}</button>)}
          </div>
          {current.error && <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><span>{data ? 'Dernières données disponibles. Actualisation impossible.' : current.errorObject?.response?.data?.message || 'Impossible de charger les statistiques.'}</span><button onClick={() => current.refresh()} className="min-h-10 font-semibold underline">Réessayer</button></div>}
          {!current.loading && !current.error && !data && <AnalyticsEmpty>Statistiques indisponibles. Actualisez pour réessayer.</AnalyticsEmpty>}
          {current.loading && !data && !current.error ? (
            <div role="status" aria-label="Chargement des statistiques" className="grid grid-cols-2 gap-3 motion-safe:animate-pulse">
              {[1,2,3,4].map(i => <div key={i} className="h-24 rounded-2xl bg-[#e9e3db]" />)}
              <div className="col-span-2 h-48 rounded-2xl bg-[#e9e3db]" />
            </div>
          ) : null}
          {tab === 'overview' && data && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-bold">30 derniers jours</h2><span className="text-xs text-[#6d665e] dark:text-neutral-300">Statistiques de vente</span></div>
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <StatCard featured label="Revenu" value={formatPrice(data.revenue.current)} change={data.revenue.change} icon={CurrencyDollarIcon} />
                <StatCard label="Commandes" value={data.orders.current} change={data.orders.change} icon={ShoppingCartIcon} />
                <StatCard label="Vues mesurées" value={data.views.current ?? '—'} change={data.views.change} icon={EyeIcon} />
                <StatCard label="Commandes / vues" value={data.conversion.current == null ? '—' : `${data.conversion.current}%`} icon={ArrowTrendingUpIcon} />
              </div>
              <AnalyticsPanel title="Évolution des ventes" icon={ArrowTrendingUpIcon}><SalesChart days={data.dailySales || []} formatPrice={formatPrice} /></AnalyticsPanel>
              <details className="rounded-xl border border-[#e6e1da] bg-white px-3 py-2 text-xs leading-relaxed text-[#6d665e]">
                <summary className="min-h-10 cursor-pointer py-2 font-semibold text-[#4d4842]">Comment les indicateurs sont-ils calculés ?</summary>
                Commandes avec paiement confirmé (acompte ou intégralité), hors annulations. Revenus : valeur des articles après remises, hors livraison. Le ratio commandes/vues utilise la même période de mesure ; ce n’est pas un taux par visiteur unique.
              </details>
              {data.measurement?.partial && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">Historique des vues incomplet{data.measurement.since ? ` : mesure depuis le ${new Date(data.measurement.since).toLocaleDateString('fr-FR')}` : ' : en attente des premières vues'}.</p>}
              {!isAssistant && <AiReportPanel />}
            </div>
          )}
          {tab === 'products' && data && (
            <AnalyticsPanel title="Performance des annonces" icon={CubeIcon} subtitle={`${data.total} produits analysés · 20 premiers affichés`}>
              <AnalyticsRankedTable items={(data.items || []).slice(0,20)} columns={productColumns} title="Performance des annonces" rank={false} getKey={p => p._id} getTitle={p => p.title} empty="Aucun produit à analyser." />
            </AnalyticsPanel>
          )}
          {tab === 'customers' && data && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <StatCard label="Clients uniques" value={data.totalCustomers} icon={UsersIcon} />
                <StatCard label="Clients fidèles" value={`${data.repeatCustomers} (${data.repeatRate}%)`} icon={ArrowTrendingUpIcon} />
                <StatCard label="Panier moyen" value={formatPrice(data.aov)} icon={ShoppingCartIcon} />
                <StatCard label="Total commandes" value={data.totalOrders} icon={CubeIcon} />
              </div>
              <div className="grid min-w-0 gap-4 lg:grid-cols-2">
                <AnalyticsPanel title="Villes des acheteurs" icon={MapPinIcon}><HorizontalBreakdown rows={data.topCities || []} labelKey="name" valueKey="count" empty="Aucune ville enregistrée." /></AnalyticsPanel>
                <AnalyticsPanel title="Jours d’achat" icon={CalendarDaysIcon}><HorizontalBreakdown rows={data.peakDays || []} labelKey="day" valueKey="count" empty="Aucune commande enregistrée." /></AnalyticsPanel>
                <AnalyticsPanel title="Heures d’achat" icon={ClockIcon} subtitle="Heures indiquées en UTC." className="lg:col-span-2"><HorizontalBreakdown rows={data.peakHours || []} labelKey="hour" valueKey="count" empty="Aucune commande enregistrée." /></AnalyticsPanel>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
