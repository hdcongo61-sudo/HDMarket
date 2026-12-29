import { useInfiniteQuery } from '@tanstack/react-query';
import api from '../services/api';
import { buyerOrderKeys, buyerOrderRequest, useBuyerOrderScope } from './useBuyerOrderScope';
import useNetworkProfile from './useNetworkProfile';
import { isOrderGroupKey } from '../utils/orderStatusEngine';

const ACTIVE_ORDER_STATUSES = new Set([
  'pending_payment',
  'paid',
  'ready_for_pickup',
  'ready_for_delivery',
  'out_for_delivery',
  'delivery_proof_submitted',
  'pending',
  'pending_installment',
  'installment_active',
  'overdue_installment',
  'confirmed',
  'delivering'
]);

const normalizeOrdersListPayload = (payload, fallbackPage = 1) => {
  const items = Array.isArray(payload) ? payload : payload?.items;
  if (!Array.isArray(items)) throw new Error('Liste des commandes indisponible.');
  return {
    items,
    total: Number(payload?.total ?? items.length),
    totalPages: Math.max(1, Number(payload?.totalPages) || 1),
    page: Math.max(1, Number(payload?.page) || Number(fallbackPage) || 1),
    nextCursor: String(payload?.nextCursor || ''),
    hasMore: Boolean(payload?.hasMore)
  };
};

export const useBuyerOrdersListQuery = ({
  limit = 10,
  status = 'all',
  enabled = true
} = {}) => {
  const { rapid3GActive } = useNetworkProfile();
  const scope = useBuyerOrderScope();

  return useInfiniteQuery({
    queryKey: buyerOrderKeys.list(scope, { limit, status, mode: 'infinite' }),
    initialPageParam: '',
    enabled: Boolean(enabled && scope.userId),
    queryFn: async ({ pageParam = '', signal }) => {
      const cursor = String(pageParam || '');
      const params = { limit, cursorMode: '1' };
      if (cursor) params.cursor = cursor;
      if (status && status !== 'all') {
        if (isOrderGroupKey('buyer', status)) {
          params.statusGroup = status;
        } else {
          params.status = status;
        }
      }
      const { data } = await api.get('/orders', buyerOrderRequest(scope, { params, signal }));
      return normalizeOrdersListPayload(data, 1);
    },
    staleTime: rapid3GActive ? 45_000 : 20_000,
    gcTime: 10 * 60_000,
    getNextPageParam: (lastPage) => {
      return lastPage?.nextCursor || undefined;
    },
    refetchOnWindowFocus: false,
    refetchInterval: (query) => {
      const pages = Array.isArray(query?.state?.data?.pages) ? query.state.data.pages : [];
      const items = pages.flatMap((page) => (Array.isArray(page?.items) ? page.items : []));
      return items.some((item) => ACTIVE_ORDER_STATUSES.has(String(item?.status || '')))
        ? rapid3GActive ? 60_000 : 30_000
        : false;
    }
  });
};

export default useBuyerOrdersListQuery;
