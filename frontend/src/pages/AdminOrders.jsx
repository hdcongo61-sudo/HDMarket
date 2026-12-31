import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import useDesktopExternalLink from '../hooks/useDesktopExternalLink';
import { buildProductPath, buildShopPath } from '../utils/links';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';
import { ArrowLeftIcon, ArrowPathIcon, BuildingStorefrontIcon, CheckCircleIcon, ChevronDownIcon, ChevronRightIcon, ClipboardDocumentListIcon, ClockIcon, CreditCardIcon, CubeIcon, ExclamationCircleIcon, FunnelIcon, MagnifyingGlassIcon, MapPinIcon, NoSymbolIcon, PlusIcon, ShieldCheckIcon, ShoppingCartIcon, TableCellsIcon, TrashIcon, TruckIcon, UserIcon, XMarkIcon } from '@heroicons/react/24/outline';
import OrderChat from '../components/OrderChat';
import SelectedAttributesList from '../components/orders/SelectedAttributesList';
import BaseModal from '../components/modals/BaseModal';
import AuthContext from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useAppSettings } from '../context/AppSettingsContext';
import { resolveDeliveryGuyProfileImage } from '../utils/deliveryGuyAvatar';
import { appAlert } from '../utils/appDialog';
import { fetchOrderUnreadCounts } from '../queries/orderChatApi';
import { ADMIN_ORDER_GROUPS, getAdminPaymentBadge, getAdminDeliveryModeLabel, getAdminFulfillmentLabel } from '../utils/adminOrderDisplay';
import './adminOrdersWorkspace.css';

const STATUS_LABELS = {
  pending_payment: 'Paiement attendu',
  paid: 'Payée',
  ready_for_pickup: 'Prête au retrait',
  picked_up_confirmed: 'Retrait confirmé',
  ready_for_delivery: 'Prête à livrer',
  out_for_delivery: 'En livraison',
  delivery_proof_submitted: 'Preuve soumise',
  confirmed_by_client: 'Confirmée par le client',
  pending: 'En attente',
  pending_installment: 'Vente à confirmer',
  installment_active: 'Tranches actives',
  installment_paid: 'Tranches réglées',
  overdue_installment: 'Tranches en retard',
  dispute_opened: 'Litige ouvert',
  confirmed: 'Confirmée',
  delivering: 'En livraison',
  delivered: 'Livrée',
  completed: 'Paiement terminé',
  cancelled: 'Annulée'
};

const STATUS_CLASSES = {
  pending_payment: 'bg-amber-100 text-amber-800 border-amber-200',
  paid: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  ready_for_pickup: 'bg-sky-100 text-sky-800 border-sky-200',
  picked_up_confirmed: 'bg-cyan-100 text-cyan-800 border-cyan-200',
  ready_for_delivery: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  out_for_delivery: 'bg-blue-100 text-blue-800 border-blue-200',
  delivery_proof_submitted: 'bg-violet-100 text-violet-800 border-violet-200',
  confirmed_by_client: 'bg-teal-100 text-teal-800 border-teal-200',
  pending: 'bg-gray-100 text-gray-700 border-gray-200',
  pending_installment: 'bg-orange-100 text-orange-800 border-gray-200',
  installment_active: 'bg-lime-100 text-lime-800 border-lime-200',
  installment_paid: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  overdue_installment: 'bg-rose-100 text-rose-800 border-rose-200',
  dispute_opened: 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200',
  confirmed: 'bg-yellow-100 text-yellow-800 border-yellow-200',
  delivering: 'bg-neutral-100 text-neutral-800 border-neutral-200',
  delivered: 'bg-green-100 text-green-800 border-green-200',
  completed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  cancelled: 'bg-red-100 text-red-800 border-red-200'
};

const ORDERS_PER_PAGE = 12;
const ADMIN_ONLY_ACTIONS = new Set(['force_mark_delivered', 'force_delivered', 'force_close_order', 'force_close']);
const QUEUE_TABS = [
  { value: 'to_process', label: 'À traiter', groups: ['new', 'prepare'] },
  { value: 'in_progress', label: 'En cours', groups: ['delivery'] },
  { value: 'finished', label: 'Terminées', groups: [] },
  { value: 'incidents', label: 'Incidents', groups: [] }
];
const KPI_ITEMS = [
  { value: 'new', label: 'Nouvelles', description: 'À examiner', tone: 'text-orange-700 dark:text-orange-300' },
  { value: 'prepare', label: 'À préparer', description: 'Préparation boutique', tone: 'text-neutral-900 dark:text-neutral-100' },
  { value: 'delivery', label: 'En livraison', description: 'Suivi opérationnel', tone: 'text-neutral-900 dark:text-neutral-100' },
  { value: 'incidents', label: 'Incidents', description: 'Retards ou litiges', tone: 'text-red-700 dark:text-red-300' }
];

const PAYMENT_TONES = {
  green: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  amber: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
  neutral: 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200'
};
const formatCount = value => Number.isFinite(value) ? value.toLocaleString('fr-FR') : '—';

const getOrderId = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return String(value._id || '');
  return String(value);
};

const normalizeOrderForUi = (order) => {
  if (!order || typeof order !== 'object') return null;
  const normalizedId = getOrderId(order);
  if (!normalizedId) return null;
  return {
    ...order,
    _id: normalizedId
  };
};

const dedupeOrdersById = (list = []) => {
  const map = new Map();
  list.forEach((entry) => {
    const normalized = normalizeOrderForUi(entry);
    if (!normalized) return;
    if (!map.has(normalized._id)) {
      map.set(normalized._id, normalized);
    }
  });
  return Array.from(map.values());
};

const extractOrderSellers = (order) => {
  const items = Array.isArray(order?.items)
    ? order.items
    : order?.productSnapshot
    ? [{ snapshot: order.productSnapshot, product: order.product }]
    : [];

  const sellers = new Map();
  items.forEach((item, index) => {
    const rawSellerId =
      item?.snapshot?.shopId ||
      item?.product?.user?._id ||
      item?.product?.user ||
      '';
    const sellerId = rawSellerId ? String(rawSellerId) : '';
    const sellerName =
      item?.snapshot?.shopName ||
      item?.product?.user?.shopName ||
      item?.product?.user?.name ||
      `Boutique ${index + 1}`;
    const sellerKey = sellerId || `${sellerName}-${index}`;
    if (!sellers.has(sellerKey)) {
      sellers.set(sellerKey, { sellerId, sellerName });
    }
  });
  return Array.from(sellers.values());
};

export default function AdminOrders() {
  const { user } = useContext(AuthContext);
  // Unmount on account/country changes: cached admin records and open modals
  // must never survive a change of identity or administrative scope.
  const scope = JSON.stringify([user?._id || user?.id, user?.role, user?.selectedCountryId, user?.adminCountryIds]);
  return <AdminOrdersWorkspace key={scope} />;
}

function AdminOrdersWorkspace() {
  const { user } = useContext(AuthContext);
  const { showToast } = useToast();
  const { cities: configuredCities } = useAppSettings();
  const isAdminUser = user?.role === 'admin' || user?.role === 'founder';
  const cityOptions = useMemo(() => {
    const names = Array.isArray(configuredCities)
      ? configuredCities
          .map((entry) => String(entry?.name || '').trim())
          .filter(Boolean)
      : [];
    return Array.from(new Set(names));
  }, [configuredCities]);
  const defaultDeliveryCity = cityOptions[0] || '';
  const [searchParams, setSearchParams] = useSearchParams();
  const orderIdFromUrl = searchParams.get('orderId') || '';
  const externalLinkProps = useDesktopExternalLink();
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState('');

  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState('');
  const [statusFilter, setStatusFilterState] = useState(orderIdFromUrl ? 'all' : 'to_process');
  const setStatusFilter = useCallback((value) => {
    setStatusFilterState(value);
    setPage(1);
    if (orderIdFromUrl) setSearchParams(prev => {
      const next = new URLSearchParams(prev); next.delete('orderId'); return next;
    }, { replace: true });
  }, [orderIdFromUrl, setSearchParams]);
  const [loadedOrderKey, setLoadedOrderKey] = useState('');
  const [loadedStatsKey, setLoadedStatsKey] = useState('');
  const orderRequest = useRef(null);
  const statsRequest = useRef(null);
  const orderReadGeneration = useRef(0);
  const listMemory = useRef(new Map());
  const previewRequest = useRef(null);
  const timelineRequest = useRef(null);
  const refreshRef = useRef(null);
  const mutationBusy = useRef(new Set());
  const [searchDraft, setSearchDraft] = useState('');
  const [searchValue, setSearchValue] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [shopFilter, setShopFilter] = useState('');
  const [dateFromFilter, setDateFromFilter] = useState('');
  const [dateToFilter, setDateToFilter] = useState('');
  const [deliveryModeFilter, setDeliveryModeFilter] = useState('');
  const [paymentTypeFilter, setPaymentTypeFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [delayedOnly, setDelayedOnly] = useState(false);
  const [advancedFilterOpen, setAdvancedFilterOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 });
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [timelineOrder, setTimelineOrder] = useState(null);
  const [timelineData, setTimelineData] = useState(null);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState('');
  const [actionModalOpen, setActionModalOpen] = useState(false);
  const [actionOrder, setActionOrder] = useState(null);
  const [actionType, setActionType] = useState('add_admin_note');
  const [actionNote, setActionNote] = useState('');
  const [actionReminderType, setActionReminderType] = useState('manual');
  const [actionDelaySeverity, setActionDelaySeverity] = useState('none');
  const [actionSaving, setActionSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [viewOrderOpen, setViewOrderOpen] = useState(false);
  const [viewOrderData, setViewOrderData] = useState(null);
  const [viewOrderLoading, setViewOrderLoading] = useState(false);
  const [viewOrderError, setViewOrderError] = useState('');
  const [detailStatus, setDetailStatus] = useState('');
  const [detailNote, setDetailNote] = useState('');
  const [editingOrder, setEditingOrder] = useState(false);
  const [escrowAudit, setEscrowAudit] = useState([]);
  const [escrowAuditLoading, setEscrowAuditLoading] = useState(false);
  const [escrowReleaseLoading, setEscrowReleaseLoading] = useState(false);

  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState('');
  const [createSuccess, setCreateSuccess] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignOrder, setAssignOrder] = useState(null);
  const [assignDeliveryGuyId, setAssignDeliveryGuyId] = useState('');
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignError, setAssignError] = useState('');
  const [deleteOrder, setDeleteOrder] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const [deliveryGuys, setDeliveryGuys] = useState([]);
  const [deliveryGuysLoading, setDeliveryGuysLoading] = useState(false);
  const [deliveryGuysError, setDeliveryGuysError] = useState('');
  const [orderUnreadCounts, setOrderUnreadCounts] = useState({});

  const [customerQuery, setCustomerQuery] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [customerResults, setCustomerResults] = useState([]);
  const [productResults, setProductResults] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [selectedProducts, setSelectedProducts] = useState([]);

  const [newOrder, setNewOrder] = useState({
    deliveryAddress: '',
    deliveryCity: defaultDeliveryCity,
    trackingNote: ''
  });
  const orderCityOptions = useMemo(() => {
    const options = [...cityOptions];
    const selectedCustomerCity = String(selectedCustomer?.city || '').trim();
    const currentDeliveryCity = String(newOrder.deliveryCity || '').trim();
    if (selectedCustomerCity && !options.includes(selectedCustomerCity)) options.push(selectedCustomerCity);
    if (currentDeliveryCity && !options.includes(currentDeliveryCity)) options.push(currentDeliveryCity);
    return options;
  }, [cityOptions, newOrder.deliveryCity, selectedCustomer?.city]);
  const filterCityOptions = useMemo(() => {
    if (!cityFilter) return cityOptions;
    if (cityOptions.includes(cityFilter)) return cityOptions;
    return [...cityOptions, cityFilter];
  }, [cityFilter, cityOptions]);

  const openCreateModal = useCallback(() => {
    setAssignOpen(false);
    setCreateOpen(true);
  }, []);

  const openAssignModal = useCallback((order) => {
    if (!order) return;
    setCreateOpen(false);
    setAssignOrder(order);
    setAssignDeliveryGuyId(order.deliveryGuy?._id || '');
    setAssignError('');
    setAssignOpen(true);
  }, []);

  const closeAssignModal = useCallback(() => {
    setAssignOpen(false);
    setAssignOrder(null);
    setAssignDeliveryGuyId('');
    setAssignError('');
  }, []);

  const formatCurrency = (value) => formatPriceWithStoredSettings(value);

  const escapeHtml = (value) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const buildAdminQueryParams = useCallback(
    ({ includePagination = false, maxLimit = null, includeOrderId = false, includeStatus = true } = {}) => {
      const params = new URLSearchParams();
      if (includePagination) {
        params.set('page', String(page));
        params.set('limit', String(maxLimit || ORDERS_PER_PAGE));
      }
      if (includeOrderId && orderIdFromUrl) {
        params.set('orderId', orderIdFromUrl);
        params.set('page', '1');
        return params;
      }
      if (includeStatus && statusFilter !== 'all') params.set(ADMIN_ORDER_GROUPS.has(statusFilter) ? 'statusGroup' : 'status', statusFilter);
      if (searchValue) params.set('search', searchValue);
      if (cityFilter) params.set('city', cityFilter);
      if (shopFilter.trim()) params.set('shop', shopFilter.trim());
      if (dateFromFilter) params.set('dateFrom', dateFromFilter);
      if (dateToFilter) params.set('dateTo', dateToFilter);
      if (deliveryModeFilter) params.set('deliveryMode', deliveryModeFilter);
      if (paymentTypeFilter) params.set('paymentType', paymentTypeFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      if (delayedOnly) params.set('delayed', 'true');
      return params;
    },
    [
      page,
      statusFilter,
      searchValue,
      orderIdFromUrl,
      cityFilter,
      shopFilter,
      dateFromFilter,
      dateToFilter,
      deliveryModeFilter,
      paymentTypeFilter,
      priorityFilter,
      delayedOnly
    ]
  );

  const listQueryKey = buildAdminQueryParams({ includePagination: true, includeOrderId: true }).toString();
  // Counts cover the same non-status filters as the list, independent of tab,
  // so switching tabs never turns other queue counts into zero.
  const statsQueryKey = buildAdminQueryParams({ includeStatus: false }).toString();
  const visibleOrders = loadedOrderKey === listQueryKey ? orders : [];
  const listReady = loadedOrderKey === listQueryKey;
  const visibleStats = loadedStatsKey === statsQueryKey ? stats : null;
  const listTransitioning = ordersLoading;

  const exportToExcel = async () => {
    try {
      const { downloadSpreadsheet } = await import('../utils/downloadSpreadsheet');
      
      // Fetch all orders (without pagination)
      const params = buildAdminQueryParams({ includePagination: true, maxLimit: 100, includeOrderId: true });
      params.set('page', '1');
      const first = await api.get(`/orders/admin?${params.toString()}`, { skipCache: true });
      const items = [...(Array.isArray(first.data) ? first.data : first.data?.items || [])];
      const pages = orderIdFromUrl ? 1 : Number(first.data?.totalPages || 1);
      for (let next = 2; next <= pages; next += 1) {
        params.set('page', String(next));
        const { data } = await api.get(`/orders/admin?${params.toString()}`, { skipCache: true });
        items.push(...(Array.isArray(data) ? data : data?.items || []));
      }
      const allOrders = dedupeOrdersById(items);

      // Prepare data for Excel
      const excelData = allOrders.map((order) => {
        const items = Array.isArray(order.items) ? order.items : [];
        const itemsList = items.map((item) => {
          const title = item.snapshot?.title || item.product?.title || 'Produit';
          const qty = Number(item.quantity || 1);
          const price = Number(item.snapshot?.price || item.product?.price || 0);
          return `${title} (x${qty} - ${formatCurrency(price)})`;
        }).join('; ');

        return {
          'ID Commande': String(order._id || '').slice(-8),
          'Date': order.createdAt ? new Date(order.createdAt).toLocaleDateString('fr-FR', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          }) : '',
          'Statut': STATUS_LABELS[order.status] || order.status || '',
          'Client': order.customer?.name || '',
          'Email': order.customer?.email || '',
          'Téléphone': order.customer?.phone || '',
          'Adresse': order.deliveryAddress || '',
          'Ville': order.deliveryCity || '',
          'Articles': itemsList,
          'Nombre d\'articles': items.reduce((sum, item) => sum + Number(item.quantity || 1), 0),
          'Total': formatCurrency(order.totalAmount || 0),
          'Acompte': formatCurrency(order.paidAmount || 0),
          'Reste à payer': formatCurrency(order.remainingAmount || 0),
          'Payeur': order.paymentName || '',
          'Code transaction': order.paymentTransactionCode || '',
          'Code livraison': order.deliveryCode || '',
          'Livreur': order.deliveryGuy?.name || '',
          'Téléphone livreur': order.deliveryGuy?.phone || '',
          'Note': order.trackingNote || '',
          'Créé par': order.createdBy?.name || '',
          'Date livraison': order.deliveredAt ? new Date(order.deliveredAt).toLocaleDateString('fr-FR') : '',
          'Date expédition': order.shippedAt ? new Date(order.shippedAt).toLocaleDateString('fr-FR') : ''
        };
      });

      // Create workbook and worksheet
      // Set column widths
      const colWidths = [
        { wch: 12 }, // ID Commande
        { wch: 18 }, // Date
        { wch: 15 }, // Statut
        { wch: 20 }, // Client
        { wch: 25 }, // Email
        { wch: 15 }, // Téléphone
        { wch: 30 }, // Adresse
        { wch: 15 }, // Ville
        { wch: 50 }, // Articles
        { wch: 15 }, // Nombre d'articles
        { wch: 15 }, // Total
        { wch: 15 }, // Acompte
        { wch: 15 }, // Reste à payer
        { wch: 20 }, // Payeur
        { wch: 18 }, // Code transaction
        { wch: 15 }, // Code livraison
        { wch: 20 }, // Livreur
        { wch: 18 }, // Téléphone livreur
        { wch: 30 }, // Note
        { wch: 20 }, // Créé par
        { wch: 15 }, // Date livraison
        { wch: 15 }  // Date expédition
      ];

      // Generate filename with date
      const dateStr = new Date().toISOString().split('T')[0];
      const filename = `commandes_${statusFilter !== 'all' ? statusFilter + '_' : ''}${dateStr}.xlsx`;

      // Save file
      await downloadSpreadsheet({ rows: excelData, widths: colWidths.map(col => col.wch), filename, sheetName: 'Commandes' });
    } catch (error) {
      console.error('Erreur export Excel:', error);
      appAlert('Impossible d\'exporter vers Excel. Réessayez après avoir vérifié votre connexion.');
    }
  };

  const getOrderItems = (order) => {
    if (order.items && order.items.length) return order.items;
    if (order.productSnapshot) {
      return [
        {
          snapshot: order.productSnapshot,
          quantity: 1,
          product: order.product?._id
        }
      ];
    }
    return [];
  };

  const openOrderPdf = (order) => {
    const orderItems = getOrderItems(order);
    const deliveryGuyName = escapeHtml(order.deliveryGuy?.name || '');
    const deliveryGuyPhone = escapeHtml(order.deliveryGuy?.phone || '');
    const computedTotal = orderItems.reduce((sum, item) => {
      const price = Number(item.snapshot?.price || item.product?.price || 0);
      const qty = Number(item.quantity || 1);
      return sum + price * qty;
    }, 0);
    const orderTotal = Number(order.totalAmount ?? computedTotal);
    const paidAmount = Number(order.paidAmount || 0);
    const remainingAmount =
      order.remainingAmount != null
        ? Number(order.remainingAmount)
        : Math.max(0, orderTotal - paidAmount);
    const paymentName = escapeHtml(order.paymentName || 'Non renseigné');
    const paymentTransactionCode = escapeHtml(
      order.paymentTransactionCode || 'Non renseigné'
    );
    const rowsHtml = orderItems
      .map((item, index) => {
        const title = escapeHtml(item.snapshot?.title || 'Produit');
        const shopName = escapeHtml(item.snapshot?.shopName || '');
        const confirmation = escapeHtml(item.snapshot?.confirmationNumber || '');
        const qty = Number(item.quantity || 1);
        const price = formatCurrency(item.snapshot?.price || 0);
        const lineTotal = formatCurrency((item.snapshot?.price || 0) * qty);
        return `
          <tr>
            <td>${index + 1}</td>
            <td>
              <div class="title">${title}</div>
              ${shopName ? `<div class="meta">Boutique: ${shopName}</div>` : ''}
              ${confirmation ? `<div class="meta">Code: ${confirmation}</div>` : ''}
            </td>
            <td class="right">x${qty}</td>
            <td class="right">${price}</td>
            <td class="right">${lineTotal}</td>
          </tr>
        `;
      })
      .join('');

    const orderRef = escapeHtml(order._id || '');
    const orderShort = escapeHtml(order._id?.slice(-6) || '');
    const logoUrl = `${window.location.origin}/favicon.svg`;
    const html = `
      <!doctype html>
      <html lang="fr">
        <head>
          <meta charset="utf-8" />
          <title>Bon de commande et de livraison</title>
          <style>
            :root { color-scheme: light; }
            * { box-sizing: border-box; }
            body { font-family: "Helvetica Neue", Arial, sans-serif; margin: 32px; color: #111827; }
            .page { position: relative; z-index: 1; }
            .watermark {
              position: fixed;
              top: 45%;
              left: 50%;
              transform: translate(-50%, -50%) rotate(-18deg);
              font-size: 40px;
              letter-spacing: 0.4em;
              text-transform: uppercase;
              color: rgba(15, 23, 42, 0.08);
              white-space: nowrap;
              pointer-events: none;
              z-index: 0;
            }
            .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #e5e7eb; padding-bottom: 16px; }
            .brand { display: flex; align-items: center; gap: 12px; }
            .logo { width: 40px; height: 40px; border-radius: 10px; border: 1px solid #e5e7eb; padding: 6px; }
            .title { font-size: 22px; font-weight: 700; }
            .badge { font-size: 11px; letter-spacing: 0.2em; text-transform: uppercase; color: #6b7280; }
            .meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 20px; }
            .meta-box { border: 1px solid #e5e7eb; border-radius: 12px; padding: 12px 14px; }
            .meta-box h4 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.2em; color: #6b7280; }
            .meta-box p { margin: 4px 0; font-size: 14px; }
            table { width: 100%; border-collapse: collapse; margin-top: 24px; }
            th, td { border-bottom: 1px solid #e5e7eb; padding: 10px; text-align: left; font-size: 13px; vertical-align: top; }
            th { background: #f9fafb; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em; color: #6b7280; }
            .right { text-align: right; }
            .total-row td { font-weight: 700; border-top: 2px solid #111827; }
            .signature { margin-top: 32px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
            .signature-box { border: 1px dashed #cbd5f5; border-radius: 12px; padding: 16px; min-height: 90px; }
            .signature-box h4 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.2em; color: #6b7280; }
            .signature-line { margin-top: 24px; border-bottom: 1px solid #9ca3af; height: 1px; }
            .notes { margin-top: 20px; font-size: 12px; color: #6b7280; }
            .print-actions { margin-top: 24px; display: flex; justify-content: flex-end; }
            .print-btn { padding: 10px 16px; border-radius: 999px; border: 1px solid #111827; background: #111827; color: #fff; font-weight: 600; cursor: pointer; }
            .security { margin-top: 12px; font-size: 11px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.2em; }
            @media print {
              body { margin: 0; }
              .print-actions { display: none; }
            }
          </style>
        </head>
        <body>
          <div class="watermark">HDMarket • Document Officiel</div>
          <div class="page">
            <div class="header">
              <div class="brand">
                <img src="${logoUrl}" alt="HDMarket" class="logo" />
                <div>
                  <div class="title">Bon de commande et de livraison</div>
                  <div class="badge">HDMarket</div>
                </div>
              </div>
              <div class="right">
                <div class="badge">Commande #${orderShort}</div>
                <div>${escapeHtml(new Date(order.createdAt).toLocaleDateString('fr-FR'))}</div>
                <div class="security">Réf: ${orderRef}</div>
              </div>
            </div>

            <div class="meta-grid">
              <div class="meta-box">
                <h4>Client</h4>
                <p>${escapeHtml(order.customer?.name || 'Client')}</p>
                <p>${escapeHtml(order.customer?.phone || '')}</p>
                <p>${escapeHtml(order.customer?.email || '')}</p>
              </div>
            <div class="meta-box">
              <h4>Livraison</h4>
              <p>${escapeHtml(order.deliveryAddress || '')}</p>
              <p>${escapeHtml(order.deliveryCity || '')}</p>
              ${order.trackingNote ? `<p>${escapeHtml(order.trackingNote)}</p>` : ''}
              ${deliveryGuyName ? `<p>Livreur: ${deliveryGuyName}${deliveryGuyPhone ? ` · ${deliveryGuyPhone}` : ''}</p>` : ''}
            </div>
            <div class="meta-box">
              <h4>Paiement</h4>
              <p>Acompte versé: ${formatCurrency(paidAmount)}</p>
              <p>Reste à payer: ${formatCurrency(remainingAmount)}</p>
              <p>Nom du payeur: ${paymentName}</p>
              <p>Transaction: ${paymentTransactionCode}</p>
            </div>
            </div>

            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Article</th>
                  <th class="right">Qté</th>
                  <th class="right">Prix</th>
                  <th class="right">Total</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
                <tr class="total-row">
                  <td colspan="4" class="right">Total commande</td>
                  <td class="right">${formatCurrency(orderTotal)}</td>
                </tr>
              </tbody>
            </table>

            <div class="signature">
              <div class="signature-box">
                <h4>Signature client</h4>
                <div class="signature-line"></div>
                <p class="notes">Nom & signature à la livraison.</p>
              </div>
              <div class="signature-box">
                <h4>Signature livreur</h4>
                <div class="signature-line"></div>
                <p class="notes">Nom & signature.</p>
              </div>
            </div>

            <p class="notes">
              Ce document fait foi de bon de commande et de livraison. Merci de vérifier les articles avant signature.
              Toute copie doit comporter la référence unique ${orderRef}.
            </p>

            <div class="print-actions">
              <button class="print-btn" id="print-btn">Imprimer / PDF</button>
            </div>

            <script>
              document.getElementById('print-btn').addEventListener('click', () => window.print());
            </script>
          </div>
        </body>
      </html>
    `;

    const pdfWindow = window.open('', '_blank');
    if (!pdfWindow) {
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      return;
    }
    pdfWindow.document.open();
    pdfWindow.document.write(html);
    pdfWindow.document.close();
    pdfWindow.focus();
  };

  const addProductToSelection = (product) => {
    setSelectedProducts((prev) => {
      if (prev.some((item) => item.product._id === product._id)) {
        return prev;
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const removeProductFromSelection = (productId) => {
    setSelectedProducts((prev) => prev.filter((item) => item.product._id !== productId));
  };

  const updateSelectedProductQuantity = (productId, quantity) => {
    const safeQuantity = Math.max(1, Number(quantity) || 1);
    setSelectedProducts((prev) =>
      prev.map((item) =>
        item.product._id === productId ? { ...item, quantity: safeQuantity } : item
      )
    );
  };

  const loadStats = useCallback(async () => {
    statsRequest.current?.abort();
    const controller = new AbortController();
    statsRequest.current = controller;
    setStatsLoading(true);
    setStatsError('');
    try {
      const { data } = await api.get('/orders/admin/stats', {
        params: Object.fromEntries(new URLSearchParams(statsQueryKey)),
        signal: controller.signal,
        skipCache: true
      });
      if (statsRequest.current === controller && !controller.signal.aborted) {
        setStats(data);
        setLoadedStatsKey(statsQueryKey);
      }
    } catch (error) {
      if (!controller.signal.aborted && statsRequest.current === controller) setStatsError('Indicateurs indisponibles. Actualisez pour réessayer.');
    } finally {
      if (statsRequest.current === controller && !controller.signal.aborted) setStatsLoading(false);
    }
  }, [statsQueryKey]);

  const loadDeliveryGuys = useCallback(async (signal) => {
    setDeliveryGuysLoading(true);
    setDeliveryGuysError('');
    try {
      const { data } = await api.get('/admin/delivery-guys?limit=100', { signal });
      if (!signal?.aborted) setDeliveryGuys(Array.isArray(data) ? data : data?.items || []);
    } catch (error) {
      if (!signal?.aborted) {
        setDeliveryGuysError(error.response?.data?.message || 'Impossible de charger les livreurs.');
        setDeliveryGuys([]);
      }
    } finally {
      if (!signal?.aborted) setDeliveryGuysLoading(false);
    }
  }, []);

  const loadUnreadCounts = useCallback(async (orderIds) => {
    if (!orderIds || orderIds.length === 0 || !(user?._id || user?.id)) return {};
    try {
      return await fetchOrderUnreadCounts(orderIds);
    } catch (err) {
      return {};
    }
  }, [user?._id, user?.id]);

  const loadOrders = useCallback(async () => {
    orderRequest.current?.abort();
    const controller = new AbortController();
    orderRequest.current = controller;
    const generation = ++orderReadGeneration.current;
    const isCurrent = () => orderReadGeneration.current === generation && !controller.signal.aborted;
    setOrdersLoading(true);
    setOrdersError('');
    const cached = listMemory.current.get(listQueryKey);
    if (cached) {
      setOrders(cached.orders);
      setMeta(cached.meta);
      setLoadedOrderKey(listQueryKey);
      setOrderUnreadCounts({});
    }
    try {
      const { data } = await api.get(`/orders/admin?${listQueryKey}`, { signal: controller.signal, skipCache: true });
      if (!isCurrent()) return;
      const uniqueOrders = dedupeOrdersById(Array.isArray(data) ? data : data?.items || []);
      const nextMeta = { total: data?.total ?? uniqueOrders.length, totalPages: data?.totalPages ?? 1 };
      const requestedPage = Number(new URLSearchParams(listQueryKey).get('page') || 1);
      const normalizedPage = Math.max(1, Math.min(nextMeta.totalPages, data?.page || requestedPage));
      if (requestedPage !== normalizedPage) { setPage(normalizedPage); return; }
      setOrders(uniqueOrders);
      setMeta(nextMeta);
      setLoadedOrderKey(listQueryKey);
      setOrderUnreadCounts({});
      listMemory.current.set(listQueryKey, { orders: uniqueOrders, meta: nextMeta });
      if (listMemory.current.size > 10) listMemory.current.delete(listMemory.current.keys().next().value);
      // Optional unread counts must not delay rendering the order list.
      void loadUnreadCounts(uniqueOrders.map(order => order._id)).then(counts => {
        if (isCurrent()) setOrderUnreadCounts(counts);
      });
    } catch (error) {
      if (isCurrent()) setOrdersError(error.response?.data?.message || 'Impossible de charger les commandes.');
    } finally {
      if (isCurrent()) setOrdersLoading(false);
    }
  }, [listQueryKey, loadUnreadCounts]);

  const loadCustomers = useCallback(async (query = '', signal) => {
    try {
      const { data } = await api.get('/orders/admin/customers', { params: { search: query.trim() }, signal });
      if (!signal?.aborted) setCustomerResults(Array.isArray(data) ? data : []);
    } catch (error) {
      if (!signal?.aborted) setCustomerResults([]);
    }
  }, []);

  const loadProducts = useCallback(async (query = '', signal) => {
    try {
      const { data } = await api.get('/orders/admin/products', { params: { search: query.trim() }, signal });
      if (!signal?.aborted) setProductResults(Array.isArray(data) ? data : []);
    } catch (error) {
      if (!signal?.aborted) setProductResults([]);
    }
  }, []);

  const refreshCommandCenterData = useCallback(async ({ invalidate = false } = {}) => {
    if (invalidate) listMemory.current.clear();
    await Promise.all([loadOrders(), loadStats()]);
  }, [loadOrders, loadStats]);
  refreshRef.current = refreshCommandCenterData;

  const focusOrder = useCallback(
    (orderId) => {
      const normalized = getOrderId(orderId);
      if (!normalized) return;
      if (searchParams.get('orderId') === normalized) return;
      setPage(1);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('orderId', normalized);
          return next;
        },
        { replace: true }
      );
    },
    [searchParams, setSearchParams]
  );

  const openOrderPreviewModal = useCallback(async (order) => {
    const targetOrderId = getOrderId(order?._id || order);
    if (!targetOrderId) return;
    previewRequest.current?.abort();
    const controller = new AbortController();
    previewRequest.current = controller;
    const current = () => previewRequest.current === controller && !controller.signal.aborted;
    setViewOrderOpen(true);
    setViewOrderData(null);
    setViewOrderError('');
    setViewOrderLoading(true);
    setEscrowAudit([]);
    setEscrowAuditLoading(false);
    try {
      const { data } = await api.get('/orders/admin', {
        params: { orderId: targetOrderId, page: 1, limit: 1 },
        signal: controller.signal,
        skipCache: true
      });
      if (!current()) return;
      const found = dedupeOrdersById(Array.isArray(data) ? data : data?.items || []).find(item => item._id === targetOrderId);
      if (!found) { setViewOrderError('Commande introuvable.'); return; }
      setViewOrderData(found);
      setDetailStatus(found.status || '');
      setDetailNote(found.trackingNote || '');
      if (String(found.paymentSource || '').toLowerCase() === 'pawapay' && Number(found.paidAmount || 0) > 0) {
        setEscrowAuditLoading(true);
        void api.get(`/orders/${targetOrderId}/escrow`, { signal: controller.signal, skipCache: true })
          .then(({ data }) => { if (current()) setEscrowAudit(Array.isArray(data?.audit) ? data.audit : []); })
          .catch(() => {})
          .finally(() => { if (current()) setEscrowAuditLoading(false); });
      }
    } catch (error) {
      if (current()) setViewOrderError(error.response?.data?.message || 'Impossible de charger cette commande.');
    } finally {
      if (current()) setViewOrderLoading(false);
    }
  }, []);

  const closeOrderPreview = useCallback(() => {
    previewRequest.current?.abort();
    setViewOrderOpen(false);
    setViewOrderData(null);
    setEscrowAudit([]);
  }, []);

  const openTimelineDrawer = useCallback(async (order) => {
    const targetOrderId = getOrderId(order?._id || order);
    if (!targetOrderId) return;
    timelineRequest.current?.abort();
    const controller = new AbortController();
    timelineRequest.current = controller;
    const current = () => timelineRequest.current === controller && !controller.signal.aborted;
    setTimelineOpen(true);
    setTimelineOrder(order && typeof order === 'object' ? order : null);
    setTimelineError('');
    setTimelineData(null);
    setTimelineLoading(true);
    try {
      const { data } = await api.get(`/orders/admin/${targetOrderId}/timeline`, { signal: controller.signal, skipCache: true });
      if (current()) setTimelineData(data || null);
    } catch (error) {
      if (current()) setTimelineError(error.response?.data?.message || 'Impossible de charger la timeline.');
    } finally {
      if (current()) setTimelineLoading(false);
    }
  }, []);

  const openActionModal = useCallback(
    (order, presetAction = 'add_admin_note') => {
      if (!order?._id) return;
      setActionOrder(order);
      setActionType(presetAction);
      setActionNote('');
      setActionReminderType('manual');
      setActionDelaySeverity('none');
      setActionError('');
      setActionModalOpen(true);
    },
    []
  );

  const submitAdminAction = useCallback(
    async (event) => {
      event.preventDefault();
      if (!actionOrder?._id) return;
      if (!isAdminUser && ADMIN_ONLY_ACTIONS.has(actionType)) {
        setActionError('Seuls les administrateurs peuvent forcer la livraison ou la fermeture.');
        return;
      }
      setActionSaving(true);
      setActionError('');
      try {
        await api.post(`/orders/admin/${actionOrder._id}/actions`, {
          action: actionType,
          note: actionNote.trim(),
          reminderType: actionReminderType,
          delaySeverity: actionDelaySeverity
        });
        showToast('Action admin appliquée.', { variant: 'success' });
        setActionModalOpen(false);
        await refreshRef.current?.({ invalidate: true });
        if (timelineOpen) {
          await openTimelineDrawer(actionOrder);
        }
      } catch (error) {
        const message = error.response?.data?.message || 'Impossible d’appliquer cette action.';
        setActionError(message);
        showToast(message, { variant: 'error' });
      } finally {
        setActionSaving(false);
      }
    },
    [
      actionOrder,
      actionType,
      actionNote,
      actionReminderType,
      actionDelaySeverity,
      isAdminUser,
      showToast,
      refreshCommandCenterData,
      timelineOpen,
      openTimelineDrawer
    ]
  );

  useEffect(() => {
    void loadStats();
    return () => statsRequest.current?.abort();
  }, [loadStats]);

  useEffect(() => {
    void loadOrders();
    return () => orderRequest.current?.abort();
  }, [loadOrders]);

  useEffect(() => {
    if (!createOpen) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => loadCustomers(customerQuery, controller.signal), 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [createOpen, customerQuery, loadCustomers]);

  useEffect(() => {
    if (!createOpen) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => loadProducts(productQuery, controller.signal), 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [createOpen, productQuery, loadProducts]);

  useEffect(() => {
    if (!assignOpen) return undefined;
    const controller = new AbortController();
    void loadDeliveryGuys(controller.signal);
    return () => controller.abort();
  }, [assignOpen, loadDeliveryGuys]);

  useEffect(() => () => { previewRequest.current?.abort(); timelineRequest.current?.abort(); }, []);

  useEffect(() => {
    if (ordersLoading || !orderIdFromUrl || !listReady) return;
    const el = document.getElementById(`order-${orderIdFromUrl}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [ordersLoading, orderIdFromUrl, listReady]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setPage(1);
      setSearchValue(searchDraft.trim());
    }, 400);
    return () => clearTimeout(handler);
  }, [searchDraft]);

  const handleUpdateOrder = async (orderId, payload) => {
    const targetOrderId = getOrderId(orderId);
    if (!targetOrderId || mutationBusy.current.has(targetOrderId)) return null;
    mutationBusy.current.add(targetOrderId);
    setEditingOrder(true);
    try {
      const { data } = await api.patch(`/orders/admin/${targetOrderId}`, payload);
      const updated = normalizeOrderForUi(data);
      if (!updated) return null;
      setViewOrderData(previous => previous?._id === targetOrderId ? { ...previous, ...updated } : previous);
      if (viewOrderData?._id === targetOrderId) {
        if (payload.status) setDetailStatus(updated.status);
        if (Object.hasOwn(payload, 'trackingNote')) setDetailNote(updated.trackingNote || '');
      }
      showToast('Commande mise à jour.', { variant: 'success' });
      // Server determines membership and counts (including overlapping legacy
      // states). Never remove a row by comparing a queue key to a raw status.
      await refreshRef.current?.({ invalidate: true });
      return updated;
    } catch (error) {
      appAlert(error.response?.data?.message || 'Impossible de mettre à jour la commande.');
      return null;
    } finally {
      mutationBusy.current.delete(targetOrderId);
      setEditingOrder(false);
    }
  };

  const releaseOrderEscrow = async () => {
    if (!viewOrderData?._id || escrowReleaseLoading) return;
    setEscrowReleaseLoading(true);
    try {
      const { data } = await api.post(`/orders/admin/${viewOrderData._id}/escrow/release`);
      const updated = normalizeOrderForUi(data?.order);
      if (updated) {
        setViewOrderData(updated);
        setOrders((previous) => previous.map((order) =>
          getOrderId(order) === getOrderId(updated) ? { ...order, ...updated } : order
        ));
      }
      showToast(data?.message || 'Fonds libérés au vendeur.', { variant: 'success' });
      const auditResponse = await api.get(`/orders/${viewOrderData._id}/escrow`);
      setEscrowAudit(Array.isArray(auditResponse.data?.audit) ? auditResponse.data.audit : []);
      await refreshRef.current?.({ invalidate: true });
    } catch (error) {
      showToast(error.response?.data?.message || 'Impossible de libérer les fonds.', { variant: 'error' });
    } finally {
      setEscrowReleaseLoading(false);
    }
  };

  const handleDeleteOrder = async (orderId) => {
    const targetOrderId = getOrderId(orderId);
    if (!targetOrderId) return;
    setDeleteLoading(true);
    try {
      await api.delete(`/orders/admin/${targetOrderId}`);
      setDeleteOrder(null);
      closeOrderPreview();
      await refreshRef.current?.({ invalidate: true });
    } catch (error) {
      appAlert(error.response?.data?.message || 'Impossible de supprimer la commande.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleCreateOrder = async (e) => {
    e.preventDefault();
    if (!selectedCustomer || selectedProducts.length === 0) return;
    setCreateLoading(true);
    setCreateError('');
    setCreateSuccess('');
    try {
      await api.post('/orders/admin', {
        customerId: selectedCustomer._id,
        deliveryAddress: newOrder.deliveryAddress.trim(),
        deliveryCity: newOrder.deliveryCity,
        trackingNote: newOrder.trackingNote.trim(),
        items: selectedProducts.map(({ product, quantity }) => ({
          productId: product._id,
          quantity
        }))
      });
      setCreateSuccess('Commande créée avec succès.');
      setSelectedCustomer(null);
      setSelectedProducts([]);
      setNewOrder({
        deliveryAddress: '',
        deliveryCity: defaultDeliveryCity,
        trackingNote: ''
      });
      setCreateOpen(false);
      await refreshRef.current?.({ invalidate: true });
    } catch (error) {
      setCreateError(error.response?.data?.message || "Impossible de créer la commande.");
    } finally {
      setCreateLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedCustomer) return;
    setNewOrder((prev) => ({
      ...prev,
      deliveryAddress: selectedCustomer.address || prev.deliveryAddress || '',
      deliveryCity: selectedCustomer.city || prev.deliveryCity || defaultDeliveryCity
    }));
  }, [defaultDeliveryCity, selectedCustomer]);

  useEffect(() => {
    if (!cityOptions.length) return;
    setNewOrder((prev) => {
      if (prev.deliveryCity && cityOptions.includes(prev.deliveryCity)) return prev;
      return { ...prev, deliveryCity: defaultDeliveryCity };
    });
  }, [cityOptions, defaultDeliveryCity]);

  useEffect(() => {
    if (!createOpen) {
      setCreateError('');
      setCreateSuccess('');
    }
  }, [createOpen]);

  useEffect(() => {
    if (!assignOpen) {
      setAssignError('');
      setAssignSaving(false);
    }
  }, [assignOpen]);

  useEffect(() => {
    if (!actionModalOpen) {
      setActionSaving(false);
      setActionError('');
    }
  }, [actionModalOpen]);

  useEffect(() => {
    if (!viewOrderOpen) {
      setViewOrderLoading(false);
      setViewOrderError('');
    }
  }, [viewOrderOpen]);

  const previewOrderItems = viewOrderData ? getOrderItems(viewOrderData) : [];
  const previewComputedTotal = previewOrderItems.reduce((sum, item) => {
    const price = Number(item.snapshot?.price || item.product?.price || 0);
    const qty = Number(item.quantity || 1);
    return sum + price * qty;
  }, 0);
  const previewOrderTotal = Number(viewOrderData?.totalAmount ?? previewComputedTotal);
  const previewPaidAmount = Number(viewOrderData?.paidAmount || 0);
  const previewRemainingAmount =
    viewOrderData?.remainingAmount != null
      ? Number(viewOrderData.remainingAmount)
      : Math.max(0, previewOrderTotal - previewPaidAmount);

  const availableAdminActions = [
    { value: 'add_admin_note', label: 'Ajouter une note admin' },
    { value: 'trigger_manual_reminder', label: 'Déclencher un rappel manuel' },
    { value: 'override_delay_status', label: 'Override statut de retard' },
    ...(isAdminUser
      ? [
          { value: 'force_mark_delivered', label: 'Forcer marquage livré' },
          { value: 'force_close_order', label: 'Forcer clôture commande' }
        ]
      : [])
  ];

  return (
    <div data-admin-orders-workspace className="min-h-screen bg-[#f7f6f4] text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <div className="mx-auto max-w-7xl min-w-0 space-y-3 px-3 py-4 sm:space-y-4 sm:px-6 sm:py-6">
        <header className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-[26px] font-bold leading-tight tracking-tight sm:text-[30px]">Commandes</h1>
              <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">Traitez d’abord les commandes qui nécessitent une action.</p>
            </div>
            <button type="button" onClick={() => refreshCommandCenterData()} disabled={ordersLoading || statsLoading}
              aria-label="Actualiser les commandes"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-neutral-200 bg-white text-neutral-700 disabled:opacity-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200">
              <ArrowPathIcon className={`h-5 w-5 ${listTransitioning || statsLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {isAdminUser && <button type="button" onClick={openCreateModal}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#e75b00] px-3 text-sm font-semibold text-white">
              <PlusIcon className="h-4 w-4" /> Créer une commande
            </button>}
            <button type="button" onClick={exportToExcel}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 text-sm font-semibold dark:border-neutral-800 dark:bg-neutral-900">
              <TableCellsIcon className="h-4 w-4" /> Export Excel
            </button>
            <Link to="/admin" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 text-sm font-semibold dark:border-neutral-800 dark:bg-neutral-900">
              <ArrowLeftIcon className="h-4 w-4" /> Admin
            </Link>
          </div>
        </header>

        <section aria-label="Indicateurs de commandes" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {KPI_ITEMS.map(item => <button key={item.value} type="button" onClick={() => setStatusFilter(item.value)}
            aria-pressed={statusFilter === item.value}
            className="min-w-0 rounded-xl border border-neutral-200 bg-white p-3 text-left focus:ring-2 focus:ring-orange-500 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300">{item.label}</span>
            <span className={`mt-1 block text-2xl font-bold tabular-nums ${item.tone}`}>{formatCount(visibleStats?.queueCounts?.[item.value])}</span>
            <span className="mt-1 block text-[11px] leading-snug text-neutral-500 dark:text-neutral-400">{item.description}</span>
          </button>)}
        </section>
        {statsError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{statsError}</p>}
        {(visibleStats?.queueCounts?.incidents ?? 0) > 0 && (
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200 bg-[#fff4e8] p-3 dark:border-orange-800 dark:bg-orange-950/40">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-orange-900 dark:text-orange-200">{formatCount(visibleStats.queueCounts.incidents)} commande(s) nécessitent une attention</p>
              <p className="mt-1 text-xs text-orange-800 dark:text-orange-300">Retards signalés, tranches en retard ou litiges à examiner.</p>
            </div>
            <button type="button" onClick={() => setStatusFilter('incidents')} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-bold text-orange-800 dark:text-orange-200">Voir <ChevronRightIcon className="h-4 w-4" /></button>
          </section>
        )}
        {orderIdFromUrl && (
          <section className="flex items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-sm">Commande ciblée #{orderIdFromUrl.slice(-6)}</span>
            <button type="button" className="touch-target min-h-11 text-sm font-semibold text-orange-700 dark:text-orange-300" onClick={() => setSearchParams(prev => { const next = new URLSearchParams(prev); next.delete('orderId'); return next; }, { replace: true })}>Retour à la liste</button>
          </section>
        )}

        <section className="min-w-0 rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
          <nav aria-label="Files de commandes" className="grid grid-cols-4 border-b border-neutral-200 px-2 dark:border-neutral-800 sm:max-w-lg sm:px-3">
            {QUEUE_TABS.map(tab => {
              const active = statusFilter === tab.value || tab.groups.includes(statusFilter);
              return <button key={tab.value} type="button" aria-pressed={active} onClick={() => setStatusFilter(tab.value)}
                className={`min-h-[44px] whitespace-nowrap border-b-2 px-1 text-xs font-semibold sm:text-sm ${active ? 'border-[#e75b00] text-orange-700 dark:text-orange-300' : 'border-transparent text-neutral-600 dark:text-neutral-400'}`}>
                {tab.label}
              </button>;
            })}
          </nav>
          <div className="space-y-2 p-3">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <MagnifyingGlassIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input type="search" aria-label="Rechercher une commande" placeholder="Référence, client, boutique…"
                value={searchDraft} maxLength={200} onChange={event => { setSearchDraft(event.target.value); }}
                className="touch-target min-h-11 w-full rounded-lg border border-neutral-200 bg-white pl-9 pr-2 text-sm dark:border-neutral-700 dark:bg-neutral-950" />
            </div>
            <button type="button" aria-expanded={advancedFilterOpen} onClick={() => setAdvancedFilterOpen(prev => !prev)}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-neutral-200 px-2.5 text-sm font-semibold dark:border-neutral-700">
              <FunnelIcon className="h-4 w-4" /> Filtres
              {(cityFilter || shopFilter || dateFromFilter || dateToFilter || delayedOnly || deliveryModeFilter || paymentTypeFilter || priorityFilter || !ADMIN_ORDER_GROUPS.has(statusFilter) && statusFilter !== 'all') && <span className="h-2 w-2 rounded-full bg-orange-600" />}
            </button>
          </div>
          {advancedFilterOpen && (
            <div className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3 sm:grid-cols-2 xl:grid-cols-4 dark:border-neutral-800 dark:bg-neutral-950">
              <select aria-label="Statut exact" value={ADMIN_ORDER_GROUPS.has(statusFilter) ? '' : statusFilter === 'all' ? '' : statusFilter}
                onChange={e => setStatusFilter(e.target.value || 'all')}
                className="touch-target min-h-11 min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-sm dark:border-neutral-700 dark:bg-neutral-900">
                <option value="">Tous les statuts exacts</option>
                {Object.entries(STATUS_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
              </select>
              <select
                value={cityFilter}
                aria-label="Ville"
                onChange={(e) => { setPage(1); setCityFilter(e.target.value); }}
                className="touch-target min-h-11 min-w-0 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm dark:border-neutral-700 dark:bg-neutral-900"
              >
                <option value="">Toutes les villes</option>
                {filterCityOptions.map((city) => (
                  <option key={city} value={city}>{city}</option>
                ))}
              </select>
              <input
                type="text"
                value={shopFilter}
                onChange={(e) => { setPage(1); setShopFilter(e.target.value); }}
                placeholder="Boutique (nom ou ID)"
                className="touch-target min-h-11 min-w-0 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm dark:border-neutral-700 dark:bg-neutral-900"
              />
              <select
                value={deliveryModeFilter}
                aria-label="Mode de livraison"
                onChange={(e) => { setPage(1); setDeliveryModeFilter(e.target.value); }}
                className="touch-target min-h-11 min-w-0 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm dark:border-neutral-700 dark:bg-neutral-900"
              >
                <option value="">Mode livraison (tous)</option>
                <option value="DELIVERY">Livraison</option>
                <option value="PICKUP">Récupérer en boutique</option>
              </select>
              <select
                value={paymentTypeFilter}
                aria-label="Type de paiement"
                onChange={(e) => { setPage(1); setPaymentTypeFilter(e.target.value); }}
                className="touch-target min-h-11 min-w-0 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm dark:border-neutral-700 dark:bg-neutral-900"
              >
                <option value="">Paiement (tous)</option>
                <option value="full">Comptant</option>
                <option value="installment">Paiement par tranche</option>
              </select>
              <select
                value={priorityFilter}
                aria-label="Priorité"
                onChange={(e) => { setPage(1); setPriorityFilter(e.target.value); }}
                className="touch-target min-h-11 min-w-0 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm dark:border-neutral-700 dark:bg-neutral-900"
              >
                <option value="">Priorité (toutes)</option>
                <option value="LOW">Basse</option>
                <option value="MEDIUM">Moyenne</option>
                <option value="HIGH">Haute</option>
                <option value="CRITICAL">Critique</option>
              </select>
              <input
                type="date"
                value={dateFromFilter}
                aria-label="Date de début"
                onChange={(e) => { setPage(1); setDateFromFilter(e.target.value); }}
                className="touch-target min-h-11 min-w-0 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm dark:border-neutral-700 dark:bg-neutral-900"
              />
              <input
                type="date"
                value={dateToFilter}
                aria-label="Date de fin"
                onChange={(e) => { setPage(1); setDateToFilter(e.target.value); }}
                className="touch-target min-h-11 min-w-0 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm dark:border-neutral-700 dark:bg-neutral-900"
              />
              <label className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-neutral-700 cursor-pointer dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200">
                <input
                  type="checkbox"
                  checked={delayedOnly}
                  onChange={(e) => { setPage(1); setDelayedOnly(e.target.checked); }}
                  className="rounded"
                />
                Retards seulement
              </label>
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  setStatusFilter('all');
                  setCityFilter('');
                  setShopFilter('');
                  setDateFromFilter('');
                  setDateToFilter('');
                  setDeliveryModeFilter('');
                  setPaymentTypeFilter('');
                  setPriorityFilter('');
                  setDelayedOnly(false);
                }}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm font-semibold text-neutral-700 min-h-11 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
              >
                Réinitialiser les filtres
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setStatusFilter('all')} aria-pressed={statusFilter === 'all'}
              className={`touch-target min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${statusFilter === 'all' ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900' : 'border-neutral-200 dark:border-neutral-700'}`}>Toutes</button>
            <button type="button" onClick={() => setStatusFilter('to_process')}
              aria-pressed={statusFilter === 'to_process'}
              className={`touch-target min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${statusFilter === 'to_process' ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900' : 'border-neutral-200 dark:border-neutral-700'}`}>À traiter {formatCount(visibleStats?.queueCounts?.to_process)}</button>
            {[['DELIVERY', 'Livraison'], ['PICKUP', 'Retrait']].map(([value, label]) => <button key={value} type="button" aria-pressed={deliveryModeFilter === value}
              onClick={() => { setPage(1); setDeliveryModeFilter(prev => prev === value ? '' : value); }}
              className={`touch-target min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${deliveryModeFilter === value ? 'border-orange-600 bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-200' : 'border-neutral-200 dark:border-neutral-700'}`}>{label}</button>)}
            <button type="button" aria-pressed={paymentTypeFilter === 'installment'} onClick={() => { setPage(1); setPaymentTypeFilter(prev => prev === 'installment' ? '' : 'installment'); }}
              className={`touch-target min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${paymentTypeFilter === 'installment' ? 'border-orange-600 bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-200' : 'border-neutral-200 dark:border-neutral-700'}`}>Tranches</button>
            {['new','prepare','delivery'].includes(statusFilter) && <span className="flex items-center gap-1 rounded-lg bg-orange-50 px-2 py-2 text-xs font-semibold text-orange-800 dark:bg-orange-950 dark:text-orange-200">{KPI_ITEMS.find(item=>item.value===statusFilter)?.label}</span>}
          </div>
          </div>
        </section>

      {createOpen && (
        <BaseModal
          isOpen={createOpen}
          onClose={() => setCreateOpen(false)}
          size="full"
          panelClassName="ui-card ui-card-lg max-h-[85dvh] overflow-auto p-4 shadow-sm sm:max-w-5xl sm:p-6"
          ariaLabel="Créer une commande"
        >
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2 text-gray-900 font-semibold text-lg">
                <PlusIcon className="w-5 h-5 text-green-600" />
                Créer une commande
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-9 w-9 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-700 hover:border-gray-300"
                aria-label="Fermer"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>

            <form className="space-y-4" onSubmit={handleCreateOrder}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-600 flex items-center gap-2">
                    <UserIcon className="h-4 w-4" />
                    Client
                  </label>
                  <div className="relative">
                    <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 h-4 w-4" />
                    <input
                      type="text"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                      placeholder="Recherche client"
                      value={customerQuery}
                      onChange={(e) => {
                        setCustomerQuery(e.target.value);
                      }}
                    />
                  </div>
                  <div className="max-h-40 overflow-auto border border-gray-100 rounded-xl divide-y divide-gray-100">
                    {customerResults.map((customer) => (
                      <button
                        type="button"
                        key={customer._id}
                        onClick={() => setSelectedCustomer(customer)}
                        className={`w-full text-left px-3 py-2 text-sm flex flex-col ${
                          selectedCustomer?._id === customer._id ? 'bg-neutral-50 text-neutral-700' : 'hover:bg-gray-50'
                        }`}
                      >
                        <span className="font-semibold">{customer.name}</span>
                        <span className="text-xs text-gray-500">{customer.email}</span>
                        <span className="text-xs text-gray-500">{customer.phone}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-600 flex items-center gap-2">
                    <CubeIcon className="h-4 w-4" />
                    Produit
                  </label>
                  <div className="relative">
                    <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 h-4 w-4" />
                    <input
                      type="text"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                      placeholder="Recherche produit"
                      value={productQuery}
                      onChange={(e) => {
                        setProductQuery(e.target.value);
                      }}
                    />
                  </div>
                  <div className="max-h-40 overflow-auto border border-gray-100 rounded-xl divide-y divide-gray-100">
                    {productResults.map((product) => {
                      const alreadySelected = selectedProducts.some((item) => item.product._id === product._id);
                      return (
                        <div
                          key={product._id}
                          className="px-3 py-2 text-sm flex flex-col gap-1 hover:bg-gray-50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <span className="font-semibold text-gray-900">{product.title}</span>
                              <span className="block text-xs text-gray-500">
                                {formatCurrency(product.price || 0)} •{' '}
                                {product.user?.shopName || product.user?.name || 'Boutique'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => addProductToSelection(product)}
                              disabled={alreadySelected}
                              className={`px-2 py-1 text-xs rounded-full border ${
                                alreadySelected
                                  ? 'border-gray-200 text-gray-400 cursor-not-allowed'
                                  : 'border-neutral-200 text-neutral-600 hover:bg-neutral-50'
                              }`}
                            >
                              {alreadySelected ? 'Ajouté' : 'Ajouter'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {selectedProducts.length > 0 && (
                    <div className="ui-card-soft-separator mt-4 space-y-2 rounded-2xl border border-gray-100 p-3">
                      <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">
                        Produits sélectionnés
                      </p>
                      {selectedProducts.map(({ product, quantity }) => (
                        <div
                          key={product._id}
                          className="ui-card-soft-separator flex items-center gap-3 rounded-xl border border-gray-100 px-3 py-2 text-sm"
                        >
                          <div className="flex-1">
                            <p className="font-medium text-gray-900">{product.title}</p>
                            <p className="text-xs text-gray-500">
                              {formatCurrency(product.price || 0)}
                            </p>
                          </div>
                          <input
                            type="number"
                            min={1}
                            value={quantity}
                            onChange={(e) => updateSelectedProductQuantity(product._id, e.target.value)}
                            className="ui-input w-16 rounded-lg px-2 py-1 text-center text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => removeProductFromSelection(product._id)}
                            className="text-xs text-red-600 hover:text-red-500"
                          >
                            Retirer
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-700 flex items-center gap-2">
                    <MapPinIcon className="h-4 w-4" />
                    Adresse de livraison *
                  </label>
                  <textarea
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                    rows={3}
                    value={newOrder.deliveryAddress}
                    onChange={(e) => setNewOrder((prev) => ({ ...prev, deliveryAddress: e.target.value }))}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-700 flex items-center gap-2">
                    <TruckIcon className="h-4 w-4" />
                    Ville de livraison *
                  </label>
                  <select
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                    value={newOrder.deliveryCity}
                    onChange={(e) => setNewOrder((prev) => ({ ...prev, deliveryCity: e.target.value }))}
                  >
                    {orderCityOptions.length === 0 && (
                      <option value="">Aucune ville configurée</option>
                    )}
                    {orderCityOptions.map((city) => (
                      <option key={city} value={city}>
                        {city}
                      </option>
                    ))}
                  </select>
                  <label className="text-sm font-medium text-gray-700 flex items-center gap-2">
                    <ArrowPathIcon className="h-4 w-4" />
                    Note de suivi
                  </label>
                  <textarea
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                    rows={2}
                    value={newOrder.trackingNote}
                    onChange={(e) => setNewOrder((prev) => ({ ...prev, trackingNote: e.target.value }))}
                  />
                </div>
              </div>

              {createError && <p className="text-sm text-red-600">{createError}</p>}
              {createSuccess && <p className="text-sm text-green-600">{createSuccess}</p>}

              <button
                type="submit"
                disabled={
                  createLoading ||
                  !selectedCustomer ||
                  selectedProducts.length === 0 ||
                  !newOrder.deliveryAddress.trim()
                }
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-neutral-600 text-white px-4 py-2 text-sm font-semibold hover:bg-neutral-700 disabled:opacity-50"
              >
                <PlusIcon className="h-4 w-4" />
                Ajouter la commande
              </button>
            </form>
        </BaseModal>
      )}

      {assignOpen && (
        <BaseModal
          isOpen={assignOpen}
          onClose={closeAssignModal}
          size="sm"
          panelClassName="ui-card ui-card-lg p-6 shadow-sm sm:max-w-md"
          ariaLabel="Assigner un livreur"
        >
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <p className="text-xs uppercase tracking-wide text-gray-500">Assigner un livreur</p>
                <h3 className="text-lg font-semibold text-gray-900">
                  Commande #{assignOrder?._id?.slice(-6)}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeAssignModal}
                className="h-9 w-9 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-700 hover:border-gray-300"
                aria-label="Fermer"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium text-gray-700 flex items-center gap-2">
                  <TruckIcon className="h-4 w-4" />
                  Livreur
                </label>
                <select
                  value={assignDeliveryGuyId}
                  onChange={(e) => setAssignDeliveryGuyId(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                  disabled={deliveryGuysLoading || assignSaving}
                >
                  <option value="">Assigner un livreur</option>
                  {deliveryGuys.map((deliveryGuy) => (
                    <option key={deliveryGuy._id} value={deliveryGuy._id}>
                      {deliveryGuy.fullName || deliveryGuy.name}
                    </option>
                  ))}
                </select>
                {deliveryGuysError && (
                  <p className="mt-2 text-xs text-red-500">{deliveryGuysError}</p>
                )}
                {assignDeliveryGuyId ? (
                  <div className="mt-2 flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5">
                    {(() => {
                      const selectedDeliveryGuy = deliveryGuys.find(
                        (entry) => String(entry._id) === String(assignDeliveryGuyId)
                      );
                      if (!selectedDeliveryGuy) return null;
                      return (
                        <>
                          <div className="h-7 w-7 overflow-hidden rounded-full bg-gray-200">
                            {resolveDeliveryGuyProfileImage(selectedDeliveryGuy) ? (
                              <img
                                src={resolveDeliveryGuyProfileImage(selectedDeliveryGuy)}
                                alt={selectedDeliveryGuy.name || selectedDeliveryGuy.fullName || 'Livreur'}
                                className="h-full w-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[10px] font-semibold text-gray-600">
                                {String(selectedDeliveryGuy.name || selectedDeliveryGuy.fullName || 'L')
                                  .charAt(0)
                                  .toUpperCase()}
                              </div>
                            )}
                          </div>
                          <div className="text-xs text-gray-700">
                            {selectedDeliveryGuy.name || selectedDeliveryGuy.fullName || 'Livreur'}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                ) : null}
                {assignError && <p className="mt-2 text-xs text-red-500">{assignError}</p>}
              </div>

              <button
                type="button"
                onClick={async () => {
                  if (!assignOrder?._id) return;
                  setAssignSaving(true);
                  setAssignError('');
                  const updated = await handleUpdateOrder(assignOrder._id, {
                    deliveryGuyId: assignDeliveryGuyId
                  });
                  if (updated) {
                    closeAssignModal();
                  } else {
                    setAssignError('Impossible de mettre à jour le livreur.');
                    setAssignSaving(false);
                  }
                }}
                disabled={assignSaving}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-neutral-600 text-white px-4 py-2 text-sm font-semibold hover:bg-neutral-700 disabled:opacity-50"
              >
                {assignSaving ? 'Mise à jour...' : 'Enregistrer'}
              </button>
            </div>
        </BaseModal>
      )}

      {viewOrderOpen && (
        <BaseModal
          isOpen={viewOrderOpen}
          onClose={() => { if (!editingOrder && !escrowReleaseLoading) closeOrderPreview(); }}
          closeOnBackdrop={!editingOrder && !escrowReleaseLoading}
          size="lg"
          panelClassName="ui-card ui-card-lg max-h-[85dvh] overflow-auto p-4 shadow-sm sm:max-w-2xl sm:p-6"
          ariaLabel="Aperçu commande"
        >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Aperçu commande</p>
                <h3 className="text-lg font-semibold text-gray-900">
                  {viewOrderData?._id ? `#${viewOrderData._id.slice(-6)}` : 'Chargement...'}
                </h3>
                {viewOrderData?.status && (
                  <span className={`mt-2 inline-flex rounded-full px-2 py-1 text-xs font-semibold ${STATUS_CLASSES[viewOrderData.status] || STATUS_CLASSES.pending}`}>
                    {STATUS_LABELS[viewOrderData.status] || viewOrderData.status}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={closeOrderPreview}
                disabled={editingOrder || escrowReleaseLoading}
                className="touch-target flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:border-gray-300 hover:text-gray-700"
                aria-label="Fermer aperçu commande"
              >
                <XMarkIcon className="h-4 w-4" />
              </button>
            </div>

            {viewOrderLoading ? (
              <p className="text-sm text-gray-500">Chargement de la commande…</p>
            ) : viewOrderError ? (
              <p className="text-sm text-red-600">{viewOrderError}</p>
            ) : !viewOrderData ? (
              <p className="text-sm text-gray-500">Aucune donnée de commande.</p>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-gray-100 bg-gray-50 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Client</p>
                    <p className="mt-1 text-sm font-semibold text-gray-900">{viewOrderData.customer?.name || 'Client'}</p>
                    <p className="text-xs text-gray-600">{viewOrderData.customer?.phone || '—'}</p>
                    <p className="text-xs text-gray-600">{viewOrderData.customer?.email || '—'}</p>
                  </div>
                  <div className="rounded-xl border border-gray-100 bg-gray-50 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Livraison</p>
                    <p className="mt-1 text-sm text-gray-800">{viewOrderData.deliveryAddress || 'Adresse non renseignée'}</p>
                    <p className="text-xs text-gray-600">{viewOrderData.deliveryCity || 'Ville non renseignée'}</p>
                    {false && viewOrderData.deliveryCode ? (
                      <p className="mt-1 text-xs font-semibold text-neutral-700">Code: {viewOrderData.deliveryCode}</p>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-xl border border-gray-100 bg-white p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Articles</p>
                  <div className="mt-2 space-y-2">
                    {previewOrderItems.map((item, index) => (
                      <div
                        key={`${viewOrderData._id}-${item.product || item.snapshot?.title || index}`}
                        className="rounded-lg border border-gray-100 px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-gray-900">{item.snapshot?.title || 'Produit'}</p>
                          <p className="text-xs text-gray-600">
                            x{Number(item.quantity || 1)} · {formatCurrency(item.unitPrice ?? item.snapshot?.price ?? 0)}
                          </p>
                        </div>
                        <SelectedAttributesList
                          selectedAttributes={item.selectedAttributes}
                          compact
                          className="mt-1"
                        />
                      </div>
                    ))}
                    {previewOrderItems.length === 0 && (
                      <p className="text-xs text-gray-500">Aucun article sur cette commande.</p>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 text-sm text-gray-700">
                  <p>
                    Total: <span className="font-semibold text-gray-900">{formatCurrency(previewOrderTotal)}</span>
                  </p>
                  <p>
                    Acompte: <span className="font-semibold text-gray-900">{formatCurrency(previewPaidAmount)}</span>
                  </p>
                  <p>
                    Reste: <span className="font-semibold text-gray-900">{formatCurrency(previewRemainingAmount)}</span>
                  </p>
                  <p className="mt-1 text-xs text-gray-600">
                    Créée le{' '}
                    {viewOrderData.createdAt
                      ? new Date(viewOrderData.createdAt).toLocaleString('fr-FR')
                      : 'Date inconnue'}
                  </p>
                </div>

                {Number(viewOrderData.cashCollectedAmount || 0) > 0 && <p className="text-sm">Espèces reçues : {formatCurrency(viewOrderData.cashCollectedAmount)} · Total réglé : {formatCurrency(Number(viewOrderData.paidAmount || 0) + Number(viewOrderData.cashCollectedAmount || 0))}</p>}
                {String(viewOrderData.paymentSource || '').toLowerCase() === 'pawapay' && Number(viewOrderData.paidAmount || 0) > 0 ? (
                  <div className="rounded-xl border border-orange-200 bg-orange-50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-orange-700">Escrow HDMarket</p>
                        <p className="mt-1 text-sm font-black text-orange-950">
                          {viewOrderData.escrowStatus || 'Statut inconnu'} · {formatCurrency(viewOrderData.escrowAmount || viewOrderData.paidAmount)}
                        </p>
                      </div>
                      {['DELIVERED', 'WAITING_BUYER_CONFIRMATION'].includes(viewOrderData.escrowStatus) ? (
                        <button
                          type="button"
                          onClick={releaseOrderEscrow}
                          disabled={escrowReleaseLoading || editingOrder}
                          className="min-h-10 rounded-xl bg-orange-600 px-4 text-xs font-black text-white disabled:opacity-60"
                        >
                          {escrowReleaseLoading ? 'Libération…' : 'Libérer manuellement'}
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-3 border-t border-orange-200 pt-2">
                      <p className="text-[11px] font-black uppercase tracking-wide text-orange-700">Journal sécurisé</p>
                      {escrowAuditLoading ? (
                        <p className="mt-1 text-xs text-orange-800">Chargement…</p>
                      ) : escrowAudit.length ? (
                        <ul className="mt-1 space-y-1">
                          {escrowAudit.slice(-5).reverse().map((entry) => (
                            <li key={entry._id} className="text-xs text-orange-900">
                              {entry.action} · {new Date(entry.createdAt).toLocaleString('fr-FR')}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-xs text-orange-800">Aucun événement enregistré.</p>
                      )}
                    </div>
                  </div>
                ) : null}

                <section className="space-y-3 rounded-xl border border-neutral-200 p-3">
                  <h4 className="font-semibold text-sm">Gestion de la commande</h4>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                    <span className={`rounded-md px-2 py-1 ${PAYMENT_TONES[getAdminPaymentBadge(viewOrderData).tone]}`}>{getAdminPaymentBadge(viewOrderData).label}</span>
                    <span className="rounded-md bg-neutral-100 px-2 py-1 text-neutral-700">{getAdminDeliveryModeLabel(viewOrderData)}</span>
                    {viewOrderData.paymentType === 'installment' && viewOrderData.installmentSaleStatus && <span className="rounded-md bg-neutral-100 px-2 py-1 text-neutral-700">Traitement : {getAdminFulfillmentLabel(viewOrderData, STATUS_LABELS)}</span>}
                  </div>
                  <label className="block text-sm font-medium">Statut de la commande
                    <select aria-label="Modifier le statut" value={detailStatus} onChange={e=>setDetailStatus(e.target.value)}
                      className="mt-1 min-h-11 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm">
                      {Object.entries(STATUS_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                  </label>
                  <button type="button" disabled={editingOrder || escrowReleaseLoading || detailStatus === viewOrderData.status || !detailStatus}
                    onClick={() => handleUpdateOrder(viewOrderData._id, { status: detailStatus })}
                    className="touch-target min-h-11 rounded-lg border border-neutral-200 px-3 text-sm font-semibold disabled:opacity-50">Enregistrer le statut</button>
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 p-2">
                    <span className="min-w-0 break-words text-sm">Livreur : {viewOrderData.deliveryGuy?.name || 'Non assigné'}</span>
                    <button type="button" disabled={editingOrder || escrowReleaseLoading} onClick={() => { openAssignModal(viewOrderData); closeOrderPreview(); }}
                      className="touch-target min-h-11 shrink-0 rounded-lg border bg-white px-3 text-sm font-semibold">Changer</button>
                  </div>
                  <label className="block text-sm font-medium">Note de suivi
                    <textarea aria-label="Note de suivi" rows={3} value={detailNote} onChange={e=>setDetailNote(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-neutral-200 bg-white p-2 text-sm" />
                  </label>
                  <button type="button" disabled={editingOrder || escrowReleaseLoading || detailNote === (viewOrderData.trackingNote || '')}
                    onClick={() => handleUpdateOrder(viewOrderData._id, { trackingNote: detailNote.trim() })}
                    className="touch-target min-h-11 rounded-lg border border-neutral-200 px-3 text-sm font-semibold disabled:opacity-50">Enregistrer la note</button>
                  {extractOrderSellers(viewOrderData).length > 0 && <div className="space-y-1 text-xs">
                    <p className="font-semibold">Vendeurs</p>
                    {extractOrderSellers(viewOrderData).map((seller, index) => seller.sellerId
                      ? <Link key={index} to={buildShopPath({ _id: seller.sellerId })} {...externalLinkProps} className="block break-words font-semibold text-orange-700">{seller.sellerName}</Link>
                      : <span key={index} className="block break-words">{seller.sellerName}</span>)}
                  </div>}
                  {viewOrderData.status === 'cancelled' && <div className="rounded-lg bg-red-50 p-2 text-sm text-red-800">
                    Commande annulée{viewOrderData.cancellationReason ? ` : ${viewOrderData.cancellationReason}` : ''}
                    {viewOrderData.cancelledAt && <div>{new Date(viewOrderData.cancelledAt).toLocaleDateString('fr-FR')}</div>}
                  </div>}
                  <div className="grid grid-cols-2 gap-2">
                    <OrderChat order={viewOrderData} buttonText="Chat" unreadCount={orderUnreadCounts[viewOrderData._id] || 0} />
                    <button type="button" onClick={() => openOrderPdf(viewOrderData)} className="touch-target min-h-11 rounded-lg border border-neutral-200 text-sm font-semibold">PDF</button>
                  </div>
                  <button type="button" disabled={editingOrder || escrowReleaseLoading} onClick={() => { setDeleteOrder(viewOrderData); closeOrderPreview(); }}
                    className="touch-target min-h-11 w-full rounded-lg border border-red-200 px-3 text-sm font-semibold text-red-700">Supprimer la commande</button>
                </section>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    disabled={editingOrder || escrowReleaseLoading}
                    onClick={() => {
                      focusOrder(viewOrderData._id);
                      closeOrderPreview();
                    }}
                    className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    Aller dans la liste
                  </button>
                  <button
                    type="button"
                    disabled={editingOrder || escrowReleaseLoading}
                    onClick={() => {
                      const current = viewOrderData;
                      closeOrderPreview();
                      void openTimelineDrawer(current);
                    }}
                    className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    Ouvrir timeline
                  </button>
                  <button
                    type="button"
                    disabled={editingOrder || escrowReleaseLoading}
                    onClick={() => {
                      openActionModal(viewOrderData);
                      closeOrderPreview();
                    }}
                    className="rounded-xl bg-neutral-900 px-3 py-2 text-sm font-semibold text-white hover:bg-neutral-800"
                  >
                    Action admin
                  </button>
                </div>
              </div>
            )}
        </BaseModal>
      )}

      {deleteOrder && (
        <BaseModal
          isOpen={Boolean(deleteOrder)}
          onClose={() => {
            if (!deleteLoading) setDeleteOrder(null);
          }}
          closeOnBackdrop={!deleteLoading}
          size="sm"
          panelClassName="ui-card ui-card-lg p-6 shadow-sm sm:max-w-sm"
          ariaLabel="Supprimer la commande"
        >
            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                <TrashIcon className="h-6 w-6" />
              </div>
              <div className="text-left">
                <h3 className="text-lg font-semibold text-gray-900">Supprimer la commande</h3>
                <p className="text-sm text-gray-600">
                  Commande #{deleteOrder._id?.slice(-6)} — {deleteOrder.customer?.name || 'Client'}
                </p>
              </div>
            </div>
            <p className="text-sm text-gray-600 mb-6">
              Cette action est irréversible. La commande et ses messages seront définitivement supprimés.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => !deleteLoading && setDeleteOrder(null)}
                disabled={deleteLoading}
                className="flex-1 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => handleDeleteOrder(deleteOrder._id)}
                disabled={deleteLoading}
                className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleteLoading ? 'Suppression...' : 'Supprimer'}
              </button>
            </div>
        </BaseModal>
      )}

      {actionModalOpen && (
        <BaseModal
          isOpen={actionModalOpen}
          onClose={() => {
            if (!actionSaving) setActionModalOpen(false);
          }}
          closeOnBackdrop={!actionSaving}
          size="md"
          panelClassName="ui-card ui-card-lg p-5 shadow-sm sm:max-w-lg sm:p-6"
          ariaLabel="Action administrative commande"
        >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Action admin</p>
                <h3 className="text-lg font-semibold text-gray-900">
                  Commande #{actionOrder?._id?.slice(-6)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !actionSaving && setActionModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:border-gray-300 hover:text-gray-700"
                aria-label="Fermer"
              >
                <XMarkIcon className="h-4 w-4" />
              </button>
            </div>
            {!isAdminUser && (
              <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Compte manager: actions de forçage désactivées.
              </div>
            )}
            <form className="space-y-3" onSubmit={submitAdminAction}>
              <div className="space-y-1">
                <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">Type d’action</label>
                <select
                  value={actionType}
                  onChange={(e) => setActionType(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                  disabled={actionSaving}
                >
                  {availableAdminActions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              {actionType === 'trigger_manual_reminder' && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">Type de rappel</label>
                  <select
                    value={actionReminderType}
                    onChange={(e) => setActionReminderType(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                    disabled={actionSaving}
                  >
                    <option value="manual">Manual</option>
                    <option value="seller">Seller</option>
                    <option value="buyer_confirmation">Buyer confirmation</option>
                    <option value="review">Review</option>
                    <option value="experience">Experience</option>
                    <option value="escalation">Escalation</option>
                  </select>
                </div>
              )}
              {actionType === 'override_delay_status' && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">Sévérité retard</label>
                  <select
                    value={actionDelaySeverity}
                    onChange={(e) => setActionDelaySeverity(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                    disabled={actionSaving}
                  >
                    <option value="none">none</option>
                    <option value="slight">slight</option>
                    <option value="moderate">moderate</option>
                    <option value="critical">critical</option>
                  </select>
                </div>
              )}
              <div className="space-y-1">
                <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">Note (optionnel)</label>
                <textarea
                  rows={3}
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                  placeholder="Contexte de l’action"
                  disabled={actionSaving}
                />
              </div>
              {actionError && <p className="text-sm text-red-600">{actionError}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => !actionSaving && setActionModalOpen(false)}
                  disabled={actionSaving}
                  className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={actionSaving}
                  className="rounded-xl bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-60"
                >
                  {actionSaving ? 'Application...' : 'Appliquer'}
                </button>
              </div>
            </form>
        </BaseModal>
      )}

      {timelineOpen && (
        <BaseModal
          isOpen={timelineOpen}
          onClose={() => setTimelineOpen(false)}
          mobileSheet={false}
          size="full"
          rootClassName="z-[125] items-stretch justify-end p-0"
          panelClassName="h-full w-full max-h-none max-w-xl overflow-y-auto rounded-none border-l border-gray-200 bg-white p-4 shadow-sm sm:p-6 sm:rounded-none"
          ariaLabel="Timeline commande"
        >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Timeline commande</p>
                <h3 className="text-lg font-semibold text-gray-900">
                  #{(timelineData?.orderId || timelineOrder?._id || '').slice(-6)}
                </h3>
                <p className="mt-1 text-xs text-gray-500">
                  Statut: {timelineData?.status || timelineOrder?.status || '—'} · Retard: {timelineData?.delaySeverity || 'none'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTimelineOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:border-gray-300 hover:text-gray-700"
                aria-label="Fermer timeline"
              >
                <XMarkIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="mb-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => openActionModal(timelineOrder || { _id: timelineData?.orderId }, 'add_admin_note')}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Ajouter note
              </button>
              <button
                type="button"
                onClick={() => openActionModal(timelineOrder || { _id: timelineData?.orderId }, 'trigger_manual_reminder')}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Rappel manuel
              </button>
              <button
                type="button"
                onClick={() => openActionModal(timelineOrder || { _id: timelineData?.orderId }, 'override_delay_status')}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Override retard
              </button>
              <button
                type="button"
                disabled={!isAdminUser}
                onClick={() => openActionModal(timelineOrder || { _id: timelineData?.orderId }, 'force_close_order')}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                title={!isAdminUser ? 'Action réservée aux admins.' : ''}
              >
                Forcer clôture
              </button>
            </div>
            {timelineLoading ? (
              <p className="text-sm text-gray-500">Chargement timeline…</p>
            ) : timelineError ? (
              <p className="text-sm text-red-600">{timelineError}</p>
            ) : (
              <div className="space-y-3">
                {(timelineData?.events || []).map((eventItem) => (
                  <div key={eventItem.id} className="rounded-2xl border border-gray-100 bg-gray-50/70 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-gray-900">{eventItem.label}</p>
                      <span className="text-[11px] text-gray-500">
                        {new Date(eventItem.at).toLocaleString('fr-FR')}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-gray-500">{eventItem.type}</p>
                  </div>
                ))}
                {Array.isArray(timelineData?.adminNotes) && timelineData.adminNotes.length > 0 && (
                  <div className="rounded-2xl border border-gray-100 bg-white px-3 py-3">
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Notes admin</p>
                    <div className="space-y-2">
                      {timelineData.adminNotes
                        .slice()
                        .reverse()
                        .slice(0, 8)
                        .map((noteItem, index) => (
                          <div key={`note-${index}`} className="rounded-xl border border-gray-100 px-3 py-2">
                            <p className="text-sm text-gray-800">{noteItem.note}</p>
                            <p className="mt-1 text-[11px] text-gray-500">
                              {noteItem.createdAt ? new Date(noteItem.createdAt).toLocaleString('fr-FR') : 'Date inconnue'}
                            </p>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}
        </BaseModal>
      )}

        <section aria-label="Liste des commandes" aria-busy={listTransitioning} className="min-w-0 overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-3 py-3 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
            <p>{listReady ? `${formatCount(meta.total)} commande(s) trouvée(s)` : ordersError ? 'Commandes indisponibles' : 'Chargement des commandes…'}</p>
            {listReady && <span>Page {page} / {meta.totalPages}</span>}
            {listReady && ordersLoading && <span>Actualisation…</span>}
          </div>
          {ordersError && <p role="alert" className="m-3 rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{ordersError}{visibleOrders.length ? ' Derniers résultats chargés.' : ''}</p>}
          {!listReady && ordersLoading ? (
            <div className="divide-y divide-neutral-100 px-3 dark:divide-neutral-800" data-testid="orders-skeleton">
              {Array.from({length: 4}, (_, index) => <div key={index} className="animate-pulse space-y-3 py-4">
                <div className="h-4 w-1/3 rounded bg-neutral-100 dark:bg-neutral-800" />
                <div className="h-3 w-2/3 rounded bg-neutral-100 dark:bg-neutral-800" />
                <div className="h-9 w-1/2 rounded bg-neutral-100 dark:bg-neutral-800" />
              </div>)}
            </div>
          ) : visibleOrders.length === 0 ? (
            <div className="px-4 py-9 text-center text-sm text-neutral-500 dark:text-neutral-400">
              {ordersError ? 'La liste est indisponible.' : 'Aucune commande à afficher pour ces filtres.'}
              <button type="button" className="mx-auto mt-2 block min-h-11 font-semibold text-orange-700 dark:text-orange-300" onClick={() => setStatusFilter('all')}>Afficher toutes les commandes</button>
            </div>
          ) : (
            <>
              <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {visibleOrders.map(order => {
                  const orderItems = getOrderItems(order);
                  const sellers = extractOrderSellers(order);
                  const computedTotal = orderItems.reduce((sum,item) => sum + Number(item.lineTotal ?? Number(item.unitPrice ?? item.snapshot?.price ?? item.product?.price ?? 0) * Number(item.quantity || 1)), 0);
                  const amount = Number(order.totalAmount ?? computedTotal);
                  const payment = getAdminPaymentBadge(order);
                  const fulfillment = getAdminFulfillmentLabel(order, STATUS_LABELS);
                  const orderStatus = STATUS_LABELS[order.status] || order.status || 'Statut inconnu';
                  const label = order.paymentType === 'installment' ? ' · Tranches' : '';
                  return <article data-admin-order-row id={`order-${order._id}`} key={order._id} className="min-w-0 scroll-mt-4 px-3 py-3 md:grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] md:items-center md:gap-4 md:px-4">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-neutral-100 font-semibold text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">#</span>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-bold">#{order._id.slice(-6).toUpperCase()}</p>
                        <p className="mt-0.5 break-words text-xs text-neutral-600 dark:text-neutral-400">{sellers.length ? sellers.map(seller => seller.sellerName).join(' · ') : 'Vendeur non renseigné'}</p>
                        <p className="mt-0.5 break-words text-[11px] text-neutral-500 dark:text-neutral-400">{getAdminDeliveryModeLabel(order)}{label}{order.createdAt ? ` · ${new Date(order.createdAt).toLocaleDateString('fr-FR')}` : ''}</p>
                      </div>
                      <div className="max-w-[42%] shrink-0 break-words text-right text-sm font-bold tabular-nums md:hidden">{formatCurrency(amount)}</div>
                    </div>
                    <div className="mt-3 flex min-w-0 items-center gap-2 md:contents">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                      <span className={`max-w-full break-words rounded-md px-2 py-1 text-[11px] font-semibold ${PAYMENT_TONES[payment.tone]}`}>{payment.label}</span>
                      <span className="max-w-full break-words rounded-md bg-neutral-100 px-2 py-1 text-[11px] font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">{fulfillment}</span>
                      {fulfillment !== orderStatus && <span className="max-w-full break-words text-[11px] text-neutral-500 dark:text-neutral-400">{orderStatus}</span>}
                      {order.delayStatus === 'delayed' && <span className="rounded-md bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">Retard signalé</span>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end justify-end gap-2">
                      <span className="hidden break-words text-sm font-bold tabular-nums md:inline">{formatCurrency(amount)}</span>
                      {orderUnreadCounts[order._id] > 0 && <span className="text-xs text-orange-700 dark:text-orange-300">{orderUnreadCounts[order._id]} message(s)</span>}
                      <button type="button" onClick={() => openOrderPreviewModal(order)} aria-label={`Ouvrir commande #${order._id.slice(-6).toUpperCase()}`}
                        className={`inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border px-3 text-xs font-semibold ${order.delayStatus === 'delayed' || ['dispute_opened','overdue_installment'].includes(order.status) ? 'border-[#e75b00] bg-[#e75b00] text-white' : 'border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900'}`}>Ouvrir <ChevronRightIcon className="h-4 w-4" /></button>
                    </div>
                    </div>
                  </article>;
                })}
              </div>
              {!orderIdFromUrl && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 px-3 py-3 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
                <span>Page {page} sur {meta.totalPages}</span>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={ordersLoading || page <= 1} onClick={() => setPage(prev => Math.max(1,prev-1))} className="touch-target min-h-11 rounded-lg border border-neutral-200 px-3 font-semibold disabled:opacity-50 dark:border-neutral-700">Précédent</button>
                  <button type="button" disabled={ordersLoading || page >= meta.totalPages} onClick={() => setPage(prev => Math.min(meta.totalPages,prev+1))} className="touch-target min-h-11 rounded-lg border border-neutral-200 px-3 font-semibold disabled:opacity-50 dark:border-neutral-700">Suivant</button>
                </div>
              </div>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
