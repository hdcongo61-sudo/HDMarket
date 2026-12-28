import React, { useContext, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowPathIcon, ArrowRightIcon, BuildingStorefrontIcon, CheckIcon, ChevronDownIcon, CubeIcon, DocumentPlusIcon, GlobeAltIcon, MapPinIcon, ReceiptPercentIcon, RocketLaunchIcon, ShieldCheckIcon, TrophyIcon, TruckIcon } from '@heroicons/react/24/outline';
import api from '../services/api';
import AuthContext from '../context/AuthContext';
import { useAppSettings } from '../context/AppSettingsContext';
import { useCountry } from '../context/CountryContext';
import { subscribeToSettingsRefresh } from '../utils/settingsRefresh';
import { formatPriceWithCurrency } from '../utils/priceFormatter';
import { getBoostPriceGroups, parsePlanPricing } from '../utils/planPricing';

const BOOST_META = {
  PRODUCT_BOOST: { title: 'Boost produit', description: 'Plus de visibilité pour vos annonces.', icon: RocketLaunchIcon },
  LOCAL_PRODUCT_BOOST: { title: 'Boost local', description: 'Touchez les acheteurs dans votre ville.', icon: MapPinIcon },
  SHOP_BOOST: { title: 'Boost boutique', description: 'Mettez en avant votre catalogue.', icon: BuildingStorefrontIcon },
  HOMEPAGE_FEATURED: { title: 'À la une', description: 'Des emplacements privilégiés sur l’accueil.', icon: TrophyIcon }
};
const PERIOD_LABELS = { per_day: '/ jour', per_week: '/ semaine', fixed: 'paiement unique' };
const cardClass = 'flex min-w-0 flex-col rounded-[24px] border border-stone-200 bg-white p-4 sm:p-6 dark:border-neutral-800 dark:bg-neutral-900';
const freshConfig = (countryId, signal) => ({
  signal, skipCache: true, silentGlobalError: true,
  headers: { 'x-skip-cache': '1', ...(countryId ? { 'x-country-id': countryId } : {}) }
});

function Price({ value, suffix, loading }) {
  if (loading) return <div aria-label="Chargement du tarif" className="my-2 h-9 w-36 max-w-full animate-pulse rounded-lg bg-stone-100 dark:bg-neutral-800" />;
  return <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
    <span className={`font-black tracking-tight ${value === null ? 'text-base text-stone-500' : 'text-2xl sm:text-3xl text-stone-950 dark:text-white'}`}>{value ?? 'Tarif indisponible'}</span>
    {value !== null && suffix && <span className="text-xs font-semibold text-stone-500 dark:text-neutral-400">{suffix}</span>}
  </div>;
}

function Action({ action, primary = false }) {
  if (!action) return null;
  return <Link to={action.to} state={action.state} className={`mt-auto flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-center text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600 active:scale-[0.98] ${primary ? 'bg-[#e85d00] text-white' : 'bg-stone-100 text-stone-800 dark:bg-neutral-800 dark:text-white'}`}>
    {action.label}<ArrowRightIcon className="h-4 w-4 shrink-0" />
  </Link>;
}

function PlanCard({ id, icon: Icon, title, category, price, suffix, loading, description, features, action, primary }) {
  return <article data-testid={id} className={`${cardClass} ${primary ? 'border-orange-300 dark:border-orange-800' : ''}`}>
    <div className="flex items-start gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-orange-50 text-[#d34d00] dark:bg-orange-950/50 dark:text-orange-300"><Icon className="h-5 w-5" /></span>
      <div><p className="text-xs font-bold text-stone-500 dark:text-neutral-400">{category}</p><h3 className="text-lg font-black leading-snug">{title}</h3></div>
    </div>
    <div className="mt-4"><Price value={price} suffix={suffix} loading={loading} /></div>
    <p className="mt-2 text-sm leading-relaxed text-stone-600 dark:text-neutral-300">{description}</p>
    <ul className="my-4 space-y-2">
      {features.map(feature => <li key={feature} className="flex items-start gap-2 text-sm text-stone-700 dark:text-neutral-300"><CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={2.5} />{feature}</li>)}
    </ul>
    <Action action={action} primary={primary} />
  </article>;
}

export default function Plans() {
  const { user } = useContext(AuthContext);
  const { country, loading: countryLoading } = useCountry();
  const { isFeatureEnabled, getRuntimeValue } = useAppSettings();
  const countryId = String(country?.id || country?._id || '');
  const viewer = String(user?._id || user?.id || 'guest');
  const boostEnabled = isFeatureEnabled('enable_boost', { defaultValue: true });
  const sellingEnabled = ![false, 0, 'false', '0'].includes(getRuntimeValue('enable_selling', true));
  const conversionEnabled = ![false, 0, 'false', '0'].includes(getRuntimeValue('enable_shop_conversion', true));
  const queryOptions = {
    enabled: !countryLoading, staleTime: 0, refetchInterval: 30000, refetchOnWindowFocus: 'always',
    refetchOnMount: 'always', refetchOnReconnect: 'always', retry: false, meta: { silentGlobalError: true }
  };
  const pricing = useQuery({
    ...queryOptions, queryKey: ['public-plan-pricing', countryId, viewer],
    queryFn: async ({ signal }) => parsePlanPricing((await api.get('/settings/plan-pricing', freshConfig(countryId, signal))).data)
  });
  const boost = useQuery({
    ...queryOptions, enabled: !countryLoading && boostEnabled,
    queryKey: ['public-plan-boosts', countryId, viewer],
    queryFn: async ({ signal }) => {
      const { data } = await api.get('/boosts/pricing', freshConfig(countryId, signal));
      if (!Array.isArray(data?.items)) throw new Error('Tarifs boost invalides');
      return data.items;
    }
  });
  const refetchPricing = pricing.refetch;
  const refetchBoost = boost.refetch;
  useEffect(() => subscribeToSettingsRefresh(() => {
    if (!countryLoading) { void refetchPricing(); if (boostEnabled) void refetchBoost(); }
  }), [refetchPricing, refetchBoost, countryLoading, boostEnabled]);

  const fee = pricing.isError ? null : pricing.data;
  const currency = fee?.currency || country?.currency;
  const formatMoney = amount => currency?.code ? formatPriceWithCurrency(amount, { ...currency, exchangeRateToDefault: 1 }) : null;
  const busy = pricing.isFetching || (boostEnabled && boost.isFetching);
  const failed = pricing.isError || (boostEnabled && boost.isError);
  const loading = countryLoading || pricing.isPending;
  const feeLabel = fee ? `${fee.fees.commissionRate.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} %` : null;
  const conversionLabel = fee ? formatMoney(fee.fees.shopConversionAmount) : null;
  const protectedAction = (path, label) => user ? { to: path, label } : { to: '/login', state: { from: path }, label: 'Se connecter' };
  const conversionAction = user?.accountType === 'shop'
    ? { to: '/seller/more', label: 'Gérer ma boutique' }
    : user ? { to: '/shop-conversion-request', label: 'Devenir une boutique' } : { to: '/register', label: 'Créer un compte' };
  const refresh = () => { void refetchPricing(); if (boostEnabled) void refetchBoost(); };

  return <div className="min-h-screen bg-[#f7f5f2] pb-20 text-stone-950 dark:bg-neutral-950 dark:text-white">
    <div className="mx-auto max-w-7xl space-y-7 px-4 py-5 sm:space-y-10 sm:px-6 sm:py-8 lg:px-8">
      <header className="rounded-[26px] bg-[#231d18] p-5 text-white sm:p-8">
        <p className="flex items-center gap-2 text-xs font-bold text-orange-200"><ReceiptPercentIcon className="h-4 w-4" /> TARIFS OFFICIELS HDMARKET</p>
        <h1 className="mt-2 text-3xl font-black leading-tight tracking-tight sm:text-4xl">Plans & tarifs</h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-stone-300 sm:text-base">Vendez, développez votre boutique et gagnez en visibilité. Retrouvez les frais applicables avant de vous engager.</p>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-bold"><GlobeAltIcon className="h-4 w-4 shrink-0" />{fee?.country?.name || country?.name || 'Marché sélectionné'}{currency?.code ? ` · ${currency.code}` : ''}</p>
            <p role="status" className="mt-1 text-xs text-stone-300">{failed ? 'Actualisation indisponible' : busy || loading ? 'Vérification des tarifs…' : 'Tarifs actualisés depuis le serveur'}</p>
          </div>
          <button type="button" onClick={refresh} disabled={busy || countryLoading} className="flex min-h-11 items-center gap-2 rounded-xl border border-white/25 px-3 text-sm font-bold disabled:opacity-50">
            <ArrowPathIcon className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />Actualiser
          </button>
        </div>
      </header>
      {failed && <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">Certains tarifs n’ont pas pu être vérifiés. Aucun montant non confirmé n’est affiché. Réessayez avec Actualiser.</div>}

      <section aria-labelledby="main-plans-title">
        <p className="text-xs font-bold uppercase tracking-wider text-[#c54c00] dark:text-orange-300">Commencer à vendre</p>
        <h2 id="main-plans-title" className="mt-1 text-2xl font-black">Services essentiels</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <PlanCard id="listing-plan" icon={DocumentPlusIcon} category="Publication" title="Publier un produit" price={feeLabel} suffix="du prix de l’annonce" loading={loading} primary
            description="Les frais sont calculés selon le prix de votre produit lors de sa validation."
            features={['Montant affiché avant confirmation', 'Pas de forfait mensuel pour cette publication']}
            action={sellingEnabled && fee ? protectedAction('/seller/products?create=1', 'Créer une annonce') : null} />
          <PlanCard id="shop-plan" icon={BuildingStorefrontIcon} category="Compte professionnel" title="Devenir une boutique" price={conversionLabel} suffix="paiement unique" loading={loading}
            description="Créez votre espace professionnel et votre catalogue public."
            features={['Page boutique personnalisable', 'Outils et statistiques vendeur']}
            action={(conversionEnabled || user?.accountType === 'shop') && fee ? conversionAction : null} />
          {isFeatureEnabled('enable_installments', { defaultValue: true }) && <PlanCard id="installments-plan" icon={ReceiptPercentIcon} category="Paiement flexible" title="Vente par tranches" price="Selon le produit"
            description="Le premier versement et la durée sont propres à chaque annonce éligible."
            features={['Échéancier visible avant la commande', 'Suivi des versements dans l’application']}
            action={{ to: '/products', label: 'Voir les produits' }} />}
        </div>
      </section>

      <section aria-labelledby="boost-plans-title">
        <p className="text-xs font-bold uppercase tracking-wider text-[#c54c00] dark:text-orange-300">Gagner en visibilité</p>
        <h2 id="boost-plans-title" className="mt-1 text-2xl font-black">Boosts à la carte</h2>
        <p className="mt-1 text-sm text-stone-600 dark:text-neutral-400">Les prix varient selon la ville, la durée et les campagnes actives.</p>
        {!boostEnabled ? <p className="mt-3 rounded-2xl bg-white p-4 text-sm dark:bg-neutral-900">Les boosts sont temporairement indisponibles.</p> :
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Object.entries(BOOST_META).map(([type, meta]) => {
              const Icon = meta.icon;
              const rows = boost.isError ? [] : (boost.data || []).filter(item => item.type === type);
              const groups = getBoostPriceGroups(rows);
              const hasPrice = groups.length > 0 && Boolean(currency?.code);
              return <article key={type} data-testid={`boost-${type}`} className={cardClass}>
                <div className="flex items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-stone-100 text-stone-800 dark:bg-neutral-800 dark:text-white"><Icon className="h-5 w-5" /></span><h3 className="text-lg font-black">{meta.title}</h3></div>
                <p className="mt-2 text-sm text-stone-600 dark:text-neutral-300">{meta.description}</p>
                <div className="my-4 space-y-2">
                  {boost.isPending || countryLoading ? <Price loading /> : hasPrice ? groups.map(group => <div key={group.period}>
                    <p className="text-xs font-semibold text-stone-500 dark:text-neutral-400">{group.rows.length > 1 ? 'À partir de' : group.rows[0].city || 'Tarif général'}</p>
                    <Price value={formatMoney(group.rows[0].amount)} suffix={PERIOD_LABELS[group.period]} />
                  </div>) : <p className="text-sm font-semibold text-stone-500">{boost.isError ? 'Tarif indisponible' : 'Aucun tarif actif'}</p>}
                  {hasPrice && groups.some(g => g.rows.some(row => row.campaign)) && <p className="text-xs font-bold text-orange-700 dark:text-orange-300">Campagne saisonnière incluse</p>}
                  {hasPrice && groups.reduce((n, g) => n + g.rows.length, 0) > 1 && <details className="rounded-xl bg-stone-50 p-3 text-sm dark:bg-neutral-800">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-bold">Détail des tarifs <ChevronDownIcon className="h-4 w-4" /></summary>
                    <ul className="mt-2 space-y-2">{groups.flatMap(group => group.rows.map(row => <li key={`${group.period}:${row.city || 'general'}`} className="flex flex-wrap justify-between gap-1 border-t border-stone-200 pt-2 dark:border-neutral-700"><span>{row.city || 'Général'}</span><span className="font-bold">{formatMoney(row.amount)} <small>{PERIOD_LABELS[group.period]}</small></span></li>))}</ul>
                  </details>}
                </div>
                <Action action={hasPrice ? type === 'SHOP_BOOST' && user?.accountType !== 'shop' ? conversionEnabled ? conversionAction : null : protectedAction('/seller/boosts', 'Découvrir les boosts') : null} />
              </article>;
            })}
          </div>}
      </section>

      <section className={cardClass} aria-labelledby="variable-fees-title">
        <h2 id="variable-fees-title" className="text-xl font-black">Frais variables</h2>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {[{icon:TruckIcon, title:'Livraison', description:'Le montant dépend de l’adresse, de la boutique et du mode de livraison. Il est calculé avant de confirmer la commande.'},
            {icon:CubeIcon, title:'Achat d’un produit', description:'Le vendeur fixe le prix. Les remises et frais applicables sont affichés lors du checkout.'}].map(({icon:Icon,title,description}) => <div key={title} className="flex gap-3 rounded-xl bg-stone-50 p-4 dark:bg-neutral-800"><Icon className="h-5 w-5 shrink-0 text-[#e85d00]" /><div><h3 className="font-bold">{title}</h3><p className="mt-1 text-sm leading-relaxed text-stone-600 dark:text-neutral-300">{description}</p></div></div>)}
        </div>
        <div className="mt-4 flex gap-2 border-t border-stone-200 pt-4 text-xs leading-relaxed text-stone-600 dark:border-neutral-800 dark:text-neutral-400"><ShieldCheckIcon className="h-5 w-5 shrink-0 text-emerald-600" /><span>Les tarifs sont réactualisés automatiquement. Le montant calculé par le serveur lors de la confirmation du paiement fait foi.</span></div>
      </section>
    </div>
  </div>;
}
