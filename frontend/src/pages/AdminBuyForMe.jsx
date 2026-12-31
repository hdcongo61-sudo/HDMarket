import {useSearchParams} from 'react-router-dom';
import { AdminOpsShell, AdminOpsMetrics, AdminOpsPriority, AdminOpsTabs, AdminOpsRefresh, AdminOpsEmpty } from '../components/admin/AdminOperationsSurface';
import '../components/admin/adminLogistics.css';
import RoutePageSkeleton from '../components/RoutePageSkeleton';
import React, { useEffect, useState } from 'react';
import { AdjustmentsHorizontalIcon, ArrowPathIcon, ChartBarIcon, CheckIcon, ShoppingBagIcon, XCircleIcon } from '@heroicons/react/24/outline';
import api, { getApiErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { formatPriceWithStoredSettings as formatCurrency } from '../utils/priceFormatter';
import { emitSettingsRefresh } from '../utils/settingsRefresh';
import { shoppingTransferStatus } from '../components/ShoppingFinancialStatus';
import ShoppingPrivateImage from '../components/ShoppingPrivateImage';

const FIELDS = [
  ['serviceCommissionPercent', 'Commission service (%)'],
  ['minimumCommission', 'Commission minimum (FCFA)'],
  ['maximumCommission', 'Commission maximum (FCFA, 0 = sans plafond)'],
  ['cashAdvanceFee', 'Frais d’avance / retrait (FCFA)'],
  ['minimumBudget', 'Valeur estimée minimale (FCFA)'],
  ['maximumBudget', 'Valeur estimée maximale (FCFA)']
];

export default function AdminBuyForMe() {
  const { showToast } = useToast();
  const [params,setParams]=useSearchParams();
  const orderId=/^[a-f0-9]{24}$/i.test(params.get('orderId')||'')?params.get('orderId'):'';
  const [section, setSection] = useState('orders');
  const [form, setForm] = useState({});
  const [stats, setStats] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [disputes, setDisputes] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [decisions, setDecisions] = useState({});
  const [actionBusy, setActionBusy] = useState(false);
  const act = async work => { setActionBusy(true); try { await work(); await load(); } catch (error) { showToast(getApiErrorMessage(error, 'Action impossible.'), { variant: 'error' }); } finally { setActionBusy(false); } };
  const resolve = (id, status) => act(() => api.patch(`/buy-for-me/admin/disputes/${id}`, { status, resolution: decisions[id] || '' }));

  const load = async () => {
    setLoading(true);
    setLoadFailed(false);
    setConfigLoaded(false);
    const results = await Promise.allSettled([
      api.get('/buy-for-me/admin/config'),
      api.get('/buy-for-me/admin/stats'),
      api.get('/buy-for-me/admin/orders', {skipCache:true,params:{limit:30,orderId:orderId||undefined}}),
      api.get('/buy-for-me/admin/disputes'),
      api.get('/buy-for-me/admin/transfers')
    ]);
    const [configResult, statsResult, ordersResult, disputeResult, transferResult] = results;
    if(configResult.status==='fulfilled'){setForm(configResult.value.data||{});setConfigLoaded(true)}
    if(statsResult.status==='fulfilled')setStats(statsResult.value.data||null);
    if(ordersResult.status==='fulfilled')setOrders(Array.isArray(ordersResult.value.data?.items)?ordersResult.value.data.items:[]);
    if(disputeResult.status==='fulfilled')setDisputes(disputeResult.value.data?.items||[]);
    if(transferResult.status==='fulfilled')setTransfers(transferResult.value.data?.items||[]);
    if(results.some(result=>result.status==='rejected'))setLoadFailed(true);
    setLoading(false);
  };
  // Initial admin data load.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [orderId]);
  const save = async () => { setSaving(true); try { const { data } = await api.patch('/buy-for-me/admin/config', { ...form, serviceCommissionPercent: Number(form.serviceCommissionPercent), minimumCommission: Number(form.minimumCommission), maximumCommission: Number(form.maximumCommission), cashAdvanceFee: Number(form.cashAdvanceFee), minimumBudget: Number(form.minimumBudget), maximumBudget: Number(form.maximumBudget) }); setForm(data); emitSettingsRefresh(); showToast('Configuration enregistrée.', { variant: 'success' }); } catch (error) { showToast(getApiErrorMessage(error, 'Configuration invalide.'), { variant: 'error' }); } finally { setSaving(false); } };
  const cancel = async (id) => { const reason = window.prompt('Annulation avec remboursement intégral du paiement. Vérifiez les achats déjà effectués avec le livreur. Motif obligatoire :'); if (!reason?.trim()) return; try { await api.post(`/buy-for-me/admin/orders/${id}/cancel`, { reason }); showToast('Demande annulée, remboursement demandé.', { variant: 'success' }); load(); } catch (error) { showToast(getApiErrorMessage(error, 'Annulation impossible.'), { variant: 'error' }); } };

  if (loading) return <RoutePageSkeleton />;
  const openDisputes = disputes.filter(item=>['OPEN','IN_REVIEW'].includes(item.status));
  const unconfirmedTransfers = transfers.filter(item=>item.status!=='COMPLETED');
  return <AdminOpsShell page="buy-for-me" className="admin-logistics" title="Acheter Pour Moi" description="Suivi des courses d’achat, litiges, remboursements et règles tarifaires." actions={<AdminOpsRefresh onClick={load} loading={loading}/>}>
    <AdminOpsMetrics items={[
      {label:'Demandes',value:stats?.totalOrders},
      {label:'Revenus HDMarket',value:stats?formatCurrency(stats.revenue):'—'},
      {label:'Litiges actifs',value:loadFailed?'—':openDisputes.length,detail:'Dans les dossiers chargés',tone:'amber',onClick:()=>setSection('disputes'),active:section==='disputes'},
      {label:'Transferts non confirmés',value:loadFailed?'—':unconfirmedTransfers.length,detail:'Dans les transferts chargés',tone:'amber',onClick:()=>setSection('transfers'),active:section==='transfers'}
    ]}/>
    {loadFailed && <AdminOpsPriority title="Certaines données sont indisponibles" description="Actualisez les informations avant de prendre une décision." action="Réessayer" onClick={load}/> }
    {openDisputes.length>0 && <AdminOpsPriority title="Litiges en attente de décision" description="Examiner les preuves et les achats avant une annulation ou un remboursement." action="Examiner" onClick={()=>setSection('disputes')}/>}
    <AdminOpsTabs label="Sections Acheter Pour Moi" value={section} onChange={setSection} items={[{value:'orders',label:'Demandes'},{value:'disputes',label:'Litiges'},{value:'transfers',label:'Transferts'},{value:'config',label:'Tarification'},{value:'stats',label:'Indicateurs'}]}/>
    {section==='disputes' && <section className="rounded-2xl border border-orange-100 bg-white p-5"><h2 className="text-lg font-black">Litiges à examiner</h2><p className="mt-1 text-xs text-gray-500">Clôturer permet de reprendre la mission. Pour rembourser intégralement, utilisez l’annulation de la demande après examen des achats avec le livreur.</p><div className="mt-3 space-y-3">{disputes.filter(item => ['OPEN', 'IN_REVIEW'].includes(item.status)).map(dispute => <article key={dispute._id} className="rounded-xl border p-3"><p className="text-sm font-bold">{dispute.customerId?.name || 'Client'} · #{String(dispute.orderId?._id || dispute.orderId).slice(-6)}</p><p className="mt-1 text-sm">{dispute.reason}</p><label className="mt-2 block text-xs">Décision expliquée au client<textarea className="mt-1 w-full rounded-lg border p-2" value={decisions[dispute._id] || ''} onChange={event => setDecisions(previous => ({ ...previous, [dispute._id]: event.target.value }))} /></label><div className="mt-2 flex flex-wrap gap-2">{[['IN_REVIEW', 'Prendre en charge'], ['RESOLVED', 'Résolu — reprendre'], ['REJECTED', 'Clôturer — reprendre']].map(([status, label]) => <button key={status} disabled={loadFailed || actionBusy || (status !== 'IN_REVIEW' && !decisions[dispute._id]?.trim())} onClick={() => resolve(dispute._id, status)} className="min-h-10 rounded-lg border px-3 text-xs font-bold disabled:opacity-40">{label}</button>)}<button disabled={loadFailed || actionBusy} onClick={() => cancel(dispute.orderId?._id || dispute.orderId)} className="min-h-10 rounded-lg border border-red-200 px-3 text-xs font-bold text-red-700">Annuler et rembourser</button></div></article>)}</div>{!disputes.some(item => ['OPEN', 'IN_REVIEW'].includes(item.status)) ? <p className="mt-3 text-sm text-gray-500">Aucun litige ouvert.</p> : null}</section>}
    {section==='transfers' && <section className="rounded-2xl border border-orange-100 bg-white p-5"><h2 className="text-lg font-black">Remboursements et versements</h2><p className="mt-1 text-xs text-gray-500">Un transfert est confirmé uniquement après confirmation de PawaPay.</p>{transfers.map(transfer => <div key={transfer._id} className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border p-3"><div className="flex-1 text-xs"><p className="font-bold">{transfer.type === 'REFUND' ? 'Remboursement client' : 'Versement livreur (achats et gains)'} · #{String(transfer.orderId).slice(-6)}</p><p>{formatCurrency(transfer.amount)} · {shoppingTransferStatus(transfer.status)}</p>{transfer.failureReason ? <p className="mt-1 text-orange-800">{transfer.failureReason}</p> : null}</div>{transfer.status !== 'COMPLETED' ? <button disabled={loadFailed || actionBusy} onClick={() => act(() => api.post(`/buy-for-me/admin/transfers/${transfer._id}/retry`))} className="min-h-10 rounded-lg border px-3 text-xs font-bold">Vérifier / relancer</button> : null}</div>)}</section>}
    {section==='stats' && <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['Demandes', stats?.totalOrders || 0], ['Revenus HDMarket', formatCurrency(stats?.revenue || 0)], ['Panier moyen', formatCurrency(stats?.averageBasket || 0)], ['Remboursements', formatCurrency(stats?.refundTotal || 0)]].map(([label, value]) => <div key={label} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm"><p className="text-xs font-bold text-gray-500">{label}</p><p className="mt-2 text-xl font-black text-gray-900">{value}</p></div>)}</section>}
    {section==='config' && !configLoaded && <AdminOpsEmpty message="Configuration indisponible" action="Réessayer" onAction={load}/>}
    {section==='config' && configLoaded && <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm"><div className="flex items-center gap-2"><AdjustmentsHorizontalIcon className="text-[#e85d00] h-[18px] w-[18px]" /><h2 className="text-lg font-black text-gray-900">Règles tarifaires</h2></div><label className="mt-4 flex items-center gap-3 rounded-xl bg-gray-50 p-3 text-sm font-bold text-gray-800"><input type="checkbox" checked={Boolean(form.enabled)} onChange={(event) => setForm((previous) => ({ ...previous, enabled: event.target.checked }))} /> Activer Acheter Pour Moi</label><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{FIELDS.map(([key, label]) => <label key={key} className="text-xs font-black text-gray-600">{label}<input type="number" min="0" value={form[key] ?? ''} onChange={(event) => setForm((previous) => ({ ...previous, [key]: event.target.value }))} className="mt-1.5 min-h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 outline-none focus:border-[#e85d00]" /></label>)}</div><button type="button" disabled={saving} onClick={save} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#e85d00] px-4 text-sm font-black text-white disabled:opacity-60">{saving ? <ArrowPathIcon className="animate-spin h-4 w-4" /> : <CheckIcon className="h-4 w-4" />} Enregistrer</button></section>}
    {section==='stats' && <section className="grid gap-4 lg:grid-cols-2"><div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm"><h2 className="flex items-center gap-2 text-lg font-black text-gray-900"><ChartBarIcon className="text-[#e85d00] h-[18px] w-[18px]" /> Indicateurs</h2><dl className="mt-4 space-y-3 text-sm"><div className="flex justify-between"><dt className="text-gray-500">Valeur moyenne des achats</dt><dd className="font-black">{formatCurrency(stats?.averageShoppingValue || 0)}</dd></div><div className="flex justify-between"><dt className="text-gray-500">Livraison moyenne</dt><dd className="font-black">{formatCurrency(stats?.averageDeliveryFee || 0)}</dd></div><div className="flex justify-between"><dt className="text-gray-500">Gains livreurs</dt><dd className="font-black">{formatCurrency(stats?.driverEarnings || 0)}</dd></div></dl><h3 className="mt-6 text-xs font-black uppercase tracking-wide text-gray-500">Magasins les plus demandés</h3><div className="mt-2 space-y-2">{(stats?.topStores || []).map((entry) => <p key={entry._id} className="flex justify-between text-sm"><span>{entry._id}</span><strong>{entry.count}</strong></p>) || <p className="text-sm text-gray-400">Aucune donnée.</p>}</div></div><div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm"><h2 className="flex items-center gap-2 text-lg font-black text-gray-900"><ShoppingBagIcon className="text-[#e85d00] h-[18px] w-[18px]" /> État des demandes</h2><div className="mt-4 grid grid-cols-2 gap-2">{Object.entries(stats?.byStatus || {}).map(([status, count]) => <div key={status} className="rounded-xl bg-gray-50 p-3"><p className="text-[10px] font-black uppercase text-gray-500">{status.replaceAll('_', ' ')}</p><p className="mt-1 text-lg font-black">{count}</p></div>)}</div></div></section>}
    {section==='orders' && <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm"><div className="border-b border-gray-100 p-5"><h2 className="text-lg font-black text-gray-900">{orderId?'Demande ciblée':'Dernières demandes'}</h2>{orderId&&<button className="min-h-11 text-sm text-orange-700" onClick={()=>setParams(prev=>{const next=new URLSearchParams(prev);next.delete('orderId');return next},{replace:true})}>Retour à la file</button>}<p className="text-xs text-gray-500">30 demandes au maximum, selon les résultats du serveur.</p></div><div className="divide-y divide-gray-100">{orders.length ? orders.map((order) => <div key={order._id} className="flex flex-wrap items-center gap-3 p-4"><div className="min-w-0 flex-1"><p className="break-words text-sm font-bold text-gray-900">{order.preferredStore || 'Magasin local'} · {order.customerId?.name || 'Client'}</p><p className="mt-1 text-xs text-gray-500">{order.status} · {order.items?.length || 0} article(s) · {formatCurrency(order.pricing?.total || 0)}</p></div>{order.receiptId?.receiptImageUrl ? <ShoppingPrivateImage url={order.receiptId.receiptImageUrl} orderId={order._id} alt="Reçu du magasin" className="h-16 w-16 rounded-lg object-cover" /> : null}<span className="rounded-full bg-gray-100 px-2 py-1 text-[10px] font-black text-gray-600">{order.status}</span>{!['COMPLETED', 'CANCELED', 'FAILED'].includes(order.status) ? <button type="button" disabled={loadFailed || actionBusy} onClick={() => cancel(order._id)} className="inline-flex h-9 items-center gap-1 rounded-lg border border-red-200 px-2 text-xs font-black text-red-600"><XCircleIcon className="h-3.5 w-3.5" /> Annuler</button> : null}</div>) : <p className="p-6 text-center text-sm text-gray-400">Aucune demande.</p>}</div></section>}
  </AdminOpsShell>;
}
