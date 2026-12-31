import { AdminOpsShell, AdminOpsTabs } from '../components/admin/AdminOperationsSurface';
import './adminMarketingWorkspace.css';
import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AuthContext from '../context/AuthContext';
import { useSearchParams } from 'react-router-dom';
import { formatPriceWithStoredSettings } from "../utils/priceFormatter";
import { ArrowPathIcon, ArrowTrendingUpIcon, CalendarDaysIcon, ChartBarIcon, CheckCircleIcon, SparklesIcon, XCircleIcon } from '@heroicons/react/24/outline';
import api from '../services/api';
import { emitSettingsRefresh } from '../utils/settingsRefresh';
import { useToast } from '../context/ToastContext';

const BOOST_TYPES = [
  'PRODUCT_BOOST',
  'LOCAL_PRODUCT_BOOST',
  'SHOP_BOOST',
  'HOMEPAGE_FEATURED'
];
const CITIES = ['Brazzaville', 'Pointe-Noire', 'Ouesso', 'Oyo'];

const formatCurrency = (value) => formatPriceWithStoredSettings(value);
const formatDateTime = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

export default function AdminBoostManagement() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const activeTab = ['pricing', 'seasonal', 'requests', 'revenue'].includes(params.get('tab')) ? params.get('tab') : 'pricing';
  const setActiveTab = tab => setParams(prev => { const next = new URLSearchParams(prev); next.set('tab', tab); return next; }, { replace: true });
  const [loading, setLoading] = useState(false);
  const [requestAction, setRequestAction] = useState({ id: null, status: null });
  const [pricingItems, setPricingItems] = useState([]);
  const [seasonalItems, setSeasonalItems] = useState([]);
  const { user } = useContext(AuthContext);
  const requestStatus = ['PENDING','APPROVED','ACTIVE','EXPIRED','REJECTED'].includes(params.get('status')) ? params.get('status') : '';
  const requestId=/^[a-f0-9]{24}$/i.test(params.get('requestId')||'')?params.get('requestId'):'';
  const requestPage = Math.max(1, Math.floor(Number(params.get('page')) || 1));
  const setRequestParams = (status, page = 1) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (status) next.set('status', status); else next.delete('status');
    next.set('page', String(page));next.delete('requestId');
    return next;
  }, { replace: true });
  const requestQuery = useQuery({
    queryKey: ['admin','paid-boost-requests',user?._id || user?.id,user?.role,requestStatus,requestPage,requestId],
    enabled: activeTab === 'requests',
    queryFn: async ({ signal }) => (await api.get('/admin/boost-requests', {
      signal,skipCache:true,params:requestId?{requestId,page:1,limit:30}:{status:requestStatus||undefined,page:requestPage,limit:30}
    })).data,
    staleTime: 30_000,
    meta: { silentGlobalError: true }
  });
  const requestItems = Array.isArray(requestQuery.data?.items) ? requestQuery.data.items : [];
  const requestPagination = requestQuery.data?.pagination;
  useEffect(() => {
    if (activeTab === 'requests' && requestPagination?.pages && requestPage > requestPagination.pages) setRequestParams(requestStatus, requestPagination.pages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, requestPage, requestPagination?.pages, requestStatus]);
  const [dashboard, setDashboard] = useState(null);

  const [pricingForm, setPricingForm] = useState({
    type: 'PRODUCT_BOOST',
    city: '',
    basePrice: '',
    priceType: 'per_day',
    multiplier: 1,
    isActive: true
  });
  const [seasonalForm, setSeasonalForm] = useState({
    name: '',
    startDate: '',
    endDate: '',
    multiplier: 1.2,
    isActive: true,
    appliesTo: []
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pricingRes, seasonalRes, revenueRes] = await Promise.allSettled([
        api.get('/admin/boost-pricing'),
        api.get('/admin/seasonal-pricing'),
        api.get('/admin/boosts/revenue-dashboard')
      ]);
      setPricingItems(
        pricingRes.status === 'fulfilled' && Array.isArray(pricingRes.value?.data?.items)
          ? pricingRes.value.data.items
          : []
      );
      setSeasonalItems(
        seasonalRes.status === 'fulfilled' && Array.isArray(seasonalRes.value?.data?.items)
          ? seasonalRes.value.data.items
          : []
      );
      setDashboard(revenueRes.status === 'fulfilled' && revenueRes.value?.data ? revenueRes.value.data : null);
    } catch (error) {
      showToast(error.response?.data?.message || 'Impossible de charger la gestion boost.', {
        variant: 'error'
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSubmitPricing = async (event) => {
    event.preventDefault();
    if (!window.confirm('Enregistrer ce nouveau tarif de boost ?')) return;
    try {
      await api.post('/admin/boost-pricing', {
        ...pricingForm,
        city: pricingForm.city || null,
        basePrice: Number(pricingForm.basePrice || 0),
        multiplier: Number(pricingForm.multiplier || 1)
      });
      emitSettingsRefresh();
      showToast('Tarification boost enregistrée.', { variant: 'success' });
      setPricingForm((prev) => ({ ...prev, basePrice: '' }));
      await loadAll();
    } catch (error) {
      showToast(error.response?.data?.message || 'Erreur de tarification boost.', { variant: 'error' });
    }
  };

  const handleSubmitSeasonal = async (event) => {
    event.preventDefault();
    if (!window.confirm('Créer cette campagne saisonnière et son multiplicateur ?')) return;
    try {
      await api.post('/admin/seasonal-pricing', {
        ...seasonalForm,
        multiplier: Number(seasonalForm.multiplier || 1),
        appliesTo: seasonalForm.appliesTo
      });
      emitSettingsRefresh();
      showToast('Campagne saisonnière créée.', { variant: 'success' });
      setSeasonalForm({
        name: '',
        startDate: '',
        endDate: '',
        multiplier: 1.2,
        isActive: true,
        appliesTo: []
      });
      await loadAll();
    } catch (error) {
      showToast(error.response?.data?.message || 'Impossible de créer la campagne.', {
        variant: 'error'
      });
    }
  };

  const handleRequestStatusUpdate = async (requestId, status) => {
    setRequestAction({ id: requestId, status });
    try {
      const payload = { status };
      if (status === 'REJECTED') {
        // eslint-disable-next-line no-alert
        const reason = window.prompt('Motif de rejet (optionnel)');
        if (reason === null) return;
        payload.rejectionReason = reason;
      }
      await api.patch(`/admin/boost-requests/${requestId}/status`, payload);
      showToast('Statut de demande mis à jour.', { variant: 'success' });
      await Promise.all([
        loadAll(),
        queryClient.invalidateQueries({ queryKey: ['admin','paid-boost-requests',user?._id || user?.id,user?.role] }),
        queryClient.invalidateQueries({ queryKey: ['admin','manual-boosts'], refetchType: 'none' })
      ]);
    } catch (error) {
      showToast(error.response?.data?.message || 'Impossible de modifier cette demande.', {
        variant: 'error'
      });
    } finally {
      setRequestAction({ id: null, status: null });
    }
  };

  const topTypes = useMemo(
    () => (Array.isArray(dashboard?.byType) ? dashboard.byType.slice(0, 4) : []),
    [dashboard]
  );
  const pricingHistoryRows = useMemo(() => {
    if (!Array.isArray(pricingItems)) return [];
    return pricingItems
      .flatMap((item) => {
        const snapshots = Array.isArray(item.history) ? item.history : [];
        return snapshots.map((snapshot, index) => ({
          key: `${item.id}-history-${index}`,
          type: item.type,
          city: item.city || 'Global',
          basePrice: Number(snapshot?.basePrice || 0),
          priceType: snapshot?.priceType || '-',
          multiplier: Number(snapshot?.multiplier || 1),
          isActive: Boolean(snapshot?.isActive),
          updatedAt: snapshot?.updatedAt || null,
          updatedByName:
            snapshot?.updatedBy?.name ||
            (typeof snapshot?.updatedBy === 'string' ? snapshot.updatedBy : '-') ||
            '-'
        }));
      })
      .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
  }, [pricingItems]);

  return (
    <AdminOpsShell page="boost-management" className="marketing-workspace" title="Gestion des boosts" description="Tarifs de promotion, demandes payées et revenus.">
      <AdminOpsTabs items={[{value:'pricing',label:'Tarification'},{value:'seasonal',label:'Saisonnier'},{value:'requests',label:'Demandes'},{value:'revenue',label:'Revenus'}]} value={activeTab} onChange={setActiveTab} />
      {loading && activeTab !== 'requests' ? (
        <div className="ui-card ui-card-interactive ui-card-fade-in p-6 flex items-center gap-2 text-gray-600">
          <ArrowPathIcon className="h-4 w-4 animate-spin" /> Chargement...
        </div>
      ) : (
        <>
          {activeTab === 'pricing' && (
            <section className="ui-card ui-card-interactive ui-card-fade-in p-5 space-y-4">
              <h2 className="text-base font-bold text-gray-900">Tarification dynamique</h2>
              <p className="text-sm text-gray-600">Les tarifs ci-dessous s’appliquent selon la ville et le type de boost. Vérifiez les valeurs avant d’enregistrer.</p>
              <h3 className="font-semibold text-sm">Configurer un tarif</h3>
              <form onSubmit={handleSubmitPricing} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                <select
                  aria-label="Type de boost" value={pricingForm.type}
                  onChange={(e) => setPricingForm((prev) => ({ ...prev, type: e.target.value }))}
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
                >
                  {BOOST_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Ville" value={pricingForm.city}
                  onChange={(e) => setPricingForm((prev) => ({ ...prev, city: e.target.value }))}
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
                >
                  <option value="">Global</option>
                  {CITIES.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  value={pricingForm.basePrice}
                  onChange={(e) => setPricingForm((prev) => ({ ...prev, basePrice: e.target.value }))}
                  required
                  aria-label="Prix de base"
                  placeholder="Prix de base"
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
                />
                <select
                  aria-label="Mode de prix" value={pricingForm.priceType}
                  onChange={(e) => setPricingForm((prev) => ({ ...prev, priceType: e.target.value }))}
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
                >
                  <option value="per_day">Par jour</option>
                  <option value="per_week">Par semaine</option>
                  <option value="fixed">Fixe</option>
                </select>
                <input
                  type="number"
                  min={0.1}
                  step="0.1"
                  aria-label="Multiplicateur" value={pricingForm.multiplier}
                  onChange={(e) => setPricingForm((prev) => ({ ...prev, multiplier: e.target.value }))}
                  placeholder="Multiplicateur"
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#e85d00] px-3 py-2 text-sm font-black text-white transition hover:bg-[#f05f00]"
                >
                  Enregistrer
                </button>
              </form>

              <h3 className="font-semibold text-sm border-t pt-4">Tarifs configurés ({pricingItems.length})</h3>
              <div className="overflow-x-auto">
                <table className="marketing-responsive-table w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 border-b border-gray-100">
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Ville</th>
                      <th className="py-2 pr-3">Prix</th>
                      <th className="py-2 pr-3">Mode</th>
                      <th className="py-2 pr-3">Multiplier</th>
                      <th className="py-2 pr-3">État</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pricingItems.map((item) => (
                      <tr key={item.id} className="border-b border-gray-100">
                        <td data-label="Type" className="py-2 pr-3 font-semibold text-gray-900">{item.type}</td>
                        <td data-label="Ville" className="py-2 pr-3">{item.city || 'Global'}</td>
                        <td data-label="Prix" className="py-2 pr-3">{formatCurrency(item.basePrice)}</td>
                        <td data-label="Mode" className="py-2 pr-3">{item.priceType}</td>
                        <td data-label="Multiplier" className="py-2 pr-3">x{Number(item.multiplier || 1).toFixed(2)}</td>
                        <td data-label="État" className="py-2 pr-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                              item.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600'
                            }`}
                          >
                            {item.isActive ? 'Actif' : 'Inactif'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pt-4 border-t border-gray-100">
                <h3 className="text-sm font-bold text-gray-900 mb-3">Historique des changements de prix</h3>
                {!pricingHistoryRows.length ? (
                  <p className="text-sm text-gray-500">Aucun historique disponible pour le moment.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="marketing-responsive-table w-full text-sm">
                      <thead>
                        <tr className="text-left text-gray-500 border-b border-gray-100">
                          <th className="py-2 pr-3">Type</th>
                          <th className="py-2 pr-3">Ville</th>
                          <th className="py-2 pr-3">Ancien prix</th>
                          <th className="py-2 pr-3">Mode</th>
                          <th className="py-2 pr-3">Multiplier</th>
                          <th className="py-2 pr-3">État</th>
                          <th className="py-2 pr-3">Date</th>
                          <th className="py-2 pr-3">Modifié par</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pricingHistoryRows.map((row) => (
                          <tr key={row.key} className="border-b border-gray-100">
                            <td data-label="Type" className="py-2 pr-3 font-semibold text-gray-900">{row.type}</td>
                            <td data-label="Ville" className="py-2 pr-3">{row.city}</td>
                            <td data-label="Ancien prix" className="py-2 pr-3">{formatCurrency(row.basePrice)}</td>
                            <td data-label="Mode" className="py-2 pr-3">{row.priceType}</td>
                            <td data-label="Multiplier" className="py-2 pr-3">x{Number(row.multiplier || 1).toFixed(2)}</td>
                            <td data-label="État" className="py-2 pr-3">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                                  row.isActive
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-gray-100 text-gray-600'
                                }`}
                              >
                                {row.isActive ? 'Actif' : 'Inactif'}
                              </span>
                            </td>
                            <td data-label="Date" className="py-2 pr-3">{formatDateTime(row.updatedAt)}</td>
                            <td data-label="Modifié par" className="py-2 pr-3">{row.updatedByName}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}

          {activeTab === 'seasonal' && (
            <section className="ui-card ui-card-interactive ui-card-fade-in p-5 space-y-4">
              <h2 className="text-base font-bold text-gray-900">Campagnes saisonnières</h2>
              <p className="text-sm text-gray-600">Définissez les dates et le multiplicateur de prix d’une nouvelle campagne.</p>
              <form onSubmit={handleSubmitSeasonal} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                <input
                  value={seasonalForm.name}
                  onChange={(e) => setSeasonalForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="Nom de campagne"
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
                />
                <input
                  type="date"
                  aria-label="Date de début" value={seasonalForm.startDate}
                  onChange={(e) => setSeasonalForm((prev) => ({ ...prev, startDate: e.target.value }))}
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
                />
                <input
                  type="date"
                  aria-label="Date de fin" value={seasonalForm.endDate}
                  onChange={(e) => setSeasonalForm((prev) => ({ ...prev, endDate: e.target.value }))}
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  min={0.1}
                  step="0.1"
                  aria-label="Multiplicateur" value={seasonalForm.multiplier}
                  onChange={(e) => setSeasonalForm((prev) => ({ ...prev, multiplier: e.target.value }))}
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#e85d00] px-3 py-2 text-sm font-black text-white transition hover:bg-[#f05f00]"
                >
                  Ajouter
                </button>
              </form>

              <h3 className="font-semibold text-sm border-t pt-4">Campagnes enregistrées ({seasonalItems.length})</h3>
              <div className="space-y-2">
                {seasonalItems.map((item) => (
                  <article key={item.id} className="ui-card ui-card-interactive p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-gray-900">{item.name}</p>
                      <span className="text-xs text-gray-500">
                        x{Number(item.multiplier || 1).toFixed(2)} •{' '}
                        {item.startDate ? new Date(item.startDate).toLocaleDateString('fr-FR') : '-'} →{' '}
                        {item.endDate ? new Date(item.endDate).toLocaleDateString('fr-FR') : '-'}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {activeTab === 'requests' && (
            <section className="ui-card ui-card-interactive ui-card-fade-in p-5 space-y-3">
              <h2 className="text-base font-bold text-gray-900">Demandes de boost</h2>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-700">Statut
                  {requestId&&<button className="min-h-11 text-sm font-semibold text-orange-700" onClick={()=>setRequestParams(requestStatus)}>Retour à la file</button>}
                  <select aria-label="Statut des demandes" value={requestStatus} onChange={event => setRequestParams(event.target.value)} className="min-h-[44px] rounded-lg border border-gray-200 bg-white px-3 text-sm">
                    <option value="">Toutes</option><option value="PENDING">En attente</option><option value="APPROVED">Approuvées</option><option value="ACTIVE">Actives</option><option value="EXPIRED">Expirées</option><option value="REJECTED">Rejetées</option>
                  </select>
                </label>
                {requestPagination?.total != null && <p className="text-xs text-gray-500">{requestPagination.total} demande(s)</p>}
              </div>
              {requestQuery.isError && <div role="alert" className="text-sm text-red-700">Impossible de charger les demandes. <button onClick={() => requestQuery.refetch()} className="underline min-h-[44px]">Réessayer</button></div>}
              {requestQuery.isPending ? <p role="status" className="text-sm text-gray-500">Chargement des demandes…</p> : !requestItems.length ? (
                !requestQuery.isError && <p className="text-sm text-gray-500">Aucune demande.</p>
              ) : (
                requestItems.map((item) => (
                  <article key={item.id} className="ui-card ui-card-interactive p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-gray-900">{item.boostType}</p>
                        <p className="text-xs text-gray-500">
                          {item.seller?.shopName || item.seller?.name || 'Vendeur'} • {item.city || 'Global'}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-neutral-700">{formatCurrency(item.totalPrice)}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <span className="rounded-full bg-gray-100 px-2 py-1 text-xs font-semibold text-gray-600">
                        {item.status}
                      </span>
                      {item.status === 'PENDING' && (
                        <>
                          {(() => {
                            const isActionInProgress = requestAction.id === item.id;
                            const isApproving = isActionInProgress && requestAction.status === 'APPROVED';
                            const isRejecting = isActionInProgress && requestAction.status === 'REJECTED';
                            return (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleRequestStatusUpdate(item.id, 'APPROVED')}
                                  disabled={isActionInProgress || requestQuery.isError}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-700 disabled:cursor-not-allowed disabled:opacity-70"
                                >
                                  {isApproving ? (
                                    <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircleIcon className="h-3.5 w-3.5" />
                                  )}{' '}
                                  {isApproving ? 'Validation...' : 'Approuver'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRequestStatusUpdate(item.id, 'REJECTED')}
                                  disabled={isActionInProgress || requestQuery.isError}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-red-100 px-2 py-1 text-xs font-semibold text-red-700 disabled:cursor-not-allowed disabled:opacity-70"
                                >
                                  {isRejecting ? (
                                    <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <XCircleIcon className="h-3.5 w-3.5" />
                                  )}{' '}
                                  {isRejecting ? 'Rejet...' : 'Rejeter'}
                                </button>
                              </>
                            );
                          })()}
                        </>
                      )}
                    </div>
                    <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-gray-600">
                      <p>
                        Paiement:{' '}
                        <span className="font-semibold text-gray-800">
                          {item.paymentMethod === 'pawapay' ? 'PawaPay' : 'Mobile Money'}
                        </span>
                      </p>
                      <p>
                        Statut paiement:{' '}
                        <span className="font-semibold text-gray-800">
                          {item.paymentStatus === 'paid'
                            ? 'Payé'
                            : item.paymentStatus === 'refunded'
                              ? 'Remboursé'
                              : 'À valider'}
                        </span>
                      </p>
                      <p>
                        Opérateur: <span className="font-semibold text-gray-800">{item.paymentOperator || '-'}</span>
                      </p>
                      <p>
                        Expéditeur: <span className="font-semibold text-gray-800">{item.paymentSenderName || '-'}</span>
                      </p>
                      <p>
                        ID transaction:{' '}
                        <span className="font-semibold font-mono text-gray-800">{item.paymentTransactionId || '-'}</span>
                      </p>
                    </div>
                  </article>
                ))
              )}
              {requestPagination?.pages > 1 && <div className="flex flex-wrap justify-between items-center gap-2 border-t border-gray-200 pt-3 text-sm">
                <span>Page {requestPage} sur {requestPagination.pages}</span>
                <div className="flex gap-2"><button type="button" disabled={requestPage <= 1 || requestQuery.isFetching} onClick={() => setRequestParams(requestStatus, requestPage-1)} className="rounded-lg border px-3 min-h-[44px] disabled:opacity-40">Précédent</button>
                  <button type="button" disabled={requestPage >= requestPagination.pages || requestQuery.isFetching} onClick={() => setRequestParams(requestStatus, requestPage+1)} className="rounded-lg border px-3 min-h-[44px] disabled:opacity-40">Suivant</button></div>
              </div>}
            </section>
          )}

          {activeTab === 'revenue' && (
            <section className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <article className="ui-card ui-card-interactive ui-card-fade-in p-4">
                  <p className="text-xs text-gray-500 uppercase flex items-center gap-1">
                    <ArrowTrendingUpIcon className="h-3.5 w-3.5" /> Journalier
                  </p>
                  <p className="text-xl font-bold text-gray-900">{dashboard?.revenue?.daily?.totalRevenue == null ? '—' : formatCurrency(dashboard.revenue.daily.totalRevenue)}</p>
                </article>
                <article className="ui-card ui-card-interactive ui-card-fade-in p-4">
                  <p className="text-xs text-gray-500 uppercase flex items-center gap-1">
                    <CalendarDaysIcon className="h-3.5 w-3.5" /> Hebdomadaire
                  </p>
                  <p className="text-xl font-bold text-gray-900">{dashboard?.revenue?.weekly?.totalRevenue == null ? '—' : formatCurrency(dashboard.revenue.weekly.totalRevenue)}</p>
                </article>
                <article className="ui-card ui-card-interactive ui-card-fade-in p-4">
                  <p className="text-xs text-gray-500 uppercase flex items-center gap-1">
                    <ChartBarIcon className="h-3.5 w-3.5" /> Mensuel
                  </p>
                  <p className="text-xl font-bold text-gray-900">{dashboard?.revenue?.monthly?.totalRevenue == null ? '—' : formatCurrency(dashboard.revenue.monthly.totalRevenue)}</p>
                </article>
              </div>

              <div className="ui-card ui-card-interactive ui-card-fade-in p-5">
                <h3 className="text-sm font-bold text-gray-900 mb-3">Revenus par type</h3>
                <div className="space-y-2">
                  {topTypes.map((item) => (
                    <div key={item.boostType} className="flex items-center justify-between text-sm">
                      <span className="text-gray-700">{item.boostType}</span>
                      <span className="font-semibold text-gray-900">{formatCurrency(item.revenue)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </AdminOpsShell>
  );
}
