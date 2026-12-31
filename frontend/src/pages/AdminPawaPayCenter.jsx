import React, { useContext, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowTopRightOnSquareIcon, ArrowUturnLeftIcon, CreditCardIcon, MagnifyingGlassIcon, WalletIcon } from '@heroicons/react/24/outline';
import AuthContext from '../context/AuthContext';
import BaseModal, { ModalBody, ModalFooter, ModalHeader } from '../components/modals/BaseModal';
import { AdminOpsShell, AdminOpsButton, AdminOpsRefresh, AdminOpsMetrics, AdminOpsPriority, AdminOpsTabs, AdminOpsPanel, AdminOpsEmpty } from '../components/admin/AdminOperationsSurface';
import api from '../services/api';
import { formatPayoutAmount } from '../utils/sellerPayoutFilters';
import { formatMoneyTotals } from '../utils/moneyTotals';
import { buildProductPath } from '../utils/links';
import { appConfirm } from '../utils/appDialog';

const STATUS_LABELS = {
  CREATED: 'Créé', WAITING_PAYMENT: 'En attente de paiement', PROCESSING: 'En traitement',
  COMPLETED: 'Terminé', FAILED: 'Refusé / échoué', EXPIRED: 'Expiré', CANCELLED: 'Annulé'
};
const STATUS_TONES = {
  CREATED: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300',
  WAITING_PAYMENT: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  PROCESSING: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  COMPLETED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  FAILED: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300',
  EXPIRED: 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400',
  CANCELLED: 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400'
};
const pending = new Set(['CREATED','WAITING_PAYMENT','PROCESSING']);
const finalizationLabels = { NOT_APPLICABLE:'Non applicable',PENDING:'En attente',PROCESSING:'En traitement',COMPLETED:'Finalisation réussie',FAILED:'Finalisation échouée' };
const paymentLabels = { PENDING:'Paiement en attente', PROCESSING:'Paiement en traitement', CONFIRMED:'Paiement confirmé', FAILED:'Paiement échoué' };
const fmtDate = value => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).toLocaleString('fr-FR', {day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}) : '—';
const count = value => value == null ? '—' : Number(value).toLocaleString('fr-FR');
const formatAmounts = info => {
  if (!info || !Array.isArray(info.amounts)) return '—';
  return info.amounts.length ? formatMoneyTotals(info.amounts) : '0';
};
const isRetryable = item => item?.status === 'COMPLETED' && item?.paymentState === 'CONFIRMED' && item?.autoValidationState === 'FAILED';
const formatPurpose = value => ({CHECKOUT_FUNDING:'Commande',LISTING_FEE_FUNDING:'Publication',INSTALLMENT_FUNDING:'Paiement par tranches',BOOST_FUNDING:'Boost',SHOP_CONVERSION_FUNDING:'Conversion boutique',PARCEL_REQUEST_FUNDING:'Livraison colis',BUY_FOR_ME_FUNDING:'Acheter pour moi',BUY_FOR_ME_ADDITIONAL_FUNDING:'Complément achat',GLOBAL_NOTIFICATION_FUNDING:'Notification sponsorisée',IMAGE_EDIT_FUNDING:'Retouche IA'})[value] || value || 'Objet non renseigné';
const STATUS_ORDER = ['WAITING_PAYMENT','PROCESSING','COMPLETED','FAILED','EXPIRED','CANCELLED','CREATED'];
export const getCheckoutAdminPath = checkout => {
  const orderId = checkout?.completionResult?.orderIds?.[0];
  if (orderId) return `/admin/orders?orderId=${encodeURIComponent(String(orderId))}`;
  if (String(checkout?.purpose || '').toUpperCase() === 'LISTING_FEE_FUNDING') {
    const product = checkout?.product || checkout?.completionResult?.entityId;
    if (product) return buildProductPath(product);
  }
  const kind = String(checkout?.actionContext?.kind || checkout?.completionResult?.actionKind || '');
  if (kind.includes('BOOST')) return '/admin/boost-management?tab=requests';
  if (kind.includes('SHOP_CONVERSION')) return '/admin/users';
  if (kind.includes('GLOBAL_NOTIFICATION')) return '/admin/global-notifications';
  if (kind.includes('PARCEL')) return '/admin/parcel-requests';
  if (kind.includes('BUY_FOR_ME')) return '/admin/buy-for-me';
  if (kind.includes('ORDER') || kind.includes('INSTALLMENT') || kind.includes('SPONSORSHIP')) return '/admin/orders';
  const dest = checkout?.completionResult?.successPath;
  return typeof dest === 'string' && dest.startsWith('/') && !dest.startsWith('//') ? dest : '';
};
function Badge({ status }) {
  return <span className={`rounded-md px-2 py-1 text-xs font-semibold break-words ${STATUS_TONES[status] || STATUS_TONES.CREATED}`}>{STATUS_LABELS[status] || 'État inconnu'}</span>;
}
function PaymentState({ item }) {
  return <div className="flex flex-wrap gap-1.5 text-xs">
    <span className={`rounded-md px-2 py-1 font-semibold ${item.paymentState === 'CONFIRMED' ? STATUS_TONES.COMPLETED : item.paymentState === 'FAILED' ? STATUS_TONES.FAILED : STATUS_TONES.CREATED}`}>{paymentLabels[item.paymentState] || 'Paiement : à vérifier'}</span>
    {item.autoValidationState && item.autoValidationState !== 'NOT_APPLICABLE' && <span className={`rounded-md px-2 py-1 font-semibold ${item.autoValidationState === 'FAILED' ? STATUS_TONES.FAILED : item.autoValidationState === 'COMPLETED' ? STATUS_TONES.COMPLETED : STATUS_TONES.CREATED}`}>{finalizationLabels[item.autoValidationState] || 'Finalisation : à vérifier'}</span>}
  </div>;
}
export default function AdminPawaPayCenter() {
  const { user } = useContext(AuthContext);
  const [params] = useSearchParams();
  const countryId = params.get('countryId') || '';
  const scope = JSON.stringify([user?._id || user?.id, user?.role, user?.adminCountryIds, countryId]);
  return <PawaPayWorkspace key={scope} scope={scope} countryId={countryId} />;
}
function PawaPayWorkspace({ scope, countryId }) {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const queue = ['recent','failed','stuck'].includes(params.get('queue')) ? params.get('queue') : 'recent';
  const status = STATUS_ORDER.includes(params.get('status')) ? params.get('status') : '';
  const [search, setSearch] = useState(params.get('search') || '');
  const [q, setQ] = useState(search.trim());
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [uncertain, setUncertain] = useState(() => new Set());
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(()=>{ mounted.current=true;return()=>{mounted.current=false;} },[]);
  useEffect(()=>{
    const timer = setTimeout(()=>{setQ(search.trim());setPage(1)},300);
    return ()=>clearTimeout(timer);
  },[search]);
  const key = ['admin','pawapay-overview',scope];
  const query = useQuery({
    queryKey:[...key,queue,status,q,page],enabled:q===search.trim(),staleTime:30_000,gcTime:120_000,meta:{silentGlobalError:true},
    queryFn:async ({signal})=>{
      const {data}=await api.get('/payments/pawapay/admin/overview',{signal,skipCache:true,headers:{'x-skip-cache':'1'},params:{queue,page,limit:15,search:q,status:queue==='recent'?status:undefined,countryId:countryId||undefined}});
      if (!data?.queueCounts || !data?.pagination || !Array.isArray(data?.items)) throw new Error('Le centre PawaPay paginé est indisponible.');
      return data;
    }
  });
  useEffect(()=>{if(query.data){setSnapshot({queueCounts:query.data.queueCounts,completed:query.data.completed,outstandingBalance:query.data.outstandingBalance,statusCounts:query.data.statusCounts});if(query.data.pagination.page!==page)setPage(query.data.pagination.page)}},[query.data,page]);
  const ready=q===search.trim();
  const rows=ready?query.data?.items||[]:[];
  const pageMeta=ready?query.data?.pagination:null;
  const summary=query.data||snapshot||{};
  const qc=summary.queueCounts||{};
  const summaryUnavailable=query.isError&&!query.data;
  const selected=rows.find(item=>item.checkoutId===selectedId)||null;
  const changeView=(nextQueue,nextStatus='')=>{
    setPage(1);setSelectedId('');
    setParams(prev=>{const next=new URLSearchParams(prev);if(nextQueue==='recent')next.delete('queue');else next.set('queue',nextQueue);if(nextStatus)next.set('status',nextStatus);else next.delete('status');return next;},{replace:true});
  };
  const refresh=()=>queryClient.invalidateQueries({queryKey:key});
  const canAct=query.isSuccess&&ready&&!query.isFetching&&!query.isError&&!busy;
  const runAction=async (item, action)=>{
    if(lock.current||!canAct||!item?.checkoutId) return;
    if(action==='retry'&&(!isRetryable(item)||uncertain.has(item.checkoutId)))return;
    if(action==='refresh'&&!pending.has(item.status)&&!uncertain.has(item.checkoutId))return;
    lock.current=true;setBusy(true);setActionMessage(null);
    try{
      if(action==='retry'&&!(await appConfirm('Relancer la finalisation de ce paiement déjà confirmé ? Cette action tente de créer ou finaliser la commande ou l’action correspondante. Elle ne lance pas un nouveau paiement.')))return;
      const suffix=action==='retry'?'retry-completion':'refresh';
      await api.post(`/payments/pawapay/admin/checkouts/${encodeURIComponent(item.checkoutId)}/${suffix}`,{}, {skipCache:true});
      if(!mounted.current)return;
      setUncertain(prev=>{const next=new Set(prev);next.delete(item.checkoutId);return next});
      setActionMessage({ok:true,text:action==='retry'?'Finalisation demandée. Vérifiez le statut actualisé.':'Statut synchronisé avec PawaPay.'});
      await refresh();
    }catch(error){
      if(!mounted.current)return;
      if(error?.possiblyCommitted||error?.isTimeout||!error?.response?.status)setUncertain(prev=>new Set([...prev,item.checkoutId]));
      setActionMessage({ok:false,text:error?.response?.data?.message||'Résultat incertain. Vérifiez le statut avant toute nouvelle action.'});
      await refresh();
    }finally{lock.current=false;if(mounted.current)setBusy(false)}
  };
  return <AdminOpsShell page="pawapay" title="Centre PawaPay" description="Suivez les encaissements, les paiements bloqués et leur finalisation." actions={<>
    <AdminOpsRefresh onClick={refresh} loading={query.isFetching||busy}/>
    <Link className="admin-ops-button" to="/admin/seller-payouts"><WalletIcon className="h-4 w-4"/> Versements</Link>
    <Link className="admin-ops-button" to="/admin/payment-verification"><CreditCardIcon className="h-4 w-4"/> Vérifications</Link>
    <Link className="admin-ops-button" to="/admin/complaints">Remboursements</Link>
  </>}>
    {query.isError&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{query.error?.response?.data?.message||query.error?.message||'Chargement impossible.'} <button className="touch-target font-semibold underline" onClick={refresh}>Réessayer</button></div>}
    {actionMessage&&<p role="status" className={`rounded-xl p-3 text-sm font-semibold ${actionMessage.ok?'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300':'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'}`}>{actionMessage.text}</p>}
    <AdminOpsMetrics items={[
      {label:'Encaissements confirmés',value:summaryUnavailable?'—':formatAmounts(summary.completed),detail:summary.completed?`${count(summary.completed.count)} paiements`:'Prestataire',tone:'green'},
      {label:'Solde restant à collecter',value:summaryUnavailable?'—':formatAmounts(summary.outstandingBalance),detail:summary.outstandingBalance?`${count(summary.outstandingBalance.count)} commandes partielles`:'Commandes',tone:'orange'},
      {label:'Finalisations échouées',value:summaryUnavailable?'—':count(qc.failed),detail:'Paiement confirmé',tone:'red',onClick:()=>changeView('failed'),active:queue==='failed'},
      {label:'Paiements bloqués',value:summaryUnavailable?'—':count(qc.stuck),detail:'En attente > 15 min',tone:'orange',onClick:()=>changeView('stuck'),active:queue==='stuck'}
    ]}/>
    {!summaryUnavailable&&qc.failed>0&&<AdminOpsPriority title={`${count(qc.failed)} finalisation(s) à examiner`} description="Le paiement est confirmé : contrôlez le résultat avant de relancer." action="Examiner" onClick={()=>changeView('failed')}/>}
    <AdminOpsPanel>
      <AdminOpsTabs label="Files PawaPay" items={[{value:'recent',label:'Mouvements'},{value:'failed',label:'Échecs',count:qc.failed},{value:'stuck',label:'En attente',count:qc.stuck}]} value={queue} onChange={next=>changeView(next)}/>
      <div className="p-3 sm:p-4 space-y-2">
        <label className="flex min-h-[44px] items-center gap-2 rounded-lg border border-neutral-200 px-3 dark:border-neutral-700"><MagnifyingGlassIcon className="h-5 w-5 shrink-0 text-neutral-500"/><input className="min-w-0 flex-1 border-0 bg-transparent p-0 focus:ring-0" placeholder="Référence, nom ou téléphone…" aria-label="Rechercher un paiement" maxLength={200} value={search} onChange={e=>setSearch(e.target.value)}/></label>
        {queue==='recent'&&<div className="flex flex-wrap gap-1.5" aria-label="Statut PawaPay">
          {[['','Tous'],...STATUS_ORDER.map(s=>[s,STATUS_LABELS[s]])].map(([s,label])=><button type="button" className={`touch-target rounded-lg border border-neutral-200 px-2 text-xs font-semibold dark:border-neutral-700 ${s===status?'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900':'text-neutral-600 dark:text-neutral-300'}`} key={s||'all'} aria-pressed={s===status} onClick={()=>changeView('recent',s)}>{label}{s&&summary.statusCounts?.[s]?.count!=null?` · ${count(summary.statusCounts[s].count)}`:''}</button>)}
        </div>}
        <p className="text-xs text-neutral-500 dark:text-neutral-400">{ready&&pageMeta?`${count(pageMeta.total)} paiement(s) · page ${pageMeta.page}`:'Recherche…'}{query.isFetching&&query.data?' · Actualisation…':''}</p>
      </div>
      {(!ready||query.isPending&&!query.isError)?<AdminOpsEmpty message="Chargement des paiements…"/>:!rows.length&&!query.isError?<AdminOpsEmpty message="Aucun paiement dans cette file."/>:
        rows.map(item=><article className="border-t border-neutral-200 p-3 sm:p-4 dark:border-neutral-700" key={item.checkoutId||item._id} data-pawapay-row={item.checkoutId}>
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words text-sm font-bold">{item.user?.name||'Client'}</h2><p className="break-all text-xs text-neutral-500 dark:text-neutral-400">{formatPurpose(item.purpose)} · {item.checkoutId}</p><p className="text-xs text-neutral-500 dark:text-neutral-400">{fmtDate(item.updatedAt||item.createdAt)}</p></div>
          <div className="shrink-0 text-right"><strong className="block text-sm">{formatPayoutAmount(item.amount,item.currency)}</strong><Badge status={item.status}/></div></div>
          <div className="mt-3 flex items-center justify-between gap-2 flex-wrap"><PaymentState item={item}/><AdminOpsButton aria-label={`Détails du paiement ${item.checkoutId}`} onClick={()=>{setSelectedId(item.checkoutId);setActionMessage(null)}}> {isRetryable(item)?'Examiner':'Détails'} </AdminOpsButton></div>
        </article>)}
      {pageMeta&&<div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 p-3 text-xs text-neutral-500 dark:border-neutral-700"><span>Page {pageMeta.page} sur {pageMeta.pages}</span><div className="flex gap-2"><AdminOpsButton disabled={page<=1||query.isFetching} onClick={()=>setPage(p=>p-1)}>Précédent</AdminOpsButton><AdminOpsButton disabled={page>=pageMeta.pages||query.isFetching} onClick={()=>setPage(p=>p+1)}>Suivant</AdminOpsButton></div></div>}
    </AdminOpsPanel>
    {selected&&<BaseModal isOpen onClose={()=>{if(!busy)setSelectedId('')}} closeOnBackdrop={!busy} closeOnEsc={!busy} ariaLabel="Détails du paiement PawaPay" size="lg">
      <ModalHeader title="Détails du paiement" subtitle={selected.checkoutId} onClose={busy?undefined:()=>setSelectedId('')}/>
      <ModalBody className="space-y-3">
        <div className="flex flex-wrap gap-2 items-center"><Badge status={selected.status}/><PaymentState item={selected}/></div>
        <div className="rounded-xl border border-neutral-200 p-3 text-sm dark:border-neutral-700 space-y-2">
          <p><strong>Montant :</strong> {formatPayoutAmount(selected.amount,selected.currency)}</p><p><strong>Objet :</strong> {formatPurpose(selected.purpose)}</p>
          <p className="break-all"><strong>Client :</strong> {selected.user?.name||'—'} · {selected.user?.phone||'—'}</p><p className="break-all"><strong>Référence :</strong> {selected.checkoutId}</p>
          {selected.providerTransactionId&&<p className="break-all"><strong>Transaction :</strong> {selected.providerTransactionId}</p>}
          <p><strong>Dernière actualisation :</strong> {fmtDate(selected.lastProviderStatusCheckAt)}</p>
          {selected.autoValidationError&&<p className="break-words text-red-700 dark:text-red-300">{selected.autoValidationError}</p>}
        </div>
        {uncertain.has(selected.checkoutId)&&<p className="text-sm text-amber-700 dark:text-amber-300">Résultat incertain : vérifiez le prestataire avant de relancer.</p>}
        {actionMessage&&<p role="status" className={`text-sm ${actionMessage.ok?'text-emerald-700 dark:text-emerald-300':'text-red-700 dark:text-red-300'}`}>{actionMessage.text}</p>}
      </ModalBody>
      <ModalFooter className="space-y-2">
        {(pending.has(selected.status)||uncertain.has(selected.checkoutId))&&<AdminOpsButton className="w-full" disabled={!canAct} onClick={()=>runAction(selected,'refresh')}>Vérifier PawaPay</AdminOpsButton>}
        {isRetryable(selected)&&<AdminOpsButton className="w-full" primary disabled={!canAct||uncertain.has(selected.checkoutId)} onClick={()=>runAction(selected,'retry')}><ArrowUturnLeftIcon className="h-4 w-4"/> Relancer la finalisation</AdminOpsButton>}
        {selected.autoValidationState==='COMPLETED'&&getCheckoutAdminPath(selected)&&<Link className="admin-ops-button w-full" to={getCheckoutAdminPath(selected)}><ArrowTopRightOnSquareIcon className="h-4 w-4"/> Voir le résultat</Link>}
      </ModalFooter>
    </BaseModal>}
    <p className="text-xs text-neutral-500 dark:text-neutral-400">Les montants proviennent des transactions enregistrées et sont séparés par devise. Aucun paiement ou nouvelle tentative n’est déclenché automatiquement depuis cet écran.</p>
  </AdminOpsShell>;
}
