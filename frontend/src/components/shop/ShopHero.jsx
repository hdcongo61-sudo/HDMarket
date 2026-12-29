import React from 'react';
import ShopQr from './ShopQr';
import ShopLogoPreview from './ShopLogoPreview';
import { ArrowLeftIcon, ArrowPathIcon, CubeIcon, HeartIcon, MagnifyingGlassIcon, MapPinIcon, ShareIcon, ShieldCheckIcon, SparklesIcon, StarIcon } from '@heroicons/react/24/outline';
import { formatCount, formatRatingLabel } from './shopProfileHelpers';

const isCloudinaryUrl = (url = '') =>
  typeof url === 'string' && url.includes('res.cloudinary.com') && url.includes('/upload/');

const injectTransform = (url = '', transform = '') => {
  if (!isCloudinaryUrl(url) || !transform) return url;
  return url.replace('/upload/', `/upload/${transform}/`);
};

const getDesktopBannerUrl = (url = '') =>
  injectTransform(url, 'c_limit,w_1600,q_auto,f_auto');

const getMobileBannerUrl = (url = '') =>
  injectTransform(url, 'c_limit,w_900,q_auto,f_auto');

const getLogoUrl = (url = '') =>
  injectTransform(url, 'c_fill,g_auto,w_256,h_256,q_auto,f_auto');

const HeroButton = ({ label, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-800 transition hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white active:scale-95"
  >
    {children}
  </button>
);

export default function ShopHero({
  shop,
  isCertifiedShop,
  openingSummary,
  ratingAverage,
  ratingCount,
  stats = [],
  hasActivePromo,
  hasFreeDelivery,
  yearsActiveLabel,
  isOwnShop,
  isFollowing,
  followDisabled,
  followPending,
  onFollowToggle,
  productSearch,
  onProductSearchChange,
  onBack,
  onShare,
  onImageOpen,
  t
}) {
  const banner = shop?.shopBanner || shop?.shopBannerMobile || '';
  const mobileBanner = shop?.shopBannerMobile || shop?.shopBanner || '';
  const shopName = String(shop?.shopName || shop?.name || 'Boutique HDMarket').trim();
  const location = [shop?.commune, shop?.city].filter(Boolean).join(', ');
  const isOpen = Boolean(openingSummary?.isOpen);
  const hasHours = openingSummary?.isOpen != null;

  return (
    <section className="hd-shop-hero sm:rounded-3xl">
      <div className="overflow-hidden bg-white sm:rounded-t-3xl dark:bg-neutral-900">
        <div className="px-3 pt-2 sm:px-5 sm:pt-4">
          {/* Rangée haute : retour, recherche en boutique, partage */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <HeroButton label={t('common.back', 'Retour')} onClick={onBack}>
              <ArrowLeftIcon className="h-[19px] w-[19px]" />
            </HeroButton>
            <div className="relative min-w-0 flex-1">
              <MagnifyingGlassIcon
                className="pointer-events-none absolute left-2.5 sm:left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 h-4 w-4" />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => onProductSearchChange(e.target.value)}
                placeholder={t('shop_profile.search_in_shop_short', 'Dans la boutique')}
                aria-label={t('shop_profile.search_in_shop', 'Rechercher dans la boutique')}
                className="h-10 w-full rounded-full border border-neutral-200 bg-stone-50 pl-8 pr-2 text-xs sm:pl-10 sm:pr-4 sm:text-sm font-medium text-neutral-900 shadow-sm outline-none ring-0 transition placeholder:text-neutral-400 focus:ring-2 focus:ring-orange-400 dark:bg-neutral-900 dark:text-white dark:placeholder:text-neutral-500"
              />
            </div>
            <ShopQr key={shop._id} shop={shop} />
            <HeroButton label={t('shop_profile.share', 'Partager')} onClick={onShare}>
              <ShareIcon className="h-[18px] w-[18px]" />
            </HeroButton>
          </div>

          {banner && (
            <button type="button" key={banner + mobileBanner} aria-haspopup="dialog"
              aria-label={t('shop_profile.view_cover', 'Agrandir la couverture')}
              title={t('shop_profile.view_cover', 'Agrandir la couverture')}
              onClick={() => onImageOpen({
                src: window.matchMedia('(min-width: 640px)').matches ? banner : mobileBanner,
                kind: 'cover'
              })}
              className="mt-3 block w-full cursor-zoom-in [&[hidden]]:hidden overflow-hidden rounded-xl bg-stone-50 dark:bg-neutral-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-700">
              <picture className="block">
                <source media="(min-width: 640px)" srcSet={getDesktopBannerUrl(banner)} />
                <img
                  src={getMobileBannerUrl(mobileBanner)}
                  alt={`${t('shop_profile.banner', 'Bannière')} ${shopName}`}
                  className="block aspect-[2/1] w-full object-contain sm:aspect-[4/1]"
                  onError={event => { event.currentTarget.closest('button').hidden = true; }}
                  onLoad={event => { event.currentTarget.closest('button').hidden = false; }}
                />
              </picture>
            </button>
          )}

          {/* Identité de la boutique */}
          <div className="hd-shop-identity py-3 flex items-center gap-2 sm:py-4 sm:gap-4">
            <ShopLogoPreview key={shop?.shopLogo || 'initial'} logo={shop?.shopLogo} thumbnail={getLogoUrl(shop?.shopLogo)}
              shopName={shopName} label={t('shop_profile.view_logo', 'Agrandir le logo')} onOpen={onImageOpen}
              className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-2xl border-2 border-white/80 bg-white shadow-md sm:h-20 sm:w-20 dark:bg-neutral-900"
              initialClassName="text-2xl font-black text-[var(--shop-color)] sm:text-3xl" />

            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="line-clamp-2 text-base font-black leading-tight tracking-tight text-neutral-950 sm:text-2xl dark:text-white">
                  {shopName}
                </h1>
                {isCertifiedShop ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-black text-emerald-700 shadow-sm">
                    <ShieldCheckIcon className="h-3 w-3" />
                    {t('shop_profile.verified', 'Boutique vérifiée')}
                  </span>
                ) : null}
              </div>
              {location && <p className="mt-1 flex min-w-0 items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300">
                <MapPinIcon className="h-3 w-3 shrink-0" /><span className="truncate">{location}</span>
              </p>}
            </div>

            {!isOwnShop ? (
              <button
                type="button"
                onClick={onFollowToggle}
                aria-pressed={isFollowing}
                disabled={followDisabled || followPending}
                className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-white px-2.5 sm:px-4 text-xs font-black text-[#FF3D00] shadow-md transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {followPending ? (
                  <ArrowPathIcon className="animate-spin h-3.5 w-3.5" />
                ) : (
                  <HeartIcon className={`h-3.5 w-3.5 ${isFollowing ? 'fill-current' : ''}`} />
                )}
                {isFollowing
                  ? t('shop_profile.following', 'Suivi')
                  : t('shop_profile.follow', 'Suivre')}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* ── Statistiques de la boutique ───────────────── */}
      <div className="px-3 sm:px-5">
        <div className="grid grid-cols-4 rounded-xl sm:rounded-2xl bg-white px-1 py-1.5 shadow-sm ring-1 ring-black/5 sm:py-3 dark:bg-neutral-900 dark:ring-white/10">
          {stats.map((item) => (
            <div key={item.label} className="min-w-0 px-1 text-center sm:px-2">
              <p className="truncate text-base font-black text-[#FF3D00] sm:text-xl">
                {item.value}
              </p>
              <p className="mt-0.5 break-words text-[10px] leading-tight font-medium text-neutral-500 sm:text-xs dark:text-neutral-400">
                {item.label}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* ── Informations détaillées ─────────────────────────────────── */}
      <div className="mt-1.5 px-3 pb-0.5 sm:mt-2 sm:px-5 sm:pb-2">
        <div className="rounded-2xl bg-white p-1.5 ring-1 ring-black/5 sm:p-3 dark:bg-neutral-900 dark:ring-white/10">
          <div className="flex flex-wrap items-center gap-1 sm:gap-2">
            <span
              className={`inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full px-2 text-[11px] font-bold sm:min-h-8 sm:px-3 sm:text-xs ${
                !hasHours ? 'bg-neutral-100 text-neutral-700' : isOpen
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                  : 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
              }`}
            >
              {hasHours && <span className={`h-2 w-2 rounded-full ${isOpen ? 'bg-emerald-500' : 'bg-rose-500'}`} />}
              {openingSummary?.statusText}
            </span>
            <span className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full bg-amber-50 px-2 text-[11px] font-bold sm:min-h-8 sm:px-3 sm:text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
              <StarIcon className="fill-current h-[13px] w-[13px]" />
              {ratingCount > 0
                ? `${formatRatingLabel(ratingAverage)}/5 · ${formatCount(ratingCount)} ${t('shop_profile.reviews_count', 'Avis')}`
                : <><span className="sm:hidden">0 {t('shop_profile.reviews_count', 'Avis').toLowerCase()}</span><span className="hidden sm:inline">{t('shop_profile.no_reviews_yet', 'Aucun avis pour le moment')}</span></>}
            </span>
            {hasActivePromo ? (
              <span className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full bg-[var(--shop-color)] px-2 text-[11px] font-bold sm:min-h-8 sm:px-3 sm:text-xs text-[var(--shop-color-contrast)]">
                <SparklesIcon className="h-[13px] w-[13px]" />
                {formatCount(shop?.activePromoCountNow)} promo(s)
              </span>
            ) : null}
            {hasFreeDelivery ? (
              <span className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full bg-sky-50 px-2 text-[11px] font-bold sm:min-h-8 sm:px-3 sm:text-xs text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">
                <CubeIcon className="h-[13px] w-[13px]" />
                Livraison offerte
              </span>
            ) : null}
          </div>


        </div>
      </div>
    </section>
  );
}
