import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ArrowDownTrayIcon, ArrowPathIcon, ArrowTrendingUpIcon, BoltIcon, BuildingStorefrontIcon, CalendarIcon, ChatBubbleLeftRightIcon, CheckIcon, CubeIcon, CurrencyDollarIcon, DocumentDuplicateIcon, DocumentTextIcon, ReceiptPercentIcon, ShieldCheckIcon, ShieldExclamationIcon, SparklesIcon, StopIcon, TrashIcon, TrophyIcon, TruckIcon, UsersIcon } from '@heroicons/react/24/outline';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';
import api from '../services/api';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';
import AuthContext from '../context/AuthContext';

const PERIOD_OPTIONS = [
  { value: 'today', label: "Aujourd'hui" },
  { value: 'week', label: 'Cette semaine' },
  { value: 'month', label: 'Ce mois' },
  { value: 'year', label: 'Cette année' },
  { value: 'custom', label: 'Période personnalisée' }
];

const SECTION_CONFIG = [
  { id: 'users', label: 'Utilisateurs', icon: UsersIcon, description: 'Profils, villes et vérifications' },
  { id: 'orders', label: 'Commandes', icon: ArrowTrendingUpIcon, description: 'Volumes, statuts et valeurs' },
  { id: 'products', label: 'Produits', icon: CubeIcon, description: 'Annonces, catégories et paiements' },
  { id: 'payments', label: 'Paiements', icon: CurrencyDollarIcon, description: 'Montants, opérateurs et vérification' },
  { id: 'delivery', label: 'Livraisons', icon: TruckIcon, description: 'Demandes, agents et performance' },
  { id: 'messaging', label: 'Messages', icon: ChatBubbleLeftRightIcon, description: 'Messages commande et non lus' },
  { id: 'boosts', label: 'Boosts', icon: SparklesIcon, description: 'Demandes, revenus et statuts' },
  { id: 'shopConversions', label: 'Conversions boutique', icon: BuildingStorefrontIcon, description: 'Demandes de conversion' },
  { id: 'feedback', label: "Avis d'amélioration", icon: ChatBubbleLeftRightIcon, description: 'Feedback utilisateur' },
  { id: 'complaints', label: 'Réclamations', icon: ShieldExclamationIcon, description: 'Litiges et suivi' },
  { id: 'moderation', label: 'Modération & sécurité', icon: ShieldExclamationIcon, description: 'Signals, blacklist, actions admin' },
  { id: 'shops', label: 'Boutiques', icon: BuildingStorefrontIcon, description: 'Vérifications et top boutiques' },
  { id: 'metrics', label: 'Métriques clés', icon: ArrowTrendingUpIcon, description: 'Taux globaux de performance' },
  { id: 'growth', label: 'Croissance', icon: ArrowTrendingUpIcon, description: 'Evolution période vs précédente' },
  { id: 'content', label: 'Contenu', icon: DocumentTextIcon, description: 'Qualité des annonces et prix moyens' },
  { id: 'flashSales', label: 'Ventes Flash', icon: BoltIcon, description: 'Performance des ventes flash' },
  { id: 'sellerReputation', label: 'Réputation Vendeurs', icon: TrophyIcon, description: 'Niveaux, notes et classements' },
  { id: 'shopAssistant', label: 'Assistants Boutique', icon: ShieldCheckIcon, description: 'Délégations et activité' },
  { id: 'promoCodes', label: 'Codes Promo', icon: ReceiptPercentIcon, description: 'Utilisation et performance des codes promo' }
];

const CORE_SECTION_IDS = ['users', 'orders', 'products', 'payments', 'delivery', 'metrics'];
const REPORT_TEMPLATES_KEY = 'hdmarket:admin-report-templates';
const DEFAULT_TEMPLATE_ID_DELIVERY = 'template-delivery';
const DEFAULT_TEMPLATE_ID_FINANCE = 'template-finance';

const makeDefaultSelection = () =>
  SECTION_CONFIG.reduce((acc, section) => {
    acc[section.id] = true;
    return acc;
  }, {});

const formatCurrency = (value) => formatPriceWithStoredSettings(Number(value || 0));
const formatNumber = (value) => Number(value || 0).toLocaleString('fr-FR');
const formatPercent = (value) => `${Number(value || 0).toFixed(2)}%`;
const formatDateTime = (value) => new Date(value || Date.now()).toLocaleString('fr-FR');

const humanizeKey = (value) =>
  String(value || 'inconnu')
    .replace(/[_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (s) => s.toUpperCase());

const topEntries = (map = {}, limit = 8) =>
  Object.entries(map || {})
    .sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0))
    .slice(0, limit);

const buildTemplateStorageKey = (user) => {
  const scope = user?._id || user?.id || user?.email || 'anon';
  return `${REPORT_TEMPLATES_KEY}:${String(scope)}`;
};

const getDefaultTemplates = () => [
  {
    id: DEFAULT_TEMPLATE_ID_DELIVERY,
    name: 'Template Delivery',
    period: 'week',
    selectedSections: SECTION_CONFIG.reduce((acc, section) => {
      acc[section.id] = ['delivery', 'messaging', 'orders', 'payments', 'shopConversions', 'metrics'].includes(section.id);
      return acc;
    }, {})
  },
  {
    id: DEFAULT_TEMPLATE_ID_FINANCE,
    name: 'Template Finance',
    period: 'month',
    selectedSections: SECTION_CONFIG.reduce((acc, section) => {
      acc[section.id] = ['payments', 'orders', 'boosts', 'products', 'metrics', 'shops'].includes(section.id);
      return acc;
    }, {})
  }
];

const getSectionChartConfig = (report, id) => {
  if (!report) return null;

  const makeBar = (rows, color = '#111827') => ({
    type: 'bar',
    data: rows.map(([label, value]) => ({ label, value: Number(value || 0) })),
    series: [{ key: 'value', color, name: 'Valeur' }]
  });

  const makeLine = (rows, color = '#111827') => ({
    type: 'line',
    data: rows.map(([label, value]) => ({ label, value: Number(value || 0) })),
    series: [{ key: 'value', color, name: 'Tendance' }]
  });

  switch (id) {
    case 'users': {
      const cityRows = topEntries(report.users?.byCity || {}, 6).map(([k, v]) => [humanizeKey(k), v]);
      const genderRows = topEntries(report.users?.byGender || {}, 4).map(([k, v]) => [humanizeKey(k), v]);
      return makeBar(cityRows.length ? cityRows : genderRows, '#374151');
    }
    case 'orders':
      return makeBar(topEntries(report.orders?.byStatus || {}, 8).map(([k, v]) => [humanizeKey(k), v]), '#1f2937');
    case 'products':
      return makeBar(topEntries(report.products?.byStatus || {}, 8).map(([k, v]) => [humanizeKey(k), v]), '#111827');
    case 'payments':
      return makeBar(topEntries(report.payments?.byStatus || {}, 8).map(([k, v]) => [humanizeKey(k), v]), '#059669');
    case 'delivery':
      return makeBar(topEntries(report.delivery?.byStatus || {}, 8).map(([k, v]) => [humanizeKey(k), v]), '#4338ca');
    case 'messaging':
      return makeBar(
        [
          ['Total', report.messaging?.totalMessages || 0],
          ['Nouveaux', report.messaging?.newMessages || 0],
          ['Non lus', report.messaging?.unreadMessages || 0],
          ['PJ', report.messaging?.messagesWithAttachments || 0]
        ],
        '#0f766e'
      );
    case 'boosts':
      return makeBar(topEntries(report.boosts?.byStatus || {}, 8).map(([k, v]) => [humanizeKey(k), v]), '#7c3aed');
    case 'shopConversions':
      return makeBar(topEntries(report.shopConversions?.byStatus || {}, 8).map(([k, v]) => [humanizeKey(k), v]), '#0369a1');
    case 'feedback':
      return makeBar(
        [
          ['Total', report.feedback?.total || 0],
          ['Nouveaux', report.feedback?.new || 0],
          ['Lus', report.feedback?.read || 0],
          ['Non lus', report.feedback?.unread || 0]
        ],
        '#475569'
      );
    case 'complaints':
      return makeBar(topEntries(report.complaints?.byStatus || {}, 8).map(([k, v]) => [humanizeKey(k), v]), '#b45309');
    case 'moderation':
      return makeBar(topEntries(report.moderation?.contentReports?.byStatus || {}, 8).map(([k, v]) => [humanizeKey(k), v]), '#be123c');
    case 'shops':
      return makeBar((report.shops?.topShops || []).slice(0, 6).map((shop) => [shop?.name || 'Boutique', shop?.followers || 0]), '#334155');
    case 'metrics':
      return makeLine(
        [
          ['Approbation', report.metrics?.approvalRate || 0],
          ['Vérification', report.metrics?.verificationRate || 0],
          ['Conversion', report.metrics?.shopConversionRate || 0],
          ['Delivery', report.metrics?.deliveryCompletionRate || 0],
          ['Agents', report.metrics?.activeDeliveryGuysRate || 0],
          ['Moderation', report.metrics?.contentReportsResolutionRate || 0]
        ],
        '#0f172a'
      );
    case 'growth':
      return makeLine(
        [
          ['Utilisateurs', report.growth?.monthlyGrowthRate?.users || 0],
          ['Produits', report.growth?.monthlyGrowthRate?.products || 0],
          ['Commandes', report.growth?.monthlyGrowthRate?.orders || 0],
          ['Paiements', report.growth?.monthlyGrowthRate?.payments || 0]
        ],
        '#0f766e'
      );
    case 'content':
      return makeBar(topEntries(report.content?.avgPriceByCategory || {}, 8).map(([k, v]) => [humanizeKey(k), v]), '#4b5563');
    case 'flashSales':
      return makeBar(topEntries(report.flashSales?.byStatus || {}, 8).map(([k, v]) => [humanizeKey(k), v]), '#f97316');
    case 'sellerReputation':
      return makeBar(topEntries(report.sellerReputation?.byLevel || {}, 6).map(([k, v]) => [humanizeKey(k), v]), '#8b5cf6');
    case 'shopAssistant':
      return makeBar(topEntries(report.shopAssistant?.byStatus || {}, 4).map(([k, v]) => [humanizeKey(k), v]), '#0ea5e9');
    case 'promoCodes':
      return makeBar(topEntries(report.promoCodes?.byDiscountType || {}, 4).map(([k, v]) => [humanizeKey(k), v]), '#ec4899');
    default:
      return null;
  }
};

// A labelled horizontal comparison stays legible at phone width without
// squeezing or truncating category names on an SVG axis. Rate charts retain
// their desktop line view, and expose every exact data point on mobile.
const ReportChart = ({ config, sectionId }) => {
  const data = config?.data || [];
  if (!data.length) return null;
  const isRate = config.type === 'line';
  const formatValue = value => isRate ? formatPercent(value) : sectionId === 'content' ? formatCurrency(value) : formatNumber(value);
  const max = Math.max(1, ...data.map(row => Math.abs(Number(row.value) || 0)));
  return (
    <figure className="mt-4 min-w-0 rounded-xl border border-neutral-100 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-800/40">
      <figcaption className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">{isRate ? 'Taux détaillés' : 'Répartition'}</figcaption>
      <ul className={`min-w-0 space-y-3 ${isRate ? 'sm:hidden' : ''}`}>
        {data.map((row, index) => (
          <li key={`${row.label}-${index}`} className="min-w-0">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)] items-start gap-2 text-xs">
              <span className="min-w-0 break-words [overflow-wrap:anywhere] text-neutral-700 dark:text-neutral-200">{row.label}</span>
              <span className="min-w-0 break-words [overflow-wrap:anywhere] text-right font-bold tabular-nums text-neutral-900 dark:text-white">{formatValue(row.value)}</span>
            </div>
            {!isRate ? <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700" aria-hidden="true"><div className="h-full rounded-full bg-[#e85d00]" style={{width: `${Math.min(100, Math.abs(Number(row.value) || 0) / max * 100)}%`}} /></div> : null}
          </li>
        ))}
      </ul>
      {isRate ? (
        <div className="hidden min-w-0 sm:block">
          <ResponsiveContainer width="100%" height={230} minWidth={0}>
            <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="label" stroke="#6b7280" fontSize={10} minTickGap={18} />
              <YAxis stroke="#6b7280" fontSize={10} width={44} tickFormatter={value => `${value}%`} />
              <Tooltip formatter={value => formatValue(value)} contentStyle={{ backgroundColor: 'white', border: '1px solid #e5e7eb', borderRadius: 8 }} />
              <Line type="monotone" dataKey="value" name="Taux" stroke="#e85d00" strokeWidth={2.5} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : null}
    </figure>
  );
};

const hasSectionData = (report, id) => {
  if (!report) return false;
  switch (id) {
    case 'users':
      return Boolean(report.users);
    case 'orders':
      return Boolean(report.orders);
    case 'products':
      return Boolean(report.products);
    case 'payments':
      return Boolean(report.payments);
    case 'delivery':
      return Boolean(report.delivery);
    case 'messaging':
      return Boolean(report.messaging);
    case 'boosts':
      return Boolean(report.boosts);
    case 'shopConversions':
      return Boolean(report.shopConversions);
    case 'feedback':
      return Boolean(report.feedback);
    case 'complaints':
      return Boolean(report.complaints);
    case 'moderation':
      return Boolean(report.moderation);
    case 'shops':
      return Boolean(report.shops);
    case 'metrics':
      return Boolean(report.metrics);
    case 'growth':
      return Boolean(report.growth);
    case 'content':
      return Boolean(report.content);
    case 'flashSales':
      return Boolean(report.flashSales);
    case 'sellerReputation':
      return Boolean(report.sellerReputation);
    case 'shopAssistant':
      return Boolean(report.shopAssistant);
    case 'promoCodes':
      return Boolean(report.promoCodes);
    default:
      return false;
  }
};

const getSectionRows = (report, id) => {
  if (!report) return [];

  switch (id) {
    case 'users': {
      const rows = [
        ['Total utilisateurs', formatNumber(report.users?.total)],
        ['Nouveaux sur période', formatNumber(report.users?.new)],
        ['Convertis en boutique', formatNumber(report.users?.convertedToShop)],
        ['Utilisateurs suspendus', formatNumber(report.users?.suspended)],
        ['Utilisateurs vérifiés', formatNumber(report.users?.verified)]
      ];
      topEntries(report.users?.byGender || {}, 4).forEach(([key, count]) => {
        rows.push([`Genre: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      topEntries(report.users?.byCity || {}, 6).forEach(([key, count]) => {
        rows.push([`Ville: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      return rows;
    }
    case 'orders': {
      const rows = [
        ['Total commandes', formatNumber(report.orders?.total)],
        ['Nouvelles sur période', formatNumber(report.orders?.new)],
        ['Valeur totale', formatCurrency(report.orders?.totalValue)],
        ['Valeur moyenne', formatCurrency(report.orders?.averageValue)]
      ];
      topEntries(report.orders?.byStatus || {}, 8).forEach(([key, count]) => {
        rows.push([`Statut: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      return rows;
    }
    case 'products': {
      const rows = [
        ['Total produits', formatNumber(report.products?.total)],
        ['Nouveaux sur période', formatNumber(report.products?.new)],
        ['Produits avec paiement', formatNumber(report.products?.withPayment)]
      ];
      topEntries(report.products?.byStatus || {}, 8).forEach(([key, count]) => {
        rows.push([`Statut: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      topEntries(report.products?.byCategory || {}, 8).forEach(([key, count]) => {
        rows.push([`Catégorie: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      return rows;
    }
    case 'payments': {
      const rows = [
        ['Total paiements', formatNumber(report.payments?.total)],
        ['Nouveaux sur période', formatNumber(report.payments?.new)],
        ['Montant total', formatCurrency(report.payments?.totalValue)],
        ['Montant moyen', formatCurrency(report.payments?.averageValue)],
        ['Taux de vérification', formatPercent(report.payments?.verificationRate)]
      ];
      topEntries(report.payments?.byOperator || {}, 8).forEach(([key, count]) => {
        rows.push([`Opérateur: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      topEntries(report.payments?.byStatus || {}, 8).forEach(([key, count]) => {
        rows.push([`Statut paiement: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      return rows;
    }
    case 'delivery': {
      const rows = [
        ['Total demandes livraison', formatNumber(report.delivery?.totalRequests)],
        ['Nouvelles sur période', formatNumber(report.delivery?.newRequests)],
        ['Demandes assignées', formatNumber(report.delivery?.assignedRequests)],
        ['Demandes livrées', formatNumber(report.delivery?.deliveredRequests)],
        ['Demandes échouées', formatNumber(report.delivery?.failedRequests)],
        ['Montant total livraison', formatCurrency(report.delivery?.totalDeliveryPrice)],
        ['Montant moyen livraison', formatCurrency(report.delivery?.averageDeliveryPrice)],
        ['Livreurs total', formatNumber(report.delivery?.agents?.total)],
        ['Livreurs actifs', formatNumber(report.delivery?.agents?.active)]
      ];
      topEntries(report.delivery?.byStatus || {}, 8).forEach(([key, count]) => {
        rows.push([`Statut livraison: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      topEntries(report.delivery?.byStage || {}, 8).forEach(([key, count]) => {
        rows.push([`Etape livraison: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      return rows;
    }
    case 'messaging': {
      return [
        ['Total messages commande', formatNumber(report.messaging?.totalMessages)],
        ['Nouveaux messages', formatNumber(report.messaging?.newMessages)],
        ['Messages non lus', formatNumber(report.messaging?.unreadMessages)],
        ['Messages avec pièces jointes', formatNumber(report.messaging?.messagesWithAttachments)]
      ];
    }
    case 'boosts': {
      const rows = [
        ['Total demandes boost', formatNumber(report.boosts?.totalRequests)],
        ['Nouvelles demandes', formatNumber(report.boosts?.newRequests)],
        ['Revenu total boosts', formatCurrency(report.boosts?.totalRevenue)],
        ['Revenu moyen boost', formatCurrency(report.boosts?.averageRevenue)]
      ];
      topEntries(report.boosts?.byStatus || {}, 8).forEach(([key, count]) => {
        rows.push([`Statut boost: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      return rows;
    }
    case 'shopConversions': {
      const rows = [
        ['Total demandes conversion', formatNumber(report.shopConversions?.totalRequests)],
        ['Nouvelles demandes', formatNumber(report.shopConversions?.newRequests)]
      ];
      topEntries(report.shopConversions?.byStatus || {}, 8).forEach(([key, count]) => {
        rows.push([`Statut conversion: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      return rows;
    }
    case 'feedback': {
      return [
        ["Total avis d'amélioration", formatNumber(report.feedback?.total)],
        ['Nouveaux avis', formatNumber(report.feedback?.new)],
        ['Avis lus', formatNumber(report.feedback?.read)],
        ['Avis non lus', formatNumber(report.feedback?.unread)]
      ];
    }
    case 'complaints': {
      const rows = [
        ['Total réclamations', formatNumber(report.complaints?.total)],
        ['Nouvelles réclamations', formatNumber(report.complaints?.new)]
      ];
      topEntries(report.complaints?.byStatus || {}, 8).forEach(([key, count]) => {
        rows.push([`Statut réclamation: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      return rows;
    }
    case 'moderation': {
      const rows = [
        ['Signals contenu total', formatNumber(report.moderation?.contentReports?.total)],
        ['Nouveaux signals contenu', formatNumber(report.moderation?.contentReports?.new)],
        ['Numéros blacklist actifs', formatNumber(report.moderation?.phoneBlacklist?.active)],
        ['Nouveaux numéros blacklist', formatNumber(report.moderation?.phoneBlacklist?.new)],
        ['Numéros débloqués', formatNumber(report.moderation?.phoneBlacklist?.unblocked)],
        ['Actions admin (période)', formatNumber(report.moderation?.adminActions?.total)]
      ];
      topEntries(report.moderation?.contentReports?.byStatus || {}, 8).forEach(([key, count]) => {
        rows.push([`Signal contenu: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      topEntries(report.moderation?.adminActions?.byType || {}, 8).forEach(([key, count]) => {
        rows.push([`Action admin: ${humanizeKey(key)}`, formatNumber(count)]);
      });
      return rows;
    }
    case 'shops': {
      const rows = [
        ['Total boutiques', formatNumber(report.shops?.total)],
        ['Boutiques vérifiées', formatNumber(report.shops?.verified)],
        ['Taux conversion boutique', formatPercent(report.shops?.conversionRate)]
      ];
      (report.shops?.topShops || []).slice(0, 5).forEach((shop, index) => {
        rows.push([`Top ${index + 1}: ${shop?.name || 'Boutique'}`, formatNumber(shop?.followers)]);
      });
      return rows;
    }
    case 'metrics': {
      return [
        ["Taux d'approbation", formatPercent(report.metrics?.approvalRate)],
        ['Taux de vérification', formatPercent(report.metrics?.verificationRate)],
        ['Taux conversion boutique', formatPercent(report.metrics?.shopConversionRate)],
        ['Taux livraison réussie', formatPercent(report.metrics?.deliveryCompletionRate)],
        ['Taux livreurs actifs', formatPercent(report.metrics?.activeDeliveryGuysRate)],
        ['Taux résolution signals', formatPercent(report.metrics?.contentReportsResolutionRate)],
        ['Panier moyen commande', formatCurrency(report.metrics?.averageOrderValue)],
        ['Montant moyen paiement', formatCurrency(report.metrics?.averagePaymentValue)]
      ];
    }
    case 'growth': {
      return [
        ['Croissance utilisateurs', formatPercent(report.growth?.monthlyGrowthRate?.users)],
        ['Croissance produits', formatPercent(report.growth?.monthlyGrowthRate?.products)],
        ['Croissance commandes', formatPercent(report.growth?.monthlyGrowthRate?.orders)],
        ['Croissance paiements', formatPercent(report.growth?.monthlyGrowthRate?.payments)]
      ];
    }
    case 'content': {
      const rows = [
        ['Photos moyennes / annonce', Number(report.content?.avgPhotosPerListing || 0).toFixed(2)],
        ['Longueur moyenne description', `${formatNumber(report.content?.avgDescriptionLength)} caractères`]
      ];
      topEntries(report.content?.avgPriceByCategory || {}, 8).forEach(([key, value]) => {
        rows.push([`Prix moyen ${humanizeKey(key)}`, formatCurrency(value)]);
      });
      return rows;
    }
    case 'flashSales': {
      const rows = [
        ['Ventes flash totales', formatNumber(report.flashSales?.total)],
        ['Actives', formatNumber(report.flashSales?.active)],
        ['Terminées', formatNumber(report.flashSales?.ended)],
        ['Épuisées (sold out)', formatNumber(report.flashSales?.soldOut)],
        ['Ventes (période)', formatNumber(report.flashSales?.salesInPeriod)],
        ['Revenu flash', formatCurrency(report.flashSales?.totalRevenue)]
      ];
      return rows;
    }
    case 'sellerReputation': {
      const rows = [
        ['Vendeurs évalués', formatNumber(report.sellerReputation?.totalRated)],
        ['Note moyenne globale', Number(report.sellerReputation?.avgRating || 0).toFixed(2)],
        ['Niveau Or', formatNumber(report.sellerReputation?.byLevel?.gold || 0)],
        ['Niveau Diamant', formatNumber(report.sellerReputation?.byLevel?.diamond || 0)],
        ['Niveau Argent', formatNumber(report.sellerReputation?.byLevel?.silver || 0)],
        ['Taux de litige moyen', formatPercent(report.sellerReputation?.avgDisputeRate || 0)]
      ];
      return rows;
    }
    case 'shopAssistant': {
      const rows = [
        ['Total assistants', formatNumber(report.shopAssistant?.total)],
        ['Actifs', formatNumber(report.shopAssistant?.active)],
        ['En attente', formatNumber(report.shopAssistant?.pending)],
        ['Retirés / Partis', formatNumber(report.shopAssistant?.removedOrLeft)],
        ['Actions enregistrées', formatNumber(report.shopAssistant?.totalActions)]
      ];
      return rows;
    }
    case 'promoCodes': {
      const rows = [
        ['Total codes promo', formatNumber(report.promoCodes?.total)],
        ['Actifs', formatNumber(report.promoCodes?.active)],
        ['Utilisés (période)', formatNumber(report.promoCodes?.usedInPeriod)],
        ['Remise totale accordée', formatCurrency(report.promoCodes?.totalDiscountAmount)],
        ['Taux d\'utilisation', formatPercent(report.promoCodes?.usageRate || 0)]
      ];
      return rows;
    }
    default:
      return [];
  }
};

export default function AdminReports() {
  const { user } = useContext(AuthContext);
  const templateStorageKey = useMemo(() => buildTemplateStorageKey(user), [user]);
  const [period, setPeriod] = useState('month');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedSections, setSelectedSections] = useState(() => makeDefaultSelection());
  const [templates, setTemplates] = useState(() => getDefaultTemplates());
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateName, setTemplateName] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(templateStorageKey);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed) && parsed.length > 0) {
        setTemplates(parsed);
        return;
      }
      const defaults = getDefaultTemplates();
      setTemplates(defaults);
      window.localStorage.setItem(templateStorageKey, JSON.stringify(defaults));
    } catch (_error) {
      const defaults = getDefaultTemplates();
      setTemplates(defaults);
    }
  }, [templateStorageKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(templateStorageKey, JSON.stringify(templates));
  }, [templateStorageKey, templates]);

  const generateReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ period });
      if (period === 'custom') {
        if (!startDate || !endDate) {
          setError('Veuillez sélectionner une date de début et de fin.');
          setLoading(false);
          return;
        }
        params.set('startDate', startDate);
        params.set('endDate', endDate);
      }
      const { data } = await api.get(`/admin/reports?${params.toString()}`);
      setReport(data || null);
    } catch (err) {
      setError(err?.response?.data?.message || 'Erreur lors de la génération du rapport.');
    } finally {
      setLoading(false);
    }
  }, [period, startDate, endDate]);

  const toggleSection = useCallback((id) => {
    setSelectedSections((current) => ({ ...current, [id]: !current[id] }));
  }, []);

  const setCoreSelection = useCallback(() => {
    setSelectedSections(
      SECTION_CONFIG.reduce((acc, section) => {
        acc[section.id] = CORE_SECTION_IDS.includes(section.id);
        return acc;
      }, {})
    );
  }, []);

  const setAllSelection = useCallback(() => {
    setSelectedSections(makeDefaultSelection());
  }, []);

  const applyTemplate = useCallback(() => {
    const template = templates.find((item) => item.id === selectedTemplateId);
    if (!template) return;
    const baseSelection = SECTION_CONFIG.reduce((acc, section) => {
      acc[section.id] = Boolean(template.selectedSections?.[section.id]);
      return acc;
    }, {});
    setSelectedSections(baseSelection);
    if (template.period) {
      setPeriod(template.period);
      if (template.period !== 'custom') {
        setStartDate('');
        setEndDate('');
      }
    }
    setTemplateName(template.name || '');
  }, [selectedTemplateId, templates]);

  const saveTemplateAsNew = useCallback(() => {
    const cleanName = String(templateName || '').trim();
    if (!cleanName) {
      setError('Veuillez donner un nom au template.');
      return;
    }
    setError('');
    const nowIso = new Date().toISOString();
    const nextTemplate = {
      id: `template-${Date.now()}`,
      name: cleanName,
      period,
      selectedSections,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    setTemplates((current) => [nextTemplate, ...current]);
    setSelectedTemplateId(nextTemplate.id);
  }, [period, selectedSections, templateName]);

  const updateTemplate = useCallback(() => {
    const cleanName = String(templateName || '').trim();
    if (!selectedTemplateId) {
      setError('Sélectionnez un template à mettre à jour.');
      return;
    }
    if (!cleanName) {
      setError('Le nom du template est requis.');
      return;
    }
    setError('');
    setTemplates((current) =>
      current.map((item) =>
        item.id === selectedTemplateId
          ? {
              ...item,
              name: cleanName,
              period,
              selectedSections,
              updatedAt: new Date().toISOString()
            }
          : item
      )
    );
  }, [period, selectedSections, selectedTemplateId, templateName]);

  const deleteTemplate = useCallback(() => {
    if (!selectedTemplateId) return;
    setTemplates((current) => current.filter((item) => item.id !== selectedTemplateId));
    setSelectedTemplateId('');
    setTemplateName('');
  }, [selectedTemplateId]);

  useEffect(() => {
    if (!selectedTemplateId) return;
    const template = templates.find((item) => item.id === selectedTemplateId);
    if (!template) return;
    setTemplateName(template.name || '');
  }, [selectedTemplateId, templates]);

  const activeSections = useMemo(
    () => SECTION_CONFIG.filter((section) => selectedSections[section.id] && hasSectionData(report, section.id)),
    [report, selectedSections]
  );

  const summaryCards = useMemo(() => {
    if (!report) return [];
    const cards = [];
    if (selectedSections.users && report.users) {
      cards.push({ title: 'Utilisateurs', value: formatNumber(report.users.total), sub: `+${formatNumber(report.users.new)}`, icon: UsersIcon });
    }
    if (selectedSections.orders && report.orders) {
      cards.push({ title: 'Commandes', value: formatNumber(report.orders.total), sub: `+${formatNumber(report.orders.new)}`, icon: ArrowTrendingUpIcon });
    }
    if (selectedSections.payments && report.payments) {
      cards.push({ title: 'Paiements', value: formatCurrency(report.payments.totalValue), sub: `${formatPercent(report.payments.verificationRate)} vérifiés`, icon: CurrencyDollarIcon });
    }
    if (selectedSections.delivery && report.delivery) {
      cards.push({ title: 'Livraisons', value: formatNumber(report.delivery.totalRequests), sub: `${formatNumber(report.delivery.deliveredRequests)} livrées`, icon: TruckIcon });
    }
    if (selectedSections.boosts && report.boosts) {
      cards.push({ title: 'Boosts', value: formatCurrency(report.boosts.totalRevenue), sub: `${formatNumber(report.boosts.totalRequests)} demandes`, icon: SparklesIcon });
    }
    if (selectedSections.messaging && report.messaging) {
      cards.push({ title: 'Messages', value: formatNumber(report.messaging.totalMessages), sub: `${formatNumber(report.messaging.unreadMessages)} non lus`, icon: ChatBubbleLeftRightIcon });
    }
    if (selectedSections.flashSales && report.flashSales) {
      cards.push({ title: 'Flash Sales', value: formatNumber(report.flashSales.active), sub: `${formatNumber(report.flashSales.total)} totales`, icon: BoltIcon });
    }
    return cards.slice(0, 8);
  }, [report, selectedSections]);

  const exportPDF = useCallback(async () => {
    if (!report || activeSections.length === 0) return;
    try {
      const { jsPDF } = await import('jspdf');
      const { default: autoTable } = await import('jspdf-autotable');
      const doc = new jsPDF();
      let yPos = 18;

      doc.setFontSize(18);
      doc.setFont(undefined, 'bold');
      doc.text('Rapport HDMarket', 14, yPos);
      yPos += 7;
      doc.setFontSize(10);
      doc.setFont(undefined, 'normal');
      doc.text(`Période: ${report?.period?.label || '-'}`, 14, yPos);
      yPos += 5;
      doc.text(`Généré le: ${formatDateTime(report?.generatedAt)}`, 14, yPos);
      yPos += 8;

      for (const section of activeSections) {
        const rows = getSectionRows(report, section.id);
        if (!rows.length) continue;
        if (yPos > 250) {
          doc.addPage();
          yPos = 16;
        }
        doc.setFontSize(12);
        doc.setFont(undefined, 'bold');
        doc.text(section.label, 14, yPos);
        yPos += 3;
        autoTable(doc, {
          startY: yPos,
          head: [['Métrique', 'Valeur']],
          body: rows,
          theme: 'grid',
          headStyles: { fillColor: [34, 34, 34] },
          styles: { fontSize: 9, cellPadding: 2.5 },
          margin: { left: 14, right: 14 }
        });
        yPos = (doc.lastAutoTable?.finalY || yPos) + 7;
      }

      const pageCount = doc.internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i += 1) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.text(`Page ${i}/${pageCount}`, 196, 289, { align: 'right' });
      }

      doc.save(`rapport-hdmarket-${report.period?.type || 'custom'}-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (_error) {
      setError("Erreur lors de l'export PDF.");
    }
  }, [activeSections, report]);

  const exportExcel = useCallback(async () => {
    if (!report || activeSections.length === 0) return;
    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Rapport');
      sheet.columns = [
        { header: 'Section', key: 'section', width: 28 },
        { header: 'Métrique', key: 'metric', width: 44 },
        { header: 'Valeur', key: 'value', width: 24 }
      ];

      sheet.addRow({
        section: 'Période',
        metric: report?.period?.label || '-',
        value: formatDateTime(report?.generatedAt)
      });
      sheet.addRow({});

      activeSections.forEach((section) => {
        const rows = getSectionRows(report, section.id);
        if (!rows.length) return;
        rows.forEach(([metric, value], index) => {
          sheet.addRow({
            section: index === 0 ? section.label : '',
            metric,
            value
          });
        });
        sheet.addRow({});
      });

      const header = sheet.getRow(1);
      header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      header.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF111827' }
      };

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rapport-hdmarket-${report.period?.type || 'custom'}-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (_error) {
      setError("Erreur lors de l'export Excel.");
    }
  }, [activeSections, report]);

  return (
    <div className="min-h-screen min-w-0" data-admin-reports>
      <div className="mx-auto w-full min-w-0 max-w-7xl space-y-5 px-3 py-4 sm:px-5 md:py-6">
        <header className="min-w-0 rounded-2xl border border-[#e7e2dc] bg-white p-3.5 md:p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-[#fff1e5] px-3 py-1 text-xs font-semibold text-[#b44c07]">
                <DocumentTextIcon className="w-3.5 h-3.5" />
                Créateur de rapports
              </div>
              <h1 className="mt-3 break-words text-xl font-bold tracking-tight text-neutral-950 md:text-2xl dark:text-white">Rapports Administratifs</h1>
              <p className="mt-1 text-sm text-gray-600">
                Sélectionnez les blocs à inclure, puis générez un rapport à jour avec les nouveaux modules.
              </p>
            </div>
            <div className="text-xs text-gray-500">
              Dernière génération: {report ? formatDateTime(report.generatedAt) : '—'}
            </div>
          </div>
        </header>

        <section className="min-w-0 rounded-2xl border border-[#e7e2dc] bg-white p-3.5 md:p-5 dark:border-neutral-800 dark:bg-neutral-900 space-y-4">
          <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-gray-500 mb-2">Période</label>
              <select
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
                className="w-full min-w-0 max-w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-orange-500/25 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
              >
                {PERIOD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            {period === 'custom' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold uppercase text-gray-500 mb-2">Date début</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(event) => setStartDate(event.target.value)}
                    className="w-full min-w-0 max-w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-orange-500/25 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-gray-500 mb-2">Date fin</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(event) => setEndDate(event.target.value)}
                    className="w-full min-w-0 max-w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-orange-500/25 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
                  />
                </div>
              </>
            ) : null}
          </div>

          <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-3 md:p-4 dark:border-neutral-700 dark:bg-neutral-950">
            <p className="text-sm font-semibold text-gray-900 mb-3">Templates de rapport</p>
            <div className="mb-3 grid min-w-0 grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold uppercase text-gray-500 mb-2">Template</label>
                <select
                  value={selectedTemplateId}
                  onChange={(event) => setSelectedTemplateId(event.target.value)}
                  className="w-full min-w-0 max-w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-orange-500/25 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
                >
                  <option value="">Choisir un template</option>
                  {templates.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-gray-500 mb-2">Nom</label>
                <input
                  type="text"
                  value={templateName}
                  onChange={(event) => setTemplateName(event.target.value)}
                  placeholder="Ex: Opérations hebdo"
                  className="w-full min-w-0 max-w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-orange-500/25 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={applyTemplate}
                  disabled={!selectedTemplateId}
                  className="w-full rounded-xl bg-gray-900 px-3 py-2.5 text-sm font-semibold text-white hover:bg-black disabled:opacity-50"
                >
                  Appliquer template
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={saveTemplateAsNew}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100"
              >
                <DocumentDuplicateIcon className="w-3.5 h-3.5" />
                Sauvegarder nouveau
              </button>
              <button
                type="button"
                onClick={updateTemplate}
                disabled={!selectedTemplateId}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50"
              >
                <CheckIcon className="w-3.5 h-3.5" />
                Mettre à jour
              </button>
              <button
                type="button"
                onClick={deleteTemplate}
                disabled={!selectedTemplateId}
                className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                <TrashIcon className="w-3.5 h-3.5" />
                Supprimer
              </button>
            </div>
          </div>

          <div className="min-w-0 rounded-xl border border-neutral-200 bg-neutral-50 p-3 md:p-4 dark:border-neutral-800 dark:bg-neutral-950">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <p className="text-sm font-semibold text-gray-900">Informations à inclure</p>
              <div className="flex min-w-0 flex-wrap gap-2">
                <button
                  type="button"
                  onClick={setCoreSelection}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                >
                  Pack essentiel
                </button>
                <button
                  type="button"
                  onClick={setAllSelection}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                >
                  Tout sélectionner
                </button>
              </div>
            </div>
            <div className="grid min-w-0 grid-cols-2 gap-2 xl:grid-cols-3">
              {SECTION_CONFIG.map((section) => {
                const Icon = section.icon;
                const selected = Boolean(selectedSections[section.id]);
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => toggleSection(section.id)}
                    aria-pressed={selected}
                    className={`min-w-0 text-left rounded-xl border p-2.5 transition-colors ${
                      selected
                        ? 'border-orange-300 bg-orange-50 text-[#9c4208] dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300'
                        : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-1.5">
                      {selected ? <CheckIcon className="h-4 w-4 shrink-0" /> : <StopIcon className="h-4 w-4 shrink-0" />}
                      <Icon className="hidden h-4 w-4 shrink-0 sm:block" />
                      <span className="min-w-0 break-words text-xs font-semibold leading-snug sm:text-sm">{section.label}</span>
                    </div>
                    <p className={`mt-1 break-words text-[11px] leading-snug ${selected ? 'text-[#9c4208] dark:text-orange-300' : 'text-neutral-500 dark:text-neutral-400'}`}>
                      {section.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {error ? (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">{error}</div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={generateReport}
              disabled={loading}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#e85d00] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#b44c07] disabled:opacity-60 sm:w-auto"
            >
              {loading ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <CalendarIcon className="w-4 h-4" />}
              {loading ? 'Génération...' : 'Générer le rapport'}
            </button>
            <button
              type="button"
              onClick={exportPDF}
              disabled={!report || activeSections.length === 0}
              className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 sm:flex-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
            >
              <ArrowDownTrayIcon className="w-4 h-4" />
              Export PDF
            </button>
            <button
              type="button"
              onClick={exportExcel}
              disabled={!report || activeSections.length === 0}
              className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 sm:flex-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
            >
              <ArrowDownTrayIcon className="w-4 h-4" />
              Export Excel
            </button>
          </div>
        </section>

        {report ? (
          <>
            <section className="min-w-0 space-y-3" aria-labelledby="report-summary-title">
              <div className="flex min-w-0 flex-wrap items-end justify-between gap-2">
                <h2 id="report-summary-title" className="text-lg font-bold text-neutral-950 dark:text-white">Vue d’ensemble</h2>
                <p className="min-w-0 break-words text-xs text-neutral-500 dark:text-neutral-400">{report.period?.label || 'Période du rapport'}</p>
              </div>
              {summaryCards.length ? <dl className="grid min-w-0 grid-cols-2 gap-px overflow-hidden rounded-2xl border border-[#e7e2dc] bg-[#e7e2dc] sm:grid-cols-3 dark:border-neutral-800 dark:bg-neutral-800">
                {summaryCards.map(card => {
                  const Icon = card.icon;
                  return (
                    <div key={card.title} className="min-w-0 bg-white p-3 sm:p-4 dark:bg-neutral-900">
                      <dt className="flex min-w-0 items-center gap-2 text-xs font-medium text-neutral-600 dark:text-neutral-300">
                        <Icon className="h-4 w-4 shrink-0 text-[#b44c07] dark:text-orange-300" aria-hidden="true" />
                        <span className="min-w-0 break-words">{card.title}</span>
                      </dt>
                      <dd className="mt-2 min-w-0 break-words [overflow-wrap:anywhere] text-xl font-bold leading-tight tabular-nums tracking-tight text-neutral-950 dark:text-white">{card.value}</dd>
                      <p className="mt-1 min-w-0 break-words text-xs leading-snug text-neutral-500 dark:text-neutral-400">{card.sub}</p>
                    </div>
                  );
                })}
              </dl> : <p className="text-sm text-neutral-500">Aucun indicateur sélectionné pour cette synthèse.</p>}
            </section>

            <section className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2" aria-label="Sections du rapport">
              {activeSections.map(section => {
                const Icon = section.icon;
                const rows = getSectionRows(report, section.id);
                if (!rows.length) return null;
                return (
                  <article key={section.id} aria-labelledby={`report-section-${section.id}`} className="min-w-0 rounded-2xl border border-[#e7e2dc] bg-white p-3.5 md:p-5 dark:border-neutral-800 dark:bg-neutral-900">
                    <div className="mb-4 flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fff1e5] text-[#b44c07] dark:bg-orange-950/50 dark:text-orange-300">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <h3 id={`report-section-${section.id}`} className="break-words text-base font-bold text-neutral-950 dark:text-white">{section.label}</h3>
                        <p className="mt-0.5 break-words text-xs text-neutral-500 dark:text-neutral-400">{section.description}</p>
                      </div>
                    </div>
                    <dl className="min-w-0 divide-y divide-neutral-100 dark:divide-neutral-800">
                      {rows.map(([label, value], index) => (
                        <div key={`${section.id}-${index}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] items-start gap-3 py-2.5 text-sm">
                          <dt className="min-w-0 break-words [overflow-wrap:anywhere] text-neutral-600 dark:text-neutral-300">{label}</dt>
                          <dd className="min-w-0 break-words [overflow-wrap:anywhere] text-right font-semibold tabular-nums text-neutral-950 dark:text-white">{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <ReportChart config={getSectionChartConfig(report, section.id)} sectionId={section.id} />
                  </article>
                );
              })}
            </section>
          </>
        ) : (
          <section className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center text-gray-500">
            Génère un rapport pour afficher les données.
          </section>
        )}
      </div>
    </div>
  );
}
