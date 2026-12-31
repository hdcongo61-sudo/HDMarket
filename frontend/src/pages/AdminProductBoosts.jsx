import React, { useContext, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowPathIcon, BoltIcon, ChevronRightIcon, MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import AuthContext from '../context/AuthContext';
import { useCountry } from '../context/CountryContext';
import { useToast } from '../context/ToastContext';
import BaseModal, { ModalBody, ModalFooter, ModalHeader } from '../components/modals/BaseModal';
import api from '../services/api';
import { PLACEHOLDER_IMAGE } from '../utils/placeholderImage';
import { formatPriceWithStoredSettings as formatPrice } from '../utils/priceFormatter';
import { appConfirm } from '../utils/appDialog';
import './adminProductBoosts.css';

const STATES = [
  ['all', 'Tous'], ['active', 'Actifs'], ['scheduled', 'Prévus'],
  ['expired', 'Expirés'], ['none', 'Sans boost']
];
const STATUS_LABEL = { active: 'Actif', scheduled: 'Programmé', expired: 'Expiré', none: 'Sans boost' };
const ENTITY = {
  product: { path: 'products', label: 'Produits', singular: 'produit', start: 'boostStartDate', end: 'boostEndDate', changed: 'boostedAt', by: 'boostedByName' },
  shop: { path: 'shops', label: 'Boutiques', singular: 'boutique', start: 'shopBoostStartDate', end: 'shopBoostEndDate', changed: 'shopBoostedAt', by: 'shopBoostedByName' }
};
const getTitle = (item, kind) => kind === 'shop' ? item.shopName || item.name || 'Boutique' : item.title || 'Produit';
const getDate = value => value ? new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const dateInput = value => {
  if (!value) return '';
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '';
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};
const dateAt = (value, end = false) => {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d, end ? 23 : 0, end ? 59 : 0, end ? 59 : 0, end ? 999 : 0);
};
const futureInput = days => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return dateInput(d);
};
const periodLabel = (item, kind) => {
  const { start, end } = ENTITY[kind];
  if (item.manualBoostStatus === 'none') return 'Aucune période';
  if (item.manualBoostStatus === 'expired') return `Fin le ${getDate(item[end])}`;
  if (item[start] && item[end]) return `${getDate(item[start])} → ${getDate(item[end])}`;
  if (item[end]) return `Jusqu’au ${getDate(item[end])}`;
  if (item[start]) return `Dès le ${getDate(item[start])} · sans fin`;
  return 'Sans date de fin';
};
const number = n => n == null ? '—' : Number(n).toLocaleString('fr-FR');
const errorMessage = (error, fallback) => error?.response?.data?.message || fallback;
const queryOptions = { staleTime: 30_000, gcTime: 120_000, meta: { silentGlobalError: true } };
const apiGet = async (url, signal, params) => (await api.get(url, { signal, params })).data;
const useDebounced = value => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), 300);
    return () => clearTimeout(timer);
  }, [value]);
  return debounced;
};
function useCandidates(scope, kind, status, q, page, enabled = true) {
  return useQuery({
    ...queryOptions,
    queryKey: [...scope, 'candidates', kind, status, q, page],
    queryFn: ({ signal }) => apiGet(`/admin/${ENTITY[kind].path}/boosts`, signal, { boostStatus: status, q, page, limit: 12 }),
    enabled, refetchInterval: enabled ? 60_000 : false
  });
}
function Status({ value }) {
  return <span className={`boost-status boost-status--${value || 'unknown'}`}>{STATUS_LABEL[value] || 'Indisponible'}</span>;
}
function Identity({ item, kind }) {
  const title = getTitle(item, kind);
  const photo = kind === 'shop' ? item.shopLogo : item.images?.[0] || item.image;
  const subtitle = kind === 'shop'
    ? item.shopAddress || 'Boutique vérifiée'
    : [item.user?.shopName || item.user?.name, Number.isFinite(Number(item.price)) && item.price != null ? formatPrice(Number(item.price)) : null].filter(Boolean).join(' · ');
  return <div className="boost-identity">
    <img src={photo || PLACEHOLDER_IMAGE} alt="" loading="lazy" onError={e => { if (e.currentTarget.getAttribute('src') !== PLACEHOLDER_IMAGE) e.currentTarget.src = PLACEHOLDER_IMAGE; }} />
    <div className="min-w-0"><div className="boost-title">{title}</div><div className="boost-muted boost-secondary">{subtitle}</div></div>
  </div>;
}
function Pagination({ pagination, page, setPage, busy }) {
  if (!pagination) return null;
  const pages = pagination.pages || 1;
  return <div className="boost-pagination">
    <span>Page {number(page)} sur {number(pages)}</span>
    <div className="flex gap-2"><button className="boost-btn" disabled={page <= 1 || busy} onClick={() => setPage(page - 1)}>‹ <span>Précédent</span></button>
      <button className="boost-btn" disabled={page >= pages || busy} onClick={() => setPage(page + 1)}>Suivant ›</button></div>
  </div>;
}
function QueryError({ query, label }) {
  if (!query.isError) return null;
  return <div role="alert" className="boost-error"><span>{errorMessage(query.error, label)}</span><button className="boost-btn" onClick={() => query.refetch()}>Réessayer</button></div>;
}
function Kpi({ label, value, detail, color }) {
  return <div className="boost-kpi"><p className="boost-muted text-xs font-semibold">{label}</p><div className={`boost-kpi-value ${color || ''}`}>{number(value)}</div><p className="boost-muted text-xs">{detail}</p></div>;
}
const initFilters = () => ({ product: { q: '', status: 'all', page: 1 }, shop: { q: '', status: 'all', page: 1 } });
export default function AdminProductBoosts() {
  const { user } = useContext(AuthContext);
  const [params] = useSearchParams();
  const { country } = useCountry();
  const sessionKey = [user?._id || user?.id, user?.role, user?.canManageBoosts, country?._id || country?.id || country?.code].join(':');
  if (params.get('status') === 'PENDING') return <Navigate to="/admin/boost-management?tab=requests&status=PENDING" replace />;
  return <BoostWorkspace key={sessionKey} user={user} scope={['admin', 'manual-boosts', sessionKey]} />;
}
function BoostWorkspace({ user, scope }) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const canManagePermissions = ['admin', 'founder'].includes(user?.role);
  const [tab, setTab] = useState('product');
  const [filters, setFilters] = useState(initFilters);
  const [editor, setEditor] = useState(null);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const kind = tab === 'shop' ? 'shop' : 'product';
  const filter = filters[kind];
  const q = useDebounced(filter.q.trim());
  const updateFilter = patch => setFilters(prev => ({ ...prev, [kind]: { ...prev[kind], ...patch } }));
  const productStats = useQuery({ ...queryOptions, queryKey: [...scope, 'summary', 'product'], refetchInterval: 60_000, queryFn: ({ signal }) => apiGet('/admin/products/boosts/stats', signal, { summary: 1 }) });
  const shopStats = useQuery({ ...queryOptions, queryKey: [...scope, 'summary', 'shop'], refetchInterval: 60_000, queryFn: ({ signal }) => apiGet('/admin/shops/boosts/stats', signal, { summary: 1 }) });
  const requests = useQuery({ ...queryOptions, queryKey: [...scope, 'paid-pending'], refetchInterval: 60_000, queryFn: ({ signal }) => apiGet('/admin/boost-requests', signal, { status: 'PENDING', page: 1, limit: 1 }) });
  const list = useCandidates(scope, kind, filter.status, q, filter.page, tab !== 'permissions' && q === filter.q.trim());
  const counts = (kind === 'product' ? productStats : shopStats).data?.statusCounts;
  const pc = productStats.data?.statusCounts, sc = shopStats.data?.statusCounts;
  const sum = name => pc?.[name] == null || sc?.[name] == null ? null : pc[name] + sc[name];
  const items = Array.isArray(list.data?.items) ? list.data.items : [];
  const pagination = list.data?.pagination;
  const searchPending = q !== filter.q.trim();
  const previousPage = pagination?.pages;
  useEffect(() => {
    if (!searchPending && previousPage && filter.page > previousPage) updateFilter({ page: previousPage });
    // updateFilter targets the current tab; pagination belongs to the current query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, filter.page, previousPage, searchPending]);
  const refresh = () => queryClient.invalidateQueries({ queryKey: scope });
  const afterSave = async () => {
    setEditor(null);
    showToast('Boost enregistré.', { variant: 'success' });
    await refresh();
  };
  return <div className="boost-workspace">
    <header className="boost-heading">
      <div><h1>Gestion des boosts</h1><p className="boost-muted">Pilotez la visibilité des annonces et des boutiques.</p></div>
      <div className="boost-heading-actions"><button className="boost-btn boost-refresh" onClick={refresh} aria-label="Actualiser les boosts"><ArrowPathIcon className={`h-5 w-5 ${list.isFetching || productStats.isFetching || shopStats.isFetching || requests.isFetching ? 'animate-spin' : ''}`} /><span>Actualiser</span></button>
        <button className="boost-btn boost-primary" onClick={() => setEditor({ kind, item: null })}><BoltIcon className="h-5 w-5" />Nouveau boost</button></div>
    </header>
    <div className="boost-kpis">
      <Kpi label="Boosts actifs" value={sum('active')} detail={pc && sc ? `${number(pc.active)} produit${pc.active === 1 ? '' : 's'} · ${number(sc.active)} boutique${sc.active === 1 ? '' : 's'}` : 'Visibilité configurée'} color="boost-green" />
      <Kpi label="Programmés" value={sum('scheduled')} detail="À venir" />
      <Kpi label="Expirés" value={sum('expired')} detail="À renouveler si nécessaire" />
      <Kpi label="Demandes payantes" value={requests.data?.pagination?.total} detail="En attente de traitement" color="boost-orange" />
    </div>
    {(productStats.isError || shopStats.isError || requests.isError) && <div role="status" className="boost-error">Certains compteurs sont indisponibles. <button className="boost-btn" onClick={refresh}>Réessayer</button></div>}
    <Link to="/admin/boost-management?tab=requests&status=PENDING" className="boost-paid-link">
      <div><strong>Demandes, tarifs et revenus</strong><span>Consultez les boosts payants séparément.</span></div>
      <span className="boost-link-action">Gérer <ChevronRightIcon className="h-4 w-4 shrink-0" /></span>
    </Link>
    <section className="boost-panel">
      <nav className="boost-tabs" aria-label="Sections de gestion des boosts">
        {[['product', 'Produits'], ['shop', 'Boutiques'], ...(canManagePermissions ? [['permissions', 'Permissions']] : [])].map(([value, label]) =>
          <button key={value} type="button" aria-pressed={tab === value} className={tab === value ? 'selected' : ''} onClick={() => setTab(value)}>{label}</button>
        )}
      </nav>
      {tab === 'permissions' && canManagePermissions ? <Permissions scope={scope} /> : <>
        <div className="boost-controls">
          <label className="boost-search"><MagnifyingGlassIcon className="h-5 w-5 shrink-0" /><input aria-label={`Rechercher ${ENTITY[kind].singular === 'produit' ? 'un produit' : 'une boutique'}`} placeholder={kind === 'product' ? 'Rechercher un produit…' : 'Rechercher une boutique…'} value={filter.q} maxLength={200} onChange={e => updateFilter({ q: e.target.value, page: 1 })} /></label>
          <div className="boost-filters" aria-label="Filtrer par statut">
            {STATES.map(([value, label]) => <button key={value} className={`boost-filter ${filter.status === value ? 'selected' : ''}`} aria-pressed={filter.status === value} onClick={() => updateFilter({ status: value, page: 1 })}>{kind === 'shop' && value === 'all' ? 'Toutes' : label}{!filter.q.trim() && counts?.[value] != null ? ` ${number(counts[value])}` : ''}</button>)}
          </div>
        </div>
        <div className="boost-list-caption" aria-live="polite">
          {searchPending ? 'Recherche…' : pagination?.total != null ? `${number(pagination.total)} ${kind === 'shop' ? (pagination.total === 1 ? 'boutique vérifiée' : 'boutiques vérifiées') : (pagination.total === 1 ? 'produit approuvé' : 'produits approuvés')} · page ${filter.page}` : 'Résultats'}
          {list.isFetching && list.data && !searchPending ? <span className="boost-muted"> · Actualisation…</span> : null}
        </div>
        <QueryError query={list} label="Impossible de charger les résultats." />
        {!searchPending && items.length > 0 && <div className="boost-table-head" aria-hidden="true"><span>{kind === 'shop' ? 'Boutique' : 'Produit'}</span><span>Statut</span><span>Période</span><span>Indicateurs cumulés</span><span>Action</span></div>}
        {searchPending || (list.isPending && !list.isError) ? <div className="boost-empty" role="status">Chargement des résultats…</div> :
          items.length ? <div aria-busy={list.isFetching}>
            {items.map(item => <article className="boost-row" key={item._id} data-boost-row={item._id}>
              <Identity item={item} kind={kind} />
              <div className="boost-state"><Status value={item.manualBoostStatus} />{item.paidBoostProtected && <span className="boost-paid-tag">Demande payante</span>}</div>
              <div className="boost-period">{periodLabel(item, kind)}</div>
              <div className="boost-metrics boost-muted">{kind === 'shop' ? `${number(item.followersCount)} abonnés · ${number(item.productCount)} annonces` : `${number(item.favoritesCount)} favoris · ${number(item.salesCount)} ventes`}</div>
              <>{item.paidBoostProtected ? <Link className="boost-btn boost-row-action" to="/admin/boost-management?tab=requests" aria-label={`Gérer la demande payante de ${getTitle(item, kind)}`}>Payant <ChevronRightIcon className="h-4 w-4" /></Link> : <button disabled={list.isError || !STATUS_LABEL[item.manualBoostStatus]} className={`boost-btn boost-row-action ${item.manualBoostStatus === 'none' ? 'boost-primary' : ''}`} aria-label={`${item.manualBoostStatus === 'none' ? 'Booster' : 'Gérer'} ${getTitle(item, kind)}`} onClick={() => setEditor({ kind, item })}>{item.manualBoostStatus === 'none' ? 'Booster' : <>Gérer <ChevronRightIcon className="h-4 w-4" /></>}</button>}</>
            </article>)}
          </div> : !list.isError && <div className="boost-empty">Aucun résultat pour ce filtre.<br /><button className="boost-btn mt-3" onClick={() => updateFilter({ q: '', status: 'all', page: 1 })}>Afficher tout</button></div>}
        {!searchPending && <Pagination pagination={pagination} page={filter.page} setPage={page => updateFilter({ page })} busy={list.isFetching} />}
      </>}
    </section>
    {tab !== 'permissions' && <section className="boost-panel">
      <button type="button" onClick={() => setAnalyticsOpen(prev => !prev)} aria-expanded={analyticsOpen} className="boost-analytics-toggle"><span>Activité de la visibilité</span><ChevronRightIcon className={`h-5 w-5 transition-transform ${analyticsOpen ? 'rotate-90' : ''}`} /></button>
      {analyticsOpen && <BoostAnalytics scope={scope} kind={kind} />}
    </section>}
    {tab !== 'permissions' && <p className="boost-muted text-xs px-1">Les favoris, ventes et abonnés sont cumulés, et non attribués au boost. Les statuts décrivent la visibilité configurée ; les demandes payantes sont signalées et gérées séparément.</p>}
    {editor && <BoostEditor key={`${editor.kind}-${editor.item?._id || 'new'}`} scope={scope} initialKind={editor.kind} initialItem={editor.item} onClose={() => setEditor(null)} onSaved={afterSave} />}
  </div>;
}

function BoostAnalytics({ scope, kind }) {
  const analytics = useQuery({ ...queryOptions, queryKey: [...scope, 'analytics', kind], queryFn: ({ signal }) => apiGet(`/admin/${ENTITY[kind].path}/boosts/stats`, signal) });
  const data = analytics.data;
  return <div className="px-4 pb-4 space-y-3">
    <QueryError query={analytics} label="Impossible de charger l’activité." />
    {analytics.isPending ? <p role="status" className="boost-muted text-sm">Chargement…</p> : data && <>
      <p className="boost-muted text-xs">Activations récentes parmi les contenus encore marqués boostés, y compris les boosts programmés ou expirés.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Kpi label="Aujourd’hui" value={data.boostedToday} detail="Activations" />
        <Kpi label="7 derniers jours" value={data.boostedThisWeek} detail="Activations" />
        <Kpi label="30 derniers jours" value={data.boostedThisMonth} detail="Activations" />
      </div>
      {kind === 'product' && Array.isArray(data.boostedByCategory) && data.boostedByCategory.length > 0 && <div><h3 className="text-sm font-semibold mb-2">Catégories avec boosts enregistrés</h3>
        {data.boostedByCategory.map((cat, index) => <div className="flex justify-between gap-3 py-2 border-b border-neutral-200 dark:border-neutral-700 text-sm" key={cat._id || index}><span className="break-words min-w-0">{cat._id || 'Non catégorisé'}</span><strong>{number(cat.count)}</strong></div>)}
      </div>}
    </>}
  </div>;
}

function BoostEditor({ scope, initialKind, initialItem, onClose, onSaved }) {
  const [kind, setKind] = useState(initialKind);
  const [item, setItem] = useState(initialItem);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(search.trim());
  const candidates = useCandidates(scope, kind, 'all', q, page, !item && q === search.trim());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dates, setDates] = useState(() => initialItem ? initialForm(initialItem, initialKind) : null);
  const config = ENTITY[kind];
  const choose = picked => { setItem(picked); setDates(initialForm(picked, kind)); setError(''); };
  const close = () => { if (!busy) onClose(); };
  const state = item?.manualBoostStatus;
  const editing = ['active', 'scheduled'].includes(state);
  const savingAllowed = Boolean(item && STATUS_LABEL[state] && dates && !item.paidBoostProtected);
  const submit = async enabled => {
    if (busy || !savingAllowed) return;
    setError('');
    const body = { enabled, expectedStatus: state, expected: Object.fromEntries([config.start, config.end, config.changed].map(key => [key, item[key] ?? null])) };
    if (enabled) {
      if (!dates.start || (!dates.permanent && !dates.end)) { setError('Renseignez la période ou choisissez un boost sans date de fin.'); return; }
      if (state !== 'active' && dates.start < dateInput(new Date())) { setError('Choisissez une date de début à partir d’aujourd’hui.'); return; }
      // Keep the exact stored timestamps when the existing dates have not changed.
      const start = editing && dates.start === dateInput(item[config.start]) && item[config.start] ? new Date(item[config.start]) : dates.start === dateInput(new Date()) ? new Date() : dateAt(dates.start);
      const end = dates.permanent ? null : editing && dates.end === dateInput(item[config.end]) && item[config.end] ? new Date(item[config.end]) : dateAt(dates.end, true);
      if (!Number.isFinite(start.getTime()) || (end && (!Number.isFinite(end.getTime()) || end <= start || end <= new Date()))) { setError('La date de fin doit être future et postérieure au début.'); return; }
      body[config.start] = start.toISOString();
      body[config.end] = end?.toISOString() || null;
    }
    setBusy(true);
    try {
      if (!enabled && !(await appConfirm(`Retirer le boost manuel de « ${getTitle(item, kind)} » ? Les boosts payants ne seront pas modifiés.`))) return;
      await api.patch(`/admin/${config.path}/${item._id}/boost`, body);
      await onSaved();
    } catch (e) {
      setError(errorMessage(e, 'Impossible d’enregistrer le boost.'));
    } finally { setBusy(false); }
  };
  return <BaseModal isOpen onClose={close} closeOnEsc={!busy} closeOnBackdrop={!busy} ariaLabel={item ? 'Configurer le boost' : 'Nouveau boost'} size="lg">
    <ModalHeader title={!item ? 'Nouveau boost' : editing ? 'Gérer le boost' : state === 'expired' ? 'Renouveler le boost' : 'Nouveau boost'} subtitle={item ? getTitle(item, kind) : 'Choisissez le contenu à promouvoir.'} onClose={busy ? undefined : close} />
    <ModalBody className="space-y-4">
      {!item ? <>
        <div className="boost-filters"><button className={`boost-filter ${kind === 'product' ? 'selected' : ''}`} onClick={() => { setKind('product'); setPage(1); setSearch(''); }}>Produits</button><button className={`boost-filter ${kind === 'shop' ? 'selected' : ''}`} onClick={() => { setKind('shop'); setPage(1); setSearch(''); }}>Boutiques</button></div>
        <label className="boost-search"><MagnifyingGlassIcon className="h-5 w-5" /><input aria-label="Rechercher un contenu à booster" value={search} maxLength={200} placeholder="Rechercher…" onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
        <QueryError query={candidates} label="Impossible de charger les contenus." />
        {q !== search.trim() || candidates.isPending ? <p role="status" className="boost-muted">Chargement…</p> : !candidates.isError && <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {(candidates.data?.items || []).map(candidate => <button key={candidate._id} className="boost-picker-row" disabled={candidate.paidBoostProtected || !STATUS_LABEL[candidate.manualBoostStatus]} onClick={() => choose(candidate)}><Identity item={candidate} kind={kind} /><Status value={candidate.manualBoostStatus} />{candidate.paidBoostProtected && <span className="boost-paid-tag">Demande payante</span>}<ChevronRightIcon className="h-4 w-4 shrink-0" /></button>)}
          {!candidates.data?.items?.length && <p className="boost-empty">Aucun contenu disponible.</p>}
        </div>}
        <Pagination pagination={candidates.data?.pagination} page={page} setPage={setPage} busy={candidates.isFetching} />
      </> : <>
        <div className="boost-editor-identity"><Identity item={item} kind={kind} /><Status value={state} /></div>
        <p className="boost-muted text-sm">Boost manuel de visibilité. Aucune demande payante ni transaction n’est créée.</p>
        {item[config.by] && <p className="boost-muted text-xs">Dernière activation : {item[config.by]}{item[config.changed] && ` · ${getDate(item[config.changed])}`}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="boost-field">Date de début<input type="date" aria-label="Date de début" value={dates.start} min={state === 'active' ? undefined : dateInput(new Date())} disabled={busy || state === 'active'} onChange={e => setDates(prev => ({ ...prev, start: e.target.value }))} /></label>
          <label className="boost-field">Date de fin<input type="date" aria-label="Date de fin" value={dates.end} min={dates.start > dateInput(new Date()) ? dates.start : dateInput(new Date())} disabled={busy || dates.permanent} onChange={e => setDates(prev => ({ ...prev, end: e.target.value }))} /></label>
        </div>
        <label className="boost-check"><input type="checkbox" checked={dates.permanent} disabled={busy} onChange={e => setDates(prev => ({ ...prev, permanent: e.target.checked }))} /> Sans date de fin (boost permanent)</label>
        <p className="boost-muted text-xs">Les dates suivent le fuseau de votre appareil. La date de fin choisie inclut toute la journée.</p>
        {error && <div role="alert" className="boost-error">{error}</div>}
      </>}
    </ModalBody>
    {item && <ModalFooter className="space-y-2">
      <button className="boost-btn boost-primary w-full" disabled={busy || !savingAllowed} onClick={() => submit(true)}>{busy ? 'Enregistrement…' : editing ? 'Enregistrer la période' : state === 'expired' ? 'Renouveler le boost' : 'Activer / programmer le boost'}</button>
      {state !== 'none' && <button className="boost-btn boost-danger w-full" disabled={busy} onClick={() => submit(false)}>Retirer le boost manuel</button>}
    </ModalFooter>}
  </BaseModal>;
}
function initialForm(item, kind) {
  const config = ENTITY[kind];
  const editing = ['active', 'scheduled'].includes(item.manualBoostStatus);
  return { start: editing && item[config.start] ? dateInput(item[config.start]) : dateInput(new Date()),
    end: editing && item[config.end] ? dateInput(item[config.end]) : futureInput(7),
    permanent: editing && !item[config.end] };
}
function Permissions({ scope }) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const q = useDebounced(search.trim());
  const managers = useQuery({ ...queryOptions, queryKey: [...scope, 'managers'], queryFn: ({ signal }) => apiGet('/admin/boost-managers', signal) });
  const users = useQuery({ ...queryOptions, queryKey: [...scope, 'users', q], queryFn: ({ signal }) => apiGet('/admin/users', signal, { q, limit: 50 }), enabled: q.length >= 2 && q === search.trim() });
  const current = Array.isArray(managers.data) ? managers.data : [];
  const available = (Array.isArray(users.data) ? users.data : users.data?.items || []).filter(u => !u.isBlocked && !['admin', 'founder'].includes(u.role) && !current.some(m => String(m._id) === String(u._id || u.id)));
  const toggle = async (who, remove) => {
    if (busy || managers.isError) return;
    setBusy(true); setError('');
    try {
      if (!(await appConfirm(`${remove ? 'Retirer' : 'Accorder'} la permission de gérer les boosts à ${who.name || 'cet utilisateur'} ?`))) return;
      await api.patch(`/admin/boost-managers/${who._id || who.id}/toggle`);
      await Promise.all([queryClient.invalidateQueries({ queryKey: [...scope, 'managers'] }), queryClient.invalidateQueries({ queryKey: [...scope, 'users'] })]);
      showToast('Permission mise à jour.', { variant: 'success' });
    } catch (e) { setError(errorMessage(e, 'Impossible de modifier la permission.')); }
    finally { setBusy(false); }
  };
  return <div className="p-4 sm:p-5 space-y-4">
    <div><h2 className="font-bold text-base">Gestionnaires de boosts</h2><p className="boost-muted text-sm">Autorisez uniquement les utilisateurs de confiance.</p></div>
    <QueryError query={managers} label="Impossible de charger les gestionnaires." />
    {error && <div role="alert" className="boost-error">{error}</div>}
    {managers.isPending ? <div role="status">Chargement…</div> : !managers.isError && <div className="space-y-2">
      <h3 className="text-sm font-semibold">Gestionnaires actuels ({current.length})</h3>
      {current.length ? current.map(m => <PermissionRow key={m._id} person={m} action="Retirer" disabled={busy} onClick={() => toggle(m, true)} />) : <p className="boost-muted text-sm">Aucun gestionnaire actuellement.</p>}
    </div>}
    <h3 className="text-sm font-semibold">Ajouter un gestionnaire</h3>
    <label className="boost-search"><MagnifyingGlassIcon className="h-5 w-5" /><input aria-label="Rechercher un utilisateur" placeholder="Nom ou adresse e-mail…" value={search} maxLength={200} onChange={e => setSearch(e.target.value)} /></label>
    {search.trim().length < 2 ? <p className="boost-muted text-xs">Saisissez au moins deux caractères.</p> : q !== search.trim() || users.isPending ? <p role="status">Recherche…</p> : <><QueryError query={users} label="Impossible de charger les utilisateurs." />{!users.isError && (available.length ? available.map(u => <PermissionRow key={u._id || u.id} person={u} action="Ajouter" disabled={busy || managers.isPending || managers.isError} onClick={() => toggle(u, false)} />) : <p className="boost-muted text-sm">Aucun utilisateur disponible.</p>)}</>}
  </div>;
}
function PermissionRow({ person, action, disabled, onClick }) {
  return <div className="boost-permission-row"><div className="min-w-0"><div className="boost-title">{person.name}</div><div className="boost-muted text-xs break-all">{person.email}</div></div><button className={`boost-btn ${action === 'Retirer' ? 'boost-danger' : ''}`} disabled={disabled} onClick={onClick}>{action}</button></div>;
}
