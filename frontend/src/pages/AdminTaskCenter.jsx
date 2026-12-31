import '../components/admin/adminToolsWorkspace.css';
import {AdminOpsShell,AdminOpsMetrics,AdminOpsRefresh} from '../components/admin/AdminOperationsSurface';
import React,{useEffect,useMemo} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {ChevronLeftIcon,ChevronRightIcon,ClockIcon,ExclamationCircleIcon,ShieldCheckIcon,QueueListIcon} from '@heroicons/react/24/outline';
import useAdminCounts,{useAdminQueueItems} from '../hooks/useAdminCounts';
import {ADMIN_QUEUE_TYPES,ADMIN_QUEUE_BY_KEY,queueLabel} from '../utils/adminWorkQueue';

const formatDateTime=value=>{
  const date=new Date(value);return value&&Number.isFinite(date.getTime())?date.toLocaleString('fr-FR'):'—';
};
const priorityLabel={CRITICAL:'Critique',URGENT:'Urgent',HIGH:'Prioritaire',NORMAL:'Normale',LOW:'Basse'};

export default function AdminTaskCenter(){
  const [params,setParams]=useSearchParams();
  const requestedQueue=params.get('queue')||'';
  const queue=Object.hasOwn(ADMIN_QUEUE_BY_KEY,requestedQueue)?requestedQueue:'';
  const requestedPage=Number(params.get('page'));
  const page=Number.isSafeInteger(requestedPage)&&requestedPage>0?Math.min(10000,requestedPage):1;
  const summary=useAdminCounts();
  const itemsQuery=useAdminQueueItems({queue,page,limit:20,enabled:!summary.error||summary.hasData});
  const {counts}=summary;
  const items=itemsQuery.data?.items||[];
  const pagination=itemsQuery.data?.pagination;
  const visibleQueues=useMemo(()=>ADMIN_QUEUE_TYPES.filter(item=>Object.hasOwn(counts.queueCounts,item.key)||item.key===queue),[counts.queueCounts,queue]);
  const changeQueue=key=>setParams(previous=>{
    const next=new URLSearchParams(previous);if(key)next.set('queue',key);else next.delete('queue');next.delete('page');return next;
  });
  const changePage=number=>setParams(previous=>{const next=new URLSearchParams(previous);if(number>1)next.set('page',String(number));else next.delete('page');return next;});
  useEffect(()=>{
    if(pagination?.pages!=null&&page>Math.max(1,pagination.pages)){
      setParams(previous=>{const next=new URLSearchParams(previous);if(pagination.pages>1)next.set('page',String(pagination.pages));else next.delete('page');return next;},{replace:true});
    }
  },[pagination?.pages,page,setParams]);
  const refreshing=summary.refreshing||itemsQuery.isFetching;
  const unavailable=summary.error||itemsQuery.isError;
  return <AdminOpsShell page="task-center" title="Centre de commande" description="Toutes les actions métier à traiter, mises à jour automatiquement. Ouvrez chaque dossier pour effectuer sa validation."
    actions={<AdminOpsRefresh loading={refreshing} onClick={()=>{void summary.refresh();void itemsQuery.refetch();}}/>}>
    <AdminOpsMetrics items={[
      {label:'À traiter',value:counts.pendingTasks,onClick:()=>changeQueue(''),active:!queue},
      {label:'Prioritaires',value:counts.urgentTasks,tone:'amber'},
      {label:'Depuis plus de 24 h',value:counts.overdueTasks,tone:'red'}
    ]}/>
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
      <span>{summary.hasData&&!summary.error?<><span className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-600" />Synchronisé · {formatDateTime(summary.updatedAt)}</>:summary.loading?'Synchronisation…':'Compteurs indisponibles'}</span>
      {refreshing&&summary.hasData&&<span role="status">Actualisation…</span>}
    </div>
    {unavailable&&<div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
      Impossible de synchroniser une partie des files. {summary.hasData?'Les derniers compteurs connus sont conservés.':'Les compteurs non disponibles ne sont pas remplacés par zéro.'} Actualisez pour vérifier leur état.
    </div>}
    <section aria-labelledby="admin-queue-filters" className="space-y-2">
      <div className="flex items-center justify-between gap-2"><h2 id="admin-queue-filters" className="text-sm font-semibold">Files de traitement</h2><button type="button" aria-pressed={!queue} onClick={()=>changeQueue('')} className={`min-h-11 rounded-lg border px-3 text-xs font-semibold ${!queue?'border-orange-600 bg-orange-50 text-orange-800 dark:bg-orange-950':'border-neutral-200 dark:border-neutral-700'}`}>Toutes</button></div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {visibleQueues.map(({key,label,icon:Icon})=>{
          const count=counts.queueCounts[key];
          return <button key={key} type="button" aria-pressed={queue===key} onClick={()=>changeQueue(key)}
            className={`min-h-[72px] rounded-xl border px-3 py-2.5 text-left transition ${queue===key?'border-orange-500 bg-orange-50 dark:border-orange-600 dark:bg-orange-950/40':'border-neutral-200 bg-white hover:border-neutral-400 dark:border-neutral-700 dark:bg-neutral-900'}`}>
            <div className="flex items-center justify-between gap-2"><Icon className="h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400"/><span aria-label={count==null?'Compteur indisponible':`${count} actions en attente`} className={`text-lg font-bold tabular-nums ${count>0?'text-orange-700 dark:text-orange-300':'text-neutral-500'}`}>{count??'—'}</span></div>
            <span className="mt-1 block text-xs font-semibold leading-snug">{label}</span>
          </button>;
        })}
      </div>
    </section>
    <section aria-labelledby="admin-queue-list" className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="admin-queue-list" className="text-base font-semibold">{queue?queueLabel(queue):'Dossiers à traiter'}</h2>
        {pagination?.total!=null&&<span className="text-xs text-neutral-500">{pagination.total.toLocaleString('fr-FR')} dossier(s)</span>}
      </div>
      {itemsQuery.isPending&&!itemsQuery.isError&&!summary.error&&<div role="status" className="rounded-xl border border-neutral-200 bg-white p-5 text-sm text-neutral-500 dark:border-neutral-700 dark:bg-neutral-900">Chargement des dossiers…</div>}
      {items.map(task=>{
        const priority=String(task.priority||'NORMAL').toUpperCase();
        const urgent=['CRITICAL','URGENT','HIGH'].includes(priority);
        const route=task.deepLink||ADMIN_QUEUE_BY_KEY[task.queue]?.route;
        return <article key={`${task.queue}:${task.id}`} className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-3.5 dark:border-neutral-700 dark:bg-neutral-900 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-neutral-100 px-2 py-1 text-[11px] font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">{queueLabel(task.queue)}</span>
              {urgent&&<span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 dark:bg-red-950 dark:text-red-300"><ExclamationCircleIcon className="h-3.5 w-3.5"/>{priorityLabel[priority]||priority}</span>}
            </div>
            <h3 className="text-sm font-bold">{task.title||'Dossier à traiter'}</h3>
            {task.message&&<p className="mt-1 text-sm leading-5 text-neutral-600 dark:text-neutral-300">{task.message}</p>}
            <p className="mt-2 flex items-center gap-1 text-xs text-neutral-500"><ClockIcon className="h-3.5 w-3.5"/>{formatDateTime(task.createdAt)}</p>
          </div>
          {route&&<Link to={route} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-lg border border-neutral-300 px-3 text-sm font-semibold transition hover:border-orange-500 hover:text-orange-700 dark:border-neutral-600 dark:hover:text-orange-300">{task.deepLink?'Ouvrir le dossier':'Ouvrir la file'}<ChevronRightIcon className="h-4 w-4"/></Link>}
        </article>;
      })}
      {!itemsQuery.isPending&&!itemsQuery.isError&&itemsQuery.data&&items.length===0&&<div role="status" className="rounded-xl border border-neutral-200 bg-white p-7 text-center dark:border-neutral-700 dark:bg-neutral-900"><ShieldCheckIcon className="mx-auto h-7 w-7 text-emerald-600"/><p className="mt-2 text-sm font-semibold">Aucun dossier dans cette file</p><p className="mt-1 text-xs text-neutral-500">Les actions terminées disparaissent automatiquement.</p></div>}
      {pagination?.pages>1&&<div className="flex items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white p-2 dark:border-neutral-700 dark:bg-neutral-900">
        <button type="button" aria-label="Page précédente" disabled={page<=1||itemsQuery.isFetching} onClick={()=>changePage(page-1)} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold disabled:opacity-40"><ChevronLeftIcon className="h-4 w-4"/>Préc.</button>
        <span className="text-xs text-neutral-500">Page {page} sur {pagination.pages}</span>
        <button type="button" aria-label="Page suivante" disabled={page>=pagination.pages||itemsQuery.isFetching} onClick={()=>changePage(page+1)} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold disabled:opacity-40">Suiv.<ChevronRightIcon className="h-4 w-4"/></button>
      </div>}
    </section>
    <footer className="flex items-center gap-2 text-xs text-neutral-500"><QueueListIcon className="h-4 w-4 shrink-0"/>Les notifications non lues et les validations à traiter sont deux compteurs distincts.</footer>
  </AdminOpsShell>;
}
