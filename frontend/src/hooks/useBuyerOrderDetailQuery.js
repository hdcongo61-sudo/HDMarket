import { useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';
import {
  buyerOrderKeys, buyerOrderRequest, readBuyerOrderPreview, removeLegacyBuyerOrderSnapshots, useBuyerOrderScope
} from './useBuyerOrderScope';
import useNetworkProfile from './useNetworkProfile';

let verificationSequence = 0;

const ACTIVE_ORDER_STATUSES = new Set([
  'pending_payment', 'paid', 'ready_for_pickup', 'ready_for_delivery',
  'out_for_delivery', 'delivery_proof_submitted', 'pending', 'pending_installment',
  'installment_active', 'overdue_installment', 'confirmed', 'delivering'
]);

export const useBuyerOrderDetailQuery = ({ orderId, enabled = true } = {}) => {
  const { rapid3GActive, offline, shouldUseOfflineSnapshot } = useNetworkProfile();
  const scope = useBuyerOrderScope();
  const queryClient = useQueryClient();
  const active = Boolean(enabled && orderId && scope.userId);
  const queryKey = buyerOrderKeys.detail(scope, orderId);
  const verificationAtMount = useRef(queryClient.getQueryData(queryKey)?.verificationSerial || 0);

  useEffect(() => { void removeLegacyBuyerOrderSnapshots(); }, []);

  const query = useQuery({
    queryKey,
    enabled: active,
    placeholderData: () => readBuyerOrderPreview(queryClient, scope, orderId),
    gcTime: 10 * 60_000,
    queryFn: async ({ signal }) => {
      const { data: order } = await api.get(
        `/orders/detail/${orderId}`, buyerOrderRequest(scope, { signal })
      );
      if (!order?._id || String(order._id) !== String(orderId)) {
        const error = new Error('Commande introuvable.');
        error.response = { status: 404 };
        throw error;
      }
      // Only a successful authoritative GET earns a verification serial;
      // a realtime or optimistic cache patch cannot unlock a cached preview.
      return { order, messages: [], verificationSerial: ++verificationSequence };
    },
    staleTime: rapid3GActive ? 45_000 : 20_000,
    // Cached detail is visible immediately, but opening it always verifies
    // status before enabling payment/delivery actions.
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: query => ACTIVE_ORDER_STATUSES.has(String(query?.state?.data?.order?.status || ''))
      ? (rapid3GActive ? 40_000 : 15_000) : false
  });

  const verifiedSinceMount = Boolean(query.data?.verificationSerial && query.data.verificationSerial !== verificationAtMount.current);

  // Unread chat count is secondary: a slow/unavailable chat endpoint must not
  // delay the order itself or turn an otherwise valid order into an error.
  const unreadQuery = useQuery({
    queryKey: buyerOrderKeys.unread(scope, String(orderId || '')),
    enabled: active && Boolean(query.data?.order) && !query.isError && !query.isPlaceholderData && verifiedSinceMount,
    queryFn: async ({ signal }) => {
      const { data } = await api.get('/conversations/unread/orders',
        buyerOrderRequest(scope, { signal, params: { orderIds: String(orderId) } }));
      return Math.max(0, Number(data?.byOrder?.[orderId] || 0));
    },
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false
  });

  const forbidden = [401, 403, 404].includes(Number(query.error?.response?.status));
  const canDisplay = active && !forbidden && (!offline || shouldUseOfflineSnapshot);
  const visibleData = useMemo(() => canDisplay && query.data
    ? { ...query.data, unreadCount: unreadQuery.data ?? 0 } : undefined,
    [canDisplay, query.data, unreadQuery.data]);
  const activeStatus = ACTIVE_ORDER_STATUSES.has(String(query.data?.order?.status || ''));
  return {
    ...query,
    data: visibleData,
    unreadCount: unreadQuery.data ?? 0,
    forbidden,
    offlineSnapshotActive: canDisplay && offline && Boolean(query.data),
    // Do not expose actions until the server verified this mounted view,
    // or when a subsequent refresh failed. Backend remains authoritative.
    readOnly: query.isPlaceholderData || !verifiedSinceMount || offline || query.isError || query.fetchStatus === 'paused' || (activeStatus && query.isStale)
  };
};
export default useBuyerOrderDetailQuery;
