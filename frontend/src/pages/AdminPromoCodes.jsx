import { AdminOpsShell, AdminOpsButton, AdminOpsRefresh, AdminOpsTabs } from '../components/admin/AdminOperationsSurface';
import './adminMarketingWorkspace.css';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatPriceWithStoredSettings } from "../utils/priceFormatter";
import { ArrowPathIcon, BoltIcon, ChartBarIcon, CheckCircleIcon, MagnifyingGlassIcon, PlusIcon, ShieldCheckIcon, TicketIcon, XCircleIcon } from '@heroicons/react/24/outline';
import api from '../services/api';
import useCommissionRate from '../hooks/useCommissionRate';

const formatCurrency = (value) => formatPriceWithStoredSettings(value);
const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const toInputDateTime = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
};

const initialForm = {
  code: '',
  autoGenerate: true,
  codePrefix: '',
  codeLength: 8,
  discountType: 'full_waiver',
  discountValue: 100,
  usageLimit: 10,
  startDate: '',
  endDate: '',
  isActive: true,
  referralTag: '',
  isFlashPromo: false,
  flashDurationHours: ''
};

export default function AdminPromoCodes() {
  const { commissionRateLabel } = useCommissionRate();
  const [view, setView] = useState('codes');
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [analytics, setAnalytics] = useState(null);
  const [usage, setUsage] = useState([]);
  const [loading, setLoading] = useState(false);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editingId, setEditingId] = useState('');
  const [form, setForm] = useState(initialForm);

  const isEditing = Boolean(editingId);

  const buildPayload = useCallback(() => {
    const payload = {
      code: form.code?.trim() || undefined,
      autoGenerate: Boolean(form.autoGenerate),
      codePrefix: form.codePrefix?.trim() || undefined,
      codeLength: Number(form.codeLength || 8),
      discountType: form.discountType,
      discountValue:
        form.discountType === 'full_waiver' ? 100 : Math.max(0, Math.min(100, Number(form.discountValue || 0))),
      usageLimit: Math.max(1, Number(form.usageLimit || 1)),
      startDate: form.startDate,
      endDate: form.endDate || null,
      isActive: Boolean(form.isActive),
      referralTag: form.referralTag?.trim() || '',
      isFlashPromo: Boolean(form.isFlashPromo),
      flashDurationHours: form.flashDurationHours ? Number(form.flashDurationHours) : null
    };

    if (isEditing) {
      delete payload.autoGenerate;
      delete payload.codePrefix;
      delete payload.codeLength;
    }

    return payload;
  }, [form, isEditing]);

  const loadPromoCodes = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '20');
      params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());

      const { data } = await api.get(`/admin/promo-codes?${params.toString()}`);
      setItems(Array.isArray(data?.items) ? data.items : []);
      setPagination(data?.pagination || { page: 1, pages: 1, total: 0 });
    } catch (e) {
      setError(e.response?.data?.message || e.message || 'Impossible de charger les codes promo.');
      setItems([]);
      setPagination({page:1,pages:1,total:0});
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  const loadAnalytics = useCallback(async () => {
    setAnalyticsLoading(true);
    try {
      const [analyticsRes, usageRes] = await Promise.all([
        api.get('/admin/promo-codes/analytics'),
        api.get('/admin/promo-codes/usage?limit=10')
      ]);
      setAnalytics(analyticsRes.data || null);
      setUsage(Array.isArray(usageRes.data?.items) ? usageRes.data.items : []);
    } catch {
      setAnalytics(null);
      setUsage([]);
    } finally {
      setAnalyticsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPromoCodes();
  }, [loadPromoCodes]);

  useEffect(() => {
    if (view === 'performance') loadAnalytics();
  }, [view, loadAnalytics]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, search]);

  const resetForm = () => {
    setEditingId('');
    setForm(initialForm);
  };

  const handleGenerateCode = async () => {
    try {
      const { data } = await api.post('/admin/promo-codes/generate', {
        prefix: form.codePrefix,
        length: Number(form.codeLength || 8)
      });
      setForm((prev) => ({
        ...prev,
        code: data?.code || '',
        autoGenerate: false
      }));
    } catch (e) {
      setError(e.response?.data?.message || e.message || 'Impossible de générer un code.');
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const payload = buildPayload();
      if (isEditing) {
        const { data } = await api.patch(`/admin/promo-codes/${editingId}`, payload);
        setSuccess(data?.message || 'Code promo mis à jour.');
      } else {
        const { data } = await api.post('/admin/promo-codes', payload);
        setSuccess(data?.message || 'Code promo créé.');
      }

      resetForm();
      setView('codes');
      await Promise.all([loadPromoCodes(), loadAnalytics()]);
    } catch (e) {
      setError(e.response?.data?.message || e.message || 'Impossible d’enregistrer le code promo.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (item) => {
    setView('form');
    setEditingId(item.id || item._id);
    setForm({
      code: item.code || '',
      autoGenerate: false,
      codePrefix: '',
      codeLength: 8,
      discountType: item.discountType || 'full_waiver',
      discountValue: Number(item.discountValue || 100),
      usageLimit: Number(item.usageLimit || 1),
      startDate: toInputDateTime(item.startDate),
      endDate: toInputDateTime(item.endDate),
      isActive: Boolean(item.isActive),
      referralTag: item.referralTag || '',
      isFlashPromo: Boolean(item.isFlashPromo),
      flashDurationHours: item.flashDurationHours || ''
    });

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleStatus = async (item) => {
    if (!window.confirm(`${item.isActive ? 'Désactiver' : 'Activer'} le code ${item.code} ?`)) return;
    try {
      await api.patch(`/admin/promo-codes/${item.id || item._id}/toggle`, {
        isActive: !item.isActive
      });
      await Promise.all([loadPromoCodes(), loadAnalytics()]);
    } catch (e) {
      setError(e.response?.data?.message || e.message || 'Impossible de changer le statut.');
    }
  };

  const overview = analytics?.overview || {};
  const topCodes = useMemo(() => analytics?.topCodes || [], [analytics]);

  return (
    <AdminOpsShell page="promo-codes" className="marketing-workspace" title="Codes promo commission"
      description={`Exonérations des frais de publication (commission de ${commissionRateLabel} %).`}
      actions={<><AdminOpsRefresh loading={loading || analyticsLoading} onClick={() => { loadPromoCodes(); loadAnalytics(); }} /><AdminOpsButton primary onClick={() => setView('form')}>{isEditing ? 'Reprendre la modification' : 'Créer un code'}</AdminOpsButton></>}>
        <AdminOpsTabs items={[{value:'codes',label:'Codes promo'},{value:'form',label:isEditing?'Modification':'Création'},{value:'performance',label:'Performance'}]} value={view} onChange={setView} />
        {(error || success) && (
          <div className="space-y-2">
            {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}
            {success && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-700">{success}</div>}
          </div>
        )}

        <section hidden={view !== "performance"} className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <div className="ui-card ui-card-interactive ui-card-fade-in p-4">
            <p className="text-xs text-gray-500">Total codes</p>
            <p className="text-2xl font-bold text-gray-900">{overview.totalCodes == null ? '—' : Number(overview.totalCodes).toLocaleString('fr-FR')}</p>
          </div>
          <div className="ui-card ui-card-interactive ui-card-fade-in border-emerald-200 !bg-emerald-50 p-4">
            <p className="text-xs text-emerald-600">Codes actifs</p>
            <p className="text-2xl font-bold text-emerald-700">{overview.activeCodes == null ? '—' : Number(overview.activeCodes).toLocaleString('fr-FR')}</p>
          </div>
          <div className="ui-card ui-card-interactive ui-card-fade-in border-amber-200 !bg-amber-50 p-4">
            <p className="text-xs text-amber-700">Flash promos</p>
            <p className="text-2xl font-bold text-amber-800">{overview.flashPromoCodes == null ? '—' : Number(overview.flashPromoCodes).toLocaleString('fr-FR')}</p>
          </div>
          <div className="ui-card ui-card-interactive ui-card-fade-in !bg-neutral-50 p-4">
            <p className="text-xs text-neutral-700">Utilisations (30j)</p>
            <p className="text-2xl font-bold text-neutral-800">{overview.usageLast30Days == null ? '—' : Number(overview.usageLast30Days).toLocaleString('fr-FR')}</p>
          </div>
          <div className="ui-card ui-card-interactive ui-card-fade-in !bg-neutral-50 p-4">
            <p className="text-xs text-neutral-700">Commission annulée</p>
            <p className="text-xl font-bold text-neutral-800">{overview.totalCommissionWaived == null ? '—' : formatCurrency(overview.totalCommissionWaived)}</p>
          </div>
          <div className="ui-card ui-card-interactive ui-card-fade-in !bg-neutral-50 p-4">
            <p className="text-xs text-neutral-700">Acquisition nouveaux vendeurs</p>
            <p className="text-xl font-bold text-neutral-800">{overview.newSellerAcquisitionRate == null ? '—' : Number(overview.newSellerAcquisitionRate).toLocaleString('fr-FR') + '%'}</p>
          </div>
        </section>

        <section hidden={view !== "form"} className="marketing-panel p-4 sm:p-5">
          <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
            <PlusIcon className="w-5 h-5 text-neutral-600" />
            {isEditing ? 'Modifier le code promo' : 'Créer un code promo'}
          </h2>
          <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600">Code</label>
              <input
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                value={form.code}
                onChange={(e) => setForm((prev) => ({ ...prev, code: e.target.value.toUpperCase() }))}
                disabled={!isEditing && form.autoGenerate}
                placeholder="FIRST10"
              />
            </div>

            {!isEditing && (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600">Préfixe auto</label>
                  <input
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                    value={form.codePrefix}
                    onChange={(e) => setForm((prev) => ({ ...prev, codePrefix: e.target.value.toUpperCase() }))}
                    placeholder="NEW"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600">Longueur auto</label>
                  <input
                    type="number"
                    min={4}
                    max={16}
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                    value={form.codeLength}
                    onChange={(e) => setForm((prev) => ({ ...prev, codeLength: e.target.value }))}
                  />
                </div>
                <div className="space-y-1 flex items-end">
                  <button
                    type="button"
                    onClick={handleGenerateCode}
                    className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-neutral-100"
                  >
                    Générer un code
                  </button>
                </div>
              </>
            )}

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600">Type de réduction</label>
              <select
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                value={form.discountType}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    discountType: e.target.value,
                    discountValue: e.target.value === 'full_waiver' ? 100 : prev.discountValue
                  }))
                }
              >
                <option value="full_waiver">Exonération totale</option>
                <option value="percentage">Réduction (%)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600">Valeur réduction (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                value={form.discountType === 'full_waiver' ? 100 : form.discountValue}
                onChange={(e) => setForm((prev) => ({ ...prev, discountValue: e.target.value }))}
                disabled={form.discountType === 'full_waiver'}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600">Limite d’utilisation</label>
              <input
                type="number"
                min={1}
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                value={form.usageLimit}
                onChange={(e) => setForm((prev) => ({ ...prev, usageLimit: e.target.value }))}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600">Début</label>
              <input
                type="datetime-local"
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                value={form.startDate}
                onChange={(e) => setForm((prev) => ({ ...prev, startDate: e.target.value }))}
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600">Fin</label>
              <input
                type="datetime-local"
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                value={form.endDate}
                onChange={(e) => setForm((prev) => ({ ...prev, endDate: e.target.value }))}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600">Tag referral</label>
              <input
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                value={form.referralTag}
                onChange={(e) => setForm((prev) => ({ ...prev, referralTag: e.target.value }))}
                placeholder="affiliate-camp-2026"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600">Flash promo (heures)</label>
              <input
                type="number"
                min={1}
                max={720}
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                value={form.flashDurationHours}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    flashDurationHours: e.target.value,
                    isFlashPromo: Boolean(e.target.value)
                  }))
                }
                placeholder="24"
              />
            </div>

            <div className="md:col-span-2 xl:col-span-4 flex flex-wrap items-center gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={form.autoGenerate}
                  disabled={isEditing}
                  onChange={(e) => setForm((prev) => ({ ...prev, autoGenerate: e.target.checked }))}
                />
                Générer automatiquement le code
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                />
                Actif
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-neutral-600 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-50"
              >
                <ShieldCheckIcon className="w-4 h-4" />
                {saving ? 'Enregistrement...' : isEditing ? 'Mettre à jour' : 'Créer le code'}
              </button>
              {isEditing && (
                <button
                  type="button"
                  onClick={() => { resetForm(); setView("codes"); }}
                  className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Annuler
                </button>
              )}
            </div>
          </form>
        </section>

        <section hidden={view !== "codes"} className="marketing-panel p-4 sm:p-5">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
            <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
              <MagnifyingGlassIcon className="w-5 h-5 text-neutral-600" />
              Liste des codes promo
            </h2>
            <div className="flex flex-wrap gap-2">
              <select
                className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">Tous</option>
                <option value="active">Actifs</option>
                <option value="inactive">Inactifs</option>
                <option value="expired">Expirés</option>
                <option value="upcoming">À venir</option>
              </select>
              <input
                className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm"
                placeholder="Rechercher un code"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {loading ? (
            <div className="py-8 text-center text-sm text-gray-500">Chargement des codes promo...</div>
          ) : items.length === 0 ? (
            <div className="py-8 text-center text-sm text-gray-500">Aucun code promo trouvé.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="marketing-responsive-table w-full text-sm">
                <thead>
                  <tr className="text-left text-gray-500 border-b border-gray-200">
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Réduction</th>
                    <th className="py-2 pr-3">Usage</th>
                    <th className="py-2 pr-3">Période</th>
                    <th className="py-2 pr-3">Statut</th>
                    <th className="py-2 pr-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id || item._id} className="border-b border-gray-100">
                      <td data-label="Code" className="py-3 pr-3 font-semibold text-gray-900">
                        <div className="flex items-center gap-2">
                          <span>{item.code}</span>
                          {item.isFlashPromo && <BoltIcon className="w-4 h-4 text-amber-500" />}
                        </div>
                        {item.referralTag && <p className="text-xs text-gray-500">{item.referralTag}</p>}
                      </td>
                      <td data-label="Réduction" className="py-3 pr-3">
                        {item.discountType === 'full_waiver'
                          ? 'Exonération totale'
                          : `${Number(item.discountValue || 0).toLocaleString('fr-FR')}%`}
                      </td>
                      <td data-label="Usage" className="py-3 pr-3">
                        {Number(item.usedCount || 0).toLocaleString('fr-FR')} / {Number(item.usageLimit || 0).toLocaleString('fr-FR')}
                      </td>
                      <td data-label="Période" className="py-3 pr-3">
                        <p>{formatDateTime(item.startDate)}</p>
                        <p className="text-xs text-gray-500">au {formatDateTime(item.endDate)}</p>
                      </td>
                      <td data-label="Statut" className="py-3 pr-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${
                            item.isActive && !item.isExpired
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {item.isActive && !item.isExpired ? (
                            <CheckCircleIcon className="w-3.5 h-3.5" />
                          ) : (
                            <XCircleIcon className="w-3.5 h-3.5" />
                          )}
                          {item.isActive && !item.isExpired ? 'Actif' : 'Inactif'}
                        </span>
                      </td>
                      <td data-label="Actions" className="py-3 pr-3">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                          >
                            Modifier
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleStatus(item)}
                            className="rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-100"
                          >
                            {item.isActive ? 'Désactiver' : 'Activer'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
            <p>
              {Number(pagination.total || 0).toLocaleString('fr-FR')} code(s) promo
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                disabled={page <= 1}
                className="rounded-lg border border-gray-200 px-3 py-1.5 disabled:opacity-50"
              >
                Précédent
              </button>
              <span>
                Page {page} / {Math.max(1, Number(pagination.pages || 1))}
              </span>
              <button
                type="button"
                onClick={() => setPage((prev) => Math.min(Number(pagination.pages || 1), prev + 1))}
                disabled={page >= Number(pagination.pages || 1)}
                className="rounded-lg border border-gray-200 px-3 py-1.5 disabled:opacity-50"
              >
                Suivant
              </button>
            </div>
          </div>
        </section>

        <section hidden={view !== "performance"} className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="ui-card ui-card-interactive ui-card-fade-in p-5">
            <h3 className="text-base font-bold text-gray-900 flex items-center gap-2 mb-3">
              <ChartBarIcon className="w-5 h-5 text-neutral-600" />
              Top performances
            </h3>
            {analyticsLoading ? (
              <p className="text-sm text-gray-500">Chargement analytics...</p>
            ) : topCodes.length === 0 ? (
              <p className="text-sm text-gray-500">Aucune donnée de performance pour le moment.</p>
            ) : (
              <div className="space-y-3">
                {topCodes.map((row, index) => {
                  const rowKey =
                    row?.promoCodeId ||
                    `${row?.code || 'deleted'}-${row?.lastUsedAt || 'na'}-${index}`;
                  return (
                  <div key={rowKey} className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-2">
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-semibold text-gray-900">{row.code || 'Code supprimé'}</p>
                      <p className="text-xs text-gray-500">{Number(row.usageRate || 0).toLocaleString('fr-FR')}% utilisé</p>
                    </div>
                    <div className="mt-1 text-xs text-gray-600 flex flex-wrap gap-x-3 gap-y-1">
                      <span>Usages: {Number(row.usageCount || 0).toLocaleString('fr-FR')}</span>
                      <span>Annulé: {formatCurrency(row.commissionDiscounted || 0)}</span>
                      <span>Dernier usage: {formatDateTime(row.lastUsedAt)}</span>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="ui-card ui-card-interactive ui-card-fade-in p-5">
            <h3 className="text-base font-bold text-gray-900 mb-3">Dernières utilisations</h3>
            {usage.length === 0 ? (
              <p className="text-sm text-gray-500">Aucune utilisation récente.</p>
            ) : (
              <div className="space-y-3">
                {usage.map((entry, index) => {
                  const entryKey =
                    entry?._id ||
                    `${entry?.promoCode?._id || entry?.promoCode?.code || entry?.codeSnapshot || 'usage'}-${entry?.createdAt || 'na'}-${index}`;
                  return (
                  <div key={entryKey} className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-gray-900">{entry.promoCode?.code || entry.codeSnapshot}</p>
                      <p className="text-xs text-gray-500">{formatDateTime(entry.createdAt)}</p>
                    </div>
                    <p className="text-xs text-gray-600 mt-1">
                      Vendeur: {entry.seller?.name || '—'} • Produit: {entry.product?.title || '—'}
                    </p>
                    <p className="text-xs text-emerald-700 mt-1">
                      Commission annulée: {formatCurrency(entry.discountAmount || 0)}
                    </p>
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
    </AdminOpsShell>
  );
}
