import { hasVerifiedContact } from '../utils/normalizeUser';
import React, { useState, useEffect, useContext, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthContext from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import api from '../services/api';
import { useAppSettings } from '../context/AppSettingsContext';
import { ArrowUpTrayIcon, BuildingStorefrontIcon, CheckCircleIcon, ClockIcon, CurrencyDollarIcon, ExclamationCircleIcon, PhotoIcon, ShieldCheckIcon, XCircleIcon, XMarkIcon } from '@heroicons/react/24/outline';
import PawaPayButton from '../components/PawaPayButton';

const readFileAsDataURL = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
};

export default function ShopConversionRequest() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { app, formatPrice, getRuntimeValue } = useAppSettings();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [requests, setRequests] = useState([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [preparedRequestId, setPreparedRequestId] = useState('');
  
  const [form, setForm] = useState({
    shopName: '',
    shopAddress: '',
    shopDescription: '',
    paymentAmount: '50000'
  });
  const requiredAmount = useMemo(() => {
    const value = Number(app?.shopConversionAmount);
    if (!Number.isFinite(value) || value <= 0) return 50000;
    return value;
  }, [app?.shopConversionAmount]);
  const requiredAmountLabel = formatPrice(requiredAmount);
  const shopConversionEnabled = useMemo(() => {
    const value = getRuntimeValue('enable_shop_conversion', true);
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    const normalized = String(value ?? '').trim().toLowerCase();
    if (['false', '0', 'no', 'non', 'off'].includes(normalized)) return false;
    if (['true', '1', 'yes', 'oui', 'on'].includes(normalized)) return true;
    return true;
  }, [getRuntimeValue]);

  useEffect(() => {
    setForm((prev) => ({ ...prev, paymentAmount: String(requiredAmount) }));
  }, [requiredAmount]);

  const [shopLogoFile, setShopLogoFile] = useState(null);
  const [shopLogoPreview, setShopLogoPreview] = useState('');
  const [verificationFiles, setVerificationFiles] = useState({
    shopPaper: null,
    shopInvoice: null,
    insidePhoto: null,
    outsidePhoto: null
  });
  const [verificationPreviews, setVerificationPreviews] = useState({});

  const verificationRequirements = [
    { key: 'shopPaper', label: 'Papier officiel de la boutique', hint: 'Registre, RCCM ou document officiel' },
    { key: 'shopInvoice', label: 'Facture au nom de la boutique', hint: 'Le nom de la boutique doit être lisible' },
    { key: 'insidePhoto', label: 'Photo intérieure', hint: 'Montrez clairement l’intérieur de la boutique' },
    { key: 'outsidePhoto', label: 'Photo extérieure', hint: 'Montrez la façade et l’enseigne' }
  ];

  // Check if user is not a shop
  useEffect(() => {
    if (user && user.accountType === 'shop') {
      showToast('Cette page est réservée aux utilisateurs non-boutiques.', { variant: 'error' });
      navigate('/');
    }
  }, [user, navigate, showToast]);

  // Load user's existing requests
  useEffect(() => {
    if (user && user.accountType !== 'shop') {
      loadRequests();
    }
  }, [user]);

  const loadRequests = async () => {
    try {
      setLoadingRequests(true);
      const { data } = await api.get('/users/shop-conversion-requests');
      setRequests(data || []);
    } catch (err) {
      console.error('Error loading requests:', err);
    } finally {
      setLoadingRequests(false);
    }
  };

  const handleShopLogoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Le logo doit être une image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Le logo doit faire moins de 5 Mo.');
      return;
    }
    setShopLogoFile(file);
    const preview = await readFileAsDataURL(file);
    setShopLogoPreview(preview);
    setError('');
    e.target.value = '';
  };

  const removeShopLogo = () => {
    setShopLogoFile(null);
    setShopLogoPreview('');
  };

  const handleVerificationFileChange = async (key, event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Chaque justificatif doit être une image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Chaque image doit faire moins de 5 Mo.');
      return;
    }
    const preview = await readFileAsDataURL(file);
    setVerificationFiles((prev) => ({ ...prev, [key]: file }));
    setVerificationPreviews((prev) => ({ ...prev, [key]: preview }));
    setError('');
  };

  const removeVerificationFile = (key) => {
    setVerificationFiles((prev) => ({ ...prev, [key]: null }));
    setVerificationPreviews((prev) => ({ ...prev, [key]: '' }));
  };

  const prepareShopConversionPayment = async () => {
    setError('');

    if (!shopConversionEnabled) {
      return 'Les demandes Devenir Boutique sont temporairement désactivées.';
    }
    if (preparedRequestId) {
      return {
        purpose: 'SHOP_CONVERSION_FUNDING',
        actionContext: { kind: 'SHOP_CONVERSION_REQUEST', requestId: preparedRequestId }
      };
    }

    const missingInformation = [
      ...(!form.shopName.trim() ? ['nom de la boutique'] : []),
      ...(!form.shopAddress.trim() ? ['adresse de la boutique'] : []),
      ...verificationRequirements
        .filter((requirement) => !verificationFiles[requirement.key])
        .map((requirement) => requirement.label.toLowerCase())
    ];
    if (missingInformation.length) {
      return `Informations incomplètes. Veuillez ajouter : ${missingInformation.join(', ')}.`;
    }

    setLoading(true);
    try {
      const payload = new FormData();
      payload.append('shopName', form.shopName.trim());
      payload.append('shopAddress', form.shopAddress.trim());
      payload.append('shopDescription', form.shopDescription.trim());
      payload.append('paymentMethod', 'pawapay');
      payload.append('paymentAmount', String(requiredAmount));
      if (shopLogoFile) {
        payload.append('shopLogo', shopLogoFile);
      }
      verificationRequirements.forEach(({ key }) => payload.append(key, verificationFiles[key]));

      const { data } = await api.post('/users/shop-conversion-requests', payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      const requestId = String(data?.request?._id || '');
      if (!requestId) throw new Error('La référence de la demande boutique est manquante.');
      setPreparedRequestId(requestId);
      return {
        purpose: 'SHOP_CONVERSION_FUNDING',
        actionContext: { kind: 'SHOP_CONVERSION_REQUEST', requestId }
      };
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'Une erreur est survenue.';
      setError(message);
      showToast(message, { variant: 'error' });
      return message;
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'awaiting_payment':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-700">
            <CurrencyDollarIcon className="h-3.5 w-3.5" />
            Paiement requis
          </span>
        );
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-700">
            <CheckCircleIcon className="h-3.5 w-3.5" />
            Approuvée
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700">
            <XCircleIcon className="h-3.5 w-3.5" />
            Rejetée
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-yellow-100 text-yellow-700">
            <ClockIcon className="h-3.5 w-3.5" />
            En attente
          </span>
        );
    }
  };

  const formatDate = (dateString) => {
    if (!dateString) return '—';
    return new Date(dateString).toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  if (!user) {
    return (
      <div className="hd-products-flow flex min-h-screen items-center justify-center bg-[#f6f2ec] px-4">
        <div className="rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gray-100 text-[#e85d00]">
            <BuildingStorefrontIcon className="h-8 w-8" />
          </div>
          <p className="text-sm font-semibold text-gray-600">Veuillez vous connecter pour accéder à cette page.</p>
        </div>
      </div>
    );
  }

  if (user.accountType === 'shop') {
    return null;
  }

  const hasOpenRequest = requests.some((r) =>
    ['awaiting_payment', 'pending'].includes(r.status)
  );

  return (
    <div className="hd-products-flow min-h-screen bg-[#f6f2ec] px-3 py-4 pb-24 text-gray-900 sm:px-5 sm:py-6">
      <div className="mx-auto max-w-5xl space-y-4">
        <section className="hd-products-hero rounded-2xl p-5 text-white sm:p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-white/16 px-3 py-1.5 ring-1 ring-white/20">
                <BuildingStorefrontIcon className="h-4 w-4" />
                <span className="text-xs font-black uppercase tracking-wide">Compte vendeur</span>
              </div>
              <h1 className="mt-3 text-2xl font-black tracking-tight sm:text-3xl">Devenir Boutique</h1>
              <p className="mt-2 max-w-2xl text-sm font-semibold leading-6 text-white/86">
                Créez votre vitrine en ligne, puis envoyez votre demande et suivez sa validation.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-center sm:min-w-64">
              <div className="rounded-2xl bg-white/14 px-3 py-2 ring-1 ring-white/18">
                <p className="text-lg font-black">{requiredAmountLabel}</p>
                <p className="text-[11px] font-bold text-white/72">montant</p>
              </div>
              <div className="rounded-2xl bg-white/14 px-3 py-2 ring-1 ring-white/18">
                <p className="text-lg font-black">48h</p>
                <p className="text-[11px] font-bold text-white/72">traitement</p>
              </div>
            </div>
          </div>
        </section>

        {!loadingRequests && !hasOpenRequest && shopConversionEnabled && (
          <section aria-label="Avantages du compte boutique" className="rounded-2xl border border-[#e9dfd5] bg-white p-4 sm:p-5">
            <h2 className="text-base font-extrabold">Une vitrine digitale pour votre commerce</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {[
                { Icon: BuildingStorefrontIcon, title: 'Votre catalogue public', description: 'Présentez vos produits et partagez le lien ou le QR code de votre boutique.' },
                { Icon: CheckCircleIcon, title: 'Vos ventes au même endroit', description: 'Gérez vos annonces et vos commandes, avec livraison ou retrait selon vos options.' },
                { Icon: CurrencyDollarIcon, title: 'Suivez vos performances', description: 'Retrouvez les statistiques et les outils de gestion de votre espace vendeur.' }
              ].map(({ Icon, title, description }) => (
                <div key={title} className="flex min-w-0 gap-2.5">
                  <Icon className="mt-0.5 h-5 w-5 shrink-0 text-[#b54708]" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold">{title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-stone-600">{description}</p>
                  </div>
                </div>
              ))}
            </div>
            <Link to="/plans" className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-[#b54708] underline underline-offset-2">Voir les plans et tarifs</Link>
          </section>
        )}

        {/* Existing Requests */}
        {requests.length > 0 && (
          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-black uppercase tracking-wide text-[#e85d00]">Suivi</p>
                <h2 className="mt-1 text-xl font-black text-gray-900">Mes demandes</h2>
              </div>
              {loadingRequests ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-gray-200 border-t-[#e85d00]" />
              ) : null}
            </div>
            <div className="space-y-3">
              {requests.map((request) => (
                <div
                  key={request._id}
                  className="rounded-2xl border border-gray-200 bg-gray-100/30 p-4 transition hover:bg-gray-100"
                >
                  <div className="mb-2 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-black text-gray-900">{request.shopName}</h3>
                      <p className="mt-0.5 text-xs font-semibold text-gray-500">{request.shopAddress}</p>
                    </div>
                    {getStatusBadge(request.status)}
                  </div>
                  <div className="mt-2 text-xs font-semibold text-gray-500">
                    Soumise le {formatDate(request.createdAt)}
                    {request.processedAt && ` · Traitée le ${formatDate(request.processedAt)}`}
                  </div>
                  {request.status === 'awaiting_payment' && (
                    <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                      <p className="mb-2 text-xs font-bold text-emerald-800">
                        Votre dossier est enregistré. Finalisez le paiement pour l’envoyer à l’administration.
                      </p>
                      <PawaPayButton
                        amount={Number(request.paymentAmount || requiredAmount)}
                        purpose="SHOP_CONVERSION_FUNDING"
                        actionContext={{
                          kind: 'SHOP_CONVERSION_REQUEST',
                          requestId: request._id
                        }}
                        returnPath="/shop-conversion-request"
                        label="Continuer avec PawaPay"
                      />
                    </div>
                  )}
                  {request.rejectionReason && (
                    <div className="mt-3 rounded-2xl border border-red-100 bg-red-50 p-3">
                      <p className="text-sm font-semibold text-red-700">
                        <strong>Raison du rejet:</strong> {request.rejectionReason}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Form */}
        {!hasVerifiedContact(user) ? (
          <div className="rounded-2xl border border-amber-100 bg-amber-50 p-6 shadow-sm">
            <p className="text-sm font-bold text-amber-800">
              Vérifiez d’abord votre adresse e-mail ou votre numéro de téléphone depuis votre profil avant de faire une demande Devenir Boutique.
            </p>
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="mt-3 inline-flex min-h-11 items-center justify-center rounded-xl bg-[#e85d00] px-4 text-sm font-black text-white transition hover:bg-[#d45400]"
            >
              Vérifier mon compte
            </button>
          </div>
        ) : !shopConversionEnabled ? (
          <div className="rounded-2xl border border-amber-100 bg-amber-50 p-6 text-sm font-bold text-amber-800 shadow-sm">
            Les demandes Devenir Boutique sont temporairement désactivées par l’administration.
          </div>
        ) : !hasOpenRequest ? (
          <form onSubmit={(event) => event.preventDefault()} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
            {error && (
              <div className="mb-6 flex items-start gap-3 rounded-2xl border border-red-100 bg-red-50 p-4">
                <ExclamationCircleIcon className="text-red-600 flex-shrink-0 mt-0.5 h-5 w-5" />
                <p className="text-sm font-semibold text-red-700">{error}</p>
              </div>
            )}

            <div className="space-y-6">
              <div>
                <p className="text-xs font-black uppercase tracking-wide text-[#e85d00]">Informations boutique</p>
                <h2 className="mt-1 text-xl font-black text-gray-900">Profil public</h2>
              </div>
              {/* Shop Name */}
              <div>
                <label className="mb-2 block text-sm font-black text-gray-800">
                  Nom de la boutique <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={form.shopName}
                  onChange={(e) => setForm((prev) => ({ ...prev, shopName: e.target.value }))}
                  className="min-h-[52px] w-full rounded-xl border border-gray-200 bg-gray-100/35 px-4 text-sm font-semibold outline-none transition focus:border-[#e85d00] focus:bg-white focus:ring-4 focus:ring-gray-200"
                  placeholder="Ex: Ma Super Boutique"
                  required
                />
              </div>

              {/* Shop Address */}
              <div>
                <label className="mb-2 block text-sm font-black text-gray-800">
                  Adresse de la boutique <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={form.shopAddress}
                  onChange={(e) => setForm((prev) => ({ ...prev, shopAddress: e.target.value }))}
                  className="min-h-[52px] w-full rounded-xl border border-gray-200 bg-gray-100/35 px-4 text-sm font-semibold outline-none transition focus:border-[#e85d00] focus:bg-white focus:ring-4 focus:ring-gray-200"
                  placeholder="Ex: Avenue de la République, Brazzaville"
                  required
                />
              </div>

              {/* Shop Description */}
              <div>
                <label className="mb-2 block text-sm font-black text-gray-800">
                  Description de la boutique
                </label>
                <textarea
                  value={form.shopDescription}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, shopDescription: e.target.value }))
                  }
                  rows={4}
                  className="w-full resize-none rounded-xl border border-gray-200 bg-gray-100/35 px-4 py-3 text-sm font-semibold outline-none transition focus:border-[#e85d00] focus:bg-white focus:ring-4 focus:ring-gray-200"
                  placeholder="Décrivez votre boutique..."
                />
              </div>

              {/* Shop Logo */}
              <div>
                <label className="mb-2 block text-sm font-black text-gray-800">
                  Logo de la boutique
                </label>
                {shopLogoPreview ? (
                  <div className="relative inline-block">
                    <img
                      src={shopLogoPreview}
                      alt="Logo preview"
                      className="h-32 w-32 rounded-2xl border border-gray-200 object-cover"
                    />
                    <button
                      type="button"
                      onClick={removeShopLogo}
                      className="absolute -right-2 -top-2 rounded-full bg-red-500 p-1 text-white transition-colors hover:bg-red-600"
                    >
                      <XMarkIcon className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <label className="flex h-32 w-full cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-gray-50 transition-colors hover:bg-gray-100">
                    <PhotoIcon className="mb-2 text-[#e85d00] h-8 w-8" />
                    <span className="text-sm font-black text-gray-500">Cliquez pour ajouter un logo</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleShopLogoChange}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {/* Payment Section */}
              <div className="border-t border-gray-200 pt-6">
                <h3 className="mb-4 flex items-center gap-2 text-xl font-black text-gray-900">
                  <CurrencyDollarIcon className="text-[#e85d00] h-5 w-5" />
                  Paiement sécurisé
                </h3>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                  <div className="flex items-start gap-3">
                    <ShieldCheckIcon className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                    <div>
                      <p className="mb-1 text-sm font-black text-emerald-950">
                    Montant requis: <span className="text-lg text-[#e85d00]">{requiredAmountLabel}</span>
                      </p>
                      <p className="text-xs font-semibold leading-5 text-emerald-800">
                        PawaPay vous permettra de choisir MTN MoMo ou Airtel Money. Aucun ID de transaction ni preuve de paiement ne sera demandé.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <section className="rounded-2xl border border-orange-200 bg-orange-50/50 p-4 sm:p-5">
                <div className="mb-4">
                  <h3 className="text-base font-black text-gray-900">Justificatifs obligatoires (4 images)</h3>
                  <p className="mt-1 text-xs font-semibold leading-5 text-gray-600">
                    La demande ne peut pas être envoyée tant que les quatre éléments ne sont pas complets et lisibles.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {verificationRequirements.map((requirement, index) => {
                    const preview = verificationPreviews[requirement.key];
                    return (
                      <div key={requirement.key} className={`overflow-hidden rounded-2xl border bg-white ${preview ? 'border-emerald-200' : 'border-orange-200'}`}>
                        {preview ? (
                          <div className="relative">
                            <img src={preview} alt={requirement.label} className="h-36 w-full object-cover" />
                            <button type="button" onClick={() => removeVerificationFile(requirement.key)} className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-red-600 text-white shadow"><XMarkIcon className="h-[15px] w-[15px]" /></button>
                            <span className="absolute bottom-2 left-2 rounded-full bg-emerald-600 px-2 py-1 text-[10px] font-black text-white">Ajoutée</span>
                          </div>
                        ) : (
                          <label className="flex h-36 cursor-pointer flex-col items-center justify-center px-4 text-center hover:bg-orange-50">
                            <ArrowUpTrayIcon className="mb-2 text-[#e85d00] h-6 w-6" />
                            <span className="text-xs font-black text-gray-800">Ajouter l’image {index + 1}/4</span>
                            <input type="file" accept="image/*" onChange={(event) => handleVerificationFileChange(requirement.key, event)} className="hidden" />
                          </label>
                        )}
                        <div className="p-3">
                          <p className="text-sm font-black text-gray-900">{requirement.label} <span className="text-red-500">*</span></p>
                          <p className="mt-1 text-[11px] font-semibold text-gray-500">{requirement.hint}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <PawaPayButton
                amount={requiredAmount}
                purpose="SHOP_CONVERSION_FUNDING"
                returnPath="/shop-conversion-request"
                label={loading ? 'Enregistrement du dossier…' : 'Envoyer et payer avec PawaPay'}
                onBeforeStart={prepareShopConversionPayment}
              />

              <p className="text-center text-xs font-semibold leading-5 text-gray-500">
                Le dossier sera transmis à l’administration uniquement après confirmation du paiement PawaPay.
              </p>
            </div>
          </form>
        ) : (
          <div className="rounded-2xl border border-amber-100 bg-amber-50 p-6 shadow-sm">
            <div className="flex items-start gap-3">
              <ClockIcon className="mt-0.5 flex-shrink-0 text-amber-600 h-5 w-5" />
              <div>
                <h3 className="mb-1 font-black text-amber-900">Demande en attente</h3>
                <p className="text-sm font-semibold leading-6 text-amber-700">
                  Vous avez déjà une demande en attente de traitement. Veuillez attendre la réponse
                  avant de soumettre une nouvelle demande.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
