import { formatScheduledDate } from '../utils/listingSchedule';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import api, { isApiPossiblyCommittedError, verifyTransactionCodeAvailability } from '../services/api';
import useCommissionRate from '../hooks/useCommissionRate';
import { CheckCircleIcon, ClockIcon, CreditCardIcon, CurrencyDollarIcon, ExclamationCircleIcon, HashtagIcon, PaperAirplaneIcon, ShieldCheckIcon, TicketIcon, UserIcon } from '@heroicons/react/24/outline';
import { useNetworks, getNetworkPhoneByName, getFirstNetworkPhone } from '../hooks/useNetworks';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';
import { appAlert } from '../utils/appDialog';
import { createIdempotencyKey } from '../utils/idempotency';
import { getHighestProductPrice } from '../utils/productAttributes';
import PawaPayButton from './PawaPayButton';

const defaultOperatorPhones = {
  MTN: '069822930',
  Airtel: '050237023',
  Other: null
};
const ALLOWED_PAYMENT_OPERATORS = new Set(['MTN', 'Airtel', 'Orange', 'Moov', 'Other']);

const emptyCommission = (baseAmount) => ({
  baseAmount,
  discountAmount: 0,
  dueAmount: baseAmount,
  discountRate: 0,
  isWaived: false
});

const statusColor = (status) => {
  if (status === 'valid') return 'text-emerald-700 bg-emerald-50 border-emerald-200';
  if (status === 'invalid') return 'text-red-700 bg-red-50 border-red-200';
  return 'text-gray-600 dark:text-slate-300 bg-gray-50 dark:bg-slate-900/70 border-gray-200 dark:border-slate-700';
};

const formatCurrency = (value) => formatPriceWithStoredSettings(value);

export default function PaymentForm({ product, onSubmitted }) {
  const { commissionRatePercent, commissionRateLabel } = useCommissionRate();
  const submitIdempotencyKeyRef = useRef('');
  const isReconciliation =
    Boolean(product?.requiresAdditionalPayment) && product?.pendingPrice !== null && product?.pendingPrice !== undefined;
  const listingReferencePrice = useMemo(
    () =>
      isReconciliation
        ? getHighestProductPrice({ productAttributes: product?.pendingListingAttributes || product?.attributes || [], basePrice: product?.pendingPrice || 0 })
        : getHighestProductPrice({
            productAttributes: product?.attributes || [],
            basePrice: product?.price || 0
          }),
    [isReconciliation, product?.attributes, product?.pendingListingAttributes, product?.pendingPrice, product?.price]
  );
  const usesHighestOptionPrice =
    !isReconciliation && listingReferencePrice > Number(product?.price || 0);
  const expected = useMemo(
    () =>
      isReconciliation
        ? Number(product?.listingFeeRemaining || 0)
        : Math.round(listingReferencePrice * (commissionRatePercent / 100) * 100) / 100,
    [commissionRatePercent, isReconciliation, listingReferencePrice, product?.listingFeeRemaining]
  );

  const [form, setForm] = useState({
    payerName: '',
    operator: 'MTN',
    transactionNumber: '',
    amount: expected,
    promoCode: ''
  });
  const [loading, setLoading] = useState(false);
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoState, setPromoState] = useState({
    status: 'idle',
    code: '',
    message: '',
    commission: emptyCommission(expected)
  });

  const normalizedPromoCode = (form.promoCode || '').trim().toUpperCase();
  const isValidatedPromo = promoState.status === 'valid' && promoState.code === normalizedPromoCode &&
    promoState.referencePrice === listingReferencePrice && promoState.ratePercent === commissionRatePercent;

  const commission = !isReconciliation && isValidatedPromo
    ? promoState.commission
    : emptyCommission(expected);

  const commissionDue = Number(commission.dueAmount || 0);
  const hasCommissionDue = commissionDue > 0;

  const { networks } = useNetworks();
  const sendMoneyNumber =
    getNetworkPhoneByName(networks, form.operator) ||
    (form.operator === 'Other' ? getFirstNetworkPhone(networks) : null) ||
    defaultOperatorPhones[form.operator];

  useEffect(() => {
    setForm((prev) => ({ ...prev, amount: commissionDue }));
  }, [commissionDue]);

  useEffect(() => {
    if (promoState.code && promoState.code !== normalizedPromoCode) {
      setPromoState({
        status: 'idle',
        code: '',
        message: '',
        commission: emptyCommission(expected)
      });
    }
  }, [normalizedPromoCode, promoState.code, expected]);

  useEffect(() => {
    if (!normalizedPromoCode && promoState.status !== 'idle') {
      setPromoState({
        status: 'idle',
        code: '',
        message: '',
        commission: emptyCommission(expected)
      });
    }
  }, [normalizedPromoCode, promoState.status, expected]);

  const reconcilePaymentAfterTimeout = async ({ productId, transactionNumber }) => {
    const normalizedTransaction = String(transactionNumber || '').replace(/\D/g, '').trim();
    if (!productId) return false;
    try {
      if (isReconciliation) {
        const { data } = await api.get(`/payments/listing-fees/product/${productId}`, {
          skipCache: true,
          skipDedupe: true,
          timeout: 15_000,
          headers: { 'x-skip-cache': '1', 'x-skip-dedupe': '1' }
        });
        return Boolean(
          data?.submittedAt &&
            (!normalizedTransaction || String(data?.transactionReference || '') === normalizedTransaction)
        );
      }
      const { data } = await api.get('/payments/me', {
        skipCache: true,
        skipDedupe: true,
        timeout: 15_000,
        headers: { 'x-skip-cache': '1', 'x-skip-dedupe': '1' }
      });
      const payments = Array.isArray(data) ? data : [];
      const now = Date.now();
      const cutoffMs = 20 * 60 * 1000;
      return payments.some((payment) => {
        const paymentProductId = String(payment?.product?._id || payment?.product || '').trim();
        if (paymentProductId !== String(productId)) return false;
        const createdAtMs = new Date(payment?.createdAt || 0).getTime();
        if (Number.isFinite(createdAtMs) && now - createdAtMs > cutoffMs) return false;
        if (!normalizedTransaction) return true;
        const paymentTx = String(payment?.transactionNumber || '').replace(/\D/g, '').trim();
        return paymentTx === normalizedTransaction;
      });
    } catch {
      return false;
    }
  };

  const paymentStatus = isReconciliation
    ? product.listingFeeStatus === 'UNDER_REVIEW'
      ? 'waiting'
      : null
    : product.payment?.status || null;
  const hasPayment = isReconciliation
    ? product.listingFeeStatus === 'UNDER_REVIEW'
    : Boolean(product.payment);

  const validatePromo = async () => {
    if (!normalizedPromoCode) {
      setPromoState({
        status: 'invalid',
        code: '',
        message: 'Veuillez saisir un code promo.',
        commission: emptyCommission(expected)
      });
      return;
    }

    setPromoLoading(true);
    try {
      const { data } = await api.post('/payments/promo-codes/validate', {
        productId: product._id,
        code: normalizedPromoCode
      });

      setPromoState({
        status: 'valid',
        code: normalizedPromoCode,
        referencePrice: listingReferencePrice,
        ratePercent: commissionRatePercent,
        message: data?.message || 'Code promo valide.',
        commission: data?.commission || emptyCommission(expected)
      });
    } catch (error) {
      const payload = error.response?.data || {};
      setPromoState({
        status: 'invalid',
        code: normalizedPromoCode,
        message: payload.message || 'Code invalide ou expiré.',
        commission: payload.commission || emptyCommission(expected)
      });
    } finally {
      setPromoLoading(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (hasPayment || loading) return;

    if (!isReconciliation && normalizedPromoCode && !isValidatedPromo) {
      appAlert('Veuillez valider le code promo avant de soumettre le paiement.');
      return;
    }

    const payerName = String(form.payerName || '').trim();
    if (hasCommissionDue && payerName.length < 2) {
      appAlert('Le nom du payeur doit contenir au moins 2 caractères.');
      return;
    }
    if (hasCommissionDue && !ALLOWED_PAYMENT_OPERATORS.has(form.operator)) {
      appAlert('Veuillez sélectionner un opérateur valide.');
      return;
    }

    const digitsOnly = (form.transactionNumber || '').replace(/\D/g, '');
    if (hasCommissionDue && digitsOnly.length !== 10) {
      appAlert('Le numéro de transaction doit contenir exactement 10 chiffres.');
      return;
    }
    if (hasCommissionDue) {
      try {
        const verification = await verifyTransactionCodeAvailability(digitsOnly);
        if (!verification.available) {
          const alreadyRecorded = await reconcilePaymentAfterTimeout({
            productId: product?._id,
            transactionNumber: digitsOnly
          });
          if (alreadyRecorded) {
            submitIdempotencyKeyRef.current = '';
            appAlert('Paiement déjà enregistré. Il est en attente de vérification.');
            if (onSubmitted) await onSubmitted();
            return;
          }
          appAlert(verification.message || 'Ce code de transaction est déjà utilisé.');
          return;
        }
      } catch (error) {
        if (error?.response?.status === 409) {
          const alreadyRecorded = await reconcilePaymentAfterTimeout({
            productId: product?._id,
            transactionNumber: digitsOnly
          });
          if (alreadyRecorded) {
            submitIdempotencyKeyRef.current = '';
            appAlert('Paiement déjà enregistré. Il est en attente de vérification.');
            if (onSubmitted) await onSubmitted();
            return;
          }
        }
        appAlert(error?.response?.data?.message || 'Impossible de vérifier le code de transaction.');
        return;
      }
    }

    setLoading(true);
    try {
      const safeCommissionDue = Number(Number(commissionDue || 0).toFixed(2));
      if (!Number.isFinite(safeCommissionDue) || safeCommissionDue < 0) {
        appAlert('Montant de commission invalide. Veuillez actualiser la page.');
        return;
      }

      const payload = {
        productId: product._id,
        amount: safeCommissionDue,
        paymentMethod: hasCommissionDue ? 'mobile_money' : 'promo'
      };

      if (!isReconciliation && isValidatedPromo) {
        payload.promoCode = normalizedPromoCode;
      }

      if (hasCommissionDue) {
        payload.payerName = payerName;
        payload.operator = form.operator;
        payload.transactionNumber = digitsOnly;
      }

      if (!submitIdempotencyKeyRef.current) {
        submitIdempotencyKeyRef.current = createIdempotencyKey(`listing-payment-${product._id}`);
      }

      const endpoint = isReconciliation
        ? `/payments/listing-fees/product/${product._id}/submit`
        : '/payments';
      const requestPayload = isReconciliation
        ? {
            payerName,
            paymentMethod: form.operator,
            transactionReference: digitsOnly,
            amountPaid: safeCommissionDue
          }
        : payload;
      const { data } = await api.post(endpoint, requestPayload, {
        silentGlobalError: true,
        timeout: 45_000,
        headers: {
          'Idempotency-Key': submitIdempotencyKeyRef.current
        }
      });
      submitIdempotencyKeyRef.current = '';
      appAlert(
        data?.alreadySubmitted
          ? 'Paiement déjà enregistré. Il est en attente de vérification.'
          : 'Paiement soumis. En attente de vérification.'
      );
      if (onSubmitted) await onSubmitted();
    } catch (error) {
      if (
        error?.response?.status === 409 &&
        /paiement existe d.j.|paiement existe deja|attend une validation/i.test(
          String(error?.response?.data?.message || '')
        )
      ) {
        submitIdempotencyKeyRef.current = '';
        appAlert('Paiement déjà enregistré. Il est en attente de vérification.');
        if (onSubmitted) {
          try {
            await onSubmitted();
          } catch {
            // no-op
          }
        }
        return;
      }
      if (isApiPossiblyCommittedError(error)) {
        const alreadyRecorded = await reconcilePaymentAfterTimeout({
          productId: product?._id,
          transactionNumber: digitsOnly
        });
        if (alreadyRecorded) {
          submitIdempotencyKeyRef.current = '';
          appAlert('Paiement enregistré. En attente de vérification par l’admin.');
        } else {
          appAlert(
            'Paiement en cours de confirmation. Le statut sera synchronisé automatiquement.'
          );
        }
        if (onSubmitted) {
          try {
            await onSubmitted();
          } catch {
            // no-op
          }
        }
        return;
      }
      submitIdempotencyKeyRef.current = '';
      appAlert(error.response?.data?.message || error.message);
    } finally {
      setLoading(false);
    }
  };

  const isSubmitDisabled =
    loading ||
    (hasCommissionDue &&
      (String(form.payerName || '').trim().length < 2 ||
        !ALLOWED_PAYMENT_OPERATORS.has(form.operator) ||
        String(form.transactionNumber || '').replace(/\D/g, '').length !== 10));

  const paymentStatusConfig = {
    waiting: {
      title: 'Paiement en attente de validation',
      description:
        product.scheduledPublishAt?'Votre paiement est en cours de vérification. L’annonce sera publiée à la date prévue ou après validation si celle-ci intervient plus tard.':'Votre paiement a été reçu et est en cours de vérification par notre équipe. Votre annonce sera publiée après approbation.',
      icon: ClockIcon,
      tone: 'bg-amber-50 border-amber-200 text-amber-800',
      iconColor: 'text-amber-500'
    },
    verified: {
      title: product.status==='scheduled'?'Paiement vérifié - Publication programmée':'Paiement vérifié - Annonce active',
      description:
        product.status==='scheduled'?'Votre paiement est validé. Votre annonce sera publiée automatiquement à la date prévue.':'Votre paiement a été validé avec succès. Votre annonce est maintenant visible par tous les acheteurs sur la plateforme.',
      icon: CheckCircleIcon,
      tone: 'bg-green-50 border-green-200 text-green-800',
      iconColor: 'text-green-500'
    },
    rejected: {
      title: 'Paiement rejeté',
      description:
        "Votre paiement n'a pas pu être validé. Veuillez contacter notre support ou soumettre un nouveau paiement.",
      icon: ExclamationCircleIcon,
      tone: 'bg-red-50 border-red-200 text-red-800',
      iconColor: 'text-red-500'
    }
  };

  const statusConfig = isReconciliation && paymentStatus === 'waiting'
    ? {
        title: 'Complément en cours de vérification',
        description:
          product.status==='scheduled'?'Votre annonce reste invisible jusqu’à la date programmée et à la validation du complément.':'Votre prix actuel reste visible. Le nouveau prix sera publié automatiquement après validation du complément.',
        icon: ClockIcon,
        tone: 'bg-amber-50 border-amber-200 text-amber-800',
        iconColor: 'text-amber-500'
      }
    : paymentStatusConfig[paymentStatus] || {
    title: 'Paiement enregistré',
    description: 'Statut en cours de mise à jour.',
    icon: ClockIcon,
    tone: 'bg-gray-50 dark:bg-slate-900/70 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200',
    iconColor: 'text-gray-500 dark:text-slate-400'
  };

  if (hasPayment) {
    const StatusIcon = statusConfig.icon;
    const paidCommissionBase = isReconciliation
      ? Number(product.listingFeeRequired || 0)
      : Number(product.payment?.commissionBaseAmount ?? expected);
    const paidCommissionDiscount = isReconciliation
      ? 0
      : Number(product.payment?.commissionDiscountAmount ?? 0);
    const paidCommissionDue = isReconciliation
      ? Number(product.listingFeeRemaining || expected)
      : Number(product.payment?.commissionDueAmount ?? product.payment?.amount ?? expected);

    return (
      <div className="hd-my-flow max-w-2xl mx-auto">
        <div className="text-center mb-6">
          <div className="w-16 h-16 bg-neutral-500 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <ShieldCheckIcon className="w-8 h-8 text-white" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-slate-100 mb-2">Statut de paiement</h2>
          <p className="text-gray-500 dark:text-slate-400">Suivi de votre transaction</p>
        </div>

        <div className={`rounded-2xl border-2 p-6 ${statusConfig.tone} mb-6`}>
          <div className="flex items-start space-x-4">
            <div className="flex-shrink-0">
              <StatusIcon className={`w-8 h-8 ${statusConfig.iconColor}`} />
            </div>
            <div className="flex-1">
              <h3 className="text-lg font-semibold mb-2">{statusConfig.title}</h3>
              <p className="text-sm leading-relaxed">{statusConfig.description}</p>
            </div>
          </div>
        </div>

        {isReconciliation && (
          <PawaPayButton
            amount={Math.max(10, Math.ceil(commissionDue))}
            purpose="LISTING_FEE_FUNDING"
            productId={product._id}
            returnPath={typeof window !== 'undefined' ? window.location.pathname : '/my'}
            label="Reprendre la vérification PawaPay"
          />
        )}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-slate-700">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-slate-100 mb-4">Détails de la transaction</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-slate-400">Produit:</span>
                <span className="font-medium text-gray-900 dark:text-slate-100">{product.title}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-slate-400">Prix du produit:</span>
                <span className="font-medium text-gray-900 dark:text-slate-100">
                  {formatCurrency(isReconciliation ? product.pendingPrice : product.price)}
                </span>
              </div>
              {!isReconciliation && product.payment?.promoCodeValue && (
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-slate-400">Code promo:</span>
                  <span className="font-semibold text-emerald-700">{product.payment.promoCodeValue}</span>
                </div>
              )}
              {product.confirmationNumber && (
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-slate-400">Code produit:</span>
                  <span className="font-semibold text-gray-900 dark:text-slate-100">{product.confirmationNumber}</span>
                </div>
              )}
            </div>
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-slate-400">Commission avant réduction:</span>
                <span className="font-medium text-gray-900 dark:text-slate-100">{formatCurrency(paidCommissionBase)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-slate-400">Réduction promo:</span>
                <span className="font-medium text-emerald-700">-{formatCurrency(paidCommissionDiscount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-slate-400">Commission à payer:</span>
                <span className="font-semibold text-neutral-700">{formatCurrency(paidCommissionDue)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-slate-400">Statut actuel:</span>
                <span
                  className={`font-medium px-2 py-1 rounded-full text-xs ${
                    paymentStatus === 'verified'
                      ? 'bg-green-100 text-green-800'
                      : paymentStatus === 'rejected'
                      ? 'bg-red-100 text-red-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {paymentStatus || product.status}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="hd-my-flow max-w-2xl mx-auto">
      <div className="text-center mb-8">
        <div className="w-16 h-16 bg-neutral-500 rounded-2xl flex items-center justify-center mx-auto mb-4">
          <CreditCardIcon className="w-8 h-8 text-white" />
        </div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100 mb-2">
          {isReconciliation ? 'Complément de frais de publication' : "Validation de l'annonce"}
        </h1>
        <p className="text-gray-500 dark:text-slate-400">
          {isReconciliation
            ? `Le prix actuel reste à ${formatCurrency(product.price)} jusqu’à validation.`
            : product.scheduledPublishAt?'Payez les frais de publication à l’avance.':'Finalisez votre publication en payant la commission'}
        </p>
        {product.scheduledPublishAt&&product.status!=='approved'&&<p className="mt-2 rounded-xl bg-blue-50 p-3 text-sm font-semibold text-blue-900 dark:bg-blue-950 dark:text-blue-200">
          Publication prévue : {formatScheduledDate(product.scheduledPublishAt)}. Aucun nouveau paiement à cette date si le prix n’a pas nécessité de complément.
        </p>}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-slate-700 space-y-6">
        <div className="rounded-2xl border border-neutral-100 bg-neutral-50 p-4 dark:border-slate-700 dark:bg-slate-900/70">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-slate-100">
                {isReconciliation ? 'Différence de commission' : 'Commission de publication'}
              </h3>
              <p className="text-xs text-neutral-700 dark:text-slate-300">
                {isReconciliation
                  ? `${formatCurrency(product.listingFeePaid || 0)} déjà réglés sur ${formatCurrency(product.listingFeeRequired || 0)}`
                  : `Base ${commissionRateLabel}% du ${usesHighestOptionPrice ? 'prix d’option le plus élevé' : 'prix du produit'}`}
              </p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold text-neutral-600 dark:text-slate-200">{formatCurrency(commissionDue)}</div>
              <div className="text-xs text-neutral-500 dark:text-slate-400">sur {formatCurrency(listingReferencePrice)}</div>
            </div>
          </div>
          {usesHighestOptionPrice ? (
            <div className="mt-3 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5 text-xs leading-5 text-orange-900">
              <span className="font-black">Prix de référence : {formatCurrency(listingReferencePrice)}.</span>{' '}
              L’annonce contient plusieurs prix ; le tarif d’option le plus élevé est retenu pour valider toute l’annonce.
            </div>
          ) : null}
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-xl border border-neutral-200 bg-white/70 px-3 py-2 dark:border-slate-700 dark:bg-slate-900/70">
              <p className="text-neutral-500 dark:text-slate-400">Base</p>
              <p className="font-semibold text-neutral-800 dark:text-slate-100">{formatCurrency(commission.baseAmount || 0)}</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
              <p className="text-emerald-600">Réduction</p>
              <p className="font-semibold text-emerald-700">-{formatCurrency(commission.discountAmount || 0)}</p>
            </div>
            <div className="rounded-xl border border-neutral-200 bg-white/70 px-3 py-2 dark:border-slate-700 dark:bg-slate-900/70">
              <p className="text-neutral-500 dark:text-slate-400">À payer</p>
              <p className="font-semibold text-neutral-800 dark:text-slate-100">{formatCurrency(commissionDue)}</p>
            </div>
          </div>
        </div>

        {!isReconciliation && <div className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-900/70 p-4 space-y-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-slate-200">
            <TicketIcon className="w-4 h-4 text-neutral-600" />
            Code promo commission
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              className="ui-input flex-1 rounded-xl px-4 py-3 placeholder-slate-400 dark:placeholder-slate-500"
              placeholder="Ex: FIRST10"
              value={form.promoCode}
              onChange={(e) => setForm((prev) => ({ ...prev, promoCode: e.target.value.toUpperCase() }))}
              disabled={loading || promoLoading}
            />
            <button
              type="button"
              onClick={validatePromo}
              disabled={loading || promoLoading}
              className="hd-soft-button px-4 py-3 rounded-xl text-sm font-semibold disabled:opacity-50"
            >
              {promoLoading ? 'Validation...' : 'Valider le code'}
            </button>
          </div>
          {(promoState.message || promoState.status !== 'idle') && (
            <div className={`rounded-xl border px-3 py-2 text-sm ${statusColor(promoState.status)}`}>
              {promoState.message || 'Code en attente de validation.'}
            </div>
          )}
        </div>}

        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <div className="flex items-start space-x-3">
            <ExclamationCircleIcon className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div className="space-y-2">
              <h3 className="font-semibold text-amber-800 text-sm">Instructions de paiement</h3>
              {hasCommissionDue ? (
                <p className="text-amber-700 text-sm">
                  {isReconciliation
                    ? `Envoyez uniquement la différence de ${formatCurrency(commissionDue)}, puis saisissez la référence reçue par SMS.`
                    : 'Utilisez PawaPay avec MTN MoMo ou Airtel Money. La confirmation est automatique et aucun ID de transaction n’est demandé.'}
                </p>
              ) : (
                <p className="text-amber-700 text-sm">
                  Commission annulée grâce au code promo. Vous pouvez soumettre directement votre demande
                  de validation sans paiement mobile.
                </p>
              )}
            </div>
          </div>
        </div>

        {hasCommissionDue && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
            <p className="text-sm font-black text-emerald-900">Payer avec PawaPay</p>
            <p className="mb-3 mt-1 text-xs font-semibold leading-5 text-emerald-800">
              {isReconciliation
                ? 'Payez uniquement la différence avec PawaPay. Le nouveau prix sera publié après confirmation.'
                : 'Paiement sécurisé par MTN MoMo ou Airtel Money. L’annonce sera validée automatiquement.'}
            </p>
            <PawaPayButton
              amount={Math.max(10, Math.ceil(commissionDue))}
              purpose="LISTING_FEE_FUNDING"
              productId={product._id}
              promoCode={isValidatedPromo ? normalizedPromoCode : ''}
              returnPath={typeof window !== 'undefined' ? window.location.pathname : '/my'}
              label="Confirmer et payer avec PawaPay"
              onBeforeStart={() => {
                if (normalizedPromoCode && !isValidatedPromo) {
                  return 'Veuillez valider le code promo avant de continuer avec PawaPay.';
                }
                return true;
              }}
            />
          </div>
        )}

        {product.confirmationNumber && (
          <div className="rounded-2xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-900/70 px-4 py-3 text-xs text-gray-600 dark:text-slate-300">
            <p className="font-semibold text-gray-900 dark:text-slate-100 text-[12px] mb-1">
              Code produit : <span className="text-neutral-600">{product.confirmationNumber}</span>
            </p>
            <p>
              Communiquez ce code à l’administrateur ou au support lorsque vous confirmez votre commande afin qu’il
              identifie rapidement l’annonce.
            </p>
          </div>
        )}

        {!hasCommissionDue && <form onSubmit={submit} className="space-y-4">
          {hasCommissionDue && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3">
                <div className="rounded-2xl border border-emerald-600 bg-emerald-600 p-4 text-left text-white shadow-sm">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <ShieldCheckIcon className="h-4 w-4" />
                    Paiement sécurisé par PawaPay
                  </span>
                  <span className="mt-1 block text-xs text-white/80">
                    Aucun ID transaction. Débit et validation automatiques.
                  </span>
                </div>
              </div>

              {
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="flex items-center space-x-2 text-sm font-medium text-gray-700 dark:text-slate-200">
                  <UserIcon className="w-4 h-4 text-neutral-500" />
                  <span>Nom du payeur *</span>
                </label>
                <input
                  className="ui-input w-full rounded-xl px-4 py-3 placeholder-slate-400 dark:placeholder-slate-500"
                  placeholder="Votre nom complet"
                  value={form.payerName}
                  onChange={(e) => setForm({ ...form, payerName: e.target.value })}
                  disabled={loading}
                  required={hasCommissionDue}
                />
              </div>

              <div className="space-y-2">
                <label className="flex items-center space-x-2 text-sm font-medium text-gray-700 dark:text-slate-200">
                  <CreditCardIcon className="w-4 h-4 text-neutral-500" />
                  <span>Opérateur mobile *</span>
                </label>
                <select
                  className="ui-input w-full rounded-xl px-4 py-3"
                  value={form.operator}
                  onChange={(e) => setForm({ ...form, operator: e.target.value })}
                  disabled={loading}
                  required={hasCommissionDue}
                >
                  <option value="MTN">MTN</option>
                  <option value="Airtel">Airtel</option>
                  <option value="Other">Autre</option>
                </select>
                {sendMoneyNumber && (
                  <p className="rounded-xl border border-neutral-100 bg-neutral-50 px-3 py-2 text-sm text-neutral-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300">
                    Envoyer l&apos;argent au numéro : <span className="font-bold">{sendMoneyNumber}</span>
                  </p>
                )}
              </div>

              <div className="md:col-span-2 space-y-2">
                <p className="text-sm font-medium text-gray-700 dark:text-slate-200">
                  Exemple : où trouver l&apos;ID de la transaction dans le SMS
                </p>
                <div className="rounded-xl border-2 border-neutral-100 bg-neutral-50/50 p-3 overflow-hidden">
                  <img
                    src="/images/transaction-id-sms-example.png"
                    alt="Exemple de SMS Mobile Money montrant l'ID de la transaction (ex: 7232173826)"
                    className="w-full max-w-md mx-auto rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm object-contain"
                  />
                  <p className="text-xs text-gray-600 dark:text-slate-300 mt-2 text-center">
                    Saisissez le numéro indiqué à côté de « ID » ou « ID de la transaction » dans le SMS de confirmation.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label className="flex items-center space-x-2 text-sm font-medium text-gray-700 dark:text-slate-200">
                  <HashtagIcon className="w-4 h-4 text-neutral-500" />
                  <span>Numéro de transaction *</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  className="ui-input w-full rounded-xl px-4 py-3 placeholder-slate-400 dark:placeholder-slate-500"
                  placeholder="10 chiffres (ex: 7232173826)"
                  value={form.transactionNumber}
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, '').slice(0, 10);
                    setForm({ ...form, transactionNumber: value });
                  }}
                  disabled={loading}
                  required={hasCommissionDue}
                  title="ID de la transaction : 10 chiffres reçus par SMS"
                />
              </div>

              <div className="space-y-2">
                <label className="flex items-center space-x-2 text-sm font-medium text-gray-700 dark:text-slate-200">
                  <CurrencyDollarIcon className="w-4 h-4 text-neutral-500" />
                  <span>Montant payé</span>
                </label>
                <input
                  type="number"
                  className="ui-input w-full rounded-xl px-4 py-3 text-gray-600 dark:text-slate-300"
                  value={commissionDue}
                  disabled
                />
              </div>
                </div>
              }
            </div>
          )}

          {!hasCommissionDue && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {isValidatedPromo ? 'Commission annulée grâce au code promo.' : 'Aucun frais de publication à payer.'} Cliquez sur le bouton ci-dessous pour envoyer la demande de validation.
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitDisabled}
            className="hd-primary-button flex w-full items-center justify-center gap-2 rounded-xl py-4 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <>
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                <span>Soumission en cours...</span>
              </>
            ) : (
              <>
                <PaperAirplaneIcon className="w-5 h-5" />
                <span>
                  {hasCommissionDue ? 'Soumettre le complément' : 'Soumettre la validation'}
                </span>
              </>
            )}
          </button>

          <p className="text-center text-xs text-gray-500 dark:text-slate-400">
            Votre annonce sera approuvée sous 24h après vérification administrative
          </p>
        </form>}
      </div>
    </div>
  );
}
