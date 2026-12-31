import '../components/admin/adminToolsWorkspace.css';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BuildingStorefrontIcon, CubeIcon } from '@heroicons/react/24/outline';
import { AdminOpsShell, AdminOpsMetrics, AdminOpsTabs, AdminOpsPanel, AdminOpsRefresh, AdminOpsEmpty } from '../components/admin/AdminOperationsSurface';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { formatQuotationDate, getQuotationStatus, quotationBuyerName, quotationMoney, quotationShopName } from '../utils/quotationUtils';

const filters = [['ALL', 'Tous'], ['PENDING', 'En attente'], ['COUNTERED', 'Contre-offres'], ['ACCEPTED', 'Acceptés'], ['REJECTED', 'Refusés'], ['EXPIRED', 'Expirés'], ['ORDER_CREATED', 'Commandes']];

export default function AdminQuotations() {
  const [filter, setFilter] = useState('ALL');
  const requestVersion = useRef(0);
  const [view, setView] = useState('list');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true); setError('');
    try {
      const results = await Promise.allSettled([
        api.get('/quotations/admin', { params: filter === 'ALL' ? {} : { status: filter } }),
        api.get('/quotations/admin/analytics')
      ]);
      if (version !== requestVersion.current) return;
      if (results[0].status === 'fulfilled') setRows(Array.isArray(results[0].value.data?.items) ? results[0].value.data.items : []);
      else { setRows([]); setError('Impossible de charger les demandes.'); }
      if (results[1].status === 'fulfilled') setAnalytics(results[1].value.data || {});
      else setAnalytics(null);
    } finally { if (version === requestVersion.current) setLoading(false); }
  }, [filter]);
  useEffect(() => { load(); return () => {requestVersion.current += 1;}; }, [load]);
  const visible = rows.filter(q => [quotationBuyerName(q), quotationShopName(q), q._id].some(text => String(text || '').toLowerCase().includes(search.trim().toLowerCase())));
  const metrics = [
    {label: 'Demandes', value: analytics?.requests},
    {label: 'En attente', value: analytics ? analytics.byStatus?.PENDING || 0 : null, onClick: () => {setView('list');setFilter('PENDING');}, active: filter === 'PENDING'},
    {label: 'Conversion en commande', value: analytics ? `${Number(analytics.conversionRate || 0).toFixed(1)} %` : null},
    {label: 'Revenu prix à débattre', value: analytics ? quotationMoney(analytics.revenue || 0) : null}
  ];
  return <AdminOpsShell page="quotations" title="Prix à débattre" description="Suivez les négociations et les commandes générées." actions={<AdminOpsRefresh loading={loading} onClick={load}/>}>
    <AdminOpsMetrics items={metrics}/>
    <AdminOpsTabs label="Vue des négociations" items={[{value:'list',label:'Demandes'},{value:'analytics',label:'Performance'}]} value={view} onChange={setView}/>
    {view === 'analytics' ? <>
      {!loading && !analytics && <p role="alert" className="text-sm text-neutral-500">Statistiques indisponibles. Actualisez pour réessayer.</p>}
      <AdminOpsMetrics items={[{label:'Remise moyenne',value:analytics ? `${Number(analytics.averageDiscount || 0).toFixed(1)} %` : null}]}/>
    <section className="mt-4 grid gap-4 lg:grid-cols-2"><article className="rounded-3xl border border-[#e2dcd2] bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"><h2 className="font-black">Produits les plus négociés</h2><div className="mt-3 space-y-2">{(analytics?.topProducts || []).slice(0, 5).map((item, index) => <div className="flex items-center gap-3 rounded-xl bg-[#f8f5f0] p-2.5 dark:bg-neutral-950" key={item._id}><span className="grid h-8 w-8 place-items-center rounded-lg bg-white text-xs font-black dark:bg-neutral-900">{index + 1}</span><CubeIcon className="h-4 w-4 text-[#e85d00]" /><span className="min-w-0 flex-1 break-words text-sm font-semibold">{item.title || 'Produit supprimé'}</span><strong className="text-xs">{item.requests} prix à débattre</strong></div>)}</div></article><article className="rounded-3xl border border-[#e2dcd2] bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"><h2 className="font-black">Vendeurs les plus actifs</h2><div className="mt-3 space-y-2">{(analytics?.topSellers || []).slice(0, 5).map((item, index) => <div className="flex items-center gap-3 rounded-xl bg-[#f8f5f0] p-2.5 dark:bg-neutral-950" key={item._id}><span className="grid h-8 w-8 place-items-center rounded-lg bg-white text-xs font-black dark:bg-neutral-900">{index + 1}</span><BuildingStorefrontIcon className="h-4 w-4 text-[#e85d00]" /><span className="min-w-0 flex-1 break-words text-sm font-semibold">{item.name || 'Vendeur'}</span><strong className="text-xs">{item.orders}/{item.requests} commandes</strong></div>)}</div></article></section>
    </> : <AdminOpsPanel title="Demandes récentes" description="Les 300 dernières demandes au maximum, dans le filtre sélectionné."><AdminOpsTabs label="Statut des demandes" items={filters.map(([value,label]) => ({value,label,count:analytics ? value === 'ALL' ? analytics.requests : analytics.byStatus?.[value] || 0 : undefined}))} value={filter} onChange={setFilter}/><input className="mb-2 mt-3 min-h-[44px] w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900" aria-label="Rechercher une demande" placeholder="Acheteur, boutique ou référence" value={search} onChange={e => setSearch(e.target.value)}/><p className="text-xs text-neutral-500">{loading ? 'Chargement…' : `${visible.length} demande(s) affichée(s)`}</p>
    {error ? <p className="mt-4 rounded-2xl bg-red-50 p-3 text-sm font-bold text-red-700">{error}</p> : null}
    <section className="mt-4 overflow-hidden rounded-3xl border border-[#e2dcd2] bg-white dark:border-neutral-800 dark:bg-neutral-900">{loading ? <div className="h-64 animate-pulse bg-white dark:bg-neutral-900" /> : !visible.length ? <AdminOpsEmpty message="Aucun prix à débattre dans cette vue."/> : <div className="divide-y divide-[#eee8df] dark:divide-neutral-800">{visible.map((quotation) => { const status = getQuotationStatus(quotation.status); return <article key={quotation._id} className="grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-center"><div><p className="text-xs font-bold text-[#8a8378]">Acheteur</p><p className="font-black">{quotationBuyerName(quotation)}</p><p className="text-xs text-[#8a8378]">{formatQuotationDate(quotation.createdAt, true)}</p></div><div><p className="text-xs font-bold text-[#8a8378]">Boutique · {quotation.itemCount} produit{quotation.itemCount > 1 ? 's' : ''}</p><p className="font-black">{quotationShopName(quotation)}</p><p className="text-xs">{quotationMoney(quotation.originalSubtotal)} → <strong className="text-[#e85d00]">{quotation.quotedSubtotal ? quotationMoney(quotation.quotedSubtotal) : 'En attente'}</strong></p></div><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full border px-2.5 py-1 text-[11px] font-black ${status.className}`}>{status.label}</span>{quotation.order?._id ? <Link to={`/admin/orders?orderId=${quotation.order._id}`} className="admin-ops-button">Commande</Link> : null}</div></article>; })}</div>}</section>
  </AdminOpsPanel>}
  </AdminOpsShell>;
}
