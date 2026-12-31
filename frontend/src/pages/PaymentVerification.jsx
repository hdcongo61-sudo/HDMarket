import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowPathIcon, ArrowTopRightOnSquareIcon, CheckCircleIcon, ClockIcon, CreditCardIcon, ExclamationTriangleIcon, MagnifyingGlassIcon, ShieldCheckIcon, UserMinusIcon, UserPlusIcon, XCircleIcon } from '@heroicons/react/24/outline';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import AuthContext from '../context/AuthContext';
import { formatRecordedMoney as formatCurrency, formatMoneyTotals, sumRecordedPayments } from '../utils/moneyTotals';
import { useCountry } from '../context/CountryContext';
import { appAlert, appConfirm } from '../utils/appDialog';
import {
  getPaymentPeriodStart,
  sortPaymentsByRecency
} from '../utils/paymentVerificationFilters';
import { AdminOpsShell, AdminOpsMetrics, AdminOpsTabs, AdminOpsButton, AdminOpsRefresh, AdminOpsPriority } from '../components/admin/AdminOperationsSurface';

const PAGE_SIZE = 15;

const PAYMENT_STATUS_OPTIONS = [
  { value: 'waiting', label: 'À vérifier', icon: ClockIcon },
  { value: 'verified', label: 'Validés', icon: CheckCircleIcon },
  { value: 'rejected', label: 'Rejetés', icon: XCircleIcon }
];

const PANEL_OPTIONS = [
  { value: 'payments', label: 'Paiements', icon: CreditCardIcon },
  { value: 'verifiers', label: 'Vérificateurs', icon: ShieldCheckIcon }
];

const OPERATOR_FILTER_OPTIONS = [
  { value: 'all', label: 'Tous les opérateurs' },
  { value: 'MTN_MONEY', label: 'MTN MoMo' },
  { value: 'AIRTEL_MONEY', label: 'Airtel Money' },
  { value: 'ORANGE_MONEY', label: 'Orange Money' },
  { value: 'OTHER', label: 'Autre opérateur' }
];

const METHOD_FILTER_OPTIONS = [
  { value: 'all', label: 'Tous les moyens' },
  { value: 'mobile_money', label: 'Mobile Money manuel' },
  { value: 'pawapay', label: 'PawaPay' },
  { value: 'promo', label: 'Code promotionnel' }
];

const PERIOD_FILTER_OPTIONS = [
  { value: 'all', label: 'Toute la période' },
  { value: 'today', label: "Aujourd’hui" },
  { value: '7d', label: '7 derniers jours' },
  { value: '30d', label: '30 derniers jours' }
];

const SORT_FILTER_OPTIONS = [
  { value: 'newest', label: 'Plus récents' },
  { value: 'oldest', label: 'Plus anciens' }
];

const paymentStatusLabels = {
  waiting: 'À vérifier',
  verified: 'Validé',
  rejected: 'Rejeté'
};

const paymentStatusStyles = {
  waiting: 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300',
  verified: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300',
  rejected: 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300'
};

const operatorStyles = {
  MTN: 'bg-yellow-50 text-yellow-800 dark:bg-yellow-950/30 dark:text-yellow-300',
  MTN_MONEY: 'bg-yellow-50 text-yellow-800 dark:bg-yellow-950/30 dark:text-yellow-300',
  Airtel: 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300',
  AIRTEL_MONEY: 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300',
  Orange: 'bg-gray-100 text-orange-700 dark:bg-orange-950/30 dark:text-orange-300',
  ORANGE_MONEY: 'bg-gray-100 text-orange-700 dark:bg-orange-950/30 dark:text-orange-300',
  Moov: 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200',
  OTHER: 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200',
  Other: 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200'
};

const operatorLabels = {
  MTN: 'MTN MoMo',
  MTN_MONEY: 'MTN MoMo',
  Airtel: 'Airtel Money',
  AIRTEL_MONEY: 'Airtel Money',
  Orange: 'Orange Money',
  ORANGE_MONEY: 'Orange Money',
  Moov: 'Moov Money',
  OTHER: 'Autre',
  Other: 'Autre'
};

const formatDateTime = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const getProductImage = (product) => {
  const firstImage = Array.isArray(product?.images) ? product.images[0] : null;
  if (!firstImage) return '';
  if (typeof firstImage === 'string') return firstImage;
  return firstImage.url || firstImage.secureUrl || '';
};

const getProductLink = (product) => {
  if (!product) return '';
  if (product.slug) return `/product/${product.slug}`;
  if (product._id) return `/products/${product._id}`;
  return '';
};

function PaymentSkeleton() {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
      <div className="flex gap-4">
        <div className="h-24 w-24 shrink-0 animate-pulse rounded-2xl bg-neutral-100 dark:bg-neutral-900" />
        <div className="flex-1 space-y-3">
          <div className="h-4 w-2/3 animate-pulse rounded bg-neutral-100 dark:bg-neutral-900" />
          <div className="h-3 w-full animate-pulse rounded bg-neutral-100 dark:bg-neutral-900" />
          <div className="h-3 w-4/5 animate-pulse rounded bg-neutral-100 dark:bg-neutral-900" />
        </div>
      </div>
    </div>
  );
}

function UserIdentity({ user }) {
  const initials = String(user?.name || user?.email || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-neutral-100 text-xs font-bold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-200">
        {initials || 'U'}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-bold text-neutral-950 dark:text-white">{user?.name || 'Utilisateur'}</p>
        <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">
          {[user?.email, user?.phone].filter(Boolean).join(' · ') || 'Coordonnées non définies'}
        </p>
      </div>
    </div>
  );
}

export default function PaymentVerification({ initialPanel = 'payments' }) {
  const { user } = useContext(AuthContext);
  const { country } = useCountry();
  const scope = JSON.stringify([user?._id || user?.id,user?.role,user?.canVerifyPayments,user?.permissions,country?._id || country?.id]);
  return <PaymentVerificationWorkspace initialPanel={initialPanel} key={scope} />;
}
function PaymentVerificationWorkspace({ initialPanel }) {
  const { country } = useCountry();
  const countryId = String(country?.id || country?._id || '');
  const { user } = useContext(AuthContext);
  const [searchParams, setSearchParams] = useSearchParams();
  const canOpenPawaPayCenter = user?.role === 'admin' || user?.role === 'founder';
  const canManageVerifiers = user?.role === 'admin' || user?.role === 'founder';

  const requestedPanel = searchParams.get('panel') || initialPanel;
  const targetPaymentId = /^[a-f0-9]{24}$/i.test(searchParams.get('paymentId')||'') ? searchParams.get('paymentId') : '';
  const openedTarget=useRef('');
  const [activePanel, setActivePanel] = useState(
    requestedPanel === 'verifiers' && canManageVerifiers ? 'verifiers' : 'payments'
  );
  const [paymentStatus, setPaymentStatus] = useState(searchParams.get('status') || 'waiting');
  const [payments, setPayments] = useState([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [paymentsError, setPaymentsError] = useState('');
  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') || '');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(searchParams.get('search') || '');
  const [operatorFilter, setOperatorFilter] = useState(searchParams.get('operator') || 'all');
  const [methodFilter, setMethodFilter] = useState(searchParams.get('method') || 'all');
  const [periodFilter, setPeriodFilter] = useState(searchParams.get('period') || 'all');
  const [sortOrder, setSortOrder] = useState(searchParams.get('sort') || 'newest');
  const [paymentAction, setPaymentAction] = useState({ id: '', type: '' });
  const [paymentPage, setPaymentPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loadedKey, setLoadedKey] = useState('');
  const [openPayment, setOpenPayment] = useState('');
  const paymentLock = useRef(false);
  const verifierLock = useRef(false);
  const mounted = useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);

  const [verifiers, setVerifiers] = useState([]);
  const [loadingVerifiers, setLoadingVerifiers] = useState(false);
  const [verifiersError, setVerifiersError] = useState('');
  const [verifiersLoaded, setVerifiersLoaded] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [foundUsers, setFoundUsers] = useState([]);
  const [verifierActionId, setVerifierActionId] = useState('');

  useEffect(() => {
    const nextPanel = searchParams.get('panel') || initialPanel;
    setActivePanel(nextPanel === 'verifiers' && canManageVerifiers ? 'verifiers' : 'payments');
  }, [canManageVerifiers, initialPanel, searchParams]);

  const syncUrl = useCallback(
    (patch = {}) => {
      const next = new URLSearchParams(searchParams);
      Object.entries(patch).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '') next.delete(key);
        else next.set(key, String(value));
      });
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const changePanel = (panel) => {
    if (panel === 'verifiers' && !canManageVerifiers) return;
    setActivePanel(panel);
    syncUrl({ panel });
  };

  const changePaymentStatus = (status) => {
    setPaymentStatus(status);
    syncUrl({ status: status === 'waiting' ? '' : status, paymentId:'' });
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const paymentRequest = useRef(0);
  const paymentAbort = useRef(null);
  const paymentKey = JSON.stringify([countryId,paymentStatus,debouncedSearchQuery,operatorFilter,methodFilter,periodFilter,sortOrder,targetPaymentId]);
  const currentPaymentList = loadedKey === paymentKey && debouncedSearchQuery === searchQuery.trim();
  useEffect(()=>{setPaymentPage(1);setOpenPayment('');openedTarget.current=''},[paymentKey,searchQuery]);
  useEffect(()=>()=>{paymentAbort.current?.abort();paymentRequest.current++},[]);

  const loadPayments = useCallback(async ({ silent = false } = {}) => {
    paymentAbort.current?.abort();
    const controller = new AbortController(); paymentAbort.current=controller;
    const request = ++paymentRequest.current;
    setLoadingPayments(true);
    setPaymentsError('');
    try {
      const params = new URLSearchParams();
      params.set('status', paymentStatus || 'waiting');
      if (debouncedSearchQuery) params.set('search', debouncedSearchQuery);
      if (operatorFilter !== 'all') params.set('operator', operatorFilter);
      if (methodFilter !== 'all') params.set('paymentMethod', methodFilter);
      const startDate = getPaymentPeriodStart(periodFilter);
      if (startDate) params.set('startDate', startDate);
      params.set('sort', sortOrder === 'oldest' ? 'oldest' : 'newest');

      if(targetPaymentId){for(const key of ['status','search','operator','paymentMethod','startDate'])params.delete(key);params.set('paymentId',targetPaymentId);}
      const { data } = await api.get(`/payments/admin?${params.toString()}`, {
        signal:controller.signal, skipCache: true,
        headers: countryId ? { 'x-country-id': countryId } : {}
      });
      if (request === paymentRequest.current && mounted.current) {
        if (!Array.isArray(data)) throw new Error('Réponse paiement indisponible.');
        setPayments(sortPaymentsByRecency(data, sortOrder));setLoadedKey(paymentKey);
        if(targetPaymentId&&openedTarget.current!==targetPaymentId&&data.some(item=>String(item._id)===targetPaymentId)){openedTarget.current=targetPaymentId;setOpenPayment(targetPaymentId);}
      }
    } catch (error) {
      if (request !== paymentRequest.current || controller.signal.aborted || !mounted.current) return;
      console.error('Load payments error:', error);
      setPaymentsError(error?.response?.data?.message || 'Impossible de charger les paiements.');
      if (!silent) setPayments([]);
    } finally {
      if (request === paymentRequest.current && mounted.current) setLoadingPayments(false);
    }
  }, [countryId, debouncedSearchQuery, methodFilter, operatorFilter, paymentStatus, periodFilter, sortOrder, paymentKey,targetPaymentId]);

  const changeFilter = (key, value, setter, defaultValue = 'all') => {
    setter(value);
    syncUrl({ [key]: value === defaultValue ? '' : value,paymentId:'' });
  };

  const resetPaymentFilters = () => {
    setOperatorFilter('all');
    setMethodFilter('all');
    setPeriodFilter('all');
    setSortOrder('newest');
    syncUrl({ operator: '', method: '', period: '', sort: '',paymentId:'' });
  };

  const loadVerifiers = useCallback(async () => {
    if (!canManageVerifiers) return;
    setLoadingVerifiers(true);setVerifiersError('');
    try {
      const { data } = await api.get('/admin/payment-verifiers', {skipCache:true,headers:{'x-skip-cache':'1'}});
      if(!Array.isArray(data?.verifiers))throw new Error('Réponse indisponible.');
      if(mounted.current){setVerifiers(data.verifiers);setVerifiersLoaded(true);}
    } catch (error) {
      if(mounted.current)setVerifiersError(error?.response?.data?.message||'Impossible de charger les vérificateurs.');
    } finally {
      if(mounted.current)setLoadingVerifiers(false);
    }
  }, [canManageVerifiers]);

  useEffect(() => {
    if(activePanel === 'payments') loadPayments();
    else {paymentAbort.current?.abort();paymentRequest.current++;setLoadingPayments(false);}
  }, [activePanel,loadPayments]);

  useEffect(() => {
    if (activePanel === 'verifiers' && canManageVerifiers) loadVerifiers();
  }, [activePanel,canManageVerifiers,loadVerifiers]);

  useEffect(() => {
    const handlePaymentStatusChange = () => {if(activePanel==='payments')loadPayments({ silent: true });};
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && activePanel==='payments') loadPayments({ silent: true });
    };

    window.addEventListener('paymentStatusChanged', handlePaymentStatusChange);
    window.addEventListener('focus', handlePaymentStatusChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('paymentStatusChanged', handlePaymentStatusChange);
      window.removeEventListener('focus', handlePaymentStatusChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [activePanel,loadPayments]);

  const visiblePanelOptions = useMemo(
    () => PANEL_OPTIONS.filter((option) => option.value !== 'verifiers' || canManageVerifiers),
    [canManageVerifiers]
  );

  const displayedPaymentAmount = useMemo(
    () => sumRecordedPayments(payments),
    [payments]
  );

  const visiblePayments = currentPaymentList ? payments : [];
  const pageCount = Math.max(1, Math.ceil(visiblePayments.length / PAGE_SIZE));
  const visiblePage = Math.min(paymentPage,pageCount);
  const pagePayments = visiblePayments.slice((visiblePage-1)*PAGE_SIZE,visiblePage*PAGE_SIZE);
  const paymentMetrics = [
    {label:'Paiements filtrés',value:currentPaymentList&&!paymentsError?payments.length:'—',detail:targetPaymentId?'Justificatif lié':paymentStatusLabels[paymentStatus]||'File affichée'},
    {label:'Montant filtré',value:currentPaymentList&&!paymentsError?formatMoneyTotals(displayedPaymentAmount):'—',detail:'Devises enregistrées'},
    {label:'Vérificateurs',value:canManageVerifiers&&verifiersLoaded&&!verifiersError?verifiers.length:'—',detail:canManageVerifiers?'Accès autorisés':'Accès admin'},
    {label:'Mode de traitement',value:(targetPaymentId?payments.some(payment=>payment.status==='waiting'):paymentStatus==='waiting')?'Manuel':'Historique',detail:(targetPaymentId?payments.some(payment=>payment.status==='waiting'):paymentStatus==='waiting')?'Décision requise':'Consultation'}
  ];
  const handlePaymentAction = async (paymentId,paymentKind,action) => {
    if(paymentLock.current||!currentPaymentList||paymentsError||loadingPayments||!payments.some(item=>item._id===paymentId&&item.status==='waiting'))return;
    paymentLock.current=true;
    setPaymentAction({id:paymentId,type:action});
    const reconciliation=paymentKind==='LISTING_FEE_RECONCILIATION';
    const message=action==='verify'?(reconciliation?'Valider ce complément et publier le nouveau prix ?':'Voulez-vous vérifier ce paiement ? Le produit sera approuvé.'):
      (reconciliation?'Rejeter ce complément ? L’ancien prix restera visible.':'Voulez-vous rejeter ce paiement ? Le produit sera rejeté.');
    try{
      if(!(await appConfirm(message)))return;
      await api.put(`/payments/admin/${paymentId}/${action}`, {});
      if(!mounted.current)return;
      await appAlert(action==='verify'?'Paiement vérifié avec succès.':'Paiement rejeté.');
      window.dispatchEvent(new CustomEvent('paymentStatusChanged',{detail:{paymentId,status:action==='verify'?'verified':'rejected'}}));
    }catch(error){
      if(!mounted.current)return;
      await appAlert(error?.response?.data?.message||'Résultat incertain. Actualisez le statut avant de réessayer.');
      await loadPayments({silent:true});
    }finally{paymentLock.current=false;if(mounted.current)setPaymentAction({id:'',type:''})}
  };
  const handleVerify=(id,kind)=>handlePaymentAction(id,kind,'verify');
  const handleReject=(id,kind)=>handlePaymentAction(id,kind,'reject');

  const handleSearchUsers = async () => {
    if (!userSearchQuery.trim()) return;
    setSearchingUsers(true);
    try {
      const { data } = await api.get(`/admin/users?search=${encodeURIComponent(userSearchQuery.trim())}&limit=10`);
      const users = Array.isArray(data) ? data.filter((item) => !['admin', 'founder'].includes(item.role) && !item.canVerifyPayments && !verifiers.some(v=>String(v.id||v._id)===String(item.id||item._id))) : [];
      setFoundUsers(users);
    } catch (error) {
      console.error('MagnifyingGlassIcon users error:', error);
      setFoundUsers([]);
    } finally {
      setSearchingUsers(false);
    }
  };

  const handleToggleVerifier = async (userId, remove = false) => {
    if (verifierLock.current || !canManageVerifiers || !verifiersLoaded || verifiersError || loadingVerifiers) return;
    const current = verifiers.some(v => String(v.id||v._id) === String(userId));
    if(current !== remove) return;
    if (!/^[0-9a-fA-F]{24}$/.test(String(userId || ''))) {
      appAlert('ID utilisateur invalide.');
      return;
    }

    verifierLock.current=true;setVerifierActionId(userId);
    try {
      if(!(await appConfirm(remove?'Retirer le droit de vérifier les paiements ?':'Autoriser cet utilisateur à vérifier les paiements ?')))return;
      const { data } = await api.patch(`/admin/payment-verifiers/${userId}/toggle`);
      appAlert(data?.message || 'Permission mise à jour.');
      await loadVerifiers();
      setFoundUsers([]);
      setUserSearchQuery('');
    } catch (error) {
      console.error('Toggle verifier error:', error);
      appAlert(error.response?.data?.message || 'Erreur lors de la mise à jour.');
    } finally {
      verifierLock.current=false;if(mounted.current)setVerifierActionId('');
    }
  };

  return (
    <AdminOpsShell page="payment-verification" title="Vérification des paiements"
      description="Traitez les justificatifs et les validations manuelles, ou consultez les rapprochements PawaPay."
      actions={<><AdminOpsRefresh onClick={()=>activePanel==='verifiers'?loadVerifiers():loadPayments()} loading={loadingPayments||loadingVerifiers}/>
        {canOpenPawaPayCenter&&<Link to="/admin/pawapay" className="admin-ops-button"><CreditCardIcon className="h-4 w-4"/> Centre PawaPay</Link>}
        <Link to="/admin/seller-payouts" className="admin-ops-button">Versements</Link></>}>
        {activePanel==='payments'&&<AdminOpsMetrics items={paymentMetrics}/>}
        {currentPaymentList&&!paymentsError&&!targetPaymentId&&paymentStatus==='waiting'&&activePanel==='payments'&&payments.length>0&&<AdminOpsPriority title={`${payments.length} paiement(s) à vérifier`} description="Examinez les références et les montants avant votre décision." action="Voir les paiements" onClick={()=>document.getElementById('admin-payment-rows')?.scrollIntoView({behavior:'smooth',block:'start'})}/>}
        {paymentsError && activePanel === 'payments' ? (
          <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300" role="alert">
            <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{paymentsError}</span>
          </div>
        ) : null}

        <AdminOpsTabs items={visiblePanelOptions} value={activePanel} onChange={changePanel} label="Espace paiements"/>
        {activePanel === 'payments' ? (
          <section className="space-y-4">
            <div className="rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                <div className="relative">
                  <MagnifyingGlassIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="text"
                    className="min-h-[46px] w-full rounded-2xl border border-neutral-200 bg-neutral-50 pl-10 pr-4 text-sm font-medium text-neutral-950 outline-none transition focus:border-neutral-400 focus:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:text-white dark:focus:border-neutral-600"
                    placeholder="Rechercher par nom de produit..."
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                  />
                </div>
                <button type="button" className="admin-ops-button" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(v=>!v)}>Filtres</button>
              </div>
              {targetPaymentId&&<button className="min-h-11 text-sm font-semibold text-orange-700" onClick={()=>syncUrl({paymentId:''})}>Retour à la file</button>}
              <AdminOpsTabs items={PAYMENT_STATUS_OPTIONS.map(o=>({...o,count:!targetPaymentId&&o.value===paymentStatus&&currentPaymentList&&!paymentsError?payments.length:null}))} value={paymentStatus} onChange={changePaymentStatus} label="Statut des paiements"/>
              {filtersOpen&&<div className="mt-3 grid grid-cols-2 gap-2 border-t border-neutral-100 pt-3 sm:grid-cols-4 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] dark:border-neutral-800">
                <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-neutral-400">
                  Opérateur
                  <select
                    value={operatorFilter}
                    onChange={(event) => changeFilter('operator', event.target.value, setOperatorFilter)}
                    className="min-h-11 rounded-xl border border-neutral-200 bg-neutral-50 px-3 text-xs font-bold normal-case tracking-normal text-neutral-800 outline-none focus:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-white"
                  >
                    {OPERATOR_FILTER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-neutral-400">
                  Moyen
                  <select
                    value={methodFilter}
                    onChange={(event) => changeFilter('method', event.target.value, setMethodFilter)}
                    className="min-h-11 rounded-xl border border-neutral-200 bg-neutral-50 px-3 text-xs font-bold normal-case tracking-normal text-neutral-800 outline-none focus:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-white"
                  >
                    {METHOD_FILTER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-neutral-400">
                  Période
                  <select
                    value={periodFilter}
                    onChange={(event) => changeFilter('period', event.target.value, setPeriodFilter)}
                    className="min-h-11 rounded-xl border border-neutral-200 bg-neutral-50 px-3 text-xs font-bold normal-case tracking-normal text-neutral-800 outline-none focus:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-white"
                  >
                    {PERIOD_FILTER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-[10px] font-bold uppercase tracking-wide text-neutral-400">
                  Ordre
                  <select
                    value={sortOrder}
                    onChange={(event) => changeFilter('sort', event.target.value, setSortOrder, 'newest')}
                    className="min-h-11 rounded-xl border border-neutral-200 bg-neutral-50 px-3 text-xs font-bold normal-case tracking-normal text-neutral-800 outline-none focus:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-white"
                  >
                    {SORT_FILTER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                {(operatorFilter !== 'all' || methodFilter !== 'all' || periodFilter !== 'all' || sortOrder !== 'newest') ? (
                  <button
                    type="button"
                    onClick={resetPaymentFilters}
                    className="col-span-2 min-h-11 self-end rounded-xl border border-neutral-200 px-3 text-xs font-bold text-neutral-600 hover:bg-neutral-50 sm:col-span-4 lg:col-span-1 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
                  >
                    Réinitialiser
                  </button>
                ) : null}
              </div>}
            </div>

            {(!currentPaymentList || loadingPayments && !payments.length) && !paymentsError ? (
              <div className="grid gap-3">
                {Array.from({ length: 3 }).map((_, index) => (
                  <PaymentSkeleton key={index} />
                ))}
              </div>
            ) : null}

            {currentPaymentList && !loadingPayments && !paymentsError && payments.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-8 text-center shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-neutral-100 text-neutral-500 dark:bg-neutral-900 dark:text-neutral-300">
                  <CreditCardIcon className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-bold text-neutral-950 dark:text-white">Aucun paiement à afficher</p>
                <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  La file {paymentStatusLabels[paymentStatus]?.toLowerCase() || 'sélectionnée'} est vide pour ces filtres.
                </p>
              </div>
            ) : null}

            <div id="admin-payment-rows" className="grid gap-2">
              {pagePayments.map((payment) => {
                const productImage = getProductImage(payment.product);
                const productLink = getProductLink(payment.product);
                const isRowLoading = paymentAction.id === payment._id;
                const locked=Boolean(paymentAction.id)||loadingPayments||!currentPaymentList||Boolean(paymentsError);
                const isVerifyLoading = isRowLoading && paymentAction.type === 'verify';
                const isRejectLoading = isRowLoading && paymentAction.type === 'reject';
                const status = payment.status || paymentStatus;

                return (
                  <article
                    key={payment._id}
                    className="min-w-0 overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950" data-payment-row={payment._id}
                  >
                    <button type="button" className="flex w-full min-h-[64px] touch-target items-start gap-3 p-3 text-left" aria-expanded={openPayment===payment._id} onClick={()=>setOpenPayment(prev=>prev===payment._id?'':payment._id)}>
                      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-800">{productImage?<img src={productImage} alt="" className="h-full w-full object-cover" loading="lazy"/>:<CreditCardIcon className="mx-auto mt-4 h-6 w-6 text-neutral-400"/>}</div>
                      <div className="min-w-0 flex-1"><div className="break-words font-bold text-sm">{payment.product?.title||'Produit supprimé'}</div><p className="break-words text-xs text-neutral-500">{payment.user?.name||'Vendeur'} · {formatDateTime(payment.submittedAt||payment.createdAt)}</p><span className={`mt-1 inline-block rounded-md px-2 py-1 text-xs font-semibold ${paymentStatusStyles[status] || paymentStatusStyles.waiting}`}>{paymentStatusLabels[status]||status}</span></div>
                      <div className="shrink-0 text-right"><p className="max-w-[100px] break-words font-bold text-sm">{formatCurrency(payment.amountPaid??payment.amount,payment.currency)}</p><span className="text-xs font-semibold text-orange-700 dark:text-orange-300">{openPayment===payment._id?'Fermer':'Examiner ›'}</span></div>
                    </button>
                    {openPayment===payment._id&&<div className="grid gap-4 border-t border-neutral-200 p-4 lg:grid-cols-[88px_minmax(0,1fr)_180px] lg:items-start dark:border-neutral-800">
                      <div className="max-w-[88px] aspect-square overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-900">
                        {productImage ? (
                          <img
                            src={productImage}
                            alt={payment.product?.title || 'Produit'}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <div className="grid h-full place-items-center text-neutral-400">
                            <CreditCardIcon className="h-6 w-6" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${paymentStatusStyles[status] || paymentStatusStyles.waiting}`}>
                            {paymentStatusLabels[status] || status}
                          </span>
                          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${operatorStyles[payment.operator] || operatorStyles.Other}`}>
                            {operatorLabels[payment.operator] || payment.operator || 'Opérateur inconnu'}
                          </span>
                          {payment.promoCodeValue ? (
                            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                              Promo {payment.promoCodeValue}
                            </span>
                          ) : null}
                          {payment.paymentKind === 'LISTING_FEE_RECONCILIATION' ? (
                            <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-700 dark:bg-violet-950/30 dark:text-violet-300">
                              Complément changement de prix
                            </span>
                          ) : null}
                        </div>

                        <div className="mt-3 flex items-start gap-2">
                          <h2 className="min-w-0 break-words text-base font-bold text-neutral-950 dark:text-white">
                            {payment.product?.title || 'Produit supprimé'}
                          </h2>
                          {productLink ? (
                            <Link
                              to={productLink}
                              target="_blank"
                              className="grid h-7 w-7 shrink-0 place-items-center rounded-xl text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-950 dark:hover:bg-neutral-900 dark:hover:text-white"
                              title="Voir le produit"
                            >
                              <ArrowTopRightOnSquareIcon className="h-4 w-4" />
                            </Link>
                          ) : null}
                        </div>

                        <div className="mt-3 grid gap-2 text-sm text-neutral-600 dark:text-neutral-300 sm:grid-cols-2">
                          <p>
                            <span className="text-neutral-400">Payeur: </span>
                            <span className="font-semibold text-neutral-900 dark:text-white">{payment.payerName || '-'}</span>
                          </p>
                          <p>
                            <span className="text-neutral-400">Vendeur: </span>
                            <span className="font-semibold text-neutral-900 dark:text-white">{payment.user?.name || '-'}</span>
                          </p>
                          <p>
                            <span className="text-neutral-400">Transaction: </span>
                            <span className="break-all font-mono text-xs font-bold text-neutral-900 dark:text-white">
                              {payment.transactionNumber || payment.transactionId || '-'}
                            </span>
                          </p>
                          <p>
                            <span className="text-neutral-400">Soumis: </span>
                            <span className="font-medium">{formatDateTime(payment.submittedAt || payment.createdAt)}</span>
                          </p>
                        </div>

                        <div className="mt-4 grid gap-2 rounded-2xl border border-neutral-200 bg-neutral-50 p-3 text-sm dark:border-neutral-800 dark:bg-neutral-900/70 sm:grid-cols-3">
                          <p>
                            <span className="block text-[11px] font-bold uppercase text-neutral-400">Payé</span>
                            <span className="font-bold text-neutral-950 dark:text-white">{formatCurrency(payment.amountPaid ?? payment.amount ?? 0, payment.currency)}</span>
                          </p>
                          <p>
                            <span className="block text-[11px] font-bold uppercase text-neutral-400">Commission</span>
                            <span className="font-bold text-neutral-950 dark:text-white">
                              {formatCurrency(payment.commissionDueAmount ?? payment.amount, payment.currency)}
                            </span>
                          </p>
                          <p>
                            <span className="block text-[11px] font-bold uppercase text-neutral-400">Prix produit</span>
                            <span className="font-bold text-neutral-950 dark:text-white">
                              {payment.paymentKind === 'LISTING_FEE_RECONCILIATION'
                                ? `${formatCurrency(payment.oldPrice, payment.currency)} → ${formatCurrency(payment.newPrice, payment.currency)}`
                                : formatCurrency(payment.product?.price, payment.product?.currency || payment.currency)}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex gap-2 lg:flex-col">
                        {status === 'waiting' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleVerify(payment._id, payment.paymentKind)}
                              disabled={locked}
                              className="touch-target inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-60"
                            >
                              {isVerifyLoading ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <CheckCircleIcon className="h-4 w-4" />}
                              Valider
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReject(payment._id, payment.paymentKind)}
                              disabled={locked}
                              className="touch-target inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 text-sm font-bold text-red-700 transition hover:bg-red-100 active:scale-[0.98] disabled:opacity-60 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
                            >
                              {isRejectLoading ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <XCircleIcon className="h-4 w-4" />}
                              Rejeter
                            </button>
                          </>
                        ) : (
                          <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
                            <p className="font-bold text-neutral-800 dark:text-neutral-100">Action clôturée</p>
                            <p className="mt-1">
                              {payment.validatedBy?.name ? `Par ${payment.validatedBy.name}` : 'Historique disponible.'}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>}
                  </article>
                );
              })}
            </div>
            {currentPaymentList&&!paymentsError&&visiblePayments.length>0&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white p-3 text-xs dark:border-neutral-700 dark:bg-neutral-950"><span>Page {visiblePage} sur {pageCount} · {visiblePayments.length} paiements filtrés</span><div className="flex gap-2"><AdminOpsButton disabled={visiblePage<=1} onClick={()=>{setPaymentPage(visiblePage-1);setOpenPayment('')}}>Précédent</AdminOpsButton><AdminOpsButton disabled={visiblePage>=pageCount} onClick={()=>{setPaymentPage(visiblePage+1);setOpenPayment('')}}>Suivant</AdminOpsButton></div></div>}
          </section>
        ) : null}

        {activePanel === 'verifiers' && canManageVerifiers ? (
          <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
            <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
              <div className="flex items-start gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-neutral-100 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-200">
                  <UserPlusIcon className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-neutral-950 dark:text-white">Ajouter un vérificateur</h2>
                  <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                    Cherchez un utilisateur et donnez-lui uniquement le droit de vérifier les paiements.
                  </p>
                </div>
              </div>

              <div className="mt-4 flex gap-2">
                <input
                  type="text"
                  placeholder="Nom, email ou téléphone..."
                  value={userSearchQuery}
                  onChange={(event) => setUserSearchQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') handleSearchUsers();
                  }}
                  className="min-h-[46px] min-w-0 flex-1 rounded-2xl border border-neutral-200 bg-neutral-50 px-4 text-sm font-medium text-neutral-950 outline-none transition focus:border-neutral-400 focus:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleSearchUsers}
                  disabled={searchingUsers || !userSearchQuery.trim()}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-neutral-950 px-4 text-sm font-bold text-white transition hover:bg-black disabled:opacity-60 dark:bg-white dark:text-neutral-950"
                >
                  {searchingUsers ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <MagnifyingGlassIcon className="h-4 w-4" />}
                  <span className="hidden sm:inline">Chercher</span>
                </button>
              </div>

              <div className="mt-4 space-y-2">
                {foundUsers.map((foundUser) => {
                  const id = foundUser._id || foundUser.id;
                  const isBusy = verifierActionId === id;
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-900"
                    >
                      <UserIdentity user={foundUser} />
                      <button
                        type="button"
                        onClick={() => handleToggleVerifier(id,false)}
                        disabled={Boolean(verifierActionId)||!verifiersLoaded||!!verifiersError}
                        className="touch-target inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-neutral-950 px-3 text-xs font-bold text-white transition hover:bg-black disabled:opacity-60 dark:bg-white dark:text-neutral-950"
                      >
                        {isBusy ? <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" /> : <UserPlusIcon className="h-3.5 w-3.5" />}
                        Ajouter
                      </button>
                    </div>
                  );
                })}
                {!searchingUsers && userSearchQuery.trim() && foundUsers.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-neutral-300 p-4 text-sm text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                    Aucun utilisateur trouvé pour cette recherche.
                  </p>
                ) : null}
              </div>
            </div>

            <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-neutral-950 dark:text-white">Vérificateurs actifs</h2>
                  <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                    {verifiersLoaded&&!verifiersError?`${verifiers.length} personne(s) autorisée(s).`:'Nombre indisponible.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadVerifiers}
                  disabled={loadingVerifiers}
                  className="touch-target grid h-11 w-11 place-items-center rounded-xl border border-neutral-200 text-neutral-500 transition hover:bg-neutral-50 disabled:opacity-60 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
                  aria-label="Actualiser les vérificateurs"
                >
                  <ArrowPathIcon className={`h-4 w-4 ${loadingVerifiers ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="mt-4 space-y-2">
                {loadingVerifiers ? (
                  <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
                    Chargement des vérificateurs...
                  </div>
                ) : null}
                {verifiersError&&<p role="alert" className="text-sm text-red-700 dark:text-red-300">{verifiersError}</p>}
                {!loadingVerifiers && verifiersLoaded && !verifiersError && verifiers.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-neutral-300 p-4 dark:border-neutral-800">
                    <div className="flex items-start gap-3 text-sm text-neutral-500 dark:text-neutral-400">
                      <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                      Aucun vérificateur dédié. Les admins et founders gardent leurs accès via leurs rôles.
                    </div>
                  </div>
                ) : null}
                {!loadingVerifiers && verifiers.map((verifier) => {
                  const isBusy = verifierActionId === verifier.id;
                  return (
                    <div
                      key={verifier.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-900"
                    >
                      <UserIdentity user={verifier} />
                      <button
                        type="button"
                        onClick={() => handleToggleVerifier(verifier.id,true)}
                        disabled={Boolean(verifierActionId)||!!verifiersError}
                        className="touch-target inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:opacity-60 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
                      >
                        {isBusy ? <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" /> : <UserMinusIcon className="h-3.5 w-3.5" />}
                        Retirer
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        ) : null}
    </AdminOpsShell>
  );
}
