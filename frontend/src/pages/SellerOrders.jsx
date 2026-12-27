import React, { useCallback, useContext, useEffect, useRef, useState, useMemo } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, ArrowPathIcon, ArrowTrendingUpIcon, BuildingStorefrontIcon, CalendarIcon, ChatBubbleLeftIcon, CheckCircleIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, ClipboardDocumentListIcon, ClockIcon, CreditCardIcon, CubeIcon, CurrencyDollarIcon, EllipsisHorizontalIcon, EnvelopeIcon, ExclamationCircleIcon, InformationCircleIcon, MapPinIcon, PhoneIcon, ReceiptPercentIcon, ShieldCheckIcon, SparklesIcon, TruckIcon, UserIcon, XMarkIcon } from '@heroicons/react/24/outline';
import useIsMobile from '../hooks/useIsMobile';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import AuthContext from '../context/AuthContext';
import { buildProductPath } from '../utils/links';
import useDesktopExternalLink from '../hooks/useDesktopExternalLink';
import CancellationTimer from '../components/CancellationTimer';
import OrderChat from '../components/OrderChat';
import OrderMiniRail from '../components/orders/OrderMiniRail';
import { motion, useReducedMotion } from 'framer-motion';
import { riseIn } from '../utils/orderProgress';
import AnimatedOrderTimeline from '../components/orders/AnimatedOrderTimeline';
import StatusBadge from '../components/orders/StatusBadge';
import EscrowStatusCard from '../components/orders/EscrowStatusCard';
import { OrderListSkeleton } from '../components/orders/OrderSkeletons';
import { OrderFilterRail } from '../components/orders/OrderCommandCenter';
import SelectedAttributesList from '../components/orders/SelectedAttributesList';
import usePullToRefresh from '../hooks/usePullToRefresh';
import BaseModal, { ModalBody, ModalFooter, ModalHeader } from '../components/modals/BaseModal';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';
import { useAppSettings } from '../context/AppSettingsContext';
import { getPickupShopAddress, isPickupOrder as resolvePickupOrder } from '../utils/pickupAddress';
import { resolveDeliveryGuyProfileImage } from '../utils/deliveryGuyAvatar';
import {
  ORDER_FILTER_GROUPS,
  getOrderGroupStatuses,
  getOrderItems,
  getOrderItemCount,
  getOrderTotal,
  getOrderUiState,
  isOrderGroupKey,
  normalizeOrderSummaryStats,
  patchOrderSummaryStatusCounters
} from '../utils/orderStatusEngine';
import useReliableMutation from '../hooks/useReliableMutation';
import useOrderRealtimeSync from '../hooks/useOrderRealtimeSync';
import useSellerOrdersListQuery from '../hooks/useSellerOrdersListQuery';
import { orderQueryKeys } from '../hooks/useOrderQueryKeys';
import useNetworkProfile from '../hooks/useNetworkProfile';
import { createIdempotencyKey } from '../utils/idempotency';
import { fetchOrderUnreadCounts } from '../queries/orderChatApi';
import {
  enqueueOrderStatusOfflineAction,
  loadOrderStatusOfflineQueue,
  removeOrderStatusOfflineAction
} from '../utils/orderStatusOfflineQueue';

const STATUS_LABELS = {
  pending_payment: 'Paiement en attente',
  paid: 'Payée',
  ready_for_pickup: 'Prête au retrait',
  picked_up_confirmed: 'Retrait confirmé',
  ready_for_delivery: 'Prête à livrer',
  out_for_delivery: 'En cours de livraison',
  delivery_proof_submitted: 'Preuve soumise',
  confirmed_by_client: 'Confirmée client',
  pending: 'En attente',
  pending_installment: 'Validation vente',
  installment_active: 'Tranche active',
  overdue_installment: 'Retard tranche',
  confirmed: 'Commande confirmée',
  delivering: 'En cours de livraison',
  delivered: 'Commande terminée',
  completed: 'Paiement terminé',
  cancelled: 'Commande annulée'
};

const STATUS_STYLES = {
  pending: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' },
  ready_for_pickup: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' },
  picked_up_confirmed: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' },
  pending_installment: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' },
  installment_active: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' },
  overdue_installment: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' },
  confirmed: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' },
  delivering: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' },
  delivered: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' },
  completed: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' },
  cancelled: { header: 'bg-neutral-700', card: 'bg-white border-neutral-200 text-neutral-800 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-100' }
};

const STATUS_ICONS = {
  pending_payment: ClockIcon,
  paid: CreditCardIcon,
  ready_for_pickup: CubeIcon,
  picked_up_confirmed: CheckCircleIcon,
  ready_for_delivery: CubeIcon,
  out_for_delivery: TruckIcon,
  delivery_proof_submitted: ClipboardDocumentListIcon,
  confirmed_by_client: CheckCircleIcon,
  pending: ClockIcon,
  pending_installment: ClockIcon,
  installment_active: CreditCardIcon,
  overdue_installment: ExclamationCircleIcon,
  confirmed: CubeIcon,
  delivering: TruckIcon,
  delivered: CheckCircleIcon,
  completed: CheckCircleIcon,
  cancelled: XMarkIcon
};

const INSTALLMENT_SALE_STATUS_LABELS = {
  confirmed: 'Confirmée',
  delivering: 'En cours de livraison',
  delivered: 'Livrée',
  cancelled: 'Annulée'
};

const SELLER_TAB_ICONS = {
  all: ClipboardDocumentListIcon,
  new: SparklesIcon,
  prepare: CubeIcon,
  handoff: TruckIcon,
  pickup: BuildingStorefrontIcon,
  proof: ShieldCheckIcon,
  payment: CreditCardIcon,
  installments: ReceiptPercentIcon,
  late: ExclamationCircleIcon,
  completed: CheckCircleIcon,
  cancelled: XMarkIcon,
  problems: ExclamationCircleIcon
};

const STATUS_TABS = ORDER_FILTER_GROUPS.seller.map((tab) => ({
  ...tab,
  icon: SELLER_TAB_ICONS[tab.key] || ClipboardDocumentListIcon
}));

const PAGE_SIZE = 6;
const TERMINAL_ORDER_STATUSES = new Set([
  'delivered',
  'picked_up_confirmed',
  'confirmed_by_client',
  'completed',
  'cancelled'
]);
const ACTIVE_LIVE_STATUSES = new Set([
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

const SELLER_OFFLINE_QUEUEABLE_STATUSES = new Set([
  'confirmed',
  'ready_for_delivery',
  'ready_for_pickup',
  'delivering',
  'out_for_delivery'
]);

const normalizeStatusFilter = (value) => {
  if (!value) return 'all';
  const safe = String(value).trim();
  if (isOrderGroupKey('seller', safe)) return safe;
  return Object.prototype.hasOwnProperty.call(STATUS_LABELS, safe) ? safe : 'all';
};

const orderMatchesSellerFilter = (order, filterKey) => {
  if (!filterKey || filterKey === 'all') return true;
  if (filterKey === 'pawapay') return String(order?.paymentSource || '') === 'pawapay';
  if (isOrderGroupKey('seller', filterKey)) {
    return getOrderGroupStatuses('seller', filterKey).includes(String(order?.status || '').trim().toLowerCase());
  }
  return String(order?.status || '').trim() === String(filterKey).trim();
};

const ORDER_FLOW = [
  {
    id: 'pending',
    label: 'Commande en attente',
    description: 'La commande est enregistrée et en attente de confirmation.',
    icon: ClockIcon,
    color: 'gray'
  },
  {
    id: 'confirmed',
    label: 'Commande confirmée',
    description: 'La commande est confirmée et prête pour la préparation.',
    icon: CubeIcon,
    color: 'amber'
  },
  {
    id: 'ready_for_delivery',
    label: 'Prête à livrer',
    description: 'La commande est prête. Le vendeur peut démarrer la livraison.',
    icon: CubeIcon,
    color: 'amber'
  },
  {
    id: 'delivering',
    label: 'En cours de livraison',
    description: 'Le colis est pris en charge par le livreur.',
    icon: TruckIcon,
    color: 'blue'
  },
  {
    id: 'delivery_proof_submitted',
    label: 'Preuve soumise',
    description: 'Preuve de livraison envoyée au client.',
    icon: ClipboardDocumentListIcon,
    color: 'indigo'
  },
  {
    id: 'completed',
    label: 'Commande terminée',
    description: 'La commande est livrée et clôturée avec succès.',
    icon: CheckCircleIcon,
    color: 'emerald'
  },
  {
    id: 'cancelled',
    label: 'Commande annulée',
    description: 'Cette commande a été annulée et ne sera pas livrée.',
    icon: XMarkIcon,
    color: 'red'
  }
];

const formatOrderTimestamp = (value) =>
  value
    ? new Date(value).toLocaleString('fr-FR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    : null;

const formatCurrency = (value) => formatPriceWithStoredSettings(value);

const getFullPaymentBadgeStatus = (order) => {
  if (!order || order.paymentType === 'installment') return 'pending_payment';

  const rawStatus = String(order.status || '').toLowerCase();
  const paidAmount = Number(order.paidAmount || 0);

  if (rawStatus === 'cancelled') {
    return paidAmount > 0 ? 'paid' : 'pending_payment';
  }

  const paidStatuses = new Set([
    'paid',
    'ready_for_pickup',
    'picked_up_confirmed',
    'ready_for_delivery',
    'out_for_delivery',
    'delivery_proof_submitted',
    'confirmed_by_client',
    'confirmed',
    'delivering',
    'delivered',
    'completed'
  ]);

  return paidStatuses.has(rawStatus) ? 'paid' : 'pending_payment';
};

const getPickupCardStatus = (order) => {
  if (!order || order.paymentType === 'installment' || !resolvePickupOrder(order)) return null;
  const rawStatus = String(order.status || '').toLowerCase();
  if (rawStatus === 'cancelled') return 'cancelled';
  if (rawStatus === 'ready_for_pickup') return 'ready_for_pickup';
  if (['picked_up_confirmed', 'completed', 'confirmed_by_client', 'delivered'].includes(rawStatus)) {
    return 'picked_up_confirmed';
  }
  const hasSubmittedPayment = Boolean(
    Number(order.paidAmount || 0) > 0 ||
      String(order.paymentTransactionCode || '').trim() ||
      String(order.paymentName || '').trim()
  );
  return hasSubmittedPayment ? 'paid' : 'pending_payment';
};

const isInstallmentFullyPaid = (order) => {
  if (String(order?.paymentType || '') !== 'installment') return false;
  const schedule = Array.isArray(order?.installmentPlan?.schedule) ? order.installmentPlan.schedule : [];
  if (!schedule.length) return false;
  return schedule.every((entry) => ['paid', 'waived'].includes(String(entry?.status || '')));
};

const getSellerTimelineStatus = (order) => {
  const rawStatus = String(order?.status || '').toLowerCase();
  if (rawStatus === 'cancelled') return 'cancelled';

  const platformAutoConfirmed =
    (Boolean(order?.platformDeliveryRequestId) ||
      String(order?.platformDeliveryMode || '').toUpperCase() === 'PLATFORM_DELIVERY') &&
    String(order?.platformDeliveryStatus || '').toUpperCase() === 'DELIVERED';

  if (String(order?.paymentType || '') === 'installment') {
    const saleStatus = String(order?.installmentSaleStatus || '').toLowerCase();
    if (saleStatus === 'delivering') return 'out_for_delivery';
    if (saleStatus === 'delivered') return 'completed';
    return rawStatus || 'pending_installment';
  }

  if (resolvePickupOrder(order) && rawStatus === 'confirmed') {
    const hasSubmittedPayment = Boolean(
      Number(order?.paidAmount || 0) > 0 ||
        String(order?.paymentTransactionCode || '').trim() ||
        String(order?.paymentName || '').trim()
    );
    return hasSubmittedPayment ? 'paid' : 'pending_payment';
  }

  if (rawStatus === 'delivered' && String(order?.deliveryStatus || '').toLowerCase() === 'submitted' && !platformAutoConfirmed) {
    return 'delivery_proof_submitted';
  }

  if (rawStatus === 'delivering') return 'out_for_delivery';
  if (rawStatus === 'delivered' || rawStatus === 'picked_up_confirmed') return 'completed';
  return rawStatus || 'pending';
};

const dedupeOrders = (items = []) => {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter((entry) => {
    const id = String(entry?._id || '').trim();
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

const applyRealtimeStatusPatch = (order, payload = {}) => {
  if (!order || typeof order !== 'object') return order;
  if (String(order._id || '') !== String(payload.orderId || '')) return order;
  const next = { ...order };
  const assignIfPresent = (key) => {
    if (Object.prototype.hasOwnProperty.call(payload, key)) {
      next[key] = payload[key];
    }
  };
  assignIfPresent('status');
  assignIfPresent('installmentSaleStatus');
  assignIfPresent('platformDeliveryStatus');
  assignIfPresent('platformDeliveryRequestId');
  assignIfPresent('deliveryStatus');
  assignIfPresent('currentStage');
  assignIfPresent('outForDeliveryAt');
  assignIfPresent('shippedAt');
  assignIfPresent('deliverySubmittedAt');
  assignIfPresent('deliveryDate');
  assignIfPresent('deliveredAt');
  assignIfPresent('clientDeliveryConfirmedAt');
  assignIfPresent('updatedAt');
  return next;
};

const patchOrdersListPayload = (payload, nextOrder) => {
  if (!nextOrder?._id) return payload;
  if (Array.isArray(payload)) {
    return payload.map((entry) =>
      String(entry?._id || '') === String(nextOrder._id) ? nextOrder : entry
    );
  }
  if (payload && Array.isArray(payload.items)) {
    return {
      ...payload,
      items: payload.items.map((entry) =>
        String(entry?._id || '') === String(nextOrder._id) ? nextOrder : entry
      )
    };
  }
  if (payload && Array.isArray(payload.pages)) {
    return {
      ...payload,
      pages: payload.pages.map((page) =>
        page && Array.isArray(page.items)
          ? {
              ...page,
              items: page.items.map((entry) =>
                String(entry?._id || '') === String(nextOrder._id) ? nextOrder : entry
              )
            }
          : page
      )
    };
  }
  return payload;
};

const OrderProgress = ({ status }) => {
  const { t } = useAppSettings();
  const currentIndexRaw = ORDER_FLOW.findIndex((step) => step.id === status);
  const currentIndex = currentIndexRaw >= 0 ? currentIndexRaw : 0;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4">
      <div className="flex items-center gap-2 mb-4">
        <div className="p-2 rounded-lg bg-neutral-900">
          <ArrowTrendingUpIcon className="w-4 h-4 text-white" />
        </div>
        <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wide">{t('orders.tracking', 'Suivi de commande')}</h3>
      </div>
      <div className="relative">
        {/* Progress Line */}
        <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-gray-200">
          <div
            className="absolute top-0 left-0 w-full bg-neutral-900 transition-all duration-500"
            style={{ height: `${(currentIndex / (ORDER_FLOW.length - 1)) * 100}%` }}
          />
        </div>
        
        <div className="space-y-6 relative">
          {ORDER_FLOW.map((step, index) => {
            const Icon = step.icon;
            const reached = currentIndex >= index;
            const isCurrent = currentIndex === index;
            const colorClasses = {
              gray: 'bg-gray-600',
              amber: 'bg-neutral-700',
              blue: 'bg-neutral-700',
              emerald: 'bg-neutral-700',
              red: 'bg-neutral-700'
            };
            const stepColor = colorClasses[step.color] || colorClasses.gray;

            return (
              <div key={step.id} className="flex items-start gap-4 relative">
                <div
                  className={`relative z-10 flex-shrink-0 w-8 h-8 rounded-full border-2 flex items-center justify-center transition-all duration-300 ${
                    reached
                      ? `${stepColor} border-transparent text-white shadow-sm scale-110`
                      : 'border-gray-300 text-gray-400 bg-white'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {isCurrent && (
                    <div className={`absolute inset-0 rounded-full ${stepColor} animate-ping opacity-75`} />
                  )}
                </div>
                <div className="flex-1 pt-1">
                  <div className="flex items-center gap-2 mb-1">
                    <p className={`text-sm font-bold ${reached ? 'text-gray-900' : 'text-gray-500'}`}>
                      {step.label}
                    </p>
                    {isCurrent && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${stepColor} text-white`}>
                        En cours
                      </span>
                    )}
                    {!isCurrent && reached && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-neutral-100 text-neutral-700">
                        Terminé
                      </span>
                    )}
                  </div>
                  <p className={`text-xs ${reached ? 'text-gray-600' : 'text-gray-400'}`}>
                    {step.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// Compact order summary card - links to seller order detail page
const MotionLink = motion.create(Link);

const SellerOrderSummaryCard = ({ order, assistantShop, index = 0, unreadCount = 0 }) => {
  const { t } = useAppSettings();
  const { user } = useContext(AuthContext);
  const reduceMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const [deliveryCodeVisible, setDeliveryCodeVisible] = useState(false);
  const orderItems = getOrderItems(order);
  const totalAmount = getOrderTotal(order);
  const uiState = getOrderUiState(order, 'seller');
  const isInstallmentOrder = order.paymentType === 'installment';
  const installmentPlan = isInstallmentOrder ? order.installmentPlan || {} : null;
  const installmentTotal = Number(installmentPlan?.totalAmount ?? totalAmount);
  const installmentPaid = Number(installmentPlan?.amountPaid || 0);
  const installmentSaleStatus =
    isInstallmentOrder && ['installment_paid', 'completed'].includes(order.status)
      ? order.installmentSaleStatus || 'confirmed'
      : order.installmentSaleStatus || '';
  const pickupCardStatus = getPickupCardStatus(order);
  const installmentFulfilmentBadge =
    isInstallmentOrder && ['installment_paid', 'completed'].includes(order.status)
      ? resolvePickupOrder(order)
        ? ['delivered', 'picked_up_confirmed'].includes(installmentSaleStatus)
          ? 'picked_up_confirmed'
          : installmentSaleStatus === 'ready_for_pickup'
            ? 'ready_for_pickup'
            : 'confirmed'
        : installmentSaleStatus || 'confirmed'
      : null;
  const statusBadgeKey = installmentFulfilmentBadge || pickupCardStatus || order.status;
  const firstItem = orderItems[0];
  const productTitle = firstItem?.snapshot?.title || t('orders.product', 'Produit');
  const itemCount = getOrderItemCount(order);
  const customerName = order.customer?.name || t('orders.customer', 'Client');
  const isOwnOrder = assistantShop?._id && order.customer?._id &&
    String(order.customer._id) === String(user?._id || user?.id);
  const compactActionLabel = resolvePickupOrder(order) && statusBadgeKey === 'ready_for_pickup' ? 'Voir le retrait' : /confirm/i.test(uiState.primaryAction.label)
    ? 'Confirmer'
    : /expédi|livr/i.test(uiState.primaryAction.label)
      ? 'Expédier'
      : uiState.primaryAction.label;

  return (
    <motion.article
      {...riseIn(reduceMotion, Math.min(index, 6) * 0.06)}
      className={`group block overflow-hidden rounded-[24px] bg-white transition duration-200 dark:bg-neutral-950 ${expanded ? 'border-[1.5px] border-[#e85d00]/40 shadow-[0_14px_36px_rgba(35,31,27,0.1)]' : 'border border-[#e7dfd5] shadow-[0_8px_28px_rgba(35,31,27,0.06)] hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(35,31,27,0.1)]'}`}
    >
      <button type="button" onClick={() => setExpanded((value) => !value)} className={`flex w-full items-start justify-between gap-3 px-3.5 pt-3.5 text-left sm:px-4 sm:pt-4 ${expanded ? 'pb-3.5' : ''}`} aria-expanded={expanded}>
        <div className="min-w-0">
          <p className="truncate text-[10px] font-black uppercase tracking-[0.12em] text-[#a49c8f]">
            {t('orders.order', 'Commande')} #{String(order._id || '').slice(-6)} · {order.createdAt ? new Date(order.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : ''}
          </p>
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[13px] font-black text-gray-950 dark:text-white">{customerName}</span>
            {isOwnOrder && (
              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                Ma commande
              </span>
            )}
          </div>
        </div>
        <StatusBadge status={statusBadgeKey} />
      </button>
      <EscrowStatusCard order={order} role="seller" compact />
      <div className={`flex items-center gap-3 px-3.5 ${expanded ? 'border-t border-[#f5f2ee] py-3.5' : 'py-3.5'} sm:px-4`}>
        {firstItem?.snapshot?.image ? (
          <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-2xl bg-gray-100">
            <img
              src={firstItem.snapshot.image}
              alt={productTitle}
              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
              loading="lazy"
              decoding="async"
            />
          </div>
        ) : (
          <div className="flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-2xl bg-gray-100">
            <CubeIcon className="h-5 w-5 text-[#e85d00]" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[13px] font-black leading-5 text-gray-950 dark:text-white">{productTitle} × {firstItem?.quantity ?? 1}</p>
          {itemCount > 1 && <p className="text-xs text-gray-500 mt-0.5">+{itemCount - 1} autre{itemCount > 2 ? 's' : ''}</p>}
          {expanded && isInstallmentOrder ? <p className="mt-0.5 truncate text-[11px] text-[#8a8378]">Acompte {formatCurrency(installmentPaid)} versé · reste {formatCurrency(Math.max(0, installmentTotal - installmentPaid))}</p> : null}
          {!expanded ? <p className="mt-1 text-base font-black tracking-tight text-neutral-950 dark:text-white">{formatCurrency(totalAmount)}</p> : null}
          <SelectedAttributesList
            selectedAttributes={firstItem?.selectedAttributes}
            compact
            className="mt-2"
          />
        </div>
        {expanded ? <span className="shrink-0 text-[15px] font-black text-neutral-950 dark:text-white">{formatCurrency(totalAmount)}</span> : (
          null
        )}
      </div>
      {!expanded && (
        <div className="mx-3.5 mb-2 flex items-center justify-between gap-2 border-t border-[#f1eeea] pt-2 dark:border-neutral-800">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[#77716b] dark:text-neutral-400">
            {resolvePickupOrder(order) ? <BuildingStorefrontIcon className="h-4 w-4 shrink-0" /> : <TruckIcon className="h-4 w-4 shrink-0" />}
            {resolvePickupOrder(order) ? 'Retrait boutique' : 'Livraison'}
          </span>
          <Link to={`/seller/orders/detail/${order._id}`} className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-[#e85d00] px-3 text-xs font-black text-white">{compactActionLabel}</Link>
        </div>
      )}
      {!expanded ? (
        <OrderMiniRail
          label={uiState.nextStep}
          progress={uiState.progress}
          urgent={uiState.isUrgent}
          stops={isInstallmentOrder ? 4 : 5}
          className="mx-3.5 mb-3.5 rounded-2xl bg-[#faf7f3] px-3 py-2.5 sm:mx-4"
        />
      ) : null}
      {expanded ? (
        <div className="space-y-3 px-3.5 pb-3.5 sm:px-4">
          <div className="flex items-center gap-3 rounded-xl bg-[#faf8f5] p-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#fff0e4] text-sm font-black text-[#e85d00]">{String(customerName).charAt(0).toUpperCase()}</span>
            <span className="min-w-0 flex-1"><strong className="block truncate text-[13px] text-[#231f1b]">{customerName}</strong><span className="block truncate text-[11px] text-[#8a8378]">{order.customer?.address || order.deliveryAddress?.address || order.deliveryAddress?.street || t('orders.customerAddress', 'Adresse client')}</span></span>
            {order.customer?.phone ? <a href={`tel:${order.customer.phone}`} onClick={(event) => event.stopPropagation()} className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#e2dcd2] text-[#44403a]" aria-label={t('orders.callCustomer', 'Appeler le client')}><PhoneIcon className="h-4 w-4" /></a> : null}
            <Link to={`/orders/messages?orderId=${order._id}`} className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#e2dcd2] text-[#44403a]" aria-label={t('orders.messageCustomer', 'Écrire au client')}><ChatBubbleLeftIcon className="h-4 w-4" />{unreadCount > 0 ? <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#e85d00] px-1 text-[9px] font-black text-white">{unreadCount > 9 ? '9+' : unreadCount}</span> : null}</Link>
          </div>
          {order.deliveryCode ? (
            <button type="button" onClick={() => setDeliveryCodeVisible((value) => !value)} className="flex min-h-11 w-full items-center justify-between rounded-xl border border-dashed border-[#d8d2c9] px-3 text-left">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-[#44403a]"><ShieldCheckIcon className="h-4 w-4 text-[#8a8378]" />{t('orders.deliveryCode', 'Code de livraison')}</span>
              <span className="inline-flex items-center gap-2 text-xs font-black text-[#e85d00]"><span className="font-mono text-sm tracking-[0.15em] text-[#a49c8f]">{deliveryCodeVisible ? order.deliveryCode : '••••'}</span>{deliveryCodeVisible ? t('common.hide', 'Masquer') : t('common.show', 'Afficher')}</span>
            </button>
          ) : null}
          <OrderMiniRail label={uiState.nextStep} progress={uiState.progress} urgent={uiState.isUrgent} stops={isInstallmentOrder ? 4 : 5} className="rounded-2xl bg-[#faf7f3] px-3 py-2.5" />
          <div className="flex gap-2">
            <Link to={`/seller/orders/detail/${order._id}`} className="flex min-h-12 flex-1 items-center justify-center rounded-xl bg-neutral-950 px-4 text-sm font-black text-white">{uiState.primaryAction.label}</Link>
            <button type="button" onClick={() => setExpanded(false)} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#e2dcd2] text-[#44403a]" aria-label={t('common.close', 'Fermer')}><ChevronUpIcon className="h-5 w-5" /></button>
          </div>
          <Link to={`/seller/orders/detail/${order._id}?action=cancel`} className="block min-h-11 text-center text-xs font-bold leading-[44px] text-[#b91c1c]">{t('orders.cancelOrder', 'Annuler la commande')}</Link>
        </div>
      ) : null}
    </motion.article>
  );
};

// Mobile Order Tracking Card for Sellers - App-style tracking UI
const SellerMobileOrderCard = ({
  order,
  onStatusUpdate,
  onOpenCancelModal,
  statusUpdatingId,
  statusUpdateError,
  statusUpdateUiPhase = 'idle',
  orderUnreadCounts,
  externalLinkProps
}) => {
  const { t } = useAppSettings();
  const orderItems = Array.isArray(order.items) ? order.items : [];
  const itemCount = orderItems.reduce((sum, item) => sum + (item.quantity || 1), 0);
  const computedTotal = orderItems.reduce((sum, item) => sum + Number(item.snapshot?.price || 0) * Number(item.quantity || 1), 0);
  const totalAmount = Number(order.totalAmount ?? computedTotal);
  const paidAmount = Number(order.paidAmount || 0);
  const remainingAmount = Number(order.remainingAmount ?? Math.max(0, totalAmount - paidAmount));
  const isPickupOrder = resolvePickupOrder(order);
  const isInstallmentOrder = String(order?.paymentType || '') === 'installment';
  const installmentSaleStatus = String(order?.installmentSaleStatus || 'confirmed');
  const installmentFullyPaid = isInstallmentFullyPaid(order);
  const pickupCardStatus = getPickupCardStatus(order);
  const statusLabelKey = pickupCardStatus || order.status;
  const pickupShopAddress = isPickupOrder ? getPickupShopAddress(order) : null;
  const normalizedStatus = (() => {
    const value = String(order.status || '').toLowerCase();
    if (value === 'cancelled') return 'cancelled';
    if (['picked_up_confirmed', 'delivered', 'delivery_proof_submitted', 'confirmed_by_client', 'completed'].includes(value)) return 'delivered';
    if (['ready_for_pickup', 'delivering', 'out_for_delivery'].includes(value)) return 'delivering';
    if (value === 'ready_for_delivery') return 'ready_for_delivery';
    if (value === 'confirmed') return 'confirmed';
    return 'pending';
  })();

  // Progress percentage based on status
  const progressMap = { pending: 20, confirmed: 40, ready_for_delivery: 55, delivering: 75, delivered: 100, cancelled: 0 };
  const progress = progressMap[normalizedStatus] || 0;

  // Status colors
  const statusColors = {
    pending: { bg: 'bg-neutral-500 dark:bg-neutral-300', light: 'bg-neutral-100 dark:bg-neutral-800', text: 'text-neutral-700 dark:text-neutral-200', border: 'border-neutral-200 dark:border-neutral-700' },
    confirmed: { bg: 'bg-neutral-600 dark:bg-neutral-300', light: 'bg-neutral-100 dark:bg-neutral-800', text: 'text-neutral-800 dark:text-neutral-100', border: 'border-neutral-200 dark:border-neutral-700' },
    ready_for_delivery: { bg: 'bg-neutral-700 dark:bg-neutral-200', light: 'bg-neutral-100 dark:bg-neutral-800', text: 'text-neutral-800 dark:text-neutral-100', border: 'border-neutral-200 dark:border-neutral-700' },
    delivering: { bg: 'bg-neutral-700 dark:bg-neutral-200', light: 'bg-neutral-100 dark:bg-neutral-800', text: 'text-neutral-800 dark:text-neutral-100', border: 'border-neutral-200 dark:border-neutral-700' },
    delivered: { bg: 'bg-neutral-800 dark:bg-neutral-200', light: 'bg-neutral-100 dark:bg-neutral-800', text: 'text-neutral-900 dark:text-neutral-100', border: 'border-neutral-200 dark:border-neutral-700' },
    cancelled: { bg: 'bg-red-500', light: 'bg-red-50', text: 'text-red-700', border: 'border-red-200' }
  };
  const colors = statusColors[normalizedStatus] || statusColors.pending;

  // Timeline steps with timestamps
  const timelineSteps = [
    { id: 'pending', label: 'Passée', icon: ClipboardDocumentListIcon, time: order.createdAt },
    { id: 'confirmed', label: 'Confirmée', icon: CubeIcon, time: order.confirmedAt },
    { id: 'ready_for_delivery', label: 'Prête à livrer', icon: CubeIcon, time: order.readyForPickupAt },
    {
      id: 'delivering',
      label: isPickupOrder ? 'Prête au retrait' : 'Expédiée',
      icon: isPickupOrder ? BuildingStorefrontIcon : TruckIcon,
      time: isPickupOrder
        ? order.readyForPickupAt || order.shippedAt || order.updatedAt
        : order.outForDeliveryAt || order.shippedAt
    },
    {
      id: 'delivered',
      label: isPickupOrder ? 'Retirée' : 'Livrée',
      icon: CheckCircleIcon,
      time: order.completedAt || order.clientDeliveryConfirmedAt || order.deliveredAt
    }
  ];

  const statusIndex = ['pending', 'confirmed', 'ready_for_delivery', 'delivering', 'delivered'].indexOf(normalizedStatus);
  const isCancelled = order.status === 'cancelled';
  const canUpdateStatus =
    !isCancelled &&
    !['delivered', 'picked_up_confirmed'].includes(String(order.status || '').toLowerCase()) &&
    !order.cancellationWindow?.isActive &&
    (!isInstallmentOrder || installmentFullyPaid);

  const formatTime = (date) => {
    if (!date) return null;
    return new Date(date).toLocaleString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  };

  const formatDate = (date) => {
    if (!date) return null;
    return new Date(date).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm overflow-hidden border border-gray-100">
      {/* Header with Progress Circle */}
      <div className="px-4 py-4 border-b border-gray-100">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* Circular Progress */}
            <div className="relative w-14 h-14">
              <svg className="w-14 h-14 transform -rotate-90">
                <circle cx="28" cy="28" r="24" stroke="#e5e7eb" strokeWidth="4" fill="none" />
                <circle
                  cx="28" cy="28" r="24"
                  stroke={isCancelled ? '#ef4444' : '#0a0a0a'}
                  strokeWidth="4"
                  fill="none"
                  strokeLinecap="round"
                  strokeDasharray={`${(progress / 100) * 150.8} 150.8`}
                  className="transition-all duration-500"
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-sm font-bold text-gray-900">{progress}%</span>
              </div>
            </div>
            <div>
              <p className="text-xs text-gray-500 font-medium">{t('orders.order', 'Commande')}</p>
              <h3 className="text-lg font-bold text-gray-900">#{order._id.slice(-6)}</h3>
              <p className="text-xs text-gray-500">{itemCount} article{itemCount > 1 ? 's' : ''} • {formatCurrency(totalAmount)}</p>
              {Number(order.deliveryFeeTotal ?? 0) > 0 && (
                <p className="text-[11px] text-gray-500 mt-0.5">{t('orders.deliveryFee', 'Frais de livraison')}: {formatCurrency(order.deliveryFeeTotal)}</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Status Card */}
      <div className={`mx-4 mt-4 p-4 rounded-2xl ${colors.light} ${colors.border} border`}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            {isCancelled ? (
              <XMarkIcon className={`w-5 h-5 ${colors.text}`} />
            ) : (
              <div className={`w-2 h-2 rounded-full ${colors.bg} animate-pulse`} />
            )}
            <span className={`font-semibold ${colors.text}`}>
              {STATUS_LABELS[statusLabelKey] || statusLabelKey}
            </span>
          </div>
          {order.deliveryGuy && (
            <div className="flex items-center gap-1 text-xs text-gray-600">
              <div className="h-5 w-5 overflow-hidden rounded-full bg-gray-200">
                {resolveDeliveryGuyProfileImage(order.deliveryGuy) ? (
                  <img
                    src={resolveDeliveryGuyProfileImage(order.deliveryGuy)}
                    alt={order.deliveryGuy.name || 'Livreur'}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[9px] font-semibold text-gray-600">
                    {String(order.deliveryGuy.name || 'L').charAt(0).toUpperCase()}
                  </div>
                )}
              </div>
              <TruckIcon className="h-3.5 w-3.5" />
              <span>{order.deliveryGuy.name}</span>
            </div>
          )}
        </div>

        {/* Progress Dots */}
        {!isCancelled && (
          <div className="flex items-center gap-2">
            {[0, 1, 2, 3, 4].map((step) => (
              <div
                key={step}
                className={`flex-1 h-1.5 rounded-full transition-all duration-300 ${
                  step <= statusIndex ? colors.bg : 'bg-gray-200'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Delivery Code - Prominent display */}
      {false && order.deliveryCode && order.status !== 'cancelled' && (
        <div className="mx-4 mt-3 p-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border-2 border-neutral-200 dark:border-neutral-700">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-neutral-800 uppercase tracking-wide">{t('orders.deliveryCode', 'Code de livraison')}</p>
              <p className="text-3xl font-black text-neutral-900 tracking-widest font-mono mt-1">
                {order.deliveryCode}
              </p>
            </div>
            <ShieldCheckIcon className="w-10 h-10 text-neutral-500" />
          </div>
        </div>
      )}

      {/* Customer InformationCircleIcon */}
      <div className="mx-4 mt-3 p-4 rounded-2xl bg-gray-50">
        <div className="flex items-center gap-2 mb-2">
          <UserIcon className="w-4 h-4 text-gray-500" />
          <span className="text-xs font-bold text-gray-500 uppercase tracking-wide">{t('orders.customer', 'Client')}</span>
        </div>
        <p className="text-sm font-semibold text-gray-900">{order.customer?.name || t('orders.customer', 'Client')}</p>
        {order.customer?.phone && (
          <a href={`tel:${order.customer.phone}`} className="flex items-center gap-1 text-xs text-neutral-800 mt-1">
            <PhoneIcon className="w-3 h-3" />
            <span>{order.customer.phone}</span>
          </a>
        )}
        <div className="mt-2 pt-2 border-t border-gray-200">
          <div className="flex items-center gap-1 text-xs text-gray-500">
            <MapPinIcon className="w-3 h-3" />
            <span>{isPickupOrder ? (pickupShopAddress?.addressLine || 'Adresse boutique non renseignée') : (order.deliveryAddress || 'Adresse non renseignée')}</span>
          </div>
          <p className="text-xs text-gray-400 ml-4">{isPickupOrder ? (pickupShopAddress?.cityLine || '') : (order.deliveryCity || '')}</p>
        </div>
      </div>

      {/* Timeline */}
      {!isCancelled && (
        <div className="px-4 py-4">
          <div className="flex items-center gap-2 mb-4">
            <ClockIcon className="w-4 h-4 text-gray-400" />
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wide">{t('orders.tracking', 'Suivi')}</span>
          </div>
          <AnimatedOrderTimeline
            status={getSellerTimelineStatus(order)}
            paymentType={order.paymentType}
            deliveryMode={order.deliveryMode}
            className="border-gray-100 shadow-none"
          />
        </div>
      )}

      {/* Cancelled Status */}
      {isCancelled && (
        <div className="mx-4 my-4 p-4 rounded-2xl bg-red-50 border border-red-200">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-full bg-red-100">
              <ExclamationCircleIcon className="w-5 h-5 text-red-600" />
            </div>
            <div>
              <p className="font-semibold text-red-800">{t('orders.cancelledOrder', 'Commande annulée')}</p>
              {order.cancellationReason && (
                <p className="text-sm text-red-600 mt-1">{order.cancellationReason}</p>
              )}
              {order.cancelledAt && (
                <p className="text-xs text-red-500 mt-1">
                  {formatOrderTimestamp(order.cancelledAt)}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cancellation Window Warning */}
      {order.cancellationWindow?.isActive && order.status !== 'cancelled' && (
        <div className="mx-4 mt-3 p-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700">
          <CancellationTimer
            deadline={order.cancellationWindow.deadline}
            remainingMs={order.cancellationWindow.remainingMs}
            isActive={order.cancellationWindow.isActive}
          />
          <p className="text-xs text-neutral-700 mt-2">
            ⏱️ {t('orders.cancelWindowActive', "Délai d'annulation client actif. Modifications temporairement désactivées.")}
          </p>
        </div>
      )}

      {/* Products Preview - Collapsible */}
      <div className="px-4 pb-4">
        <details className="group">
          <summary className="flex items-center justify-between cursor-pointer list-none py-3 px-4 rounded-xl bg-gray-50 hover:bg-gray-100 transition-colors">
            <div className="flex items-center gap-3">
              <CubeIcon className="w-4 h-4 text-gray-500" />
              <span className="text-sm font-semibold text-gray-700">{t('orders.articles', 'Articles')} ({itemCount})</span>
            </div>
            <ChevronDownIcon className="w-4 h-4 text-gray-400 group-open:rotate-180 transition-transform" />
          </summary>
          <div className="mt-3 space-y-2">
            {orderItems.slice(0, 3).map((item, index) => (
              <div key={index} className="flex items-center gap-3 p-3 rounded-xl bg-gray-50">
                {item.snapshot?.image || item.product?.images?.[0] ? (
                  <img
                    src={item.snapshot?.image || item.product?.images?.[0]}
                    alt={item.snapshot?.title || t('orders.product', 'Produit')}
                    className="w-12 h-12 rounded-lg object-cover"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-lg bg-neutral-100 flex items-center justify-center">
                    <CubeIcon className="w-5 h-5 text-neutral-700" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{item.snapshot?.title || t('orders.product', 'Produit')}</p>
                  <p className="text-xs text-gray-500">{t('orders.qty', 'Qté')}: {item.quantity || 1} • {formatCurrency(item.snapshot?.price || 0)}</p>
                  <SelectedAttributesList
                    selectedAttributes={item.selectedAttributes}
                    compact
                    className="mt-1"
                  />
                </div>
              </div>
            ))}
            {orderItems.length > 3 && (
              <p className="text-xs text-gray-500 text-center py-2">+{orderItems.length - 3} autre(s) article(s)</p>
            )}
          </div>
        </details>
      </div>

      {/* Payment Summary */}
      <div className="mx-4 mb-4 p-4 rounded-xl bg-gray-50">
        {Number(order.deliveryFeeTotal ?? 0) > 0 && (
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-gray-600">{t('orders.deliveryFee', 'Frais de livraison')}</span>
            <span className="text-sm font-medium text-gray-900">{formatCurrency(order.deliveryFeeTotal)}</span>
          </div>
        )}
        <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-gray-600">{t('orders.total', 'Total')}</span>
          <span className="text-lg font-bold text-gray-900">{formatCurrency(totalAmount)}</span>
        </div>
        {paidAmount > 0 && (
          <>
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">{t('orders.depositPaid', 'Acompte versé')}</span>
              <span className="font-medium text-neutral-600">{formatCurrency(paidAmount)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">{t('orders.remaining', 'Reste à payer')}</span>
              <span className="font-medium text-neutral-600">{formatCurrency(remainingAmount)}</span>
            </div>
          </>
        )}
      </div>

      {/* Status Update Actions */}
      {canUpdateStatus && (
        <div className="px-4 pb-4">
          <div className="flex items-center gap-2 mb-3">
            <ShieldCheckIcon className="w-4 h-4 text-gray-400" />
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wide">{t('orders.actions', 'Actions')}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {isInstallmentOrder ? (
              <>
                <button
                  type="button"
                  onClick={() => onStatusUpdate(order._id, 'delivering')}
                  disabled={
                    !installmentFullyPaid ||
                    installmentSaleStatus !== 'confirmed' ||
                    statusUpdatingId === order._id
                  }
                  className="flex items-center justify-center gap-2 py-3 rounded-xl bg-neutral-900 text-white font-semibold text-sm hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                >
                  <TruckIcon className="w-4 h-4" />
                  En livraison
                </button>
                <button
                  type="button"
                  onClick={() => onStatusUpdate(order._id, 'delivered')}
                  disabled={
                    !installmentFullyPaid ||
                    installmentSaleStatus !== 'delivering' ||
                    statusUpdatingId === order._id
                  }
                  className="flex items-center justify-center gap-2 py-3 rounded-xl bg-neutral-900 text-white font-semibold text-sm hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                >
                  <CheckCircleIcon className="w-4 h-4" />
                  {t('orders.delivered', 'Livrée')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onStatusUpdate(order._id, 'confirmed')}
                  disabled={!['pending', 'pending_payment', 'paid'].includes(String(order.status || '').toLowerCase()) || statusUpdatingId === order._id}
                  className="flex items-center justify-center gap-2 py-3 rounded-xl bg-neutral-900 text-white font-semibold text-sm hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                >
                  <CubeIcon className="w-4 h-4" />
                  {t('orders.confirm', 'Confirmer')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onStatusUpdate(
                      order._id,
                      isPickupOrder
                        ? 'ready_for_pickup'
                        : order.status === 'confirmed'
                          ? 'ready_for_delivery'
                          : order.status === 'ready_for_delivery'
                            ? 'delivering'
                            : 'delivering'
                    )
                  }
                  disabled={
                    (isPickupOrder
                      ? !['confirmed'].includes(String(order.status || '').toLowerCase())
                      : !['confirmed', 'ready_for_delivery'].includes(String(order.status || '').toLowerCase())) ||
                    statusUpdatingId === order._id
                  }
                  className="flex items-center justify-center gap-2 py-3 rounded-xl bg-neutral-900 text-white font-semibold text-sm hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                >
                  {isPickupOrder ? <CubeIcon className="w-4 h-4" /> : <TruckIcon className="w-4 h-4" />}
                  {isPickupOrder
                    ? 'Prête au retrait'
                    : order.status === 'confirmed'
                      ? 'Prêt à livrer'
                      : order.status === 'ready_for_delivery'
                        ? 'Expédier'
                        : 'Expédier'}
                </button>
                <Link
                  to={`/seller/order/detail/${order._id}`}
                  className="flex items-center justify-center gap-2 py-3 rounded-xl bg-[#e85d00] text-white font-semibold text-sm hover:bg-[#e55f00] transition-all"
                >
                  <CheckCircleIcon className="w-4 h-4" />
                  {t('orders.deliveryProof', 'Preuve livraison')}
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={() => onOpenCancelModal(order._id)}
              disabled={statusUpdatingId === order._id}
              className="flex items-center justify-center gap-2 py-3 rounded-xl bg-red-600 text-white font-semibold text-sm hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            >
              <XMarkIcon className="w-4 h-4" />
              {t('common.cancel', 'Annuler')}
            </button>
          </div>
          {statusUpdateError.id === order._id && (
            <p className={`mt-2 text-center text-xs ${statusUpdateError.tone === 'warning' ? 'text-amber-700' : 'text-red-600'}`}>
              {statusUpdateError.message}
            </p>
          )}
          {statusUpdatingId === order._id && statusUpdateUiPhase === 'slow' && statusUpdateError.id !== order._id && (
            <p className="mt-2 text-center text-xs text-amber-700">
              Action en cours de confirmation. Le statut sera synchronisé automatiquement.
            </p>
          )}
        </div>
      )}

      {/* Chat Button */}
      <div className="px-4 pb-4">
        <OrderChat
          order={order}
          buttonText={t('orders.contactBuyer', "Contacter l'acheteur")}
          unreadCount={orderUnreadCounts[order._id] || 0}
        />
      </div>
    </div>
  );
};

export default function SellerOrders() {
  const { user } = useContext(AuthContext);
  const { t } = useAppSettings();
  const { showToast } = useToast();
  const { shouldUseOfflineSnapshot } = useNetworkProfile();
  const queryClient = useQueryClient();
  const loadMoreRef = useRef(null);
  const externalLinkProps = useDesktopExternalLink();
  const isMobile = useIsMobile(768);
  const [assistantShop, setAssistantShop] = useState(null);
  const userScopeId = useMemo(() => String(user?._id || user?.id || '').trim(), [user?._id, user?.id]);
  const [orders, setOrders] = useState([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 });
  const [statusUpdatingId, setStatusUpdatingId] = useState('');
  const [statusUpdateError, setStatusUpdateError] = useState({ id: '', message: '', tone: 'error' });
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelOrderId, setCancelOrderId] = useState(null);
  const cancelOrder = useMemo(
    () => orders.find((entry) => String(entry?._id) === String(cancelOrderId || '')) || null,
    [orders, cancelOrderId]
  );
  const [cancelReason, setCancelReason] = useState('');
  const [queuedStatusActionCount, setQueuedStatusActionCount] = useState(0);
  const [statusQueueSyncing, setStatusQueueSyncing] = useState(false);
  const [stats, setStats] = useState({ total: 0, totalAmount: 0, byStatus: {}, byGroup: {} });
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsAvailable, setStatsAvailable] = useState(false);
  const [installmentAnalytics, setInstallmentAnalytics] = useState({
    totalInstallmentSales: 0,
    revenueInProgress: 0,
    collectedAmount: 0,
    riskExposure: 0,
    overdueOrders: 0,
    completedOrders: 0
  });
  const [installmentAnalyticsLoading, setInstallmentAnalyticsLoading] = useState(false);
  const [orderUnreadCounts, setOrderUnreadCounts] = useState({});
  const { status: statusParam } = useParams();
  const navigate = useNavigate();
  const [activeStatus, setActiveStatus] = useState(() => normalizeStatusFilter(statusParam));
  const previousActiveStatusRef = useRef(activeStatus);
  const [initialLoadingDone, setInitialLoadingDone] = useState(false);

  useEffect(() => {
    const normalizedStatus = normalizeStatusFilter(statusParam);
    setActiveStatus((currentStatus) =>
      currentStatus === normalizedStatus ? currentStatus : normalizedStatus
    );
    setPage(1);
  }, [statusParam]);

  // Check if user is a shop assistant
  useEffect(() => {
    if (!user?._id) return;
    api.get('/shops/me/assistant-shop')
      .then(({ data }) => {
        if (data?.data?.shop) {
          setAssistantShop({ _id: data.data.shop._id, shopName: data.data.shop.shopName || data.data.shop.name });
        }
      })
      .catch(() => setAssistantShop(null));
  }, [user?._id]);

  const sellerOrdersListQuery = useSellerOrdersListQuery({
    limit: PAGE_SIZE,
    status: activeStatus,
    enabled: Boolean(user?._id || user?.id)
  });

  const bumpStatusCounters = useCallback((previousStatus, nextStatus) => {
    const prev = String(previousStatus || '').trim();
    const next = String(nextStatus || '').trim();
    if (!prev || !next || prev === next) return;
    setStats((current) =>
      patchOrderSummaryStatusCounters(current, {
        previousStatus: prev,
        nextStatus: next,
        role: 'seller'
      })
    );
  }, []);

  const mergeOrderUpdate = useCallback(
    (updatedOrder) => {
      if (!updatedOrder?._id) return;
      const newStatus = String(updatedOrder?.status || '').toLowerCase();
      const isTerminal = TERMINAL_ORDER_STATUSES.has(newStatus);

      setOrders((prev) => {
        const previousOrder = prev.find((entry) => String(entry?._id || '') === String(updatedOrder._id));
        const previousStatus = getStatusCounterValue(previousOrder);
        const nextStatusCounter = getStatusCounterValue(updatedOrder);
        // Bump stats counters when status changed
        if (previousOrder && previousStatus && nextStatusCounter && previousStatus !== nextStatusCounter) {
          bumpStatusCounters(previousStatus, nextStatusCounter);
        }
        // Remove terminal orders immediately
        if (isTerminal) {
          return prev.filter((entry) => String(entry?._id || '') !== String(updatedOrder._id));
        }
        const patched = dedupeOrders(
          prev.map((entry) =>
            String(entry?._id || '') === String(updatedOrder._id) ? updatedOrder : entry
          )
        );
        return patched.filter((entry) => orderMatchesSellerFilter(entry, activeStatus));
      });

      queryClient.setQueriesData(
        { queryKey: orderQueryKeys.listRoot('seller') },
        (existing) => {
          if (isTerminal) {
            if (Array.isArray(existing)) {
              return existing.filter((entry) => String(entry?._id || '') !== String(updatedOrder._id));
            }
            if (existing && Array.isArray(existing.items)) {
              return {
                ...existing,
                items: existing.items.filter((entry) => String(entry?._id || '') !== String(updatedOrder._id))
              };
            }
            if (existing && Array.isArray(existing.pages)) {
              return {
                ...existing,
                pages: existing.pages.map((pageEntry) =>
                  pageEntry && Array.isArray(pageEntry.items)
                    ? {
                        ...pageEntry,
                        items: pageEntry.items.filter((entry) => String(entry?._id || '') !== String(updatedOrder._id))
                      }
                    : pageEntry
                )
              };
            }
          }
          return patchOrdersListPayload(existing, updatedOrder);
        }
      );

      queryClient.setQueryData(
        orderQueryKeys.detail('seller', String(updatedOrder._id)),
        (existing) => ({
          ...(existing || {}),
          order: updatedOrder,
          unreadCount: Number(existing?.unreadCount || 0)
        })
      );
    },
    [activeStatus, bumpStatusCounters, queryClient]
  );

  const invalidateOrderItem = useCallback(
    async (orderId) => {
      if (!orderId) return;
      await queryClient.invalidateQueries({
        queryKey: orderQueryKeys.detail('seller', String(orderId)),
        refetchType: 'inactive'
      });
      await queryClient.invalidateQueries({
        queryKey: orderQueryKeys.listRoot('seller'),
        refetchType: 'active'
      });
    },
    [queryClient]
  );

  const refreshOrders = useCallback(async () => {
    await sellerOrdersListQuery.refetch();
  }, [sellerOrdersListQuery.refetch]);

  const syncQueuedStatusActionCount = useCallback(async () => {
    if (!userScopeId) {
      setQueuedStatusActionCount(0);
      return;
    }
    const queue = await loadOrderStatusOfflineQueue(userScopeId, 'seller');
    setQueuedStatusActionCount(queue.length);
  }, [userScopeId]);

  const normalizeOrderPayload = (payload) => {
    if (!payload || typeof payload !== 'object') return null;
    if (payload?.order && payload.order._id) return payload.order;
    if (payload?._id) return payload;
    return null;
  };

  const getStatusCounterValue = (order) => {
    if (!order) return 'pending';
    return String(
      String(order?.paymentType || '') === 'installment' &&
        String(order?.status || '') === 'completed'
        ? order?.installmentSaleStatus || order?.status || 'pending'
        : order?.status || 'pending'
    );
  };

  const loadOrderStats = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setStatsLoading(true);
    try {
      const { data } = await api.get('/orders/seller/summary', {
        skipCache: true,
        headers: { 'x-skip-cache': '1' }
      });
      if (!data || typeof data.byStatus !== 'object' || data.byStatus === null) throw new Error('Résumé indisponible');
      setStats(normalizeOrderSummaryStats(data, 'seller'));
      setStatsAvailable(true);
    } catch (err) {
      setStatsAvailable(false);
      console.error('Error loading stats:', err);
    } finally {
      if (!silent) setStatsLoading(false);
    }
  }, []);

  const { pullDistance, refreshing, bind } = usePullToRefresh(refreshOrders, {
    enabled: isMobile
  });

  useEffect(() => {
    if (!sellerOrdersListQuery.data) return;
    const pages = Array.isArray(sellerOrdersListQuery.data.pages) ? sellerOrdersListQuery.data.pages : [];
    const items = dedupeOrders(
      pages.flatMap((entry) => (Array.isArray(entry?.items) ? entry.items : []))
    );
    const lastPage = pages[pages.length - 1] || {};
    setOrders(items);
    setMeta({
      total: Number(lastPage.total || items.length),
      totalPages: Math.max(1, Number(lastPage.totalPages || 1))
    });
    setPage(Math.max(1, Number(lastPage.page || pages.length || 1)));
    if (!initialLoadingDone) {
      setInitialLoadingDone(true);
    }
  }, [initialLoadingDone, sellerOrdersListQuery.data]);

  useEffect(() => {
    if (previousActiveStatusRef.current === activeStatus) return;
    previousActiveStatusRef.current = activeStatus;
    setOrders([]);
    setMeta({ total: 0, totalPages: 1 });
    setPage(1);
    setInitialLoadingDone(false);
  }, [activeStatus]);

  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !sellerOrdersListQuery.hasNextPage || shouldUseOfflineSnapshot) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (
          entry?.isIntersecting &&
          sellerOrdersListQuery.hasNextPage &&
          !sellerOrdersListQuery.isFetchingNextPage
        ) {
          sellerOrdersListQuery.fetchNextPage();
        }
      },
      { rootMargin: '600px 0px 900px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [
    shouldUseOfflineSnapshot,
    sellerOrdersListQuery.hasNextPage,
    sellerOrdersListQuery.isFetchingNextPage,
    sellerOrdersListQuery.fetchNextPage
  ]);

  const hasActiveOrders = useMemo(
    () =>
      orders.some((order) => ACTIVE_LIVE_STATUSES.has(String(order?.status || '').trim())),
    [orders]
  );

  useOrderRealtimeSync({
    scope: 'seller',
    enabled: Boolean(user?._id || user?.id),
    pollIntervalMs: 15000,
    currentStatus: hasActiveOrders ? 'pending_payment' : 'delivered'
  });

  const flushQueuedStatusActions = useCallback(async () => {
    if (!userScopeId) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    let queue = await loadOrderStatusOfflineQueue(userScopeId, 'seller');
    setQueuedStatusActionCount(queue.length);
    if (!queue.length) return;
    setStatusQueueSyncing(true);
    try {
      for (const action of queue) {
        const prevOrder = orders.find((entry) => String(entry?._id || '') === String(action?.orderId || ''));
        try {
          const { data } = await api.patch(
            `/orders/seller/${action.orderId}/status`,
            { status: action.nextStatus },
            {
              headers: {
                'Idempotency-Key': action.idempotencyKey || createIdempotencyKey('seller-status-replay')
              }
            }
          );
          const nextOrder = normalizeOrderPayload(data);
          if (nextOrder?._id) {
            mergeOrderUpdate(nextOrder);
            bumpStatusCounters(getStatusCounterValue(prevOrder), getStatusCounterValue(nextOrder));
          }
          queue = await removeOrderStatusOfflineAction(userScopeId, 'seller', action.queueId);
          setQueuedStatusActionCount(queue.length);
          window.dispatchEvent(new Event('hdmarket:orders-refresh'));
        } catch (error) {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            break;
          }
          showToast(
            error?.response?.data?.message || 'Impossible de synchroniser certains changements de statut.',
            { variant: 'error' }
          );
          break;
        }
      }
    } finally {
      setStatusQueueSyncing(false);
      await sellerOrdersListQuery.refetch();
    }
  }, [
    bumpStatusCounters,
    mergeOrderUpdate,
    orders,
    sellerOrdersListQuery.refetch,
    showToast,
    userScopeId
  ]);

  useEffect(() => {
    syncQueuedStatusActionCount();
    const handleQueueChange = () => {
      syncQueuedStatusActionCount();
    };
    window.addEventListener('hdmarket:offline-queue-changed', handleQueueChange);
    return () => {
      window.removeEventListener('hdmarket:offline-queue-changed', handleQueueChange);
    };
  }, [syncQueuedStatusActionCount]);

  useEffect(() => {
    if (!userScopeId) return;
    if (!shouldUseOfflineSnapshot) {
      flushQueuedStatusActions();
    }
    const handleOnline = () => {
      flushQueuedStatusActions();
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [flushQueuedStatusActions, shouldUseOfflineSnapshot, userScopeId]);

  useEffect(() => {
    const onStatusUpdated = (event) => {
      const payload = event?.detail || {};
      const incomingOrderId = String(payload?.orderId || '').trim();
      if (!incomingOrderId) return;
      const previousOrder = orders.find((entry) => String(entry?._id || '') === incomingOrderId);
      const previousStatus = getStatusCounterValue(previousOrder);
      const statusPayload = payload?.order || payload;
      const nextStatus = String(statusPayload?.status || '').trim() ? getStatusCounterValue(statusPayload) : '';
      if (previousOrder && previousStatus && nextStatus && previousStatus !== nextStatus) {
        bumpStatusCounters(previousStatus, nextStatus);
      }
      setOrders((prev) => {
        const patched = dedupeOrders(
          prev.map((entry) => applyRealtimeStatusPatch(entry, payload))
        );
        return patched.filter((entry) => orderMatchesSellerFilter(entry, activeStatus));
      });
    };

    window.addEventListener('hdmarket:orders-status-updated', onStatusUpdated);
    return () =>
      window.removeEventListener('hdmarket:orders-status-updated', onStatusUpdated);
  }, [activeStatus, bumpStatusCounters, orders]);

  useEffect(() => {
    loadOrderStats();
  }, [loadOrderStats]);

  useEffect(() => {
    const refreshStats = () => loadOrderStats({ silent: true });
    window.addEventListener('hdmarket:orders-refresh', refreshStats);
    return () => {
      window.removeEventListener('hdmarket:orders-refresh', refreshStats);
    };
  }, [loadOrderStats]);

  useEffect(() => {
    let active = true;
    const loadInstallmentAnalytics = async () => {
      setInstallmentAnalyticsLoading(true);
      try {
        const { data } = await api.get('/orders/seller/installment/analytics');
        if (!active) return;
        setInstallmentAnalytics({
          totalInstallmentSales: Number(data?.totalInstallmentSales || 0),
          revenueInProgress: Number(data?.revenueInProgress || 0),
          collectedAmount: Number(data?.collectedAmount || 0),
          riskExposure: Number(data?.riskExposure || 0),
          overdueOrders: Number(data?.overdueOrders || 0),
          completedOrders: Number(data?.completedOrders || 0)
        });
      } catch (err) {
        console.error('Error loading installment analytics:', err);
      } finally {
        if (active) setInstallmentAnalyticsLoading(false);
      }
    };
    loadInstallmentAnalytics();
    return () => {
      active = false;
    };
  }, []);

  const loadUnreadCounts = async (orderIds) => {
    if (!orderIds || orderIds.length === 0 || !user?._id) return {};
    try {
      return await fetchOrderUnreadCounts(orderIds);
    } catch {
      return {};
    }
  };

  useEffect(() => {
    if (!orders.length || !user?._id) {
      setOrderUnreadCounts({});
      return;
    }
    let active = true;
    const run = async () => {
      const orderIds = orders.map((order) => order._id).filter(Boolean);
      const unreadCounts = await loadUnreadCounts(orderIds);
      if (active) {
        setOrderUnreadCounts(unreadCounts);
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [orders, user?._id]);

  const openCancelModal = useCallback((orderId) => {
    setCancelOrderId(orderId);
    setCancelReason('');
    setCancelModalOpen(true);
  }, []);

  const closeCancelModal = useCallback(() => {
    setCancelModalOpen(false);
    setCancelOrderId(null);
    setCancelReason('');
  }, []);

  const matchesSellerTargetStatus = (order, nextStatus) => {
    if (!order || !nextStatus) return false;
    const normalizedTarget = String(nextStatus || '');
    const isInstallmentCompleted =
      String(order?.paymentType || '') === 'installment' &&
      String(order?.status || '') === 'completed';
    if (isInstallmentCompleted) {
      return String(order?.installmentSaleStatus || '') === normalizedTarget;
    }
    return String(order?.status || '') === normalizedTarget;
  };

  const statusUpdateMutation = useReliableMutation({
    mutationFn: async ({ orderId, nextStatus, idempotencyKey }) => {
      const normalizedStatus = String(nextStatus || '').trim().toLowerCase();
      const canQueueOffline =
        shouldUseOfflineSnapshot &&
        userScopeId &&
        SELLER_OFFLINE_QUEUEABLE_STATUSES.has(normalizedStatus);
      if (canQueueOffline) {
        const queue = await enqueueOrderStatusOfflineAction(userScopeId, 'seller', {
          queueId: createIdempotencyKey('seller-status-queue'),
          orderId,
          nextStatus,
          idempotencyKey: idempotencyKey || createIdempotencyKey('seller-status')
        });
        return {
          queued: true,
          queueLength: queue.length,
          orderId,
          nextStatus
        };
      }
      const { data } = await api.patch(
        `/orders/seller/${orderId}/status`,
        { status: nextStatus },
        {
          silentGlobalError: true,
          headers: {
            'Idempotency-Key': idempotencyKey
          }
        }
      );
      return data;
    },
    verifyFn: async ({ orderId, nextStatus }) => {
      if (!orderId || !nextStatus) return false;
      const { data } = await api.get(`/orders/seller/detail/${orderId}`, {
        skipCache: true,
        skipDedupe: true,
        silentGlobalError: true,
        headers: { 'x-skip-cache': '1', 'x-skip-dedupe': '1' },
        timeout: 12_000
      });
      return matchesSellerTargetStatus(data, nextStatus) ? data : false;
    },
    onMutate: ({ orderId, nextStatus }) => {
      const prevOrder = orders.find((order) => String(order?._id) === String(orderId));
      if (prevOrder && nextStatus) {
        const optimisticOrder =
          String(prevOrder?.paymentType || '') === 'installment' &&
          String(prevOrder?.status || '') === 'completed'
            ? { ...prevOrder, installmentSaleStatus: nextStatus, updatedAt: new Date().toISOString() }
            : { ...prevOrder, status: nextStatus, updatedAt: new Date().toISOString() };
        mergeOrderUpdate(optimisticOrder);
      }
      return {
        prevStatus: getStatusCounterValue(prevOrder),
        prevOrder
      };
    },
    onSuccess: async (result, variables, context) => {
      if (result?.data?.queued) {
        setQueuedStatusActionCount(Number(result?.data?.queueLength || 0));
        showToast('Statut enregistré hors ligne. Synchronisation automatique dès le retour du réseau.', {
          variant: 'info'
        });
        return;
      }
      const nextOrder = normalizeOrderPayload(result?.data);
      if (nextOrder?._id) {
        mergeOrderUpdate(nextOrder);
        bumpStatusCounters(context?.prevStatus, getStatusCounterValue(nextOrder));
      }
      showToast(
        result?.recovered ? 'Statut de la commande mis à jour après vérification automatique.' : 'Statut de la commande mis à jour.',
        { variant: 'success' }
      );
    },
    onError: async (err, variables, context) => {
      if (context?.possiblyCommitted) {
        const message = 'Action en cours de confirmation. Le statut sera synchronisé automatiquement.';
        setStatusUpdateError({ id: variables?.orderId || '', message, tone: 'warning' });
        showToast(message, { variant: 'info' });
        return;
      }
      if (context?.prevOrder?._id) {
        mergeOrderUpdate(context.prevOrder);
      }
      const message =
        err?.response?.data?.message || 'Impossible de mettre à jour le statut.';
      setStatusUpdateError({ id: variables?.orderId || '', message, tone: 'error' });
      showToast(message, { variant: 'error' });
    },
    onSettled: async (data, _error, variables) => {
      if (data?.data?.queued) return;
      await invalidateOrderItem(variables?.orderId);
    }
  });

  const cancelOrderMutation = useReliableMutation({
    mutationFn: async ({ orderId, reason, idempotencyKey }) => {
      const { data } = await api.post(
        `/orders/seller/${orderId}/cancel`,
        { reason },
        {
          silentGlobalError: true,
          headers: {
            'Idempotency-Key': idempotencyKey
          }
        }
      );
      return data;
    },
    verifyFn: async ({ orderId }) => {
      if (!orderId) return false;
      const { data } = await api.get(`/orders/seller/detail/${orderId}`, {
        skipCache: true,
        skipDedupe: true,
        silentGlobalError: true,
        headers: { 'x-skip-cache': '1', 'x-skip-dedupe': '1' },
        timeout: 12_000
      });
      return String(data?.status || '') === 'cancelled' ? data : false;
    },
    onMutate: ({ orderId }) => {
      const prevOrder = orders.find((order) => String(order?._id) === String(orderId));
      return {
        prevStatus: String(prevOrder?.status || 'pending')
      };
    },
    onSuccess: async (result, variables, context) => {
      const nextOrder = normalizeOrderPayload(result?.data);
      if (nextOrder?._id) {
        mergeOrderUpdate(nextOrder);
        bumpStatusCounters(context?.prevStatus, 'cancelled');
      }
      showToast(
        result?.recovered
          ? t('orders.cancelRecovered', 'Commande annulée après vérification automatique.')
          : t('orders.cancelSuccess', 'Commande annulée avec succès. Le client a été notifié.'),
        { variant: 'success' }
      );
      closeCancelModal();
    },
    onError: async (err, _variables, context) => {
      if (context?.possiblyCommitted) {
        showToast('Action en cours de confirmation. Le statut sera synchronisé automatiquement.', {
          variant: 'info'
        });
        closeCancelModal();
        return;
      }
      const message =
        err?.response?.data?.message ||
        err?.response?.data?.details?.[0] ||
        t('orders.cancelError', "Impossible d'annuler la commande.");
      showToast(message, { variant: 'error' });
    },
    onSettled: async (_data, _error, variables) => {
      await invalidateOrderItem(variables?.orderId);
    }
  });

  const handleStatusUpdate = async (orderId, nextStatus) => {
    setStatusUpdatingId(orderId);
    setStatusUpdateError({ id: '', message: '', tone: 'error' });
    try {
      await statusUpdateMutation.mutateAsync({ orderId, nextStatus });
    } catch {
      // handled by mutation callbacks
    } finally {
      setStatusUpdatingId('');
    }
  };

  const handleCancelOrder = async () => {
    if (!cancelOrderId) return;
    if (Number(cancelOrder?.paidAmount || 0) > 0) {
      showToast('Ouvrez le détail de la commande pour effectuer le remboursement intégral avant annulation.', { variant: 'info' });
      return;
    }
    
    // Validate reason before submitting
    const trimmedReason = cancelReason.trim();
    if (!trimmedReason || trimmedReason.length < 5) {
      showToast('Veuillez fournir une raison d\'annulation (minimum 5 caractères).', { variant: 'error' });
      return;
    }
    
    try {
      await cancelOrderMutation.mutateAsync({ orderId: cancelOrderId, reason: trimmedReason });
    } catch {
      // handled by mutation callbacks
    }
  };

  const emptyMessage =
    activeStatus === 'all'
      ? t('orders.noCustomerOrdersYet', 'Aucune commande client pour le moment.')
      : t('orders.noOrdersWithStatusYet', `Aucune commande ${(STATUS_LABELS[activeStatus] || STATUS_TABS.find((tab) => tab.key === activeStatus)?.label || 'sélectionnée').toLowerCase()} pour le moment.`);

  const orderFilterCounts = {
    ...stats.byStatus,
    ...stats.byGroup,
    all: stats.total
  };
  const activeTabLabel = STATUS_TABS.find((tab) => tab.key === activeStatus)?.label || 'Toutes';
  const sellerMetrics = [
    { key: 'new', label: t('orders.newOrders', 'Nouvelles'), value: stats.byGroup.new || 0 },
    { key: 'prepare', label: t('orders.prepare', 'À préparer'), value: stats.byGroup.prepare || 0 },
    { key: 'ready_for_pickup', label: 'À remettre', value: stats.byStatus.ready_for_pickup || 0 }
  ];
  const primaryOrderFilters = ['all', 'new', 'prepare', 'pickup', 'handoff', 'completed'];
  const orderedStatusTabs = [
    ...primaryOrderFilters.map(key => STATUS_TABS.find(tab => tab.key === key)).filter(Boolean),
    { key: 'ready_for_pickup', label: 'À remettre', icon: BuildingStorefrontIcon },
    ...STATUS_TABS.filter(tab => !primaryOrderFilters.includes(tab.key))
  ];

  const sellerActions = [
    {
      label: t('orders.installmentSales', 'Ventes en tranche'),
      description: t('orders.installmentSalesHelp', 'Suivre les paiements'),
      onClick: () => {
        navigate('/seller/orders/installments');
      },
      icon: CreditCardIcon,
      tone: 'soft'
    },
    {
      label: t('orders.stats', 'Stats'),
      description: t('orders.sellerStatsHelp', 'Performance vendeur'),
      to: '/stats',
      icon: ArrowTrendingUpIcon,
      tone: 'dark'
    },
    ...(user?.role === 'admin' || user?.role === 'founder' || user?.role === 'manager'
      ? [
          {
            label: t('orders.allAdminOrders', 'Commandes admin'),
            description: t('orders.adminOrdersHelp', 'Vue opérationnelle globale'),
            to: '/admin/orders',
            icon: ShieldCheckIcon,
            tone: 'light'
          }
        ]
      : [])
  ];

  const loading = !initialLoadingDone && sellerOrdersListQuery.isLoading && orders.length === 0;
  const error =
    sellerOrdersListQuery.error?.response?.data?.message ||
    sellerOrdersListQuery.error?.message ||
    '';

  if (loading && orders.length === 0) {
    return (
      <div className="hd-order-flow min-h-screen bg-[#f6f3ee] dark:bg-neutral-950">
        <header className="mx-auto max-w-6xl px-4 pt-4 sm:px-6"><h1 className="text-[27px] font-black tracking-tight">Commandes</h1><p className="text-sm text-neutral-500">Chargement…</p></header>
        <div className="mx-auto max-w-6xl px-4 py-6">
          <OrderListSkeleton items={5} />
        </div>
      </div>
    );
  }

  return (
    <div className="hd-order-flow min-h-screen bg-[#f6f3ee] dark:bg-neutral-950" {...bind}>
      {(pullDistance > 0 || refreshing) && (
        <div className="fixed left-0 right-0 top-0 z-50 flex items-center justify-center gap-2 bg-neutral-900 py-2 text-white">
          <ArrowPathIcon
            className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
            style={refreshing ? undefined : { transform: `rotate(${pullDistance * 2}deg)` }}
          />
          <span className="text-xs font-medium">
            {refreshing ? t('orders.refreshing', 'Actualisation...') : t('orders.pullDown', 'Tirez pour actualiser')}
          </span>
        </div>
      )}
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 pb-1 pt-4 text-[#231f1b] dark:text-white sm:px-6 sm:pt-7 lg:px-8">
        <div><h1 className="text-[27px] font-black leading-tight tracking-tight sm:text-3xl">Commandes</h1>
          <p className="mt-1 text-sm text-[#77716b] dark:text-neutral-400">Suivez chaque vente jusqu’à la remise</p></div>
        <button type="button" aria-label="Actualiser les commandes" onClick={() => { refreshOrders(); loadOrderStats(); }} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#e2dcd2] bg-white dark:border-neutral-800 dark:bg-neutral-900"><ArrowPathIcon className={`h-5 w-5 ${statsLoading ? 'motion-safe:animate-spin' : ''}`} /></button>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-3 sm:px-6 sm:py-5 lg:px-8">
        {(queuedStatusActionCount > 0 || statusQueueSyncing) && (
          <div className="mb-4 rounded-2xl border border-gray-200 bg-gray-100 px-4 py-3 text-sm font-bold text-gray-500 shadow-sm dark:border-orange-900/40 dark:bg-orange-950/20 dark:text-orange-200">
            {statusQueueSyncing
              ? 'Synchronisation des changements de statut en attente...'
              : `${queuedStatusActionCount} changement${queuedStatusActionCount > 1 ? 's' : ''} de statut en attente de connexion.`}
          </div>
        )}
        <div className="mb-3 grid grid-cols-3 gap-2.5" aria-label="Actions de commandes">
          {sellerMetrics.map(metric => <Link key={metric.key} to={`/seller/orders/${metric.key}`} aria-current={activeStatus === metric.key ? 'page' : undefined}
            className={`rounded-[14px] border px-3 py-3 text-left dark:bg-neutral-900 ${activeStatus === metric.key ? 'border-[#e85d00] bg-[#fff8f3]' : 'border-[#e2dcd2] bg-white dark:border-neutral-800'}`}>
            <span className={`block text-[23px] font-black leading-none tracking-tight ${activeStatus === metric.key ? 'text-[#e85d00]' : 'text-[#231f1b] dark:text-white'}`}>{statsAvailable ? metric.value : '—'}</span>
            <span className="mt-1.5 block text-xs font-bold text-[#77716b] dark:text-neutral-400">{metric.label}</span>
          </Link>)}
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Link to="/seller/quotations" className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#e2dcd2] bg-white px-3 text-xs font-extrabold text-[#231f1b] dark:border-neutral-800 dark:bg-neutral-900 dark:text-white"><ClipboardDocumentListIcon className="h-4 w-4 text-[#e85d00]" /> Demandes de prix</Link>
          <Link to="/seller/disputes" className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#e2dcd2] bg-white px-3 text-xs font-extrabold text-[#231f1b] dark:border-neutral-800 dark:bg-neutral-900 dark:text-white"><ShieldCheckIcon className="h-4 w-4 text-[#e85d00]" /> Litiges</Link>
          <details className="w-full rounded-xl border border-[#e2dcd2] bg-white px-3 dark:border-neutral-800 dark:bg-neutral-900">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between text-xs font-bold text-[#6b6459] dark:text-neutral-300">Autres outils <ChevronDownIcon className="h-4 w-4" /></summary>
            <div className="flex flex-wrap gap-2 pb-2">{sellerActions.map(({ label, icon: Icon, to, onClick }) => to ? <Link key={label} to={to} className="flex min-h-11 items-center gap-1.5 rounded-lg bg-[#f5f2ee] px-3 text-xs font-bold dark:bg-neutral-800"><Icon className="h-4 w-4" />{label}</Link> : <button key={label} type="button" onClick={onClick} className="flex min-h-11 items-center gap-1.5 rounded-lg bg-[#f5f2ee] px-3 text-xs font-bold dark:bg-neutral-800"><Icon className="h-4 w-4" />{label}</button>)}</div>
          </details>
        </div>

        {!installmentAnalyticsLoading && installmentAnalytics.totalInstallmentSales > 0 && (
          <div className="mb-5 hidden grid-cols-1 gap-3 sm:mb-8 md:grid md:grid-cols-3 md:gap-6">
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:rounded-2xl sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="p-3 rounded-2xl bg-[#e85d00]">
                  <CreditCardIcon className="w-5 h-5 text-white" />
                </div>

                <span className="text-2xl font-bold text-gray-900">
                  {installmentAnalytics.totalInstallmentSales}
                </span>
              </div>
              <p className="text-sm font-semibold text-gray-700 uppercase tracking-wide">{t('orders.installmentSales', 'Ventes en tranche')}</p>
              <p className="text-xs text-gray-500 mt-1">
                Terminées: {installmentAnalytics.completedOrders} • Retard: {installmentAnalytics.overdueOrders}
              </p>
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:rounded-2xl sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="p-3 rounded-2xl bg-[#e85d00]">
                  <CurrencyDollarIcon className="w-5 h-5 text-white" />
                </div>
                <span className="text-2xl font-bold text-gray-900">
                  {formatCurrency(installmentAnalytics.revenueInProgress)}
                </span>
              </div>
              <p className="text-sm font-semibold text-gray-700 uppercase tracking-wide">{t('orders.revenueInProgress', 'Revenus en cours')}</p>
              <p className="text-xs text-gray-500 mt-1">
                Déjà collecté: {formatCurrency(installmentAnalytics.collectedAmount)}
              </p>
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:rounded-2xl sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="p-3 rounded-2xl bg-[#e85d00]">
                  <ExclamationCircleIcon className="w-5 h-5 text-white" />
                </div>
                <span className="text-2xl font-bold text-gray-900">
                  {formatCurrency(installmentAnalytics.riskExposure)}
                </span>
              </div>
              <p className="text-sm font-semibold text-gray-700 uppercase tracking-wide">{t('orders.riskExposure', 'Exposition au risque')}</p>
              <p className="text-xs text-gray-500 mt-1">{t('orders.riskExposureHelp', 'Montant des commandes à risque.')}</p>
            </div>
          </div>
        )}

        <div className="mb-4 sm:mb-6">
          <OrderFilterRail
            tabs={orderedStatusTabs}
            activeKey={activeStatus}
            counts={orderFilterCounts}
            mobile={isMobile}
            onChange={(key) => {
              if (key === activeStatus) return;
              navigate(`/seller/orders/${encodeURIComponent(key)}`);
            }}
          />
        </div>

        {/* Orders List */}
        {error && (
          <div role="alert" className="mb-4 bg-red-50 border border-red-200 rounded-2xl p-6">
            <div className="flex items-center gap-3">
              <ExclamationCircleIcon className="w-5 h-5 text-red-600 flex-shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-red-800 mb-1">{t('orders.loadErrorTitle', 'Erreur de chargement')}</h3>
                <p className="text-sm text-red-600">{error}</p>
                <button type="button" onClick={() => sellerOrdersListQuery.refetch()}
                  disabled={sellerOrdersListQuery.isFetching}
                  className="mt-3 min-h-11 rounded-full bg-white px-4 text-sm font-bold text-red-800 ring-1 ring-red-200 disabled:opacity-50">
                  {sellerOrdersListQuery.isFetching ? 'Chargement…' : 'Réessayer'}
                </button>
              </div>
            </div>
          </div>
        )}
        {orders.length === 0 ? !error && (
          <div className="rounded-2xl border border-gray-200 bg-white/90 p-8 text-center shadow-sm sm:p-12">
            <div className="mx-auto w-20 h-20 rounded-2xl bg-gray-100 flex items-center justify-center mb-4">
              <ClipboardDocumentListIcon className="w-10 h-10 text-[#e85d00]" />
            </div>
            <h3 className="text-lg font-bold text-gray-900 mb-2">{t('orders.noOrders', 'Aucune commande')}</h3>
            <p className="text-sm text-gray-500 mb-6">{emptyMessage}</p>
            <Link
              to="/seller/products"
              className="hd-primary-button inline-flex items-center gap-2 px-6 py-3 font-bold"
            >
              <SparklesIcon className="w-4 h-4" />
              {t('orders.manageListings', 'Gérer mes annonces')}
            </Link>
          </div>
        ) : (
          <>
            <div className="grid gap-3 lg:grid-cols-2 lg:gap-5">
              {orders.map((order, index) => (
                <SellerOrderSummaryCard key={order._id} order={order} assistantShop={assistantShop} index={index} unreadCount={Number(orderUnreadCounts?.[order._id] || 0)} />
              ))}
            </div>

            {/* Cancel Order Modal */}
            <BaseModal
              isOpen={cancelModalOpen}
              onClose={closeCancelModal}
              size="md"
              mobileSheet
              ariaLabel={t('orders.cancelOrderTitle', 'Annuler la commande')}
            >
              <ModalHeader
                icon={<ExclamationCircleIcon className="h-5 w-5" />}
                title={t('orders.cancelOrderTitle', 'Annuler la commande')}
                subtitle={`${t('orders.order', 'Commande')} #${cancelOrderId?.slice(-6) || '—'}`}
                onClose={closeCancelModal}
                closeLabel={t('common.cancel', 'Fermer')}
              />
              <ModalBody className="space-y-4">
                {Number(cancelOrder?.paidAmount || 0) > 0 && (
                  <div className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-orange-900">
                    Cette commande est payée. Le remboursement intégral de <strong>{formatCurrency(cancelOrder.paidAmount)}</strong> sera lancé automatiquement par PawaPay.
                    <Link to={`/seller/orders/detail/${cancelOrderId}`} onClick={closeCancelModal} className="mt-2 inline-flex rounded-lg bg-[#e85d00] px-3 py-2 font-black text-white">Ouvrir le détail et annuler</Link>
                  </div>
                )}
                <div className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 p-3">
                  <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-100 mb-1">⚠️ {t('orders.warning', 'Attention')}</p>
                  <p className="text-xs text-neutral-700">
                    {t('orders.cancelOrderWarning', "Cette action est irréversible. Le client sera notifié de l'annulation.")}
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-900 mb-2">
                    {t('orders.cancelReason', "Raison de l'annulation")} <span className="text-red-600">*</span>
                  </label>
                  <textarea
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder={t('orders.cancelReasonPlaceholder', "Expliquez la raison de l'annulation (minimum 5 caractères)...")}
                    className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm focus:ring-2 focus:ring-red-500 focus:border-transparent resize-none"
                    rows={4}
                    required
                    minLength={5}
                  />
                  {cancelReason.length > 0 && cancelReason.length < 5 && (
                    <p className="mt-1 text-xs text-red-600">
                      {t('orders.cancelReasonMinLength', 'La raison doit contenir au moins 5 caractères.')}
                    </p>
                  )}
                </div>
              </ModalBody>
              <ModalFooter>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={closeCancelModal}
                    disabled={cancelOrderMutation.isReliablePending}
                    className="flex-1 px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    {t('common.cancel', 'Annuler')}
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelOrder}
                    disabled={
                      cancelOrderMutation.isReliablePending ||
                      !cancelReason.trim() ||
                      cancelReason.trim().length < 5 ||
                      Number(cancelOrder?.paidAmount || 0) > 0
                    }
                    className="flex-1 px-4 py-2.5 rounded-xl bg-neutral-700 text-white text-sm font-semibold hover:bg-red-700 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {cancelOrderMutation.isReliablePending
                      ? t('orders.cancelling', 'Annulation...')
                      : t('orders.confirmCancellation', "Confirmer l'annulation")}
                  </button>
                </div>
              </ModalFooter>
            </BaseModal>

            <div ref={loadMoreRef} className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-gray-200 bg-white/90 p-4 text-center shadow-sm sm:mt-8 sm:rounded-2xl sm:p-5">
              <p className="text-xs font-semibold text-gray-600 sm:text-sm">
                <span className="font-bold text-gray-900">{orders.length}</span> /{' '}
                <span className="font-bold text-gray-900">{meta.total}</span> commande{meta.total > 1 ? 's' : ''}
              </p>
              {sellerOrdersListQuery.hasNextPage ? (
                <button
                  type="button"
                  onClick={() => sellerOrdersListQuery.fetchNextPage()}
                  disabled={sellerOrdersListQuery.isFetchingNextPage}
                  className="hd-soft-button min-w-[180px] px-4 py-2.5 text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {sellerOrdersListQuery.isFetchingNextPage ? 'Chargement...' : 'Voir plus'}
                </button>
              ) : (
                <p className="text-xs font-semibold text-gray-400">
                  Toutes les commandes sont affichées.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
