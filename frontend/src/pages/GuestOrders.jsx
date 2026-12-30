import RoutePageSkeleton from '../components/RoutePageSkeleton';
import React, { useContext, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheckIcon, ArrowLeftIcon, CheckCircleIcon } from '@heroicons/react/24/outline';
import AuthContext from '../context/AuthContext';
import useCheckoutSelection from '../hooks/useCheckoutSelection';
import useDeliveryEstimate from '../hooks/useDeliveryEstimate';
import { getCheckoutAcquisitionPayload } from '../utils/socialAttribution';
import { finishBuyNow } from '../utils/buyNow';
import { useCountry } from '../context/CountryContext';
import { useAppSettings } from '../context/AppSettingsContext';
import { paymentDestination } from '../utils/paymentDestination';
import { LEGAL_VERSION } from '../config/legalPolicy';
import { clearGuestCart, guestCartSelections, readGuestCart, remainingGuestItems, writeGuestCart } from '../utils/guestCart';
import { formatPriceWithStoredSettings as money } from '../utils/priceFormatter';
import api from '../services/api';

const storageKey = 'hd-guest-return';
const input = 'mt-1 block w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-3 text-base text-stone-950 focus:ring-2 focus:ring-orange-600';
const primary = 'flex w-full items-center justify-center gap-2 rounded-xl bg-orange-700 px-3 py-3.5 font-bold text-white hover:bg-orange-800 disabled:opacity-50';
const secondary = 'block w-full rounded-xl border border-stone-300 px-3 py-3 text-center font-semibold';
const panel = 'space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6';
const labels = {
  paid: 'Payée', pending: 'En attente', confirmed: 'Confirmée', ready_for_pickup: 'Prête au retrait',
  ready_for_delivery: 'Prête à expédier', out_for_delivery: 'En livraison', delivering: 'En livraison',
  delivered: 'Livrée', delivery_proof_submitted: 'Livraison à confirmer', cancelled: 'Annulée',
  confirmed_by_client: 'Réception confirmée', completed: 'Terminée', dispute_opened: 'Litige en cours',
  picked_up_confirmed: 'Retrait confirmé'
};
const readSession = () => {
  try { return JSON.parse(sessionStorage.getItem(storageKey) || 'null'); } catch { return null; }
};
// Pre-verification pricing is deliberately an estimate; the authenticated
// guest quote and the final PawaPay request independently validate the total.
function knownAmount(value, minimum = 0) {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) &&
    Number.isFinite(Number(value)) && Number(value) >= minimum;
}

function guestSubtotal(items, subtotal) {
  const lineTotals = items.map(item => item.lineTotal);
  if (!items.length || !lineTotals.every(value => knownAmount(value, 1))) return null;
  return knownAmount(subtotal, 1) ? Number(subtotal) : lineTotals.reduce((sum, total) => sum + Number(total), 0);
}

function GuestPriceBreakdown({ items, subtotal, deliveryMode, estimate, address }) {
  const cartSubtotal = guestSubtotal(items, subtotal);
  // Delivery estimate may be newer than the original cart (e.g. a seller
  // edits a price). Display its subtotal, but keep the item preview labelled.
  const serverSubtotal = estimate.data?.subtotal;
  const hasServerQuote = deliveryMode === 'DELIVERY' &&
    knownAmount(serverSubtotal, 1) && knownAmount(estimate.data?.deliveryFeeTotal) &&
    knownAmount(estimate.data?.total, 1);
  const estimatedSubtotal = hasServerQuote ? Number(serverSubtotal) : cartSubtotal;
  const delivery = deliveryMode === 'PICKUP' ? 0
    : hasServerQuote ? Number(estimate.data.deliveryFeeTotal) : null;
  const total = deliveryMode === 'PICKUP' ? cartSubtotal : hasServerQuote ? Number(estimate.data.total) : null;
  const receivedQuote = (deliveryMode === 'PICKUP' || hasServerQuote) && total !== null;
  const changedSubtotal = hasServerQuote && cartSubtotal !== null && estimatedSubtotal !== cartSubtotal;

  return <div className="space-y-2 border-t border-stone-200 pt-3" aria-label="Estimation du total" aria-live="polite">
    <p className="flex flex-wrap justify-between gap-2">
      <span>Sous-total estimé</span><b>{estimatedSubtotal !== null ? money(estimatedSubtotal) : 'À confirmer'}</b>
    </p>
    <p className="flex flex-wrap justify-between gap-2">
      <span>Frais de livraison</span>
      <b>{deliveryMode === 'PICKUP' ? 'Aucun (retrait)' : delivery === null ? 'À confirmer' : delivery === 0 ? 'Offerts' : money(delivery)}</b>
    </p>
    {deliveryMode === 'DELIVERY' && estimate.data?.deliveryFeeWaived === true &&
      <p className="text-xs text-emerald-800">Livraison offerte avec le paiement intégral, selon l’offre actuelle.</p>}
    {deliveryMode === 'DELIVERY' && !address.communeId &&
      <p className="text-xs text-stone-600">Choisissez une ville et une commune pour calculer les frais de livraison.</p>}
    {deliveryMode === 'DELIVERY' && estimate.loading &&
      <p role="status" className="text-xs text-stone-600">Calcul des frais de livraison…</p>}
    {deliveryMode === 'DELIVERY' && estimate.error &&
      <div className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900" role="alert">
        {estimate.error} <button type="button" className="min-h-10 font-bold underline" onClick={estimate.retry}>Réessayer</button>
      </div>}
    {changedSubtotal && <p className="text-xs text-amber-900">Le prix des articles a été actualisé pour cette estimation. Les détails seront confirmés avant le paiement.</p>}
    <p className="flex flex-wrap items-baseline justify-between gap-2 border-t border-dashed border-stone-200 pt-3">
      <span className="font-bold">Total estimé</span><strong className="text-lg font-black text-orange-800">{receivedQuote ? money(total) : 'À confirmer'}</strong>
    </p>
    <p className="text-xs leading-relaxed text-stone-600">Le total définitif sera vérifié avant le paiement. Aucun paiement n’est effectué lors de la vérification de votre contact.</p>
  </div>;
}

function GuestOrderSummary({ items, subtotal, reception, ...pricing }) {
  return (
    <section aria-labelledby="guest-order-summary-title" className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id="guest-order-summary-title" className="font-bold">Récapitulatif de votre achat</h2>
      <ul className="max-h-52 divide-y divide-stone-100 overflow-y-auto overscroll-contain">
        {items.map((item, index) => (
          <li key={index} className="flex min-w-0 flex-wrap items-start justify-between gap-2 py-2 first:pt-0 last:pb-0 sm:flex-nowrap sm:gap-3">
            <div className="min-w-0 flex-1">
              <p className="break-words font-semibold">{item.product?.title || 'Article sélectionné'}</p>
              {item.selectedAttributes?.length > 0 && <p className="break-words text-xs text-stone-600">
                {item.selectedAttributes.map(attribute => attribute.value).join(' · ')}
              </p>}
              <p className="text-xs text-stone-600">Quantité : {item.quantity}</p>
            </div>
            <b className="shrink-0 text-right">{knownAmount(item.lineTotal, 1) ? money(item.lineTotal) : 'À confirmer'}</b>
          </li>
        ))}
      </ul>
      {reception}
      <GuestPriceBreakdown items={items} subtotal={subtotal} {...pricing} />
    </section>
  );
}

function GuestReception({ deliveryMode, pickupAvailable, deliveryAvailable, changeMode, cities, localCommunes,
  address, changeAddress, settingsLoading, unavailable, busy, verified = false }) {
  return <div className="space-y-3">
    <fieldset disabled={busy} className="grid grid-cols-2 gap-2 border-t border-stone-200 pt-2">
      <legend className="mb-2 font-bold">Comment récupérer votre achat ?</legend>
      {['PICKUP', 'DELIVERY'].map(mode => {
        const available = mode === 'PICKUP' ? pickupAvailable : deliveryAvailable;
        const selected = deliveryMode === mode;
        return <button key={mode} type="button" aria-pressed={selected} disabled={!available || busy}
          className={`min-h-14 min-w-0 rounded-xl border px-2 py-2 text-left text-sm font-semibold transition ${selected ? 'border-orange-700 bg-orange-50 text-orange-900' : 'border-stone-300 bg-white'} disabled:cursor-not-allowed disabled:opacity-50`}
          onClick={() => changeMode(mode)}>
          {mode === 'PICKUP' ? 'Retrait en boutique' : 'Livraison'}
          <span className="mt-1 block text-xs font-normal">{!available ? 'Indisponible' : mode === 'PICKUP' ? 'Sans frais de livraison' : 'Selon votre zone'}</span>
        </button>;
      })}
    </fieldset>
    {!deliveryMode && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Ces articles ne partagent pas de mode de réception. Commandez-les séparément ou modifiez votre panier.</p>}
    {deliveryMode === 'DELIVERY' && <>
      <label className="block">Ville<select required={verified} disabled={busy || settingsLoading} className={input} value={address.cityId}
        onChange={e => changeAddress({ ...address, cityId: e.target.value, communeId: '' })}>
        <option value="">Choisir une ville</option>{cities.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
      </select></label>
      {settingsLoading && <p role="status">Chargement des zones de livraison…</p>}
      {unavailable && <p role="status" className="rounded-xl bg-amber-50 p-3 text-amber-900">Aucune commune desservie dans cette ville. Choisissez une autre ville ou le retrait si disponible.</p>}
      <label className="block">Commune<select required={verified} className={input} disabled={busy || !localCommunes.length} value={address.communeId}
        onChange={e => changeAddress({ ...address, communeId: e.target.value })}>
        <option value="">Choisir une commune</option>{localCommunes.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
      </select></label>
      {verified ? <label className="block">Adresse complète<input disabled={busy} required className={input} minLength={4} maxLength={300} value={address.addressLine}
        onChange={e => changeAddress({ ...address, addressLine: e.target.value })} /></label>
        : <p className="text-xs text-stone-600">Votre adresse complète sera demandée après la vérification de votre contact.</p>}
    </>}
  </div>;
}

function redirectPayment(url) {
  const target = paymentDestination({ redirectUrl: url });
  if (!target) throw new Error('Adresse de paiement invalide.');
  window.location.assign(target);
}

export default function GuestOrders({ tracking = false }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user } = useContext(AuthContext);
  const { cart, refresh, loading, direct, partial, buyId, error: selectionError } = useCheckoutSelection(tracking);
  const signedInPath = direct ? '/orders/checkout?buy=' + encodeURIComponent(buyId) : '/orders/checkout';
  const { country } = useCountry();
  const { cities = [], communes = [], getRuntimeValue, loading: settingsLoading } = useAppSettings();
  const countryId = String(country?.id || country?._id || '');
  const [reference, setReference] = useState(() => params.get('ref') || params.get('guestRef') || readSession()?.reference || '');
  const [session, setSession] = useState(() => {
    const saved = readSession();
    return tracking && saved?.reference === reference ? saved : null;
  });
  const [previous] = useState(readSession);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const smsEnabled = getRuntimeValue('guest_checkout_sms_enabled', false) === true;
  const [email, setEmail] = useState('');
  const [useSms, setUseSms] = useState(false);
  const sms = smsEnabled && useSms;
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preferredMode, setMode] = useState('PICKUP');
  const [address, setAddress] = useState({ cityId: '', communeId: '', addressLine: '' });
  const [quote, setQuote] = useState(null);
  const [accepted, setAccepted] = useState(false);
  const [status, setStatus] = useState(null);
  const [reload, setReload] = useState(0);
  const items = cart?.items || [];
  const pickupAvailable = Boolean(items.length) && items.every(item => item.product?.pickupAvailable !== false);
  const deliveryAvailable = Boolean(items.length) && items.every(item => item.product?.deliveryAvailable !== false);
  const deliveryMode = preferredMode === 'PICKUP' && pickupAvailable ? 'PICKUP'
    : preferredMode === 'DELIVERY' && deliveryAvailable ? 'DELIVERY'
    : pickupAvailable ? 'PICKUP' : deliveryAvailable ? 'DELIVERY' : null;
  const localCommunes = communes.filter(c => String(c.cityId?._id || c.cityId) === address.cityId);
  const unavailable = !settingsLoading && deliveryMode === 'DELIVERY' && address.cityId && !localCommunes.length;
  const validZone = deliveryMode !== 'DELIVERY' || (!settingsLoading && cities.some(c => String(c._id) === address.cityId) &&
    localCommunes.some(c => String(c._id) === address.communeId));
  const estimate = useDeliveryEstimate({
    items, cityId: address.cityId, communeId: address.communeId,
    enabled: !tracking && !user && !loading && deliveryMode === 'DELIVERY' && validZone && Boolean(countryId),
    countryId, guestFullPayment: true
  });
  const selection = {
    items: guestCartSelections({ items }), deliveryMode,
    ...(deliveryMode === 'DELIVERY' && { shippingAddress: address })
  };
  const cartKey = JSON.stringify({ countryId, ...selection });
  const reviewed = quote?.key === cartKey;
  const trackPath = '/guest/track?ref=' + encodeURIComponent(reference);
  const changeMode = mode => { setMode(mode); setQuote(null); setAccepted(false); };
  const changeAddress = next => { setAddress(next); setQuote(null); setAccepted(false); };
  const receptionProps = { deliveryMode, pickupAvailable, deliveryAvailable, changeMode, cities, localCommunes,
    address, changeAddress, settingsLoading, unavailable, busy };
  const priceProps = { items, subtotal: cart?.totals?.subtotal, deliveryMode, estimate, address };
  const canVerify = tracking || Boolean(deliveryMode && validZone);
  const priorEstimate = deliveryMode === 'PICKUP'
    ? guestSubtotal(items, cart?.totals?.subtotal)
    : estimate.data?.total;
  const priceChanged = reviewed && knownAmount(priorEstimate, 1) && Number(priorEstimate) !== Number(quote.amount);
  const post = async (path, body = {}) => {
    const headers = {};
    if (countryId) headers['x-country-id'] = countryId;
    if (session?.token) headers['x-guest-token'] = session.token;
    const { data } = await api.post('/guest-orders/' + path, body, { headers, silentGlobalError: true });
    return data;
  };
  function reset() {
    try { sessionStorage.removeItem(storageKey); } catch { /* No persistent session. */ }
    setSession(null);
    setStatus(null);
    setSent(false);
    setCode('');
    setQuote(null);
    setAccepted(false);
    setError('');
  }
  function report(e) {
    if (e.response?.data?.code === 'GUEST_EXPIRED') reset();
    if (e.response?.data?.code === 'GUEST_SMS_DISABLED') {
      setUseSms(false);
      setSent(false);
      setCode('');
    }
    setError(e.response?.data?.message || 'Connexion interrompue. Vérifiez votre commande avant de réessayer.');
  }
  async function run(action) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); } catch (e) { report(e); } finally { setBusy(false); }
  }
  const verify = async () => {
    const contact = {
      ...(!tracking || sms ? { phone } : {}),
      ...(!sms ? { email: email.trim().toLowerCase() } : {}),
      ...(tracking ? { reference } : {})
    };
    if (!canVerify) return;
    if (!sent) {
      await post('send-code', contact);
      setSent(true);
      return;
    }
    const result = await post('verify', { ...contact, verificationCode: code, ...(!tracking ? { name } : {}) });
    const next = { reference: result.reference, token: result.token, countryId };
    try { sessionStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { /* A fresh code also allows recovery after redirect. */ }
    setReference(result.reference);
    setSession(next);
    setCode('');
    if (result.pending && !tracking) navigate('/guest/track', { replace: true });
  };
  const pay = async () => {
    if (!reviewed || !accepted || !canVerify) return;
    const currentCart = readGuestCart(countryId);
    if (session.countryId !== countryId ||
        (partial && remainingGuestItems(currentCart, selection.items).length !== currentCart.items.length - selection.items.length) ||
        (!direct && JSON.stringify(guestCartSelections(currentCart)) !== JSON.stringify(selection.items))) {
      setQuote(null);
      await refresh();
      setError('Votre panier a changé. Vérifiez les articles avant de payer.');
      return;
    }
    const saved = { ...session, mergeId: direct && !partial ? null : currentCart.mergeId, purchased: partial ? selection.items : null, buyId: direct ? buyId : null };
    try { sessionStorage.setItem(storageKey, JSON.stringify(saved)); }
    catch { /* Recovery by reference remains available. */ }
    let result;
    try {
      result = await post('pay', { ...selection, accepted, amount: quote.amount, legalVersion: LEGAL_VERSION, acquisition: getCheckoutAcquisitionPayload() });
    } catch (e) {
      if (e.response?.status === 400) {
        setQuote(null);
        setAccepted(false);
      }
      throw e;
    }
    if (result.redirectUrl) redirectPayment(result.redirectUrl);
    else navigate(trackPath, { replace: true });
  };

  useEffect(() => {
    // A changed cart, destination, or country invalidates consent and quote.
    setQuote(null);
    setAccepted(false);
  }, [cartKey]);

  useEffect(() => {
    if (!tracking || !session) return undefined;
    let active = true;
    let timer;
    let attempts = 0;
    const poll = async () => {
      try {
        const next = await post('status');
        if (!active) return;
        setError('');
        setStatus(next);
        if (next.orders.length) {
          if (session.buyId) finishBuyNow(session.buyId);
          if (!user && session.mergeId && session.countryId === countryId) {
            const current = readGuestCart(countryId);
            if (current.mergeId === session.mergeId && session.purchased) {
              writeGuestCart(countryId, { ...current, items: remainingGuestItems(current, session.purchased) });
            } else clearGuestCart(countryId, session.mergeId);
            void refresh();
          }
        } else if (!next.needsReview && !['NOT_STARTED', 'EXPIRED', 'FAILED', 'CANCELLED'].includes(next.status) && ++attempts < 24) {
          timer = setTimeout(poll, 5000);
        }
      } catch (e) { if (active) report(e); }
    };
    poll();
    return () => { active = false; clearTimeout(timer); };
  }, [tracking, session, reload, countryId, user?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!tracking && user) return <Navigate to={signedInPath} replace />;
  if (!tracking && loading && !items.length) return <RoutePageSkeleton />;
  if (direct && selectionError) return <div role="alert" className="p-6 text-center">{selectionError} <button className={secondary} onClick={refresh}>Réessayer</button></div>;
  if (!tracking && !loading && !items.length) return <Navigate to="/cart" replace />;

  const changeOrder = (id, action) => run(async () => {
    const prompt = action === 'cancel' ? 'Annuler cette commande ?' : 'Avez-vous reçu tous les articles ? Cette confirmation autorise le règlement du vendeur.';
    if (!window.confirm(prompt)) return;
    await post(action, { id });
    setReload(n => n + 1);
  });
  const orders = status?.orders || [];
  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 pb-32 pt-5 text-sm text-stone-900">
      <Link to="/cart" className="inline-flex min-h-10 items-center gap-2 font-semibold"><ArrowLeftIcon className="h-4 w-4" /> Panier</Link>
      <h1 className="text-2xl font-black">{tracking ? 'Suivre ma commande' : 'Commander sans compte'}</h1>
      {!tracking && !session && <>
        {direct && <p className="text-sm font-semibold">{partial ? 'Seuls les articles cochés seront commandés.' : 'Achat immédiat · Votre panier reste inchangé.'}</p>}
        {!direct && previous?.mergeId && previous.mergeId === readGuestCart(countryId).mergeId &&
          <Link className="block rounded-xl bg-orange-50 p-3 font-bold text-orange-900" to="/guest/track">
            Vérifier le paiement précédent · {previous.reference}
          </Link>}
        <GuestOrderSummary {...priceProps} reception={<GuestReception {...receptionProps} />} />
        <div className="space-y-2 rounded-xl border border-stone-200 bg-white p-3 text-sm">
          <p className="font-semibold">Commande sans compte : paiement intégral avec PawaPay.</p>
          <p className="text-xs text-stone-600">D’autres options de paiement peuvent être disponibles selon le produit avec un compte HDMarket.</p>
          <Link className={secondary} to="/login" state={{ from: signedInPath }}>Se connecter pour commander</Link>
        </div>
      </>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
      {!session ? (
        <form className={panel} onSubmit={e => { e.preventDefault(); run(verify); }}>
          <p className="flex items-center gap-2 font-bold"><ShieldCheckIcon className="h-6 w-6 text-emerald-700" /> Vérification par {sms ? 'SMS' : 'e-mail'}</p>
          {smsEnabled && !sent && <fieldset disabled={busy} className="grid grid-cols-2 gap-2">
            <legend className="sr-only">Recevoir le code par</legend>
            {['E-mail', 'SMS'].map((label, index) => (
              <button key={label} type="button" aria-pressed={sms === Boolean(index)}
                className={sms === Boolean(index) ? primary : secondary}
                onClick={() => { setUseSms(Boolean(index)); setError(''); setCode(''); }}>{label}</button>
            ))}
          </fieldset>}
          {tracking && <p className="text-sm text-stone-600">Utilisez le même contact que lors de la commande.</p>}
          {tracking ? <label className="block">Référence de commande
            <input className={input} required pattern="[A-Fa-f0-9]{12}" maxLength={12} value={reference} onChange={e => setReference(e.target.value.trim().toUpperCase())} />
          </label> : <label className="block">Nom complet
            <input className={input} required minLength={2} maxLength={60} autoComplete="name" value={name} onChange={e => setName(e.target.value)} />
          </label>}
          {!sms && <label className="block">Adresse e-mail
            <input className={input} type="email" autoComplete="email" required maxLength={254}
              value={email} readOnly={sent || busy} onChange={e => setEmail(e.target.value)} />
          </label>}
          {(!tracking || sms) && <label className="block">Téléphone {sms ? '' : 'de contact'} · {country?.phoneCode}
            <input className={input} required type="tel" autoComplete="tel" minLength={6} maxLength={30} readOnly={sent || busy} value={phone} onChange={e => setPhone(e.target.value)} />
            {!sms && <span className="text-xs text-stone-600">Pour la commande et la livraison. Le code sera envoyé par e-mail.</span>}
          </label>}
          {sent && <label className="block">Code à 6 chiffres reçu par {sms ? 'SMS' : 'e-mail'}
            <input className={input} autoFocus required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>}
          <button className={primary} disabled={busy || !countryId || !canVerify}>{busy ? 'Patientez…' : sent ? 'Vérifier le code' : sms ? 'Recevoir le code SMS' : 'Recevoir le code par e-mail'}</button>
          {sent && <button className={secondary} type="button" disabled={busy} onClick={() => { setSent(false); setCode(''); }}>Modifier ou renvoyer le code</button>}
          {!tracking && <Link className="block text-center font-semibold text-orange-800" to="/guest/track">Déjà payé ? Suivre ma commande</Link>}
        </form>
      ) : !tracking ? (
        <form className={panel} onSubmit={e => {
          e.preventDefault();
          run(async () => {
            if (reviewed) await pay();
            else setQuote({ ...await post('quote', selection), key: cartKey });
          });
        }}>
          <p className="flex items-center gap-2 font-semibold text-emerald-800"><CheckCircleIcon className="h-5 w-5" /> {sms ? 'Numéro vérifié' : 'E-mail vérifié'} · {sms ? phone : email}</p>
          <GuestReception {...receptionProps} verified />
          <h2 className="border-t pt-4 font-bold">Votre panier</h2>
          {items.map((item, i) => <div key={i} className="flex gap-3">
            <span>{item.quantity} ×</span><div className="min-w-0 flex-1 break-words">{item.product?.title}
              <p className="text-xs text-stone-600">{item.selectedAttributes?.map(a => a.value).join(' · ')}</p>
            </div><b>{money(item.lineTotal)}</b>
          </div>)}
          {!reviewed && <GuestPriceBreakdown {...priceProps} />}
          {reviewed && <>
            <p className="flex justify-between">Livraison <b>{money(quote.delivery)}</b></p>
            {priceChanged && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Le total a été actualisé depuis l’estimation précédente de {money(priorEstimate)}. Vérifiez ce nouveau montant avant de payer.</p>}
            <p className="flex flex-wrap justify-between gap-2 text-lg font-black">Total <span>{money(quote.amount)}</span></p>
            <div className="space-y-1 rounded-xl bg-orange-50 p-3">
              <p>Conservez votre référence de suivi <strong className="break-all">{reference}</strong></p>
              {quote.referenceEmailStatus === 'sent' && <p className="text-sm font-medium text-emerald-800" role="status">
                Référence envoyée à votre adresse e-mail vérifiée. Vérifiez aussi vos indésirables.
              </p>}
              {quote.referenceEmailStatus === 'pending' && <p className="text-sm text-stone-600" role="status">Envoi de la référence par e-mail en cours.</p>}
              {quote.referenceEmailStatus === 'unavailable' && <p className="text-sm text-stone-700" role="status">
                L’envoi par e-mail n’a pas pu être confirmé. Notez votre référence avant de payer.
              </p>}
              {['pending', 'unavailable'].includes(quote.referenceEmailStatus) && <button type="button" className="min-h-10 text-sm font-semibold text-orange-800 underline" disabled={busy}
                onClick={() => run(async () => {
                  const refreshed = await post('quote', selection);
                  if (refreshed.amount !== quote.amount || refreshed.delivery !== quote.delivery) setAccepted(false);
                  setQuote({ ...refreshed, key: cartKey });
                })}>Réessayer l’envoi par e-mail</button>}
            </div>
            <label className="flex items-start gap-2"><input type="checkbox" required checked={accepted} onChange={e => setAccepted(e.target.checked)} />
              <span>J’accepte les <Link className="underline" to="/conditions-vente" target="_blank">conditions de vente</Link>.</span></label>
          </>}
          <button className={primary} disabled={busy || loading || !items.length || !canVerify || (reviewed && !accepted)}>
            {busy ? 'Patientez…' : reviewed ? 'Payer avec PawaPay' : 'Vérifier le total'}
          </button>
          <button type="button" disabled={busy} className={secondary} onClick={reset}>Modifier mes coordonnées</button>
        </form>
      ) : <>
        <section className={panel}>
          <p className="font-bold">Référence · {reference}</p>
          <p role="status">{orders.length ? 'Paiement confirmé' : status?.needsReview ? 'Paiement en cours de vérification. Ne payez pas à nouveau.' :
            ['FAILED', 'EXPIRED', 'CANCELLED', 'NOT_STARTED'].includes(status?.status) ? 'Paiement non finalisé. Retournez au panier pour recommencer.' :
              'En attente de confirmation du paiement…'}</p>
          {status?.redirectUrl && !orders.length && <button className={primary} onClick={() => run(() => redirectPayment(status.redirectUrl))}>Reprendre le paiement</button>}
          <button className={secondary} onClick={() => setReload(n => n + 1)}>Actualiser</button>
          <button className={secondary} onClick={() => {
            reset(); setReference(''); navigate('/guest/track', { replace: true });
          }}>Quitter le suivi</button>
        </section>
        {orders.map(order => <section key={order.id} className={panel}>
          <h2 className="font-black">{order.seller || 'Commande'} · {money(order.total)}</h2>
          <p className="font-bold text-orange-800">{labels[order.status] || order.status}</p>
          {order.refundStatus && order.refundStatus !== 'none' && <p>
            Remboursement · {{ pending: 'En attente', processed: 'Effectué', rejected: 'Refusé', failed: 'À vérifier' }[order.refundStatus]}
          </p>}
          {order.items.map((item, i) => <p key={i}>{item.quantity} × {item.title}</p>)}
          {order.contact && <a className={secondary} href={'tel:' + order.contact.replace(/[^0-9+]/g, '')}>Appeler le vendeur</a>}
          {order.canConfirm && <button className={primary} disabled={busy} onClick={() => changeOrder(order.id, 'confirm')}>Confirmer la réception</button>}
          {order.canCancel && <button className={secondary} disabled={busy} onClick={() => changeOrder(order.id, 'cancel')}>Annuler la commande</button>}
        </section>)}
        {orders.length > 0 && <section className={panel}>
          <h2 className="font-bold">Retrouver cette commande dans mon compte</h2>
          <p>Vérifiez {status?.verificationChannel === 'email' ? 'la même adresse e-mail' : 'le même numéro'} sur votre compte, puis confirmez le rattachement.</p>
          {user ? <button className={primary} disabled={busy} onClick={() => run(async () => {
            await post('claim'); reset(); navigate('/orders', { replace: true });
          })}>Rattacher à mon compte</button> : <>
            <Link className={primary} to="/register" state={{ from: trackPath }}>Créer un compte</Link>
            <Link className={secondary} to="/login" state={{ from: trackPath }}>Se connecter</Link>
          </>}
        </section>}
      </>}
    </main>
  );
}
