import {useSearchParams} from 'react-router-dom';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PlayIcon } from '@heroicons/react/24/outline';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { appConfirm, appPrompt } from '../utils/appDialog';
import BaseModal, { ModalBody, ModalHeader } from '../components/modals/BaseModal';
import { AdminOpsShell, AdminOpsMetrics, AdminOpsPriority, AdminOpsTabs, AdminOpsPanel, AdminOpsButton, AdminOpsRefresh, AdminOpsEmpty } from '../components/admin/AdminOperationsSurface';

const LABELS = { '': 'Toutes', pending: 'En attente', approved: 'Publiées', rejected: 'Refusées', hidden: 'Masquées', deleted: 'Supprimées' };
const count = (value) => value == null ? '—' : Number(value).toLocaleString('fr-FR');
const options = { headers: { 'x-skip-cache': '1' } };

export default function AdminProductVideos() {
  const { showToast } = useToast();
  const sequence = useRef(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(null);
  const [items, setItems] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [reports, setReports] = useState(null);
  const [params,setParams]=useSearchParams();
  const videoId=/^[a-f0-9]{24}$/i.test(params.get('videoId')||'')?params.get('videoId'):'';
  const reportId=/^[a-f0-9]{24}$/i.test(params.get('reportId')||'')?params.get('reportId'):'';
  const [filter, setFilter] = useState('pending');
  const [tab, setTab] = useState(params.get('tab')==='reports'?'reports':'videos');
  const clearTarget=()=>setParams(prev=>{const next=new URLSearchParams(prev);next.delete('videoId');next.delete('reportId');return next},{replace:true});
  const [loading, setLoading] = useState(true);
  const [auxLoading, setAuxLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [preview, setPreview] = useState(null);

  const load = useCallback(async () => {
    const token = ++sequence.current;
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/product-videos/admin', { ...options, params:videoId?{videoId,limit:50,page:1}:{status:filter||undefined,limit:50,page} });
      if (token !== sequence.current) return;
      setItems(data?.items || []);
      setTotal(data?.total ?? null);
      const lastPage = Math.max(1, data?.pages || 1);
      setPages(lastPage);
      if (page > lastPage) setPage(lastPage);
    } catch (err) {
      if (token === sequence.current) setError(err.response?.data?.message || 'Impossible de charger les vidéos.');
    } finally {
      if (token === sequence.current) setLoading(false);
    }
  }, [filter, page,videoId]);
  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);

  const loadAux = useCallback(async (section) => {
    if (section === 'videos') return;
    setAuxLoading(true);
    try {
      const { data } = await api.get(section === 'reports' ? '/product-videos/admin/reports' : '/product-videos/admin/analytics', {...options,params:section==='reports'&&reportId?{reportId}:undefined});
      if (section === 'reports') setReports(data?.items || []);
      else setAnalytics(data || {});
    } catch (err) {
      showToast(err.response?.data?.message || 'Impossible de charger cette section.', { variant: 'error' });
    } finally { setAuxLoading(false); }
  }, [showToast,reportId]);
  useEffect(() => { if (tab === 'reports' && reports === null) loadAux(tab); if (tab === 'analytics' && analytics === null) loadAux(tab); }, [tab, reports, analytics, loadAux]);

  const changeFilter = (value) => { if(videoId||reportId)clearTarget();setPage(1); setFilter(value); setTab('videos'); };
  const moderate = async (video, action, reason = '') => {
    if (busyId) return false;
    if (action === 'ban_seller' && !(await appConfirm('Suspendre ce vendeur et masquer la vidéo ?'))) return false;
    if (action === 'delete' && !(await appConfirm('Supprimer définitivement cette vidéo, ses commentaires et statistiques ? Cette action est irréversible.'))) return false;
    if (action === 'reject') {
      reason = await appPrompt('Motif du refus envoyé au vendeur', 'Contenu non conforme aux règles vidéo HDMarket');
      if (!reason?.trim()) return false;
    }
    setBusyId(video._id);
    try {
      const { data } = await api.patch(`/product-videos/admin/${video._id}`, { action, reason });
      if (action === 'delete') {
        setItems(current => current.filter(item => item._id !== video._id));
        setReports(current => current?.filter(report => report.video?._id !== video._id) ?? null);
        setPreview(current => current?._id === video._id ? null : current);
      } else {
        // Mutation response has raw ids. Keep already populated seller/product for display.
        const merge = item => ({ ...item, ...data, product: item.product, seller: item.seller });
        setItems(current => current.map(item => item._id === video._id ? merge(item) : item).filter(item => !filter || item.status === filter));
        setPreview(current => current?._id === video._id ? merge(current) : current);
      }
      setAnalytics(null);
      await load();
      showToast('Action de modération appliquée.', { variant: 'success' });
      return true;
    } catch (err) {
      showToast(err.response?.data?.message || 'Action impossible.', { variant: 'error' });
      return false;
    } finally { setBusyId(''); }
  };
  const resolveReport = async (report, status) => {
    try {
      await api.patch(`/product-videos/admin/reports/${report._id}`, { status, resolution: status === 'resolved' ? 'Traité par la modération' : 'Signalement non retenu' });
      await loadAux('reports');
      setAnalytics(null);
      showToast('Signalement clôturé.', { variant: 'success' });
    } catch (err) { showToast(err.response?.data?.message || 'Action impossible.', { variant:'error' }); }
  };
  const renderActions = video => <div className="flex flex-wrap gap-2">
    {video.status !== 'approved' ? <AdminOpsButton primary disabled={!!busyId || loading} onClick={()=>moderate(video,'approve')}>Approuver</AdminOpsButton> : <AdminOpsButton disabled={!!busyId || loading} onClick={()=>moderate(video,'hide','Masquée par la modération')}>Masquer</AdminOpsButton>}
    {video.status === 'pending' && <AdminOpsButton disabled={!!busyId || loading} onClick={()=>moderate(video,'reject')}>Refuser</AdminOpsButton>}
  </div>;

  return <AdminOpsShell page="videos" title="HDMarket Videos" description="Examinez les vidéos, traitez les signalements et suivez leurs performances." actions={<AdminOpsRefresh loading={tab==='videos'?loading:auxLoading} onClick={()=>tab==='videos'?load():loadAux(tab)}/>}>
    <AdminOpsMetrics items={[
      {label:'Vidéos en attente',value:count(analytics?.pending ?? (filter==='pending'?total:null)),tone:'amber',onClick:()=>changeFilter('pending')},
      {label:'Toutes les vidéos',value:count(analytics?.videos ?? (filter===''?total:null)),onClick:()=>changeFilter('')},
      {label:'Signalements ouverts',value:count(analytics?.reports),onClick:()=>setTab('reports')}
    ]}/>
    {filter==='pending' && total>0 && <AdminOpsPriority title={`${total} vidéo(s) à examiner`} description="Vérifiez le contenu avant de le publier."/>}
    {(videoId||reportId)&&<button className="min-h-11 text-sm font-semibold text-orange-700" onClick={()=>{clearTarget();setReports(null)}}>Retour à la file</button>}
    <AdminOpsTabs items={[{value:'videos',label:'Vidéos'},{value:'reports',label:'Signalements',count:analytics?.reports},{value:'analytics',label:'Performance'}]} value={tab} onChange={setTab}/>
    {tab==='videos' && <AdminOpsPanel title="File de modération" description={total==null?'Chargement…':`${total} résultat(s)`}>
      <AdminOpsTabs label="Statut vidéo" items={Object.entries(LABELS).map(([value,label])=>({value,label}))} value={filter} onChange={changeFilter}/>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      <div aria-busy={loading} className="divide-y divide-neutral-200 dark:divide-white/10">
        {loading && !items.length && <p role="status" className="py-6 text-sm">Chargement des vidéos…</p>}
        {!loading && !items.length && !error && <AdminOpsEmpty message="Aucune vidéo dans cette file."/>}
        {items.map(video=><article key={video._id} className="py-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
          <div className="flex gap-3 min-w-0"><button type="button" aria-label={`Prévisualiser ${video.product?.title || 'la vidéo'}`} onClick={()=>setPreview(video)} className="relative h-24 w-16 shrink-0 rounded-lg overflow-hidden bg-neutral-900">
            {(video.thumbnailUrl || video.product?.images?.[0]) && <img src={video.thumbnailUrl || video.product?.images?.[0]} alt="" className="h-full w-full object-cover" loading="lazy"/>}
            <PlayIcon className="absolute inset-0 m-auto h-8 w-8 rounded-full bg-black/60 text-white p-1"/>
          </button><div className="min-w-0"><h3 className="font-semibold break-words">{video.product?.title || 'Produit supprimé'}</h3>
            <p className="text-sm text-neutral-500 break-words">{video.seller?.shopName || video.seller?.name || 'Vendeur indisponible'}</p>
            <p className="text-xs mt-1">{LABELS[video.status] || video.status}{video.featured?' · En avant':''}{video.sponsored?' · Sponsorisé':''}</p>
            <p className="text-xs text-neutral-500 mt-1">{count(video.counters?.views)} vues · {count(video.counters?.productClicks)} clics</p>
          </div></div>
          <div className="flex flex-wrap gap-2"><AdminOpsButton onClick={()=>setPreview(video)}>Détails</AdminOpsButton>{renderActions(video)}</div>
        </article>)}
      </div>
      <div className="flex flex-wrap justify-between items-center gap-2 pt-3"><span>Page {page} / {pages}</span><div className="flex gap-2"><AdminOpsButton disabled={loading||page<=1} onClick={()=>setPage(p=>p-1)}>Précédent</AdminOpsButton><AdminOpsButton disabled={loading||page>=pages} onClick={()=>setPage(p=>p+1)}>Suivant</AdminOpsButton></div></div>
    </AdminOpsPanel>}
    {tab==='reports' && <AdminOpsPanel title="Signalements ouverts" description={reports?.length===100?'100 signalements les plus récents':reports==null?'Chargement…':`${reports.length} signalement(s) affiché(s)`}>
      {!auxLoading && reports?.length===0 && <AdminOpsEmpty message="Aucun signalement ouvert."/>}
      {reports?.map(report=><article key={report._id} className="border-b border-neutral-200 py-3 space-y-2">
        <p className="text-xs text-red-700">{report.category}</p><h3 className="font-semibold">{report.video?.product?.title || 'Vidéo'}</h3>
        <p className="text-sm break-words">{report.reason || 'Aucun détail fourni.'}</p><p className="text-xs text-neutral-500 break-words">Signalé par {report.reporter?.name || report.reporter?.email || 'Utilisateur'}</p>
        <div className="flex flex-wrap gap-2">{report.video?._id && <AdminOpsButton onClick={()=>setPreview(report.video)}>Examiner</AdminOpsButton>}<AdminOpsButton onClick={()=>resolveReport(report,'dismissed')}>Classer</AdminOpsButton><AdminOpsButton disabled={!!busyId || !report.video?._id} onClick={async()=>{if(await moderate(report.video,'hide','Masquée après signalement')) await resolveReport(report,'resolved');}}>Masquer et résoudre</AdminOpsButton></div>
      </article>)}
    </AdminOpsPanel>}
    {tab==='analytics' && <AdminOpsPanel title="Performance du catalogue vidéo">
      <AdminOpsMetrics items={[['Vues','views'],['Complétions','completions'],['Clics produit','productClicks'],['Ajouts panier','addToCarts'],['Sponsorisé','sponsored'],['Publiées','approved']].map(([label,key])=>({label,value:count(analytics?.[key])}))}/>
    </AdminOpsPanel>}
    <BaseModal isOpen={!!preview} onClose={()=>setPreview(null)} mobileSheet size="lg" ariaLabel="Détail vidéo">
      {preview && <><ModalHeader title={preview.product?.title || 'Détail vidéo'} subtitle={preview.seller?.shopName || preview.seller?.name} onClose={()=>setPreview(null)}/>
      <ModalBody><div className="space-y-4">
        {preview.videoUrl ? <video key={preview._id} src={preview.videoUrl} poster={preview.thumbnailUrl} controls playsInline preload="metadata" className="mx-auto max-h-[45vh] w-full rounded-lg bg-black" /> : <p>Fichier vidéo indisponible.</p>}
        <p className="text-sm break-words">{preview.caption || 'Sans légende'}</p>
        {preview.moderationReason && <p className="text-sm break-words">Motif : {preview.moderationReason}</p>}
        {renderActions(preview)}
        <div className="flex flex-wrap gap-2"><AdminOpsButton disabled={!!busyId} onClick={()=>moderate(preview,preview.featured?'unfeature':'feature')}>{preview.featured?'Retirer sélection':'Mettre en avant'}</AdminOpsButton><AdminOpsButton disabled={!!busyId} onClick={()=>moderate(preview,preview.sponsored?'unsponsor':'sponsor')}>{preview.sponsored?'Retirer sponsor':'Sponsoriser'}</AdminOpsButton></div>
        <div className="flex flex-wrap gap-2 border-t pt-3"><AdminOpsButton disabled={!!busyId} className="text-red-700" onClick={()=>moderate(preview,'ban_seller','Contenu vidéo non conforme')}>Suspendre le vendeur</AdminOpsButton><AdminOpsButton disabled={!!busyId} className="text-red-700" onClick={()=>moderate(preview,'delete','Suppression administrative')}>Supprimer définitivement</AdminOpsButton></div>
      </div></ModalBody></>}
    </BaseModal>
  </AdminOpsShell>;
}
