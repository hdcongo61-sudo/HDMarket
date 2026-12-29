import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import api, { abortPendingRequests, clearCache } from '../services/api';
import storage from '../utils/storage';
import AuthContext from './AuthContext';
import { queryClient } from '../lib/queryClient';
import { clearSellerSessionMemory } from '../utils/sellerSessionMemory';

const CountryContext = createContext(null);
const COUNTRY_ID_KEY = 'hd_selected_country_id';
const COUNTRY_CODE_KEY = 'hd_selected_country_code';
const COUNTRY_CONFIRMED_KEY = 'hd_country_confirmed';

export const CountryProvider = ({ children }) => {
  const { user, updateUser, loading: authLoading } = useContext(AuthContext);
  const accountScope = JSON.stringify([user?._id || user?.id || 'guest', user?.role || '', user?.selectedCountryId || '']);
  const accountIdentity = JSON.stringify([user?._id || user?.id || 'guest', user?.role || '', user?.token || '']);
  const currentIdentity = useRef(accountIdentity);
  currentIdentity.current = accountIdentity;
  const changeGeneration = useRef(0);
  const currentScope = useRef(accountScope);
  currentScope.current = accountScope;
  const generation = useRef(0);
  const [selection, setSelection] = useState({ scope: null, country: null, countries: [] });
  const country = selection.scope === accountScope ? selection.country : null;
  const countries = selection.scope === accountScope ? selection.countries : [];
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [needsConfirmation, setNeedsConfirmation] = useState(false);

  const loadCountries = useCallback(async ({ force = false } = {}) => {
    if (authLoading) return;
    const request = ++generation.current;
    const current = () => generation.current === request && currentScope.current === accountScope;
    const config = {
      silentGlobalError: true,
      keepOnNavigation: true,
      matchesAuthSession: token => (token || '') === (user?.token || ''),
      ...(force ? { skipCache: true, headers: { 'x-skip-cache': '1' } } : {})
    };
    setLoading(true);
    try {
      const [{ data }, storedId, confirmed] = await Promise.all([
        api.get('/countries', config),
        storage.get(COUNTRY_ID_KEY),
        storage.get(COUNTRY_CONFIRMED_KEY)
      ]);
      if (!current()) return;
      const items = Array.isArray(data?.countries) ? data.countries : [];
      const userId = String(user?.selectedCountryId || '');
      const selected = items.find(item => String(item.id || item._id) === (userId || String(storedId || ''))) || data?.currentCountry || items.find(item => item.isDefault) || items[0] || null;
      setNeedsConfirmation(!confirmed);
      setError('');
      if (!selected) {
        setSelection({ scope: accountScope, country: null, countries: items });
        return;
      }

      // Persist the selected market before exposing it to catalog consumers.
      // The public country list already contains identity, currency and flags.
      // Do not make browsing wait for the separately loaded payment methods.
      const selectedId = selected.id || selected._id;
      await Promise.all([
        storage.set(COUNTRY_ID_KEY, selectedId),
        storage.set(COUNTRY_CODE_KEY, selected.code)
      ]);
      if (!current()) return;
      setSelection({ scope: accountScope, country: selected, countries: items });
      if (selectedId) {
        try {
          const detail = await api.get(`/countries/${selectedId}`, config);
          if (current()) setSelection({ scope: accountScope, country: { ...selected, ...(detail?.data || {}) }, countries: items });
        } catch { /* Existing checkout readiness checks still use loading. */ }
      }
    } catch (requestError) {
      if (!current()) return;
      setError(requestError?.response?.data?.message || "Impossible de charger les pays disponibles.");
      setSelection(previous => previous.scope === accountScope ? previous : { scope: accountScope, country: null, countries: [] });
    } finally {
      if (current()) setLoading(false);
    }
  }, [authLoading, accountScope, user?.selectedCountryId, user?.token]);

  useEffect(() => {
    void loadCountries();
    return () => { generation.current++; };
  }, [loadCountries]);

  const changeCountry = useCallback(async (nextCountryOrId) => {
    const next = typeof nextCountryOrId === 'object'
      ? nextCountryOrId
      : countries.find((item) => String(item.id || item._id) === String(nextCountryOrId) || item.code === nextCountryOrId);
    if (!next || String(next.id || next._id) === String(country?.id || country?._id)) return country;
    const change = ++changeGeneration.current;
    const stillCurrent = () => changeGeneration.current === change && currentIdentity.current === accountIdentity;
    const authConfig = { matchesAuthSession: token => (token || '') === (user?.token || '') };
    generation.current++;
    abortPendingRequests('COUNTRY_CHANGED');
    clearSellerSessionMemory();
    await Promise.all([
      storage.set(COUNTRY_ID_KEY, next.id || next._id),
      storage.set(COUNTRY_CODE_KEY, next.code),
      storage.set(COUNTRY_CONFIRMED_KEY, true)
    ]);
    if (!stillCurrent()) return;
    setNeedsConfirmation(false);
    if (user) {
      const { data } = await api.patch('/countries/selection', { countryId: next.id || next._id }, { skipCache: true, ...authConfig });
      if (!stillCurrent()) return;
      await updateUser({
        selectedCountryId: data?.selectedCountryId || next.id || next._id,
        preferredCurrency: next.currency?.code || user.preferredCurrency
      });
    }
    let detailedNext = next;
    try {
      const detail = await api.get(`/countries/${next.id || next._id}`, { skipCache: true, silentGlobalError: true, ...authConfig });
      detailedNext = { ...next, ...(detail?.data || {}) };
    } catch {}
    if (!stillCurrent()) return;
    setSelection(previous => ({ scope: currentScope.current, country: detailedNext, countries: previous.countries.length ? previous.countries : countries }));
    setLoading(false);
    queryClient.invalidateQueries();
    await Promise.allSettled([
      clearCache('/home'),
      clearCache('/products'),
      clearCache('/search'),
      clearCache('/shops'),
      clearCache('/cities'),
      clearCache('/cart')
    ]);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('hdmarket:country-changed', { detail: { country: detailedNext } }));
    }
    return detailedNext;
  }, [countries, country, updateUser, user, accountIdentity]);

  const confirmCountry = useCallback(async () => {
    await storage.set(COUNTRY_CONFIRMED_KEY, true);
    setNeedsConfirmation(false);
  }, []);

  const isCountryFeatureEnabled = useCallback((featureKey, fallback = true) => {
    const value = country?.featureOverrides?.[featureKey];
    return typeof value === 'boolean' ? value : fallback;
  }, [country]);

  const value = useMemo(() => ({
    country,
    countries,
    currency: country?.currency || null,
    loading: Boolean(authLoading || loading || selection.scope !== accountScope),
    error,
    needsConfirmation: user?.role === 'founder' ? false : needsConfirmation,
    confirmCountry,
    changeCountry,
    reloadCountries: loadCountries,
    isCountryFeatureEnabled
  }), [changeCountry, confirmCountry, countries, country, error, isCountryFeatureEnabled, loadCountries, loading, needsConfirmation, user?.role, authLoading, selection.scope, accountScope]);

  return <CountryContext.Provider value={value}>{children}</CountryContext.Provider>;
};

export const useCountry = () => {
  const context = useContext(CountryContext);
  if (!context) throw new Error('useCountry must be used inside CountryProvider');
  return context;
};

export default CountryContext;
