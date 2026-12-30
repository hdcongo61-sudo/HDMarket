import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeftIcon, ArrowPathIcon, BeakerIcon, BellIcon, ChevronRightIcon, CpuChipIcon, CurrencyDollarIcon, GlobeAltIcon, ShieldExclamationIcon } from '@heroicons/react/24/outline';
import { resolveUserProfileImage } from '../utils/userAvatar';
import { useQueryClient } from '@tanstack/react-query';
import AuthContext from '../context/AuthContext';
import { useAppSettings } from '../context/AppSettingsContext';
import LanguageSwitcher from '../components/settings/LanguageSwitcher';
import CurrencySelector from '../components/settings/CurrencySelector';
import CitySelector from '../components/settings/CitySelector';
import { useToast } from '../context/ToastContext';
import { unregisterServiceWorker } from '../utils/serviceWorker';
import { clearAllCache } from '../services/api';
import api from '../services/api';
import indexedDB, { STORES } from '../utils/indexedDB';
import { clearSearchCache } from '../utils/searchCache';
import { appConfirm } from '../utils/appDialog';

// ── Notification Toggle Component ──
const NotifToggle = React.memo(({ label, checked, onChange }) => (
  <div className="flex items-center justify-between gap-3 py-2.5">
    <span className="text-sm font-medium text-gray-700 dark:text-neutral-200">{label}</span>
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 ${
        checked ? 'bg-[#e85d00]' : 'bg-black/15 dark:bg-white/25'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  </div>
));

// ── Settings card with an accent icon chip + heading ──
const SectionCard = ({ id, icon: Icon, title, subtitle, action, children }) => (
  <section id={id} className="scroll-mt-28 rounded-2xl bg-white p-4 ring-1 ring-[#e2dcd2] dark:bg-neutral-950 dark:ring-neutral-800">
    <div className="flex items-center gap-2.5">
      {Icon && (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fff0e4] text-[#e85d00]">
          <Icon className="h-[17px] w-[17px]" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-black text-gray-900 dark:text-white">{title}</h2>
        {subtitle && (
          <p className="mt-0.5 text-[11px] font-medium leading-snug text-gray-500 dark:text-neutral-400">
            {subtitle}
          </p>
        )}
      </div>
      {action}
    </div>
    {children && <div className="mt-3.5">{children}</div>}
  </section>
);

// ── A labelled row inside a card (for stacked selectors) ──
const SettingRow = ({ label, children }) => (
  <div className="space-y-2 py-3 first:pt-0 last:pb-0">
    <p className="text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-neutral-400">{label}</p>
    {children}
  </div>
);

// ── A notification category with a colored dot ──
const NotifGroup = ({ dotClass, title, items, notifPrefs, onToggle }) => (
  <div className="py-1.5">
    <p className="mb-1 flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-gray-500 dark:text-neutral-400">
      <span className={`h-2 w-2 rounded-full ${dotClass}`} />
      {title}
    </p>
    {items.map(([key, label]) => (
      <NotifToggle key={key} label={label} checked={!!notifPrefs[key]} onChange={() => onToggle(key)} />
    ))}
  </div>
);

export default function UserSettings() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const {
    formatPrice,
    savingPreferences,
    t,
    refreshSettings,
    assistantChatEnabled,
    setAssistantChatEnabled
  } = useAppSettings();
  const [clearingPwaCache, setClearingPwaCache] = useState(false);
  const [hardRefreshing, setHardRefreshing] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState(null);
  const [savingNotifPrefs, setSavingNotifPrefs] = useState(false);
  const [betaStatus, setBetaStatus] = useState(null);
  const [requestingBeta, setRequestingBeta] = useState(false);

  const previewPrice = useMemo(() => formatPrice(125000), [formatPrice]);

  useEffect(() => {
    refreshSettings({ forceRefresh: false });
  }, [refreshSettings]);

  useEffect(() => {
    if (location.hash !== '#notifications') return undefined;
    const timeoutId = window.setTimeout(() => {
      document.getElementById('notifications')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start'
      });
    }, 120);
    return () => window.clearTimeout(timeoutId);
  }, [location.hash]);

  // Load notification preferences
  useEffect(() => {
    let cancelled = false;
    api.get('/users/notification-preferences')
      .then(({ data }) => {
        if (!cancelled) setNotifPrefs(data?.preferences || {});
      })
      .catch(() => {
        if (!cancelled) setNotifPrefs({});
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api.get('/features/beta/me')
      .then(({ data }) => {
        if (!cancelled) setBetaStatus(data || { betaTester: false, application: { status: 'none' } });
      })
      .catch(() => {
        if (!cancelled) setBetaStatus({ betaTester: false, application: { status: 'none' } });
      });
    return () => { cancelled = true; };
  }, []);

  const requestBetaAccess = useCallback(async () => {
    if (requestingBeta || betaStatus?.betaTester || betaStatus?.application?.status === 'pending') return;
    setRequestingBeta(true);
    try {
      const { data } = await api.post('/features/beta/request', {});
      setBetaStatus((current) => ({
        ...(current || {}),
        betaTester: Boolean(data?.betaTester),
        application: { ...(current?.application || {}), status: data?.status || 'pending' }
      }));
      showToast(data?.message || 'Demande bêta envoyée.', { variant: 'success' });
    } catch (error) {
      showToast(error?.response?.data?.message || 'Impossible d’envoyer la demande bêta.', { variant: 'error' });
    } finally {
      setRequestingBeta(false);
    }
  }, [betaStatus?.application?.status, betaStatus?.betaTester, requestingBeta, showToast]);

  const handleNotifToggle = useCallback(async (key) => {
    if (!notifPrefs || savingNotifPrefs) return;
    const currentVal = notifPrefs[key];
    const newVal = !currentVal;
    // Optimistic update
    setNotifPrefs((prev) => ({ ...prev, [key]: newVal }));
    setSavingNotifPrefs(true);
    try {
      await api.patch('/users/notification-preferences', { [key]: newVal });
    } catch (err) {
      // Revert on failure
      console.error('[UserSettings] Failed to save notification preference:', key, err);
      setNotifPrefs((prev) => ({ ...prev, [key]: currentVal }));
      showToast(t('settings.notifError', 'Impossible d\'enregistrer la préférence.'), { variant: 'error' });
    } finally {
      setSavingNotifPrefs(false);
    }
  }, [notifPrefs, savingNotifPrefs, showToast, t]);

  const softRefreshCurrentRoute = useCallback(() => {
    const params = new URLSearchParams(location.search || '');
    params.set('refresh', String(Date.now()));
    const search = params.toString();
    navigate(`${location.pathname}${search ? `?${search}` : ''}`, { replace: true });
  }, [location.pathname, location.search, navigate]);

  const handleClearPwaCache = useCallback(async () => {
    if (clearingPwaCache) return;
    const shouldContinue =
      typeof window === 'undefined'
        ? true
        : await appConfirm(
            t(
              'settings.cache.confirm',
              'Cette action vide tout le cache utilisateur (PWA + donnees locales) puis recharge l’application. Continuer ?'
            )
          );
    if (!shouldContinue) return;

    setClearingPwaCache(true);
    try {
      queryClient.clear();
      const cleanupTasks = [
        clearAllCache(),
        clearSearchCache(),
        indexedDB.clear(STORES.CACHE),
        indexedDB.clear(STORES.PRODUCTS),
        indexedDB.clear(STORES.SEARCH_RESULTS),
        indexedDB.clear(STORES.SHOP_DATA)
      ];
      const cleanupResults = await Promise.allSettled(cleanupTasks);

      if (typeof window !== 'undefined') {
        const removableKeys = [
          'cached_orders',
          'hdmarket:cache-keys',
          'hdmarket:recent-product-views',
          'hdmarket_saved_searches',
          'hdmarket_custom_nav_items',
          'hdmarket_chat_hidden',
          'hdmarket_chat_button_collapsed'
        ];
        const removablePrefixes = [
          'hdmarket:api-cache:',
          'hdmarket:shop-snapshot:',
          'hdmarket:search-cache:',
          'hdmarket_chat_key_'
        ];
        removableKeys.forEach((key) => {
          try {
            localStorage.removeItem(key);
          } catch {
            // ignore storage errors
          }
        });
        try {
          const keysToRemove = [];
          for (let i = 0; i < localStorage.length; i += 1) {
            const key = localStorage.key(i);
            if (!key) continue;
            if (removablePrefixes.some((prefix) => key.startsWith(prefix))) {
              keysToRemove.push(key);
            }
          }
          keysToRemove.forEach((key) => localStorage.removeItem(key));
        } catch {
          // ignore storage errors
        }
        try {
          sessionStorage.clear();
        } catch {
          // ignore storage errors
        }
      }

      const swResult = await Promise.resolve(unregisterServiceWorker())
        .then(() => ({ ok: true }))
        .catch(() => ({ ok: false }));

      const hasAnyFailure = cleanupResults.some((entry) => entry.status === 'rejected') || !swResult.ok;
      if (hasAnyFailure) {
        showToast(
          t(
            'settings.cache.partial',
            'Cache utilisateur nettoye partiellement. Rechargement recommande.'
          ),
          { variant: 'warning' }
        );
      } else {
        showToast(t('settings.cache.cleared', 'Cache utilisateur vide. Rechargement...'), {
          variant: 'success'
        });
      }
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          softRefreshCurrentRoute();
        }, 650);
      }
    } catch (error) {
      showToast(
        t('settings.cache.error', 'Impossible de vider le cache PWA pour le moment.'),
        { variant: 'error' }
      );
    } finally {
      setClearingPwaCache(false);
    }
  }, [clearingPwaCache, queryClient, showToast, softRefreshCurrentRoute, t]);

  const handleHardRefresh = useCallback(async () => {
    if (hardRefreshing) return;
    setHardRefreshing(true);
    if (typeof window === 'undefined') {
      setHardRefreshing(false);
      return;
    }
    try {
      await Promise.allSettled([
        queryClient.invalidateQueries(),
        Promise.resolve(refreshSettings())
      ]);
      softRefreshCurrentRoute();
      showToast(
        t('settings.cache.refreshed', 'Donnees actualisees sans rechargement complet.'),
        { variant: 'success' }
      );
    } finally {
      setHardRefreshing(false);
    }
  }, [hardRefreshing, queryClient, refreshSettings, showToast, softRefreshCurrentRoute, t]);

  return (
    <div className="min-h-screen bg-[#f5f2ee] pb-24 dark:bg-neutral-950">
      <header className="sticky top-0 z-30 border-b border-[#e2dcd2] bg-white/95 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/95">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <Link
            to="/profile"
            className="grid h-10 w-10 place-items-center rounded-full border border-[#e2dcd2] text-[#6b6459] transition active:bg-[#f5f2ee] dark:border-neutral-800"
            aria-label={t('settings.back', 'Retour')}
          >
            <ArrowLeftIcon className="h-[18px] w-[18px]" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-black text-gray-900 dark:text-white">{t('settings.title', 'Paramètres')}</h1>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 dark:text-neutral-400">
              <span className={`h-1.5 w-1.5 rounded-full ${savingPreferences ? 'animate-pulse bg-amber-500' : 'bg-emerald-500'}`} />
              {savingPreferences ? t('settings.syncing', 'Synchronisation en cours...') : t('settings.saved', 'Enregistré')}
            </p>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pt-4">
        {/* Quick section nav */}
        <nav className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Sections des paramètres">
          {[
            { href: '#region', label: t('settings.localization', 'Région & langue') },
            { href: '#assistant', label: t('settings.assistantChat', 'Assistant') },
            { href: '#notifications', label: t('settings.notifications', 'Notifications') },
            { href: '#cache', label: t('settings.cache.title', 'Maintenance') }
          ].map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="inline-flex min-h-9 shrink-0 items-center rounded-full bg-white px-3.5 text-[11px] font-black text-[#6b6459] ring-1 ring-[#e2dcd2] transition active:scale-95 dark:bg-neutral-900 dark:text-neutral-300 dark:ring-neutral-800"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <Link
          to="/profile"
          className="flex items-center gap-3 rounded-2xl bg-white p-3.5 ring-1 ring-[#e2dcd2] transition active:scale-[0.99] dark:bg-neutral-950 dark:ring-neutral-800"
        >
          {resolveUserProfileImage(user) ? (
            <img
              src={resolveUserProfileImage(user)}
              alt={user?.name || t('settings.user', 'Utilisateur')}
              className="h-14 w-14 shrink-0 rounded-2xl object-cover ring-1 ring-black/5 dark:ring-white/10"
            />
          ) : (
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#e85d00] text-xl font-black text-white">
              {user?.name?.charAt(0)?.toUpperCase() || 'U'}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-black text-gray-900 dark:text-white">
              {user?.name || t('settings.user', 'Utilisateur')}
            </p>
            <p className="truncate text-xs font-medium text-gray-500 dark:text-neutral-400">
              {[user?.phone, user?.city].filter(Boolean).join(' · ') || '-'}
            </p>
            <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#e85d00]">
              {t('settings.editProfile', 'Modifier le profil')}
            </span>
          </div>
          <ChevronRightIcon className="shrink-0 text-gray-400 h-[18px] w-[18px]" />
        </Link>

        <SectionCard id="privacy" icon={ShieldExclamationIcon} title="Confidentialité et mes droits" subtitle="Vos choix restent modifiables à tout moment.">
          <div className="grid gap-2 sm:grid-cols-2">
            <Link to="/cookies" className="flex min-h-11 items-center rounded-xl border border-neutral-300 px-3 text-sm font-bold text-[#9a3412] dark:text-orange-300">Cookies et confidentialité</Link>
            <Link to="/confidentialite#mes-droits" className="flex min-h-11 items-center rounded-xl border border-neutral-300 px-3 text-sm font-bold text-[#9a3412] dark:text-orange-300">Accès, rectification et suppression</Link>
          </div>
        </SectionCard>

        <SectionCard
          id="region"
          icon={GlobeAltIcon}
          title={t('settings.localization', 'Région & langue')}
          subtitle={t('settings.localizationDescription', 'Langue, devise et ville de livraison.')}
        >
          <div className="divide-y divide-black/5 dark:divide-white/10">
            <SettingRow label={t('settings.language', 'Langue')}>
              <LanguageSwitcher />
            </SettingRow>
            <SettingRow label={t('settings.currency', 'Devise')}>
              <CurrencySelector />
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-gray-500 dark:text-neutral-400">
                <CurrencyDollarIcon className="text-[#e85d00] h-3 w-3" />
                {t('settings.pricePreview', 'Apercu prix')}: <span className="font-bold text-gray-700 dark:text-neutral-200">{previewPrice}</span>
              </p>
            </SettingRow>
            <SettingRow label={t('settings.city', 'Ville')}>
              <CitySelector />
            </SettingRow>
          </div>
        </SectionCard>

        <SectionCard
          id="assistant"
          icon={CpuChipIcon}
          title={t('settings.assistantChat', 'Assistant chat')}
          subtitle={t(
            'settings.assistantChatDescription',
            'Activez ou desactivez le bouton flottant de l’assistant HDMarket.'
          )}
        >
          <NotifToggle
            label={
              assistantChatEnabled
                ? t('settings.assistantChatEnabled', 'Assistant active')
                : t('settings.assistantChatDisabled', 'Assistant desactive')
            }
            checked={assistantChatEnabled}
            onChange={() => setAssistantChatEnabled(!assistantChatEnabled)}
          />
        </SectionCard>

        <SectionCard
          icon={BeakerIcon}
          title="Programme bêta"
          subtitle="Testez en avant-première les fonctionnalités HDMarket et partagez vos retours."
        >
          {betaStatus?.betaTester ? (
            <div className="rounded-xl bg-emerald-50 px-3 py-3 text-sm font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
              Vous êtes testeur bêta approuvé. Les nouveautés qui vous sont attribuées apparaîtront automatiquement.
            </div>
          ) : betaStatus?.application?.status === 'pending' ? (
            <div className="rounded-xl bg-amber-50 px-3 py-3 text-sm font-semibold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
              Votre demande est en cours d’examen par l’équipe HDMarket.
            </div>
          ) : (
            <button
              type="button"
              onClick={requestBetaAccess}
              disabled={requestingBeta}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-neutral-900 px-4 text-sm font-black text-white transition active:scale-[0.98] disabled:opacity-60 dark:bg-white dark:text-neutral-900"
            >
              <BeakerIcon className={`h-4 w-4 ${requestingBeta ? 'animate-pulse' : ''}`} />
              {requestingBeta ? 'Envoi…' : 'Devenir testeur bêta'}
            </button>
          )}
        </SectionCard>

        {/* ── Notification Preferences ── */}
        <SectionCard
          id="notifications"
          icon={BellIcon}
          title={t('settings.notifications', 'Notifications')}
          subtitle={t('settings.notifDescription', 'Choisissez les notifications que vous souhaitez recevoir.')}
        >
          {!notifPrefs ? (
            <p className="py-3 text-center text-sm text-gray-400">{t('settings.loading', 'Chargement...')}</p>
          ) : (
            <div className="divide-y divide-black/5 dark:divide-white/10">
              <NotifGroup
                dotClass="bg-[#e85d00]"
                title={t('settings.notifOrders', 'Commandes')}
                notifPrefs={notifPrefs}
                onToggle={handleNotifToggle}
                items={[
                  ['order_created', t('settings.notifOrderCreated', 'Commande confirmée')],
                  ['order_received', t('settings.notifOrderReceived', 'Nouvelle commande reçue')],
                  ['order_delivering', t('settings.notifOrderDelivering', 'Colis en route')],
                  ['order_delivered', t('settings.notifOrderDelivered', 'Commande livrée')],
                  ['order_cancelled', t('settings.notifOrderCancelled', 'Commande annulée')],
                  ['order_message', t('settings.notifOrderMessage', 'Nouveau message commande')],
                  ['order_reminder', t('settings.notifOrderReminder', 'Rappel de commande')],
                  ['review_reminder', t('settings.notifReviewReminder', 'Rappel d\'avis')]
                ]}
              />
              <NotifGroup
                dotClass="bg-emerald-500"
                title={t('settings.notifPayments', 'Paiements')}
                notifPrefs={notifPrefs}
                onToggle={handleNotifToggle}
                items={[
                  ['payment_pending', t('settings.notifPaymentPending', 'Paiement en attente')],
                  ['installment_due_reminder', t('settings.notifInstallmentDue', 'Échéance approche')],
                  ['installment_overdue_warning', t('settings.notifInstallmentOverdue', 'Tranche en retard')]
                ]}
              />
              <NotifGroup
                dotClass="bg-sky-500"
                title={t('settings.notifSocial', 'Social')}
                notifPrefs={notifPrefs}
                onToggle={handleNotifToggle}
                items={[
                  ['product_comment', t('settings.notifComment', 'Commentaires')],
                  ['reply', t('settings.notifReply', 'Réponses')],
                  ['favorite', t('settings.notifFavorite', 'Ajouts aux favoris')],
                  ['rating', t('settings.notifRating', 'Évaluations')],
                  ['shop_review', t('settings.notifShopReview', 'Avis boutique')],
                  ['shop_follow', t('settings.notifShopFollow', 'Nouveaux abonnés')]
                ]}
              />
              <NotifGroup
                dotClass="bg-violet-500"
                title={t('settings.notifEngagement', 'Découvertes & Bons plans')}
                notifPrefs={notifPrefs}
                onToggle={handleNotifToggle}
                items={[
                  ['price_drop', t('settings.notifPriceDrop', '📉 Baisse de prix sur mes favoris')],
                  ['favorite_product_updated', t('settings.notifFavoriteProductUpdated', '✏️ Modifications de mes favoris')],
                  ['back_in_stock', t('settings.notifBackInStock', '🔄 Produit de retour en stock')],
                  ['abandoned_cart', t('settings.notifAbandonedCart', '🛒 Rappel panier oublié')],
                  ['seller_new_product', t('settings.notifSellerNewProduct', '🆕 Nouveautés des boutiques suivies')],
                  ['weekly_digest', t('settings.notifWeeklyDigest', '📊 Récap hebdomadaire')]
                ]}
              />
              <NotifGroup
                dotClass="bg-gray-400"
                title={t('settings.notifAccount', 'Compte')}
                notifPrefs={notifPrefs}
                onToggle={handleNotifToggle}
                items={[
                  ['admin_broadcast', t('settings.notifAdminBroadcast', 'Messages HDMarket')],
                  ['onboarding', t('settings.notifOnboarding', 'Conseils pour bien démarrer')],
                  ['account_restriction', t('settings.notifAccountRestriction', 'Restrictions de compte')],
                  ['dispute_created', t('settings.notifDisputeCreated', 'Litiges')]
                ]}
              />
            </div>
          )}
        </SectionCard>

        <SectionCard
          id="cache"
          icon={ShieldExclamationIcon}
          title={t('settings.cache.title', 'Maintenance cache')}
          subtitle={t(
            'settings.cache.description',
            'Supprime les caches locaux (PWA, IndexedDB, donnees temporaires) ou force un rechargement immediat.'
          )}
        >
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleHardRefresh}
              disabled={hardRefreshing || clearingPwaCache}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#e85d00] px-4 text-sm font-black text-white transition hover:bg-[#f45f00] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ArrowPathIcon className={`h-4 w-4 ${hardRefreshing ? 'animate-spin' : ''}`} />
              {hardRefreshing
                ? t('settings.cache.refreshing', 'Actualisation...')
                : t('settings.cache.hardRefresh', 'Hard refresh (forcer)')}
            </button>
            <button
              type="button"
              onClick={handleClearPwaCache}
              disabled={clearingPwaCache}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-black text-red-600 transition hover:bg-red-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400"
            >
              {clearingPwaCache
                ? t('settings.cache.clearing', 'Nettoyage en cours...')
                : t('settings.cache.action', 'Vider tout le cache utilisateur')}
            </button>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
