import { useContext, useEffect, useState, useCallback } from 'react';
import AuthContext from '../../context/AuthContext';
import { useCountry } from '../../context/CountryContext';
import api from '../../services/api';

// Private seller data is scoped to the account/mount, never stored as a public
// catalog snapshot. Aborted/late results cannot update another account.
export default function useSellerResource(path, { enabled = true, refreshKey = '', poll = false, params = null } = {}) {
  const { user } = useContext(AuthContext);
  const id = String(user?._id || user?.id || '');
  const { country: selectedCountry } = useCountry();
  const country = String(selectedCountry?._id || selectedCountry?.id || selectedCountry?.code || user?.countryId?._id || user?.countryId || user?.countryCode || '');
  const paramKey = JSON.stringify(params);
  const key = [id, country, path, paramKey, refreshKey].join(':');
  const [request, setRequest] = useState({ key: '', data: null, error: false, loading: true });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(value => value + 1), []);
  useEffect(() => {
    if (!enabled || !id) return undefined;
    let current = true;
    let controller;
    const load = () => {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      setRequest(previous => ({ key, data: previous.key === key ? previous.data : null, error: false, loading: true }));
      api.get(path, { params: JSON.parse(paramKey), signal, skipCache: true, silentGlobalError: true, headers: { 'x-skip-cache': '1' } })
        .then(({ data }) => { if (current && !signal.aborted) setRequest({ key, data, error: false, loading: false }); })
        .catch(() => { if (current && !signal.aborted) setRequest({ key, data: null, error: true, loading: false }); });
    };
    load();
    const timer = poll ? setInterval(load, 60000) : null;
    if (poll) {
      window.addEventListener('hdmarket:orders-refresh', load);
      window.addEventListener('hdmarket:notifications-refresh', load);
      window.addEventListener('focus', load);
    }
    return () => {
      current = false;
      controller?.abort();
      if (timer) clearInterval(timer);
      if (poll) {
        window.removeEventListener('hdmarket:orders-refresh', load);
        window.removeEventListener('hdmarket:notifications-refresh', load);
        window.removeEventListener('focus', load);
      }
    };
  }, [key, id, enabled, path, paramKey, poll, version]);
  const state = enabled && id && request.key === key ? request : { data: null, error: false, loading: enabled && Boolean(id) };
  return { ...state, refresh };
}
