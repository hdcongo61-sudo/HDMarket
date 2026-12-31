import { useCallback, useContext } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AuthContext from '../../context/AuthContext';
import { useCountry } from '../../context/CountryContext';
import api from '../../services/api';
import { SELLER_CACHE_RETENTION_MS } from '../../utils/sellerSessionMemory';

export function useSellerScope() {
  const { user } = useContext(AuthContext);
  const { country } = useCountry();
  const id = String(user?._id || user?.id || '');
  const countryId = String(user?.selectedCountryId || country?._id || country?.id || user?.countryId?._id || user?.countryId || '');
  const countryCode = String(country?.code || user?.countryCode || '');
  return {
    id, token: user?.token, countryId, countryCode,
    key: [id, countryId || countryCode, user?.role || '', user?.accountType || ''].join(':')
  };
}

export const sellerResourceKey = (scope, path, params = null) =>
  ['seller-resource', scope.key, path, params];

export function sellerReadConfig(scope, signal) {
  return {
    signal, skipCache: true, skipDedupe: true, keepOnNavigation: true, silentGlobalError: true,
    matchesAuthSession: token => Boolean(scope.token && token === scope.token),
    headers: {
      'x-skip-cache': '1',
      ...(scope.countryId ? { 'x-country-id': scope.countryId } : scope.countryCode ? { 'x-country-code': scope.countryCode } : {})
    }
  };
}

export function sellerResourceOptions(scope, path, params = null) {
  const orders = path.startsWith('/orders/') || path.startsWith('/quotations/');
  return {
    queryKey: sellerResourceKey(scope, path, params),
    queryFn: async ({ signal, client, queryKey }) => {
      let data;
      try {
        ({ data } = await api.get(path, { ...sellerReadConfig(scope, signal), params }));
      } catch (error) {
        // An explicit authorization denial must not resurrect an old snapshot
        // during the next retry. Other errors retain the last successful data.
        if (!signal.aborted && [401, 403].includes(Number(error?.response?.status)) && client.getQueryState(queryKey)) client.setQueryData(queryKey, null);
        throw error;
      }
      if (path === '/products' && !Array.isArray(data)) throw new Error('Annonces indisponibles');
      if (path === '/orders/seller/summary' && (!data || !data.byStatus || typeof data.byStatus !== 'object')) throw new Error('Résumé indisponible');
      return data;
    },
    staleTime: orders ? 15_000 : path === '/products' ? 30_000 : 60_000,
    gcTime: SELLER_CACHE_RETENTION_MS,
    retry: false,
    refetchOnWindowFocus: true,
    meta: { silentGlobalError: true }
  };
}

// A single in-memory query per authenticated account/country and resource.
// A background error never replaces a successful snapshot with an empty list.
export default function useSellerResource(path, { enabled = true, poll = false, params = null } = {}) {
  const scope = useSellerScope();
  const client = useQueryClient();
  const options = sellerResourceOptions(scope, path, params);
  const query = useQuery({
    ...options,
    enabled: enabled && Boolean(scope.id && scope.token),
    refetchInterval: poll ? 60_000 : path==='/products' ? (query=>Array.isArray(query.state.data)&&query.state.data.some(p=>p.status==='scheduled')?60_000:false) : false
  });
  const refresh = useCallback(() => query.refetch({ cancelRefetch: true }), [query.refetch]);
  const setData = (updater) => { if (client.getQueryState(options.queryKey)) client.setQueryData(options.queryKey, updater); };
  const denied = [401, 403].includes(Number(query.error?.response?.status));
  return {
    data: enabled && !denied ? query.data ?? null : null,
    error: enabled && (query.isError || query.isPaused),
    errorObject: query.error,
    denied, updatedAt: query.dataUpdatedAt,
    loading: enabled && Boolean(scope.id && scope.token) && query.isPending && !query.isPaused,
    refreshing: enabled && query.isFetching,
    refresh, setData
  };
}
