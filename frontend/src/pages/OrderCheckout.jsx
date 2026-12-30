import CheckoutDeliveryFee from '../components/CheckoutDeliveryFee';
import RoutePageSkeleton from '../components/RoutePageSkeleton';
import { paymentPreview } from '../utils/paymentPreview';
import FormSteps from '../components/FormSteps';
import { PLACEHOLDER_IMAGE } from '../utils/placeholderImage';
import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import useCheckoutSelection from '../hooks/useCheckoutSelection';
import AuthContext from '../context/AuthContext';
import api, { isApiPossiblyCommittedError, isApiTimeoutError, verifyTransactionCodeAvailability } from '../services/api';
import { useToast } from '../context/ToastContext';
import { ArrowLeftIcon, BuildingStorefrontIcon, CheckCircleIcon, ClipboardDocumentListIcon, CreditCardIcon, DocumentTextIcon, ExclamationCircleIcon, LockClosedIcon, MapPinIcon, ShieldCheckIcon, ShoppingBagIcon, TagIcon, TruckIcon, UserIcon, UsersIcon } from '@heroicons/react/24/outline';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';
import { useAppSettings } from '../context/AppSettingsContext';
import SelectedAttributesList from '../components/orders/SelectedAttributesList';
import RewardPointsRedeemBox from '../components/RewardPointsRedeemBox';
import PawaPayButton from '../components/PawaPayButton';
import AddressHistoryChips from '../components/AddressHistoryChips';
import { readAddressHistory, saveAddressToHistory } from '../utils/addressHistory';
import { getCheckoutAcquisitionPayload } from '../utils/socialAttribution';
import QuotationRequestModal from '../components/quotations/QuotationRequestModal';
import { useCountry } from '../context/CountryContext';
import { readCheckoutDraft, saveCheckoutDraft, clearCheckoutDraft } from '../utils/checkoutDraft';
import { createPawaPayRouteState } from '../utils/pawapayCheckoutWindow';
import { allocatePayment } from '../utils/paymentAllocation';
import useDeliveryEstimate from '../hooks/useDeliveryEstimate';
import { readDeliveryPreference, saveDeliveryPreference } from '../utils/deliveryPreference';

const formatCurrency = (value) => formatPriceWithStoredSettings(value);

const normalizeBoolean = (value, fallback = false) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(text)) return true;
    if (['false', '0', 'no', 'off'].includes(text)) return false;
  }
  return fallback;
};

const normalizeText = (value) => String(value || '').trim().toLowerCase();
const PAYMENT_MODES = Object.freeze({
  STANDARD: 'standard',
  INSTALLMENT: 'installment',
  FULL_PAYMENT: 'full_payment',
  PAWAPAY: 'pawapay',
  SPONSOR: 'sponsor'
});

const getOrderId = (value) => {
  const raw = value?._id || value?.id;
  return raw ? String(raw) : '';
};

const extractFirstOrderId = (payload) => {
  if (!payload) return '';

  const directId = getOrderId(payload);
  if (directId) return directId;

  if (Array.isArray(payload)) {
    for (const entry of payload) {
      const id = getOrderId(entry);
      if (id) return id;
    }
  }

  const objectCandidates = [payload?.order, payload?.item, payload?.result, payload?.data];
  for (const entry of objectCandidates) {
    const id = getOrderId(entry);
    if (id) return id;
  }

  const listCandidates = [payload?.orders, payload?.items, payload?.data?.orders, payload?.data?.items];
  for (const list of listCandidates) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const id = getOrderId(entry);
      if (id) return id;
    }
  }

  return '';
};

export default function OrderCheckout() {
  const { search } = useLocation();
  const { country, loading, error } = useCountry();
  const { user } = useContext(AuthContext);
  if (loading && !error) return <RoutePageSkeleton />;
  if (!country || loading) return <div role="status" className="px-6 py-12 text-center">{error || 'Chargement de votre pays…'}</div>;
  return <OrderCheckoutContent key={`${user?._id || user?.id}:${country.id || country._id}:${search}`} />;
}

function OrderCheckoutContent() {
  const { cart, clearCart, loading: cartLoading, error: cartError, refresh: refreshCart,
    direct, partial, directItems, buyId } = useCheckoutSelection();
  const checkoutEndpoint = direct ? '/orders/checkout/direct' : '/orders/checkout';
  const selectionPayload = direct ? { directItems, cartSelection: partial } : {};
  const { user } = useContext(AuthContext);
  const { country } = useCountry();
  const draftUserId = String(user?._id || user?.id || '') + (direct ? ':' + buyId : '');
  const draftCountryId = String(country?.id || country?._id || '');
  const [savedDraft] = useState(() => readCheckoutDraft(draftUserId, draftCountryId));
  const [deliveryPreference] = useState(() => readDeliveryPreference(draftCountryId));
  const { showToast } = useToast();
  const { cities = [], communes = [], getRuntimeValue, isFeatureEnabled, t } = useAppSettings();
  const installmentsEnabled = isFeatureEnabled('enable_installments', { defaultValue: true });
  const minimumEscrowDepositPercent = Math.max(
    50,
    Math.min(100, Number(getRuntimeValue('escrow_minimum_deposit_percent', 50)) || 50)
  );
  const escrowPaymentChoices = [50, 70, 100].filter(
    (percent) => percent >= minimumEscrowDepositPercent
  );
  const navigate = useNavigate();
  const location = useLocation();
  const groupBuyId = location.state?.groupBuyId || savedDraft.groupBuyId || '';
  const [step, setStep] = useState(0);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const paymentRef = React.useRef(null);
  const editPayment = () => {
    paymentRef.current?.focus({ preventScroll: true });
    paymentRef.current?.scrollIntoView({ block: 'start' });
  };
  const progressRef = React.useRef(null);
  const steps = [t('checkout.delivery', 'Livraison'), t('checkout.summary', 'Résumé'), t('checkout.title', 'Paiement')];

  const changeStep = (next) => {
    setError('');
    setStep(next);
    requestAnimationFrame(() => {
      progressRef.current?.focus({ preventScroll: true });
      progressRef.current?.scrollIntoView({ block: 'start' });
    });
  };

  const [payments, setPayments] = useState({});
  const [pointsToRedeem, setPointsToRedeem] = useState(0);
  const [chosenPercent, setPaymentPercent] = useState(Number(savedDraft.paymentPercent) || 100);
  const paymentPercent = escrowPaymentChoices.includes(chosenPercent) ? chosenPercent : 100;
  const [promoStates, setPromoStates] = useState({});
  const [promoLoadingBySeller, setPromoLoadingBySeller] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [groupBuyInfo, setGroupBuyInfo] = useState(null);

  useEffect(() => {
    if (!groupBuyId) return;
    api
      .get(`/group-buys/${groupBuyId}`)
      .then(({ data }) => setGroupBuyInfo(data))
      .catch(() => setGroupBuyInfo(null));
  }, [groupBuyId]);
  const [orderConfirmed, setOrderConfirmed] = useState(false);
  const [checkoutStatus, setCheckoutStatus] = useState('');
  const [paymentMode, setPaymentMode] = useState(savedDraft.paymentMode || PAYMENT_MODES.PAWAPAY);
  const [installmentPaymentMethod, setInstallmentPaymentMethod] = useState(savedDraft.installmentPaymentMethod || 'pawapay');
  const [sponsorPhone, setSponsorPhone] = useState('');
  const [sponsorMessage, setSponsorMessage] = useState('');
  const [sponsorResolved, setSponsorResolved] = useState(null); // { found, name }
  const [sponsorResolving, setSponsorResolving] = useState(false);
  const [guarantor, setGuarantor] = useState({
    fullName: '',
    phone: '',
    relation: '',
    nationalId: '',
    address: ''
  });
  const [installmentEligibility, setInstallmentEligibility] = useState({
    score: null,
    riskLevel: ''
  });
  const [deliveryMode, setDeliveryMode] = useState(deliveryPreference.deliveryMode || savedDraft.deliveryMode || 'PICKUP');
  const [shippingAddress, setShippingAddress] = useState({
    cityId: '',
    communeId: '',
    addressLine: user?.address || '',
    phone: user?.phone || '',
    ...savedDraft.shippingAddress,
    ...(deliveryPreference.cityId ? { cityId: deliveryPreference.cityId, communeId: deliveryPreference.communeId || '' } : {})
  });
  const [addressHistory, setAddressHistory] = useState(readAddressHistory);
  const [quotationProducts, setQuotationProducts] = useState([]);

  useEffect(() => {
    saveDeliveryPreference(draftCountryId, { deliveryMode, cityId: shippingAddress.cityId, communeId: shippingAddress.communeId });
    if (orderConfirmed) clearCheckoutDraft(draftUserId, draftCountryId);
    else saveCheckoutDraft(draftUserId, draftCountryId, {
      deliveryMode, shippingAddress, paymentMode, paymentPercent, installmentPaymentMethod, groupBuyId
    });
  }, [draftUserId, draftCountryId, orderConfirmed, deliveryMode, shippingAddress, paymentMode, paymentPercent, installmentPaymentMethod, groupBuyId]);

  const handlePawaPayResult = (result) => {
    if (result.status === 'completed') {
      clearCheckoutDraft(draftUserId, draftCountryId);
      if (direct) clearCart();
      else void refreshCart();
    }
    navigate(result.path, { state: createPawaPayRouteState(result) });
  };

  // Fill the delivery address from a saved history entry (click only).
  const applyShippingFromHistory = (item) => {
    setShippingAddress((prev) => ({
      ...prev,
      cityId: item.cityId || '',
      communeId: item.communeId || '',
      addressLine: item.address || '',
      phone: item.contactPhone || prev.phone
    }));
  };

  // Fill the delivery address from the connected user's profile (click only).
  const autofillShippingFromProfile = () => {
    if (!user) return;
    const profileCityId = String(user.cityId?._id || user.cityId || '');
    const profileCommuneId = String(user.communeId?._id || user.communeId || '');
    const cityId = cities.some((entry) => String(entry?._id) === profileCityId) ? profileCityId : '';
    const communeId = communes.some((entry) => String(entry?._id) === profileCommuneId)
      ? profileCommuneId
      : '';
    setShippingAddress((prev) => ({
      ...prev,
      cityId,
      communeId: cityId ? communeId : '',
      addressLine: user.address || '',
      phone: user.phone || prev.phone
    }));
  };

  const totals = cart.totals || { subtotal: 0, quantity: 0 };
  const fullPaymentPromotionEnabled = normalizeBoolean(
    getRuntimeValue('full_payment_promotion_enabled', true),
    true
  );
  const fullPaymentFreeDeliveryEnabled = normalizeBoolean(
    getRuntimeValue('enable_full_payment_free_delivery', true),
    true
  );
  const fullPaymentLabelText =
    String(
      getRuntimeValue('full_payment_label_text', t('checkout.fullPaymentBadge', 'BEST VALUE')) || ''
    ).trim() || t('checkout.fullPaymentBadge', 'BEST VALUE');
  const isInstallmentPayment = paymentMode === PAYMENT_MODES.INSTALLMENT;
  const isFullPaymentSelected =
    paymentMode === PAYMENT_MODES.FULL_PAYMENT &&
    fullPaymentPromotionEnabled &&
    fullPaymentFreeDeliveryEnabled;
  const isPawaPayPayment = paymentMode === PAYMENT_MODES.PAWAPAY;
  const hasFreeDelivery = isFullPaymentSelected || (isPawaPayPayment && paymentPercent >= 100 && fullPaymentPromotionEnabled && fullPaymentFreeDeliveryEnabled);
  const paysWithPawaPay = isPawaPayPayment || (isInstallmentPayment && installmentPaymentMethod === 'pawapay');
  const isSponsorPayment = paymentMode === PAYMENT_MODES.SPONSOR;
  const payForOtherEnabled = normalizeBoolean(getRuntimeValue('enable_pay_for_other', false), false);
  const pawaPayOnlyMode = true;

  // Resolve the entered payer phone → confirm which HDMarket user it belongs to.
  useEffect(() => {
    if (!isSponsorPayment) return undefined;
    const phone = String(sponsorPhone || '').trim();
    if (phone.length < 5) {
      setSponsorResolved(null);
      return undefined;
    }
    let cancelled = false;
    setSponsorResolving(true);
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/orders/sponsor/resolve', { params: { phone } });
        if (!cancelled) setSponsorResolved(data?.found ? { found: true, name: data.name } : { found: false });
      } catch {
        if (!cancelled) setSponsorResolved({ found: false });
      } finally {
        if (!cancelled) setSponsorResolving(false);
      }
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isSponsorPayment, sponsorPhone]);

  const items = cart.items || [];
  const hasPickupOnlyProducts = useMemo(
    () =>
      items.some(
        (item) => item?.product?.deliveryAvailable === false && item?.product?.pickupAvailable !== false
      ),
    [items]
  );
  const isInstallmentProductEligible = useMemo(() => {
    if (!installmentsEnabled) return false;
    if (items.length !== 1) return false;
    const product = items[0]?.product;
    if (!product?.installmentEnabled) return false;
    const start = product.installmentStartDate ? new Date(product.installmentStartDate) : null;
    const end = product.installmentEndDate ? new Date(product.installmentEndDate) : null;
    if (!start || Number.isNaN(start.getTime()) || !end || Number.isNaN(end.getTime())) return false;
    const now = new Date();
    return now >= start && now <= end;
  }, [items, installmentsEnabled]);
  const installmentProduct = isInstallmentProductEligible ? items[0]?.product : null;
  const installmentMinAmount = Math.min(Math.round(Number(totals.subtotal || 0)), Math.max(10, Math.round(Number(installmentProduct?.installmentMinAmount || 0))));
  const installmentDuration = Number(installmentProduct?.installmentDuration || 0);
  const installmentRequiresGuarantor = Boolean(installmentProduct?.installmentRequireGuarantor);
  const installmentBaseFirstPaymentAmount = useMemo(() => {
    if (!isInstallmentProductEligible) return 0;
    const subtotal = Number(totals.subtotal || 0);
    const minAmount = Math.max(10, Math.round(Number(installmentMinAmount || 0)));
    if (!Number.isFinite(subtotal) || subtotal <= 0) return 0;
    const first = Math.min(Math.round(subtotal), minAmount);
    return subtotal - first > 0 && subtotal - first < 10 ? Math.round(subtotal) : first;
  }, [isInstallmentProductEligible, totals.subtotal, installmentMinAmount]);
  const sellerGroups = useMemo(() => {
    const groups = new Map();
    items.forEach((item) => {
      const seller = item?.product?.user || null;
      const rawSellerId = seller?._id;
      const sellerId = rawSellerId ? String(rawSellerId) : 'unknown';
      const sellerName = seller?.shopName || seller?.name || 'Vendeur';
      const sellerPhone = seller?.phone || item?.product?.contactPhone || '';
      const sellerLogo = seller?.shopLogo || seller?.logo || seller?.avatar || '';
      const sellerIsShop = Boolean(seller?.shopName || seller?.accountType === 'shop');
      if (!groups.has(sellerId)) {
        groups.set(sellerId, {
          sellerId,
          sellerName,
          sellerPhone,
          sellerLogo,
          sellerIsShop,
          items: [],
          subtotal: 0
        });
      }
      const group = groups.get(sellerId);
      group.items.push(item);
      group.subtotal += Number(item?.lineTotal || 0);
    });
    return Array.from(groups.values());
  }, [items]);

  const selectedCity = useMemo(
    () => cities.find((entry) => String(entry?._id) === String(shippingAddress.cityId)) || null,
    [cities, shippingAddress.cityId]
  );
  const availableCommunes = useMemo(
    () =>
      communes.filter((entry) => {
        const entryCityId = entry?.cityId?._id || entry?.cityId;
        return String(entryCityId || '') === String(shippingAddress.cityId || '');
      }),
    [communes, shippingAddress.cityId]
  );
  const deliveryEstimate = useDeliveryEstimate({
    items, cityId: shippingAddress.cityId, communeId: shippingAddress.communeId,
    enabled: deliveryMode === 'DELIVERY' && !hasPickupOnlyProducts,
    countryId: draftCountryId
  });
  const deliveryPreviewBySeller = useMemo(() => {
    const result = {};
    sellerGroups.forEach((group) => {
      if (deliveryMode !== 'DELIVERY') {
        result[group.sellerId] = { fee: 0, source: 'PICKUP' };
        return;
      }
      if (hasPickupOnlyProducts) {
        result[group.sellerId] = { fee: 0, source: 'PICKUP' };
        return;
      }
      result[group.sellerId] = deliveryEstimate.data?.bySeller?.[group.sellerId] || { fee: null, pending: true };
    });
    return result;
  }, [deliveryMode, hasPickupOnlyProducts, deliveryEstimate.data, sellerGroups]);

  const deliveryFeePreviewTotal = useMemo(
    () =>
      Object.values(deliveryPreviewBySeller).reduce((sum, entry) => sum + Number(entry?.fee || 0), 0),
    [deliveryPreviewBySeller]
  );
  const getSellerPromoState = (sellerId) =>
    promoStates[sellerId] || { status: 'idle', message: '', code: '', pricing: null, promo: null };

  const isPromoAppliedForSeller = (sellerId) => {
    const state = getSellerPromoState(sellerId);
    const typedCode = String(payments[sellerId]?.promoCode || '').trim().toUpperCase();
    return state.status === 'valid' && Boolean(typedCode) && typedCode === state.code;
  };

  // Mirrors calculateGroupBuyUnitPrice / applyGroupBuyPricing server-side
  // exactly (same ratio formula) so the amount pre-committed to PawaPay
  // matches what the backend will actually charge once the order is created
  // — a mismatch there rejects the order after the customer has already paid.
  const groupBuyProductId = String(groupBuyInfo?.productId?._id || groupBuyInfo?.productId || '');
  const isGroupBuyMember = (groupBuyInfo?.members || []).some(
    (member) => String(member?.userId?._id || member?.userId || '') === String(user?._id || user?.id || '')
  );
  const getGroupBuyDiscountForGroup = (group) => {
    if (
      isInstallmentPayment ||
      !groupBuyInfo ||
      groupBuyInfo.status !== 'filled' ||
      !groupBuyProductId ||
      !isGroupBuyMember
    ) {
      return 0;
    }
    const original = Math.max(0, Number(groupBuyInfo.originalPrice || 0));
    const grouped = Math.max(0, Number(groupBuyInfo.groupPrice || 0));
    if (original <= 0) return 0;
    const ratio = Math.min(1, grouped / original);
    return group.items.reduce((sum, item) => {
      const itemProductId = String(item?.product?._id || item?.product || '');
      if (itemProductId !== groupBuyProductId) return sum;
      const currentUnitPrice = Number(item?.unitPrice ?? item?.product?.price ?? 0);
      const discountedUnitPrice = Math.round(currentUnitPrice * ratio);
      const quantity = Number(item?.quantity || 1);
      return sum + Math.max(0, (currentUnitPrice - discountedUnitPrice) * quantity);
    }, 0);
  };

  const getSellerEffectiveSubtotal = (group) => {
    if (isInstallmentPayment) return Number(group.subtotal || 0);
    const groupBuyDiscount = getGroupBuyDiscountForGroup(group);
    if (!isPromoAppliedForSeller(group.sellerId)) {
      return Math.max(0, Number(group.subtotal || 0) - groupBuyDiscount);
    }
    const finalAmount = Number(getSellerPromoState(group.sellerId)?.pricing?.finalAmount);
    const base = Number.isFinite(finalAmount) ? finalAmount : Number(group.subtotal || 0);
    return Math.max(0, base - groupBuyDiscount);
  };

  const checkoutSubtotal = useMemo(() => {
    if (isInstallmentPayment) return Number(totals.subtotal || 0);
    return sellerGroups.reduce((sum, group) => sum + getSellerEffectiveSubtotal(group), 0);
  }, [isInstallmentPayment, totals.subtotal, sellerGroups, promoStates, payments, groupBuyInfo, user]);

  const checkoutSavings = useMemo(() => {
    if (isInstallmentPayment) return 0;
    return sellerGroups.reduce((sum, group) => {
      const original = Number(group.subtotal || 0);
      const effective = getSellerEffectiveSubtotal(group);
      return sum + Math.max(0, original - effective);
    }, 0);
  }, [isInstallmentPayment, sellerGroups, promoStates, payments, groupBuyInfo, user]);

  const effectiveDeliveryFeePreviewTotal = useMemo(() => {
    if (deliveryMode !== 'DELIVERY') return 0;
    if (hasFreeDelivery) return 0;
    return Number(deliveryFeePreviewTotal || 0);
  }, [deliveryMode, hasFreeDelivery, deliveryFeePreviewTotal]);

  const deliveryPending = deliveryMode === 'DELIVERY' &&
    Object.values(deliveryPreviewBySeller).some((entry) => entry.pending);
  const deliveryEstimatePending = !hasFreeDelivery && deliveryPending;
  const deliveryFeeRow = deliveryMode === 'DELIVERY' && (
    <CheckoutDeliveryFee fee={deliveryFeePreviewTotal} pending={deliveryPending}
      waived={hasFreeDelivery} formatCurrency={formatCurrency} t={t} />
  );
  const previewPayment = (percent) => {
    const amount = paymentPreview(percent, {
      subtotal: checkoutSubtotal,
      deliveryFee: deliveryMode === 'DELIVERY' ? deliveryFeePreviewTotal : 0,
      deliveryPending,
      freeOnFull: fullPaymentPromotionEnabled && fullPaymentFreeDeliveryEnabled
    });
    return amount === null ? 'À confirmer' : formatCurrency(amount);
  };

  const checkoutTotalWithDelivery = useMemo(
    () =>
      Number(
        (
          Number(checkoutSubtotal || 0) +
          (deliveryMode === 'DELIVERY'
            ? Number(effectiveDeliveryFeePreviewTotal || 0)
            : 0)
        ).toFixed(2)
      ),
    [checkoutSubtotal, isInstallmentPayment, deliveryMode, effectiveDeliveryFeePreviewTotal]
  );
  const depositAmount = useMemo(() => Math.round(checkoutSubtotal * 0.25), [checkoutSubtotal]);
  const installmentBalanceAfterMinimum = checkoutTotalWithDelivery - installmentBaseFirstPaymentAmount;
  const installmentFirstPaymentAmount = installmentBalanceAfterMinimum > 0 && installmentBalanceAfterMinimum < 10
    ? checkoutTotalWithDelivery : installmentBaseFirstPaymentAmount;
  const installmentRemainingAmount = Math.max(0, checkoutTotalWithDelivery - installmentFirstPaymentAmount);
  const remainingAmount = Math.max(0, Number(checkoutTotalWithDelivery || 0) - depositAmount);
  // PawaPay lets the buyer pay 50/70/100% now; the rest is collected at
  // delivery or in-store pickup. An enabled free-delivery offer requires 100%.
  // The total includes delivery whenever the offer does not apply.
  const pawaPayPaidAmount = isPawaPayPayment
    ? Math.round((Number(checkoutTotalWithDelivery || 0) * paymentPercent) / 100)
    : Number(checkoutTotalWithDelivery || 0);
  const pawaPayRemainingAmount = isPawaPayPayment
    ? Math.max(0, Number(checkoutTotalWithDelivery || 0) - pawaPayPaidAmount)
    : 0;
  const pawaPaySellerPayments = isPawaPayPayment && !deliveryEstimatePending ? allocatePayment(pawaPayPaidAmount, sellerGroups.map(group => ({
    key: group.sellerId,
    amount: getSellerEffectiveSubtotal(group) +
      (!isInstallmentPayment && deliveryMode === 'DELIVERY' && !hasFreeDelivery
        ? Number(deliveryPreviewBySeller[group.sellerId]?.fee || 0) : 0)
  }))) : new Map();
  const summaryPaidAmount = isInstallmentPayment
    ? installmentFirstPaymentAmount
    : isFullPaymentSelected
      ? checkoutTotalWithDelivery
      : isPawaPayPayment
        ? pawaPayPaidAmount
        : isSponsorPayment ? checkoutTotalWithDelivery : depositAmount;
  const summaryRemainingAmount =
    isInstallmentPayment
      ? installmentRemainingAmount
      : isFullPaymentSelected
        ? 0
        : isPawaPayPayment
          ? pawaPayRemainingAmount
          : isSponsorPayment ? 0 : remainingAmount;
  const summaryOrderTotal = Number(checkoutTotalWithDelivery || 0);
  const pawaPayRequiredAmount = isInstallmentPayment
    ? Number(installmentFirstPaymentAmount || 0)
    : pawaPayPaidAmount;
  const summaryPrimaryPaymentLabel = isInstallmentPayment
    ? t('checkout.firstPayment', 'Premier paiement')
    : isFullPaymentSelected
      ? t('checkout.fullPayment', 'Paiement intégral')
      : isPawaPayPayment
        ? paymentPercent >= 100
          ? 'Paiement PawaPay'
          : `Paiement PawaPay (${paymentPercent}%)`
        : isSponsorPayment ? 'Total réglé par le proche' : t('checkout.deposit25', 'Acompte (25%)');
  const paymentModeDescription = isInstallmentPayment
    ? t('checkout.installmentDescription', 'Cette commande sera traitée en paiement par tranche après validation du vendeur.')
    : isFullPaymentSelected
      ? t('checkout.fullDescription', 'Vous payez le montant total maintenant pour confirmer la commande.')
      : isPawaPayPayment
        ? 'PawaPay s’ouvre à la confirmation pour un paiement sécurisé par Mobile Money.'
        : isSponsorPayment ? 'Votre proche règle les articles et les frais de livraison.' : t('checkout.depositDescription', 'Un acompte de 25% est requis pour confirmer votre commande.');
  const paymentCommitmentMessage = isInstallmentPayment
    ? installmentPaymentMethod === 'pawapay'
      ? `${formatCurrency(summaryPaidAmount)} seront réglés avec PawaPay pour activer l’échéancier.`
      : `Merci de payer le premier montant de ${formatCurrency(summaryPaidAmount)} puis de suivre l’échéancier.`
    : isFullPaymentSelected
      ? `Paiement intégral demandé : ${formatCurrency(summaryPaidAmount)}.`
      : isPawaPayPayment
        ? paymentPercent >= 100
          ? 'Après confirmation, PawaPay s’ouvre pour finaliser la commande.'
          : `${formatCurrency(pawaPayPaidAmount)} maintenant avec PawaPay — le reste (${formatCurrency(
              pawaPayRemainingAmount
            )}) sera à régler ${deliveryMode === 'PICKUP' ? 'au retrait en boutique' : 'à la livraison'}.`
        : isSponsorPayment ? 'Votre proche reçoit une demande pour la commande, livraison comprise.' : sellerGroups.length > 1
          ? 'Merci de payer l’acompte indiqué pour chaque vendeur avant validation.'
          : `Merci de payer exactement ${formatCurrency(depositAmount)} avant validation.`;
  const showFullPaymentOption = fullPaymentPromotionEnabled && fullPaymentFreeDeliveryEnabled;
  const pawaPayEligible = true;

  const paymentModeCards = useMemo(() => {
    const sponsorCard = {
      id: PAYMENT_MODES.SPONSOR,
      title: t('checkout.sponsor', 'Un proche paie'),
      subtitle: t('checkout.sponsorSubtitle', 'Demandez à un proche de régler votre commande.'),
      eyebrow: 'Proche', icon: UsersIcon, amount: 0,
      amountDisplay: t('checkout.none', 'Aucun'),
      bullets: ['Il reçoit une notification', 'Il paie avec PawaPay', 'Livraison à votre adresse']
    };
    if (pawaPayOnlyMode) {
      const cards = [{
        id: PAYMENT_MODES.PAWAPAY,
        title: 'PawaPay',
        subtitle: 'Paiement sécurisé par MTN MoMo ou Airtel Money.',
        eyebrow: 'Sécurisé',
        icon: ShieldCheckIcon,
        amount: checkoutTotalWithDelivery,
        amountDisplay: formatCurrency(checkoutTotalWithDelivery),
        bullets: ['Aucun ID de transaction', 'Confirmation automatique', 'Protection HDMarket']
      }];
      if (isInstallmentProductEligible) {
        cards.push({
          id: PAYMENT_MODES.INSTALLMENT,
          title: t('checkout.installment', 'Paiement par tranche'),
          subtitle: 'Premier versement avec PawaPay, puis échéancier automatisé.',
          eyebrow: `${installmentDuration || 0} jours`,
          icon: ClipboardDocumentListIcon,
          amount: installmentFirstPaymentAmount,
          amountDisplay: formatCurrency(installmentFirstPaymentAmount),
          bullets: ['PawaPay sécurisé', 'Aucun ID manuel', 'Suivi des tranches']
        });
      }
      if (payForOtherEnabled) cards.push(sponsorCard);
      return cards;
    }
    const baseCards = [
      {
        id: PAYMENT_MODES.STANDARD,
        title: t('checkout.classic', 'Paiement classique'),
        subtitle: t('checkout.classicSubtitle', 'Acompte pour réserver, solde à régler plus tard.'),
        eyebrow: 'Flexible',
        icon: CreditCardIcon,
        amountLabel: 'À payer maintenant',
        amount: depositAmount,
        remainingLabel: 'Solde après validation',
        remaining: remainingAmount,
        bullets: ['25% maintenant', 'Solde à la livraison', 'Validation admin']
      }
    ];

    if (showFullPaymentOption) {
      baseCards.push({
        id: PAYMENT_MODES.FULL_PAYMENT,
        title: t('checkout.full', 'Paiement intégral'),
        subtitle: t('checkout.fullSubtitle', 'Tout payer maintenant pour confirmer la commande.'),
        eyebrow: fullPaymentLabelText,
        icon: ShieldCheckIcon,
        amountLabel: 'Total à payer',
        amount: checkoutTotalWithDelivery,
        remainingLabel: 'Reste à payer',
        remaining: 0,
        bullets: [
          'Paiement total',
          'Frais verrouillés',
          deliveryMode === 'DELIVERY' && Number(deliveryFeePreviewTotal || 0) > 0
            ? `Économie ${formatCurrency(deliveryFeePreviewTotal)}`
            : 'Traitement prioritaire'
        ].filter(Boolean)
      });
    }

    if (isInstallmentProductEligible) {
      baseCards.push({
        id: PAYMENT_MODES.INSTALLMENT,
        title: t('checkout.installment', 'Paiement par tranche'),
        subtitle: t('checkout.installmentSubtitle', 'Premier versement, puis échéancier suivi.'),
        eyebrow: `${installmentDuration || 0} jours`,
        icon: ClipboardDocumentListIcon,
        amountLabel: 'Premier paiement',
        amount: installmentFirstPaymentAmount,
        remainingLabel: 'Reste échelonné',
        remaining: installmentRemainingAmount,
        bullets: [
          'Validation vendeur',
          'Suivi des tranches',
          installmentRequiresGuarantor ? 'Garant requis' : 'Garant selon profil'
        ]
      });
    }

    if (pawaPayEligible) {
      baseCards.push({
        id: PAYMENT_MODES.PAWAPAY,
        title: 'PawaPay',
        subtitle: 'Paiement sécurisé par MTN MoMo ou Airtel Money.',
        eyebrow: 'Auto',
        icon: ShieldCheckIcon,
        amountLabel: 'À payer',
        amount: checkoutTotalWithDelivery,
        amountDisplay: formatCurrency(checkoutTotalWithDelivery),
        bullets: [
          'Aucun code transaction',
          'Confirmation automatique',
          'Paiement Mobile Money'
        ]
      });
    }

    if (payForOtherEnabled) {
      baseCards.push({
        id: PAYMENT_MODES.SPONSOR,
        title: t('checkout.sponsor', 'Un proche paie'),
        subtitle: t('checkout.sponsorSubtitle', 'Demandez à un proche de régler votre commande.'),
        eyebrow: 'Proche',
        icon: UsersIcon,
        amountLabel: 'À payer maintenant',
        amount: checkoutTotalWithDelivery,
        amountDisplay: deliveryEstimatePending ? 'À confirmer' : formatCurrency(checkoutTotalWithDelivery),
        remainingLabel: 'Réglé par',
        remaining: 0,
        remainingDisplay: 'Le proche',
        bullets: [
          'Il reçoit une notification',
          'Il approuve puis paie',
          'Livraison à votre adresse'
        ]
      });
    }

    return baseCards;
  }, [
    checkoutTotalWithDelivery,
    deliveryEstimatePending,
    deliveryFeePreviewTotal,
    deliveryMode,
    depositAmount,
    fullPaymentLabelText,
    installmentDuration,
    installmentFirstPaymentAmount,
    installmentRemainingAmount,
    installmentRequiresGuarantor,
    isInstallmentProductEligible,
    remainingAmount,
    showFullPaymentOption,
    sellerGroups,
    t,
    pawaPayEligible,
    payForOtherEnabled,
    pawaPayOnlyMode
  ]);

  useEffect(() => {
    if (
      pawaPayOnlyMode &&
      ![PAYMENT_MODES.PAWAPAY, PAYMENT_MODES.INSTALLMENT, ...(payForOtherEnabled ? [PAYMENT_MODES.SPONSOR] : [])].includes(paymentMode)
    ) {
      setPaymentMode(PAYMENT_MODES.PAWAPAY);
    }
    if (pawaPayOnlyMode && installmentPaymentMethod !== 'pawapay') {
      setInstallmentPaymentMethod('pawapay');
    }
  }, [installmentPaymentMethod, pawaPayOnlyMode, paymentMode, payForOtherEnabled]);

  useEffect(() => {
    if (
      paymentMode === PAYMENT_MODES.FULL_PAYMENT &&
      (!fullPaymentPromotionEnabled || !fullPaymentFreeDeliveryEnabled)
    ) {
      setPaymentMode(PAYMENT_MODES.STANDARD);
    }
  }, [paymentMode, fullPaymentPromotionEnabled, fullPaymentFreeDeliveryEnabled]);

  useEffect(() => {
    if (hasPickupOnlyProducts && deliveryMode === 'DELIVERY') {
      setDeliveryMode('PICKUP');
    }
  }, [hasPickupOnlyProducts, deliveryMode]);

  useEffect(() => {
    setShippingAddress((prev) => ({
      ...prev,
      phone: prev.phone || user?.phone || '',
      addressLine: prev.addressLine || user?.address || ''
    }));
  }, [user?.address, user?.phone]);

  useEffect(() => {
    if (shippingAddress.cityId) return;
    const preferredCityName = user?.preferredCity || user?.city || '';
    const normalizedPreferredCity = normalizeText(preferredCityName);
    const matched = cities.find(
      (entry) => normalizeText(entry?.name || '') === normalizedPreferredCity
    );
    if (matched?._id) {
      setShippingAddress((prev) => ({ ...prev, cityId: String(matched._id) }));
    } else if (cities[0]?._id) {
      setShippingAddress((prev) => ({ ...prev, cityId: String(cities[0]._id) }));
    }
  }, [cities, shippingAddress.cityId, user?.preferredCity, user?.city]);

  useEffect(() => {
    if (!shippingAddress.cityId) return;
    const hasSelectedCommune = availableCommunes.some(
      (entry) => String(entry?._id) === String(shippingAddress.communeId)
    );
    if (!hasSelectedCommune) {
      const normalizedUserCommune = normalizeText(user?.commune || '');
      const preferredCommune = normalizedUserCommune
        ? availableCommunes.find(
            (entry) => normalizeText(entry?.name || '') === normalizedUserCommune
          )
        : null;
      const nextCommuneId = preferredCommune?._id
        ? String(preferredCommune._id)
        : availableCommunes[0]?._id
          ? String(availableCommunes[0]._id)
          : '';
      setShippingAddress((prev) => ({ ...prev, communeId: nextCommuneId }));
    }
  }, [availableCommunes, shippingAddress.cityId, shippingAddress.communeId, user?.commune]);

  useEffect(() => {
    setPayments((prev) => {
      const next = {};
      sellerGroups.forEach((group) => {
        const key = group.sellerId;
        const existing = prev[key] || {};
        next[key] = {
          payerName: existing.payerName ?? user?.name ?? '',
          transactionCode: existing.transactionCode ?? '',
          promoCode: existing.promoCode ?? ''
        };
      });
      return next;
    });
    setPromoStates((prev) => {
      const next = {};
      sellerGroups.forEach((group) => {
        const key = group.sellerId;
        next[key] = prev[key] || { status: 'idle', message: '', code: '', pricing: null, promo: null };
      });
      return next;
    });
  }, [sellerGroups, user?.name]);

  useEffect(() => {
    if (!isInstallmentProductEligible) {
      setInstallmentEligibility({ score: null, riskLevel: '' });
      return;
    }
    let active = true;
    api
      .get('/orders/installment/eligibility')
      .then(({ data }) => {
        if (!active) return;
        setInstallmentEligibility({
          score: Number(data?.score ?? 0),
          riskLevel: data?.riskLevel || 'medium'
        });
      })
      .catch(() => {
        if (!active) return;
        setInstallmentEligibility({ score: null, riskLevel: '' });
      });
    return () => {
      active = false;
    };
  }, [isInstallmentProductEligible]);

  const reconcileCheckoutAfterTimeout = async ({
    transactionCodes = [],
    expectedCount = 1,
    paymentType = '',
    paymentSource = ''
  } = {}) => {
    const normalizedCodes = Array.from(
      new Set(
        (Array.isArray(transactionCodes) ? transactionCodes : [])
          .map((code) => String(code || '').replace(/\D/g, '').trim())
          .filter((code) => code.length === 10)
      )
    );
    const canMatchByPawaPay =
      String(paymentSource || '').toLowerCase() === 'pawapay' || String(paymentType || '').toLowerCase() === 'full';
    if (!normalizedCodes.length && !canMatchByPawaPay) {
      return {
        confirmed: false,
        matchedCount: 0,
        expectedCount: Math.max(1, Number(expectedCount || 1)),
        orderId: ''
      };
    }

    try {
      const { data } = await api.get('/orders', {
        params: { page: 1, limit: 40 },
        skipCache: true,
        skipDedupe: true,
        timeout: 15_000,
        headers: { 'x-skip-cache': '1', 'x-skip-dedupe': '1' }
      });
      const orders = Array.isArray(data) ? data : data?.items || [];
      const now = Date.now();
      const cutoffMs = 20 * 60 * 1000;
      const matchedCodes = new Set();
      let orderId = '';

      const recentOrders = orders
        .filter((order) => {
          const createdAtMs = new Date(order?.createdAt || 0).getTime();
          if (!Number.isFinite(createdAtMs) || now - createdAtMs > cutoffMs) return false;
          if (paymentType && String(order?.paymentType || '') !== String(paymentType)) return false;
          if (paymentSource && String(order?.paymentSource || '') !== String(paymentSource)) return false;
          return true;
        })
        .sort((a, b) => new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime());

      recentOrders.forEach((order) => {
        const createdAtMs = new Date(order?.createdAt || 0).getTime();
        if (!Number.isFinite(createdAtMs) || now - createdAtMs > cutoffMs) return;
        const sourceMatched =
          canMatchByPawaPay &&
          String(order?.paymentSource || '').toLowerCase() === 'pawapay' &&
          ['paid', 'paid_full'].includes(String(order?.paymentStatus || '').toLowerCase());
        const orderCode = String(order?.paymentTransactionCode || '').replace(/\D/g, '').trim();
        if ((orderCode && normalizedCodes.includes(orderCode)) || sourceMatched) {
          if (orderCode) {
            matchedCodes.add(orderCode);
          }
          if (sourceMatched) {
            matchedCodes.add(`pawapay:${getOrderId(order) || createdAtMs}`);
          }
          if (!orderId) {
            orderId = getOrderId(order);
          }
        }
      });

      const expected = Math.max(1, Number(expectedCount || normalizedCodes.length || 1));
      return {
        confirmed: matchedCodes.size >= Math.min(expected, normalizedCodes.length || expected),
        matchedCount: matchedCodes.size,
        expectedCount: expected,
        orderId
      };
    } catch {
      return {
        confirmed: false,
        matchedCount: 0,
        expectedCount: Math.max(1, Number(expectedCount || normalizedCodes.length || 1)),
        orderId: ''
      };
    }
  };

  const validatePawaPayCheckout = () => {
    let message = '';
    if (cartLoading) {
      message = 'Votre panier est en cours de vérification.';
    } else if (!items.length) {
      message = 'Votre panier est vide.';
    } else if (deliveryMode === 'DELIVERY' && hasPickupOnlyProducts) {
      message = 'Le mode livraison est indisponible car votre panier contient un produit retrait boutique uniquement.';
    } else if (
      deliveryMode === 'DELIVERY' &&
      (!shippingAddress.cityId || !shippingAddress.communeId)
    ) {
      message = 'Sélectionnez la ville et la commune de livraison.';
    } else if (deliveryMode === 'DELIVERY' && !shippingAddress.addressLine?.trim()) {
      message = 'Renseignez une adresse de livraison.';
    } else if (deliveryMode === 'DELIVERY' && !shippingAddress.phone?.trim()) {
      message = 'Renseignez le numéro de téléphone pour la livraison.';
    } else if (deliveryEstimatePending) {
      message = deliveryEstimate.error || 'Attendez le calcul des frais de livraison avant de payer.';
    } else if (
      sellerGroups.some((group) => !group.sellerId || group.sellerId === 'unknown')
    ) {
      message = 'Impossible de déterminer le vendeur pour certains articles.';
    } else if (
      sellerGroups.some((group) => {
        const entry = payments[group.sellerId] || {};
        const typedCode = String(entry.promoCode || '').trim().toUpperCase();
        return typedCode && !isPromoAppliedForSeller(group.sellerId);
      })
    ) {
      message = 'Veuillez appliquer/valider chaque code promo saisi avant de confirmer.';
    } else if (isInstallmentPayment) {
      const firstAmount = Number(installmentFirstPaymentAmount || 0);
      if (!isInstallmentProductEligible || !installmentProduct) {
        message = 'Le paiement par tranche n’est pas disponible pour cette commande.';
      } else if (!Number.isFinite(firstAmount) || firstAmount < installmentMinAmount) {
        message = `Le premier paiement minimum est de ${formatCurrency(installmentMinAmount)}.`;
      } else if (firstAmount > checkoutTotalWithDelivery) {
        message = 'Le premier paiement ne peut pas dépasser le total de la commande.';
      } else if (
        installmentRequiresGuarantor &&
        (!guarantor.fullName || !guarantor.phone || !guarantor.relation || !guarantor.address)
      ) {
        message = 'Les informations du garant sont requises pour ce produit.';
      }
    }

    setError(message);
    if (message) {
      showToast(message, { variant: 'error' });
      return message;
    }
    return true;
  };

  const pawaPayActionContext = isInstallmentPayment
    ? {
        kind: 'INSTALLMENT_CHECKOUT',
        ...(direct && !partial && { directPurchase: true }),
        productId: installmentProduct?._id,
        quantity: Number(items[0]?.quantity || 1),
        selectedAttributes: items[0]?.selectedAttributes || [],
        firstPaymentAmount: Number(installmentFirstPaymentAmount || 0),
        guarantor,
        deliveryMode,
        shippingAddress
      }
    : {
        kind: 'ORDER_CHECKOUT',
        ...(partial && { cartSelection: true }),
        items: items.map((item) => ({
          productId: item.product?._id || item.product,
          quantity: item.quantity,
          selectedAttributes: item.selectedAttributes || []
        })),
        deliveryMode,
        shippingAddress,
        pointsToRedeem,
        groupBuyId,
        paymentPercent,
        promoEntries: sellerGroups
          .map((group) => {
            const entry = payments[group.sellerId] || {};
            const normalizedPromoCode = String(entry.promoCode || '').trim().toUpperCase();
            return {
              sellerId: group.sellerId,
              promoCode: isPromoAppliedForSeller(group.sellerId) ? normalizedPromoCode : ''
            };
          })
          .filter((entry) => entry.promoCode)
      };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading || paymentBusy || (step === 2 && paysWithPawaPay)) return;
    if (!items.length) {
      setError('Votre panier est vide.');
      return;
    }
    if (deliveryMode === 'DELIVERY' && hasPickupOnlyProducts) {
      setError('Le mode livraison est indisponible car votre panier contient un produit retrait boutique uniquement.');
      return;
    }
    if (deliveryMode === 'DELIVERY') {
      if (!shippingAddress.cityId || !shippingAddress.communeId) {
        setError('Sélectionnez la ville et la commune de livraison.');
        return;
      }
      if (!shippingAddress.addressLine?.trim()) {
        setError('Renseignez une adresse de livraison.');
        return;
      }
      if (!shippingAddress.phone?.trim()) {
        setError('Renseignez le numéro de téléphone pour la livraison.');
        return;
      }
    }
    if (step < 2) {
      changeStep(step + 1);
      return;
    }
    if (deliveryMode === 'DELIVERY') {
      setAddressHistory(saveAddressToHistory({
        cityId: shippingAddress.cityId,
        communeId: shippingAddress.communeId,
        address: shippingAddress.addressLine,
        contactName: user?.name || '',
        contactPhone: shippingAddress.phone
      }));
    }
    if (isSponsorPayment) {
      const phone = String(sponsorPhone || '').trim();
      if (phone.length < 5) {
        setError('Renseignez le numéro du proche qui réglera la commande.');
        return;
      }
      if (sponsorResolved && sponsorResolved.found === false) {
        setError('Aucun utilisateur HDMarket ne correspond à ce numéro.');
        return;
      }
      setLoading(true);
      setError('');
      setCheckoutStatus('Envoi de la demande...');
      try {
        const { data } = await api.post(
          checkoutEndpoint,
          {
            ...selectionPayload,
            paymentMode: 'STANDARD',
            deliveryMode,
            shippingAddress,
            sponsorship: { payerPhone: phone, message: sponsorMessage.trim() },
            acquisition: getCheckoutAcquisitionPayload()
          },
          { silentGlobalError: true }
        );
        setOrderConfirmed(true);
        await clearCart();
        setCheckoutStatus('');
        const payerName = data?.sponsorship?.payer?.name || 'votre proche';
        showToast(`Demande envoyée à ${payerName}. En attente de son paiement.`, { variant: 'success' });
        navigate('/sponsorships');
      } catch (err) {
        const message = err.response?.data?.message || 'Impossible d’envoyer la demande.';
        setError(message);
        setCheckoutStatus('');
        showToast(message, { variant: 'error' });
      } finally {
        setLoading(false);
      }
      return;
    }
    if (isInstallmentPayment) {
      if (!isInstallmentProductEligible || !installmentProduct) {
        setError('Le paiement par tranche n’est pas disponible pour cette commande.');
        return;
      }
      const installmentSeller = sellerGroups[0];
      const paymentEntry = installmentSeller ? payments[installmentSeller.sellerId] || {} : {};
      const firstAmount = Number(installmentFirstPaymentAmount || 0);
      if (!Number.isFinite(firstAmount) || firstAmount < installmentMinAmount) {
        setError(`Le premier paiement minimum est de ${formatCurrency(installmentMinAmount)}.`);
        return;
      }
      if (firstAmount > checkoutTotalWithDelivery) {
        setError('Le premier paiement ne peut pas dépasser le total de la commande.');
        return;
      }
      const installmentUsesPawaPay = installmentPaymentMethod === 'pawapay';
      let cleanTransactionCode = '';
      if (!installmentUsesPawaPay) {
        if (!paymentEntry?.payerName?.trim() || !paymentEntry?.transactionCode?.trim()) {
          setError('Le nom du payeur et le code de transaction sont requis.');
          return;
        }
        cleanTransactionCode = String(paymentEntry.transactionCode).replace(/\D/g, '');
        if (cleanTransactionCode.length !== 10) {
          setError('Le code de transaction doit contenir exactement 10 chiffres.');
          return;
        }
        try {
          const installmentCodeVerification = await verifyTransactionCodeAvailability(cleanTransactionCode);
          if (!installmentCodeVerification.available) {
            const message =
              installmentCodeVerification.message || 'Ce code de transaction est déjà utilisé.';
            setError(message);
            showToast(message, { variant: 'error' });
            return;
          }
        } catch (verificationError) {
          const message =
            verificationError?.response?.data?.message ||
            'Impossible de vérifier le code de transaction.';
          setError(message);
          showToast(message, { variant: 'error' });
          return;
        }
      }
      if (
        installmentRequiresGuarantor &&
        (!guarantor.fullName || !guarantor.phone || !guarantor.relation || !guarantor.address)
      ) {
        setError('Les informations du garant sont requises pour ce produit.');
        return;
      }

      setLoading(true);
      setError('');
      try {
        const { data } = await api.post(
          '/orders/installment/checkout',
          {
            ...(direct && !partial && { directPurchase: true }),
            productId: installmentProduct._id,
            quantity: Number(items[0]?.quantity || 1),
            selectedAttributes: items[0]?.selectedAttributes || [],
            firstPaymentAmount: Number(firstAmount),
            paymentMethod: installmentPaymentMethod,
            payerName: installmentUsesPawaPay ? 'PawaPay' : paymentEntry.payerName.trim(),
            transactionCode: cleanTransactionCode,
            guarantor,
            deliveryMode,
            shippingAddress,
            acquisition: getCheckoutAcquisitionPayload()
          }
        );
        const createdOrderId = extractFirstOrderId(data);
        setOrderConfirmed(true);
        await clearCart();
        showToast(
          installmentUsesPawaPay
            ? 'Premier paiement débité du portefeuille. En attente de validation vendeur.'
            : 'Commande en tranche créée. En attente de validation vendeur.',
          { variant: 'success' }
        );
        if (createdOrderId) {
          navigate(`/order/detail/${createdOrderId}`);
        } else {
          navigate('/orders');
        }
      } catch (err) {
        if (isApiTimeoutError(err)) {
          const reconciliation = await reconcileCheckoutAfterTimeout({
            transactionCodes: [cleanTransactionCode],
            expectedCount: 1,
            paymentType: 'installment',
            paymentSource: installmentUsesPawaPay ? 'pawapay' : 'mobile_money'
          });
          if (reconciliation.confirmed) {
            setOrderConfirmed(true);
            await clearCart();
            showToast('Commande confirmée (vérification automatique après délai réseau).', {
              variant: 'success'
            });
            if (reconciliation.orderId) {
              navigate(`/order/detail/${reconciliation.orderId}`);
            } else {
              navigate('/orders');
            }
            return;
          }
          const timeoutMessage =
            'Commande en cours de confirmation. Nous synchronisons automatiquement le statut.';
          setError(timeoutMessage);
          showToast(timeoutMessage, { variant: 'warning' });
          navigate('/orders');
          return;
        }
        const message = err.response?.data?.message || 'Impossible de créer la commande en tranche.';
        setError(message);
        showToast(message, { variant: 'error' });
      } finally {
        setLoading(false);
      }
      return;
    }

    const invalidSeller = sellerGroups.some(
      (group) => !group.sellerId || group.sellerId === 'unknown'
    );
    if (invalidSeller) {
      setError('Impossible de déterminer le vendeur pour certains articles.');
      return;
    }
    // Payer name + transaction code validation is skipped for PawaPay.
    if (!isPawaPayPayment) {
      const missingPayment = sellerGroups.some((group) => {
        const entry = payments[group.sellerId] || {};
        return !entry.payerName?.trim() || !entry.transactionCode?.trim();
      });
      if (missingPayment) {
        setError(
          sellerGroups.length > 1
            ? 'Veuillez renseigner le nom et le code de transaction pour chaque vendeur.'
            : 'Veuillez renseigner le nom et le code de transaction.'
        );
        return;
      }
      const invalidTransactionCode = sellerGroups.some((group) => {
        const entry = payments[group.sellerId] || {};
        const code = (entry.transactionCode || '').trim().replace(/\D/g, '');
        return code.length !== 10;
      });
      if (invalidTransactionCode) {
        setError('Le code de transaction doit contenir exactement 10 chiffres.');
        return;
      }
      const normalizedTransactionCodes = sellerGroups.map((group) =>
        String(payments[group.sellerId]?.transactionCode || '')
          .trim()
          .replace(/\D/g, '')
      );
      if (new Set(normalizedTransactionCodes).size !== normalizedTransactionCodes.length) {
        setError('Chaque vendeur doit avoir un code transaction unique.');
        return;
      }
      try {
        const transactionChecks = await Promise.all(
          normalizedTransactionCodes.map((code) => verifyTransactionCodeAvailability(code))
        );
        const invalidCode = transactionChecks.find((result) => !result.available);
        if (invalidCode) {
          const message = invalidCode.message || 'Ce code de transaction est déjà utilisé.';
          setError(message);
          showToast(message, { variant: 'error' });
          return;
        }
      } catch (verificationError) {
        const message =
          verificationError?.response?.data?.message ||
          'Impossible de vérifier les codes de transaction.';
        setError(message);
        showToast(message, { variant: 'error' });
        return;
      }
    }
    const hasUnvalidatedPromo = sellerGroups.some((group) => {
      const entry = payments[group.sellerId] || {};
      const typedCode = String(entry.promoCode || '').trim().toUpperCase();
      if (!typedCode) return false;
      return !isPromoAppliedForSeller(group.sellerId);
    });
    if (hasUnvalidatedPromo) {
      setError('Veuillez appliquer/valider chaque code promo saisi avant de confirmer.');
      return;
    }
    setLoading(true);
    setError('');
    setCheckoutStatus(
      isPawaPayPayment
        ? 'Ouverture de PawaPay...'
        : isFullPaymentSelected
          ? 'Validation du paiement intégral...'
          : 'Confirmation de la commande...'
    );

    if (paymentMode === PAYMENT_MODES.PAWAPAY) {
      setLoading(false);
      setCheckoutStatus('');
      setError('Utilisez le bouton PawaPay pour confirmer le paiement.');
      return;
    }

    try {
      const { data } = await api.post(
        checkoutEndpoint,
        {
          ...selectionPayload,
          paymentMode: isFullPaymentSelected ? 'FULL_PAYMENT' : 'STANDARD',
          checkoutPromotionApplied: isFullPaymentSelected,
          deliveryMode,
          shippingAddress,
          pointsToRedeem,
          groupBuyId,
          acquisition: getCheckoutAcquisitionPayload(),
          payments: sellerGroups.map((group) => {
            const entry = payments[group.sellerId] || {};
            const normalizedPromoCode = String(entry.promoCode || '').trim().toUpperCase();
            const promoCode = isPromoAppliedForSeller(group.sellerId) ? normalizedPromoCode : '';
            return {
              sellerId: group.sellerId,
              payerName: entry.payerName.trim(),
              transactionCode: entry.transactionCode.trim().replace(/\D/g, ''),
              promoCode
            };
          })
        },
        {
          silentGlobalError: true
        }
      );
      const createdOrderId = extractFirstOrderId(data);
      setOrderConfirmed(true);
      await clearCart();
      setCheckoutStatus('');
      showToast(
        isFullPaymentSelected
          ? 'Commande payée intégralement et confirmée.'
          : 'Commande enregistrée. Elle est en attente de validation.',
        { variant: 'success' }
      );
      if (createdOrderId) {
        navigate(`/order/detail/${createdOrderId}`);
      } else {
        navigate('/orders');
      }
    } catch (err) {
      if (isApiPossiblyCommittedError(err)) {
        // Same codes just submitted in the request body above, re-derived here
        // since the request payload isn't kept around after the call.
        const submittedTransactionCodes = sellerGroups.map(
          (group) => payments[group.sellerId]?.transactionCode || ''
        );
        const reconciliation = await reconcileCheckoutAfterTimeout({
          transactionCodes: submittedTransactionCodes,
          expectedCount: sellerGroups.length || submittedTransactionCodes.length || 1
        });
        if (reconciliation.confirmed) {
          setOrderConfirmed(true);
          await clearCart();
          showToast('Commande confirmée (vérification automatique après délai réseau).', {
            variant: 'success'
          });
          if (reconciliation.orderId) {
            navigate(`/order/detail/${reconciliation.orderId}`);
          } else {
            navigate('/orders');
          }
          return;
        }
        const timeoutMessage =
          'Commande en cours de confirmation. Nous synchronisons automatiquement le statut.';
        setError(timeoutMessage);
        showToast(timeoutMessage, { variant: 'warning' });
        navigate('/orders');
        return;
      }
      const message = err.response?.data?.message || 'Impossible de confirmer la commande.';
      setError(message);
      setCheckoutStatus('');
      showToast(message, { variant: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handlePaymentChange = (sellerId, field, value) => {
    if (field === 'transactionCode') {
      value = String(value).replace(/\D/g, '').slice(0, 10);
    }
    if (field === 'promoCode') {
      value = String(value || '').toUpperCase();
    }
    setPayments((prev) => ({
      ...prev,
      [sellerId]: {
        ...(prev[sellerId] || {}),
        [field]: value
      }
    }));
    if (field === 'promoCode') {
      const normalized = String(value || '').trim().toUpperCase();
      setPromoStates((prev) => {
        const current = prev[sellerId] || { status: 'idle', message: '', code: '', pricing: null, promo: null };
        if (!normalized) {
          return {
            ...prev,
            [sellerId]: { status: 'idle', message: '', code: '', pricing: null, promo: null }
          };
        }
        if (current.code && current.code !== normalized) {
          return {
            ...prev,
            [sellerId]: {
              status: 'idle',
              message: 'Code modifié, cliquez sur "Appliquer".',
              code: '',
              pricing: null,
              promo: null
            }
          };
        }
        return prev;
      });
    }
  };

  const applyPromoCodeForSeller = async (group) => {
    const sellerId = group?.sellerId;
    if (!sellerId || sellerId === 'unknown') return;
    const entry = payments[sellerId] || {};
    const code = String(entry.promoCode || '').trim().toUpperCase();
    if (!code) {
      setPromoStates((prev) => ({
        ...prev,
        [sellerId]: {
          status: 'error',
          message: 'Veuillez saisir un code promo.',
          code: '',
          pricing: null,
          promo: null
        }
      }));
      return;
    }

    const previewItems = (group.items || [])
      .map((item) => ({
        productId: item?.product?._id,
        quantity: Number(item?.quantity || 1)
      }))
      .filter((item) => Boolean(item.productId));

    if (!previewItems.length) {
      setPromoStates((prev) => ({
        ...prev,
        [sellerId]: {
          status: 'error',
          message: 'Aucun produit valide pour ce vendeur.',
          code: '',
          pricing: null,
          promo: null
        }
      }));
      return;
    }

    setPromoLoadingBySeller((prev) => ({ ...prev, [sellerId]: true }));
    try {
      const { data } = await api.post('/marketplace-promo-codes/preview', {
        code,
        items: previewItems
      });
      setPromoStates((prev) => ({
        ...prev,
        [sellerId]: {
          status: 'valid',
          message: data?.message || 'Code promo appliqué.',
          code,
          pricing: data?.pricing || null,
          promo: data?.promo || null
        }
      }));
      showToast('Code promo appliqué.', { variant: 'success' });
    } catch (err) {
      const message = err.response?.data?.message || 'Code promo invalide ou expiré.';
      setPromoStates((prev) => ({
        ...prev,
        [sellerId]: {
          status: 'error',
          message,
          code: '',
          pricing: null,
          promo: null
        }
      }));
      showToast(message, { variant: 'error' });
    } finally {
      setPromoLoadingBySeller((prev) => ({ ...prev, [sellerId]: false }));
    }
  };

  // Load draft payments if available
  useEffect(() => {
    if (direct || !user || !items.length) return;

    const loadDraftPayments = async () => {
      try {
        const { data } = await api.get('/orders/draft');
        if (data.items && data.items.length > 0) {
          // Restore payments from draft
          const draftPayments = {};
          data.items.forEach((draft) => {
            if (draft.draftPayments && draft.draftPayments.length > 0) {
              draft.draftPayments.forEach((payment) => {
                if (payment.sellerId) {
                  const code = (payment.transactionCode || '').replace(/\D/g, '').slice(0, 10);
                  draftPayments[String(payment.sellerId)] = {
                    payerName: payment.payerName || '',
                    transactionCode: code,
                    promoCode: String(payment.promoCode || '').toUpperCase()
                  };
                }
              });
            }
          });
          if (Object.keys(draftPayments).length > 0) {
            setPayments((prev) => ({ ...prev, ...draftPayments }));
          }
        }
      } catch (error) {
        // Silently fail - draft loading is optional
        console.error('Failed to load draft payments:', error);
      }
    };

    loadDraftPayments();
  }, [direct, user, items.length]);

  // Save draft order when user leaves without confirming
  useEffect(() => {
    if (direct || !user || !items.length || loading || orderConfirmed || isInstallmentPayment) return;

    const saveDraft = async () => {
      try {
        const paymentsArray = sellerGroups.map((group) => {
          const entry = payments[group.sellerId] || {};
          return {
            sellerId: group.sellerId,
            payerName: entry.payerName?.trim() || '',
            transactionCode: entry.transactionCode?.trim() || '',
            promoCode: entry.promoCode?.trim()?.toUpperCase() || ''
          };
        });

        await api.post('/orders/draft', { payments: paymentsArray });
      } catch (error) {
        // Silently fail - don't interrupt user navigation
        console.error('Failed to save draft order:', error);
      }
    };

    // Save draft on component unmount (when user leaves)
    return () => {
      if (!orderConfirmed) {
        saveDraft();
      }
    };
  }, [direct, user, items.length, sellerGroups, payments, loading, orderConfirmed, isInstallmentPayment]);

  if (cartLoading) return <RoutePageSkeleton />;
  if (cartError && !items.length) {
    return <div role="alert" className="px-6 py-12 text-center"><p>{cartError}</p><button type="button" onClick={refreshCart} className="hd-primary-button mt-4 rounded-xl px-5 py-3">Réessayer</button></div>;
  }
  if (!items.length) {
    return (
      <div className="hd-order-flow hd-commerce-shell min-h-screen dark:bg-black flex items-center justify-center px-4 py-10">
        <div className="max-w-md w-full text-center">
          <div className="mx-auto w-20 h-20 rounded-2xl bg-neutral-100 flex items-center justify-center mb-6 shadow-sm border border-neutral-200">
            <ClipboardDocumentListIcon className="text-neutral-900 h-8 w-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 mb-3">{t('checkout.emptyTitle', 'Votre panier est vide')}</h1>
          <p className="text-gray-600 font-medium mb-8">
            {t('checkout.emptySubtitle', 'Ajoutez des produits avant de confirmer une commande.')}
          </p>
          <Link
            to="/products"
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-black px-6 py-3.5 text-sm font-semibold text-white hover:bg-neutral-900 transition-all duration-200 active:scale-95 shadow-sm"
          >
            <ShoppingBagIcon className="h-[18px] w-[18px]" />
            {t('checkout.explore', 'Explorer le marché')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="hd-order-flow hd-commerce-shell min-h-screen bg-[#f5f5f5] pb-56 dark:bg-black lg:pb-8">
      <div className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-5 sm:py-6 lg:px-8">
      {direct && <p className="rounded-xl bg-orange-50 p-3 text-sm font-semibold text-orange-900">{partial ? 'Seuls les articles cochés seront commandés.' : 'Achat immédiat · Votre panier reste inchangé.'}</p>}
      <header className="flex min-h-[64px] items-center gap-3 rounded-2xl border border-[#e2dcd2] bg-white px-3 shadow-sm sm:px-5">
          <Link
            to="/cart"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#231f1b] transition hover:bg-[#f5f2ee]"
            aria-label="Retour au panier"
          >
            <ArrowLeftIcon className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="text-[17px] font-black text-[#231f1b]">{t('checkout.title', 'Paiement')}</h1>
            <p className="truncate text-xs font-semibold text-[#8a8378]">{paymentModeDescription}</p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-bold text-emerald-700">
            <ShieldCheckIcon className="h-4 w-4" /> {t('checkout.secure', 'Sécurisé')}
          </span>
      </header>

      {groupBuyInfo?.status === 'filled' && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
          🎉 Prix groupé débloqué : {formatCurrency(groupBuyInfo.groupPrice)} au lieu de {formatCurrency(groupBuyInfo.originalPrice)}
        </div>
      )}

      <FormSteps navRef={progressRef} labels={steps} current={step} label={t('checkout.steps', 'Étapes de la commande')}
        disabled={loading || paymentBusy} onChange={changeStep} />
      <div className="mx-auto max-w-3xl space-y-4">
        {step > 0 && (
          <button type="button" disabled={loading || paymentBusy} onClick={() => changeStep(step - 1)}
            className="inline-flex items-center gap-2 py-2 text-sm font-bold text-slate-700">
            <ArrowLeftIcon className="h-4 w-4" /> {steps[step - 1]}
          </button>
        )}
        {step === 1 && (
          <p className="rounded-xl bg-white p-4 text-sm font-semibold text-slate-700">
            {deliveryMode === 'DELIVERY'
              ? [selectedCity?.name, shippingAddress.addressLine, shippingAddress.phone].filter(Boolean).join(' · ')
              : t('checkout.pickupSelected', 'Retrait boutique sélectionné. Aucun frais de livraison ne sera ajouté.')}
          </p>
        )}
        {/* Order Summary Enhanced */}
        <section hidden={step !== 1} className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-2xl bg-slate-950 text-white shadow-sm">
                <ShoppingBagIcon className="h-[19px] w-[19px]" />
              </div>
              <div>
                <h2 className="text-lg font-black text-slate-950">{t('checkout.summary', 'Résumé')}</h2>
                <p className="text-xs font-semibold text-slate-500">{items.length} {t('checkout.cartLines', 'ligne(s) dans le panier')}</p>
              </div>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-slate-700">
              {formatCurrency(totals.subtotal)}
            </span>
          </div>
          <div className="max-h-none divide-y divide-slate-100 lg:max-h-[42vh] lg:overflow-y-auto">
            {items.map(({ product, quantity, unitPrice, lineTotal, selectedAttributes, selectionKey, variantImage, bundle }) => (
              <div key={`${product._id}-${selectionKey || 'default'}`} className="grid grid-cols-[64px_minmax(0,1fr)] gap-3 p-4 sm:grid-cols-[76px_minmax(0,1fr)_auto] sm:p-5">
                <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-2xl bg-slate-100 sm:h-[76px] sm:w-[76px]">
                  <img
                    src={variantImage || product.images?.[0] || PLACEHOLDER_IMAGE}
                    alt={product.title}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="mb-1 line-clamp-2 text-sm font-black leading-5 text-slate-950 sm:text-base">{product.title}</p>
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-500">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5">x{quantity}</span>
                    <span>{product.user?.shopName || product.user?.name || 'Boutique'}</span>
                  </div>
                  <SelectedAttributesList
                    selectedAttributes={selectedAttributes}
                    compact
                    className="mb-1"
                  />
                  <p className="text-xs text-gray-500">
                    {t('checkout.seller', 'Vendeur')} : {product.user?.phone || product.contactPhone || '—'}
                  </p>
                  <p className="mt-2 text-base font-black text-[#231f1b] sm:hidden">
                    {formatCurrency(lineTotal)}
                  </p>
                  <p className="mt-1 text-[11px] font-semibold text-slate-500">
                    {formatCurrency(unitPrice)} / {t('cartPage.unit', 'unité')}
                  </p>
                  {bundle?.applied && (
                    <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[10px] font-bold text-green-700">
                      🎁 {t('cartPage.bundleApplied', 'Prix du lot appliqué')} (-{Number(bundle.discountPercent || 0)}%)
                    </p>
                  )}
                </div>
                <div className="hidden text-right sm:block">
                  <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">{t('checkout.lineTotal', 'Total ligne')}</p>
                  <span className="mt-1 block text-lg font-black text-slate-950">
                    {formatCurrency(lineTotal)}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-3 border-t border-slate-100 p-5 sm:p-6">
            <div className="flex items-center justify-between rounded-2xl bg-slate-50 px-5 py-4">
              <span className="text-base font-black text-slate-700">{t('checkout.orderTotal', 'Total commande')}</span>
              <span className="text-2xl font-black text-slate-950">
                {formatCurrency(summaryOrderTotal)}
              </span>
            </div>
            {deliveryFeeRow}
            {deliveryEstimatePending && (
              <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {deliveryEstimate.error || (deliveryEstimate.loading ? 'Calcul des frais de livraison…' : 'Choisissez une ville et une commune pour calculer le total livré.')}
                {deliveryEstimate.error && <button type="button" onClick={deliveryEstimate.retry} className="ml-2 font-bold underline">Réessayer</button>}
              </p>
            )}
            {!isInstallmentPayment && checkoutSavings > 0 && (
              <div className="flex items-center justify-between rounded-2xl border border-emerald-100 bg-emerald-50 px-5 py-4">
                <span className="text-base font-black text-emerald-700">{t('checkout.promoSavings', 'Économie via promo')}</span>
                <span className="text-lg font-black text-emerald-700">
                  -{formatCurrency(checkoutSavings)}
                </span>
              </div>
            )}
            {!isPawaPayPayment && (
              <div className="flex items-center justify-between rounded-2xl border border-[#e2dcd2] bg-[#fff7f0] px-5 py-4">
                <span className="text-base font-black text-[#6b6459]">
                  {summaryPrimaryPaymentLabel}
                </span>
                <span className="text-2xl font-black text-[#231f1b]">
                  {formatCurrency(summaryPaidAmount)}
                </span>
              </div>
            )}
            {summaryRemainingAmount > 0 && (
              <div className="flex items-center justify-between rounded-2xl bg-slate-50 px-5 py-4">
                <span className="text-base font-bold text-slate-600">{t('checkout.remaining', 'Reste à payer')}</span>
                <span className="text-lg font-black text-slate-950">
                  {formatCurrency(summaryRemainingAmount)}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Payment and delivery — compact radio-row pattern from the UX handoff. */}
        <section className="space-y-4">
          {step === 2 && (
            <h2 className="text-[17px] font-black text-[#231f1b]">{t('checkout.title', 'Paiement')}</h2>
          )}

          
          <form id="order-checkout-form" className="space-y-4" onSubmit={handleSubmit}>
            <div hidden={step !== 0} className="space-y-3 rounded-2xl border border-[#eee8e0] bg-white p-4 shadow-sm">
              <p className="text-[15px] font-black text-[#231f1b]">{t('checkout.delivery', 'Livraison')}</p>
              <div className="grid grid-cols-2 gap-0 rounded-xl bg-[#f5f2ee] p-1">
                <button
                  type="button"
                  onClick={() => setDeliveryMode('DELIVERY')}
                  disabled={hasPickupOnlyProducts}
                  aria-pressed={deliveryMode === 'DELIVERY'}
                  className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-[9px] px-3 text-[13px] font-extrabold transition-all ${
                    deliveryMode === 'DELIVERY'
                      ? 'bg-[#0a0a0a] text-white shadow-sm'
                      : 'text-[#8a8378] hover:text-[#44403a]'
                  } ${hasPickupOnlyProducts ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <TruckIcon className="h-[15px] w-[15px]" />
                  {t('checkout.deliveryOption', 'Livraison')}
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryMode('PICKUP')}
                  aria-pressed={deliveryMode === 'PICKUP'}
                  className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-[9px] px-3 text-[13px] font-extrabold transition-all ${
                    deliveryMode === 'PICKUP'
                      ? 'bg-[#0a0a0a] text-white shadow-sm'
                      : 'text-[#8a8378] hover:text-[#44403a]'
                  }`}
                >
                  <BuildingStorefrontIcon className="h-[15px] w-[15px]" />
                  {t('checkout.pickup', 'Retrait')}
                </button>
              </div>
              {hasPickupOnlyProducts && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                  {t('checkout.pickupOnly', 'Un ou plusieurs produits sont en retrait boutique uniquement.')}
                </p>
              )}
              {deliveryMode === 'DELIVERY' ? (
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#eee8e0] bg-[#faf8f5] p-3 md:grid-cols-2">
                  <div className="flex justify-end md:col-span-2">
                    <button
                      type="button"
                      onClick={autofillShippingFromProfile}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FF5000]"
                    >
                      <UserIcon className="h-3 w-3" />
                      {t('checkout.my_info', 'Mes infos')}
                    </button>
                  </div>
                  {addressHistory.length > 0 ? (
                    <div className="mb-3">
                      <AddressHistoryChips
                        items={addressHistory}
                        cities={cities}
                        communes={communes}
                        onPick={applyShippingFromHistory}
                        label={t('checkout.recent_addresses', 'Adresses récentes')}
                      />
                    </div>
                  ) : null}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-[#8a8378]">{t('checkout.city', 'Ville')}</label>
                    <select
                      value={shippingAddress.cityId || ''}
                      onChange={(e) =>
                        setShippingAddress((prev) => ({
                          ...prev,
                          cityId: e.target.value,
                          communeId: ''
                        }))
                      }
                      className="min-h-11 w-full rounded-xl border border-[#e2dcd2] bg-white px-3 text-sm font-semibold text-[#231f1b] outline-none transition focus:border-[#e85d00] focus:ring-2 focus:ring-[#fff0e4]"
                    >
                      <option value="">{t('checkout.selectCity', 'Sélectionner une ville')}</option>
                      {cities.map((entry) => (
                        <option key={entry._id} value={entry._id}>
                          {entry.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-[#8a8378]">{t('checkout.commune', 'Commune')}</label>
                    <select
                      value={shippingAddress.communeId || ''}
                      onChange={(e) =>
                        setShippingAddress((prev) => ({
                          ...prev,
                          communeId: e.target.value
                        }))
                      }
                      disabled={!shippingAddress.cityId}
                      className="min-h-11 w-full rounded-xl border border-[#e2dcd2] bg-white px-3 text-sm font-semibold text-[#231f1b] outline-none transition disabled:bg-[#f5f2ee] focus:border-[#e85d00] focus:ring-2 focus:ring-[#fff0e4]"
                    >
                      <option value="">{t('checkout.selectCommune', 'Sélectionner une commune')}</option>
                      {availableCommunes.map((entry) => (
                        <option key={entry._id} value={entry._id}>
                          {entry.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="block text-[11px] font-bold text-[#8a8378]">{t('checkout.address', 'Adresse')}</label>
                    <input
                      type="text"
                      value={shippingAddress.addressLine}
                      onChange={(e) =>
                        setShippingAddress((prev) => ({ ...prev, addressLine: e.target.value }))
                      }
                      className="min-h-11 w-full rounded-xl border border-[#e2dcd2] bg-white px-3 text-sm font-semibold text-[#231f1b] outline-none transition focus:border-[#e85d00] focus:ring-2 focus:ring-[#fff0e4]"
                      placeholder={t('checkout.addressPlaceholder', 'Quartier, rue, repère')}
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="block text-[11px] font-bold text-[#8a8378]">{t('checkout.phone', 'Téléphone')}</label>
                    <input
                      type="tel"
                      value={shippingAddress.phone}
                      onChange={(e) =>
                        setShippingAddress((prev) => ({ ...prev, phone: e.target.value }))
                      }
                      className="min-h-11 w-full rounded-xl border border-[#e2dcd2] bg-white px-3 text-sm font-semibold text-[#231f1b] outline-none transition focus:border-[#e85d00] focus:ring-2 focus:ring-[#fff0e4]"
                      placeholder="Ex: 06xxxxxxx"
                    />
                  </div>
                  <div className="flex items-center gap-2 md:col-span-2 text-xs font-semibold text-[#6b6459]">
                    <MapPinIcon className="shrink-0 text-[#e85d00] h-[15px] w-[15px]" />
                    {selectedCity?.name ? `${selectedCity.name} · ` : ''}
                    {t('checkout.addressDeliveryHelp', 'Adresse utilisée pour calculer la livraison')}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-[#eee8e0] bg-[#faf8f5] px-3 py-3 text-xs font-semibold text-[#6b6459]">
                  {t('checkout.pickupSelected', 'Retrait boutique sélectionné. Aucun frais de livraison ne sera ajouté.')}
                </div>
              )}
            </div>

            {step === 2 && <>
            <fieldset ref={paymentRef} disabled={loading || paymentBusy} tabIndex={-1}
              aria-label={t('checkout.paymentMode', 'Mode de paiement')}
              className="min-w-0 scroll-mt-24 space-y-3 rounded-2xl focus:ring-2 focus:ring-orange-600">
            {paymentModeCards.length > 0 && (
              <div className="rounded-2xl border border-[#eee8e0] bg-white p-4 shadow-sm">
                <h3 className="mb-3 text-[15px] font-black text-[#231f1b]">
                  {t('checkout.paymentMode', 'Mode de paiement')}
                </h3>
                <div
                  className="grid grid-cols-1 gap-2"
                  role="radiogroup"
                  aria-label={t('checkout.paymentMode', 'Mode de paiement')}
                >
                  {paymentModeCards.map((option) => {
                    const selected = paymentMode === option.id;
                    const selectionNote =
                      option.id === PAYMENT_MODES.FULL_PAYMENT && deliveryMode === 'DELIVERY'
                        ? t('checkout.offered', 'Livraison offerte')
                        : '';
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => { setError(''); setPaymentMode(option.id); }}
                        className={`group flex min-h-16 items-center gap-3 rounded-[14px] border-[1.5px] px-3.5 py-2.5 text-left transition active:scale-[0.985] ${selected ? 'border-[#e85d00] bg-[#fff7f0]' : 'border-[#e2dcd2] bg-white hover:border-[#c9c1b4]'}`}
                        role="radio"
                        aria-checked={selected}
                      >
                        <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-[#e85d00] bg-[#e85d00]' : 'border-[#c9c1b4] bg-white'}`}>
                          {selected ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <strong className="block text-sm font-extrabold text-[#231f1b]">{option.title}</strong>
                          <span className="mt-0.5 block text-[11.5px] font-semibold leading-4 text-[#8a8378]">{option.subtitle}</span>
                        </span>
                        <span className="shrink-0 text-right">
                          <strong className="block text-[15px] font-black text-[#0a0a0a]">{option.id === PAYMENT_MODES.PAWAPAY
                            ? previewPayment(paymentPercent)
                            : option.amountDisplay || formatCurrency(option.amount)}</strong>
                          {selectionNote ? (
                            <span className="mt-0.5 block text-[10px] font-bold text-[#047857]">{selectionNote}</span>
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {isInstallmentProductEligible && (
                  <p className="mt-3 text-xs font-semibold text-[#6b6459]">
                    {t('checkout.installmentAvailable', 'Paiement en plusieurs fois disponible')}
                  </p>
                )}
                {installmentEligibility.score !== null && (
                  <p className="mt-1 text-xs font-semibold text-[#6b6459]">
                    {t('checkout.eligibilityScore', 'Score d’éligibilité')} : <span className="font-semibold">{installmentEligibility.score}/100</span>{' '}
                    ({installmentEligibility.riskLevel || 'medium'})
                  </p>
                )}
              </div>
            )}

            {isPawaPayPayment && !isInstallmentPayment && (
              <div className="rounded-2xl bg-[#231f1b] px-5 py-4 text-white shadow-sm">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/50">Paiement</p>
                <p className="mt-1.5 text-lg font-black text-white">
                  {t('checkout.paymentPercent', 'Combien payer maintenant ?')}
                </p>
                <p className="mt-2 text-[32px] font-black leading-none tracking-tight text-white">
                  {previewPayment(paymentPercent)}
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {escrowPaymentChoices.map((percent) => (
                    <button
                      key={percent}
                      type="button"
                      onClick={() => { setError(''); setPaymentPercent(percent); }}
                      aria-pressed={paymentPercent === percent}
                      className={`min-h-[58px] rounded-xl border px-1.5 text-sm font-black transition ${
                        paymentPercent === percent
                          ? 'border-white bg-white text-[#231f1b]'
                          : 'border-white/25 text-white/80 hover:border-white/60'
                      }`}
                    >
                      <span className="block">{percent}%</span>
                      <span className={`mt-0.5 block text-[10px] font-bold ${paymentPercent === percent ? 'text-[#6b6459]' : 'text-white/60'}`}>
                        {previewPayment(percent)}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] font-semibold text-white/60">
                  {deliveryEstimatePending
                    ? 'Choisissez votre adresse pour afficher le montant exact.'
                    : 'Le montant affiché est celui débité maintenant. Le solde reste visible ci-dessous.'}
                </p>
                <p className="mt-2 text-xs font-semibold text-white/70">
                  {paymentPercent >= 100
                    ? hasFreeDelivery && deliveryMode === 'DELIVERY'
                      ? t('checkout.paymentPercentFullHint', 'Paiement intégral — livraison offerte.')
                      : t('checkout.fullPayment', 'Paiement intégral')
                    : `${t('checkout.remaining', 'Reste à payer')} : ${formatCurrency(pawaPayRemainingAmount)} ${
                        deliveryMode === 'PICKUP' ? 'au retrait en boutique' : 'à la livraison'
                      } (${deliveryEstimatePending ? 'hors frais de livraison à confirmer' : 'frais de livraison inclus'}).`}
                </p>
              </div>
            )}
            </fieldset>
            {deliveryFeeRow}
            <RewardPointsRedeemBox
              orderSubtotal={Number(totals.subtotal || 0)}
              singleSeller={sellerGroups.length === 1}
              onChange={setPointsToRedeem}
            />

            {isInstallmentPayment && pawaPayEligible && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                {!pawaPayOnlyMode ? (
                  <>
                    <p className="text-[11px] font-black uppercase tracking-wide text-[#e85d00]">
                      Payer le premier versement avec
                    </p>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                  {!pawaPayOnlyMode && <button
                    type="button"
                    disabled={loading || paymentBusy}
                    onClick={() => setInstallmentPaymentMethod('mobile_money')}
                    className={`rounded-2xl border px-3 py-3 text-left transition ${
                      installmentPaymentMethod === 'mobile_money'
                        ? 'border-[#e85d00] bg-orange-50 text-orange-900 ring-1 ring-orange-100'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <CreditCardIcon className="h-[18px] w-[18px]" />
                    <p className="mt-2 text-sm font-black">Mobile Money</p>
                    <p className="mt-0.5 text-[11px] font-semibold opacity-70">{t('checkout.transactionRequired', 'Code transaction requis')}</p>
                  </button>}
                  <button
                    type="button"
                    disabled={loading || paymentBusy}
                    onClick={() => setInstallmentPaymentMethod('pawapay')}
                    className={`rounded-2xl border px-3 py-3 text-left transition ${
                      installmentPaymentMethod === 'pawapay'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-100'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <CreditCardIcon className="h-[18px] w-[18px]" />
                    <p className="mt-2 text-sm font-black">
                      PawaPay
                    </p>
                    <p className="mt-0.5 text-[11px] font-semibold opacity-70">Validation PawaPay automatique</p>
                  </button>
                    </div>
                  </>
                ) : (
                  <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                    <ShieldCheckIcon className="mt-0.5 shrink-0 text-emerald-700 h-5 w-5" />
                    <div>
                      <p className="text-sm font-black text-emerald-900">Premier versement avec PawaPay</p>
                      <p className="mt-1 text-xs font-semibold leading-5 text-emerald-800">
                        Le système PawaPay s’ouvrira lorsque vous confirmerez la commande.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {sellerGroups.map((group) => {
              const payment = payments[group.sellerId] || {};
              const promoState = getSellerPromoState(group.sellerId);
              const groupEffectiveSubtotal = getSellerEffectiveSubtotal(group);
              const groupDeliveryFee =
                deliveryMode === 'DELIVERY'
                  ? hasFreeDelivery
                    ? 0
                    : Number(deliveryPreviewBySeller[group.sellerId]?.fee || 0)
                  : 0;
              const groupTotalWithDelivery = Number(groupEffectiveSubtotal || 0) + groupDeliveryFee;
              const groupDeposit = isInstallmentPayment
                ? installmentFirstPaymentAmount
                : isFullPaymentSelected
                  ? Number(groupTotalWithDelivery || 0)
                  : isPawaPayPayment
                    ? pawaPaySellerPayments.get(String(group.sellerId)) || 0
                    : isSponsorPayment ? groupTotalWithDelivery : Math.round(Number(groupEffectiveSubtotal || 0) * 0.25);
              const groupRemaining = Math.max(0, Number(groupTotalWithDelivery || 0) - groupDeposit);
              const installmentUsesPawaPay =
                isInstallmentPayment && installmentPaymentMethod === 'pawapay';
              return (
                <div
                  key={group.sellerId}
                  className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {group.sellerLogo ? (
                        <img
                          src={group.sellerLogo}
                          alt={group.sellerName}
                          className="h-11 w-11 shrink-0 rounded-2xl border border-slate-200 object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#fff0e4] text-base font-black text-[#e85d00]">
                          {String(group.sellerName || 'V').charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-[11px] font-black uppercase tracking-wide text-[#e85d00]">
                          {group.sellerIsShop ? 'Boutique' : 'Vendeur'}
                        </p>
                        <p className="truncate text-base font-black text-slate-950 sm:text-lg">{group.sellerName}</p>
                        {group.sellerPhone && (
                          <p className="truncate text-xs font-semibold text-slate-500">{group.sellerPhone}</p>
                        )}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-gray-200 bg-gray-100 px-3 py-2 text-right">
                      <p className="text-base font-black text-[#e85d00] sm:text-lg">
                        {formatCurrency(groupDeposit)}
                      </p>
                      <p className="text-xs font-black text-orange-800">
                        {summaryPrimaryPaymentLabel}
                      </p>
                    </div>
                  </div>
                  {group.sellerId !== 'unknown' && group.items.some((item) => item?.product?.quotationEnabled !== false) ? (
                    <button
                      type="button"
                      onClick={() => setQuotationProducts(group.items
                        .filter((item) => item?.product?.quotationEnabled !== false)
                        .map((item) => ({ ...item.product, quantity: item.quantity, selectedAttributes: item.selectedAttributes || [] })))}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-[#e85d00] bg-[#fff8f1] px-4 text-sm font-black text-[#d95400]"
                    >
                      <DocumentTextIcon className="h-4 w-4" />
                      {group.items.length > 1 ? 'Demander un prix à débattre groupé' : 'Demander un prix à débattre'}
                    </button>
                  ) : null}
                  
                  <div className="space-y-4">
                    {/* Payer name + transaction code — not needed for PawaPay */}
                    {paymentMode !== PAYMENT_MODES.PAWAPAY && !installmentUsesPawaPay && !isSponsorPayment && (
                      <>
                        <div>
                          <label className="mb-2 block text-xs font-black uppercase tracking-wide text-slate-500">
                            Nom du payeur
                          </label>
                          <input
                            type="text"
                            value={payment.payerName || ''}
                            onChange={(e) =>
                              handlePaymentChange(group.sellerId, 'payerName', e.target.value)
                            }
                            className="min-h-[48px] w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm font-semibold outline-none transition focus:border-[#e85d00] focus:ring-2 focus:ring-gray-200"
                            placeholder={user?.name || 'Ex: Jean K.'}
                          />
                        </div>

                        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 p-3">
                          <p className="mb-2 text-xs font-black uppercase tracking-wide text-slate-600">Exemple : où trouver l'ID dans le SMS</p>
                          <img
                            src="/images/transaction-id-sms-example-checkout.png"
                            alt="Exemple de SMS Mobile Money montrant l'ID de la transaction (ex: 7232173826)"
                            className="w-full max-w-sm mx-auto rounded-lg border border-gray-200 bg-white shadow-sm object-contain"
                          />
                          <p className="text-xs text-neutral-700 mt-2 text-center">
                            Saisissez le numéro indiqué à côté de «&nbsp;ID&nbsp;» ou «&nbsp;ID de la transaction&nbsp;» dans le SMS de confirmation.
                          </p>
                        </div>
                        
                        <div>
                          <label className="mb-2 block text-xs font-black uppercase tracking-wide text-slate-500">
                            {t('checkout.transactionCode', 'Code transaction')}
                          </label>
                          <div className="flex min-h-[48px] items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 transition-all focus-within:border-[#e85d00] focus-within:ring-2 focus-within:ring-gray-200">
                            <CreditCardIcon className="flex-shrink-0 text-slate-400 h-[18px] w-[18px]" />
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={10}
                              value={payment.transactionCode || ''}
                              onChange={(e) =>
                                handlePaymentChange(group.sellerId, 'transactionCode', e.target.value)
                              }
                              className="w-full border-none p-0 text-sm font-semibold focus:outline-none"
                              placeholder="10 chiffres (ex: 7232173826)"
                              title="ID de la transaction : 10 chiffres reçus par SMS"
                            />
                          </div>
                        </div>
                      </>
                    )}

                    {(paymentMode === PAYMENT_MODES.PAWAPAY || installmentUsesPawaPay) && (
                      <div className="space-y-2 rounded-2xl border border-emerald-100 bg-emerald-50 p-4">
                        <p className="text-sm font-black text-emerald-800">
                          Paiement PawaPay
                        </p>
                        <p className="text-xs font-semibold text-emerald-700">
                          {installmentUsesPawaPay
                            ? `${formatCurrency(groupDeposit)} seront débités automatiquement pour le premier versement.`
                            : 'Aucun identifiant de transaction requis. Le règlement est confirmé automatiquement par PawaPay.'}
                        </p>
                      </div>
                    )}

                    {isSponsorPayment && group.sellerId === sellerGroups[0]?.sellerId && (
                      <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                        <div className="flex items-center gap-2">
                          <UsersIcon className="text-amber-700 h-[18px] w-[18px]" />
                          <p className="text-sm font-black text-amber-900">{t('checkout.sponsorPayment', 'Un proche règle votre commande')}</p>
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-black uppercase tracking-wide text-amber-800">
                            {t('checkout.sponsorPhone', 'Numéro du proche')}
                          </label>
                          <input
                            type="tel"
                            inputMode="tel"
                            value={sponsorPhone}
                            onChange={(e) => setSponsorPhone(e.target.value)}
                            placeholder="Ex: 06 000 00 00"
                            className="min-h-[48px] w-full rounded-2xl border border-amber-200 bg-white px-4 text-sm font-semibold outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
                          />
                          {sponsorResolving && (
                            <p className="mt-1.5 text-xs font-semibold text-amber-700">Recherche…</p>
                          )}
                          {!sponsorResolving && sponsorResolved?.found && (
                            <p className="mt-1.5 text-xs font-black text-emerald-700">
                              ✓ {sponsorResolved.name} recevra la demande.
                            </p>
                          )}
                          {!sponsorResolving && sponsorResolved && sponsorResolved.found === false && (
                            <p className="mt-1.5 text-xs font-black text-rose-600">
                              {t('checkout.noSponsorUser', 'Aucun utilisateur HDMarket pour ce numéro.')}
                            </p>
                          )}
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-black uppercase tracking-wide text-amber-800">
                            Message (optionnel)
                          </label>
                          <textarea
                            rows={2}
                            maxLength={280}
                            value={sponsorMessage}
                            onChange={(e) => setSponsorMessage(e.target.value)}
                            placeholder="Un petit mot pour votre proche…"
                            className="w-full rounded-2xl border border-amber-200 bg-white px-4 py-2.5 text-sm font-semibold outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
                          />
                        </div>
                        <p className="text-xs font-semibold text-amber-700">
                          {t('checkout.sponsorHelp', 'Aucun paiement maintenant. Votre proche approuve puis règle. La livraison reste à votre adresse.')}
                        </p>
                      </div>
                    )}

                    {!isInstallmentPayment && (
                      <div className="space-y-2">
                        <label className="block text-xs font-black uppercase tracking-wide text-slate-500">
                          {t('checkout.promoCode', 'Code promo vendeur')}
                        </label>
                        <div className="flex items-center gap-2">
                          <div className="flex min-h-[46px] flex-1 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3">
                            <TagIcon className="flex-shrink-0 text-slate-400 h-4 w-4" />
                            <input
                              type="text"
                              value={payment.promoCode || ''}
                              onChange={(e) =>
                                handlePaymentChange(group.sellerId, 'promoCode', e.target.value)
                              }
                              className="w-full border-none p-0 text-sm font-semibold uppercase focus:outline-none"
                              placeholder="Ex: WELCOME20"
                              maxLength={40}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => applyPromoCodeForSeller(group)}
                            disabled={Boolean(promoLoadingBySeller[group.sellerId]) || !String(payment.promoCode || '').trim()}
                            className="min-h-[46px] rounded-2xl bg-slate-950 px-4 text-xs font-black text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            {promoLoadingBySeller[group.sellerId] ? 'Validation...' : 'Appliquer'}
                          </button>
                        </div>
                        {(promoState.message || promoState.status === 'valid') && (
                          <div
                            className={`rounded-xl border px-3 py-2 text-xs ${
                              promoState.status === 'valid'
                                ? 'border-neutral-200 bg-neutral-100 text-neutral-700'
                                : promoState.status === 'error'
                                ? 'border-red-200 bg-red-50 text-red-700'
                                : 'border-gray-200 bg-gray-50 text-gray-600'
                            }`}
                          >
                            <p className="font-semibold">{promoState.message || t('checkout.promoReady', 'Code prêt à être appliqué.')}</p>
                            {promoState.status === 'valid' && promoState.pricing && (
                              <p className="mt-1">
                                {t('checkout.newSellerTotal', 'Nouveau total vendeur')} : {formatCurrency(promoState.pricing.finalAmount)}
                                {' · '}{t('checkout.savings', 'Économie')} : {formatCurrency(promoState.pricing.discountAmount)}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {isInstallmentPayment && (
                      <div className="space-y-4 rounded-2xl border border-amber-100 bg-amber-50 p-4">
                        <div>
                          <label className="mb-2 block text-xs font-black uppercase tracking-wide text-amber-700">
                            Premier paiement fixe ({formatCurrency(installmentMinAmount)})
                          </label>
                          <input
                            type="number"
                            min={installmentMinAmount || 1}
                            max={checkoutTotalWithDelivery}
                            value={installmentFirstPaymentAmount}
                            readOnly
                            disabled
                            className="min-h-[48px] w-full rounded-2xl border border-amber-100 bg-white px-4 text-sm font-semibold text-slate-700"
                          />
                          <p className="mt-1 text-xs font-semibold text-amber-800">
                            {t('checkout.estimatedRemaining', 'Reste estimé')} : {formatCurrency(installmentRemainingAmount)}
                          </p>
                        </div>

                        {installmentRequiresGuarantor && (
                          <div className="space-y-3 rounded-2xl border border-amber-100 bg-white p-3">
                            <p className="text-xs font-black uppercase tracking-wide text-amber-700">Informations garant</p>
                            <input
                              type="text"
                              placeholder="Nom complet"
                              value={guarantor.fullName}
                              onChange={(e) => setGuarantor((prev) => ({ ...prev, fullName: e.target.value }))}
                              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold"
                            />
                            <input
                              type="text"
                              placeholder="Téléphone"
                              value={guarantor.phone}
                              onChange={(e) => setGuarantor((prev) => ({ ...prev, phone: e.target.value }))}
                              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold"
                            />
                            <input
                              type="text"
                              placeholder="Relation avec le client"
                              value={guarantor.relation}
                              onChange={(e) => setGuarantor((prev) => ({ ...prev, relation: e.target.value }))}
                              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold"
                            />
                            <input
                              type="text"
                              placeholder="Pièce d'identité (optionnel)"
                              value={guarantor.nationalId}
                              onChange={(e) => setGuarantor((prev) => ({ ...prev, nationalId: e.target.value }))}
                              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold"
                            />
                            <input
                              type="text"
                              placeholder="Adresse"
                              value={guarantor.address}
                              onChange={(e) => setGuarantor((prev) => ({ ...prev, address: e.target.value }))}
                              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  
                  <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:text-sm">
                    <div className="flex justify-between items-center">
                      <span className="text-gray-700 font-semibold">{t('checkout.sellerSubtotal', 'Sous-total vendeur')}</span>
                      <span className="font-black text-gray-900">
                        {formatCurrency(groupEffectiveSubtotal)}
                      </span>
                    </div>
                    {!isInstallmentPayment && groupEffectiveSubtotal < Number(group.subtotal || 0) && (
                      <div className="flex justify-between items-center">
                        <span className="text-neutral-700 font-semibold">{t('checkout.promoSavings', 'Économie promo')}</span>
                        <span className="font-black text-neutral-700">
                          -{formatCurrency(Number(group.subtotal || 0) - groupEffectiveSubtotal)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between items-center">
                      <span className="text-neutral-700 font-semibold">
                        {summaryPrimaryPaymentLabel}
                      </span>
                      <span className="font-black text-neutral-900">
                        {formatCurrency(groupDeposit)}
                      </span>
                    </div>
                    {groupRemaining > 0 && (
                      <div className="flex justify-between items-center pt-2 border-t border-neutral-200">
                        <span className="text-gray-700 font-semibold">{t('checkout.remaining', 'Reste à payer')}</span>
                        <span className="font-black text-gray-900">
                          {formatCurrency(groupRemaining)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div className="flex items-start gap-3 rounded-2xl border border-[#e2dcd2] bg-[#f5f2ee] px-4 py-3 text-xs font-semibold text-[#6b6459] sm:text-sm">
              <CheckCircleIcon className="mt-0.5 flex-shrink-0 text-[#6b6459] h-[18px] w-[18px]" />
              {paymentCommitmentMessage}
            </div>
            <div className="grid grid-cols-3 gap-2" aria-label="Garanties de commande">
              <div className="rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-center">
                <LockClosedIcon className="mx-auto h-4 w-4 text-[#e85d00]" />
                <p className="mt-1 text-[10px] font-black leading-4 text-slate-700">Paiement sécurisé</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-center">
                <CheckCircleIcon className="mx-auto h-4 w-4 text-[#e85d00]" />
                <p className="mt-1 text-[10px] font-black leading-4 text-slate-700">Montant confirmé</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-center">
                <TruckIcon className="mx-auto h-4 w-4 text-[#e85d00]" />
                <p className="mt-1 text-[10px] font-black leading-4 text-slate-700">Commande suivie</p>
              </div>
            </div>
            </>}
            {error && (
              <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
                <ExclamationCircleIcon className="text-red-600 flex-shrink-0 mt-0.5 h-[18px] w-[18px]" />
                <p className="text-sm text-red-700 font-semibold">{error}</p>
              </div>
            )}
            {loading && checkoutStatus && (
              <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                <div className="h-4 w-4 flex-shrink-0 rounded-full border-2 border-emerald-600 border-t-transparent animate-spin" />
                <p className="text-sm font-bold text-emerald-800">{checkoutStatus}</p>
              </div>
            )}
            {step < 2 ? (
              <button type="submit" disabled={loading}
                className="w-full rounded-2xl bg-[#e85d00] px-5 py-4 font-bold text-white hover:bg-orange-700">
                {step === 0 ? t('checkout.reviewOrder', 'Vérifier la commande') : t('checkout.toPayment', 'Passer au paiement')}
              </button>
            ) : <>
            <p className="text-sm leading-6 text-neutral-700">
              Avant de confirmer, consultez les <Link to="/conditions-vente" target="_blank" rel="noopener" className="font-bold text-[#9a3412] underline">conditions de vente</Link> et les <Link to="/retours-remboursements" target="_blank" rel="noopener" className="font-bold text-[#9a3412] underline">conditions de retour et remboursement</Link> (nouvel onglet). Vos droits légaux restent applicables.
            </p>
            <div className="fixed inset-x-0 bottom-0 z-40 max-h-[50dvh] overflow-y-auto border-t border-stone-200 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 shadow-lg lg:static lg:max-h-none lg:rounded-2xl lg:border lg:shadow-none">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div aria-live="polite" className="min-w-0 text-sm font-bold text-stone-900">
                  {isPawaPayPayment ? 'PawaPay · ' + paymentPercent + '%' : summaryPrimaryPaymentLabel}
                  {!paysWithPawaPay && !isSponsorPayment && <p>{formatCurrency(summaryPaidAmount)}</p>}
                  {!deliveryEstimatePending && summaryRemainingAmount > 0 && (
                    <p className="text-xs font-medium text-stone-600">{t('checkout.remaining', 'Reste à payer')} · {formatCurrency(summaryRemainingAmount)}</p>
                  )}
                </div>
                <button type="button" disabled={loading || paymentBusy} onClick={editPayment}
                  className="min-h-11 shrink-0 rounded-xl bg-orange-50 px-3 text-sm font-bold text-orange-800">
                  {t('checkout.editPayment', 'Modifier')}
                </button>
              </div>
              {paysWithPawaPay ? (
                <PawaPayButton
                  amount={Math.max(10, Math.ceil(pawaPayRequiredAmount))}
                  purpose={isInstallmentPayment ? 'INSTALLMENT_FUNDING' : 'CHECKOUT_FUNDING'}
                  actionContext={pawaPayActionContext}
                  returnPath={direct ? '/orders/checkout' + location.search : '/orders/checkout'}
                  onBusyChange={setPaymentBusy}
                  onResult={handlePawaPayResult}
                  disabled={loading || deliveryEstimatePending}
                  label={deliveryEstimatePending ? 'Total à confirmer' : 'Confirmer et payer avec PawaPay'}
                  onBeforeStart={validatePawaPayCheckout}
                  className="w-full rounded-2xl px-3 py-4 text-sm sm:text-lg"
                />
              ) : (
                <button
                  type="submit"
                  disabled={loading || paymentBusy}
                  className="inline-flex w-full items-center justify-center gap-3 rounded-2xl bg-[#e85d00] px-8 py-5 text-lg font-black text-white shadow-sm transition hover:bg-[#f05f00] active:scale-[0.98] disabled:opacity-60 sm:text-xl"
                >
                  {loading ? (
                    <>
                      <div className="w-6 h-6 border-[3px] border-white border-t-transparent rounded-full animate-spin" />
                      {checkoutStatus || (isFullPaymentSelected ? t('checkout.fullValidating', 'Paiement intégral...') : t('checkout.confirming', 'Confirmation...'))}
                    </>
                  ) : (
                    <>
                      <LockClosedIcon className="h-[22px] w-[22px]" />
                      {t('checkout.confirm', 'Confirmer la commande')}
                    </>
                  )}
                </button>
              )}
            </div>
            </>}
          </form>
        </section>
      </div>
      </div>
      <QuotationRequestModal
        isOpen={quotationProducts.length > 0}
        onClose={() => setQuotationProducts([])}
        products={quotationProducts}
        grouped={quotationProducts.length > 1}
        defaultCity={selectedCity?.name || user?.city || 'Brazzaville'}
        onCreated={() => {
          setQuotationProducts([]);
          showToast('Demande de prix à débattre envoyée.', { variant: 'success' });
          navigate('/my-quotations');
        }}
      />
    </div>
  );
}
