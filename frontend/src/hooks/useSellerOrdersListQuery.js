import { useInfiniteQuery } from '@tanstack/react-query';
import api from '../services/api';
import { orderQueryKeys } from './useOrderQueryKeys';
import { useSellerScope, sellerReadConfig } from '../components/seller/useSellerResource';
import useNetworkProfile from './useNetworkProfile';
import { SELLER_CACHE_RETENTION_MS } from '../utils/sellerSessionMemory';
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

const dedupeOrders = (items = []) => {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter((entry) => {
    const id = String(entry?._id || '').trim();
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

const normalizeOrdersListPayload = (payload, fallbackPage = 1) => {
  const rawItems = Array.isArray(payload) ? payload : payload?.items || [];
  const items = dedupeOrders(rawItems);
  return {
    items,
    total: Number(payload?.total ?? items.length),
    totalPages: Math.max(1, Number(payload?.totalPages) || 1),
    page: Math.max(1, Number(payload?.page) || Number(fallbackPage) || 1),
    nextCursor: String(payload?.nextCursor || ''),
    hasMore: Boolean(payload?.hasMore)
  };
};

export const SELLER_ORDERS_PAGE_SIZE = 6;
export function sellerOrdersListOptions(scope, { limit = SELLER_ORDERS_PAGE_SIZE, status = 'all', enabled = true, rapid3GActive = false } = {}) {
  return {
    queryKey: orderQueryKeys.list('seller', { limit, status, mode: 'infinite', sellerScope: scope.key }),
    initialPageParam: '',
    enabled: Boolean(enabled && scope.id && scope.token),
    queryFn: async ({ pageParam = '', signal }) => {
      const cursor = String(pageParam || '');
      const params = { limit, cursorMode: '1' };
      if (cursor) params.cursor = cursor;
      if (status && status !== 'all') {
        if (isOrderGroupKey('seller', status)) {
          params.statusGroup = status;
        } else {
          params.status = status;
        }
      }
      const { data } = await api.get('/orders/seller', {
        ...sellerReadConfig(scope, signal), params
      });
      return normalizeOrdersListPayload(data, 1);
    },
    staleTime: rapid3GActive ? 45_000 : 20_000,
    gcTime: SELLER_CACHE_RETENTION_MS,
    meta: { silentGlobalError: true },
    getNextPageParam: (lastPage) => {
      return lastPage?.nextCursor || undefined;
    },
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      const pages = Array.isArray(query?.state?.data?.pages) ? query.state.data.pages : [];
      const items = pages.flatMap((page) => (Array.isArray(page?.items) ? page.items : []));
      return items.some((item) =>
        ACTIVE_ORDER_STATUSES.has(String(item?.status || '').trim().toLowerCase())
      )
        ? rapid3GActive ? 60_000 : 30_000
        : false;
    }
  };
}

export const useSellerOrdersListQuery = (options = {}) => {
  const scope = useSellerScope();
  const { rapid3GActive } = useNetworkProfile();
  return useInfiniteQuery(sellerOrdersListOptions(scope, { ...options, rapid3GActive }));
};

export default useSellerOrdersListQuery;
