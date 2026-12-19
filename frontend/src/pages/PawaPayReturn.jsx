import { safeInternalPath } from '../utils/internalPath';
import React, { useContext, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowPathIcon, CheckCircleIcon, ClockIcon, XCircleIcon } from '@heroicons/react/24/outline';
import api from '../services/api';
import AuthContext from '../context/AuthContext';
import { useCountry } from '../context/CountryContext';
import { finishBuyNow } from '../utils/buyNow';
import { clearCheckoutDraft } from '../utils/checkoutDraft';
import { clearPawaPayAttemptByCheckout } from '../utils/pawapayAttempt';
import { captureConfirmedPayment } from '../services/productMonitoring';
import { getPawaPayFailure, getPawaPayRequestError } from '../utils/pawapayErrors';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';
import {
  isPawaPayCheckoutWindow,
  publishPawaPayResult
} from '../utils/pawapayCheckoutWindow';

const FAILED_STATUSES = new Set(['FAILED', 'EXPIRED', 'CANCELLED']);

export const getPawaPaySuccessPath = (checkout) => {
  const completion = checkout?.completionResult || {};
  if (completion.successPath) return safeInternalPath(completion.successPath);

  const actionKind = String(checkout?.actionKind || completion.actionKind || '').toUpperCase();
  const orderIds = Array.isArray(completion.orderIds)
    ? completion.orderIds.map((value) => String(value || '').trim()).filter(Boolean)
    : [];
  const entityId = String(completion.entityId || '').trim();

  if (actionKind === 'ORDER_CHECKOUT') {
    return orderIds.length === 1
      ? `/order/detail/${encodeURIComponent(orderIds[0])}`
      : '/orders';
  }
  if (actionKind === 'INSTALLMENT_CHECKOUT' || actionKind === 'INSTALLMENT_PAYMENT') {
    const orderId = orderIds[0] || entityId;
    return orderId ? `/order/detail/${encodeURIComponent(orderId)}` : '/orders';
  }
  if (actionKind === 'SPONSORSHIP_ACCEPT' || actionKind === 'SPONSORSHIP_PAY_SELF') {
    return '/sponsorships';
  }
  if (actionKind === 'BOOST_REQUEST') return '/seller/boosts';
  if (actionKind === 'GLOBAL_NOTIFICATION_REQUEST') return '/seller/global-notifications';
  if (actionKind === 'SHOP_CONVERSION_REQUEST') return '/shop-conversion-request';

  return safeInternalPath(checkout?.returnPath, '/orders');
};

export const getPawaPayErrorPath = (checkout) =>
  safeInternalPath(checkout?.returnPath, '/orders');

const SHOPPING_CANCEL_PURPOSES = new Set(['CHECKOUT_FUNDING', 'INSTALLMENT_FUNDING']);

// When the buyer cancels a cart/checkout payment at PawaPay, send them back to
// their cart so nothing is lost. Non-shopping payments keep their own flow.
const buyNowId = checkout => /^\/orders\/checkout\?buy=(buy-[a-z0-9-]+)$/.exec(checkout?.returnPath)?.[1];

export const getPawaPayCancelPath = (checkout) => {
  if (String(checkout?.status || '').toUpperCase() !== 'CANCELLED') return null;
  const purpose = String(checkout?.purpose || '').toUpperCase();
  if (!SHOPPING_CANCEL_PURPOSES.has(purpose)) return null;
  return buyNowId(checkout) ? checkout.returnPath : '/cart';
};

export const getPawaPayCheckoutStatusPath = ({ checkoutCode = '', checkoutId = '' } = {}) => {
  const normalizedCode = String(checkoutCode || '').trim();
  if (normalizedCode) {
    return `/payments/pawapay/checkouts/by-code/${encodeURIComponent(normalizedCode)}`;
  }
  const normalizedId = String(checkoutId || '').trim();
  return normalizedId
    ? `/payments/pawapay/checkouts/${encodeURIComponent(normalizedId)}`
    : '';
};

const isTerminalCheckout = (checkout) => {
  const status = String(checkout?.status || '');
  if (FAILED_STATUSES.has(status)) return true;
  if (status !== 'COMPLETED' || !['CONFIRMED', 'FAILED'].includes(String(checkout?.paymentState || ''))) {
    return false;
  }
  if (
    checkout?.purpose === 'LISTING_FEE_FUNDING' ||
    (checkout?.autoValidationState && checkout.autoValidationState !== 'NOT_APPLICABLE')
  ) {
    return ['COMPLETED', 'FAILED'].includes(String(checkout?.autoValidationState || ''));
  }
  return true;
};

export default function PawaPayReturn() {
  const { user } = useContext(AuthContext);
  const { country } = useCountry();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const checkoutCode = searchParams.get('checkoutCode') || '';
  const legacyCheckoutId = searchParams.get('checkoutId') || '';
  const checkoutStatusPath = getPawaPayCheckoutStatusPath({
    checkoutCode,
    checkoutId: legacyCheckoutId
  });
  const [checkout, setCheckout] = useState(null);
  const [error, setError] = useState('');
  const [errorHint, setErrorHint] = useState('');
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!checkoutStatusPath) {
      setError('Référence PawaPay manquante.');
      setLoading(false);
      return undefined;
    }

    let active = true;
    let timer;
    let consecutiveErrors = 0;
    const load = async () => {
      try {
        const { data } = await api.get(checkoutStatusPath, {
          skipCache: true,
          skipDedupe: true
        });
        if (!active) return;
        setCheckout(data);
        setError('');
        setErrorHint('');
        setLoading(false);
        consecutiveErrors = 0;
        if (!isTerminalCheckout(data)) timer = setTimeout(load, 2500);
      } catch (requestError) {
        if (!active) return;
        const presentation = getPawaPayRequestError(requestError, 'Impossible de vérifier ce paiement.');
        setError(presentation.message);
        setErrorHint(presentation.hint);
        setLoading(false);
        consecutiveErrors += 1;
        if (presentation.retryable && consecutiveErrors < 5) timer = setTimeout(load, 3000);
      }
    };
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [checkoutStatusPath, reloadKey]);

  const resolvedCheckoutId = checkout?.checkoutId || legacyCheckoutId;

  const listingPayment = checkout?.purpose === 'LISTING_FEE_FUNDING';
  const listingValidated = listingPayment && checkout?.autoValidationState === 'COMPLETED';
  const listingValidationFailed = listingPayment && checkout?.autoValidationState === 'FAILED';
  const actionPayment = Boolean(checkout?.actionKind);
  const actionCompleted = actionPayment && checkout?.autoValidationState === 'COMPLETED';
  const actionFailed = actionPayment && checkout?.autoValidationState === 'FAILED';
  const paymentCompleted = checkout?.status === 'COMPLETED' && checkout?.paymentState === 'CONFIRMED';
  const completed =
    paymentCompleted &&
    (!listingPayment || listingValidated) &&
    (!actionPayment || actionCompleted);
  const creditFailed = checkout?.status === 'COMPLETED' && checkout?.paymentState === 'FAILED';
  const failed =
    FAILED_STATUSES.has(checkout?.status) ||
    creditFailed ||
    listingValidationFailed ||
    actionFailed;
  const failure = getPawaPayFailure(
    checkout?.failureReason,
    creditFailed
      ? 'Le paiement est confirmé, mais le crédit du portefeuille nécessite une vérification.'
      : 'Le paiement n’a pas pu être finalisé.'
  );
  const successPath = getPawaPaySuccessPath(checkout);
  const cancelled = checkout?.status === 'CANCELLED';
  const cancelPath = cancelled ? getPawaPayCancelPath(checkout) : null;
  const errorPath = cancelPath || getPawaPayErrorPath(checkout);
  const failureMessage = cancelled
    ? 'Paiement annulé. Vous pouvez reprendre votre commande.'
    : creditFailed
      ? failure.message
      : checkout?.autoValidationError || failure.message || 'Le paiement PawaPay a échoué.';

  useEffect(() => {
    if (!completed) return undefined;
    clearPawaPayAttemptByCheckout(resolvedCheckoutId);
    if (['ORDER_CHECKOUT', 'INSTALLMENT_CHECKOUT'].includes(checkout?.actionKind)) {
      const id = buyNowId(checkout);
      if (id) finishBuyNow(id);
      clearCheckoutDraft(String(user?._id || user?.id || '') + (id ? ':' + id : ''), country?.id || country?._id);
    }
    if (isPawaPayCheckoutWindow()) {
      publishPawaPayResult({
        status: 'completed',
        checkoutId: resolvedCheckoutId,
        path: successPath,
        message: 'Paiement PawaPay confirmé.'
      });
      const closeTimer = setTimeout(() => window.close(), 450);
      return () => clearTimeout(closeTimer);
    }
    const timer = setTimeout(() => {
      navigate(successPath, { replace: true });
    }, 700);
    return () => clearTimeout(timer);
  }, [completed, navigate, resolvedCheckoutId, successPath, checkout?.actionKind, user?._id, user?.id, country?.id, country?._id]);

  useEffect(() => { void captureConfirmedPayment(checkout, user); }, [checkout, user]);

  useEffect(() => {
    if (!failed) return undefined;
    const retryAllowed = FAILED_STATUSES.has(checkout?.status);
    if (retryAllowed) clearPawaPayAttemptByCheckout(resolvedCheckoutId);
    if (isPawaPayCheckoutWindow()) {
      publishPawaPayResult({
        status: 'failed',
        retryAllowed,
        checkoutId: resolvedCheckoutId,
        path: errorPath,
        message: failureMessage
      });
      const closeTimer = setTimeout(() => window.close(), 900);
      return () => clearTimeout(closeTimer);
    }
    const timer = setTimeout(() => {
      navigate(errorPath, {
        replace: true,
        state: {
          pawaPayNotice: {
            status: 'failed',
            checkoutId: resolvedCheckoutId,
            message: failureMessage
          }
        }
      });
    }, 2200);
    return () => clearTimeout(timer);
  }, [errorPath, failed, failureMessage, navigate, resolvedCheckoutId, checkout?.status]);

  return (
    <div className="min-h-[70vh] bg-[#f7f5f2] px-4 py-10">
      <section className="mx-auto max-w-md rounded-2xl border border-[#e5e0d8] bg-white p-6 text-center shadow-sm sm:p-8">
        {loading ? (
          <ArrowPathIcon className="mx-auto h-12 w-12 animate-spin text-[#0b6b4f]" />
        ) : completed ? (
          <CheckCircleIcon className="mx-auto h-14 w-14 text-emerald-600" />
        ) : failed || error ? (
          <XCircleIcon className="mx-auto h-14 w-14 text-red-500" />
        ) : (
          <ClockIcon className="mx-auto h-14 w-14 text-amber-500" />
        )}

        <h1 className="mt-5 text-xl font-black text-slate-950">
          {loading
            ? 'Vérification du paiement'
            : completed
              ? 'Paiement reçu'
              : cancelled
                ? 'Paiement annulé'
                : failed || error
                  ? creditFailed
                    ? 'Paiement à vérifier'
                    : 'Paiement non finalisé'
                  : 'Paiement en cours'}
        </h1>
        <p className="mt-2 text-sm font-semibold leading-6 text-slate-600">
          {error ||
            (actionCompleted
              ? `Paiement de ${formatPriceWithStoredSettings(checkout.amount)} confirmé. L’opération a été finalisée automatiquement.`
              : actionFailed
                ? checkout?.autoValidationError || 'Le paiement est confirmé, mais la finalisation nécessite une vérification.'
              : listingValidated
              ? `Paiement de ${formatPriceWithStoredSettings(checkout.amount)} confirmé. Votre annonce est maintenant validée.`
              : listingValidationFailed
                ? checkout?.autoValidationError || 'Le paiement est confirmé, mais la validation de l’annonce nécessite une vérification.'
                : completed
                  ? `Paiement de ${formatPriceWithStoredSettings(checkout.amount)} confirmé par PawaPay. Redirection automatique…`
              : failed
                ? failure.message
                : 'PawaPay confirme encore la transaction. Cette page se met à jour automatiquement.')}
        </p>
        {(errorHint || (failed && failure.hint)) ? (
          <p className="mt-2 text-xs font-bold leading-5 text-slate-500">{errorHint || failure.hint}</p>
        ) : null}

        <div className="mt-6 space-y-2">
          {completed || failed ? (
            <Link
              to={completed ? successPath : errorPath}
              state={
                failed
                  ? {
                      pawaPayNotice: {
                        status: 'failed',
                        checkoutId: resolvedCheckoutId,
                        message: failureMessage
                      }
                    }
                  : undefined
              }
              className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#0b6b4f] px-4 text-sm font-black text-white"
            >
              {completed ? 'Continuer dans HDMarket' : creditFailed ? 'Retourner dans HDMarket' : cancelled && cancelPath === '/cart' ? 'Retourner au panier' : 'Réessayer le paiement'}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setError('');
                setErrorHint('');
                setReloadKey((value) => value + 1);
              }}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-black text-white"
            >
              <ArrowPathIcon className="h-4 w-4" /> Actualiser
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
