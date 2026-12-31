import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowPathIcon, BuildingStorefrontIcon, CheckCircleIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon, DocumentDuplicateIcon, ExclamationCircleIcon, FunnelIcon, MagnifyingGlassIcon, WalletIcon, XMarkIcon } from '@heroicons/react/24/outline';
import api from '../services/api';
import AuthContext from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { appConfirm } from '../utils/appDialog';
import BaseModal, { ModalBody, ModalFooter, ModalHeader } from '../components/modals/BaseModal';
import { formatPayoutAmount, normalizeAdminPayoutFilters } from '../utils/sellerPayoutFilters';

const STATUS_CONFIG = {
  CREATED: { label: 'Créé', tone: 'processing', icon: ClockIcon },
  PROCESSING: { label: 'En traitement', tone: 'processing', icon: ClockIcon },
  ENQUEUED: { label: 'Chez l’opérateur', tone: 'processing', icon: ClockIcon },
  COMPLETED: { label: 'Versé · confirmé', tone: 'completed', icon: CheckCircleIcon },
  FAILED: { label: 'Échoué', tone: 'failed', icon: ExclamationCircleIcon },
  NEEDS_ATTENTION: { label: 'À vérifier', tone: 'failed', icon: ExclamationCircleIcon },
  CANCELLED: { label: 'Annulé', tone: 'neutral', icon: XMarkIcon }
};
const REFRESHABLE = ['CREATED', 'PROCESSING', 'ENQUEUED', 'NEEDS_ATTENTION'];
const PROVIDER_OPTIONS = [
  { value: 'all', label: 'Tous les opérateurs' },
  { value: 'MTN_MOMO_COG', label: 'MTN MoMo' },
  { value: 'AIRTEL_COG', label: 'Airtel Money' }
];
const TONES = {
  processing: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
  completed: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
  failed: 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200',
  neutral: 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
};
const SURFACE = 'min-w-0 rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950';
const BUTTON = 'inline-flex !min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-neutral-800 transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100 dark:hover:bg-neutral-900';
const PRIMARY = 'inline-flex !min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg bg-[#d95b08] px-3 py-2 text-sm font-semibold text-white transition hover:bg-[#b64a04] disabled:cursor-not-allowed disabled:opacity-50';
const FIELD = 'min-h-11 min-w-0 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900 outline-none focus:border-[#e85d00] dark:border-neutral-700 dark:bg-neutral-900 dark:text-white';
const formatCount = value => Number.isFinite(value) && value >= 0 ? value.toLocaleString('fr-FR') : '—';
const formatDateTime = value => {
  if (!value) return 'Non renseigné';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Non renseigné';
  return date.toLocaleString('fr-FR', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });
};
const providerLabel = provider => ({
  MTN_MOMO_COG: 'MTN MoMo', AIRTEL_COG: 'Airtel Money'
})[provider] || provider || 'Opérateur inconnu';
const failureMessage = value => typeof value === 'string' ? value : value
  ? String(value.failureMessage || value.message || value.failureCode || 'Échec signalé sans précision.')
  : '';
const sellerName = payout => payout.seller?.shopName || payout.seller?.name || 'Boutique non renseignée';
const shortRef = value => value ? `#${String(value).slice(-12)}` : 'Référence non renseignée';
const emptySummary = { total: null, attention: null, processing: null, completed: null, cancelled: null, completedAmounts: [] };

function StatusBadge({ status }) {
  const config = STATUS_CONFIG[status] || { label: status || 'Inconnu', tone: 'neutral', icon: ExclamationCircleIcon };
  const Icon = config.icon;
  return <span className={`inline-flex max-w-full items-start gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold ${TONES[config.tone]}`}>
    <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0 break-words">{config.label}</span>
  </span>;
}

function Kpi({ label, value, description, tone, onClick, active }) {
  return <button type="button" aria-pressed={active} onClick={onClick}
    className={`${SURFACE} p-3 text-left transition hover:border-orange-300 md:p-4 ${active ? 'border-[#e85d00] dark:border-orange-400' : ''}`}>
    <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">{label}</p>
    <p className={`mt-2 break-words text-2xl font-extrabold tabular-nums ${tone || 'text-neutral-950 dark:text-white'}`}>{formatCount(value)}</p>
    <p className="mt-1 break-words text-[11px] leading-4 text-neutral-500 dark:text-neutral-400">{description}</p>
  </button>;
}

function DetailValue({ label, children }) {
  return <div className="min-w-0">
    <dt className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{label}</dt>
    <dd className="mt-1 break-words text-sm font-semibold text-neutral-900 dark:text-neutral-100">{children}</dd>
  </div>;
}

function PayoutDetails({ payout, onClose, busy, canAct, uncertain, onAction, onCopy }) {
  const settlements = Array.isArray(payout?.settlements) ? payout.settlements.filter(Boolean) : [];
  const failure = failureMessage(payout?.failureReason);
  const canRefresh = REFRESHABLE.includes(payout?.status) || (payout?.status === 'FAILED' && uncertain);
  const canRetry = payout?.status === 'FAILED' && !uncertain;
  return <BaseModal isOpen={Boolean(payout)} onClose={busy ? () => {} : onClose} size="lg" mobileSheet closeOnEsc={!busy} closeOnBackdrop={!busy} ariaLabel="Détails du versement">
    {payout ? <>
      <ModalHeader title="Détails du versement" subtitle={sellerName(payout)} onClose={busy ? undefined : onClose} />
      <ModalBody className="space-y-4">
        <div className={`${SURFACE} p-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusBadge status={payout.status} />
            <p className="min-w-0 break-words text-xl font-extrabold text-neutral-950 dark:text-white">{formatPayoutAmount(payout.amount, payout.currency)}</p>
          </div>
          <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">{payout.status === 'COMPLETED' ? 'Montant confirmé par le prestataire' : 'Montant du versement demandé'}</p>
          {failure && <p className="mt-3 break-words rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200">{failure}</p>}
          {uncertain && <p role="alert" className="mt-3 text-sm font-semibold text-amber-800 dark:text-amber-200">Le résultat de l’action précédente n’est pas confirmé. Vérifiez le statut avant toute nouvelle tentative.</p>}
        </div>
        <dl className={`${SURFACE} grid grid-cols-1 gap-4 p-4 sm:grid-cols-2`}>
          <DetailValue label="Identifiant du versement">
            <span className="flex items-start gap-1.5"><code className="min-w-0 break-all text-xs">{payout.payoutId || 'Non renseigné'}</code>
              {payout.payoutId && <button type="button" aria-label="Copier l’identifiant du versement" onClick={() => onCopy(payout.payoutId)} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-neutral-200 dark:border-neutral-700"><DocumentDuplicateIcon className="h-4 w-4" /></button>}
            </span>
          </DetailValue>
          <DetailValue label="Transaction opérateur"><code className="break-all text-xs">{payout.providerTransactionId || 'Pas encore attribuée'}</code></DetailValue>
          <DetailValue label="Opérateur">{providerLabel(payout.provider)}</DetailValue>
          <DetailValue label="Numéro de destination">{payout.phoneNumber || 'Non renseigné'}</DetailValue>
          <DetailValue label="Créé le">{formatDateTime(payout.createdAt)}</DetailValue>
          <DetailValue label="Demande initiée">{formatDateTime(payout.initiatedAt)}</DetailValue>
          <DetailValue label="Dernier contrôle PawaPay">{formatDateTime(payout.lastProviderStatusCheckAt)}</DetailValue>
          <DetailValue label="Date de confirmation ou d’échec">{formatDateTime(payout.status === 'COMPLETED' ? payout.completedAt : payout.failedAt)}</DetailValue>
          <DetailValue label="Identité du vendeur">{payout.seller?.name || 'Non renseignée'}</DetailValue>
          <DetailValue label="E-mail vendeur">{payout.seller?.email || 'Non renseigné'}</DetailValue>
        </dl>
        <section className={`${SURFACE} p-4`} aria-label="Règlements inclus">
          <h3 className="text-sm font-bold text-neutral-950 dark:text-white">Règlements inclus ({settlements.length})</h3>
          {settlements.length ? <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
            {settlements.map((item, index) => <li key={item._id || index} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
              <span className="min-w-0 break-all text-neutral-600 dark:text-neutral-300">Commande {item.order?._id ? '#' + String(item.order._id).slice(-8).toUpperCase() : index + 1}</span>
              <span className="min-w-0 break-words font-semibold text-neutral-950 dark:text-white">{formatPayoutAmount(item.netAmount, item.currency || payout.currency)}</span>
            </li>)}
          </ul> : <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">Aucun règlement renseigné.</p>}
        </section>
        {(canRetry || canRefresh) && <p className="text-xs leading-5 text-neutral-500 dark:text-neutral-400">Vérifiez les références, la destination et le statut avant toute action. Une relance crée une nouvelle demande auprès de PawaPay. Aucune tentative n’est lancée automatiquement depuis cet écran.</p>}
        {!canAct && <p className="text-xs text-neutral-500 dark:text-neutral-400">L’aperçu est en lecture seule tant que les données ne sont pas confirmées par le serveur.</p>}
      </ModalBody>
      <ModalFooter className="flex flex-wrap gap-2">
        {canRefresh && <button type="button" disabled={busy || !canAct} className={`${BUTTON} flex-1`} onClick={() => onAction(payout, 'refresh')}>
          <ArrowPathIcon className={`h-4 w-4 shrink-0 ${busy ? 'animate-spin' : ''}`} /> Vérifier chez PawaPay
        </button>}
        {canRetry && <button type="button" disabled={busy || !canAct} className={`${PRIMARY} flex-1`} onClick={() => onAction(payout, 'retry')}>Relancer le versement</button>}
        {!canRefresh && !canRetry && <button type="button" className={`${BUTTON} w-full`} onClick={onClose}>Fermer</button>}
      </ModalFooter>
    </> : null}
  </BaseModal>;
}

export default function AdminSellerPayouts() {
  const { user } = useContext(AuthContext);
  const [searchParams] = useSearchParams();
  const countryId = String(searchParams.get('countryId') || '');
  const scopeKey = JSON.stringify([
    String(user?._id || user?.id || ''), user?.role || '', Boolean(user?.canVerifyPayments),
    [...(user?.permissions || [])].sort(), [...(user?.adminCountryIds || [])].sort(), countryId
  ]);
  return <PayoutWorkspace key={scopeKey} user={user} countryId={countryId} scopeKey={scopeKey} />;
}

function PayoutWorkspace({ user, countryId, scopeKey }) {
  const { showToast } = useToast();
  const client = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => normalizeAdminPayoutFilters(searchParams), [searchParams]);
  const { search, status, provider, sort, page } = filters;
  const [settledSearch, setSettledSearch] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => setSettledSearch(search), 320);
    return () => clearTimeout(timer);
  }, [search]);
  const searchPending = settledSearch !== search;
  const [showFilters, setShowFilters] = useState(provider !== 'all' || sort !== 'newest');
  const [selectedId, setSelectedId] = useState('');
  const [action, setAction] = useState('');
  const actionLock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const uncertainKey = ['admin-payout-uncertain', String(user?._id || user?.id || '')];
  const [uncertainIds, setUncertainIds] = useState(() => new Set(client.getQueryData(uncertainKey) || []));
  useEffect(() => { client.setQueryData(uncertainKey, Array.from(uncertainIds)); }, [client, scopeKey, uncertainIds]);
  const [summarySnapshot, setSummarySnapshot] = useState(null);
  const queryKey = ['admin', 'seller-payouts', scopeKey];
  const requestConfig = {
    skipCache: true,
    silentGlobalError: true,
    ...(user?.token ? { matchesAuthSession: token => token === user.token } : {}),
    headers: { 'x-skip-cache': '1' }
  };
  const pageKey = [...queryKey, { page, search: settledSearch, status, provider, sort }];
  const query = useQuery({
    queryKey: pageKey,
    enabled: Boolean(user?._id || user?.id) && !searchPending,
    queryFn: async ({ signal }) => {
      const { data } = await api.get('/payments/pawapay/payouts', {
        ...requestConfig, signal,
        params: { paginated: 1, page, limit: 20, status, provider, sort, search: settledSearch, ...(countryId ? { countryId } : {}) }
      });
      if (!Array.isArray(data?.payouts) || !data?.pagination || !data?.summary) {
        throw new Error('Les compteurs complets des versements ne sont pas encore disponibles.');
      }
      return data;
    },
    staleTime: 15_000,
    gcTime: 120_000,
    refetchOnMount: 'always',
    meta: { silentGlobalError: true }
  });
  useEffect(() => {
    if (query.isSuccess && query.data?.summary && !searchPending) setSummarySnapshot(query.data.summary);
  }, [query.isSuccess, query.data, searchPending]);
  const summary = (!searchPending ? query.data?.summary : undefined) || summarySnapshot || emptySummary;
  const pagination = !searchPending ? query.data?.pagination : null;
  const payouts = !searchPending ? query.data?.payouts || [] : [];
  const waiting = searchPending || (query.isPending && !query.isError);
  const canAct = query.isSuccess && !query.isFetching && !searchPending && !query.isError;
  const error = query.isError && !searchPending ? query.error?.response?.data?.message || query.error?.message || 'Impossible de charger les versements.' : null;
  const isHistory = ['history', 'completed', 'cancelled', 'COMPLETED', 'CANCELLED'].includes(status);
  const selected = payouts.find(payout => payout.payoutId === selectedId) || null;
  const canOpenPawaPay = user?.role === 'founder' || user?.role === 'admin';

  const syncUrl = patch => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, value]) => {
      if (!value || value === 'all' || (key === 'sort' && value === 'newest') || (key === 'page' && Number(value) === 1)) next.delete(key);
      else next.set(key, String(value));
    });
    setSearchParams(next, { replace: true });
  };
  const changeFilter = (key, value) => {
    setSelectedId('');
    syncUrl({ [key]: value, page: 1 });
  };
  const reset = () => {
    setSelectedId('');
    syncUrl({ status: 'all', provider: 'all', sort: 'newest', search: '', page: 1 });
  };
  useEffect(() => {
    if (pagination?.pages && page > pagination.pages) syncUrl({ page: pagination.pages });
    // Only act on a response corresponding to the current settled filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pagination?.pages]);
  const refresh = () => query.refetch();

  const runAction = async (payout, type) => {
    if (!canAct || actionLock.current || !payout?.payoutId) return;
    if (type === 'retry' && (payout.status !== 'FAILED' || uncertainIds.has(payout.payoutId))) return;
    if (type === 'refresh' && !REFRESHABLE.includes(payout.status) && !(payout.status === 'FAILED' && uncertainIds.has(payout.payoutId))) return;
    actionLock.current = true;
    setAction(type);
    let requestSent = false;
    try {
      if (type === 'retry' && !(await appConfirm(
        `Relancer le versement de ${formatPayoutAmount(payout.amount, payout.currency)} vers ${payout.phoneNumber || 'le compte enregistré'} ? Vérifiez au préalable les références et la destination. Une nouvelle demande sera envoyée à PawaPay.`
      ))) return;
      if (!mounted.current) return;
      // A subsequent fetch may have started while the confirmation dialog
      // was open. The confirmed payout must still match the loaded server
      // record exactly; otherwise do not submit on the old snapshot.
      const currentState = client.getQueryState(pageKey);
      const currentPayout = currentState?.data?.payouts?.find(record => record.payoutId === payout.payoutId);
      if (currentState?.fetchStatus !== 'idle' || currentState?.status !== 'success' || !currentPayout ||
          ['status', 'amount', 'currency', 'provider', 'phoneNumber'].some(field => currentPayout[field] !== payout[field]) ||
          (typeof navigator !== 'undefined' && !navigator.onLine)) {
        showToast('Les données du versement doivent être actualisées avant cette action.', { variant: 'error' });
        return;
      }
      const suffix = type === 'retry' ? 'retry' : 'refresh';
      requestSent = true;
      await api.post(`/payments/pawapay/payouts/${encodeURIComponent(payout.payoutId)}/${suffix}`, {}, requestConfig);
      if (!mounted.current) return;
      setUncertainIds(current => { const next = new Set(current); next.delete(payout.payoutId); return next; });
      showToast(type === 'retry' ? 'Nouvelle tentative demandée. Le versement reste à confirmer.' : 'Statut PawaPay actualisé.', { variant: 'success' });
      setSelectedId('');
    } catch (e) {
      if (mounted.current) {
        // A timeout/connection failure may hide an already committed action.
        // Do not requeue or retry it automatically.
        const responseStatus = Number(e?.response?.status);
        const uncertain = requestSent && (e?.possiblyCommitted || e?.isTimeout || !responseStatus || responseStatus >= 500 || responseStatus === 408);
        if (uncertain) setUncertainIds(current => new Set([...current, payout.payoutId]));
        showToast(uncertain ? 'Résultat non confirmé. Vérifiez le statut avant une nouvelle tentative.' : e.response?.data?.message || 'Action impossible.', { variant: 'error' });
      }
    } finally {
      try {
        if (requestSent && mounted.current) await client.invalidateQueries({ queryKey });
      } finally {
        if (mounted.current) setAction('');
        actionLock.current = false;
      }
    }
  };
  const copyReference = async reference => {
    try { await navigator.clipboard.writeText(reference); showToast('Référence copiée.', { variant: 'success' }); }
    catch { showToast('Impossible de copier la référence.', { variant: 'error' }); }
  };

  const kpis = [
    { label: 'À traiter', value: summary.attention, description: 'Échecs ou vérifications', tone: 'text-[#b74c05] dark:text-orange-300', status: 'attention' },
    { label: 'En cours', value: summary.processing, description: 'Confirmation attendue', status: 'processing' },
    { label: 'Versés', value: summary.completed, description: summary.completedAmounts?.length === 1 ? formatPayoutAmount(summary.completedAmounts[0].amount, summary.completedAmounts[0].currency) : 'Confirmés par le prestataire', tone: 'text-emerald-700 dark:text-emerald-300', status: 'completed' },
    { label: 'Annulés', value: summary.cancelled, description: 'Historique', status: 'cancelled' }
  ];
  const countsByStatus = { all: summary.total, attention: summary.attention, processing: summary.processing, completed: summary.completed, cancelled: summary.cancelled, history: summary.completed != null && summary.cancelled != null ? summary.completed + summary.cancelled : null };
  const chips = isHistory ? [['history','Historique'],['completed','Versés'],['cancelled','Annulés']]
    : [['all','Tous'],['attention','À traiter'],['processing','En cours'],['completed','Versés'],['cancelled','Annulés']];
  const filtered = status !== 'all' || provider !== 'all' || sort !== 'newest' || Boolean(search);
  const label = pagination?.total != null
    ? `${formatCount(pagination.total)} versement${pagination.total === 1 ? '' : 's'} ${filtered ? 'correspondant aux filtres' : 'dans le périmètre autorisé'}`
    : 'Versements du périmètre autorisé';
  return <div data-admin-seller-payouts className="mx-auto min-w-0 max-w-7xl space-y-4 p-3 text-neutral-950 dark:text-white sm:p-6">
    <header className="flex min-w-0 items-start justify-between gap-3 !bg-transparent">
      <div className="min-w-0"><h1 className="break-words text-[26px] font-extrabold tracking-tight md:text-[30px]">Versements vendeurs</h1>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">Suivez les opérations et leur confirmation PawaPay.</p>
      </div>
      <button type="button" className={`${BUTTON} h-11 w-11 shrink-0 px-0 sm:w-auto sm:px-3`} aria-label="Actualiser les versements" disabled={query.isFetching || searchPending || Boolean(action)} onClick={refresh}>
        <ArrowPathIcon className={`h-5 w-5 shrink-0 ${query.isFetching ? 'animate-spin' : ''}`} /><span className="hidden sm:inline">Actualiser</span>
      </button>
    </header>
    <section aria-label="Compteurs des versements" className="grid min-w-0 grid-cols-2 gap-2.5 lg:grid-cols-4">
      {kpis.map(kpi => <Kpi key={kpi.status} {...kpi} active={status === kpi.status} onClick={() => changeFilter('status', kpi.status)} />)}
    </section>
    {summary.completedAmounts?.length > 1 && <div className={`${SURFACE} flex flex-wrap items-center gap-2 px-3 py-2 text-xs`}>
      <span className="font-semibold">Montants confirmés par devise :</span>
      {summary.completedAmounts.map(entry => <span key={entry.currency || 'unknown'} className="break-words rounded-md bg-neutral-50 px-2 py-1 font-bold dark:bg-neutral-900">{formatPayoutAmount(entry.amount, entry.currency)}</span>)}
    </div>}
    {summary.attention > 0 && <section className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50 px-3 py-3 text-[#8c400f] dark:border-orange-900 dark:bg-orange-950/30 dark:text-orange-200 sm:px-4">
      <div className="min-w-0 flex-1"><p className="text-sm font-bold">{formatCount(summary.attention)} versement{summary.attention > 1 ? 's' : ''} à examiner</p><p className="mt-1 text-xs">Vérifiez les détails avant toute nouvelle tentative.</p></div>
      <button type="button" className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-bold" onClick={() => changeFilter('status', 'attention')}>Examiner <ChevronRightIcon className="h-4 w-4" /></button>
    </section>}
    <section className={SURFACE}>
      <nav aria-label="Navigation des versements" className="flex flex-wrap gap-x-4 border-b border-neutral-200 px-3 dark:border-neutral-800 sm:px-4">
        <button type="button" aria-pressed={!isHistory} onClick={() => changeFilter('status', 'all')} className={`!min-h-12 !rounded-none !bg-transparent border-b-2 text-sm font-semibold ${!isHistory ? 'border-[#e85d00] text-[#b74c05] dark:text-orange-300' : 'border-transparent text-neutral-600 dark:text-neutral-300'}`}>Versements</button>
        <Link to={canOpenPawaPay ? '/admin/pawapay' : '/admin/payment-verification'} className="inline-flex !min-h-12 !rounded-none items-center border-b-2 border-transparent text-sm font-semibold text-neutral-600 dark:text-neutral-300">{canOpenPawaPay ? 'Centre PawaPay' : 'Paiements'}</Link>
        <button type="button" aria-pressed={isHistory} onClick={() => changeFilter('status', 'history')} className={`!min-h-12 !rounded-none !bg-transparent border-b-2 text-sm font-semibold ${isHistory ? 'border-[#e85d00] text-[#b74c05] dark:text-orange-300' : 'border-transparent text-neutral-600 dark:text-neutral-300'}`}>Historique</button>
      </nav>
      <div className="space-y-3 p-3 sm:p-4">
        <div className="flex min-w-0 items-center gap-2">
          <label className="relative min-w-0 flex-1"><span className="sr-only">Rechercher un versement</span><MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" /><input type="search" maxLength={200} value={search} onChange={e => changeFilter('search', e.target.value)} placeholder="Référence ou vendeur…" className={`${FIELD} pl-9`} /></label>
          <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(value => !value)} className={`${BUTTON} shrink-0`}><FunnelIcon className="h-4 w-4 shrink-0" />Filtres</button>
        </div>
        {showFilters && <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="min-w-0 space-y-1"><span className="text-xs font-medium">Opérateur</span><select className={FIELD} value={provider} onChange={e => changeFilter('provider', e.target.value)}>{PROVIDER_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          <label className="min-w-0 space-y-1"><span className="text-xs font-medium">Trier les versements</span><select className={FIELD} value={sort} onChange={e => changeFilter('sort', e.target.value)}><option value="newest">Plus récents</option><option value="oldest">Plus anciens</option></select></label>
        </div>}
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Statut des versements">
          {chips.map(([value, name]) => <button type="button" key={value} aria-pressed={status === value} onClick={() => changeFilter('status', value)}
            className={`min-h-11 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${status === value ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900' : 'border-neutral-200 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300'}`}>
            {name} {formatCount(countsByStatus[value])}
          </button>)}
          {filtered && <button type="button" className="min-h-11 px-2 text-xs font-semibold text-neutral-600 underline dark:text-neutral-300" onClick={reset}>Réinitialiser</button>}
        </div>
        <p aria-live="polite" className="text-xs text-neutral-600 dark:text-neutral-400">{label}{query.isFetching && !waiting ? ' · Actualisation…' : error && summarySnapshot ? ' · Dernière réponse connue' : ''}</p>
        {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"><span className="min-w-0 break-words">{error}</span><button type="button" className={BUTTON} onClick={refresh}>Réessayer</button></div>}
      </div>
      {waiting ? <div role="status" className="space-y-3 p-3 sm:p-4"><span className="sr-only">Chargement des versements…</span>{[1,2,3].map(n => <div key={n} className="h-24 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" />)}</div>
        : payouts.length ? <div aria-busy={query.isFetching} className="min-w-0 divide-y divide-neutral-100 dark:divide-neutral-800">
          <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 bg-neutral-50 px-4 py-3 text-xs font-semibold text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400 xl:grid">
            <span>Vendeur / référence</span><span>Montant</span><span>Opérateur / date</span><span>Statut</span><span>Action</span>
          </div>
          {payouts.map(payout => <article key={payout.payoutId || payout._id} data-payout-id={payout.payoutId} className="min-w-0 space-y-3 border-t border-neutral-100 p-3 dark:border-neutral-800 sm:p-4 xl:grid xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-center xl:gap-3 xl:space-y-0">
            <div className="flex min-w-0 items-start gap-2.5">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-neutral-100 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300"><BuildingStorefrontIcon className="h-5 w-5" /></div>
              <div className="min-w-0 flex-1"><h2 className="break-words text-sm font-bold">{sellerName(payout)}</h2><p className="mt-1 break-all text-xs text-neutral-500 dark:text-neutral-400" title={payout.payoutId}>{shortRef(payout.payoutId)}</p><p className="mt-0.5 break-words text-xs text-neutral-500 dark:text-neutral-400 xl:hidden">{providerLabel(payout.provider)} · {formatDateTime(payout.createdAt)}</p></div>
              <p className="min-w-0 max-w-[42%] break-words text-right text-sm font-extrabold tabular-nums xl:hidden">{formatPayoutAmount(payout.amount, payout.currency)}</p>
            </div>
            <p className="hidden min-w-0 break-words text-sm font-extrabold tabular-nums xl:block">{formatPayoutAmount(payout.amount, payout.currency)}</p>
            <div className="hidden min-w-0 text-sm text-neutral-600 dark:text-neutral-300 xl:block"><p className="break-words font-semibold">{providerLabel(payout.provider)}</p><p className="mt-1 break-words text-xs text-neutral-500 dark:text-neutral-400">{formatDateTime(payout.createdAt)}</p></div>
            <div className="hidden xl:block"><StatusBadge status={payout.status} /></div>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 xl:justify-end">
              <div className="xl:hidden"><StatusBadge status={payout.status} /></div>
              <button type="button" className={`shrink-0 ${payout.status === 'FAILED' || payout.status === 'NEEDS_ATTENTION' ? PRIMARY : BUTTON}`}
                aria-label={`Détails du versement ${payout.payoutId || ''}`} disabled={Boolean(action)} onClick={() => setSelectedId(payout.payoutId)}>
                {payout.status === 'FAILED' || payout.status === 'NEEDS_ATTENTION' ? 'Examiner' : REFRESHABLE.includes(payout.status) ? 'Vérifier' : 'Détails'}<ChevronRightIcon className="h-4 w-4" />
              </button>
            </div>
          </article>)}
        </div> : !error && <div className="px-4 py-9 text-center text-sm text-neutral-500 dark:text-neutral-400"><WalletIcon className="mx-auto mb-3 h-8 w-8" /><p className="font-semibold">{filtered ? 'Aucun versement ne correspond aux filtres.' : 'Aucun versement vendeur.'}</p>{filtered && <button type="button" onClick={reset} className={`${BUTTON} mt-3`}>Afficher tous les versements</button>}</div>}
      {pagination && !waiting && <footer className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-neutral-200 px-3 py-3 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-300 sm:px-4">
        <span>Page {formatCount(page)} sur {formatCount(pagination.pages)}</span>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={BUTTON} disabled={page <= 1 || query.isFetching || Boolean(action)} onClick={() => changeFilterPage(page - 1)}><ChevronLeftIcon className="h-4 w-4" />Précédent</button>
          <button type="button" className={BUTTON} disabled={page >= pagination.pages || query.isFetching || Boolean(action)} onClick={() => changeFilterPage(page + 1)}>Suivant<ChevronRightIcon className="h-4 w-4" /></button>
        </div>
      </footer>}
    </section>
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-1 text-xs leading-5 text-neutral-500 dark:text-neutral-400">
      <p className="min-w-0 flex-1">Les compteurs portent sur le périmètre autorisé. Un statut « Versé » nécessite la confirmation du prestataire.</p>
      {canOpenPawaPay && <Link to="/admin/payment-verification" className="inline-flex min-h-11 items-center gap-1 font-semibold text-neutral-600 dark:text-neutral-300">Paiements &amp; vérification <ChevronRightIcon className="h-3.5 w-3.5" /></Link>}
    </div>
    <PayoutDetails payout={selected} onClose={() => setSelectedId('')} busy={Boolean(action)} canAct={canAct} uncertain={selected ? uncertainIds.has(selected.payoutId) : false} onAction={runAction} onCopy={copyReference} />
  </div>;

  function changeFilterPage(nextPage) {
    setSelectedId('');
    syncUrl({ page: nextPage });
  }
}
