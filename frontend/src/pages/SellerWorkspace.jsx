import React, { useContext } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { ArrowLeftIcon, ArrowPathIcon, BuildingStorefrontIcon, ChartBarIcon, CheckBadgeIcon, ChevronRightIcon, ClockIcon, Cog6ToothIcon, CubeIcon, DocumentTextIcon, FilmIcon, MegaphoneIcon, PlusIcon, QrCodeIcon, RocketLaunchIcon, ShareIcon, ShieldCheckIcon, ShoppingBagIcon, TagIcon, UserGroupIcon, WalletIcon } from '@heroicons/react/24/outline';
import AuthContext from '../context/AuthContext';
import { useAppSettings } from '../context/AppSettingsContext';
import { buildShopPath, getShopLinkIdentifier } from '../utils/links';
import { sellerDailyPeriod, sellerSummaryCount } from '../utils/sellerWorkspace';
import useSellerResource from '../components/seller/useSellerResource';
import useSellerTabState from '../components/seller/useSellerTabState';
import ShopQr from '../components/shop/ShopQr';
import SellerActivationChecklist from '../components/seller/SellerActivationChecklist';

const container = 'mx-auto max-w-6xl px-4 py-4 sm:px-6 sm:py-7 lg:px-8';
const panel = 'overflow-hidden rounded-xl border border-[#eae6e1] bg-white dark:border-neutral-800 dark:bg-neutral-900';
const iconTones = {
  orange: 'bg-[#fff0e4] text-[#d65200] dark:bg-orange-950 dark:text-orange-300',
  amber: 'bg-[#fff6df] text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  green: 'bg-[#eaf5eb] text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  blue: 'bg-[#eaf1fa] text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  neutral: 'bg-[#f4f1ed] text-[#6d6258] dark:bg-neutral-800 dark:text-neutral-300'
};
const IconBox = ({ icon: Icon, tone = 'neutral' }) => <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${iconTones[tone]}`}><Icon className="h-5 w-5" /></span>;
const Title = ({ title, sub, action }) => <header className="mb-4 flex items-center justify-between gap-3"><div className="min-w-0"><h1 className="text-[23px] font-bold leading-tight tracking-tight sm:text-2xl">{title}</h1><p className="mt-1 text-sm text-[#77716b] dark:text-neutral-400">{sub}</p></div>{action}</header>;
const Section = ({ title, right }) => <div className="mb-2 mt-5 flex items-center justify-between gap-2"><h2 className="text-base font-black tracking-tight sm:text-lg">{title}</h2>{right}</div>;
const refreshButton = (label, onClick, loading) => <button type="button" aria-label={label} onClick={onClick} disabled={loading} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#eae6e1] bg-white dark:border-neutral-800 dark:bg-neutral-900 disabled:opacity-50"><ArrowPathIcon className={`h-5 w-5 ${loading ? 'motion-safe:animate-spin' : ''}`} /></button>;

function useWorkspaceIdentity() {
  const { user } = useContext(AuthContext);
  const { isFeatureEnabled, getRuntimeValue } = useAppSettings();
  const shop = user?.accountType === 'shop';
  const canUseAnalytics = shop || ['admin', 'founder'].includes(user?.role);
  const features = {
    selling: !['false', '0', 'non', 'no', 'off', ''].includes(String(getRuntimeValue('enable_selling', true)).toLowerCase()),
    boost: isFeatureEnabled('enable_boost', { defaultValue: true }),
    campaigns: isFeatureEnabled('enable_global_notifications', { defaultValue: true }),
    social: isFeatureEnabled('social_commerce', { defaultValue: false }),
    videos: isFeatureEnabled('product_videos', { defaultValue: false })
  };
  return { user, shop, canUseAnalytics, features };
}

const Count = ({ value, capped }) => <span className={`grid min-h-7 min-w-7 shrink-0 place-items-center rounded-lg px-1.5 text-xs font-black ${value > 0 ? 'bg-[#fff0e4] text-[#c34e00] dark:bg-orange-950 dark:text-orange-300' : 'bg-[#f4f1ed] text-[#77716b] dark:bg-neutral-800 dark:text-neutral-400'}`}>{value == null ? '—' : capped ? `${value}+` : value}</span>;
function RowContents({ icon, tone, title, sub, count, showCount = false, capped = false }) {
  return <><IconBox icon={icon} tone={tone} /><span className="min-w-0 flex-1"><span className="block text-[13px] font-extrabold leading-snug sm:text-sm">{title}</span><span className="mt-0.5 block text-xs leading-snug text-[#77716b] dark:text-neutral-400">{sub}</span></span>{showCount && <Count value={count} capped={capped} />}<ChevronRightIcon className="h-4 w-4 shrink-0 text-[#9c9287]" /></>;
}
const rowClass = 'flex min-h-[57px] w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-[#faf8f5] active:bg-[#f5f2ee] dark:hover:bg-neutral-800 dark:active:bg-neutral-800';
function Row({ to, ...props }) { return <Link to={to} className={rowClass}><RowContents {...props} /></Link>; }
function Quick({ to, icon: Icon, label }) { return <Link to={to} className="flex min-h-[66px] flex-col items-center justify-center gap-1.5 rounded-xl border border-[#eae6e1] bg-white px-1.5 py-2 text-center text-xs font-bold leading-snug dark:border-neutral-800 dark:bg-neutral-900"><Icon className="h-5 w-5 text-[#e85d00]" />{label}</Link>; }
function Tool({ to, icon, tone, label, detail }) { return <Link to={to} className="block min-h-[100px] rounded-xl border border-[#eae6e1] bg-white p-3 transition hover:border-[#e85d00]/40 active:scale-[0.99] dark:border-neutral-800 dark:bg-neutral-900"><IconBox icon={icon} tone={tone} /><span className="mt-2 block text-sm font-black">{label}</span><span className="mt-0.5 block text-xs leading-snug text-[#77716b] dark:text-neutral-400">{detail}</span></Link>; }

function RevenueCard({ request, canUseAnalytics, scopeSummary, period, onPeriod, statsPath }) {
  const { formatPrice } = useAppSettings();
  const metrics = sellerDailyPeriod(request.data, period);
  const showAnalytics = canUseAnalytics;
  const value = showAnalytics ? (metrics ? formatPrice(metrics.revenue) : '—') : (scopeSummary?.total ?? '—');
  return <div className="relative overflow-hidden rounded-xl bg-[#28221d] px-4 py-4 text-white sm:p-5">
    <div className="relative flex items-center justify-between gap-2">
      <p className="text-xs font-bold text-[#ded8d1] sm:text-sm">{showAnalytics ? 'Chiffre d’affaires' : 'Commandes vendeur'}</p>
      {showAnalytics && <select aria-label="Période du chiffre d’affaires" className="rounded-full font-bold [&>option]:text-black" style={{width:"auto",maxWidth:"55%",minHeight:36,fontSize:12,padding:"5px 12px",border:"1px solid rgba(255,255,255,0.12)",background:"rgba(255,255,255,0.12)",color:"#fff",boxShadow:"none"}} value={period} onChange={e => onPeriod(Number(e.target.value))}><option value={1}>Aujourd’hui</option><option value={7}>7 derniers jours</option></select>}
    </div>
    <p className="relative mt-1 break-words text-[30px] font-black leading-tight tracking-tight sm:text-4xl" aria-live="polite">{value}</p>
    <div className="relative mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-white/10 pt-2 text-xs text-[#ded8d1]">
      {showAnalytics ? <><span><strong className="font-black text-white">{metrics?.orders ?? '—'}</strong> ventes comptabilisées</span>{metrics?.change != null && <span className={metrics.change >= 0 ? 'text-emerald-300' : 'text-orange-300'}>{metrics.change >= 0 ? '+' : ''}{metrics.change}% vs période préc.</span>}</> : <span>Sur l’ensemble des commandes</span>}
      <Link to={statsPath} className="ml-auto py-1 font-extrabold text-white">Voir les stats</Link>
    </div>
    {showAnalytics && <p className="relative mt-1 text-[10px] text-[#c9c0b8]">{request.refreshing ? 'Actualisation…' : request.error ? (metrics ? 'Dernières données connues · actualisation indisponible' : 'Données indisponibles pour cette période.') : !metrics ? 'Données indisponibles pour cette période.' : 'Ventes payées ou finalisées · jours UTC, hors livraison'}</p>}
  </div>;
}

export function SellerHome() {
  const { user, shop, canUseAnalytics, features } = useWorkspaceIdentity();
  const { summary, summaryRequest, publicShop, shopRequest } = useOutletContext() || {};
  const [period, setPeriod] = useSellerTabState('home.period', 1);
  const [activationExpanded, setActivationExpanded] = useSellerTabState('home.activationExpanded', true);
  const [activationReadyDismissed, setActivationReadyDismissed] = useSellerTabState('home.activationReadyDismissed', false);
  const listings = useSellerResource('/products');
  const quotations = useSellerResource('/quotations/seller', { params: { status: 'PENDING' } });
  const overview = useSellerResource('/seller-analytics-v2/overview', { enabled: canUseAnalytics });
  const assistant = useSellerResource('/shops/me/assistant-shop', { enabled: !shop });
  const assignedShop = assistant.data?.data?.shop;
  const pending = Array.isArray(listings.data) ? listings.data.filter(p => p.status === 'pending').length : null;
  const scheduled = Array.isArray(listings.data) ? listings.data.filter(p => p.status === 'scheduled').length : null;
  const quoteCount = Array.isArray(quotations.data?.items) ? quotations.data.items.filter(q => ['PENDING', 'COUNTERED'].includes(q.status)).length : null;
  const capped = quoteCount === 200;
  const newOrders = sellerSummaryCount(summary, 'new');
  const prepare = sellerSummaryCount(summary, 'prepare');
  const pickups = sellerSummaryCount(summary, 'ready_for_pickup');
  const counts = [newOrders, prepare, pending, quoteCount, pickups];
  const total = counts.every(n => n != null) ? counts.reduce((a,b) => a+b,0) : null;
  const scopeText = assignedShop ? `Commandes de ${assignedShop.shopName || assignedShop.name || 'la boutique déléguée'}` : 'Votre espace commercial';
  const statsPath = canUseAnalytics ? '/seller/analytics' : '/stats';
  const busy = listings.refreshing || quotations.refreshing || summaryRequest?.refreshing || overview.refreshing || assistant.refreshing || shopRequest?.refreshing;
  const refresh = () => { listings.refresh(); quotations.refresh(); summaryRequest?.refresh(); if (canUseAnalytics) overview.refresh(); if (!shop) assistant.refresh(); if (shop) shopRequest?.refresh(); };
  const displayName = shop ? user?.shopName || user?.name || 'Ma boutique' : user?.name || 'Mon espace vendeur';
  return <section className={container}>
    <div className="mb-3 flex items-center justify-between gap-2">
      <div className="min-w-0"><p className="text-xs font-bold text-[#77716b] dark:text-neutral-400">Bonjour{user?.name ? `, ${String(user.name).trim().split(/\s+/)[0]}` : ''}</p><h1 className="mt-1 break-words text-[24px] font-black leading-tight tracking-tight sm:text-3xl">{displayName}</h1><p className="mt-1 text-xs text-[#77716b] dark:text-neutral-400">{scopeText}</p></div>
      <div className="flex shrink-0 flex-col items-end gap-0.5">{shop && user?.shopVerified && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><CheckBadgeIcon className="h-3.5 w-3.5" /> Vérifiée</span>}{refreshButton('Actualiser le tableau de bord', refresh, busy)}</div>
    </div>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,.85fr)] lg:items-start">
      <div>
        <RevenueCard request={overview} canUseAnalytics={canUseAnalytics} scopeSummary={summary} period={period} onPeriod={setPeriod} statsPath={statsPath} />
        {(features.selling || (features.videos && shop)) && <div className={`mt-3 grid gap-2 ${features.selling && features.videos && shop ? 'grid-cols-2' : 'grid-cols-1'}`} aria-label="Actions rapides vendeur">
          {features.selling && <Link to="/seller/products?create=1" className="flex min-h-12 items-center justify-center gap-1.5 rounded-[14px] bg-[#e85d00] px-2 py-2 text-center text-[13px] font-bold leading-snug text-white active:scale-[0.99] sm:px-4 sm:text-sm"><PlusIcon className="h-5 w-5 shrink-0" aria-hidden="true" /> Publier une annonce</Link>}
          {features.videos && shop && <Link to="/seller/videos" className="flex min-h-12 items-center justify-center gap-1.5 rounded-[14px] border border-emerald-200 bg-emerald-50 px-2 py-2 text-center text-[13px] font-black leading-snug text-emerald-800 transition active:scale-[0.99] dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200 sm:px-4 sm:text-sm"><FilmIcon className="h-5 w-5 shrink-0" aria-hidden="true" /> Mes vidéos</Link>}
        </div>}
        {shop && <SellerActivationChecklist user={user} publicShop={publicShop} listings={listings.data} selling={features.selling} shopUnavailable={shopRequest?.denied || Number(shopRequest?.errorObject?.response?.status) === 404} expanded={activationExpanded} onExpanded={setActivationExpanded} readyDismissed={activationReadyDismissed} onDismissReady={() => setActivationReadyDismissed(true)} />}
      </div>
      <div className="order-3 lg:order-none lg:col-start-1 lg:row-start-2">
        <Section title="Accès rapides" />
        <div className="grid grid-cols-3 gap-2">
          <Quick to="/seller/promo-codes" icon={TagIcon} label="Créer une promo" />
          {shop && publicShop && getShopLinkIdentifier(publicShop) ? <ShopQr shop={publicShop} renderTrigger={({onClick,disabled}) => <button type="button" onClick={onClick} disabled={disabled} className="flex min-h-[66px] flex-col items-center justify-center gap-1.5 rounded-xl border border-[#eae6e1] bg-white p-2 text-center text-xs font-bold dark:border-neutral-800 dark:bg-neutral-900"><QrCodeIcon className="h-5 w-5 text-[#e85d00]" />QR boutique</button>} />  : shop ? <Quick to={buildShopPath(user)} icon={QrCodeIcon} label="QR boutique" /> : <Quick to="/seller/assistant" icon={UserGroupIcon} label="Assistant" />}
          <Quick to="/seller/settlements" icon={WalletIcon} label="Versements" />
        </div>
      </div>
      <div className="lg:row-span-2 lg:row-start-1 lg:col-start-2">
        <Section title="À faire aujourd’hui" right={<span className="text-xs font-bold text-[#77716b] dark:text-neutral-400">{total == null ? 'À actualiser' : `${total}${capped ? '+' : ''} action${total !== 1 ? 's' : ''}`}</span>} />
        <div className={`${panel} divide-y divide-[#f1eeea] dark:divide-neutral-800`}>
          {newOrders !== 0 && <Row to="/seller/orders/new" icon={ShoppingBagIcon} tone="orange" title="Nouvelles commandes" sub="Commandes à examiner" count={newOrders} showCount />}
          <Row to="/seller/orders/prepare" icon={CubeIcon} tone="orange" title="Commandes à préparer" sub="Préparez vos commandes confirmées" count={prepare} showCount />
          <Row to="/seller/products?status=pending" icon={ClockIcon} tone="amber" title="Annonces à finaliser" sub="Publication ou validation en attente" count={pending} showCount />
          <Row to="/seller/quotations" icon={DocumentTextIcon} tone="blue" title="Demandes de prix" sub="Consultez les négociations ouvertes" count={quoteCount} showCount capped={capped} />
          <Row to="/seller/orders/ready_for_pickup" icon={BuildingStorefrontIcon} tone="green" title="Retraits à remettre" sub="Commandes prêtes au retrait" count={pickups} showCount />
        </div>
        {scheduled>0&&<div className="mt-3 rounded-xl border border-blue-200 bg-blue-50 p-2 dark:bg-blue-950 dark:border-blue-800"><Row to="/seller/products?status=scheduled" icon={ClockIcon} tone="blue" title="Annonces programmées" sub="Publications à venir" count={scheduled} showCount /></div>}
        {(listings.error || quotations.error || summaryRequest?.error) && <p role="status" className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300">Certaines données sont indisponibles. Actualisez le tableau de bord.</p>}
        {assignedShop && <Link to="/seller/assistant/workspace" className="mt-3 flex min-h-11 items-center gap-2 rounded-xl border border-[#eae6e1] bg-white px-3 text-sm font-bold dark:border-neutral-800 dark:bg-neutral-900"><UserGroupIcon className="h-5 w-5 text-[#e85d00]" /> Espace assistant · {assignedShop.shopName || assignedShop.name}</Link>}
      </div>
    </div>
  </section>;
}

export function SellerGrowth() {
  const { shop, canUseAnalytics, features } = useWorkspaceIdentity();
  const { formatPrice } = useAppSettings();
  const overview = useSellerResource('/seller-analytics-v2/overview', { enabled: canUseAnalytics });
  const week = sellerDailyPeriod(overview.data, 7);
  const max = Math.max(1, ...(week?.rows || []).map(row => row.revenue));
  return <section className={container}>
    <Title title="Croissance" sub="Développez votre visibilité et vos ventes" action={canUseAnalytics ? refreshButton('Actualiser les performances', overview.refresh, overview.refreshing) : null} />
    {features.videos && <Link to="/seller/videos" className="mb-4 flex min-h-[76px] items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-3 transition hover:border-emerald-400 active:scale-[0.99] dark:border-emerald-800 dark:bg-emerald-950 sm:px-4">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-200"><FilmIcon className="h-6 w-6" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-black text-emerald-950 dark:text-emerald-100">{shop ? 'Mes HDMarket Videos' : 'Vendre en vidéo'}</span><span className="mt-0.5 block text-xs leading-snug text-emerald-800 dark:text-emerald-200">{shop ? 'Publiez, gérez vos vidéos et suivez leurs performances.' : 'Découvrez les vidéos produit réservées aux boutiques.'}</span></span>
      <ChevronRightIcon className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-200" aria-hidden="true" />
    </Link>}
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
      <section className={`${panel} p-4 sm:p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-extrabold">Chiffre d’affaires · 7 jours</h2><Link to={canUseAnalytics ? '/seller/analytics' : '/stats'} className="text-xs font-bold text-[#e85d00]">Voir les statistiques</Link></div>
        {canUseAnalytics ? <><p className="mt-2 break-words text-[25px] font-black tracking-tight sm:text-3xl">{week ? formatPrice(week.revenue) : '—'}</p>
          {week?.change != null && <p className={`mt-1 text-xs font-bold ${week.change >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-orange-700 dark:text-orange-300'}`}>{week.change >= 0 ? '+' : ''}{week.change}% vs période précédente</p>}
          {week ? <div className="mt-4 flex h-32 items-end justify-between gap-2" aria-label="Chiffre d’affaires journalier des sept derniers jours">{week.rows.map((row,index) => <div key={row.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5"><span className={`w-full max-w-12 rounded-t-md ${index === 6 ? 'bg-[#e85d00]' : 'bg-[#f6ceb2] dark:bg-orange-800'}`} style={{height:`${row.revenue === 0 ? 2 : Math.max(4, row.revenue/max*100)}px`}} title={`${row.date} : ${formatPrice(row.revenue)}`} /><span className="text-[10px] font-semibold text-[#77716b] dark:text-neutral-400">{new Date(`${row.date}T12:00:00Z`).toLocaleDateString('fr-FR',{weekday:'short',timeZone:'UTC'})}</span></div>)}</div> : <p className="py-6 text-xs text-[#77716b] dark:text-neutral-400">{overview.loading ? 'Chargement des performances…' : 'Données indisponibles. Réessayez ou consultez vos statistiques.'}</p>}
          <p className="mt-2 text-[10px] text-[#77716b] dark:text-neutral-400">{overview.error && week ? 'Dernières données connues · actualisation indisponible.' : 'Ventes payées ou finalisées, jours UTC, hors livraison.'}</p></> : <p className="mt-4 text-sm text-[#77716b] dark:text-neutral-400">Consultez les statistiques de votre compte. Le graphique détaillé est disponible aux boutiques.</p>}
      </section>
      <section><h2 className="mb-2 text-base font-black">Outils marketing</h2><div className="grid grid-cols-2 gap-2.5">
        {features.boost && <Tool to="/seller/boosts" icon={RocketLaunchIcon} tone="orange" label="Boosts" detail="Gagnez en visibilité" />}
        <Tool to="/seller/promo-codes" icon={TagIcon} tone="orange" label="Codes promo" detail="Créez des offres ciblées" />
        <Tool to="/seller/products" icon={CubeIcon} tone="orange" label="Exclusivités en ligne" detail="Gérez les offres de vos annonces" />
        {features.campaigns && <Tool to="/seller/global-notifications" icon={MegaphoneIcon} tone="blue" label="Campagnes" detail="Informez vos abonnés" />}
        <Tool to={canUseAnalytics ? '/seller/analytics' : '/stats'} icon={ChartBarIcon} tone="green" label="Performances" detail="Analysez vos ventes" />
        {features.social && <Tool to="/seller/social-commerce" icon={ShareIcon} tone="blue" label="Social Commerce" detail="Partagez vos annonces" />}
      </div></section>
    </div>
  </section>;
}

export function SellerMore() {
  const { user, shop } = useWorkspaceIdentity();
  const { publicShop } = useOutletContext() || {};
  const shopPath = shop ? buildShopPath(publicShop || user) : '/profile';
  return <section className={container}>
    <Title title="Plus" sub="Les outils de gestion de votre boutique" />
    <Link to={shopPath} className={`${panel} mb-4 flex items-center gap-3 p-3.5`}>
      {shop && user?.shopLogo ? <img alt="" src={user.shopLogo} className="h-12 w-12 shrink-0 rounded-xl object-cover" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#28221d] text-lg font-black text-white">{shop ? 'HD' : (user?.name || 'V').slice(0,1).toUpperCase()}</span>}
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-black">{shop ? user?.shopName || user?.name : user?.name || 'Mon compte'}</span><span className="mt-0.5 block text-xs text-[#77716b] dark:text-neutral-400">{shop ? (user?.shopVerified ? 'Boutique vérifiée' : 'Boutique') : 'Compte vendeur'}{user?.city ? ` · ${user.city}` : ''}</span></span><ChevronRightIcon className="h-4 w-4 shrink-0 text-[#9c9287]" />
    </Link>
    <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
      <section><h2 className="mb-2 text-base font-black">Gestion de la boutique</h2>
        <div className={`${panel} divide-y divide-[#f1eeea] dark:divide-neutral-800`}>
          <Row to="/seller/settlements" icon={WalletIcon} tone="green" title="Versements" sub="Consultez vos paiements et soldes" />
          <Row to="/seller/assistant" icon={UserGroupIcon} tone="blue" title="Assistant boutique" sub="Gérez les accès ou ouvrez votre espace collaboratif" />
          {shop && getShopLinkIdentifier(user) && <>
            {publicShop ? <ShopQr shop={publicShop} renderTrigger={({ onClick, disabled }) => <button type="button" disabled={disabled} className={rowClass} onClick={onClick}><RowContents icon={QrCodeIcon} tone="orange" title="QR code boutique" sub="Imprimez votre catalogue en boutique" /></button>} /> : <Row to={shopPath} icon={QrCodeIcon} tone="orange" title="QR code boutique" sub="Ouvrez le catalogue et son code QR" />}
            <Row to={shopPath} icon={BuildingStorefrontIcon} tone="orange" title="Voir ma boutique" sub="Aperçu de votre page publique" />
          </>}
          <Row to="/profile" icon={Cog6ToothIcon} title="Paramètres" sub="Profil, horaires et préférences" />
          <Row to="/seller/image-edits" icon={FilmIcon} tone="neutral" title="Retouches photos" sub="Retrouvez vos retouches et paiements" />
        </div>
      </section>
      <section><h2 className="mb-2 text-base font-black">Assistance</h2><div className={`${panel} divide-y divide-[#f1eeea] dark:divide-neutral-800`}>
        <Row to="/seller/disputes" icon={ShieldCheckIcon} tone="blue" title="Litiges et assistance" sub="Suivez les réclamations" />
        <Row to="/settings/preferences" icon={Cog6ToothIcon} title="Préférences de l’application" sub="Langue, monnaie et options" />
        <Row to="/" icon={ArrowLeftIcon} title="Retour à la marketplace" sub="Revenir à l’expérience acheteur" />
      </div></section>
    </div>
  </section>;
}
