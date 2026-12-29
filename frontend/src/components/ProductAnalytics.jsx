import React, { useEffect, useId, useState } from 'react';
import { ArrowPathIcon, ArrowTrendingUpIcon, ChartBarIcon, ChatBubbleLeftIcon, EyeIcon, HeartIcon, ShoppingCartIcon, UsersIcon } from '@heroicons/react/24/outline';
import api from '../services/api';
import BaseModal, { ModalBody, ModalHeader } from './modals/BaseModal';

const number = new Intl.NumberFormat('fr-FR');
const pct = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const count = value => value == null || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0 ? null : Number(value);
const formatCount = value => count(value) == null ? '—' : number.format(count(value));
const rate = (numerator, denominator) => count(numerator) != null && count(denominator) > 0
  ? pct.format(100 * count(numerator) / count(denominator)) + ' %' : '—';
const formatDate = (date, short = false) => {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return String(date || '—');
  return value.toLocaleDateString('fr-FR', { day: 'numeric', month: short ? 'short' : 'long', ...(!short && { year: 'numeric' }), timeZone: 'UTC' });
};

function Metric({ icon: Icon, label, value, accent = false }) {
  return <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-3 sm:p-4 dark:border-neutral-800 dark:bg-neutral-900">
    <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
      <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${accent ? 'text-[#e85d00]' : 'text-neutral-500 dark:text-neutral-400'}`} />
      <span className="break-words">{label}</span>
    </div>
    <p className="mt-2 break-words text-xl font-bold tabular-nums tracking-tight text-neutral-950 sm:text-2xl dark:text-white">{value}</p>
  </div>;
}

function ViewsChart({ days }) {
  const records = days.map(day => ({ date: day.date, views: count(day.views) })).filter(day => day.date && day.views !== null);
  const maximum = Math.max(0, ...records.map(day => day.views));
  const total = records.reduce((sum, day) => sum + day.views, 0);
  return (
    <section aria-labelledby="product-views-title" className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="product-views-title" className="font-bold text-neutral-950 dark:text-white">Vues sur les 30 derniers jours</h3>
          <p className="mt-1 text-xs leading-5 text-neutral-500 dark:text-neutral-400">Évolution quotidienne des consultations</p>
        </div>
        {records.length > 0 && <div className="text-right"><p className="text-lg font-bold tabular-nums text-neutral-950 dark:text-white">{number.format(total)}</p><p className="text-[11px] text-neutral-500 dark:text-neutral-400">vues sur la période</p></div>}
      </div>
      {records.length === 0 ? (
        <div className="mt-4 rounded-xl bg-neutral-50 px-3 py-7 text-center text-sm text-neutral-500 dark:bg-neutral-800 dark:text-neutral-300">Aucune série de vues disponible.</div>
      ) : (
        <>
          <div className="mt-4 flex h-36 min-w-0 gap-2 sm:h-48" aria-hidden="true" data-product-views-chart="">
            <div className="flex w-9 shrink-0 flex-col justify-between text-right text-[10px] tabular-nums text-neutral-500">
              <span>{formatCount(maximum)}</span><span>0</span>
            </div>
            <div className="flex min-w-0 flex-1 items-end gap-[2px] border-b border-t border-neutral-200 pb-px dark:border-neutral-700 sm:gap-1">
              {records.map((day, index) => <div key={`${day.date}-${index}`} className="flex h-full min-w-0 flex-1 items-end">
                <div title={`${formatDate(day.date)} : ${number.format(day.views)} vue(s)`} className="w-full rounded-t-sm bg-[#e85d00]" style={{ height: `${maximum ? day.views / maximum * 100 : 0}%` }} />
              </div>)}
            </div>
          </div>
          <div className="ml-11 mt-2 flex justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
            <span>{formatDate(records[0].date, true)}</span><span>{formatDate(records[records.length - 1].date, true)}</span>
          </div>
          <details className="mt-4 border-t border-neutral-100 pt-2 dark:border-neutral-800">
            <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-neutral-700 dark:text-neutral-200">Voir les valeurs quotidiennes</summary>
            <dl className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
              {records.map((day, index) => <div key={`${day.date}-${index}`} className="flex justify-between gap-2 border-b border-neutral-100 py-2 text-xs dark:border-neutral-800">
                <dt className="min-w-0 text-neutral-600 dark:text-neutral-300">{formatDate(day.date)}</dt><dd className="shrink-0 font-semibold tabular-nums text-neutral-950 dark:text-white">{number.format(day.views)}</dd>
              </div>)}
            </dl>
          </details>
        </>
      )}
    </section>
  );
}

export default function ProductAnalytics(props) {
  return props.productId ? <ProductAnalyticsContent key={props.productId} {...props} /> : null;
}

function ProductAnalyticsContent({ productId, productTitle, onClose }) {
  const titleId = useId();
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api.get(`/products/${productId}/analytics`, { signal: controller.signal, skipDedupe: true, silentGlobalError: true })
      .then(({ data }) => {
        if (!active) return;
        if (!data?.metrics) throw new Error('Aucune donnée reçue.');
        setAnalytics(data);
      })
      .catch(err => {
        if (!active || controller.signal.aborted) return;
        setError(err.response?.data?.message || 'Impossible de charger les statistiques.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [productId, attempt]);
  const metrics = analytics?.metrics || {};
  const views = Array.isArray(analytics?.viewsOverTime) ? analytics.viewsOverTime : [];
  return (
    <BaseModal isOpen onClose={onClose} size="xl" mobileSheet swipeToDismiss ariaLabelledBy={titleId}
      panelClassName="border-neutral-200 bg-[#f7f5f0] dark:bg-neutral-950" rootClassName="hd-my-flow">
      <ModalHeader titleId={titleId} title="Statistiques du produit" subtitle={productTitle}
        icon={<ChartBarIcon aria-hidden="true" className="h-5 w-5" />} onClose={onClose} />
      <ModalBody className="min-w-0 space-y-4 !p-3 sm:!p-5">
        {loading ? <div role="status" aria-label="Chargement des statistiques" className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{Array.from({length: 6}, (_, i) => <div key={i} className="h-20 rounded-xl border border-neutral-200 bg-white motion-safe:animate-pulse dark:border-neutral-800 dark:bg-neutral-900" />)}</div>
          <div className="h-44 rounded-2xl border border-neutral-200 bg-white motion-safe:animate-pulse dark:border-neutral-800 dark:bg-neutral-900" />
        </div> : error ? <div role="alert" className="rounded-2xl border border-neutral-200 bg-white p-5 text-center dark:border-neutral-800 dark:bg-neutral-900">
          <p className="font-semibold text-neutral-950 dark:text-white">Statistiques indisponibles</p><p className="mt-2 break-words text-sm text-neutral-600 dark:text-neutral-400">{error}</p>
          <button type="button" onClick={() => setAttempt(i => i + 1)} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-neutral-200 px-4 text-sm font-semibold dark:border-neutral-700 dark:text-white"><ArrowPathIcon className="h-4 w-4" /> Réessayer</button>
        </div> : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-neutral-800 dark:text-neutral-200">Vue d’ensemble</h2>
              <span className="text-xs text-neutral-500 dark:text-neutral-400">Depuis le début</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-product-analytics-kpis="">
              <Metric icon={EyeIcon} label="Vues" value={formatCount(metrics.totalViews)} accent />
              <Metric icon={UsersIcon} label="Visiteurs uniques" value={formatCount(metrics.uniqueViewers)} />
              <Metric icon={HeartIcon} label="Favoris" value={formatCount(metrics.favoritesCount)} />
              <Metric icon={ChatBubbleLeftIcon} label="Clics WhatsApp" value={formatCount(metrics.whatsappClicks)} />
              <Metric icon={ShoppingCartIcon} label="Ventes" value={formatCount(metrics.salesCount)} accent />
            </div>
            <ViewsChart days={views} />
            <section className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900 sm:p-5">
              <h3 className="flex items-center gap-2 font-bold text-neutral-950 dark:text-white"><ArrowTrendingUpIcon aria-hidden="true" className="h-5 w-5 text-[#e85d00]" /> Engagement & conversion</h3>
              <p className="mt-1 text-xs leading-5 text-neutral-500 dark:text-neutral-400">Ratios calculés à partir des compteurs cumulés.</p>
              <dl className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
                {[['Clics WhatsApp / vues', rate(metrics.whatsappClicks, metrics.totalViews)], ['Favoris / vues', rate(metrics.favoritesCount, metrics.totalViews)], ['Ventes / clics WhatsApp', rate(metrics.salesCount, metrics.whatsappClicks)]].map(([label, value]) => <div key={label} className="flex min-w-0 items-center justify-between gap-2 py-3 text-sm">
                  <dt className="min-w-0 font-medium text-neutral-600 dark:text-neutral-300">{label}</dt><dd className="shrink-0 font-bold tabular-nums text-neutral-950 dark:text-white">{value}</dd>
                </div>)}
              </dl>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Ces ratios ne démontrent pas l’attribution d’une vente à un clic.</p>
            </section>
          </>
        )}
      </ModalBody>
    </BaseModal>
  );
}
