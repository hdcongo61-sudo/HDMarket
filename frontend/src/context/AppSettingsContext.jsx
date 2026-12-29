import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import api, { clearCache } from '../services/api';
import storage from '../utils/storage';
import AuthContext from './AuthContext';
import { formatPriceWithCurrency } from '../utils/priceFormatter';
import { I18N_NAMESPACES, getNestedTranslation, loadLanguageResources } from '../i18n';
import { subscribeToSettingsRefresh } from '../utils/settingsRefresh';
import { useCountry } from './CountryContext';

const STORAGE_KEYS = {
  language: 'hd_pref_language',
  currency: 'hd_pref_currency',
  city: 'hd_pref_city',
  assistantChatEnabled: 'hd_pref_assistant_chat_enabled',
  publicSettings: 'hd_public_settings_payload',
  publicRuntime: 'hd_public_runtime_settings'
};

const FALLBACK_CURRENCY = {
  code: 'XAF',
  symbol: 'FCFA',
  name: 'Franc CFA',
  decimals: 0,
  isActive: true,
  isDefault: true,
  exchangeRateToDefault: 1,
  formatting: {
    symbolPosition: 'suffix',
    thousandSeparator: ' ',
    decimalSeparator: ','
  }
};

const FALLBACK_CITY = {
  _id: 'fallback-city-brazzaville',
  name: 'Brazzaville',
  isActive: true,
  isDefault: true,
  deliveryAvailable: true,
  boostMultiplier: 1
};
const FALLBACK_COMMUNE = {
  _id: 'fallback-commune-centre',
  name: 'Centre-ville',
  cityId: FALLBACK_CITY._id,
  isActive: true,
  deliveryPolicy: 'DEFAULT_RULE',
  fixedFee: 0
};

// Older backend responses could leak Mongoose subdocument internals
// ($__parent/_doc) or raw subdocuments in place of currency objects, which
// surfaced as "[object Object]" in formatted prices. Normalize every currency
// entry to a plain object with string code/symbol fields.
const sanitizeCurrency = (item) => {
  if (!item || typeof item !== 'object') return null;
  const raw = item._doc && typeof item._doc === 'object' ? { ...item._doc, ...item } : item;
  const code = typeof raw.code === 'string' && raw.code.trim() ? raw.code.trim().toUpperCase() : '';
  const symbol = typeof raw.symbol === 'string' && raw.symbol.trim() ? raw.symbol.trim() : '';
  return {
    ...raw,
    code: code || 'XAF',
    symbol: symbol || code || 'FCFA'
  };
};

const AppSettingsContext = createContext(null);

const FEATURE_RUNTIME_KEYS = Object.freeze({
  enable_boost: ['enable_boost', 'boost_enabled'],
  enable_chat: ['enable_chat'],
  enable_wholesale: ['enable_wholesale'],
  enable_founder_mode: ['enable_founder_mode'],
  enable_seller_analytics: ['enable_seller_analytics'],
  enable_advanced_chat: ['enable_advanced_chat'],
  enable_ai_recommendations: ['enable_ai_recommendations']
});

const FEATURE_APP_KEYS = Object.freeze({
  enable_boost: ['boostEnabled']
});

const toBoolean = (value, fallback = false) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'oui', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'non', 'off', ''].includes(normalized)) return false;
  }
  return fallback;
};

export const AppSettingsProvider = ({ children }) => {
  const { user, updateUser, loading: authLoading } = useContext(AuthContext);
  const { country: selectedCountry, loading: countryLoading } = useCountry();
  const selectedCountryId = String(selectedCountry?.id || selectedCountry?._id || '');
  const settingsReady = !authLoading && Boolean(selectedCountryId || !countryLoading);
  const settingsScope = JSON.stringify([
    selectedCountryId || 'default', user?._id || user?.id || 'guest',
    user?.role || '', user?.accountType || '', user?.betaTester || false,
    user?.preferredCity || user?.city || ''
  ]);
  const session = useMemo(() => ({}), [settingsScope, user?.token, settingsReady]);
  const currentSession = useRef(session);
  currentSession.current = session;
  const settingsFlight = useRef(null);
  const latest = useRef(null);
  const lastAttempt = useRef(null);
  const [loading, setLoading] = useState(true);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [settingsResult, setSettingsResult] = useState(null);
  const [language, setLanguageState] = useState('fr');
  const [currencyCode, setCurrencyCodeState] = useState('XAF');
  const [city, setCityState] = useState('');
  const [assistantChatEnabled, setAssistantChatEnabledState] = useState(true);
  const [resources, setResources] = useState({});

  const normalizePublicPayload = useCallback((payload = {}) => {
    const normalizedCurrencies = (Array.isArray(payload.currencies) ? payload.currencies : [])
      .map(sanitizeCurrency)
      .filter(Boolean);
    const normalizedCities = Array.isArray(payload.cities) ? payload.cities : [];
    const normalizedCommunes = Array.isArray(payload.communes) ? payload.communes : [];
    const normalizedLanguages = Array.isArray(payload.languages) ? payload.languages : [];

    const currencies =
      normalizedCurrencies.length > 0 ? normalizedCurrencies : [FALLBACK_CURRENCY];
    const cities = normalizedCities.length > 0 ? normalizedCities : [FALLBACK_CITY];
    const defaultCurrency =
      sanitizeCurrency(payload.defaultCurrency) ||
      currencies.find((item) => item?.isDefault) ||
      currencies[0] ||
      FALLBACK_CURRENCY;
    const defaultCity =
      payload.defaultCity || cities.find((item) => item?.isDefault) || cities[0] || FALLBACK_CITY;

    const runtime = payload.runtime || {};
    const runtimeAppInformation =
      runtime.app_information && typeof runtime.app_information === 'object'
        ? runtime.app_information
        : null;
    const app = payload.app && typeof payload.app === 'object' ? payload.app : {};
    const safe = {
      app: {
        ...app,
        information:
          app.information && typeof app.information === 'object'
            ? app.information
            : runtimeAppInformation || {}
      },
      runtime,
      featureFlags: payload.featureFlags || {},
      ui: payload.ui || {},
      defaultLanguage: payload.defaultLanguage || 'fr',
      languages:
        normalizedLanguages.length > 0
          ? normalizedLanguages
          : [{ code: 'fr', name: 'Français', isActive: true }],
      defaultCurrency,
      currencies,
      defaultCity,
      cities,
      communes: normalizedCommunes.length > 0 ? normalizedCommunes : [FALLBACK_COMMUNE]
    };
    return safe;
  }, []);

  const fallbackSettings = useMemo(() => normalizePublicPayload({}), [normalizePublicPayload]);
  const publicSettings = settingsResult?.scope === settingsScope && settingsReady
    ? settingsResult.payload : fallbackSettings;

  // One authoritative request per identity and market. A fresh request always
  // bypasses the ordinary API/service worker cache because flags are targeted.
  const loadPublicSettings = useCallback(({ forceRefresh = true, afterCurrent = false } = {}) => {
    if (!settingsReady || currentSession.current !== session) return Promise.resolve(undefined);
    const existing = settingsFlight.current;
    if (existing?.session === session) {
      if (afterCurrent && !existing.followUp) {
        existing.followUp = existing.promise.then(() => loadPublicSettings({ forceRefresh: true }));
      }
      return existing.followUp || existing.promise;
    }
    if (!forceRefresh && lastAttempt.current?.session === session && Date.now() - lastAttempt.current.at < 30_000) {
      return Promise.resolve(latest.current?.session === session ? latest.current.payload : undefined);
    }
    lastAttempt.current = { session, at: Date.now() };
    const controller = new AbortController();
    const current = () => currentSession.current === session && !controller.signal.aborted;
    const config = {
      signal: controller.signal, keepOnNavigation: true, skipCache: true, skipDedupe: true,
      silentGlobalError: true, matchesAuthSession: token => (token || '') === (user?.token || ''),
      headers: { 'x-skip-cache': '1', ...(selectedCountryId ? { 'x-country-id': selectedCountryId } : {}) },
      params: { refresh: Date.now() }
    };
    const publish = (payload) => {
      if (!current()) return undefined;
      const normalized = normalizePublicPayload(payload);
      latest.current = { session, payload: normalized, fetchedAt: Date.now() };
      setSettingsResult({ scope: settingsScope, payload: normalized });
      // Only restore a matching account + market. Never restore a previous
      // customer's targeted feature assignment from the former unscoped cache.
      if (selectedCountryId) void storage.set(STORAGE_KEYS.publicSettings, { scope: settingsScope, payload: normalized, savedAt: Date.now() });
      return normalized;
    };
    const promise = (async () => {
      try {
        const { data } = await api.get('/settings/public', config);
        return publish(data || {});
      } catch (error) {
        if (!current()) return undefined;
        const status = Number(error?.response?.status || 0);
        if (status === 401 || status === 403) {
          latest.current = { session, payload: undefined, fetchedAt: Date.now() };
          setSettingsResult(null);
          void storage.remove(STORAGE_KEYS.publicSettings);
          return undefined;
        }
        // A transient network/timeout failure must not start four competing
        // requests or replace valid cached settings with invented defaults.
        // Only use legacy endpoints when the aggregate endpoint is absent.
        if (status !== 404 && status !== 405) return latest.current?.session === session ? latest.current.payload : undefined;
        const [currencies, cities, communes, runtime] = await Promise.allSettled([
          api.get('/settings/currencies', config), api.get('/settings/cities', config),
          api.get('/settings/communes', config), api.get('/settings/runtime', config)
        ]);
        if (![currencies, cities, communes, runtime].some(result => result.status === 'fulfilled')) return undefined;
        const runtimeResponse = runtime.status === 'fulfilled' ? runtime.value?.data : {};
        return publish({
          currencies: currencies.status === 'fulfilled' ? currencies.value?.data : [],
          cities: cities.status === 'fulfilled' ? cities.value?.data : [],
          communes: communes.status === 'fulfilled' ? communes.value?.data : [],
          runtime: runtimeResponse?.values || {},
          featureFlags: runtimeResponse?.featureFlags || {},
          ui: runtimeResponse?.byCategory?.ui || {}
        });
      }
    })().finally(() => {
      if (settingsFlight.current?.promise === promise) settingsFlight.current = null;
    });
    settingsFlight.current = { session, controller, promise, followUp: null };
    return promise;
  }, [settingsReady, settingsScope, selectedCountryId, session, user?.token, normalizePublicPayload]);

  useEffect(() => {
    if (!settingsReady) return;
    let active = true;
    // Restore asynchronously, without blocking the single network request.
    void storage.get(STORAGE_KEYS.publicSettings).then(cached => {
      if (!active || currentSession.current !== session || latest.current?.session === session) return;
      if (selectedCountryId && cached?.scope === settingsScope && cached.payload && Date.now() - Number(cached.savedAt || 0) < 60 * 60 * 1000) {
        setSettingsResult({ scope: settingsScope, payload: normalizePublicPayload(cached.payload) });
      }
    }).catch(() => {});
    void loadPublicSettings();
    return () => {
      active = false;
      if (settingsFlight.current?.session === session) {
        settingsFlight.current.controller.abort('SETTINGS_SCOPE_CHANGED');
        settingsFlight.current = null;
      }
    };
  }, [settingsReady, settingsScope, selectedCountryId, session, loadPublicSettings, normalizePublicPayload]);

  useEffect(() => {
    if (!settingsReady) return;
    let lastExplicitRefresh = 0;
    const handleRefresh = async () => {
      // One admin change can arrive via both BroadcastChannel and storage.
      if (Date.now() - lastExplicitRefresh < 300) return;
      lastExplicitRefresh = Date.now();
      await clearCache('/settings');
      await loadPublicSettings({ forceRefresh: true, afterCurrent: true });
    };
    const refreshVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) void loadPublicSettings({ forceRefresh: false });
    };
    const unsubscribe = subscribeToSettingsRefresh(handleRefresh);
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('online', refreshVisible);
    const interval = window.setInterval(refreshVisible, 30_000);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('online', refreshVisible);
      window.clearInterval(interval);
    };
  }, [settingsReady, loadPublicSettings]);

  // Preferences are local state, not another reason to fetch global settings.
  // Resolve them in parallel, rather than chaining storage reads.
  useEffect(() => {
    if (authLoading) return;
    let mounted = true;
    const bootstrap = async () => {
      try {
        const [storedLanguage, storedCurrency, storedCity, storedAssistantChatEnabled] = await Promise.all([
          storage.get(STORAGE_KEYS.language), storage.get(STORAGE_KEYS.currency),
          storage.get(STORAGE_KEYS.city), storage.get(STORAGE_KEYS.assistantChatEnabled)
        ]);
        if (!mounted) return;
        setLanguageState(String(user?.preferredLanguage || storedLanguage || 'fr').toLowerCase());
        setCurrencyCodeState(String(user?.preferredCurrency || storedCurrency || 'XAF').toUpperCase());
        setCityState(String(user?.preferredCity || user?.city || storedCity || ''));
        setAssistantChatEnabledState(storedAssistantChatEnabled !== false);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void bootstrap().catch(() => {});
    return () => { mounted = false; };
  }, [authLoading, user?.preferredLanguage, user?.preferredCurrency, user?.preferredCity, user?.city]);

  useEffect(() => {
    if (!loading) storage.set(STORAGE_KEYS.language, language);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('lang', String(language || 'fr').toLowerCase());
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('hdmarket:language-changed', {
          detail: { language: String(language || 'fr').toLowerCase() }
        })
      );
    }
  }, [language, loading]);

  // Keeps the SEO/social <meta name="description"> in sync with the
  // admin-editable app_information.description (Admin > App Settings >
  // Identité > "Description publique") — previously only shown in the Footer.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const description = String(publicSettings.app?.information?.description || '').trim();
    if (!description) return;
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', description);
  }, [publicSettings.app?.information?.description]);

  useEffect(() => {
    if (!loading) storage.set(STORAGE_KEYS.currency, currencyCode);
  }, [currencyCode, loading]);

  useEffect(() => {
    if (!loading) storage.set(STORAGE_KEYS.city, city);
  }, [city, loading]);

  useEffect(() => {
    if (!loading) storage.set(STORAGE_KEYS.assistantChatEnabled, assistantChatEnabled);
  }, [assistantChatEnabled, loading]);

  useEffect(() => {
    storage.set('hd_public_currency_settings', {
      currencies: publicSettings.currencies || [],
      defaultCurrency: publicSettings.defaultCurrency || null
    });
  }, [publicSettings.currencies, publicSettings.defaultCurrency]);

  useEffect(() => {
    storage.set(STORAGE_KEYS.publicRuntime, publicSettings.runtime || {});
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('hdmarket:runtime-settings-updated'));
    }
  }, [publicSettings.runtime]);

  useEffect(() => {
    let mounted = true;
    const loadResources = async () => {
      const desiredLanguage = language || publicSettings.defaultLanguage || 'fr';
      let bundles = await loadLanguageResources(desiredLanguage, I18N_NAMESPACES);
      if (!Object.keys(bundles || {}).length && desiredLanguage !== 'fr') {
        bundles = await loadLanguageResources('fr', I18N_NAMESPACES);
      }
      if (mounted) setResources(bundles || {});
    };
    loadResources();
    return () => {
      mounted = false;
    };
  }, [language, publicSettings.defaultLanguage]);

  const activeLanguages = useMemo(
    () => (publicSettings.languages || []).filter((item) => item?.isActive !== false),
    [publicSettings.languages]
  );
  const activeCurrencies = useMemo(
    () => {
      const source = [
        selectedCountry?.currency,
        ...(selectedCountry?.supportedCurrencies || []),
        ...(publicSettings.currencies || [])
      ].filter(Boolean);
      const seen = new Set();
      return source.filter((item) => {
        const code = String(item?.code || '').toUpperCase();
        if (!code || seen.has(code) || item?.isActive === false) return false;
        seen.add(code);
        return true;
      });
    },
    [publicSettings.currencies, selectedCountry]
  );
  const activeCities = useMemo(
    () => ((selectedCountry?.cities?.length ? selectedCountry.cities : publicSettings.cities) || []).filter((item) => item?.isActive !== false),
    [publicSettings.cities, selectedCountry?.cities]
  );

  useEffect(() => {
    if (!selectedCountry?.currency?.code) return;
    setCurrencyCodeState(String(selectedCountry.currency.code).toUpperCase());
    const defaultCountryCity = (selectedCountry.cities || []).find((item) => item.isDefault) || selectedCountry.cities?.[0];
    if (defaultCountryCity?.name) setCityState(defaultCountryCity.name);
  }, [selectedCountry?.currency?.code, selectedCountry?.id, selectedCountry?._id, selectedCountry?.cities]);
  const activeCommunes = useMemo(
    () => (publicSettings.communes || []).filter((item) => item?.isActive !== false),
    [publicSettings.communes]
  );

  const selectedCurrency =
    activeCurrencies.find((item) => String(item.code).toUpperCase() === String(currencyCode).toUpperCase()) ||
    publicSettings.defaultCurrency ||
    activeCurrencies[0] ||
    null;

  const persistPreferences = useCallback(
    async (patch = {}) => {
      const normalizeLanguage = (value) => String(value || '').trim().toLowerCase();
      const nextPreferences = {
        preferredLanguage: patch.preferredLanguage ?? language,
        preferredCurrency: patch.preferredCurrency ?? currencyCode,
        preferredCity: patch.preferredCity ?? city
      };
      if (patch.preferredLanguage !== undefined) {
        nextPreferences.preferredLanguage = normalizeLanguage(nextPreferences.preferredLanguage);
      }

      if (patch.preferredLanguage !== undefined) setLanguageState(normalizeLanguage(nextPreferences.preferredLanguage));
      if (patch.preferredCurrency !== undefined) setCurrencyCodeState(String(nextPreferences.preferredCurrency).toUpperCase());
      if (patch.preferredCity !== undefined) setCityState(String(nextPreferences.preferredCity));

      if (!user?.token) return nextPreferences;

      setSavingPreferences(true);
      try {
        const { data } = await api.patch('/user/preferences', nextPreferences);
        const serverPreferences = data?.preferences || nextPreferences;
        updateUser(serverPreferences);
        return serverPreferences;
      } finally {
        setSavingPreferences(false);
      }
    },
    [city, currencyCode, language, updateUser, user?.token]
  );

  const t = useCallback(
    (key, fallback = '') => {
      const merged = {
        ...(resources.common || {}),
        ...(resources.orders || {}),
        admin: resources.admin || {}
      };
      return getNestedTranslation(merged, key, fallback || key);
    },
    [resources]
  );

  const formatPrice = useCallback(
    (value) => formatPriceWithCurrency(value, selectedCurrency, publicSettings.defaultCurrency),
    [publicSettings.defaultCurrency, selectedCurrency]
  );

  const setAssistantChatEnabled = useCallback((value) => {
    setAssistantChatEnabledState(Boolean(value));
  }, []);

  const getRuntimeValue = useCallback(
    (key, fallback = null) => {
      const normalized = String(key || '').trim();
      if (!normalized) return fallback;
      if (Object.prototype.hasOwnProperty.call(publicSettings.runtime || {}, normalized)) {
        return publicSettings.runtime[normalized];
      }
      return fallback;
    },
    [publicSettings.runtime]
  );

  const isFeatureEnabled = useCallback(
    (featureName, options = {}) => {
      const normalized = String(featureName || '').trim();
      if (!normalized) return false;
      const defaultValue = Object.prototype.hasOwnProperty.call(options, 'defaultValue')
        ? Boolean(options.defaultValue)
        : true;

      const featureEntry = publicSettings.featureFlags?.[normalized];
      if (typeof featureEntry === 'boolean') return featureEntry;
      if (featureEntry && typeof featureEntry === 'object' && typeof featureEntry.enabled === 'boolean') {
        return featureEntry.enabled;
      }

      const runtimeKeys = FEATURE_RUNTIME_KEYS[normalized] || [normalized];
      for (const key of runtimeKeys) {
        if (Object.prototype.hasOwnProperty.call(publicSettings.runtime || {}, key)) {
          return toBoolean(publicSettings.runtime[key], defaultValue);
        }
      }

      const appKeys = FEATURE_APP_KEYS[normalized] || [];
      for (const key of appKeys) {
        if (Object.prototype.hasOwnProperty.call(publicSettings.app || {}, key)) {
          return toBoolean(publicSettings.app[key], defaultValue);
        }
      }

      return defaultValue;
    },
    [publicSettings.featureFlags, publicSettings.runtime, publicSettings.app]
  );

  const contextValue = useMemo(
    () => ({
      loading,
      settingsResolved: settingsReady && settingsResult?.scope === settingsScope,
      savingPreferences,
      app: publicSettings.app || {},
      runtime: publicSettings.runtime || {},
      featureFlags: publicSettings.featureFlags || {},
      ui: publicSettings.ui || {},
      languages: activeLanguages,
      currencies: activeCurrencies,
      cities: activeCities,
      communes: activeCommunes,
      defaultLanguage: publicSettings.defaultLanguage || 'fr',
      defaultCurrency: publicSettings.defaultCurrency || null,
      defaultCity: publicSettings.defaultCity || null,
      language,
      currencyCode,
      city,
      assistantChatEnabled,
      selectedCurrency,
      t,
      formatPrice,
      getRuntimeValue,
      refreshSettings: loadPublicSettings,
      setLanguage: (value) => persistPreferences({ preferredLanguage: value }),
      setCurrency: (value) => persistPreferences({ preferredCurrency: value }),
      setCity: (value) => persistPreferences({ preferredCity: value }),
      setAssistantChatEnabled,
      updatePreferences: persistPreferences,
      isFeatureEnabled
    }),
    [
      loading,
      settingsReady, settingsResult?.scope, settingsScope,
      savingPreferences,
      publicSettings.app,
      publicSettings.runtime,
      publicSettings.featureFlags,
      publicSettings.ui,
      publicSettings.defaultLanguage,
      publicSettings.defaultCurrency,
      publicSettings.defaultCity,
      activeLanguages,
      activeCurrencies,
      activeCities,
      activeCommunes,
      language,
      currencyCode,
      city,
      assistantChatEnabled,
      selectedCurrency,
      t,
      formatPrice,
      getRuntimeValue,
      loadPublicSettings,
      persistPreferences,
      setAssistantChatEnabled,
      isFeatureEnabled
    ]
  );

  return <AppSettingsContext.Provider value={contextValue}>{children}</AppSettingsContext.Provider>;
};

export const useAppSettings = () => {
  const context = useContext(AppSettingsContext);
  if (!context) {
    throw new Error('useAppSettings must be used inside AppSettingsProvider');
  }
  return context;
};

export default AppSettingsContext;
