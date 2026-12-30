import RoutePageSkeleton from '../components/RoutePageSkeleton';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeftIcon, ArrowRightOnRectangleIcon, ArrowUpTrayIcon, ChatBubbleLeftRightIcon, CheckCircleIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon, ComputerDesktopIcon, CubeIcon, DevicePhoneMobileIcon, FlagIcon, GlobeAltIcon, MagnifyingGlassIcon, PencilIcon, PhotoIcon, PlusIcon, ShieldCheckIcon, SparklesIcon, Squares2X2Icon, TrashIcon, UserIcon, WindowIcon, XCircleIcon, XMarkIcon } from '@heroicons/react/24/outline';
import api, { clearCache } from '../services/api';
import { useToast } from '../context/ToastContext';
import { appConfirm } from '../utils/appDialog';
import { emitSettingsRefresh } from '../utils/settingsRefresh';
import HomeUsageGuideSetting from '../components/admin/HomeUsageGuideSetting';

const SETTINGS_SECTIONS = [
  ['#cartes-produit', 'Cartes produit'],
  ['#informations-app', 'Informations'],
  ['#authentification', 'Authentification'],
  ['#identite', 'Identité'],
  ['#banniere-hero', 'Accueil'],
  ['#banniere-pub', 'Bannière pub'],
  ['#demarrage', 'Démarrage'],
  ['#splash', 'Splash animé'],
  ['#mots-interdits', 'Mots interdits'],
  ['#contacts', 'Contacts'],
  ['#signalements', 'Signalements']
];

function SettingsSectionNavigation() {
  const scrollRef = useRef(null);
  const { search } = useLocation();
  const [edges, setEdges] = useState({ atStart: true, atEnd: false });
  const updateEdges = useCallback(() => {
    const row = scrollRef.current;
    if (!row) return;
    const next = {
      atStart: row.scrollLeft <= 2,
      atEnd: row.scrollLeft + row.clientWidth >= row.scrollWidth - 2
    };
    setEdges(previous => previous.atStart === next.atStart && previous.atEnd === next.atEnd ? previous : next);
  }, []);

  useEffect(() => {
    const row = scrollRef.current;
    if (!row) return undefined;
    updateEdges();
    const resize = new ResizeObserver(updateEdges);
    resize.observe(row);
    if (row.firstElementChild) resize.observe(row.firstElementChild);
    return () => resize.disconnect();
  }, [updateEdges]);

  const move = (direction) => {
    const row = scrollRef.current;
    if (!row) return;
    // Advance immediately and keep rapid repeated taps deterministic.
    // Native touch scrolling and momentum remain untouched.
    row.scrollLeft += direction * Math.max(120, row.clientWidth - 32);
    updateEdges();
  };

  return (
    <nav aria-label="Sections des paramètres" className="flex min-w-0 items-center gap-1 rounded-2xl border border-gray-200 bg-white/90 p-1.5 shadow-sm">
      <button type="button" aria-label="Sections précédentes" aria-controls="admin-settings-sections"
        disabled={edges.atStart} onClick={() => move(-1)}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#b94b00] hover:bg-[#FFF0E4] disabled:text-gray-300 disabled:opacity-60">
        <ChevronLeftIcon aria-hidden="true" className="h-5 w-5" />
      </button>
      <div id="admin-settings-sections" ref={scrollRef} onScroll={updateEdges}
        className="mobile-scroll-x min-w-0 flex-1 overflow-y-hidden [overscroll-behavior-x:contain] [touch-action:pan-x_pan-y_pinch-zoom]">
        <div className="flex w-max items-center gap-1.5">
          {SETTINGS_SECTIONS.map(([href, label]) => (
            <Link key={href} to={{ search, hash: href }}
              className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full bg-gray-100 px-3.5 text-xs font-bold text-gray-600 transition hover:bg-[#FFF0E4] hover:text-[#e85d00] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#e85d00]">
              {label}
            </Link>
          ))}
        </div>
      </div>
      <button type="button" aria-label="Sections suivantes" aria-controls="admin-settings-sections"
        disabled={edges.atEnd} onClick={() => move(1)}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#b94b00] hover:bg-[#FFF0E4] disabled:text-gray-300 disabled:opacity-60">
        <ChevronRightIcon aria-hidden="true" className="h-5 w-5" />
      </button>
    </nav>
  );
}

const formatDateInput = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};

const AUTH_PROVIDER_CONTROLS = [
  { id: 'email', label: 'E-mail / téléphone', detail: 'Mot de passe', loginKey: 'auth_email_login_enabled', registrationKey: 'auth_email_registration_enabled' },
  { id: 'google', label: 'Google', detail: 'Compte Google', loginKey: 'auth_google_login_enabled', registrationKey: 'auth_google_registration_enabled' },
  { id: 'apple', label: 'Apple', detail: 'Compte Apple', loginKey: 'auth_apple_login_enabled', registrationKey: 'auth_apple_registration_enabled' }
];

const DEFAULT_AUTH_SETTINGS = Object.fromEntries(
  AUTH_PROVIDER_CONTROLS.flatMap((provider) => [[provider.loginKey, true], [provider.registrationKey, true]])
);

const DEFAULT_PRODUCT_CARD_SETTINGS = Object.freeze({
  enable_product_card_image_carousel: true,
  enable_product_card_image_swipe: true,
  enable_product_card_auto_preview: false,
  enable_product_card_image_counter: true,
  enable_product_card_thumbnail_preview: true,
  product_card_gallery_animation_speed_ms: 360,
  product_card_gallery_lazy_load_distance_px: 400,
  product_card_gallery_default_mode: 'swipe',
  product_card_gallery_max_preload: 1
});

const PRODUCT_CARD_BOOLEAN_CONTROLS = [
  ['enable_product_card_image_carousel', 'Galerie multi-images', 'Active les indicateurs et modes d’aperçu sur les produits ayant plusieurs photos.'],
  ['enable_product_card_image_swipe', 'Swipe et glisser', 'Gestes tactiles, trackpad et glisser à la souris avec verrouillage du scroll vertical.'],
  ['enable_product_card_auto_preview', 'Aperçu automatique', 'Passe une fois à la deuxième photo après 2 secondes, puis revient à la première.'],
  ['enable_product_card_image_counter', 'Compteur d’images', 'Affiche la position courante et le nombre total de photos.'],
  ['enable_product_card_thumbnail_preview', 'Miniatures', 'Affiche une bande flottante au survol desktop ou à l’appui long mobile.']
];

const normalizeProductCardSettings = (runtime = {}) => ({
  ...DEFAULT_PRODUCT_CARD_SETTINGS,
  ...Object.fromEntries(Object.keys(DEFAULT_PRODUCT_CARD_SETTINGS).map((key) => [
    key,
    runtime?.[key] ?? DEFAULT_PRODUCT_CARD_SETTINGS[key]
  ]))
});

const HOME_PROMO_BACKGROUND_SLOTS = [
  { key: 'freeDelivery', field: 'homePromoFreeDeliveryBackground', label: 'Livraison offerte', hint: 'Fond de la carte verte' },
  { key: 'payForOther', field: 'homePromoPayForOtherBackground', label: 'Paiement par un proche', hint: 'Fond de la carte orange' },
  { key: 'buyForMe', field: 'homePromoBuyForMeBackground', label: 'Acheter Pour Moi', hint: 'Fond de la carte violette' },
  { key: 'parcel', field: 'homePromoParcelBackground', label: 'Envoi de colis', hint: 'Fond de la carte bleue' }
];

const DEFAULT_APP_INFORMATION = {
  appName: 'HDMarket',
  companyName: 'ETS HD Tech Filial',
  tagline: 'Marketplace sécurisée pour les vendeurs et acheteurs congolais.',
  description: 'Achetez et vendez en toute confiance, envoyez des colis et faites livrer vos courses, partout au Congo.',
  supportEmail: 'support@hdmarket.cg',
  legalEmail: 'support@hdmarket.cg',
  supportPhone: '',
  whatsappPhone: '',
  address: '',
  city: 'Brazzaville',
  country: 'République du Congo',
  website: 'https://www.hdmarket.store',
  rccm: '',
  niu: '',
  director: '',
  host: '',
  facebook: '',
  instagram: '',
  tiktok: '',
  youtube: '',
  linkedin: ''
};

const APP_INFORMATION_GROUPS = [
  {
    title: 'Identité',
    fields: [
      ['appName', 'Nom de l’application'],
      ['companyName', 'Raison sociale'],
      ['tagline', 'Slogan'],
      ['description', 'Description publique', 'textarea']
    ]
  },
  {
    title: 'Contacts',
    fields: [
      ['supportEmail', 'E-mail support', 'email'],
      ['legalEmail', 'E-mail juridique', 'email'],
      ['supportPhone', 'Téléphone support', 'tel'],
      ['whatsappPhone', 'Numéro WhatsApp', 'tel'],
      ['website', 'Site web', 'url'],
      ['address', 'Adresse complète'],
      ['city', 'Ville'],
      ['country', 'Pays']
    ]
  },
  {
    title: 'Informations légales',
    fields: [
      ['rccm', 'Numéro RCCM'],
      ['niu', 'Numéro NIU'],
      ['director', 'Directeur de publication'],
      ['host', 'Hébergeur et adresse', 'textarea']
    ]
  },
  {
    title: 'Réseaux sociaux',
    fields: [
      ['facebook', 'Facebook', 'url'],
      ['instagram', 'Instagram', 'url'],
      ['tiktok', 'TikTok', 'url'],
      ['youtube', 'YouTube', 'url'],
      ['linkedin', 'LinkedIn', 'url']
    ]
  }
];

const normalizeAppInformation = (value = {}) => Object.fromEntries(
  Object.keys(DEFAULT_APP_INFORMATION).map((key) => [
    key,
    String(value?.[key] ?? DEFAULT_APP_INFORMATION[key]).trim()
  ])
);

function LogoUploadTile({
  icon,
  label,
  hint,
  fileHint,
  preview,
  previewClassName,
  error,
  success,
  saving,
  canSave,
  onChange,
  onSave
}) {
  return (
    <div className="flex flex-col rounded-xl border border-gray-100 bg-gray-50 p-3.5">
      <p className="flex items-center gap-2 text-sm font-black text-gray-900">
        {icon} {label}
      </p>
      <p className="mt-0.5 mb-3 text-[11px] font-medium leading-snug text-gray-500">{hint}</p>
      {error && <p className="mb-2 text-xs font-semibold text-red-600">{error}</p>}
      {success && <p className="mb-2 text-xs font-semibold text-emerald-600">{success}</p>}
      <label className="group relative flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-200 bg-white p-5 text-center transition-colors hover:border-[#e85d00]/50 hover:bg-orange-50/40">
        {preview ? (
          <>
            <img src={preview} alt={label} className={previewClassName} />
            <span className="text-[11px] font-semibold text-gray-400">Aperçu actuel · cliquez pour changer</span>
          </>
        ) : (
          <>
            <span className="grid h-11 w-11 place-items-center rounded-full bg-gray-100 text-gray-400 transition-colors group-hover:bg-orange-100 group-hover:text-[#e85d00]">
              <ArrowUpTrayIcon className="h-5 w-5" />
            </span>
            <span className="text-xs font-bold text-gray-700">Cliquez pour uploader</span>
          </>
        )}
        <span className="text-[10px] text-gray-400">{fileHint}</span>
        <input type="file" accept="image/*" onChange={onChange} className="hidden" />
      </label>
      <button
        type="button"
        onClick={onSave}
        disabled={saving || !canSave}
        className="mt-3 w-full rounded-lg bg-[#e85d00] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#e85f00] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {saving ? 'Mise à jour…' : 'Enregistrer'}
      </button>
    </div>
  );
}

function NetworkEditForm({ network, onSave, onCancel }) {
  const [name, setName] = useState(network.name);
  const [phoneNumber, setPhoneNumber] = useState(network.phoneNumber);

  return (
    <>
      <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-teal-500 focus:border-transparent"
        />
        <input
          type="text"
          value={phoneNumber}
          onChange={(e) => setPhoneNumber(e.target.value)}
          className="rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-teal-500 focus:border-transparent"
        />
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onSave(name.trim(), phoneNumber.trim())}
          className="p-2 rounded-lg bg-teal-600 text-white hover:bg-teal-700 transition-colors"
        >
          <CheckIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="p-2 rounded-lg bg-gray-200 text-gray-700 hover:bg-gray-300 transition-colors"
        >
          <XMarkIcon className="h-4 w-4" />
        </button>
      </div>
    </>
  );
}

export default function AdminAppSettings() {
  const { showToast } = useToast();
  const emitAppLogoUpdated = useCallback((payload = {}) => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('hdmarket:app-logo-updated', {
        detail: payload
      })
    );
  }, []);

  const [appLogoDesktopFile, setAppLogoDesktopFile] = useState(null);
  const [appLogoDesktopPreview, setAppLogoDesktopPreview] = useState('');
  const [appLogoDesktopSaving, setAppLogoDesktopSaving] = useState(false);
  const [appLogoDesktopError, setAppLogoDesktopError] = useState('');
  const [appLogoDesktopSuccess, setAppLogoDesktopSuccess] = useState('');
  const [appLogoMobileFile, setAppLogoMobileFile] = useState(null);
  const [appLogoMobilePreview, setAppLogoMobilePreview] = useState('');
  const [appLogoMobileSaving, setAppLogoMobileSaving] = useState(false);
  const [appLogoMobileError, setAppLogoMobileError] = useState('');
  const [appLogoMobileSuccess, setAppLogoMobileSuccess] = useState('');
  const [appIconFile, setAppIconFile] = useState(null);
  const [appIconPreview, setAppIconPreview] = useState('');
  const [appIconSaving, setAppIconSaving] = useState(false);
  const [appIconError, setAppIconError] = useState('');
  const [appIconSuccess, setAppIconSuccess] = useState('');
  const [appFaviconFile, setAppFaviconFile] = useState(null);
  const [appFaviconPreview, setAppFaviconPreview] = useState('');
  const [appFaviconSaving, setAppFaviconSaving] = useState(false);
  const [appFaviconError, setAppFaviconError] = useState('');
  const [appFaviconSuccess, setAppFaviconSuccess] = useState('');
  const [authLogoFile, setAuthLogoFile] = useState(null);
  const [authLogoPreview, setAuthLogoPreview] = useState('');
  const [authLogoSaving, setAuthLogoSaving] = useState(false);
  const [authLogoError, setAuthLogoError] = useState('');
  const [authLogoSuccess, setAuthLogoSuccess] = useState('');
  const [authProviderSettings, setAuthProviderSettings] = useState(DEFAULT_AUTH_SETTINGS);
  const [authProviderSavingKey, setAuthProviderSavingKey] = useState('');
  const [appInformation, setAppInformation] = useState(DEFAULT_APP_INFORMATION);
  const [appInformationSaving, setAppInformationSaving] = useState(false);
  const [productCardSettings, setProductCardSettings] = useState(DEFAULT_PRODUCT_CARD_SETTINGS);
  const [productCardSettingsSaving, setProductCardSettingsSaving] = useState(false);

  const [heroBannerFile, setHeroBannerFile] = useState(null);
  const [heroBannerPreview, setHeroBannerPreview] = useState('');
  const [heroBannerSaving, setHeroBannerSaving] = useState(false);
  const [heroBannerError, setHeroBannerError] = useState('');
  const [heroBannerSuccess, setHeroBannerSuccess] = useState('');

  const [promoBannerFile, setPromoBannerFile] = useState(null);
  const [promoBannerPreview, setPromoBannerPreview] = useState('');
  const [promoBannerMobileFile, setPromoBannerMobileFile] = useState(null);
  const [promoBannerMobilePreview, setPromoBannerMobilePreview] = useState('');
  const [promoBannerLink, setPromoBannerLink] = useState('');
  const [promoBannerStartAt, setPromoBannerStartAt] = useState('');
  const [promoBannerEndAt, setPromoBannerEndAt] = useState('');
  const [homePromoBackgroundFiles, setHomePromoBackgroundFiles] = useState({});
  const [homePromoBackgroundPreviews, setHomePromoBackgroundPreviews] = useState({});
  const homePromoBackgroundPreviewsRef = useRef({});
  const [promoBannerSaving, setPromoBannerSaving] = useState(false);
  const [promoBannerError, setPromoBannerError] = useState('');
  const [promoBannerSuccess, setPromoBannerSuccess] = useState('');

  const [prohibitedWords, setProhibitedWords] = useState([]);
  const [newProhibitedWord, setNewProhibitedWord] = useState('');
  const [prohibitedLoading, setProhibitedLoading] = useState(false);
  const [prohibitedError, setProhibitedError] = useState('');
  const [prohibitedMessage, setProhibitedMessage] = useState('');

  const [splashImageFile, setSplashImageFile] = useState(null);
  const [splashImagePreview, setSplashImagePreview] = useState('');
  const [splashDurationSeconds, setSplashDurationSeconds] = useState(3);
  const [splashEnabled, setSplashEnabled] = useState(true);
  const [splashSaving, setSplashSaving] = useState(false);
  const [splashError, setSplashError] = useState('');
  const [splashSuccess, setSplashSuccess] = useState('');
  const [bootSplashDesktopEnabled, setBootSplashDesktopEnabled] = useState(true);
  const [bootSplashDesktopDuration, setBootSplashDesktopDuration] = useState(2.4);
  const [bootSplashMobileEnabled, setBootSplashMobileEnabled] = useState(true);
  const [bootSplashMobileDuration, setBootSplashMobileDuration] = useState(2.4);
  const [bootSplashSaving, setBootSplashSaving] = useState(false);
  const [bootSplashError, setBootSplashError] = useState('');
  const [bootSplashSuccess, setBootSplashSuccess] = useState('');

  // Network settings state
  const [networks, setNetworks] = useState([]);
  const [networkLoading, setNetworkLoading] = useState(false);
  const [editingNetworkId, setEditingNetworkId] = useState(null);
  const [newNetwork, setNewNetwork] = useState({ name: '', phoneNumber: '', isActive: true, order: 0 });
  const [networkError, setNetworkError] = useState('');

  // Reports state
  const [reports, setReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsFilter, setReportsFilter] = useState('all');
  const [reportsTypeFilter, setReportsTypeFilter] = useState('all');
  const [updatingReportId, setUpdatingReportId] = useState(null);

  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const [heroRes, logoRes, promoRes, prohibitedRes, splashRes, networksRes, runtimeRes] = await Promise.all([
          api.get('/settings/hero-banner'),
          api.get('/settings/app-logo', { skipCache: true }),
          api.get('/settings/promo-banner', { skipCache: true, headers: { 'x-skip-cache': '1' } }),
          api.get('/admin/prohibited-words').catch(() => ({ data: [] })),
          api.get('/settings/splash').catch(() => ({ data: null })),
          api.get('/admin/networks').catch(() => ({ data: [] })),
          api.get('/settings/runtime', {
            skipCache: true,
            headers: { 'x-skip-cache': '1' }
          }).catch(() => ({ data: { values: {} } }))
        ]);
        loadReports();
        if (!active) return;
        setHeroBannerPreview(heroRes?.data?.heroBanner || '');
        setAppLogoDesktopPreview(logoRes?.data?.appLogoDesktop || '');
        setAppLogoMobilePreview(logoRes?.data?.appLogoMobile || '');
        setAppIconPreview(logoRes?.data?.appIcon || '');
        setAppFaviconPreview(logoRes?.data?.appFavicon || '');
        setAuthLogoPreview(logoRes?.data?.authLogo || '');
        const nextHomePromoBackgroundPreviews = {
          freeDelivery: promoRes?.data?.homePromoFreeDeliveryBackground || '',
          payForOther: promoRes?.data?.homePromoPayForOtherBackground || '',
          buyForMe: promoRes?.data?.homePromoBuyForMeBackground || '',
          parcel: promoRes?.data?.homePromoParcelBackground || ''
        };
        setPromoBannerPreview(promoRes?.data?.promoBanner || '');
        setPromoBannerMobilePreview(promoRes?.data?.promoBannerMobile || '');
        setPromoBannerLink(promoRes?.data?.promoBannerLink || '');
        setPromoBannerStartAt(formatDateInput(promoRes?.data?.promoBannerStartAt));
        setPromoBannerEndAt(formatDateInput(promoRes?.data?.promoBannerEndAt));
        homePromoBackgroundPreviewsRef.current = nextHomePromoBackgroundPreviews;
        setHomePromoBackgroundPreviews(nextHomePromoBackgroundPreviews);
        setProhibitedWords(Array.isArray(prohibitedRes?.data) ? prohibitedRes.data : []);
        if (splashRes?.data) {
          setSplashImagePreview(splashRes.data.splashImage || '');
          setSplashDurationSeconds(Math.min(30, Math.max(1, Number(splashRes.data.splashDurationSeconds) || 3)));
          setSplashEnabled(splashRes.data.splashEnabled !== false);
          const clampBoot = (v) => Math.min(10, Math.max(1, Number(v) || 2.4));
          setBootSplashDesktopEnabled(splashRes.data.bootSplashDesktopEnabled !== false);
          setBootSplashDesktopDuration(clampBoot(splashRes.data.bootSplashDesktopDurationSeconds));
          setBootSplashMobileEnabled(splashRes.data.bootSplashMobileEnabled !== false);
          setBootSplashMobileDuration(clampBoot(splashRes.data.bootSplashMobileDurationSeconds));
        }
        setNetworks(Array.isArray(networksRes?.data) ? networksRes.data : []);
        setAuthProviderSettings({
          guest_checkout_sms_enabled: runtimeRes?.data?.values?.guest_checkout_sms_enabled === true,
          ...Object.fromEntries(
          Object.keys(DEFAULT_AUTH_SETTINGS).map((key) => [key, runtimeRes?.data?.values?.[key] !== false])
          )
        });
        setAppInformation(normalizeAppInformation(runtimeRes?.data?.values?.app_information));
        setProductCardSettings(normalizeProductCardSettings(runtimeRes?.data?.values));
      } catch (err) {
        if (!active) return;
        showToast(err.response?.data?.message || 'Erreur chargement paramètres.', { variant: 'error' });
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [showToast]);

  const saveAuthProviderSetting = useCallback(async (key, enabled) => {
    const nextValue = Boolean(enabled);
    setAuthProviderSavingKey(key);
    try {
      await api.patch(`/admin/config/runtime/${key}`, { value: nextValue });
      setAuthProviderSettings((current) => ({ ...current, [key]: nextValue }));
      await clearCache('/settings');
      emitSettingsRefresh();
      showToast('Méthode d’authentification mise à jour.', { variant: 'success' });
    } catch (err) {
      showToast(err.response?.data?.message || 'Impossible de modifier cette méthode.', { variant: 'error' });
    } finally {
      setAuthProviderSavingKey('');
    }
  }, [showToast]);

  const saveAppInformation = useCallback(async (event) => {
    event?.preventDefault?.();
    const payload = normalizeAppInformation(appInformation);
    if (!payload.appName || !payload.companyName || !payload.supportEmail) {
      showToast('Le nom de l’application, la raison sociale et l’e-mail support sont requis.', { variant: 'error' });
      return;
    }
    setAppInformationSaving(true);
    try {
      await api.patch('/admin/config/runtime/app_information', { value: payload });
      setAppInformation(payload);
      await clearCache('/settings');
      emitSettingsRefresh();
      showToast('Informations de l’application mises à jour.', { variant: 'success' });
    } catch (err) {
      showToast(err.response?.data?.message || 'Impossible d’enregistrer les informations.', { variant: 'error' });
    } finally {
      setAppInformationSaving(false);
    }
  }, [appInformation, showToast]);

  const saveProductCardSettings = useCallback(async (event) => {
    event?.preventDefault?.();
    setProductCardSettingsSaving(true);
    try {
      const normalized = normalizeProductCardSettings(productCardSettings);
      normalized.product_card_gallery_animation_speed_ms = Number(normalized.product_card_gallery_animation_speed_ms);
      normalized.product_card_gallery_lazy_load_distance_px = Number(normalized.product_card_gallery_lazy_load_distance_px);
      normalized.product_card_gallery_max_preload = Number(normalized.product_card_gallery_max_preload);
      await api.patch('/admin/config/runtime', {
        items: Object.entries(normalized).map(([key, value]) => ({ key, value }))
      });
      setProductCardSettings(normalized);
      await clearCache('/settings');
      emitSettingsRefresh();
      showToast('Configuration des cartes produit mise à jour.', { variant: 'success' });
    } catch (err) {
      showToast(err.response?.data?.message || 'Impossible d’enregistrer les cartes produit.', {
        variant: 'error'
      });
    } finally {
      setProductCardSettingsSaving(false);
    }
  }, [productCardSettings, showToast]);

  const loadReports = useCallback(async () => {
    setReportsLoading(true);
    try {
      const params = {};
      if (reportsFilter !== 'all') params.status = reportsFilter;
      if (reportsTypeFilter !== 'all') params.type = reportsTypeFilter;
      const { data } = await api.get('/admin/content-reports', { params });
      setReports(Array.isArray(data) ? data : []);
    } catch (err) {
      showToast(err.response?.data?.message || 'Erreur chargement signalements.', { variant: 'error' });
      setReports([]);
    } finally {
      setReportsLoading(false);
    }
  }, [reportsFilter, reportsTypeFilter, showToast]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleReportStatusChange = useCallback(async (reportId, newStatus, adminNote = '') => {
    setUpdatingReportId(reportId);
    try {
      await api.patch(`/admin/content-reports/${reportId}/status`, { status: newStatus, adminNote });
      await loadReports();
      showToast('Statut du signalement mis à jour.', { variant: 'success' });
    } catch (err) {
      showToast(err.response?.data?.message || 'Erreur mise à jour.', { variant: 'error' });
    } finally {
      setUpdatingReportId(null);
    }
  }, [loadReports, showToast]);

  const formatDateTime = (date) => {
    if (!date) return '—';
    return new Date(date).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getStatusBadge = (status) => {
    const styles = {
      pending: 'bg-yellow-100 text-yellow-700 border-yellow-300',
      reviewed: 'bg-neutral-100 text-neutral-700 border-neutral-300',
      resolved: 'bg-green-100 text-green-700 border-green-300',
      dismissed: 'bg-gray-100 text-gray-700 border-gray-300'
    };
    const labels = {
      pending: 'En attente',
      reviewed: 'Examiné',
      resolved: 'Résolu',
      dismissed: 'Rejeté'
    };
    return (
      <span className={`px-2 py-1 rounded-full text-xs font-semibold border ${styles[status] || styles.pending}`}>
        {labels[status] || status}
      </span>
    );
  };

  useEffect(() => {
    return () => {
      const urls = [
        heroBannerPreview,
        appLogoDesktopPreview,
        appLogoMobilePreview,
        appIconPreview,
        appFaviconPreview,
        authLogoPreview,
        promoBannerPreview,
        promoBannerMobilePreview,
        splashImagePreview
      ];
      urls.forEach((url) => {
        if (url && typeof url === 'string' && url.startsWith('blob:')) {
          URL.revokeObjectURL(url);
        }
      });
    };
  }, [
    heroBannerPreview,
    appLogoDesktopPreview,
    appLogoMobilePreview,
    appIconPreview,
    appFaviconPreview,
    authLogoPreview,
    promoBannerPreview,
    promoBannerMobilePreview,
    splashImagePreview
  ]);

  useEffect(() => () => {
    Object.values(homePromoBackgroundPreviewsRef.current).forEach((url) => {
      if (typeof url === 'string' && url.startsWith('blob:')) URL.revokeObjectURL(url);
    });
  }, []);

  const onAppLogoDesktopChange = (e) => {
    const file = e.target.files?.[0] ?? null;
    setAppLogoDesktopFile(file);
    setAppLogoDesktopError('');
    setAppLogoDesktopSuccess('');
    if (file) {
      if (appLogoDesktopPreview?.startsWith?.('blob:')) URL.revokeObjectURL(appLogoDesktopPreview);
      setAppLogoDesktopPreview(URL.createObjectURL(file));
    }
  };

  const onAppLogoMobileChange = (e) => {
    const file = e.target.files?.[0] ?? null;
    setAppLogoMobileFile(file);
    setAppLogoMobileError('');
    setAppLogoMobileSuccess('');
    if (file) {
      if (appLogoMobilePreview?.startsWith?.('blob:')) URL.revokeObjectURL(appLogoMobilePreview);
      setAppLogoMobilePreview(URL.createObjectURL(file));
    }
  };

  const onAppIconChange = (e) => {
    const file = e.target.files?.[0] ?? null;
    setAppIconFile(file);
    setAppIconError('');
    setAppIconSuccess('');
    if (file) {
      if (appIconPreview?.startsWith?.('blob:')) URL.revokeObjectURL(appIconPreview);
      setAppIconPreview(URL.createObjectURL(file));
    }
  };

  const onAppFaviconChange = (e) => {
    const file = e.target.files?.[0] ?? null;
    setAppFaviconFile(file);
    setAppFaviconError('');
    setAppFaviconSuccess('');
    if (file) {
      if (appFaviconPreview?.startsWith?.('blob:')) URL.revokeObjectURL(appFaviconPreview);
      setAppFaviconPreview(URL.createObjectURL(file));
    }
  };

  const onAuthLogoChange = (e) => {
    const file = e.target.files?.[0] ?? null;
    setAuthLogoFile(file);
    setAuthLogoError('');
    setAuthLogoSuccess('');
    if (file) {
      if (authLogoPreview?.startsWith?.('blob:')) URL.revokeObjectURL(authLogoPreview);
      setAuthLogoPreview(URL.createObjectURL(file));
    }
  };

  const onHeroBannerChange = (e) => {
    const file = e.target.files?.[0] ?? null;
    setHeroBannerFile(file);
    setHeroBannerError('');
    setHeroBannerSuccess('');
    if (file) {
      if (heroBannerPreview?.startsWith?.('blob:')) URL.revokeObjectURL(heroBannerPreview);
      setHeroBannerPreview(URL.createObjectURL(file));
    }
  };

  const onPromoBannerChange = (e) => {
    const file = e.target.files?.[0] ?? null;
    setPromoBannerFile(file);
    setPromoBannerError('');
    setPromoBannerSuccess('');
    if (file) {
      if (promoBannerPreview?.startsWith?.('blob:')) URL.revokeObjectURL(promoBannerPreview);
      setPromoBannerPreview(URL.createObjectURL(file));
    }
  };

  const onPromoBannerMobileChange = (e) => {
    const file = e.target.files?.[0] ?? null;
    setPromoBannerMobileFile(file);
    setPromoBannerError('');
    setPromoBannerSuccess('');
    if (file) {
      if (promoBannerMobilePreview?.startsWith?.('blob:')) URL.revokeObjectURL(promoBannerMobilePreview);
      setPromoBannerMobilePreview(URL.createObjectURL(file));
    }
  };

  const onHomePromoBackgroundChange = (slot) => (event) => {
    const file = event.target.files?.[0] ?? null;
    setHomePromoBackgroundFiles((previous) => ({ ...previous, [slot]: file }));
    setPromoBannerError('');
    setPromoBannerSuccess('');
    if (!file) return;
    setHomePromoBackgroundPreviews((previous) => {
      if (previous[slot]?.startsWith?.('blob:')) URL.revokeObjectURL(previous[slot]);
      const next = { ...previous, [slot]: URL.createObjectURL(file) };
      homePromoBackgroundPreviewsRef.current = next;
      return next;
    });
  };

  const onSplashImageChange = (e) => {
    const file = e.target.files?.[0] ?? null;
    setSplashImageFile(file);
    setSplashError('');
    setSplashSuccess('');
    if (file) {
      if (splashImagePreview?.startsWith?.('blob:')) URL.revokeObjectURL(splashImagePreview);
      setSplashImagePreview(URL.createObjectURL(file));
    }
  };

  const saveSplash = useCallback(async () => {
    const duration = Math.min(30, Math.max(1, Math.round(splashDurationSeconds)));
    if (duration < 1 || duration > 30) {
      setSplashError('La durée doit être entre 1 et 30 secondes.');
      return;
    }
    const hasImage = splashImageFile || splashImagePreview;
    if (!hasImage && splashEnabled) {
      setSplashError('Veuillez ajouter une image pour l\'écran de démarrage ou désactiver l\'écran.');
      return;
    }
    setSplashSaving(true);
    setSplashError('');
    setSplashSuccess('');
    try {
      const payload = new FormData();
      if (splashImageFile) payload.append('splashImage', splashImageFile);
      payload.append('splashDurationSeconds', String(duration));
      payload.append('splashEnabled', String(splashEnabled));
      const { data } = await api.put('/admin/splash', payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (data?.splashImage != null) setSplashImagePreview(data.splashImage || '');
      if (data?.splashDurationSeconds != null) setSplashDurationSeconds(data.splashDurationSeconds);
      if (data?.splashEnabled !== undefined) setSplashEnabled(data.splashEnabled);
      await clearCache('/settings/splash');
      emitSettingsRefresh();
      setSplashImageFile(null);
      setSplashSuccess('Écran de démarrage mis à jour.');
      showToast('Écran de démarrage mis à jour.', { variant: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || "Impossible d'enregistrer l'écran de démarrage.";
      setSplashError(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setSplashSaving(false);
    }
  }, [splashImageFile, splashDurationSeconds, splashEnabled, showToast]);

  const saveBootSplash = useCallback(async () => {
    const clamp = (v) => Math.min(10, Math.max(1, Number(v) || 2.4));
    setBootSplashSaving(true);
    setBootSplashError('');
    setBootSplashSuccess('');
    try {
      const payload = new FormData();
      payload.append('bootSplashDesktopEnabled', String(bootSplashDesktopEnabled));
      payload.append('bootSplashDesktopDurationSeconds', String(clamp(bootSplashDesktopDuration)));
      payload.append('bootSplashMobileEnabled', String(bootSplashMobileEnabled));
      payload.append('bootSplashMobileDurationSeconds', String(clamp(bootSplashMobileDuration)));
      const { data } = await api.put('/admin/splash', payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (data?.bootSplashDesktopEnabled !== undefined) setBootSplashDesktopEnabled(data.bootSplashDesktopEnabled);
      if (data?.bootSplashDesktopDurationSeconds != null) setBootSplashDesktopDuration(data.bootSplashDesktopDurationSeconds);
      if (data?.bootSplashMobileEnabled !== undefined) setBootSplashMobileEnabled(data.bootSplashMobileEnabled);
      if (data?.bootSplashMobileDurationSeconds != null) setBootSplashMobileDuration(data.bootSplashMobileDurationSeconds);
      await clearCache('/settings/splash');
      emitSettingsRefresh();
      setBootSplashSuccess('Splash animé mis à jour.');
      showToast('Splash animé mis à jour.', { variant: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || 'Impossible de mettre à jour le splash animé.';
      setBootSplashError(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setBootSplashSaving(false);
    }
  }, [bootSplashDesktopEnabled, bootSplashDesktopDuration, bootSplashMobileEnabled, bootSplashMobileDuration, showToast]);

  const saveHeroBanner = useCallback(async () => {
    if (!heroBannerFile) {
      setHeroBannerError('Veuillez sélectionner une image pour la bannière.');
      return;
    }
    setHeroBannerSaving(true);
    setHeroBannerError('');
    setHeroBannerSuccess('');
    try {
      const payload = new FormData();
      payload.append('heroBanner', heroBannerFile);
      const { data } = await api.put('/admin/hero-banner', payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setHeroBannerPreview(data?.heroBanner ?? heroBannerPreview);
      await clearCache('/settings/hero-banner');
      emitSettingsRefresh();
      setHeroBannerFile(null);
      setHeroBannerSuccess('Bannière mise à jour avec succès.');
      showToast('Bannière HERO mise à jour.', { variant: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || "Impossible d'enregistrer la bannière.";
      setHeroBannerError(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setHeroBannerSaving(false);
    }
  }, [heroBannerFile, heroBannerPreview, showToast]);

  const savePromoBanner = useCallback(async () => {
    if (promoBannerStartAt && promoBannerEndAt) {
      const startDate = new Date(promoBannerStartAt);
      const endDate = new Date(promoBannerEndAt);
      if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
        setPromoBannerError('Dates de bannière invalides.');
        return;
      }
      if (endDate < startDate) {
        setPromoBannerError('La date de fin doit être après la date de début.');
        return;
      }
    }
    setPromoBannerSaving(true);
    setPromoBannerError('');
    setPromoBannerSuccess('');
    try {
      const payload = new FormData();
      if (promoBannerFile) payload.append('promoBanner', promoBannerFile);
      if (promoBannerMobileFile) payload.append('promoBannerMobile', promoBannerMobileFile);
      HOME_PROMO_BACKGROUND_SLOTS.forEach(({ key, field }) => {
        if (homePromoBackgroundFiles[key]) payload.append(field, homePromoBackgroundFiles[key]);
      });
      payload.append('promoBannerLink', promoBannerLink.trim());
      payload.append('promoBannerStartAt', promoBannerStartAt);
      payload.append('promoBannerEndAt', promoBannerEndAt);
      const { data } = await api.put('/admin/promo-banner', payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setPromoBannerPreview(data?.promoBanner ?? promoBannerPreview);
      setPromoBannerMobilePreview(data?.promoBannerMobile ?? promoBannerMobilePreview);
      setPromoBannerLink(data?.promoBannerLink ?? promoBannerLink);
      setPromoBannerStartAt(formatDateInput(data?.promoBannerStartAt));
      setPromoBannerEndAt(formatDateInput(data?.promoBannerEndAt));
      const nextHomePromoBackgroundPreviews = {
        freeDelivery: data?.homePromoFreeDeliveryBackground ?? homePromoBackgroundPreviews.freeDelivery ?? '',
        payForOther: data?.homePromoPayForOtherBackground ?? homePromoBackgroundPreviews.payForOther ?? '',
        buyForMe: data?.homePromoBuyForMeBackground ?? homePromoBackgroundPreviews.buyForMe ?? '',
        parcel: data?.homePromoParcelBackground ?? homePromoBackgroundPreviews.parcel ?? ''
      };
      homePromoBackgroundPreviewsRef.current = nextHomePromoBackgroundPreviews;
      setHomePromoBackgroundPreviews(nextHomePromoBackgroundPreviews);
      await clearCache('/settings/promo-banner');
      emitSettingsRefresh();
      setPromoBannerFile(null);
      setPromoBannerMobileFile(null);
      setHomePromoBackgroundFiles({});
      setPromoBannerSuccess('Bannière publicitaire et visuels du carrousel mis à jour avec succès.');
      showToast('Bannière publicitaire et visuels du carrousel mis à jour.', { variant: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || "Impossible d'enregistrer la bannière publicitaire.";
      setPromoBannerError(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setPromoBannerSaving(false);
    }
  }, [promoBannerFile, promoBannerMobileFile, promoBannerLink, promoBannerStartAt, promoBannerEndAt, promoBannerPreview, promoBannerMobilePreview, homePromoBackgroundFiles, homePromoBackgroundPreviews, showToast]);

  const saveAppLogoDesktop = useCallback(async () => {
    if (!appLogoDesktopFile) {
      setAppLogoDesktopError('Veuillez sélectionner un logo desktop.');
      return;
    }
    setAppLogoDesktopSaving(true);
    setAppLogoDesktopError('');
    setAppLogoDesktopSuccess('');
    try {
      const payload = new FormData();
      payload.append('appLogoDesktop', appLogoDesktopFile);
      const { data } = await api.put('/admin/app-logo/desktop', payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const nextDesktopLogo = data?.appLogoDesktop ?? appLogoDesktopPreview;
      setAppLogoDesktopPreview(nextDesktopLogo);
      setAppLogoDesktopFile(null);
      clearCache('/settings/app-logo').catch(() => {});
      emitAppLogoUpdated({ appLogoDesktop: nextDesktopLogo });
      emitSettingsRefresh();
      setAppLogoDesktopSuccess('Logo desktop mis à jour avec succès.');
      showToast('Logo desktop mis à jour.', { variant: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || "Impossible d'enregistrer le logo desktop.";
      setAppLogoDesktopError(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setAppLogoDesktopSaving(false);
    }
  }, [appLogoDesktopFile, appLogoDesktopPreview, emitAppLogoUpdated, showToast]);

  const saveAppLogoMobile = useCallback(async () => {
    if (!appLogoMobileFile) {
      setAppLogoMobileError('Veuillez sélectionner un logo mobile.');
      return;
    }
    setAppLogoMobileSaving(true);
    setAppLogoMobileError('');
    setAppLogoMobileSuccess('');
    try {
      const payload = new FormData();
      payload.append('appLogoMobile', appLogoMobileFile);
      const { data } = await api.put('/admin/app-logo/mobile', payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const nextMobileLogo = data?.appLogoMobile ?? appLogoMobilePreview;
      setAppLogoMobilePreview(nextMobileLogo);
      setAppLogoMobileFile(null);
      clearCache('/settings/app-logo').catch(() => {});
      emitAppLogoUpdated({ appLogoMobile: nextMobileLogo });
      emitSettingsRefresh();
      setAppLogoMobileSuccess('Logo mobile mis à jour avec succès.');
      showToast('Logo mobile mis à jour.', { variant: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || "Impossible d'enregistrer le logo mobile.";
      setAppLogoMobileError(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setAppLogoMobileSaving(false);
    }
  }, [appLogoMobileFile, appLogoMobilePreview, emitAppLogoUpdated, showToast]);

  const saveAppIcon = useCallback(async () => {
    if (!appIconFile) {
      setAppIconError('Veuillez sélectionner une icône.');
      return;
    }
    setAppIconSaving(true);
    setAppIconError('');
    setAppIconSuccess('');
    try {
      const payload = new FormData();
      payload.append('appIcon', appIconFile);
      const { data } = await api.put('/admin/app-logo/icon', payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const nextIcon = data?.appIcon ?? appIconPreview;
      setAppIconPreview(nextIcon);
      setAppIconFile(null);
      clearCache('/settings/app-logo').catch(() => {});
      emitAppLogoUpdated({ appIcon: nextIcon });
      emitSettingsRefresh();
      setAppIconSuccess('Icône mise à jour avec succès.');
      showToast('Icône mise à jour.', { variant: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || "Impossible d'enregistrer l'icône.";
      setAppIconError(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setAppIconSaving(false);
    }
  }, [appIconFile, appIconPreview, emitAppLogoUpdated, showToast]);

  const saveAppFavicon = useCallback(async () => {
    if (!appFaviconFile) {
      setAppFaviconError('Veuillez sélectionner un favicon.');
      return;
    }
    setAppFaviconSaving(true);
    setAppFaviconError('');
    setAppFaviconSuccess('');
    try {
      const payload = new FormData();
      payload.append('appFavicon', appFaviconFile);
      const { data } = await api.put('/admin/app-logo/favicon', payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const nextFavicon = data?.appFavicon ?? appFaviconPreview;
      setAppFaviconPreview(nextFavicon);
      setAppFaviconFile(null);
      clearCache('/settings/app-logo').catch(() => {});
      emitAppLogoUpdated({ appFavicon: nextFavicon });
      emitSettingsRefresh();
      setAppFaviconSuccess('Favicon mis à jour avec succès.');
      showToast('Favicon mis à jour.', { variant: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || "Impossible d'enregistrer le favicon.";
      setAppFaviconError(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setAppFaviconSaving(false);
    }
  }, [appFaviconFile, appFaviconPreview, emitAppLogoUpdated, showToast]);

  const saveAuthLogo = useCallback(async () => {
    if (!authLogoFile) {
      setAuthLogoError('Veuillez sélectionner un logo.');
      return;
    }
    setAuthLogoSaving(true);
    setAuthLogoError('');
    setAuthLogoSuccess('');
    try {
      const payload = new FormData();
      payload.append('authLogo', authLogoFile);
      const { data } = await api.put('/admin/app-logo/auth', payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const nextAuthLogo = data?.authLogo ?? authLogoPreview;
      setAuthLogoPreview(nextAuthLogo);
      setAuthLogoFile(null);
      clearCache('/settings/app-logo').catch(() => {});
      emitAppLogoUpdated({ authLogo: nextAuthLogo });
      emitSettingsRefresh();
      setAuthLogoSuccess('Logo des pages Connexion/Inscription mis à jour avec succès.');
      showToast('Logo Connexion/Inscription mis à jour.', { variant: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || "Impossible d'enregistrer ce logo.";
      setAuthLogoError(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setAuthLogoSaving(false);
    }
  }, [authLogoFile, authLogoPreview, emitAppLogoUpdated, showToast]);

  const addProhibitedWord = useCallback(
    async (event) => {
      event.preventDefault();
      if (!newProhibitedWord.trim()) return;
      setProhibitedError('');
      setProhibitedMessage('');
      try {
        const { data } = await api.post('/admin/prohibited-words', {
          word: newProhibitedWord.trim()
        });
        setProhibitedWords((prev) => [...prev, data]);
        setNewProhibitedWord('');
        setProhibitedMessage('Mot ajouté à la liste.');
        showToast('Mot interdit ajouté.', { variant: 'success' });
      } catch (error) {
        const msg = error.response?.data?.message || error.message || 'Échec de l\'ajout du mot interdit.';
        setProhibitedError(msg);
        showToast(msg, { variant: 'error' });
      }
    },
    [newProhibitedWord, showToast]
  );

  const removeProhibitedWord = useCallback(
    async (id) => {
      setProhibitedError('');
      setProhibitedMessage('');
      try {
        await api.delete(`/admin/prohibited-words/${id}`);
        setProhibitedWords((prev) => prev.filter((word) => word.id !== id));
        setProhibitedMessage('Mot supprimé de la liste.');
        showToast('Mot interdit supprimé.', { variant: 'success' });
      } catch (error) {
        const msg = error.response?.data?.message || error.message || 'Impossible de supprimer le mot.';
        setProhibitedError(msg);
        showToast(msg, { variant: 'error' });
      }
    },
    [showToast]
  );

  if (loading) return <RoutePageSkeleton />;

  return (
    <div className="min-h-screen bg-[#f5f5f5]">
      <div className="max-w-4xl mx-auto px-4 py-6 space-y-5 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-[#FFF0E4] text-[#e85d00]">
              <PhotoIcon strokeWidth={2.2} className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-black tracking-tight text-gray-900 sm:text-2xl">
                Paramètres de l’application
              </h1>
              <p className="mt-0.5 text-sm font-medium text-gray-500">
                Identité visuelle, bannières et configuration
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/admin/settings/categories"
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2 text-sm font-bold text-gray-700 transition hover:bg-gray-100"
            >
              <Squares2X2Icon className="h-4 w-4" />
              Catégories
            </Link>
            <Link
              to="/admin/system-settings"
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2 text-sm font-bold text-gray-700 transition hover:bg-gray-100"
            >
              <ShieldCheckIcon className="h-4 w-4" />
              Paramètres système
            </Link>
            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2 text-sm font-bold text-gray-700 transition hover:bg-gray-100"
            >
              <ArrowLeftIcon className="h-4 w-4" />
              Retour
            </Link>
          </div>
        </header>

        <SettingsSectionNavigation />

        <section className="space-y-8">
          <div id="cartes-produit" className="scroll-mt-24 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FFF0E4] text-[#e85d00]">
                  <PhotoIcon className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-gray-900">Cartes produit · aperçu multi-images</h2>
                  <p className="mt-1 max-w-2xl text-sm font-medium text-gray-500">
                    Réglez l’expérience globale. Les variantes et audiences de déploiement peuvent surcharger ces valeurs.
                  </p>
                </div>
              </div>
              <Link
                to="/admin/features"
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3.5 text-xs font-black text-violet-700 transition hover:bg-violet-100"
              >
                <FlagIcon className="h-[15px] w-[15px]" />
                Gérer le déploiement
              </Link>
            </div>

            <form onSubmit={saveProductCardSettings} className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2">
                {PRODUCT_CARD_BOOLEAN_CONTROLS.map(([key, label, description]) => {
                  const checked = productCardSettings[key] !== false;
                  return (
                    <div key={key} className="flex items-start justify-between gap-3 rounded-xl border border-gray-100 bg-gray-50/80 p-3.5">
                      <div>
                        <p className="text-sm font-black text-gray-900">{label}</p>
                        <p className="mt-1 text-xs font-medium leading-relaxed text-gray-500">{description}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        onClick={() => setProductCardSettings((current) => ({ ...current, [key]: !checked }))}
                        className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition ${checked ? 'bg-emerald-600' : 'bg-gray-300'}`}
                      >
                        <span className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="grid gap-4 rounded-xl border border-gray-100 p-4 sm:grid-cols-2">
                <label className="grid gap-1.5 text-xs font-bold text-gray-600">
                  Mode d’affichage par défaut
                  <select
                    value={productCardSettings.product_card_gallery_default_mode}
                    onChange={(event) => setProductCardSettings((current) => ({
                      ...current,
                      product_card_gallery_default_mode: event.target.value
                    }))}
                    className="min-h-11 rounded-xl border border-gray-200 bg-white px-3 text-sm font-bold text-gray-900 outline-none focus:border-[#e85d00]"
                  >
                    <option value="swipe">Galerie swipe (recommandé)</option>
                    <option value="stacked">Indicateur photos empilées</option>
                    <option value="thumbnail">Aperçu par miniatures</option>
                  </select>
                </label>

                <label className="grid gap-1.5 text-xs font-bold text-gray-600">
                  Vitesse d’animation (ms)
                  <input
                    type="number"
                    min="160"
                    max="800"
                    step="20"
                    value={productCardSettings.product_card_gallery_animation_speed_ms}
                    onChange={(event) => setProductCardSettings((current) => ({
                      ...current,
                      product_card_gallery_animation_speed_ms: event.target.value
                    }))}
                    className="min-h-11 rounded-xl border border-gray-200 px-3 text-sm font-bold text-gray-900 outline-none focus:border-[#e85d00]"
                  />
                </label>

                <label className="grid gap-1.5 text-xs font-bold text-gray-600">
                  Distance de lazy load (px)
                  <input
                    type="number"
                    min="0"
                    max="1600"
                    step="100"
                    value={productCardSettings.product_card_gallery_lazy_load_distance_px}
                    onChange={(event) => setProductCardSettings((current) => ({
                      ...current,
                      product_card_gallery_lazy_load_distance_px: event.target.value
                    }))}
                    className="min-h-11 rounded-xl border border-gray-200 px-3 text-sm font-bold text-gray-900 outline-none focus:border-[#e85d00]"
                  />
                </label>

                <label className="grid gap-1.5 text-xs font-bold text-gray-600">
                  Photos plein format à précharger
                  <select
                    value={productCardSettings.product_card_gallery_max_preload}
                    onChange={(event) => setProductCardSettings((current) => ({
                      ...current,
                      product_card_gallery_max_preload: event.target.value
                    }))}
                    className="min-h-11 rounded-xl border border-gray-200 bg-white px-3 text-sm font-bold text-gray-900 outline-none focus:border-[#e85d00]"
                  >
                    <option value="0">Aucune</option>
                    <option value="1">La prochaine uniquement</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-col gap-3 rounded-xl bg-violet-50 p-4 text-xs font-semibold text-violet-800 sm:flex-row sm:items-center sm:justify-between">
                <p>
                  Le drapeau <code className="rounded bg-white/70 px-1 py-0.5">product_card_multi_image_preview</code> permet le ciblage bêta, pays, ville, plateforme, version et pourcentage.
                </p>
                <button
                  type="submit"
                  disabled={productCardSettingsSaving}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#e85d00] px-5 text-sm font-black text-white transition hover:bg-[#c94f00] disabled:cursor-wait disabled:opacity-60"
                >
                  <CheckIcon className="h-4 w-4" />
                  {productCardSettingsSaving ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>

          <div id="informations-app" className="scroll-mt-24 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-5 flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e85d00] text-white">
                <GlobeAltIcon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-gray-900">Informations de l’application</h2>
                <p className="mt-1 max-w-2xl text-sm font-medium text-gray-500">
                  Gérez au même endroit l’identité, les contacts, les mentions légales et les réseaux sociaux affichés publiquement.
                </p>
              </div>
            </div>
            <form onSubmit={saveAppInformation} className="space-y-6">
              {APP_INFORMATION_GROUPS.map((group) => (
                <fieldset key={group.title} className="rounded-xl border border-gray-100 bg-gray-50/70 p-4">
                  <legend className="px-2 text-xs font-black uppercase tracking-wide text-gray-600">{group.title}</legend>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    {group.fields.map(([key, label, type = 'text']) => (
                      <label key={key} className={`grid gap-1.5 text-xs font-bold text-gray-600 ${type === 'textarea' ? 'sm:col-span-2' : ''}`}>
                        {label}
                        {type === 'textarea' ? (
                          <textarea
                            rows={3}
                            value={appInformation[key] || ''}
                            onChange={(e) => setAppInformation((current) => ({ ...current, [key]: e.target.value }))}
                            className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-900 outline-none focus:border-[#e85d00]"
                          />
                        ) : (
                          <input
                            type={type}
                            value={appInformation[key] || ''}
                            required={['appName', 'companyName', 'supportEmail'].includes(key)}
                            onChange={(e) => setAppInformation((current) => ({ ...current, [key]: e.target.value }))}
                            className="min-h-10 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-900 outline-none focus:border-[#e85d00]"
                          />
                        )}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={appInformationSaving}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#e85d00] px-5 text-sm font-black text-white transition hover:bg-[#c94f00] disabled:cursor-wait disabled:opacity-60"
                >
                  <CheckIcon className="h-4 w-4" />
                  {appInformationSaving ? 'Enregistrement…' : 'Enregistrer les informations'}
                </button>
              </div>
            </form>
          </div>

          <div id="authentification" className="scroll-mt-24 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-5 flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e85d00] text-white">
                <ShieldCheckIcon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-gray-900">Connexion et création de compte</h2>
                <p className="mt-1 max-w-2xl text-sm font-medium text-gray-500">
                  Activez séparément la connexion et l’inscription pour chaque fournisseur. Le blocage est appliqué dans l’interface et sur l’API.
                </p>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-gray-200">
              <div className="grid grid-cols-[minmax(0,1fr)_110px_110px] gap-2 bg-gray-50 px-4 py-3 text-[11px] font-black uppercase tracking-wide text-gray-500">
                <span>Fournisseur</span>
                <span className="text-center">Connexion</span>
                <span className="text-center">Création</span>
              </div>
              {AUTH_PROVIDER_CONTROLS.map((provider) => (
                <div key={provider.id} className="grid grid-cols-[minmax(0,1fr)_110px_110px] items-center gap-2 border-t border-gray-100 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black text-gray-900">{provider.label}</p>
                    <p className="truncate text-xs font-medium text-gray-500">{provider.detail}</p>
                  </div>
                  {[provider.loginKey, provider.registrationKey].map((key) => {
                    const checked = authProviderSettings[key] !== false;
                    const saving = authProviderSavingKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        aria-label={`${checked ? 'Désactiver' : 'Activer'} ${provider.label}`}
                        disabled={Boolean(authProviderSavingKey)}
                        onClick={() => saveAuthProviderSetting(key, !checked)}
                        className={`mx-auto inline-flex h-7 w-12 items-center rounded-full p-1 transition disabled:cursor-wait disabled:opacity-60 ${checked ? 'bg-emerald-600' : 'bg-gray-300'}`}
                      >
                        <span className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'} ${saving ? 'animate-pulse' : ''}`} />
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs font-semibold text-amber-700">
              Attention : gardez au moins une méthode de connexion active pour éviter de bloquer l’accès aux comptes.
            </p>
            <div className="mt-5 flex items-center justify-between gap-4 border-t border-gray-200 pt-4">
              <div>
                <h3 className="text-sm font-black">Commandes invité · Vérification par SMS</h3>
                <p className="mt-1 text-xs text-gray-600">L’e-mail est toujours disponible. Activez le SMS pour proposer les deux méthodes. Le suivi des anciennes commandes par SMS nécessite cette option.</p>
              </div>
              <button type="button" role="switch" aria-label="Vérification par SMS des commandes invité"
                aria-checked={Boolean(authProviderSettings.guest_checkout_sms_enabled)}
                disabled={Boolean(authProviderSavingKey)}
                onClick={() => saveAuthProviderSetting('guest_checkout_sms_enabled', !authProviderSettings.guest_checkout_sms_enabled)}
                className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 disabled:opacity-60 ${authProviderSettings.guest_checkout_sms_enabled ? 'bg-emerald-600' : 'bg-gray-300'}`}>
                <span className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${authProviderSettings.guest_checkout_sms_enabled ? 'translate-x-5' : ''}`} />
              </button>
            </div>
          </div>

          {/* App Logos & Icon */}
          <div id="identite" className="scroll-mt-24 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-5 flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#e85d00] text-white">
                <SparklesIcon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-gray-900">Identité visuelle</h2>
                <p className="text-sm font-medium text-gray-500">
                  Logos, icône de l’application et favicon du navigateur.
                </p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <LogoUploadTile
                icon={<ComputerDesktopIcon className="h-4 w-4 text-[#e85d00]" />}
                label="Logo desktop"
                hint="Barre de navigation (web) — format horizontal."
                fileHint="PNG, JPG, WEBP — horizontal"
                preview={appLogoDesktopPreview}
                previewClassName="h-12 w-auto max-w-full object-contain"
                error={appLogoDesktopError}
                success={appLogoDesktopSuccess}
                saving={appLogoDesktopSaving}
                canSave={Boolean(appLogoDesktopFile)}
                onChange={onAppLogoDesktopChange}
                onSave={saveAppLogoDesktop}
              />
              <LogoUploadTile
                icon={<DevicePhoneMobileIcon className="h-4 w-4 text-[#e85d00]" />}
                label="Logo mobile"
                hint="En-tête sur mobile — format carré."
                fileHint="PNG, JPG, WEBP — carré"
                preview={appLogoMobilePreview}
                previewClassName="h-14 w-14 rounded-xl border border-gray-200 bg-white object-contain"
                error={appLogoMobileError}
                success={appLogoMobileSuccess}
                saving={appLogoMobileSaving}
                canSave={Boolean(appLogoMobileFile)}
                onChange={onAppLogoMobileChange}
                onSave={saveAppLogoMobile}
              />
              <LogoUploadTile
                icon={<WindowIcon className="h-4 w-4 text-[#e85d00]" />}
                label="Icône de l’application"
                hint="Icône PWA & écran d’accueil (iOS/Android)."
                fileHint="PNG carré — 512×512 recommandé"
                preview={appIconPreview}
                previewClassName="h-14 w-14 rounded-2xl border border-gray-200 object-cover shadow-sm"
                error={appIconError}
                success={appIconSuccess}
                saving={appIconSaving}
                canSave={Boolean(appIconFile)}
                onChange={onAppIconChange}
                onSave={saveAppIcon}
              />
              <LogoUploadTile
                icon={<GlobeAltIcon className="h-4 w-4 text-[#e85d00]" />}
                label="Favicon"
                hint="Petite icône de l’onglet du navigateur."
                fileHint="PNG carré — 32×32 ou 48×48"
                preview={appFaviconPreview}
                previewClassName="h-10 w-10 rounded-lg border border-gray-200 object-cover"
                error={appFaviconError}
                success={appFaviconSuccess}
                saving={appFaviconSaving}
                canSave={Boolean(appFaviconFile)}
                onChange={onAppFaviconChange}
                onSave={saveAppFavicon}
              />
              <LogoUploadTile
                icon={<ArrowRightOnRectangleIcon className="h-4 w-4 text-[#e85d00]" />}
                label="Logo Connexion / Inscription"
                hint="Affiché uniquement sur les pages de connexion et d’inscription. Vide = logo desktop/mobile par défaut."
                fileHint="PNG, JPG, WEBP — horizontal ou carré"
                preview={authLogoPreview}
                previewClassName="h-12 w-auto max-w-full object-contain"
                error={authLogoError}
                success={authLogoSuccess}
                saving={authLogoSaving}
                canSave={Boolean(authLogoFile)}
                onChange={onAuthLogoChange}
                onSave={saveAuthLogo}
              />
            </div>
          </div>

          {/* Hero Banner (Accueil) */}
          <div id="banniere-hero" className="scroll-mt-24 rounded-2xl border border-gray-200/60 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-100">
                <PhotoIcon className="text-neutral-600 h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-black tracking-tight text-gray-900">Bannière du HERO (Accueil)</h2>
                <p className="text-sm text-gray-500">
                  PhotoIcon en arrière-plan du HERO sur la page d’accueil. 1600×600px recommandé.
                </p>
              </div>
            </div>
            <HomeUsageGuideSetting />
            <HomeUsageGuideSetting kind="pwa" />
            {heroBannerError && <p className="text-sm text-red-600 mb-2">{heroBannerError}</p>}
            {heroBannerSuccess && <p className="text-sm text-emerald-600 mb-2">{heroBannerSuccess}</p>}
            <div className="flex flex-col items-center justify-center w-full border-2 border-dashed border-gray-300 rounded-xl bg-gray-50 p-6 cursor-pointer hover:bg-gray-100 transition-colors">
              {heroBannerPreview ? (
                <div className="text-center w-full">
                  <img src={heroBannerPreview} alt="Bannière HERO" className="h-32 w-full rounded-xl object-cover mx-auto mb-2 border-2 border-neutral-200" />
                  <p className="text-sm text-gray-600">Bannière actuelle</p>
                </div>
              ) : (
                <p className="text-sm text-gray-500">Aucune bannière définie.</p>
              )}
              <label className="mt-2 flex flex-col items-center gap-1 cursor-pointer">
                <ArrowUpTrayIcon className="text-gray-400 h-5 w-5" />
                <span className="text-xs text-neutral-600 font-medium">Cliquez pour uploader</span>
                <span className="text-xs text-gray-400">PNG, JPG — 1600×600px recommandé</span>
                <input type="file" accept="image/*" onChange={onHeroBannerChange} className="hidden" />
              </label>
            </div>
            <button
              type="button"
              onClick={saveHeroBanner}
              disabled={heroBannerSaving || !heroBannerFile}
              className="mt-4 w-full rounded-xl bg-neutral-600 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {heroBannerSaving ? 'Mise à jour…' : 'Enregistrer la bannière HERO'}
            </button>
          </div>

          {/* Promo Banner */}
          <div id="banniere-pub" className="scroll-mt-24 rounded-2xl border border-gray-200/60 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-100">
                <PhotoIcon className="text-neutral-600 h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-black tracking-tight text-gray-900">Bannière publicitaire</h2>
                <p className="text-sm text-gray-500">
                  Bannière sur la page d’accueil. Lien optionnel et plage de dates.
                </p>
              </div>
            </div>
            {promoBannerError && <p className="text-sm text-red-600 mb-2">{promoBannerError}</p>}
            {promoBannerSuccess && <p className="text-sm text-emerald-600 mb-2">{promoBannerSuccess}</p>}
            <div className="space-y-4 mb-6">
              <div>
                <label className="text-xs font-semibold uppercase text-gray-500">Lien du banner</label>
                <input
                  type="text"
                  value={promoBannerLink}
                  onChange={(e) => setPromoBannerLink(e.target.value)}
                  placeholder="https://exemple.com/promo ou /products"
                  className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold uppercase text-gray-500">Date de début</label>
                  <input
                    type="date"
                    value={promoBannerStartAt}
                    onChange={(e) => setPromoBannerStartAt(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase text-gray-500">Date de fin</label>
                  <input
                    type="date"
                    value={promoBannerEndAt}
                    onChange={(e) => setPromoBannerEndAt(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                  />
                </div>
              </div>
              <p className="text-xs text-gray-500">Hors période, la bannière par défaut s’affiche.</p>
            </div>
            <div className="grid gap-4 lg:grid-cols-2 mb-6">
              <div className="flex flex-col items-center justify-center w-full border-2 border-dashed border-gray-300 rounded-xl bg-gray-50 p-6 cursor-pointer hover:bg-gray-100 transition-colors">
                {promoBannerPreview ? (
                  <div className="text-center w-full">
                    <img src={promoBannerPreview} alt="Bannière publicitaire" className="h-28 w-full rounded-xl object-cover mx-auto mb-2 border border-gray-200" />
                    <p className="text-xs text-gray-600">Desktop</p>
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">Aucune bannière desktop.</p>
                )}
                <label className="mt-2 flex flex-col items-center gap-1 cursor-pointer">
                  <ArrowUpTrayIcon className="text-gray-400 h-[18px] w-[18px]" />
                  <span className="text-xs text-neutral-600 font-medium">ArrowUpTrayIcon</span>
                  <input type="file" accept="image/*" onChange={onPromoBannerChange} className="hidden" />
                </label>
              </div>
              <div className="flex flex-col items-center justify-center w-full border-2 border-dashed border-gray-300 rounded-xl bg-gray-50 p-6 cursor-pointer hover:bg-gray-100 transition-colors">
                {promoBannerMobilePreview ? (
                  <div className="text-center w-full">
                    <img src={promoBannerMobilePreview} alt="Bannière publicitaire mobile" className="h-28 w-full rounded-xl object-cover mx-auto mb-2 border border-gray-200" />
                    <p className="text-xs text-gray-600">Mobile</p>
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">Aucune bannière mobile.</p>
                )}
                <label className="mt-2 flex flex-col items-center gap-1 cursor-pointer">
                  <ArrowUpTrayIcon className="text-gray-400 h-[18px] w-[18px]" />
                  <span className="text-xs text-neutral-600 font-medium">ArrowUpTrayIcon</span>
                  <input type="file" accept="image/*" onChange={onPromoBannerMobileChange} className="hidden" />
                </label>
              </div>
            </div>
            <div className="mb-6 rounded-2xl border border-orange-100 bg-orange-50/40 p-4">
              <div className="mb-4">
                <h3 className="text-sm font-black text-gray-900">PhotoIcon de fond du carrousel de services</h3>
                <p className="mt-1 text-xs leading-relaxed text-gray-600">
                  Ajoutez une image propre à chaque carte. L’image reste adoucie par la couleur de la carte pour préserver la lisibilité du texte.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {HOME_PROMO_BACKGROUND_SLOTS.map(({ key, label, hint }) => {
                  const preview = homePromoBackgroundPreviews[key];
                  return (
                    <div key={key} className="rounded-xl border border-orange-100 bg-white p-3">
                      <div className="mb-2 flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-black text-gray-900">{label}</p>
                          <p className="text-[11px] font-medium text-gray-500">{hint}</p>
                        </div>
                      </div>
                      {preview ? (
                        <img src={preview} alt={`Aperçu ${label}`} className="mb-3 h-24 w-full rounded-lg object-cover" />
                      ) : (
                        <div className="mb-3 grid h-24 place-items-center rounded-lg border border-dashed border-gray-200 bg-gray-50 text-xs text-gray-400">
                          Aucun visuel
                        </div>
                      )}
                      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50">
                        <ArrowUpTrayIcon className="h-[15px] w-[15px]" />
                        Ajouter ou remplacer
                        <input type="file" accept="image/*" onChange={onHomePromoBackgroundChange(key)} className="hidden" />
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
            <button
              type="button"
              onClick={savePromoBanner}
              disabled={promoBannerSaving}
              className="w-full rounded-xl bg-neutral-600 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {promoBannerSaving ? 'Mise à jour…' : 'Enregistrer la bannière et les visuels'}
            </button>
          </div>

          {/* Splash screen (écran de démarrage) */}
          <div id="demarrage" className="scroll-mt-24 rounded-2xl border border-gray-200/60 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100">
                <SparklesIcon className="text-amber-600 h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-black tracking-tight text-gray-900">Écran de démarrage</h2>
                <p className="text-sm text-gray-500">
                  Visuel personnalisé du lancement, utilisé à la place du visuel standard lorsqu’il est déjà disponible. Durée totale (1–30 secondes) et bouton « Passer ». Les modifications s’appliquent au prochain lancement.
                </p>
              </div>
            </div>
            {splashError && <p className="text-sm text-red-600 mb-2">{splashError}</p>}
            {splashSuccess && <p className="text-sm text-emerald-600 mb-2">{splashSuccess}</p>}
            <div className="flex items-center gap-3 mb-4 p-3 rounded-xl bg-gray-50 border border-gray-200">
              <input
                type="checkbox"
                id="splash-enabled"
                checked={splashEnabled}
                onChange={(e) => setSplashEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-neutral-600 focus:ring-neutral-500"
              />
              <label htmlFor="splash-enabled" className="text-sm font-medium text-gray-700 cursor-pointer">
                Afficher l’écran de démarrage au chargement de l’app
              </label>
            </div>
            <div className="grid gap-4 lg:grid-cols-2 mb-6">
              <div className="flex flex-col items-center justify-center w-full border-2 border-dashed border-gray-300 rounded-xl bg-gray-50 p-6 cursor-pointer hover:bg-gray-100 transition-colors">
                {splashImagePreview ? (
                  <div className="text-center w-full">
                    <img
                      src={splashImagePreview}
                      alt="Écran de démarrage"
                      className="h-40 w-full rounded-xl object-cover mx-auto mb-2 border border-gray-200"
                    />
                    <p className="text-xs text-gray-600">PhotoIcon actuelle</p>
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">Aucune image. Ajoutez une image pour afficher l’écran de démarrage.</p>
                )}
                <label className="mt-2 flex flex-col items-center gap-1 cursor-pointer">
                  <ArrowUpTrayIcon className="text-gray-400 h-[18px] w-[18px]" />
                  <span className="text-xs text-neutral-600 font-medium">Choisir une image</span>
                  <span className="text-xs text-gray-400">PNG, JPG — plein écran</span>
                  <input type="file" accept="image/*" onChange={onSplashImageChange} className="hidden" />
                </label>
              </div>
              <div className="space-y-3">
                <label className="block text-sm font-semibold text-gray-900">
                  Durée d’affichage (secondes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={splashDurationSeconds}
                  onChange={(e) => setSplashDurationSeconds(Math.min(30, Math.max(1, Number(e.target.value) || 3)))}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                />
                <p className="text-xs text-gray-500">Entre 1 et 30 secondes. L’utilisateur peut passer avant la fin.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={saveSplash}
              disabled={splashSaving || (splashEnabled && !splashImageFile && !splashImagePreview)}
              className="w-full rounded-xl bg-neutral-600 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {splashSaving ? 'Mise à jour…' : 'Enregistrer l’écran de démarrage'}
            </button>
          </div>

          {/* Animated launch splash (BootSplash) */}
          <div id="splash" className="scroll-mt-24 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-5 flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#e85d00] text-white">
                <ComputerDesktopIcon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-gray-900">Splash animé (lancement)</h2>
                <p className="text-sm font-medium text-gray-500">
                  Le visuel standard protège le chargement initial. Il ne s’ajoute pas à un second écran personnalisé et ne se réaffiche pas au retour dans l’application.
                </p>
              </div>
            </div>
            {bootSplashError && <p className="mb-2 text-sm font-semibold text-red-600">{bootSplashError}</p>}
            {bootSplashSuccess && <p className="mb-2 text-sm font-semibold text-emerald-600">{bootSplashSuccess}</p>}
            <div className="mb-5 grid gap-4 sm:grid-cols-2">
              {[
                {
                  key: 'desktop',
                  label: 'Desktop',
                  icon: <ComputerDesktopIcon className="h-4 w-4 text-[#e85d00]" />,
                  enabled: bootSplashDesktopEnabled,
                  setEnabled: setBootSplashDesktopEnabled,
                  duration: bootSplashDesktopDuration,
                  setDuration: setBootSplashDesktopDuration
                },
                {
                  key: 'mobile',
                  label: 'Mobile',
                  icon: <DevicePhoneMobileIcon className="h-4 w-4 text-[#e85d00]" />,
                  enabled: bootSplashMobileEnabled,
                  setEnabled: setBootSplashMobileEnabled,
                  duration: bootSplashMobileDuration,
                  setDuration: setBootSplashMobileDuration
                }
              ].map((p) => (
                <div key={p.key} className="rounded-xl border border-gray-100 bg-gray-50 p-3.5">
                  <p className="mb-3 flex items-center gap-2 text-sm font-black text-gray-900">
                    {p.icon} {p.label}
                  </p>
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={p.enabled}
                      onChange={(e) => p.setEnabled(e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300 text-[#e85d00] focus:ring-[#e85d00]"
                    />
                    <span className="text-sm font-medium text-gray-700">Activer au lancement</span>
                  </label>
                  <div className="mt-3">
                    <label className="mb-1 block text-xs font-medium text-gray-500">Durée (secondes)</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      step={0.1}
                      value={p.duration}
                      onChange={(e) => p.setDuration(Math.min(10, Math.max(1, Number(e.target.value) || 2.4)))}
                      disabled={!p.enabled}
                      className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-[#e85d00] focus:ring-2 focus:ring-orange-100 disabled:opacity-50"
                    />
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={saveBootSplash}
              disabled={bootSplashSaving}
              className="w-full rounded-lg bg-[#e85d00] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#e85f00] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {bootSplashSaving ? 'Mise à jour…' : 'Enregistrer le splash animé'}
            </button>
          </div>

          {/* Prohibited Words Section */}
          <div id="mots-interdits" className="scroll-mt-24 rounded-2xl border border-gray-200/60 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100">
                <ShieldCheckIcon className="text-amber-600 h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-black tracking-tight text-gray-900">Mots interdits</h2>
                <p className="text-sm text-gray-500">
                  Ajoutez les mots que les vendeurs ne doivent pas utiliser dans leurs annonces. Les annonces contenant ces mots seront bloquées.
                </p>
              </div>
            </div>
            <form onSubmit={addProhibitedWord} className="flex flex-col gap-3 sm:flex-row mb-4">
              <div className="relative flex-1">
                <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 h-[18px] w-[18px]" />
                <input
                  type="text"
                  placeholder="Ex : contrefaçon, interdit..."
                  value={newProhibitedWord}
                  onChange={(e) => setNewProhibitedWord(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                  disabled={prohibitedLoading}
                />
              </div>
              <button
                type="submit"
                disabled={prohibitedLoading || !newProhibitedWord.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-neutral-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {prohibitedLoading ? (
                  <>
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    Ajout...
                  </>
                ) : (
                  <>
                    <ShieldCheckIcon className="h-4 w-4" />
                    Ajouter
                  </>
                )}
              </button>
            </form>
            {prohibitedMessage && (
              <p className="text-sm text-emerald-600 mb-2">{prohibitedMessage}</p>
            )}
            {prohibitedError && (
              <p className="text-sm text-red-600 mb-2">{prohibitedError}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {prohibitedWords.map((item) => (
                <span
                  key={item.id}
                  className="flex items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-700"
                >
                  {item.word}
                  <button
                    type="button"
                    onClick={() => removeProhibitedWord(item.id)}
                    className="text-[11px] text-red-600 hover:text-red-500 transition-colors"
                  >
                    <XMarkIcon className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {!prohibitedWords.length && (
                <p className="text-sm text-gray-400">Aucun mot interdit défini pour l'instant.</p>
              )}
            </div>
          </div>

          {/* Network Settings Section */}
          <div id="contacts" className="scroll-mt-24 rounded-2xl border border-gray-200/60 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-100">
                <DevicePhoneMobileIcon className="text-teal-600 h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-black tracking-tight text-gray-900">Réseaux de contact</h2>
                <p className="text-sm text-gray-500">
                  Configurez les réseaux téléphoniques et leurs numéros. Ces numéros remplaceront les numéros codés en dur dans l'application.
                </p>
              </div>
            </div>

            {networkError && (
              <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200">
                <p className="text-sm text-red-600">{networkError}</p>
              </div>
            )}

            {/* Add New Network Form */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newNetwork.name.trim() || !newNetwork.phoneNumber.trim()) {
                  setNetworkError('Le nom et le numéro de téléphone sont requis.');
                  return;
                }
                setNetworkLoading(true);
                setNetworkError('');
                try {
                  const res = await api.post('/admin/networks', newNetwork);
                  setNetworks([...networks, res.data]);
                  emitSettingsRefresh();
                  setNewNetwork({ name: '', phoneNumber: '', isActive: true, order: 0 });
                  showToast('Réseau ajouté avec succès.', { variant: 'success' });
                } catch (err) {
                  setNetworkError(err.response?.data?.message || 'Erreur lors de l\'ajout du réseau.');
                } finally {
                  setNetworkLoading(false);
                }
              }}
              className="mb-6 p-4 bg-gray-50 rounded-xl border border-gray-200"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    Nom du réseau <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={newNetwork.name}
                    onChange={(e) => setNewNetwork({ ...newNetwork, name: e.target.value })}
                    placeholder="Ex: MTN, Airtel"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-teal-500 focus:border-transparent"
                    disabled={networkLoading}
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    Numéro de téléphone <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={newNetwork.phoneNumber}
                    onChange={(e) => setNewNetwork({ ...newNetwork, phoneNumber: e.target.value })}
                    placeholder="Ex: +242 06 000 00 00"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-teal-500 focus:border-transparent"
                    disabled={networkLoading}
                  />
                </div>
              </div>
              <div className="flex items-center gap-4 mb-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newNetwork.isActive}
                    onChange={(e) => setNewNetwork({ ...newNetwork, isActive: e.target.checked })}
                    className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                    disabled={networkLoading}
                  />
                  <span className="text-sm text-gray-700">Actif</span>
                </label>
                <div className="flex items-center gap-2">
                  <label className="text-sm text-gray-700">Ordre:</label>
                  <input
                    type="number"
                    value={newNetwork.order}
                    onChange={(e) => setNewNetwork({ ...newNetwork, order: Number(e.target.value) || 0 })}
                    className="w-20 rounded-xl border border-gray-200 px-2 py-1 text-sm focus:ring-2 focus:ring-teal-500 focus:border-transparent"
                    disabled={networkLoading}
                    min="0"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={networkLoading || !newNetwork.name.trim() || !newNetwork.phoneNumber.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {networkLoading ? (
                  <>
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    Ajout...
                  </>
                ) : (
                  <>
                    <PlusIcon className="h-4 w-4" />
                    Ajouter un réseau
                  </>
                )}
              </button>
            </form>

            {/* Networks List */}
            <div className="space-y-3">
              {networks.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-4">Aucun réseau configuré.</p>
              ) : (
                networks.map((network) => (
                  <div
                    key={network._id}
                    className="flex items-center gap-4 p-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 transition-colors"
                  >
                    {editingNetworkId === network._id ? (
                      <NetworkEditForm
                        network={network}
                        onSave={async (name, phoneNumber) => {
                          if (!name || !phoneNumber) {
                            setNetworkError('Le nom et le numéro sont requis.');
                            return;
                          }
                          setNetworkLoading(true);
                          setNetworkError('');
                          try {
                            const res = await api.patch(`/admin/networks/${network._id}`, {
                              name,
                              phoneNumber
                            });
                            setNetworks(networks.map((n) => (n._id === network._id ? res.data : n)));
                            emitSettingsRefresh();
                            setEditingNetworkId(null);
                            showToast('Réseau mis à jour.', { variant: 'success' });
                          } catch (err) {
                            setNetworkError(err.response?.data?.message || 'Erreur lors de la mise à jour.');
                          } finally {
                            setNetworkLoading(false);
                          }
                        }}
                        onCancel={() => setEditingNetworkId(null)}
                      />
                    ) : (
                      <>
                        <div className="flex-1">
                          <div className="flex items-center gap-3">
                            <span className="font-semibold text-gray-900">{network.name}</span>
                            <span className="text-sm text-gray-600">{network.phoneNumber}</span>
                            {!network.isActive && (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-gray-200 text-gray-600">Inactif</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingNetworkId(network._id)}
                            className="p-2 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors"
                          >
                            <PencilIcon className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!(await appConfirm(`Supprimer le réseau "${network.name}" ?`))) return;
                              setNetworkLoading(true);
                              setNetworkError('');
                              try {
                                await api.delete(`/admin/networks/${network._id}`);
                                setNetworks(networks.filter((n) => n._id !== network._id));
                                emitSettingsRefresh();
                                showToast('Réseau supprimé.', { variant: 'success' });
                              } catch (err) {
                                setNetworkError(err.response?.data?.message || 'Erreur lors de la suppression.');
                              } finally {
                                setNetworkLoading(false);
                              }
                            }}
                            className="p-2 rounded-lg bg-red-100 text-red-600 hover:bg-red-200 transition-colors"
                          >
                            <TrashIcon className="h-4 w-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Reports Section */}
          <div id="signalements" className="scroll-mt-24 rounded-2xl border border-gray-200/60 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100">
                <FlagIcon className="text-red-600 h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-black tracking-tight text-gray-900">Signalements de contenu</h2>
                <p className="text-sm text-gray-500">
                  Consultez et gérez les signalements de commentaires et photos.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
              <div className="flex flex-wrap gap-2">
                <select
                  value={reportsFilter}
                  onChange={(e) => setReportsFilter(e.target.value)}
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 focus:border-transparent"
                >
                  <option value="all">Tous les statuts</option>
                  <option value="pending">En attente</option>
                  <option value="reviewed">Examiné</option>
                  <option value="resolved">Résolu</option>
                  <option value="dismissed">Rejeté</option>
                </select>
                <select
                  value={reportsTypeFilter}
                  onChange={(e) => setReportsTypeFilter(e.target.value)}
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 focus:border-transparent"
                >
                  <option value="all">Tous les types</option>
                  <option value="comment">Commentaires</option>
                  <option value="photo">Photos</option>
                  <option value="preview_image">PhotoIcon (preview)</option>
                </select>
              </div>
              <button
                type="button"
                onClick={loadReports}
                disabled={reportsLoading}
                className="rounded-xl border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
              >
                {reportsLoading ? 'Chargement...' : 'Actualiser'}
              </button>
            </div>

            {reportsLoading ? (
              <div className="py-12 text-center">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-red-200 border-t-red-600 mx-auto mb-2" />
                <p className="text-sm text-gray-500">Chargement des signalements...</p>
              </div>
            ) : reports.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-8">Aucun signalement pour le moment.</p>
            ) : (
              <div className="space-y-4">
                {reports.map((report) => (
                  <div key={report._id} className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-3">
                    <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                          {report.type === 'comment' ? (
                            <ChatBubbleLeftRightIcon className="text-neutral-600 h-4 w-4" />
                          ) : (
                            <PhotoIcon className="text-neutral-600 h-4 w-4" />
                          )}
                          <span className="font-semibold text-gray-900">
                            {report.type === 'comment'
                              ? 'Commentaire signalé'
                              : report.type === 'preview_image'
                              ? 'PhotoIcon signalée (preview)'
                              : 'Photo signalée'}
                          </span>
                          {getStatusBadge(report.status)}
                        </div>
                        <div className="text-xs text-gray-600 space-y-1">
                          <p>
                            <span className="font-medium">Signalé par:</span>{' '}
                            {report.reporter?.name || 'Anonyme'} ({report.reporter?.email || '—'})
                          </p>
                          <p>
                            <span className="font-medium">Utilisateur signalé:</span>{' '}
                            {report.reportedUser?.name || '—'} ({report.reportedUser?.email || '—'})
                          </p>
                          {report.product?._id ? (
                            <p>
                              <span className="font-medium">Produit:</span>{' '}
                              <Link
                                to={`/product/${report.product?.slug || report.product?._id}`}
                                target="_blank"
                                className="text-neutral-600 hover:underline"
                              >
                                {report.product?.title || '—'}
                              </Link>
                            </p>
                          ) : null}
                          {report.shop?._id ? (
                            <p>
                              <span className="font-medium">Boutique:</span>{' '}
                              <Link
                                to={`/shop/${report.shop?.slug || report.shop?._id}`}
                                target="_blank"
                                className="text-neutral-600 hover:underline"
                              >
                                {report.shop?.shopName || report.shop?.name || '—'}
                              </Link>
                            </p>
                          ) : null}
                          {report.type === 'comment' && report.comment && (
                            <div className="mt-2 p-2 bg-white rounded-lg border border-gray-200">
                              <p className="text-xs text-gray-500 mb-1">Commentaire:</p>
                              <p className="text-sm text-gray-700">{report.comment?.message || '—'}</p>
                            </div>
                          )}
                          {(report.type === 'photo' || report.type === 'preview_image') && report.photoUrl && (
                            <div className="mt-2">
                              <img
                                src={report.photoUrl}
                                alt="Photo signalée"
                                className="max-w-xs h-32 object-cover rounded-lg border border-gray-200"
                              />
                            </div>
                          )}
                          {report.reasonCategory && report.reasonCategory !== 'other' ? (
                            <p>
                              <span className="font-medium">Catégorie:</span> {report.reasonCategory}
                            </p>
                          ) : null}
                          {report.reason && (
                            <div className="mt-2 p-2 bg-white rounded-lg border border-gray-200">
                              <p className="text-xs text-gray-500 mb-1">Raison:</p>
                              <p className="text-sm text-gray-700">{report.reason}</p>
                            </div>
                          )}
                          <p className="text-gray-400 mt-2">
                            Signalé le {formatDateTime(report.createdAt)}
                            {report.handledAt && ` · Traité le ${formatDateTime(report.handledAt)}`}
                            {report.handledBy && ` par ${report.handledBy?.name || '—'}`}
                          </p>
                          {report.adminNote && (
                            <div className="mt-2 p-2 bg-neutral-50 rounded-lg border border-neutral-200">
                              <p className="text-xs text-neutral-600 font-medium mb-1">Note admin:</p>
                              <p className="text-sm text-neutral-700">{report.adminNote}</p>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col gap-2">
                        <select
                          value={report.status}
                          onChange={(e) => handleReportStatusChange(report._id, e.target.value)}
                          disabled={updatingReportId === report._id}
                          className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs focus:ring-2 focus:ring-red-500"
                        >
                          <option value="pending">En attente</option>
                          <option value="reviewed">Examiné</option>
                          <option value="resolved">Résolu</option>
                          <option value="dismissed">Rejeté</option>
                        </select>
                        {updatingReportId === report._id && (
                          <div className="h-4 w-4 animate-spin rounded-full border-2 border-red-200 border-t-red-600 mx-auto" />
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
