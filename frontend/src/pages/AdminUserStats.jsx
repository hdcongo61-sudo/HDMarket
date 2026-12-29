import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeftIcon, ArrowPathIcon, ArrowTrendingUpIcon, BuildingStorefrontIcon,
  ChatBubbleLeftIcon, ChevronLeftIcon, ChevronRightIcon, EyeIcon,
  HeartIcon, TagIcon
} from '@heroicons/react/24/outline';
import api from '../services/api';
import { buildProductPath, buildShopPath } from '../utils/links';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';

const numberFormatter = new Intl.NumberFormat('fr-FR');
const isAmount = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
const formatNumber = value => isAmount(value) ? numberFormatter.format(Number(value)) : '—';
const formatCurrency = value => isAmount(value) ? formatPriceWithStoredSettings(value) : '—';
const formatPercent = value => isAmount(value) ? `${formatNumber(value)} %` : '—';
const SHOPS_PER_PAGE = 6;

const panelClass = 'min-w-0 overflow-hidden rounded-2xl border border-[#e7e2dc] bg-white dark:border-neutral-800 dark:bg-neutral-900';
const buttonClass = 'inline-flex min-h-11 min-w-0 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-50 active:scale-[0.98] disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800';
const valueClass = 'min-w-0 break-words [overflow-wrap:anywhere] font-bold tabular-nums tracking-tight text-neutral-950 dark:text-white';

const Metric = ({ label, value, helper }) => (
  <div className="min-w-0 bg-white p-3 sm:p-4 dark:bg-neutral-900">
    <dt className="text-xs font-medium leading-snug text-neutral-600 dark:text-neutral-400">{label}</dt>
    <dd className={`${valueClass} mt-1.5 text-xl leading-tight sm:text-2xl`}>{value}</dd>
    {helper ? <p className="mt-1 text-[11px] leading-snug text-neutral-500 dark:text-neutral-400">{helper}</p> : null}
  </div>
);

const PerformanceMetric = ({ label, value, helper, icon: Icon }) => (
  <div className="grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,0.9fr)] items-center gap-2 p-3 sm:flex sm:flex-col sm:items-start sm:gap-3 sm:p-4">
    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#fff1e5] text-[#b44c07] dark:bg-orange-950/50 dark:text-orange-300">
      <Icon className="h-5 w-5" aria-hidden="true" />
    </span>
    <div className="min-w-0">
      <dt className="text-xs font-semibold leading-snug text-neutral-700 dark:text-neutral-200">{label}</dt>
      {helper ? <p className="mt-0.5 text-[11px] leading-snug text-neutral-500 dark:text-neutral-400">{helper}</p> : null}
    </div>
    <dd className={`${valueClass} text-right text-xl leading-tight text-[#b44c07] sm:text-left sm:text-3xl dark:text-orange-300`}>{value}</dd>
  </div>
);

const SectionTitle = ({ eyebrow, title, aside, id }) => (
  <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-3 gap-y-1">
    <div className="min-w-0">
      {eyebrow ? <p className="text-[11px] font-semibold uppercase tracking-wide text-[#b44c07] dark:text-orange-300">{eyebrow}</p> : null}
      <h2 id={id} className="mt-0.5 break-words text-base font-bold tracking-tight text-neutral-950 sm:text-lg dark:text-white">{title}</h2>
    </div>
    {aside ? <p className="text-xs font-medium leading-snug text-neutral-500 dark:text-neutral-400">{aside}</p> : null}
  </div>
);

const EmptyState = ({ children }) => (
  <div className={`${panelClass} px-4 py-6 text-center text-sm text-neutral-500 dark:text-neutral-400`}>{children}</div>
);

const STATUS_LABELS = { approved: 'Publiée', pending: 'En attente', rejected: 'Rejetée', disabled: 'Désactivée', draft: 'Brouillon' };
const ROLE_LABELS = { manager: 'Gestionnaire', admin: 'Administrateur', founder: 'Fondateur', helper: 'Assistant', user: 'Utilisateur' };

export default function AdminUserStats() {
  const { id } = useParams();
  const [result, setResult] = useState(null);
  const [request, setRequest] = useState({ id: null, loading: false, error: '' });
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [shopPage, setShopPage] = useState(1);
  const stats = result?.id === id ? result.data : null;
  const error = request.id === id ? request.error : '';
  const loading = Boolean(id) && (request.id !== id || request.loading);

  useEffect(() => {
    if (!id) return undefined;
    const controller = new AbortController();
    let isMounted = true;
    setRequest({ id, loading: true, error: '' });

    api
      .get(`/admin/users/${id}/stats`, {
        signal: controller.signal,
        ...(refreshVersion ? { skipCache: true } : {})
      })
      .then(({ data }) => {
        if (!isMounted) return;
        setResult({ id, data });
        setRequest({ id, loading: false, error: '' });
      })
      .catch((err) => {
        if (!isMounted) return;
        if ([401, 403, 404].includes(Number(err.response?.status))) setResult(null);
        setRequest({ id, loading: false, error: err.response?.data?.message || err.message || 'Impossible de charger les statistiques.' });
      });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [id, refreshVersion]);

  useEffect(() => { setShopPage(1); }, [id]);

  const timeline = useMemo(() => Array.isArray(stats?.timeline) ? stats.timeline : [], [stats]);
  const categories = useMemo(() => Array.isArray(stats?.breakdown?.categories) ? stats.breakdown.categories : [], [stats]);
  const topProducts = useMemo(() => Array.isArray(stats?.topProducts) ? stats.topProducts : [], [stats]);
  const followedShops = useMemo(() => Array.isArray(stats?.followedShops) ? stats.followedShops : [], [stats]);
  const maxCategoryCount = Math.max(1, ...categories.map(entry => Math.max(0, Number(entry.count) || 0)));
  const totalShopPages = Math.max(1, Math.ceil(followedShops.length / SHOPS_PER_PAGE));
  const currentShopPage = Math.min(shopPage, totalShopPages);
  const startShop = (currentShopPage - 1) * SHOPS_PER_PAGE;
  const paginatedShops = followedShops.slice(startShop, startShop + SHOPS_PER_PAGE);
  useEffect(() => { setShopPage(page => Math.min(page, totalShopPages)); }, [totalShopPages]);

  const summary = useMemo(() => {
    if (!stats) return [];
    return [
      { label: 'Annonces totales', value: formatNumber(stats.listings?.total), helper: isAmount(stats.listings?.approved) ? `${formatNumber(stats.listings.approved)} publiées` : undefined },
      { label: 'Favoris reçus', value: formatNumber(stats.engagement?.favoritesReceived) },
      { label: 'Commentaires reçus', value: formatNumber(stats.engagement?.commentsReceived) },
      { label: 'Favoris enregistrés', value: formatNumber(stats.engagement?.favoritesSaved) },
      { label: 'Boutiques suivies', value: formatNumber(stats.engagement?.shopsFollowed) },
      { label: 'Budget annonces', value: formatCurrency(stats.advertismentSpend) }
    ];
  }, [stats]);

  const highlightStats = useMemo(() => {
    if (!stats) return [];
    return [
      { label: 'Contacts WhatsApp', value: formatNumber(stats.performance?.clicks), helper: 'Clics générés', icon: ChatBubbleLeftIcon },
      { label: 'Vues totales', value: formatNumber(stats.performance?.views), helper: 'Sur les annonces', icon: EyeIcon },
      { label: 'Conversion', value: formatPercent(stats.performance?.conversion), helper: 'Annonces approuvées', icon: ArrowTrendingUpIcon }
    ];
  }, [stats]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6 px-3 py-4 pb-10 sm:space-y-7 sm:px-6 sm:py-6" data-admin-user-stats>
      <header className={`${panelClass} p-3.5 sm:p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to="/admin/users" className={buttonClass}>
            <ArrowLeftIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> Utilisateurs
          </Link>
          {id ? (
            <button type="button" className={buttonClass} disabled={loading} onClick={() => setRefreshVersion(value => value + 1)} aria-label="Actualiser les statistiques">
              <ArrowPathIcon className={`h-4 w-4 shrink-0 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
              Actualiser
            </button>
          ) : null}
        </div>
        <div className="mt-4 flex min-w-0 items-start gap-3">
          <div aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#fff1e5] text-xl font-bold uppercase text-[#b44c07] dark:bg-orange-950/50 dark:text-orange-300">
            {String(stats?.user?.name || 'U').charAt(0)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Statistiques utilisateur</p>
            <h1 className="mt-0.5 break-words [overflow-wrap:anywhere] text-xl font-bold tracking-tight text-neutral-950 sm:text-2xl dark:text-white">
              {stats?.user?.name ? `Statistiques de ${stats.user.name}` : 'Statistiques utilisateur'}
            </h1>
            {stats?.user ? (
              <div className="mt-1.5 min-w-0 space-y-2">
                {stats.user.email ? <p className="break-words [overflow-wrap:anywhere] text-xs text-neutral-500 dark:text-neutral-400">{stats.user.email}</p> : null}
                <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  <span className="rounded-full bg-neutral-100 px-2.5 py-1 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">{stats.user.accountType === 'shop' ? 'Boutique' : 'Particulier'}</span>
                  <span className="rounded-full bg-neutral-100 px-2.5 py-1 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">{ROLE_LABELS[stats.user.role] || stats.user.role || 'Utilisateur'}</span>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {stats ? 'Actualisation impossible. Dernières statistiques disponibles. ' : ''}{error}
        </div>
      ) : null}

      {loading && !stats ? (
        <div role="status" className={`${panelClass} space-y-3 p-4 text-sm text-neutral-500`}>
          <p>Chargement des statistiques…</p>
          <div aria-hidden="true" className="grid grid-cols-2 gap-3 motion-safe:animate-pulse">
            {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-16 rounded-xl bg-neutral-100 dark:bg-neutral-800" />)}
          </div>
        </div>
      ) : null}
      {!stats && !loading && !error ? <EmptyState>Sélectionnez un utilisateur pour afficher ses statistiques.</EmptyState> : null}

      {stats ? (
        <>
          <section className="min-w-0 space-y-3" aria-labelledby="admin-user-performance">
            <SectionTitle id="admin-user-performance" eyebrow="Performance" title="Ce que génèrent ses annonces" />
            <dl className={`${panelClass} grid grid-cols-1 divide-y divide-neutral-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0 dark:divide-neutral-800`}>
              {highlightStats.map(item => <PerformanceMetric key={item.label} {...item} />)}
            </dl>
          </section>

          <section className="min-w-0 space-y-3" aria-labelledby="admin-user-activity">
            <SectionTitle id="admin-user-activity" eyebrow="Activité" title="Vue d’ensemble" />
            <dl className="grid min-w-0 grid-cols-2 gap-px overflow-hidden rounded-2xl border border-[#e7e2dc] bg-[#e7e2dc] sm:grid-cols-3 dark:border-neutral-800 dark:bg-neutral-800">
              {summary.map(item => <Metric key={item.label} {...item} />)}
            </dl>
          </section>

          <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <section className="min-w-0 space-y-3" aria-labelledby="admin-user-timeline">
              <SectionTitle id="admin-user-timeline" eyebrow="Historique" title="Activité mensuelle" aside="6 dernières périodes" />
              {timeline.length ? (
                <div className={panelClass}>
                  <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.1fr)_repeat(3,minmax(0,1fr))] gap-3 border-b border-neutral-100 bg-neutral-50 px-4 py-3 text-right text-xs font-semibold text-neutral-600 sm:grid dark:border-neutral-800 dark:bg-neutral-800/60 dark:text-neutral-300">
                    <span className="text-left">Mois</span><span>Annonces</span><span>Favoris</span><span>Contacts</span>
                  </div>
                  <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {timeline.map((entry, index) => (
                      <li key={entry.label || index} className="min-w-0 px-3 py-3 sm:grid sm:grid-cols-[minmax(0,1.1fr)_repeat(3,minmax(0,1fr))] sm:items-center sm:gap-3 sm:px-4">
                        <p className="min-w-0 break-words text-sm font-semibold capitalize text-neutral-800 dark:text-neutral-100">{entry.label}</p>
                        <dl className="mt-2 grid grid-cols-3 gap-2 text-left sm:contents sm:text-right">
                          {[['Annonces', entry.count], ['Favoris', entry.favorites], ['Contacts', entry.clicks]].map(([label, value]) => (
                            <div key={label} className="min-w-0 rounded-lg bg-neutral-50 p-2 sm:rounded-none sm:bg-transparent sm:p-0 dark:bg-neutral-800/80 sm:dark:bg-transparent">
                              <dt className="text-[10px] font-medium text-neutral-500 sm:sr-only dark:text-neutral-400">{label}</dt>
                              <dd className={`${valueClass} mt-0.5 text-sm sm:mt-0`}>{formatNumber(value)}</dd>
                            </div>
                          ))}
                        </dl>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : <EmptyState>Aucune activité récente.</EmptyState>}
            </section>

            <section className="min-w-0 space-y-3" aria-labelledby="admin-user-categories">
              <SectionTitle id="admin-user-categories" eyebrow="Catalogue" title="Répartition par catégorie" />
              {categories.length ? (
                <ul className={`${panelClass} divide-y divide-neutral-100 dark:divide-neutral-800`}>
                  {categories.map((category, index) => (
                    <li key={category.category || index} className="min-w-0 px-3 py-3 sm:px-4">
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <span className="flex min-w-0 items-start gap-2 text-sm font-medium text-neutral-700 dark:text-neutral-200">
                          <TagIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#b44c07] dark:text-orange-300" aria-hidden="true" />
                          <span className="min-w-0 break-words [overflow-wrap:anywhere]">{category.category}</span>
                        </span>
                        <span className={`${valueClass} shrink-0 text-right text-sm`}>{formatNumber(category.count)}</span>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800" aria-hidden="true">
                        <div className="h-full rounded-full bg-orange-500" style={{ width: `${Math.min(100, Math.max(0, Number(category.count) || 0) / maxCategoryCount * 100)}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState>Aucune donnée catégorielle disponible.</EmptyState>}
            </section>
          </div>

          <section className="min-w-0 space-y-3" aria-labelledby="admin-user-products">
            <SectionTitle id="admin-user-products" eyebrow="Classement" title="Produits les plus engagés" aside="Favoris + clics" />
            {topProducts.length ? (
              <div className={panelClass}>
                <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,0.65fr)_minmax(0,0.65fr)_minmax(0,1fr)] gap-3 border-b border-neutral-100 bg-neutral-50 px-4 py-3 text-right text-xs font-semibold text-neutral-600 sm:grid dark:border-neutral-800 dark:bg-neutral-800/60 dark:text-neutral-300">
                  <span className="text-left">Produit</span><span>Favoris</span><span>Contacts</span><span>Prix</span>
                </div>
                <ol className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {topProducts.map((product, index) => (
                    <li key={product._id || index} className="min-w-0">
                      <Link to={buildProductPath(product)} className="group block min-w-0 px-3 py-3 transition hover:bg-[#fff8f2] sm:grid sm:grid-cols-[minmax(0,1.6fr)_minmax(0,0.65fr)_minmax(0,0.65fr)_minmax(0,1fr)] sm:items-center sm:gap-3 sm:px-4 dark:hover:bg-neutral-800">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-sm font-semibold tabular-nums text-neutral-600 dark:bg-neutral-800 dark:text-neutral-200">#{index + 1}</span>
                          <div className="min-w-0 flex-1">
                            <p className="break-words [overflow-wrap:anywhere] text-sm font-semibold leading-snug text-neutral-950 group-hover:text-[#b44c07] dark:text-white dark:group-hover:text-orange-300">{product.title || 'Produit'}</p>
                            <p className="mt-1 break-words [overflow-wrap:anywhere] text-[11px] leading-snug text-neutral-500 dark:text-neutral-400">{product.category || 'Catégorie inconnue'} · {STATUS_LABELS[product.status] || product.status || 'Statut inconnu'}</p>
                          </div>
                          <ChevronRightIcon aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-neutral-400 sm:hidden" />
                        </div>
                        <dl className="mt-3 grid min-w-0 grid-cols-[minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,1.4fr)] gap-2 text-left sm:contents sm:text-right">
                          {[
                            { label: 'Favoris', value: formatNumber(product.favorites), icon: HeartIcon },
                            { label: 'Contacts', value: formatNumber(product.whatsappClicks), icon: ChatBubbleLeftIcon },
                            { label: 'Prix', value: formatCurrency(product.price) }
                          ].map(({ label, value, icon: Icon }) => (
                            <div key={label} className="min-w-0 rounded-lg bg-neutral-50 p-2 sm:bg-transparent sm:p-0 dark:bg-neutral-800/80 sm:dark:bg-transparent">
                              <dt className="flex min-w-0 items-center gap-1 text-[10px] font-medium text-neutral-500 sm:sr-only dark:text-neutral-400">
                                {Icon ? <Icon className="h-3 w-3 shrink-0 text-[#b44c07] dark:text-orange-300" aria-hidden="true" /> : null}
                                <span className="min-w-0 break-words">{label}</span>
                              </dt>
                              <dd className={`${valueClass} mt-0.5 text-xs leading-snug sm:mt-0 sm:text-sm`}>{value}</dd>
                            </div>
                          ))}
                        </dl>
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>
            ) : <EmptyState>Aucun produit avec suffisamment d’engagement.</EmptyState>}
          </section>

          <section className="min-w-0 space-y-3" aria-labelledby="admin-user-shops">
            <SectionTitle id="admin-user-shops" eyebrow="Réseau" title="Boutiques suivies" aside={`${followedShops.length} boutique${followedShops.length > 1 ? 's' : ''}`} />
            {followedShops.length ? (
              <div className={panelClass}>
                <ul className="grid min-w-0 grid-cols-1 gap-px bg-neutral-100 sm:grid-cols-2 lg:grid-cols-3 dark:bg-neutral-800">
                  {paginatedShops.map(shop => (
                    <li key={shop.id || shop._id} className="min-w-0 bg-white dark:bg-neutral-900">
                      <Link to={buildShopPath(shop)} className="flex min-w-0 items-start gap-2.5 p-3 transition hover:bg-[#fff8f2] sm:p-4 dark:hover:bg-neutral-800">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                          <BuildingStorefrontIcon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="break-words [overflow-wrap:anywhere] text-sm font-semibold text-neutral-950 dark:text-white">{shop.name || 'Boutique'}</p>
                          <p className="mt-0.5 break-words [overflow-wrap:anywhere] text-xs text-neutral-500 dark:text-neutral-400">{shop.city || 'Localisation inconnue'}</p>
                          <p className="mt-1 text-xs font-semibold tabular-nums text-neutral-600 dark:text-neutral-300">{formatNumber(shop.followersCount)} abonnés</p>
                        </div>
                        <ChevronRightIcon aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-neutral-400" />
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-neutral-100 px-3 py-2.5 sm:px-4 dark:border-neutral-800">
                  <span className="text-xs font-medium leading-snug text-neutral-500 dark:text-neutral-400">Affichage {formatNumber(startShop + 1)}–{formatNumber(Math.min(currentShopPage * SHOPS_PER_PAGE, followedShops.length))} sur {formatNumber(followedShops.length)}</span>
                  <div className="flex min-w-0 items-center gap-2">
                    <button type="button" onClick={() => setShopPage(Math.max(1, currentShopPage - 1))} disabled={currentShopPage <= 1} className={buttonClass}>
                      <ChevronLeftIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> Précédent
                    </button>
                    <button type="button" onClick={() => setShopPage(Math.min(totalShopPages, currentShopPage + 1))} disabled={currentShopPage >= totalShopPages} className={buttonClass}>
                      Suivant <ChevronRightIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            ) : <EmptyState>Aucune boutique suivie.</EmptyState>}
          </section>
        </>
      ) : null}
    </div>
  );
}
