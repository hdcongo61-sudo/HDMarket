import '../components/admin/adminToolsWorkspace.css';
import React, { useEffect, useState } from 'react';
import { Link,useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { AdminOpsShell, AdminOpsMetrics, AdminOpsTabs, AdminOpsPanel, AdminOpsButton, AdminOpsRefresh, AdminOpsEmpty, AdminOpsPriority } from '../components/admin/AdminOperationsSurface';

const STATES = { AWAITING_PAYMENT: 'En attente de paiement', PROCESSING: 'En cours', FAILED: 'Échec', COMPLETED: 'Terminée' };
const canRecover = job => job.paid && (job.state === 'FAILED' || (job.state === 'PROCESSING' && job.needsSupport));
const paymentLabels = { COMPLETED: 'Confirmé', PENDING: 'En attente', FAILED: 'Échec', CANCELLED: 'Annulé', EXPIRED: 'Expiré' };
const paymentLabel = job => job.paid ? 'Confirmé' : job.paymentStatus ? (paymentLabels[job.paymentStatus] || job.paymentStatus) : 'Non démarré';

export default function AdminImageEdits() {
  const [jobs, setJobs] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [params,setParams]=useSearchParams();
  const jobId=/^[a-f0-9]{24}$/i.test(params.get('jobId')||'')?params.get('jobId'):'';
  const [filter, setFilter] = useState(jobId?'ALL':'SUPPORT');
  const [search, setSearch] = useState('');
  async function refresh() {
    setLoading(true);
    try { const { data } = await api.get('/image-studio/paid/admin/jobs', { skipCache: true,params:jobId?{jobId}:undefined }); setJobs(data.jobs || []); setError(''); setLoaded(true); }
    catch { setError('Impossible de charger les retouches.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { refresh(); }, [jobId]);
  async function recover(id) {
    setBusy(true); setError('');
    try { await api.post(`/image-studio/paid/admin/jobs/${id}/recover`); setConfirm(''); await refresh(); }
    catch (e) { setError(e.response?.data?.message || 'Reprise impossible.'); }
    finally { setBusy(false); }
  }
  const matches = (job, key) => key === 'ALL' || (key === 'SUPPORT' ? canRecover(job) : key === 'UNPAID' ? !job.paid : job.state === key);
  const tabs = [['ALL', 'Toutes'], ['SUPPORT', 'À vérifier'], ['UNPAID', 'Non payées'], ['PROCESSING', 'En cours'], ['COMPLETED', 'Terminées']];
  const visible = jobs.filter(job => (!jobId || String(job.id)===jobId) && matches(job, filter) && [job.id, job.operation, job.prompt].some(value => String(value || '').toLowerCase().includes(search.trim().toLowerCase())));
  const tabsCounts = tabs.map(([value, label]) => ({ value, label, count: loaded ? jobs.filter(job => matches(job, value)).length : undefined }));
  return <AdminOpsShell page="image-edits" title="Retouches IA payantes" description="Suivez les paiements et les traitements des 100 dernières demandes du marché autorisé." actions={<AdminOpsRefresh onClick={refresh} loading={loading}/>}>
    <AdminOpsMetrics items={tabsCounts.filter(({value}) => ['ALL', 'SUPPORT', 'UNPAID', 'COMPLETED'].includes(value)).map(({ value,label,count }) => ({ label, value: count, detail: 'Dans les demandes récentes', active: filter === value, onClick: () => {setFilter(value); setConfirm('');}, tone: value === 'SUPPORT' ? 'amber' : undefined }))}/>
    {loaded && jobs.some(canRecover) && <AdminOpsPriority title="Des retouches payées nécessitent une vérification" description="Une reprise peut générer de nouveaux frais OpenAI. Vérifiez d’abord le paiement et le traitement." action="Voir à vérifier" onClick={() => setFilter('SUPPORT')}/>}
    <AdminOpsPanel title="Demandes récentes" description={loaded ? `${visible.length} demande(s) affichée(s) sur ${jobs.length} reçue(s)` : undefined}>
      {jobId&&<button className="min-h-11 text-sm font-semibold text-orange-700" onClick={()=>setParams(prev=>{const next=new URLSearchParams(prev);next.delete('jobId');return next},{replace:true})}>Retour à la file</button>}
      <AdminOpsTabs items={tabsCounts} value={filter} onChange={key => {setFilter(key); setConfirm('');}} label="Filtrer les retouches"/>
      <input className="mt-3 w-full rounded-xl border border-neutral-300 bg-white px-3 py-3 text-sm dark:border-neutral-700 dark:bg-neutral-900" aria-label="Rechercher une retouche" placeholder="Référence, opération ou demande" value={search} onChange={e => setSearch(e.target.value)}/>
      {error && <p role="alert" className="my-3 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">{error}</p>}
      {loading && !loaded ? <p role="status" className="py-8 text-center text-sm text-neutral-500">Chargement des retouches…</p> : loaded && !visible.length ? <AdminOpsEmpty message="Aucune demande dans cette vue."/> : <div className="mt-3 divide-y divide-neutral-200 dark:divide-neutral-800">
        {visible.map(job => <article key={job.id} className="min-w-0 space-y-3 py-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1"><p className="font-semibold break-words">{job.operation}</p><p className="mt-1 text-xs text-neutral-500 break-all">{job.id}{job.createdAt && ` · ${new Date(job.createdAt).toLocaleString('fr-FR')}`}</p></div>
            <strong>{Number(job.amount).toLocaleString('fr-FR')} {job.currency === 'XAF' ? 'FCFA' : job.currency || 'FCFA'}</strong>
          </div>
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-neutral-50 p-3 text-sm dark:bg-neutral-900">
            <div><p className="text-xs text-neutral-500">Paiement</p><p className={job.paid ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'font-semibold'}>{paymentLabel(job)}</p></div>
            <div><p className="text-xs text-neutral-500">Traitement</p><p className="font-semibold">{STATES[job.state] || job.state}</p><p className="text-xs text-neutral-500">{job.attempts ?? '—'} tentative(s)</p></div>
          </div>
          {job.prompt && <p className="text-sm break-words">{job.prompt}</p>}
          {job.error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700 break-words dark:bg-red-950 dark:text-red-200">{job.error}</p>}
          <div className="flex flex-wrap gap-2">
            {job.resultUrl && <a className="admin-ops-button" href={job.resultUrl} target="_blank" rel="noopener noreferrer">Voir le résultat</a>}
            {canRecover(job) && confirm !== job.id && <AdminOpsButton onClick={() => setConfirm(job.id)} disabled={busy || loading}>Autoriser une reprise</AdminOpsButton>}
          </div>
          {canRecover(job) && confirm === job.id && <section className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            <p className="font-semibold">Autoriser 3 nouvelles tentatives ?</p><p className="mt-1">Le vendeur ne sera pas refacturé. La reprise peut générer de nouveaux frais OpenAI.</p>
            <div className="mt-3 flex flex-wrap gap-2"><AdminOpsButton primary disabled={busy || loading} onClick={() => recover(job.id)}>Confirmer la reprise</AdminOpsButton><AdminOpsButton disabled={busy} onClick={() => setConfirm('')}>Annuler</AdminOpsButton></div>
          </section>}
        </article>)}
      </div>}
    </AdminOpsPanel>
    <AdminOpsPanel title="Tarifs et activation" description="Les demandes déjà préparées conservent leur tarif."><Link to="/admin/system-settings?tab=runtime" className="admin-ops-button">Configurer les prix et l’activation</Link><p className="mt-2 text-xs text-neutral-500">Dans Configuration, recherchez « image_edit ».</p></AdminOpsPanel>
  </AdminOpsShell>;
}
