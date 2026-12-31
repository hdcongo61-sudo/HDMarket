import React, { useEffect, useMemo, useState, useCallback, useContext, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftOnRectangleIcon, ArrowPathIcon, BuildingStorefrontIcon, CalendarIcon, ChartBarIcon, ChatBubbleLeftRightIcon, CheckCircleIcon, ClockIcon, CreditCardIcon, CubeIcon, CurrencyDollarIcon, ExclamationCircleIcon, EyeSlashIcon, GlobeAltIcon, HashtagIcon, HeartIcon, KeyIcon, LockClosedIcon, LockOpenIcon, MagnifyingGlassIcon, MapPinIcon, NoSymbolIcon, PhotoIcon, ShieldExclamationIcon, ShoppingCartIcon, TrophyIcon, TruckIcon, UserIcon, XCircleIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { buildShopPath } from '../utils/links';
import api from '../services/api';
import VerifiedBadge from '../components/VerifiedBadge';
import BaseModal from '../components/modals/BaseModal';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';
import AuthContext from '../context/AuthContext';
import CountryContext from '../context/CountryContext';
import { appConfirm, appPrompt } from '../utils/appDialog';
import { hasAnyPermission } from '../utils/permissions';
import { resolveUserProfileImage } from '../utils/userAvatar';

const localDateInput = value => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

const RESTRICTION_TYPES = [
  { key: 'canLogin', label: 'Connexion au compte', icon: LockClosedIcon, color: 'red', shopOnly: false },
  { key: 'canPublish', label: 'Publication des annonces', icon: CubeIcon, color: 'orange', shopOnly: false },
  { key: 'canComment', label: 'Commentaires', icon: ChatBubbleLeftRightIcon, color: 'orange', shopOnly: false },
  { key: 'canOrder', label: 'Commandes', icon: ShoppingCartIcon, color: 'red', shopOnly: false },
  { key: 'canMessage', label: 'Messages', icon: ChatBubbleLeftRightIcon, color: 'purple', shopOnly: false },
  { key: 'canAddFavorites', label: 'Favoris', icon: HeartIcon, color: 'pink', shopOnly: false },
  { key: 'canUploadImages', label: 'Images', icon: PhotoIcon, color: 'blue', shopOnly: false },
  { key: 'canBeViewed', label: 'Visibilité boutique', icon: EyeSlashIcon, color: 'gray', shopOnly: true }
];

const accountTypeLabels = {
  person: 'Particulier',
  shop: 'Boutique'
};

const roleLabels = {
  user: 'Utilisateur',
  admin: 'Administrateur',
  manager: 'Gestionnaire',
  delivery_agent: 'Livreur',
  founder: 'Fondateur',
  seller: 'Vendeur',
  support: 'Support',
  finance: 'Finance',
  verifier: 'Vérificateur',
  payment_verifier: 'Vérificateur paiement'
};

const KNOWN_ROLE_ORDER = [
  'founder',
  'admin',
  'manager',
  'delivery_agent',
  'seller',
  'support',
  'finance',
  'verifier',
  'payment_verifier',
  'user'
];

const roleBadgeClasses = {
  founder: 'bg-violet-100 text-violet-700',
  admin: 'bg-rose-100 text-rose-700',
  manager: 'bg-blue-100 text-blue-700',
  delivery_agent: 'bg-cyan-100 text-cyan-700',
  seller: 'bg-teal-100 text-teal-700',
  support: 'bg-orange-100 text-orange-700',
  finance: 'bg-emerald-100 text-emerald-700',
  verifier: 'bg-fuchsia-100 text-fuchsia-700',
  payment_verifier: 'bg-indigo-100 text-indigo-700',
  user: 'bg-gray-100 text-gray-700'
};

const formatRoleLabel = (role) => {
  const key = String(role || '').trim().toLowerCase();
  if (!key) return 'Non défini';
  if (roleLabels[key]) return roleLabels[key];
  return key
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

const getRoleBadgeClass = (role) => {
  const key = String(role || '').trim().toLowerCase();
  return roleBadgeClasses[key] || 'bg-gray-100 text-gray-700';
};

const formatNumber = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return '0';
  return parsed.toLocaleString('fr-FR');
};

const formatCurrency = (value) => formatPriceWithStoredSettings(value);

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('fr-FR');
};

const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('fr-FR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const SYSTEM_SETTINGS_AUDIT_PREFIX = 'admin_system_settings_';
const FOUNDER_AUDIT_FILTERS = [
  { value: 'all', label: 'Tout' },
  { value: 'system_settings', label: 'System settings' }
];

const getLocationCoordinates = (shopLocation) => {
  if (!shopLocation || !Array.isArray(shopLocation.coordinates) || shopLocation.coordinates.length !== 2) {
    return null;
  }
  const longitude = Number(shopLocation.coordinates[0]);
  const latitude = Number(shopLocation.coordinates[1]);
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
  return { longitude, latitude };
};

const formatCoordinates = (shopLocation) => {
  const parsed = getLocationCoordinates(shopLocation);
  if (!parsed) return 'Coordonnées indisponibles';
  return `${parsed.latitude.toFixed(6)}, ${parsed.longitude.toFixed(6)}`;
};

const formatLocationSource = (source) => {
  const value = String(source || '').trim().toLowerCase();
  if (!value) return 'Inconnu';
  const labels = {
    current: 'Position active',
    manual: 'Capture manuelle',
    geolocation_api: 'GPS navigateur',
    admin_approved: 'Validation admin',
    admin_rejected: 'Rejet admin'
  };
  return labels[value] || value.replaceAll('_', ' ');
};

const formatEntryCoordinates = (coordinates) => {
  const longitude = Number(coordinates?.longitude);
  const latitude = Number(coordinates?.latitude);
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return 'Coordonnées indisponibles';
  return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
};

const normalizeUserRow = (item = {}) => ({
  ...item,
  id: item.id || item._id || '',
  _id: item._id || item.id || '',
  role: String(item.role || 'user').toLowerCase(),
  isLocked: Boolean(item.isLocked),
  isActive: typeof item.isActive === 'boolean' ? item.isActive : !item.isBlocked,
  lockReason: item.lockReason || '',
  lockedAt: item.lockedAt || null,
  shopLocationNeedsReview: Boolean(item.shopLocationNeedsReview),
  shopLocationVerified: Boolean(item.shopLocationVerified),
  shopLocationTrustScore: Number.isFinite(Number(item.shopLocationTrustScore))
    ? Number(item.shopLocationTrustScore)
    : 0,
  shopLocationReviewStatus: item.shopLocationReviewStatus || 'approved',
  shopLocationReviewFlags: Array.isArray(item.shopLocationReviewFlags)
    ? item.shopLocationReviewFlags
    : [],
  shopLocationUpdatedAt: item.shopLocationUpdatedAt || null,
  shopLocationAccuracy:
    item.shopLocationAccuracy === null || item.shopLocationAccuracy === undefined
      ? null
      : Number(item.shopLocationAccuracy),
  shopLocation:
    item?.shopLocation &&
    Array.isArray(item.shopLocation.coordinates) &&
    item.shopLocation.coordinates.length === 2
      ? item.shopLocation
      : null
});

const USERS_PER_PAGE = 15;
const statusFilterOptions = [
  { value: 'all', label: 'Tous les statuts' },
  { value: 'active', label: 'Actifs' },
  { value: 'inactive', label: 'Désactivés' },
  { value: 'reactivation_pending', label: 'Réactivation demandée' },
  { value: 'blocked', label: 'Suspendus' }
];
const restrictionFilterOptions = [
  { value: 'all', label: 'Toutes restrictions' },
  { value: 'any_active', label: 'Avec restriction(s)' },
  { value: 'none', label: 'Sans restriction' },
  { value: 'canLogin', label: 'Connexion' },
  { value: 'canPublish', label: 'Publication' },
  { value: 'canComment', label: 'Commentaires' },
  { value: 'canOrder', label: 'Commandes' },
  { value: 'canMessage', label: 'Messages' },
  { value: 'canAddFavorites', label: 'Favoris' },
  { value: 'canUploadImages', label: 'Images' },
  { value: 'canBeViewed', label: 'Visibilité' }
];
const conversionFilterOptions = [
  { value: 'all', label: 'Tous' },
  { value: 'pending_conversion', label: 'Demande boutique en attente' }
];

export default function AdminUsers() {
  const { user: authUser } = useContext(AuthContext);
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedCountry = useContext(CountryContext)?.country;
  const countryId=String(selectedCountry?._id||selectedCountry?.id||authUser?.selectedCountryId||'');
  const targetUserId=/^[a-f0-9]{24}$/i.test(searchParams.get('userId')||'')?searchParams.get('userId'):'';
  const openedTarget=useRef('');
  const clearTarget=()=>setSearchParams(prev=>{const next=new URLSearchParams(prev);next.delete('userId');return next},{replace:true});
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [accountTypeFilter, setAccountTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState(() => {
    const requestedStatus = searchParams.get('status');
    return statusFilterOptions.some((option) => option.value === requestedStatus)
      ? requestedStatus
      : 'all';
  });
  const [roleFilter, setRoleFilter] = useState('all');
  const [restrictionFilter, setRestrictionFilter] = useState('all');
  const [conversionFilter, setConversionFilter] = useState('all');
  const [page,setPage]=useState(1);
  const [reviewFilter,setReviewFilter]=useState('all');
  const [recentFilter,setRecentFilter]=useState('all');
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [detailUser,setDetailUser]=useState(null);
  const [pendingUserId, setPendingUserId] = useState('');
  const [verifyingShopId, setVerifyingShopId] = useState('');
  const [togglingChatTemplateUserId, setTogglingChatTemplateUserId] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [securityActionKey, setSecurityActionKey] = useState('');
  const isFounder = authUser?.role === 'founder';
  const isScopedCountryAdmin =
    authUser?.role === 'admin' &&
    Array.isArray(authUser?.adminCountryIds) &&
    authUser.adminCountryIds.length > 0;
  const canEditCountryScope = isFounder;
  const canManageUsers = !isScopedCountryAdmin && hasAnyPermission(authUser, ['manage_users']);
  const canManagePermissions = !isScopedCountryAdmin && hasAnyPermission(authUser, ['manage_permissions']);
  const canViewConversions = hasAnyPermission(authUser, ['manage_sellers']);
  const canOpenConversion = !isScopedCountryAdmin && canViewConversions;
  const canManageSellers = canOpenConversion;
  const canManageOrders = hasAnyPermission(authUser, ['manage_orders']);
  const canAssignRoles = !isScopedCountryAdmin && hasAnyPermission(authUser, ['assign_roles']);
  const canRevokeRoles = !isScopedCountryAdmin && hasAnyPermission(authUser, ['revoke_roles']);
  const canManageDeliveryProfiles = !isScopedCountryAdmin && (hasAnyPermission(authUser,['manage_delivery']) || Boolean(authUser?.canManageDelivery));
  const canResetPasswords = !isScopedCountryAdmin && hasAnyPermission(authUser, ['reset_passwords']);
  const canForceLogout = !isScopedCountryAdmin && hasAnyPermission(authUser, ['force_logout']);
  const canLockAccounts = !isScopedCountryAdmin && hasAnyPermission(authUser, ['lock_accounts']);
  const canViewLogs = hasAnyPermission(authUser, ['view_logs']);
  const directoryScope = JSON.stringify([
    authUser?.id || authUser?._id || '', authUser?.role, authUser?.permissionMode,countryId,
    (Array.isArray(authUser?.adminCountryIds) ? authUser.adminCountryIds : []).map(String).sort(), (Array.isArray(authUser?.permissions) ? authUser.permissions : []).slice().sort()
  ]);

  // Restriction modal state
  const [restrictionModal, setRestrictionModal] = useState({ open: false, user: null });
  const [restrictionLoading, setRestrictionLoading] = useState(false);
  const [restrictionForm, setRestrictionForm] = useState({
    type: '',
    restricted: false,
    startDate: '',
    endDate: '',
    reason: ''
  });

  // Received orders modal state
  const [ordersModal, setOrdersModal] = useState({ open: false, user: null });
  const [receivedOrders, setReceivedOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersTotalPages, setOrdersTotalPages] = useState(0);

  // Audit log modal state
  const [auditModal, setAuditModal] = useState({ open: false, user: null, mode: 'user' });
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(0);
  const [auditFilter, setAuditFilter] = useState('all');

  // Shop conversion request modal state
  const [conversionModal, setConversionModal] = useState({ open: false, user: null, request: null });
  const conversionRequestSequence=useRef(0);
  const [conversionLoading, setConversionLoading] = useState(false);
  const [convertingUserId, setConvertingUserId] = useState('');
  const [locationReviewModal, setLocationReviewModal] = useState({
    open: false,
    user: null,
    decision: 'approve'
  });
  const [locationReviewReason, setLocationReviewReason] = useState('');
  const [locationReviewLoading, setLocationReviewLoading] = useState(false);
  const [locationTimelineModal, setLocationTimelineModal] = useState({
    open: false,
    user: null
  });
  const [locationTimelineEntries, setLocationTimelineEntries] = useState([]);
  const [locationTimelineLoading, setLocationTimelineLoading] = useState(false);

  // Country scope modal state (which countries an 'admin' may manage)
  const [countryScopeModal, setCountryScopeModal] = useState({ open: false, user: null });
  const [countryScopeOptions, setCountryScopeOptions] = useState([]);
  const [countryScopeSelected, setCountryScopeSelected] = useState([]);
  const [countryScopeSaving, setCountryScopeSaving] = useState(false);

  // Country admins only see users of their assigned country(ies).
  const [assignedCountries, setAssignedCountries] = useState([]);
  useEffect(() => {
    if (!isScopedCountryAdmin) return;
    let active = true;
    api
      .get('/admin/countries')
      .then(({ data }) => {
        if (!active) return;
        const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
        setAssignedCountries(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isScopedCountryAdmin]);
  const assignedCountryLabel = assignedCountries
    .map((country) => country?.name || country?.code || '')
    .filter(Boolean)
    .join(', ');

  useEffect(() => {
    const requestedStatus = searchParams.get('status');
    if (statusFilterOptions.some((option) => option.value === requestedStatus)) {
      setStatusFilter(requestedStatus);
      setPage(1);
    }
  }, [searchParams]);

  const directoryQuery=useQuery({
    queryKey:['admin','users-directory',directoryScope,targetUserId,page,searchTerm,accountTypeFilter,statusFilter,roleFilter,restrictionFilter,conversionFilter,reviewFilter,recentFilter],
    queryFn:async({signal})=>{
      const params=targetUserId ? {paginated:true,page:1,limit:USERS_PER_PAGE,userId:targetUserId,status:'all'} : {paginated:true,page,limit:USERS_PER_PAGE,search:searchTerm||undefined,accountType:accountTypeFilter,status:statusFilter,role:roleFilter,restriction:restrictionFilter,conversion:conversionFilter,review:reviewFilter,recent:recentFilter};
      if(countryId)params.countryId=countryId;
      const {data}=await api.get('/admin/users',{signal,skipCache:true,params});
      if(!Array.isArray(data?.items)||!data?.pagination||!data?.summary)throw new Error('Le répertoire paginé est indisponible. Actualisez la page.');
      return data;
    },
    enabled:Boolean(authUser?.id||authUser?._id),staleTime:30_000,gcTime:2*60_000,refetchOnWindowFocus:true
  });
  const users=useMemo(()=>(directoryQuery.data?.items||[]).map(normalizeUserRow),[directoryQuery.data]);
  const conversionRequests=directoryQuery.data?.conversionRequests||[];
  const loading=directoryQuery.isFetching;
  const initialLoading=directoryQuery.isPending;
  const error=directoryQuery.error?.response?.data?.message||directoryQuery.error?.message||'';
  const stats=directoryQuery.data?.summary||{};
  const filteredTotal=directoryQuery.data?.pagination.total;
  const totalPages=directoryQuery.data?.pagination.pages||1;
  const actualPage=directoryQuery.data?.pagination.page||page;
  const rangeStart=filteredTotal?(actualPage-1)*USERS_PER_PAGE+1:0;
  const rangeEnd=filteredTotal?Math.min(actualPage*USERS_PER_PAGE,filteredTotal):0;
  const roleFilterOptions=useMemo(()=>[
    {value:'all',label:'Tous les rôles'},
    ...KNOWN_ROLE_ORDER.filter(role=>roleFilter===role||stats.roleBuckets?.[role]>0).map(role=>({value:role,label:formatRoleLabel(role)}))
  ],[stats.roleBuckets,roleFilter]);
  useEffect(()=>{setPage(1);},[accountTypeFilter,statusFilter,roleFilter,restrictionFilter,conversionFilter,reviewFilter,recentFilter,searchTerm]);
  useEffect(()=>{
    if(directoryQuery.data?.pagination.page&&directoryQuery.data.pagination.page!==page)setPage(directoryQuery.data.pagination.page);
  },[directoryQuery.data,page]);
  useEffect(()=>{
    if(refreshKey)queryClient.invalidateQueries({queryKey:['admin','users-directory',directoryScope]});
  },[refreshKey,directoryScope,queryClient]);
  useEffect(()=>{
    setDetailUser(null);
    setConversionModal({open:false,user:null,request:null});
    conversionRequestSequence.current++;
    return ()=>{conversionRequestSequence.current++;};
  },[directoryScope]);
  useEffect(()=>{openedTarget.current='';setDetailUser(null)},[targetUserId,directoryScope]);
  useEffect(()=>{if(targetUserId&&openedTarget.current!==targetUserId&&users.some(user=>user.id===targetUserId)){openedTarget.current=targetUserId;setDetailUser(targetUserId);}},[targetUserId,users,directoryScope]);
  const closeUserDetail=()=>{setDetailUser(null);if(targetUserId)clearTarget()};
  useEffect(()=>{
    if(!actionSuccess)return;
    const timer=setTimeout(()=>setActionSuccess(''),5000);
    return ()=>clearTimeout(timer);
  },[actionSuccess]);
  useEffect(()=>{
    const handler=setTimeout(()=>setSearchTerm(searchInput.trim()),350);
    return ()=>clearTimeout(handler);
  },[searchInput]);
  const handleSearchSubmit=e=>{e.preventDefault();setSearchTerm(searchInput.trim());};
  const handleClearSearch=()=>{setSearchInput('');setSearchTerm('');};
  const upsertUser=useCallback(()=>{setRefreshKey(k=>k+1);},[]);
  const handleBlock = async (user) => {
    const defaultReason = user.blockedReason || '';
    const reason = await appPrompt(
      'Raison de la suspension (facultatif, visible uniquement par les administrateurs) :',
      defaultReason
    );
    if (reason === null) return;
    setActionError('');
    setPendingUserId(user.id);
    try {
      const { data } = await api.patch(`/admin/users/${user.id}/block`, { reason: reason || '' });
      upsertUser(data);
    } catch (e) {
      setActionError(
        e.response?.data?.message ||
          e.message ||
          'Impossible de suspendre cet utilisateur pour le moment.'
      );
    } finally {
      setPendingUserId('');
    }
  };

  const handleUnblock = async (user) => {
    setActionError('');
    setPendingUserId(user.id);
    try {
      const { data } = await api.patch(`/admin/users/${user.id}/unblock`);
      upsertUser(data);
    } catch (e) {
      setActionError(
        e.response?.data?.message ||
          e.message ||
          'Impossible de rétablir cet utilisateur pour le moment.'
      );
    } finally {
      setPendingUserId('');
    }
  };

  const handleReactivationReview = async (user, decision) => {
    const approving = decision === 'approve';
    let note = '';
    if (approving) {
      const confirmed = await appConfirm(
        `Réactiver le compte de ${user.name || user.email} et restaurer ses annonces ?`
      );
      if (!confirmed) return;
    } else {
      const response = await appPrompt(
        'Motif du refus (facultatif, conservé dans l’historique) :',
        ''
      );
      if (response === null) return;
      note = response;
    }

    setActionError('');
    setActionSuccess('');
    setPendingUserId(user.id);
    try {
      const { data } = await api.patch(`/admin/users/${user.id}/reactivation-request`, {
        decision,
        note
      });
      upsertUser(data.user);
      setActionSuccess(data?.message || (approving ? 'Compte réactivé.' : 'Demande refusée.'));
    } catch (requestError) {
      setActionError(
        requestError?.response?.data?.message ||
          'Impossible de traiter cette demande de réactivation.'
      );
    } finally {
      setPendingUserId('');
    }
  };

  const openConversionModal=async(user)=>{
    if(!canOpenConversion){setActionError("Les demandes boutique sont en consultation limitée pour ce compte.");return;}
    const request=getUserConversionRequest(user.id);
    if(!request?._id)return;
    const sequence=++conversionRequestSequence.current;
    setActionError('');setDetailUser(null);setConversionModal({open:true,user,request});setConversionLoading(true);
    try{
      const {data}=await api.get(`/admin/shop-conversion-requests/${request._id}`);
      if(sequence!==conversionRequestSequence.current)return;
      if(data?.status!=='pending'||String(data?.user?._id||data?.user||'')!==String(user.id))throw new Error("Cette demande n'est plus en attente.");
      setConversionModal({open:true,user,request:{...data,loaded:true}});
    }catch(e){
      if(sequence!==conversionRequestSequence.current)return;
      setActionError(e.response?.data?.message||e.message||'Impossible de charger la demande.');
      setConversionModal({open:false,user:null,request:null});setRefreshKey(k=>k+1);
    }finally{if(sequence===conversionRequestSequence.current)setConversionLoading(false);}
  };
  const closeConversionModal=()=>{
    conversionRequestSequence.current++;
    setConversionModal({open:false,user:null,request:null});setConversionLoading(false);
    if(searchParams.has('shopConversionRequestId'))setSearchParams(current=>{const next=new URLSearchParams(current);next.delete('shopConversionRequestId');return next;},{replace:true});
  };
  // Notifications link directly to a conversion request, even if the seller is
  // not on the currently visible page.
  const linkedConversionId=searchParams.get('shopConversionRequestId');
  useEffect(()=>{
    if(!linkedConversionId||!/^[a-f0-9]{24}$/i.test(linkedConversionId))return;
    if(!canOpenConversion){setActionError('Ce compte ne peut pas ouvrir la fiche de conversion.');return;}
    const controller=new AbortController();
    const sequence=++conversionRequestSequence.current;
    setConversionLoading(true);
    api.get(`/admin/shop-conversion-requests/${linkedConversionId}`,{signal:controller.signal})
      .then(({data})=>{
        if(sequence!==conversionRequestSequence.current)return;
        if(!data?.user?._id||data.status!=='pending')throw new Error("Cette demande n'est plus en attente.");
        setConversionModal({open:true,user:normalizeUserRow(data.user),request:{...data,loaded:true}});
      }).catch(error=>{
        if(sequence===conversionRequestSequence.current&&error.name!=='CanceledError')setActionError(error.response?.data?.message||error.message||'Impossible de charger la demande.');
      }).finally(()=>{if(sequence===conversionRequestSequence.current)setConversionLoading(false);});
    return ()=>{controller.abort();conversionRequestSequence.current++;};
  },[linkedConversionId,canOpenConversion,directoryScope]);

  const handleApproveConversion = async (requestId) => {
    if (!canManageSellers || !conversionModal.request?.loaded || conversionModal.request.status !== 'pending') {
      setActionError("La demande doit être chargée et en attente de traitement.");
      return;
    }
    setConversionLoading(true);
    setActionError('');
    try {
      await api.patch(`/admin/shop-conversion-requests/${requestId}/approve`);
      closeConversionModal();
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setActionError(
        e.response?.data?.message ||
          e.message ||
          'Impossible d\'approuver la demande pour le moment.'
      );
    } finally {
      setConversionLoading(false);
    }
  };

  const handleRejectConversion = async (requestId) => {
    if (!canManageSellers) {
      setActionError("Vous n'avez pas la permission de gérer les boutiques.");
      return;
    }
    const reason = await appPrompt('Raison du rejet (facultatif) :', '');
    if (reason === null) return;
    setConversionLoading(true);
    setActionError('');
    try {
      await api.patch(`/admin/shop-conversion-requests/${requestId}/reject`, {
        rejectionReason: reason || ''
      });
      closeConversionModal();
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setActionError(
        e.response?.data?.message ||
          e.message ||
          'Impossible de rejeter la demande pour le moment.'
      );
    } finally {
      setConversionLoading(false);
    }
  };

  const handleConvertToShop = async (user) => {
    if (!canManageSellers) {
      setActionError("Vous n'avez pas la permission de gérer les boutiques.");
      return;
    }
    const shopName = await appPrompt('Nom de la boutique :', user.shopName || '');
    if (shopName === null) return;
    if (!shopName.trim()) {
      setActionError('Le nom de la boutique est requis.');
      return;
    }
    const shopAddress = await appPrompt('Adresse de la boutique :', user.shopAddress || '');
    if (shopAddress === null) return;
    if (!shopAddress.trim()) {
      setActionError("L'adresse de la boutique est requise.");
      return;
    }
    setConvertingUserId(user.id);
    setActionError('');
    try {
      const { data } = await api.patch(`/admin/users/${user.id}/account-type`, {
        accountType: 'shop',
        shopName: shopName.trim(),
        shopAddress: shopAddress.trim(),
        reason: `Conversion manuelle en boutique par l'administrateur`
      });
      upsertUser(data);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setActionError(
        e.response?.data?.message ||
          e.message ||
          'Impossible de convertir le compte en boutique pour le moment.'
      );
    } finally {
      setConvertingUserId('');
    }
  };

  const handleConvertToParticulier = async (user) => {
    if (!canManageSellers) {
      setActionError("Vous n'avez pas la permission de gérer les boutiques.");
      return;
    }
    const confirmed = await appConfirm(
      `Êtes-vous sûr de vouloir reconvertir "${user.name}" (${user.shopName || 'Boutique'}) en compte particulier ?\n\nLes informations de boutique seront conservées pour une reconversion ultérieure.`
    );
    if (!confirmed) return;
    setConvertingUserId(user.id);
    setActionError('');
    try {
      const { data } = await api.patch(`/admin/users/${user.id}/account-type`, {
        accountType: 'person',
        reason: `Reconversion en particulier par l'administrateur`
      });
      upsertUser(data);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setActionError(
        e.response?.data?.message ||
          e.message ||
          'Impossible de reconvertir le compte en particulier pour le moment.'
      );
    } finally {
      setConvertingUserId('');
    }
  };

  const handlePromoteToDeliveryGuy = async (user) => {
    if (!user?.id) return;
    if (!(canManagePermissions || canAssignRoles || canManageDeliveryProfiles)) {
      setActionError("Vous n'avez pas la permission de gérer les livreurs.");
      return;
    }

    await runSecurityAction({
      key: `promote-delivery:${user.id}`,
      request: () => api.post(`/admin/users/${user.id}/promote-delivery-guy`),
      onSuccess: (response) => {
        const nextUser = response?.data?.user;
        if (nextUser) upsertUser(nextUser);
        setRefreshKey((k) => k + 1);
      }
    });
  };

  const handleUnlinkDeliveryGuy = async (user) => {
    if (!user?.id) return;
    if (!(canManagePermissions || canAssignRoles || canManageDeliveryProfiles)) {
      setActionError("Vous n'avez pas la permission de gérer les livreurs.");
      return;
    }

    await runSecurityAction({
      key: `unlink-delivery:${user.id}`,
      request: () => api.post(`/admin/users/${user.id}/unlink-delivery-guy`),
      onSuccess: (response) => {
        const nextUser = response?.data?.user;
        if (nextUser) upsertUser(nextUser);
        setRefreshKey((k) => k + 1);
      }
    });
  };

  const toggleShopVerification = useCallback(async (id, nextValue) => {
    if (!canManageSellers) {
      setActionError("Vous n'avez pas la permission de gérer les boutiques.");
      return;
    }
    setVerifyingShopId(id);
    setActionError('');
    try {
      const { data } = await api.patch(`/admin/users/${id}/shop-verification`, {
        verified: nextValue
      });
      upsertUser(data);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setActionError(
        e.response?.data?.message ||
          e.message ||
          'Impossible de mettre à jour l’état de vérification de la boutique.'
      );
    } finally {
      setVerifyingShopId('');
    }
  }, [canManageSellers]);

  const openLocationReviewModal = useCallback((user, decision) => {
    if (!canManageSellers) {
      setActionError("Vous n'avez pas la permission de gérer les boutiques.");
      return;
    }
    setActionError('');
    setLocationReviewReason('');
    setLocationReviewModal({
      open: true,
      user,
      decision: decision === 'reject' ? 'reject' : 'approve'
    });
  }, [canManageSellers]);

  const closeLocationReviewModal = useCallback(() => {
    setLocationReviewModal({ open: false, user: null, decision: 'approve' });
    setLocationReviewReason('');
  }, []);

  const submitLocationReview = useCallback(async () => {
    const modalUser = locationReviewModal.user;
    if (!modalUser?.id) return;
    if (!canManageSellers) {
      setActionError("Vous n'avez pas la permission de gérer les boutiques.");
      return;
    }
    const decision = locationReviewModal.decision === 'reject' ? 'reject' : 'approve';
    if (decision === 'reject' && String(locationReviewReason || '').trim().length < 3) {
      setActionError('Veuillez saisir une raison de rejet (minimum 3 caractères).');
      return;
    }

    setLocationReviewLoading(true);
    setActionError('');
    try {
      const { data } = await api.patch(`/admin/users/${modalUser.id}/shop-location-review`, {
        decision,
        reason: String(locationReviewReason || '').trim()
      });
      if (data?.user) {
        upsertUser(data.user);
      }
      setActionSuccess(
        data?.message ||
          (decision === 'approve'
            ? 'Localisation boutique approuvée.'
            : 'Localisation boutique rejetée.')
      );
      closeLocationReviewModal();
    } catch (e) {
      setActionError(
        e.response?.data?.message ||
          e.message ||
          'Impossible de traiter la revue de localisation.'
      );
    } finally {
      setLocationReviewLoading(false);
    }
  }, [
    canManageSellers,
    closeLocationReviewModal,
    locationReviewModal.decision,
    locationReviewModal.user,
    locationReviewReason,
    upsertUser
  ]);

  const openLocationTimelineModal = useCallback(async (user) => {
    if (!user?.id) return;
    if (!canManageSellers) {
      setActionError("Vous n'avez pas la permission de gérer les boutiques.");
      return;
    }
    setLocationTimelineModal({ open: true, user });
    setLocationTimelineLoading(true);
    setActionError('');
    try {
      const { data } = await api.get(`/admin/users/${user.id}/shop-location-timeline`, {
        params: { limit: 80 }
      });
      setLocationTimelineEntries(Array.isArray(data?.entries) ? data.entries : []);
    } catch (e) {
      setActionError(
        e.response?.data?.message ||
          e.message ||
          'Impossible de charger le timeline de localisation.'
      );
      setLocationTimelineEntries([]);
    } finally {
      setLocationTimelineLoading(false);
    }
  }, [canManageSellers]);

  const closeLocationTimelineModal = useCallback(() => {
    setLocationTimelineModal({ open: false, user: null });
    setLocationTimelineEntries([]);
  }, []);

  const handleToggleChatTemplateAccess = async (user) => {
    if (!user?.id) return;
    if (!canManagePermissions) {
      setActionError("Vous n'avez pas la permission de modifier les accès.");
      return;
    }
    if (['admin', 'founder'].includes(user.role)) {
      setActionError("Impossible de modifier les permissions d'un administrateur ou fondateur.");
      return;
    }
    setActionError('');
    setTogglingChatTemplateUserId(user.id);
    try {
      const { data } = await api.patch(`/admin/chat-template-managers/${user.id}/toggle`);
      setRefreshKey(k => k + 1);
    } catch (e) {
      setActionError(
        e.response?.data?.message ||
          e.message ||
          "Impossible de mettre à jour l'accès templates chat."
      );
    } finally {
      setTogglingChatTemplateUserId('');
    }
  };

  const getUserConversionRequest = (userId) => {
    return conversionRequests.find((r) => String(r.user?._id || r.user || '') === String(userId));
  };

  const handleRefresh = () => {
    setRefreshKey((value) => value + 1);
  };

  const canActOnTargetUser = useCallback((targetUser) => {
    const targetRole = String(targetUser?.role || '').toLowerCase();
    const actorRole = String(authUser?.role || '').toLowerCase();
    if (!targetRole || !actorRole) return false;
    if (actorRole === 'founder') return targetRole !== 'founder';
    if (actorRole === 'admin') return targetRole !== 'admin' && targetRole !== 'founder';
    return false;
  }, [authUser?.role]);

  const runSecurityAction = useCallback(async ({ key, request, onSuccess }) => {
    setActionError('');
    setActionSuccess('');
    setSecurityActionKey(key);
    try {
      const response = await request();
      const successMessage = String(response?.data?.message || '').trim();
      if (successMessage) {
        setActionSuccess(successMessage);
      }
      if (typeof onSuccess === 'function') {
        onSuccess(response);
      }
      return response;
    } catch (e) {
      setActionSuccess('');
      setActionError(
        e.response?.data?.message ||
          e.message ||
          'Action sécurité impossible pour le moment.'
      );
      return null;
    } finally {
      setSecurityActionKey('');
    }
  }, []);

  const handlePromoteAdmin = async (user) => {
    if (!user?.id) return;
    await runSecurityAction({
      key: `promote:${user.id}`,
      request: () => api.post(`/founder/promote-admin/${user.id}`),
      onSuccess: (response) => {
        const nextUser = response?.data?.user;
        if (nextUser) upsertUser(nextUser);
      }
    });
  };

  const handleRevokeAdmin = async (user) => {
    if (!user?.id) return;
    await runSecurityAction({
      key: `revoke:${user.id}`,
      request: () => api.post(`/founder/revoke-admin/${user.id}`),
      onSuccess: (response) => {
        const nextUser = response?.data?.user;
        if (nextUser) upsertUser(nextUser);
      }
    });
  };

  const openCountryScopeModal = async (user) => {
    if (!user?.id) return;
    setCountryScopeModal({ open: true, user });
    setCountryScopeSelected(
      Array.isArray(user.adminCountryIds) ? user.adminCountryIds.map(String) : []
    );
    try {
      const { data } = await api.get('/admin/countries');
      setCountryScopeOptions(
        (data?.items || []).map((country) => ({
          id: String(country._id || country.id),
          name: country.name,
          flag: country.flagEmoji
        }))
      );
    } catch {
      setCountryScopeOptions([]);
    }
  };

  const closeCountryScopeModal = () => setCountryScopeModal({ open: false, user: null });

  const toggleCountryScope = (countryId) =>
    setCountryScopeSelected((prev) =>
      prev.includes(countryId) ? prev.filter((item) => item !== countryId) : [...prev, countryId]
    );

  const saveCountryScope = async () => {
    const target = countryScopeModal.user;
    if (!target?.id) return;
    setCountryScopeSaving(true);
    setActionError('');
    try {
      const { data } = await api.patch(`/admin/users/${target.id}/admin-countries`, {
        adminCountryIds: countryScopeSelected
      });
      upsertUser({ id: target.id, adminCountryIds: data?.adminCountryIds || countryScopeSelected });
      setActionSuccess(data?.message || 'Pays assignés mis à jour.');
      closeCountryScopeModal();
    } catch (requestError) {
      setActionError(requestError?.response?.data?.message || 'Mise à jour impossible.');
    } finally {
      setCountryScopeSaving(false);
    }
  };

  const handleForcePasswordReset = async (user) => {
    if (!user?.id) return;
    const mode = await appPrompt(
      'Choisir la méthode:\n1 = Envoyer un lien par email\n2 = Définir le mot de passe directement',
      '1'
    );
    if (mode === null) return;

    if (String(mode).trim() === '2') {
      const newPassword = await appPrompt('Nouveau mot de passe (minimum 6 caractères):', '');
      if (newPassword === null) return;
      if (String(newPassword).length < 6) {
        setActionError('Le mot de passe doit contenir au moins 6 caractères.');
        return;
      }
      const confirmPassword = await appPrompt('Confirmez le nouveau mot de passe:', '');
      if (confirmPassword === null) return;
      if (String(confirmPassword) !== String(newPassword)) {
        setActionError('La confirmation du mot de passe ne correspond pas.');
        return;
      }

      await runSecurityAction({
        key: `set-password:${user.id}`,
        request: () =>
          api.post(`/admin/users/${user.id}/set-password`, {
            newPassword,
            forceLogout: true
          }),
        onSuccess: (result) => {
          const nextUser = result?.data?.user;
          if (nextUser) upsertUser(nextUser);
        }
      });
      return;
    }

    const endpoint = isFounder
      ? `/founder/force-reset-password/${user.id}`
      : `/admin/users/${user.id}/force-password-reset`;
    const response = await runSecurityAction({
      key: `reset:${user.id}`,
      request: () => api.post(endpoint)
    });
    const resetLink = String(response?.data?.resetLink || '').trim();
    if (!resetLink) return;
    try {
      if (typeof navigator !== 'undefined' && navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(resetLink);
        setActionSuccess((prev) =>
          prev ? `${prev} Le lien a été copié.` : 'Lien de réinitialisation copié.'
        );
        return;
      }
    } catch {
      // Fallback handled below with prompt.
    }
    appPrompt('Copiez ce lien de réinitialisation manuel :', resetLink);
  };

  const handleForceLogout = async (user) => {
    if (!user?.id) return;
    const endpoint = isFounder
      ? `/founder/force-logout/${user.id}`
      : `/admin/users/${user.id}/force-logout`;
    await runSecurityAction({
      key: `logout:${user.id}`,
      request: () => api.post(endpoint),
      onSuccess: (response) => {
        const nextUser = response?.data?.user;
        if (nextUser) upsertUser(nextUser);
      }
    });
  };

  const handleLockAccount = async (user) => {
    if (!user?.id) return;
    const defaultReason = user?.lockReason || '';
    const reason = await appPrompt('Motif du verrouillage (facultatif) :', defaultReason);
    if (reason === null) return;
    const endpoint = isFounder
      ? `/founder/lock-user/${user.id}`
      : `/admin/users/${user.id}/lock-account`;
    await runSecurityAction({
      key: `lock:${user.id}`,
      request: () => api.post(endpoint, { reason: reason || '' }),
      onSuccess: (response) => {
        const nextUser = response?.data?.user;
        if (nextUser) upsertUser(nextUser);
      }
    });
  };

  const handleUnlockAccount = async (user) => {
    if (!user?.id) return;
    const endpoint = isFounder
      ? `/founder/unlock-user/${user.id}`
      : `/admin/users/${user.id}/unlock-account`;
    await runSecurityAction({
      key: `unlock:${user.id}`,
      request: () => api.post(endpoint),
      onSuccess: (response) => {
        const nextUser = response?.data?.user;
        if (nextUser) upsertUser(nextUser);
      }
    });
  };

  // Restriction handlers
  const openRestrictionModal = useCallback((user, restrictionType) => {
    if (!canManageUsers) {
      setActionError("Vous n'avez pas la permission de gérer les utilisateurs.");
      return;
    }
    const currentRestriction = user.restrictions?.[restrictionType] || {};
    setRestrictionForm({
      type: restrictionType,
      restricted: currentRestriction.restricted || false,
      startDate: currentRestriction.startDate ? localDateInput(currentRestriction.startDate) : '',
      endDate: currentRestriction.endDate ? localDateInput(currentRestriction.endDate) : '',
      reason: currentRestriction.reason || ''
    });
    setActionError('');
    setRestrictionModal({ open: true, user });
    setDetailUser(null);
  }, [canManageUsers]);

  const closeRestrictionModal = useCallback(() => {
    setRestrictionModal({ open: false, user: null });
    setRestrictionForm({ type: '', restricted: false, startDate: '', endDate: '', reason: '' });
  }, []);

  const handleApplyRestriction = async () => {
    if (!canManageUsers) {
      setActionError("Vous n'avez pas la permission de gérer les utilisateurs.");
      return;
    }
    if (!restrictionModal.user || !restrictionForm.type) return;
    setRestrictionLoading(true);
    setActionError('');
    try {
      await api.patch(`/admin/users/${restrictionModal.user.id}/restrictions/${restrictionForm.type}`, {
        restricted: restrictionForm.restricted,
        startDate: restrictionForm.startDate ? new Date(restrictionForm.startDate).toISOString() : null,
        endDate: restrictionForm.endDate ? new Date(restrictionForm.endDate).toISOString() : null,
        reason: restrictionForm.reason
      });
      // Refresh user data
      setRefreshKey(k => k + 1);
      closeRestrictionModal();
    } catch (e) {
      setActionError(e.response?.data?.message || e.message || 'Erreur lors de l\'application de la restriction.');
    } finally {
      setRestrictionLoading(false);
    }
  };

  const handleRemoveRestriction = async (userId, restrictionType) => {
    if (!canManageUsers) {
      setActionError("Vous n'avez pas la permission de gérer les utilisateurs.");
      return;
    }
    setRestrictionLoading(true);
    setActionError('');
    try {
      await api.delete(`/admin/users/${userId}/restrictions/${restrictionType}`);
      setRefreshKey(k => k + 1);
    } catch (e) {
      setActionError(e.response?.data?.message || e.message || 'Erreur lors de la suppression de la restriction.');
    } finally {
      setRestrictionLoading(false);
    }
  };

  // Received orders handlers
  const openOrdersModal = useCallback(async (user) => {
    if (!canManageOrders) {
      setActionError("Vous n'avez pas la permission de gérer les commandes.");
      return;
    }
    setOrdersModal({ open: true, user });
    setOrdersLoading(true);
    setOrdersPage(1);
    try {
      const { data } = await api.get(`/admin/users/${user.id}/received-orders`, { params: { page: 1, limit: 10 } });
      setReceivedOrders(data.orders || []);
      setOrdersTotalPages(data.totalPages || 0);
    } catch (e) {
      setActionError(e.response?.data?.message || 'Erreur lors du chargement des commandes.');
    } finally {
      setOrdersLoading(false);
    }
  }, [canManageOrders]);

  const closeOrdersModal = useCallback(() => {
    setOrdersModal({ open: false, user: null });
    setReceivedOrders([]);
  }, []);

  const loadOrdersPage = async (newPage) => {
    if (!ordersModal.user) return;
    setOrdersLoading(true);
    try {
      const { data } = await api.get(`/admin/users/${ordersModal.user.id}/received-orders`, { params: { page: newPage, limit: 10 } });
      setReceivedOrders(data.orders || []);
      setOrdersPage(newPage);
      setOrdersTotalPages(data.totalPages || 0);
    } catch (e) {
      setActionError(e.response?.data?.message || 'Erreur lors du chargement des commandes.');
    } finally {
      setOrdersLoading(false);
    }
  };

  // Audit log handlers
  const getFounderAuditParams = useCallback((pageValue, filterValue = 'all') => {
    const params = { page: pageValue, limit: 20 };
    if (filterValue === 'system_settings') {
      params.actionPrefix = SYSTEM_SETTINGS_AUDIT_PREFIX;
    }
    return params;
  }, []);

  const openAuditModal = useCallback(async (user) => {
    if (!canViewLogs) {
      setActionError("Vous n'avez pas la permission de consulter les logs.");
      return;
    }
    setAuditModal({ open: true, user, mode: 'user' });
    setAuditFilter('all');
    setAuditLoading(true);
    setAuditPage(1);
    try {
      const { data } = await api.get(`/admin/users/${user.id}/audit-logs`, { params: { page: 1, limit: 10 } });
      setAuditLogs(data.logs || []);
      setAuditTotalPages(data.totalPages || 0);
    } catch (e) {
      setActionError(e.response?.data?.message || 'Erreur lors du chargement de l\'historique.');
    } finally {
      setAuditLoading(false);
    }
  }, [canViewLogs]);

  const openFounderAuditModal = useCallback(async () => {
    if (!isFounder || !canViewLogs) {
      setActionError("Vous n'avez pas la permission de consulter le timeline founder.");
      return;
    }
    const nextFilter = 'system_settings';
    setAuditModal({ open: true, user: null, mode: 'founder' });
    setAuditFilter(nextFilter);
    setAuditLoading(true);
    setAuditPage(1);
    try {
      const { data } = await api.get('/founder/audit-logs', {
        params: getFounderAuditParams(1, nextFilter)
      });
      setAuditLogs(Array.isArray(data.items) ? data.items : []);
      setAuditTotalPages(Number(data.pages || 1));
    } catch (e) {
      setActionError(e.response?.data?.message || 'Erreur lors du chargement du timeline founder.');
    } finally {
      setAuditLoading(false);
    }
  }, [canViewLogs, isFounder, getFounderAuditParams]);

  const closeAuditModal = useCallback(() => {
    setAuditModal({ open: false, user: null, mode: 'user' });
    setAuditFilter('all');
    setAuditLogs([]);
  }, []);

  const loadAuditPage = async (newPage) => {
    if (!auditModal.user && auditModal.mode !== 'founder') return;
    setAuditLoading(true);
    try {
      if (auditModal.mode === 'founder') {
        const { data } = await api.get('/founder/audit-logs', {
          params: getFounderAuditParams(newPage, auditFilter)
        });
        setAuditLogs(Array.isArray(data.items) ? data.items : []);
        setAuditTotalPages(Number(data.pages || 1));
      } else {
        const { data } = await api.get(`/admin/users/${auditModal.user.id}/audit-logs`, { params: { page: newPage, limit: 10 } });
        setAuditLogs(data.logs || []);
        setAuditTotalPages(data.totalPages || 0);
      }
      setAuditPage(newPage);
    } catch (e) {
      setActionError(e.response?.data?.message || 'Erreur lors du chargement de l\'historique.');
    } finally {
      setAuditLoading(false);
    }
  };

  const handleFounderAuditFilterChange = async (nextFilter) => {
    if (auditModal.mode !== 'founder') return;
    if (nextFilter === auditFilter) return;
    setAuditFilter(nextFilter);
    setAuditLoading(true);
    setAuditPage(1);
    try {
      const { data } = await api.get('/founder/audit-logs', {
        params: getFounderAuditParams(1, nextFilter)
      });
      setAuditLogs(Array.isArray(data.items) ? data.items : []);
      setAuditTotalPages(Number(data.pages || 1));
    } catch (e) {
      setActionError(e.response?.data?.message || 'Erreur lors du filtrage du timeline founder.');
    } finally {
      setAuditLoading(false);
    }
  };

  const getActionLabel = (action) => {
    const labels = {
      restriction_applied: 'Restriction appliquée',
      restriction_removed: 'Restriction levée',
      user_blocked: 'Compte suspendu',
      user_unblocked: 'Compte réactivé',
      shop_verified: 'Boutique vérifiée',
      shop_unverified: 'Vérification retirée',
      role_changed: 'Rôle modifié',
      role_promoted_admin: 'Promotion admin',
      role_revoked_admin: 'Révocation admin',
      account_type_changed: 'Type de compte modifié',
      account_type_changed_to_shop: 'Converti en boutique',
      account_type_changed_to_person: 'Reconverti en particulier',
      shop_location_review_approved: 'Localisation approuvée',
      shop_location_review_rejected: 'Localisation rejetée',
      account_locked: 'Compte verrouillé',
      account_unlocked: 'Compte déverrouillé',
      force_logout_user: 'Force logout',
      force_password_reset: 'Reset mot de passe forcé',
      admin_trigger_password_reset: 'Reset mot de passe admin',
      admin_set_password_direct: 'Mot de passe défini (direct)',
      password_reset_link_sent: 'Lien reset envoyé',
      password_reset_completed: 'Mot de passe réinitialisé',
      admin_system_settings_fee_updated: 'Paramètre frais modifié',
      admin_system_settings_runtime_updated: 'Runtime modifié',
      admin_system_settings_runtime_bulk_updated: 'Runtime modifié (bulk)',
      admin_system_settings_feature_flag_updated: 'Feature flag modifié',
      admin_system_settings_languages_updated: 'Langues modifiées',
      admin_system_settings_currency_created: 'Devise créée',
      admin_system_settings_currency_updated: 'Devise modifiée',
      admin_system_settings_city_created: 'Ville créée',
      admin_system_settings_city_updated: 'Ville modifiée',
      admin_system_settings_city_deleted: 'Ville supprimée',
      admin_system_settings_commune_created: 'Commune créée',
      admin_system_settings_commune_updated: 'Commune modifiée',
      admin_system_settings_commune_deleted: 'Commune supprimée'
    };
    return labels[action] || action;
  };

  const getActionColor = (action) => {
    const key = String(action || '');
    if (!key) return 'bg-neutral-100 text-neutral-700';
    if (
      key.includes('blocked') ||
      key.includes('applied') ||
      key === 'shop_unverified' ||
      key === 'account_locked' ||
      key === 'shop_location_review_rejected'
    ) {
      return 'bg-red-100 text-red-700';
    }
    if (
      key.includes('unblocked') ||
      key.includes('removed') ||
      key === 'shop_verified' ||
      key === 'account_unlocked' ||
      key === 'shop_location_review_approved'
    ) {
      return 'bg-green-100 text-green-700';
    }
    if (key.includes('role_')) {
      return 'bg-indigo-100 text-indigo-700';
    }
    if (key.includes('reset') || key.includes('logout')) {
      return 'bg-amber-100 text-amber-700';
    }
    if (key.includes('account_type_changed')) {
      return 'bg-neutral-100 text-neutral-700';
    }
    return 'bg-neutral-100 text-neutral-700';
  };

  // Get active restrictions count for a user
  const getActiveRestrictionsCount = (user) => {
    if (!user.restrictions) return 0;
    return RESTRICTION_TYPES.filter((rt) => user.restrictions[rt.key]?.isActive).length;
  };

  // Consolidated "more actions" menu shared by the mobile card and desktop
  // table row — folds every secondary action (conversion, delivery-agent
  // linking, shop verification, GPS review, audit log, security actions,
  // stats) into one dropdown so the primary row only shows Suspendre +
  // Restrictions, instead of the 10-button wrap seen on both layouts.
  const renderUserMenuItems = useCallback((user, closeMenu) => {
    const targetRole = String(user?.role || '').toLowerCase();
    const canTarget = canActOnTargetUser(user);
    const isTargetLocked = Boolean(user?.isLocked);
    const isShopAccount = user.accountType === 'shop';
    const hasShopLocation = Boolean(getLocationCoordinates(user.shopLocation));
    const conversionRequest = getUserConversionRequest(user.id);
    const itemClass = 'flex min-h-11 touch-target w-full items-center gap-2 px-3 py-2 text-sm font-medium text-left text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 disabled:cursor-not-allowed';
    const run = (fn) => () => { closeMenu(); fn(); };

    return (
      <>
        {conversionRequest && canOpenConversion && (
          <button type="button" onClick={run(() => openConversionModal(user))} className={itemClass}>
            <BuildingStorefrontIcon className="text-neutral-400 h-3.5 w-3.5" /> Demande boutique
          </button>
        )}
        {user.accountType !== 'shop' && !conversionRequest && (
          <button
            type="button"
            onClick={run(() => handleConvertToShop(user))}
            disabled={!canManageSellers || convertingUserId === user.id}
            className={itemClass}
          >
            <BuildingStorefrontIcon className="text-teal-500 h-3.5 w-3.5" /> Convertir en boutique
          </button>
        )}
        {user.accountType === 'shop' && (
          <button
            type="button"
            onClick={run(() => handleConvertToParticulier(user))}
            disabled={!canManageSellers || convertingUserId === user.id}
            className={itemClass}
          >
            <UserIcon className="text-orange-500 h-3.5 w-3.5" /> Reconvertir en particulier
          </button>
        )}
        {!['admin', 'founder'].includes(targetRole) && (
          <button
            type="button"
            onClick={run(() => handlePromoteToDeliveryGuy(user))}
            disabled={
              !(canManagePermissions || canAssignRoles || canManageDeliveryProfiles) ||
              securityActionKey === `promote-delivery:${user.id}`
            }
            className={itemClass}
          >
            <TruckIcon className="text-cyan-500 h-3.5 w-3.5" />
            {targetRole === 'delivery_agent' ? 'Lier profil livreur' : 'Promouvoir livreur'}
          </button>
        )}
        {targetRole === 'delivery_agent' && (
          <button
            type="button"
            onClick={run(() => handleUnlinkDeliveryGuy(user))}
            disabled={
              !(canManagePermissions || canAssignRoles || canManageDeliveryProfiles) ||
              securityActionKey === `unlink-delivery:${user.id}`
            }
            className={itemClass}
          >
            <TruckIcon className="text-amber-500 h-3.5 w-3.5" /> Délier profil livreur
          </button>
        )}
        {isShopAccount && (
          <button
            type="button"
            onClick={run(() => toggleShopVerification(user.id, !user.shopVerified))}
            disabled={!canManageSellers || verifyingShopId === user.id}
            className={itemClass}
          >
            <CheckCircleIcon className={`h-3.5 w-3.5 ${user.shopVerified ? 'text-amber-500' : 'text-emerald-500'}`} />
            {user.shopVerified ? 'Retirer le badge certifié' : 'Vérifier la boutique'}
          </button>
        )}
        {isShopAccount && (
          <button type="button" onClick={run(() => openOrdersModal(user))} disabled={!canManageOrders} className={itemClass}>
            <CubeIcon className="text-neutral-400 h-3.5 w-3.5" /> Commandes reçues
          </button>
        )}
        {isShopAccount && user.shopLocationNeedsReview && (
          <>
            <button
              type="button"
              onClick={run(() => openLocationReviewModal(user, 'approve'))}
              disabled={!canManageSellers || locationReviewLoading}
              className={itemClass}
            >
              <CheckCircleIcon className="text-emerald-500 h-3.5 w-3.5" /> Approuver position GPS
            </button>
            <button
              type="button"
              onClick={run(() => openLocationReviewModal(user, 'reject'))}
              disabled={!canManageSellers || locationReviewLoading}
              className={itemClass}
            >
              <XCircleIcon className="text-red-500 h-3.5 w-3.5" /> Rejeter position GPS
            </button>
          </>
        )}
        {isShopAccount && (hasShopLocation || user.shopLocationNeedsReview) && (
          <button
            type="button"
            onClick={run(() => openLocationTimelineModal(user))}
            disabled={!canManageSellers || locationTimelineLoading}
            className={itemClass}
          >
            <MapPinIcon className="text-sky-500 h-3.5 w-3.5" /> Timeline GPS
          </button>
        )}
        {canViewLogs && (
          <button type="button" onClick={run(() => openAuditModal(user))} className={itemClass}>
            <ClockIcon className="text-neutral-400 h-3.5 w-3.5" /> Historique des actions
          </button>
        )}
        {isFounder && targetRole !== 'founder' && targetRole !== 'admin' && (canAssignRoles || canManagePermissions) && (
          <button
            type="button"
            onClick={run(() => handlePromoteAdmin(user))}
            disabled={!canTarget || securityActionKey === `promote:${user.id}`}
            className={itemClass}
          >
            <TrophyIcon className="text-indigo-500 h-3.5 w-3.5" /> Promouvoir admin
          </button>
        )}
        {isFounder && targetRole === 'admin' && (canRevokeRoles || canManagePermissions) && (
          <button
            type="button"
            onClick={run(() => handleRevokeAdmin(user))}
            disabled={!canTarget || securityActionKey === `revoke:${user.id}`}
            className={itemClass}
          >
            <ShieldExclamationIcon className="text-purple-500 h-3.5 w-3.5" /> Révoquer admin
          </button>
        )}
        {canEditCountryScope && targetRole === 'admin' && (
          <button
            type="button"
            onClick={run(() => openCountryScopeModal(user))}
            disabled={!canTarget}
            className={itemClass}
          >
            <GlobeAltIcon className="text-[#e85d00] h-3.5 w-3.5" /> Pays assignés
          </button>
        )}
        {canLockAccounts && (
          isTargetLocked ? (
            <button
              type="button"
              onClick={run(() => handleUnlockAccount(user))}
              disabled={!canTarget || securityActionKey === `unlock:${user.id}`}
              className={itemClass}
            >
              <LockOpenIcon className="text-green-500 h-3.5 w-3.5" /> Déverrouiller le compte
            </button>
          ) : (
            <button
              type="button"
              onClick={run(() => handleLockAccount(user))}
              disabled={!canTarget || securityActionKey === `lock:${user.id}`}
              className={itemClass}
            >
              <LockClosedIcon className="text-red-500 h-3.5 w-3.5" /> Verrouiller le compte
            </button>
          )
        )}
        {canResetPasswords && (
          <button
            type="button"
            onClick={run(() => handleForcePasswordReset(user))}
            disabled={
              !canTarget ||
              securityActionKey === `reset:${user.id}` ||
              securityActionKey === `set-password:${user.id}`
            }
            className={itemClass}
          >
            <KeyIcon className="text-amber-500 h-3.5 w-3.5" /> Modifier le mot de passe
          </button>
        )}
        {canForceLogout && (
          <button
            type="button"
            onClick={run(() => handleForceLogout(user))}
            disabled={!canTarget || securityActionKey === `logout:${user.id}`}
            className={itemClass}
          >
            <ArrowLeftOnRectangleIcon className="text-neutral-500 h-3.5 w-3.5" /> Forcer la déconnexion
          </button>
        )}
        <Link to={`/admin/users/${user.id}/stats`} onClick={closeMenu} className={itemClass}>
          <ChartBarIcon className="text-[#e85d00] h-3.5 w-3.5" /> Voir les statistiques
        </Link>
      </>
    );
  }, [
    canActOnTargetUser,
    canAssignRoles,
    canEditCountryScope,
    canForceLogout,
    canLockAccounts,
    canManageOrders,
    canManagePermissions,
    canManageDeliveryProfiles,
    canManageSellers,
    canOpenConversion,
    canResetPasswords,
    canRevokeRoles,
    canViewLogs,
    convertingUserId,
    getLocationCoordinates,
    getUserConversionRequest,
    handleConvertToParticulier,
    handleConvertToShop,
    handleForceLogout,
    handleForcePasswordReset,
    handleLockAccount,
    handlePromoteAdmin,
    handlePromoteToDeliveryGuy,
    handleRevokeAdmin,
    handleUnlinkDeliveryGuy,
    handleUnlockAccount,
    isFounder,
    locationReviewLoading,
    locationTimelineLoading,
    openAuditModal,
    openConversionModal,
    openCountryScopeModal,
    openLocationReviewModal,
    openLocationTimelineModal,
    openOrdersModal,
    securityActionKey,
    toggleShopVerification,
    verifyingShopId
  ]);

  const openTab = (type) => {
    setPage(1);
    setAccountTypeFilter(type === 'attention' ? 'all' : type);
    setReviewFilter(type === 'attention' ? 'attention' : 'all');
    setRecentFilter('all');
    setConversionFilter('all');
  };
  const openPendingConversions = () => {
    setPage(1);
    setAccountTypeFilter('all');
    setReviewFilter('all');
    setRecentFilter('all');
    setStatusFilter('all');
    setRoleFilter('all');
    setRestrictionFilter('all');
    setConversionFilter('pending_conversion');
    handleClearSearch();
  };
  const activeTab = reviewFilter === 'attention' || conversionFilter !== 'all' ? 'attention' : accountTypeFilter;
  const activeFilterCount = [statusFilter, roleFilter, restrictionFilter, conversionFilter].filter(value => value !== 'all').length;
  const displayedDetail = users.find(user => user.id === detailUser) || null;
  const metric = value => value == null ? '—' : formatNumber(value);
  const surface = 'rounded-xl border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900';
  const primaryBtn = 'inline-flex min-h-11 touch-target items-center justify-center gap-1.5 rounded-lg bg-[#e85d00] px-3 text-xs font-semibold text-white hover:bg-[#cb5100] disabled:opacity-50';
  const secondaryBtn = 'inline-flex min-h-11 touch-target items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100';
  const pill = (selected) => `inline-flex min-h-11 touch-target items-center gap-1.5 whitespace-normal rounded-lg border px-3 text-xs font-semibold transition ${selected ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900' : 'border-neutral-200 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300'}`;
  const statusPill = (tone = 'neutral') => `inline-flex max-w-full items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ${tone === 'green' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : tone === 'amber' ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : tone === 'red' ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300' : 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'}`;
  const accountStatus = user => user.isBlocked ? ['Suspendu','red'] : user.isLocked ? ['Verrouillé','amber'] : user.isActive === false ? ['Désactivé','amber'] : ['Actif','green'];
  const needsReview = user => Boolean(getUserConversionRequest(user.id) || user.reactivationRequest?.status === 'pending' ||
    (user.accountType === 'shop' && (!user.shopVerified || user.shopLocationNeedsReview)));
  const displayName = user => (user.accountType === 'shop' ? user.shopName || user.name : user.name) || 'Utilisateur';

  return (
    <div className="mx-auto max-w-7xl space-y-3 px-3 py-4 text-neutral-900 dark:text-neutral-100 sm:px-6 lg:space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3 bg-transparent">
        <div className="min-w-0 flex-1">
          <h1 className="text-[26px] font-bold leading-tight tracking-tight lg:text-[30px]">Utilisateurs</h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">Suivez les inscriptions et activez les boutiques.</p>
          {isScopedCountryAdmin && <p className="mt-2 break-words text-xs font-medium text-[#b94d08] dark:text-orange-300">Pays assigné{assignedCountries.length > 1 ? 's' : ''} : {assignedCountryLabel || '…'} · Consultation</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isFounder && canViewLogs && <button type="button" onClick={openFounderAuditModal} className={secondaryBtn}><ClockIcon className="h-4 w-4" />Historique</button>}
          <button type="button" onClick={handleRefresh} aria-label="Actualiser les utilisateurs" title="Actualiser" className={`${secondaryBtn} min-w-11`}>
            <ArrowPathIcon className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualiser</span>
          </button>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {[
          ['Comptes', stats.total, 'Tous les comptes', ''],
          ['Nouveaux · 7 j', stats.new7d, 'Inscriptions récentes', 'text-emerald-700 dark:text-emerald-400'],
          ['Boutiques', stats.shops, stats.verifiedShops == null ? 'Certifications' : `Dont ${formatNumber(stats.verifiedShops)} vérifiée${stats.verifiedShops === 1 ? '' : 's'}`, ''],
          ['Conversions', stats.pendingConversion, canViewConversions ? 'Demandes en attente' : 'Accès non autorisé', 'text-[#b94d08] dark:text-orange-300']
        ].map(([label, value, caption, color]) => (
          <div key={label} className={`${surface} min-w-0 p-3 sm:p-4`}>
            <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{label}</p>
            <p className={`mt-1 text-2xl font-bold tabular-nums tracking-tight sm:text-3xl ${color}`}>{metric(value)}</p>
            <p className="mt-1 text-[11px] leading-snug text-neutral-500 dark:text-neutral-400">{caption}</p>
          </div>
        ))}
      </div>

      {canViewConversions && stats.pendingConversion > 0 && (
        <section className="flex items-center justify-between gap-2 rounded-xl border border-orange-200 bg-[#fff7ed] p-3 dark:border-orange-900 dark:bg-orange-950/40">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#92400e] dark:text-orange-200">{formatNumber(stats.pendingConversion)} demande{stats.pendingConversion === 1 ? '' : 's'} boutique</p>
            <p className="mt-0.5 text-xs text-[#946845] dark:text-orange-300">Priorité : examiner les conversions.</p>
          </div>
          <button type="button" onClick={openPendingConversions} className="min-h-11 touch-target shrink-0 rounded-lg px-2 text-xs font-bold text-[#b94d08] hover:bg-orange-100 dark:text-orange-300 dark:hover:bg-orange-900" aria-label={canOpenConversion ? 'Examiner les demandes boutique' : 'Afficher les demandes boutique'}>{canOpenConversion ? 'Examiner' : 'Afficher'} <span aria-hidden="true">›</span></button>
        </section>
      )}

      {targetUserId&&<button onClick={clearTarget} className="min-h-11 text-left text-sm font-semibold text-orange-700">Retour à la file des utilisateurs</button>}
      <section className={surface}>
        <nav aria-label="Catégories de comptes" className="flex flex-wrap border-b border-neutral-200 px-2 dark:border-neutral-700 sm:px-4">
          {[['all','Tous'], ['person','Particuliers'], ['shop','Boutiques'], ['attention','À examiner']].map(([value, label]) => (
            <button key={value} type="button" aria-pressed={activeTab === value} onClick={() => openTab(value)}
              className={`min-h-12 touch-target-lg flex-1 basis-auto whitespace-nowrap border-b-2 px-1.5 text-xs font-semibold sm:flex-none sm:px-5 sm:text-sm ${activeTab === value ? 'border-[#e85d00] text-[#b94d08] dark:text-orange-300' : 'border-transparent text-neutral-500 dark:text-neutral-400'}`}>{label}</button>
          ))}
        </nav>
        <form onSubmit={handleSearchSubmit} className="space-y-2 px-3 py-3 sm:px-4">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <MagnifyingGlassIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input type="search" aria-label="Rechercher les utilisateurs" placeholder="Nom, boutique, téléphone…" maxLength={200} value={searchInput}
                onChange={e => setSearchInput(e.target.value)} className="min-h-11 w-full rounded-lg border border-neutral-200 bg-white py-2 pl-9 pr-3 text-sm dark:border-neutral-700 dark:bg-neutral-800" />
            </div>
            <button type="button" onClick={() => setFiltersOpen(open => !open)} aria-expanded={filtersOpen} className={secondaryBtn}>
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4 2v-8z" /></svg>
              Filtres{activeFilterCount ? ` (${activeFilterCount})` : ''}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={recentFilter === 'all' && reviewFilter === 'all' && conversionFilter === 'all'} onClick={() => { setRecentFilter('all'); setReviewFilter('all'); setConversionFilter('all'); }} className={pill(recentFilter === 'all' && reviewFilter === 'all' && conversionFilter === 'all')}>Tous{accountTypeFilter === 'all' && stats.total != null ? ` ${metric(stats.total)}` : ''}</button>
            <button type="button" aria-pressed={recentFilter === '7d'} onClick={() => { setRecentFilter(current => current === '7d' ? 'all' : '7d'); setReviewFilter('all'); setConversionFilter('all'); }} className={pill(recentFilter === '7d')}>Nouveaux{accountTypeFilter === 'all' && stats.new7d != null ? ` ${metric(stats.new7d)}` : ''}</button>
            <button type="button" aria-pressed={reviewFilter === 'attention'} onClick={() => openTab(reviewFilter === 'attention' ? 'all' : 'attention')} className={pill(reviewFilter === 'attention')}>À vérifier</button>
          </div>
          {filtersOpen && (
            <div className="grid gap-2 rounded-lg bg-neutral-50 p-3 dark:bg-neutral-800 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['Rôle', roleFilterOptions, roleFilter, setRoleFilter],
                ['Statut', statusFilterOptions, statusFilter, setStatusFilter],
                ['Restrictions', restrictionFilterOptions, restrictionFilter, setRestrictionFilter],
                ...(canViewConversions ? [['Conversion', conversionFilterOptions, conversionFilter, setConversionFilter]] : [])
              ].map(([label, options, value, setter]) => (
                <label key={label} className="block min-w-0 text-xs font-medium text-neutral-600 dark:text-neutral-300">{label}
                  <select className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-neutral-200 bg-white px-2 text-sm dark:border-neutral-700 dark:bg-neutral-900" aria-label={label}
                    value={value} onChange={e => setter(e.target.value)}>
                    {options.map(option => <option key={option.value} value={option.value}>{option.label}{label === 'Rôle' && option.value !== 'all' && stats.roleBuckets?.[option.value] != null ? ` (${stats.roleBuckets[option.value]})` : ''}</option>)}
                  </select>
                </label>
              ))}
              <button type="button" onClick={() => { setStatusFilter('all'); setRoleFilter('all'); setRestrictionFilter('all'); setConversionFilter('all'); setRecentFilter('all'); setReviewFilter('all'); }} className={secondaryBtn}>Réinitialiser les filtres</button>
            </div>
          )}
          <p role="status" className="text-xs text-neutral-500 dark:text-neutral-400">{filteredTotal == null ? 'Comptes dans le périmètre autorisé' : `${formatNumber(filteredTotal)} compte${filteredTotal === 1 ? '' : 's'} dans le périmètre autorisé`}{loading && !initialLoading ? ' · Actualisation…' : ''}</p>
        </form>

        {error && <div role="alert" className="mx-3 mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error} <button type="button" onClick={handleRefresh} className="ml-2 font-bold underline">Réessayer</button></div>}
        {actionError && <div role="alert" className="mx-3 mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{actionError}</div>}
        {actionSuccess && <div role="status" className="mx-3 mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">{actionSuccess}</div>}

        <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.25fr)_106px] gap-4 border-y border-neutral-100 bg-neutral-50 px-4 py-3 text-xs font-semibold text-neutral-500 dark:border-neutral-800 dark:bg-neutral-800 lg:grid">
          <span>Utilisateur</span><span>Type et rôle</span><span>Vérification et statut</span><span className="text-right">Action</span>
        </div>
        <div aria-busy={loading} className="divide-y divide-neutral-100 border-t border-neutral-100 dark:divide-neutral-800 dark:border-neutral-800">
          {initialLoading && !error ? <div className="px-4 py-10 text-center text-sm text-neutral-500"><ArrowPathIcon className="mx-auto mb-2 h-5 w-5 animate-spin" />Chargement des utilisateurs…</div> : !users.length ? (
            <div className="px-4 py-10 text-center text-sm text-neutral-500"><p className="font-semibold">{error ? 'Liste indisponible' : 'Aucun utilisateur trouvé'}</p><p className="mt-1 text-xs">Modifiez les filtres ou réessayez.</p></div>
          ) : users.map(user => {
            const pending = getUserConversionRequest(user.id);
            const status = accountStatus(user);
            const reviewAction = needsReview(user) && !isScopedCountryAdmin;
            const isShop = user.accountType === 'shop';
            return (
              <article key={user.id} data-admin-user={user.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 px-3 py-3 sm:px-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.25fr)_106px] lg:gap-4">
                <div className="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
                  <div className={`grid h-11 w-11 flex-none place-items-center overflow-hidden rounded-lg text-sm font-semibold ${isShop ? 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-300'}`}>
                    {resolveUserProfileImage(user) ? <img src={resolveUserProfileImage(user)} alt="" loading="lazy" className="h-full w-full object-cover" /> : displayName(user).slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold leading-snug">{pending?.shopName || displayName(user)}</p>
                    <p className="mt-1 break-words text-xs text-neutral-500 dark:text-neutral-400">{pending ? 'Demande de conversion' : `Inscrit le ${formatDate(user.createdAt)}`}{user.city ? ` · ${user.city}` : ''}</p>
                  </div>
                </div>
                <div className="hidden min-w-0 flex-wrap gap-1 lg:flex">
                  <span className={statusPill()}>{accountTypeLabels[user.accountType] || 'Compte'}</span>
                  {user.role !== 'user' && <span className={statusPill()}>{formatRoleLabel(user.role)}</span>}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {pending ? <span className={statusPill('amber')}>Conversion en attente</span> : isShop ? <span className={statusPill(user.shopVerified ? 'green' : 'amber')}>{user.shopVerified ? 'Vérifiée' : 'Boutique à vérifier'}</span> : <span className={statusPill(user.emailVerified ? 'green' : 'amber')}>{user.emailVerified ? 'E-mail vérifié' : user.email ? 'E-mail à confirmer' : 'E-mail non ajouté'}</span>}
                  <span className={statusPill(status[1])}>{status[0]}</span>
                  {user.reactivationRequest?.status === 'pending' && <span className={statusPill('amber')}>Réactivation demandée</span>}
                  {user.shopLocationNeedsReview && <span className={statusPill('amber')}>GPS à valider</span>}
                  {getActiveRestrictionsCount(user) > 0 && <span className={statusPill('amber')}>{getActiveRestrictionsCount(user)} restriction(s)</span>}
                  <span className={`${statusPill()} lg:hidden`}>{accountTypeLabels[user.accountType] || 'Compte'}</span>
                </div>
                <div className="flex justify-end">
                  <button type="button" className={pending && canOpenConversion ? primaryBtn : secondaryBtn} aria-label={`${reviewAction ? 'Examiner' : 'Détails'} ${displayName(user)}`}
                    onClick={() => pending && canOpenConversion ? openConversionModal(user) : setDetailUser(user.id)} disabled={conversionLoading && Boolean(pending)}>
                    {reviewAction ? 'Examiner' : 'Détails'} <span aria-hidden="true">›</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {filteredTotal > 0 && (
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 px-3 py-3 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400 sm:px-4">
            <p>{formatNumber(rangeStart)}–{formatNumber(rangeEnd)} sur {formatNumber(filteredTotal)}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => setPage(current => Math.max(1, current - 1))} disabled={actualPage <= 1 || loading} className={secondaryBtn}>‹ Précédent</button>
              <span className="tabular-nums" aria-label={`Page ${actualPage} sur ${totalPages}`}>{actualPage}/{totalPages}</span>
              <button type="button" onClick={() => setPage(current => Math.min(totalPages, current + 1))} disabled={actualPage >= totalPages || loading} className={secondaryBtn}>Suivant ›</button>
            </div>
          </footer>
        )}
      </section>

      {displayedDetail && (
        <BaseModal isOpen onClose={closeUserDetail} size="lg" ariaLabel={`Détails de ${displayName(displayedDetail)}`} panelClassName="max-h-[90dvh] p-0">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-neutral-200 p-4 dark:border-neutral-700">
            <div className="min-w-0">
              <h2 className="break-words text-lg font-bold">{displayName(displayedDetail)}</h2>
              <p className="text-xs text-neutral-500">Fiche du compte · {formatRoleLabel(displayedDetail.role)}</p>{getUserConversionRequest(displayedDetail.id) && !canOpenConversion && <p className="mt-1 text-xs text-amber-700">Demande boutique en attente · consultation limitée.</p>}
            </div>
            <button type="button" aria-label="Fermer la fiche utilisateur" className="grid h-11 w-11 touch-target shrink-0 place-items-center text-neutral-500" onClick={closeUserDetail}><XMarkIcon className="h-5 w-5" /></button>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            {actionError && <p role="alert" className="text-sm text-red-700">{actionError}</p>}
            <div className={`${surface} space-y-2 p-3 text-sm`}>
              <div className="flex flex-wrap gap-1.5"><span className={statusPill(accountStatus(displayedDetail)[1])}>{accountStatus(displayedDetail)[0]}</span><span className={statusPill()}>{accountTypeLabels[displayedDetail.accountType]}</span>{displayedDetail.accountType === 'shop' && <VerifiedBadge verified={Boolean(displayedDetail.shopVerified)} />}</div>
              <p className="break-all"><span className="font-semibold">E-mail :</span> {displayedDetail.email || 'Non ajouté'} {displayedDetail.emailVerified && <CheckCircleIcon aria-label="Vérifié" className="inline h-4 w-4 text-emerald-600" />}</p>
              <p className="break-all"><span className="font-semibold">Téléphone :</span> {displayedDetail.phone || 'Non ajouté'} {displayedDetail.phoneVerified && <CheckCircleIcon aria-label="Vérifié" className="inline h-4 w-4 text-emerald-600" />}</p>
              <p><span className="font-semibold">Inscription :</span> {formatDateTime(displayedDetail.createdAt)}</p>
              {(displayedDetail.city || displayedDetail.preferredCity) && <p><span className="font-semibold">Ville :</span> {displayedDetail.city || displayedDetail.preferredCity}</p>}
              {displayedDetail.isBlocked && <p className="break-words text-red-700 dark:text-red-300">Compte suspendu depuis le {formatDate(displayedDetail.blockedAt)}{displayedDetail.blockedReason ? ` · ${displayedDetail.blockedReason}` : ''}</p>}
              {displayedDetail.isLocked && <p className="break-words text-amber-700 dark:text-amber-300">Compte verrouillé · {formatDate(displayedDetail.lockedAt)}{displayedDetail.lockReason ? ` · ${displayedDetail.lockReason}` : ''}</p>}
              {displayedDetail.isActive === false && displayedDetail.deactivatedAt && <p>Compte désactivé le {formatDate(displayedDetail.deactivatedAt)}</p>}
            </div>
            {displayedDetail.accountType === 'shop' && (
              <div className={`${surface} space-y-2 p-3 text-sm`}>
                <p className="font-semibold">Boutique</p>
                <p className="break-words">{displayedDetail.shopName} · {formatNumber(displayedDetail.followersCount)} abonnés</p>
                {displayedDetail.shopAddress && <p className="break-words">{displayedDetail.shopAddress}</p>}
                <Link to={buildShopPath(displayedDetail)} className="inline-flex min-h-11 touch-target items-center font-semibold text-[#b94d08] dark:text-orange-300">Voir la boutique ›</Link>
                {(displayedDetail.shopLocationNeedsReview || getLocationCoordinates(displayedDetail.shopLocation) || displayedDetail.shopLocationReviewStatus === 'rejected') && <div className="rounded-lg bg-neutral-50 p-3 dark:bg-neutral-800"><p className="font-semibold">{displayedDetail.shopLocationNeedsReview ? 'GPS à valider' : displayedDetail.shopLocationReviewStatus === 'rejected' ? 'GPS rejeté' : 'GPS enregistré'}</p><p>{formatCoordinates(displayedDetail.shopLocation)}</p><p>Score {Math.round(displayedDetail.shopLocationTrustScore || 0)}%</p></div>}
              </div>
            )}
            {displayedDetail.reactivationRequest?.status === 'pending' && (
              <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/40">
                <p className="font-semibold">Demande de réactivation</p>
                <p className="break-words">{displayedDetail.reactivationRequest.message || '—'}</p>
                <p className="text-xs">{formatDateTime(displayedDetail.reactivationRequest.requestedAt)}</p>
                {canManageUsers && <div className="flex flex-wrap gap-2"><button type="button" disabled={pendingUserId === displayedDetail.id} className={secondaryBtn} onClick={() => handleReactivationReview(displayedDetail,'approve')}>Approuver</button><button type="button" disabled={pendingUserId === displayedDetail.id} className={secondaryBtn} onClick={() => handleReactivationReview(displayedDetail,'reject')}>Refuser</button></div>}
              </div>
            )}
            <div className={`${surface} p-3`}>
              <p className="mb-2 text-sm font-semibold">Restrictions</p>
              {RESTRICTION_TYPES.filter(type => !type.shopOnly || displayedDetail.accountType === 'shop').map(type => (
                <button type="button" key={type.key} disabled={!canManageUsers} onClick={() => openRestrictionModal(displayedDetail, type.key)}
                  className="flex min-h-11 touch-target w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-xs hover:bg-neutral-50 disabled:cursor-default dark:hover:bg-neutral-800">
                  <span className="min-w-0 break-words">{type.label}</span><span className={statusPill(displayedDetail.restrictions?.[type.key]?.isActive ? 'amber' : 'neutral')}>{displayedDetail.restrictions?.[type.key]?.isActive ? 'Active' : 'Inactive'}</span>
                </button>
              ))}
            </div>
            <div className={`${surface} space-y-2 p-3`}>
              <p className="text-sm font-semibold">Gestion du compte</p>
              <div className="flex flex-wrap gap-2">
                {canLockAccounts && canActOnTargetUser(displayedDetail) && <button type="button" disabled={pendingUserId === displayedDetail.id} className={secondaryBtn} onClick={() => displayedDetail.isBlocked ? handleUnblock(displayedDetail) : handleBlock(displayedDetail)}>{displayedDetail.isBlocked ? 'Rétablir le compte' : 'Suspendre le compte'}</button>}
                {canManagePermissions && !['admin','founder'].includes(displayedDetail.role) && <button type="button" className={secondaryBtn} disabled={togglingChatTemplateUserId === displayedDetail.id} onClick={() => handleToggleChatTemplateAccess(displayedDetail)}>{displayedDetail.canManageChatTemplates ? 'Retirer accès templates chat' : 'Accorder accès templates chat'}</button>}
              </div>
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">{renderUserMenuItems(displayedDetail, () => setDetailUser(null))}</div>
            </div>
          </div>
        </BaseModal>
      )}

      {/* Restriction Modal */}
      {restrictionModal.open && restrictionModal.user && (() => {
        const restrictionType = RESTRICTION_TYPES.find((rt) => rt.key === restrictionForm.type);
        const IconComponent = restrictionType?.icon || ShieldExclamationIcon;
        const isActive = restrictionForm.restricted;
        
        return (
          <BaseModal
            isOpen={restrictionModal.open}
            onClose={closeRestrictionModal}
            size="md"
            panelClassName="max-h-[90dvh] sm:max-w-lg p-0"
            ariaLabel="Gestion de restriction utilisateur"
          >
              {/* Header */}
              <div className="bg-amber-50 border-b border-amber-200 px-6 py-4">
                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-3">
                    <div className={`p-2.5 rounded-xl ${isActive ? 'bg-red-100' : 'bg-gray-100'}`}>
                      <IconComponent className={`h-6 w-6 ${isActive ? 'text-red-600' : 'text-gray-500'}`} />
                    </div>
                    <div>
                      <h3 className="text-xl font-black text-gray-900 mb-1">
                        {restrictionType?.label || 'Restriction'}
                      </h3>
                      <p className="text-sm text-gray-600">
                        {restrictionModal.user.name}
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {restrictionModal.user.email}
                      </p>
                    </div>
                  </div>
                  <button 
                    type="button" 
                    onClick={closeRestrictionModal} 
                    className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-white/60 transition-colors"
                  >
                    <XMarkIcon className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                <div>
                  <h4 className="font-bold">Profil de modération</h4>
                  <ul className="mt-2 space-y-1 text-sm">
                    {RESTRICTION_TYPES.filter(rt => restrictionModal.user.restrictions?.[rt.key]?.restricted).map(rt => {
                      const rule = restrictionModal.user.restrictions[rt.key];
                      const status = rule.isActive ? 'Active' : rule.startDate && new Date(rule.startDate) > new Date() ? 'Programmée' : 'Terminée';
                      return <li key={rt.key}>{rt.label} · {status}{rule.endDate && ' · ' + new Date(rule.endDate).toLocaleString('fr-FR')}</li>;
                    })}
                  </ul>
                </div>
                <label className="block text-sm font-bold">Droit à gérer
                  <select className="mt-1 block w-full rounded-lg border p-2" value={restrictionForm.type}
                    onChange={e => openRestrictionModal(restrictionModal.user, e.target.value)}>
                    {RESTRICTION_TYPES.filter(rt => !rt.shopOnly || restrictionModal.user.accountType === 'shop')
                      .map(rt => <option key={rt.key} value={rt.key}>{rt.label}</option>)}
                  </select>
                </label>
                {/* Status Toggle */}
                <div className="bg-gray-50 rounded-xl p-5 border-2 border-dashed border-gray-200">
                  <label className="flex items-center justify-between cursor-pointer group">
                    <div className="flex items-center gap-3">
                      <div className={`relative w-14 h-8 rounded-full transition-all duration-300 ${
                        isActive ? 'bg-red-500' : 'bg-gray-300'
                      }`}>
                        <div className={`absolute top-1 left-1 w-6 h-6 bg-white rounded-full shadow-sm transform transition-transform duration-300 ${
                          isActive ? 'translate-x-6' : 'translate-x-0'
                        }`} />
                      </div>
                      <div>
                        <span className={`text-base font-bold block ${isActive ? 'text-red-700' : 'text-gray-600'}`}>
                          {isActive ? 'Restriction Active' : 'Restriction Inactive'}
                        </span>
                        <span className="text-xs text-gray-500">
                          {isActive ? 'L\'utilisateur est actuellement restreint' : 'Aucune restriction en cours'}
                        </span>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setRestrictionForm((prev) => ({ ...prev, restricted: e.target.checked }))}
                      className="sr-only"
                    />
                  </label>
                </div>

                {/* Active Restriction Details */}
                {isActive && (
                  <div className="space-y-5 animate-in fade-in slide-in-from-top-2 duration-300">
                    {/* Dates Section */}
                    <div className="bg-neutral-50 rounded-xl p-4 border border-neutral-100">
                      <h4 className="text-sm font-bold text-neutral-900 mb-3 flex items-center gap-2">
                        <CalendarIcon className="h-4 w-4" />
                        Période de restriction
                      </h4>
                      <div className="mb-3 flex flex-wrap gap-2">
                        {[1, 7, 30].map(days => <button type="button" key={days} className="rounded border bg-white px-3 py-1 text-sm"
                          onClick={() => setRestrictionForm(prev => ({ ...prev, startDate: '', endDate: localDateInput(Date.now() + days * 86400000) }))}>
                          {days === 1 ? '24 heures' : days + ' jours'}
                        </button>)}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-2">
                            Date de début
                          </label>
                          <input
                            type="datetime-local"
                            value={restrictionForm.startDate}
                            onChange={(e) => setRestrictionForm((prev) => ({ ...prev, startDate: e.target.value }))}
                            className="w-full rounded-lg border-2 border-gray-200 bg-white px-4 py-2.5 text-sm font-medium focus:border-neutral-500 focus:outline-none focus:ring-2 focus:ring-neutral-200 transition-all"
                          />
                          <p className="text-xs text-gray-500 mt-1.5">Optionnel - Laissez vide pour commencer immédiatement</p>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-2">
                            Date de fin
                          </label>
                          <input
                            type="datetime-local"
                            value={restrictionForm.endDate}
                            onChange={(e) => setRestrictionForm((prev) => ({ ...prev, endDate: e.target.value }))}
                            className="w-full rounded-lg border-2 border-gray-200 bg-white px-4 py-2.5 text-sm font-medium focus:border-neutral-500 focus:outline-none focus:ring-2 focus:ring-neutral-200 transition-all"
                          />
                          <p className="text-xs text-gray-500 mt-1.5">Optionnel - Laissez vide pour une restriction permanente</p>
                        </div>
                      </div>
                    </div>

                    {/* Reason Section */}
                    <div className="bg-amber-50 rounded-xl p-4 border border-amber-100">
                      <label className="block text-sm font-bold text-gray-900 mb-2 flex items-center gap-2">
                        <ShieldExclamationIcon className="text-amber-600 h-4 w-4" />
                        Raison de la restriction
                        <span className="text-xs font-normal text-gray-500">(interne, visible uniquement par les administrateurs)</span>
                      </label>
                      <textarea
                        value={restrictionForm.reason}
                        onChange={(e) => setRestrictionForm((prev) => ({ ...prev, reason: e.target.value }))}
                        placeholder="Ex: Spam détecté, comportement abusif, violation des règles..."
                        rows={3}
                        className="w-full rounded-lg border-2 border-gray-200 bg-white px-4 py-3 text-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-200 resize-none transition-all"
                      />
                      <p className="text-xs text-gray-500 mt-2">
                        Cette raison sera enregistrée dans l'historique des actions pour référence future.
                      </p>
                    </div>

                    {/* Info Box */}
                    <div className="bg-neutral-50 rounded-xl p-4 border border-neutral-100">
                      <div className="flex items-start gap-3">
                        <div className="p-1.5 bg-neutral-100 rounded-lg">
                          <ShieldExclamationIcon className="text-neutral-600 h-4 w-4" />
                        </div>
                        <div className="flex-1">
                          <p className="text-xs font-semibold text-neutral-900 mb-1">Information importante</p>
                          <p className="text-xs text-neutral-700 leading-relaxed">
                            Cette restriction sera appliquée immédiatement après validation. L'utilisateur sera notifié si nécessaire.
                            Les restrictions peuvent être modifiées ou supprimées à tout moment depuis cette page.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Inactive State Info */}
                {!isActive && (
                  <div className="bg-green-50 rounded-xl p-5 border border-green-100 text-center">
                    <CheckCircleIcon className="text-green-500 mx-auto mb-3 h-12 w-12" />
                    <p className="text-sm font-semibold text-green-900 mb-1">
                      Aucune restriction active
                    </p>
                    <p className="text-xs text-green-700">
                      L'utilisateur peut utiliser toutes les fonctionnalités normalement.
                    </p>
                  </div>
                )}

                {/* Error Message */}
                {actionError && (
                  <div className="bg-red-50 border-2 border-red-200 rounded-xl p-4 animate-in fade-in slide-in-from-top-2">
                    <div className="flex items-start gap-3">
                      <ExclamationCircleIcon className="text-red-600 flex-shrink-0 mt-0.5 h-5 w-5" />
                      <div>
                        <p className="text-sm font-semibold text-red-900 mb-1">Erreur</p>
                        <p className="text-sm text-red-700">{actionError}</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="border-t bg-gray-50 px-6 py-4 flex-shrink-0">
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={closeRestrictionModal}
                    className="flex-1 rounded-xl border-2 border-gray-300 bg-white px-4 py-3 text-sm font-bold text-gray-700 hover:bg-gray-50 hover:border-gray-400 transition-all"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyRestriction}
                    disabled={restrictionLoading}
                    className={`flex-1 rounded-xl px-4 py-3 text-sm font-bold text-white shadow-sm hover:shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                      isActive
                        ? 'bg-red-600 hover:bg-red-700'
                        : 'bg-green-600 hover:bg-green-700'
                    }`}
                  >
                    {restrictionLoading ? (
                      <span className="flex items-center justify-center gap-2">
                        <ArrowPathIcon className="animate-spin h-4 w-4" />
                        Traitement...
                      </span>
                    ) : isActive ? (
                      <span className="flex items-center justify-center gap-2">
                        <NoSymbolIcon className="h-4 w-4" />
                        Appliquer la restriction
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        <CheckCircleIcon className="h-4 w-4" />
                        Désactiver la restriction
                      </span>
                    )}
                  </button>
                </div>
              </div>
          </BaseModal>
        );
      })()}

      {/* Received Orders Modal */}
      {ordersModal.open && ordersModal.user && (
        <BaseModal
          isOpen={ordersModal.open}
          onClose={closeOrdersModal}
          size="lg"
          panelClassName="max-h-[80dvh] sm:max-w-2xl p-0"
          ariaLabel="Commandes reçues utilisateur"
        >
            <div className="flex items-center justify-between border-b px-4 py-3 flex-shrink-0">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Commandes reçues</h3>
                <p className="text-xs text-gray-500">{ordersModal.user.shopName || ordersModal.user.name}</p>
              </div>
              <button type="button" onClick={closeOrdersModal} className="text-gray-400 hover:text-gray-600">
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {ordersLoading ? (
                <p className="text-sm text-gray-500 text-center py-8">Chargement...</p>
              ) : receivedOrders.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8">Aucune commande trouvée.</p>
              ) : (
                <div className="space-y-3">
                  {receivedOrders.map((order) => (
                    <div key={order.id} className="rounded-xl border border-gray-100 p-3 hover:bg-gray-50">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div>
                          <p className="text-sm font-bold text-gray-900">#{order.orderNumber}</p>
                          <p className="text-xs text-gray-500">{formatDate(order.createdAt)}</p>
                        </div>
                        <span className={`text-xs font-semibold px-2 py-1 rounded-full ${
                          order.status === 'delivered' ? 'bg-green-100 text-green-700' :
                          order.status === 'cancelled' ? 'bg-red-100 text-red-700' :
                          'bg-amber-100 text-amber-700'
                        }`}>
                          {order.status}
                        </span>
                      </div>
                      <div className="text-xs text-gray-600 mb-2">
                        <p><strong>Acheteur:</strong> {order.buyer?.name || '—'} ({order.buyer?.phone || '—'})</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {order.items.map((item, idx) => (
                          <div key={idx} className="flex items-center gap-2 bg-gray-100 rounded-lg px-2 py-1">
                            {item.product?.image && (
                              <img src={item.product.image} alt="" className="w-8 h-8 rounded object-cover" />
                            )}
                            <div className="text-xs">
                              <p className="font-medium text-gray-800 line-clamp-1">{item.product?.title || 'Produit'}</p>
                              <p className="text-gray-500">x{item.quantity} · {formatCurrency(item.price)}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {ordersTotalPages > 1 && (
              <div className="flex items-center justify-center gap-2 border-t px-4 py-3 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => loadOrdersPage(ordersPage - 1)}
                  disabled={ordersPage <= 1 || ordersLoading}
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Précédent
                </button>
                <span className="text-xs text-gray-600">Page {ordersPage} / {ordersTotalPages}</span>
                <button
                  type="button"
                  onClick={() => loadOrdersPage(ordersPage + 1)}
                  disabled={ordersPage >= ordersTotalPages || ordersLoading}
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Suivant
                </button>
              </div>
            )}
        </BaseModal>
      )}

      {/* Shop Conversion Request Modal */}
      {conversionModal.open && conversionModal.user && conversionModal.request && (
        <BaseModal
          isOpen={conversionModal.open}
          onClose={closeConversionModal}
          size="xl"
          panelClassName="max-h-[90dvh] sm:max-w-3xl p-0"
          ariaLabel="Demande de conversion en boutique"
        >
            <div className="flex items-center justify-between border-b px-6 py-4 flex-shrink-0">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Demande de conversion en boutique</h3>
                <p className="text-xs text-gray-500">{conversionModal.user.name} ({conversionModal.user.email})</p>
              </div>
              <button type="button" onClick={closeConversionModal} className="text-gray-400 hover:text-gray-600">
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {conversionLoading ? (
                <p className="text-sm text-gray-500 text-center py-8">Traitement en cours...</p>
              ) : (
                <div className="space-y-6">
                  {/* Shop Information */}
                  <div className="bg-gray-50 rounded-xl p-4 space-y-3">
                    <h4 className="font-semibold text-gray-900 flex items-center gap-2">
                      <BuildingStorefrontIcon className="text-neutral-600 h-[18px] w-[18px]" />
                      Informations de la boutique
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-semibold text-gray-600">Nom de la boutique</label>
                        <p className="text-sm text-gray-900 mt-1">{conversionModal.request.shopName}</p>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-gray-600">Adresse</label>
                        <p className="text-sm text-gray-900 mt-1">{conversionModal.request.shopAddress}</p>
                      </div>
                      {conversionModal.request.shopDescription && (
                        <div className="md:col-span-2">
                          <label className="text-xs font-semibold text-gray-600">Description</label>
                          <p className="text-sm text-gray-900 mt-1">{conversionModal.request.shopDescription}</p>
                        </div>
                      )}
                      {conversionModal.request.shopLogo && (
                        <div className="md:col-span-2">
                          <label className="text-xs font-semibold text-gray-600">Logo</label>
                          <div className="mt-2">
                            <img
                              src={conversionModal.request.shopLogo}
                              alt="Logo boutique"
                              className="w-24 h-24 object-cover rounded-lg border border-gray-200"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl bg-orange-50 p-4 space-y-3">
                    <h4 className="flex items-center gap-2 font-semibold text-gray-900">
                      <PhotoIcon className="text-[#e85d00] h-[18px] w-[18px]" />
                      Justificatifs de la boutique (4 requis)
                    </h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {[
                        ['shopPaper', 'Papier officiel'],
                        ['shopInvoice', 'Facture au nom de la boutique'],
                        ['insidePhoto', 'Intérieur de la boutique'],
                        ['outsidePhoto', 'Extérieur de la boutique']
                      ].map(([key, label]) => {
                        const url = conversionModal.request.verificationDocuments?.[key];
                        return (
                          <a key={key} href={url || undefined} target={url ? '_blank' : undefined} rel="noreferrer" className={`overflow-hidden rounded-xl border bg-white ${url ? 'border-emerald-200' : 'border-red-200'}`}>
                            {url ? <img src={url} alt={label} className="h-32 w-full object-cover" /> : <div className="grid h-32 place-items-center text-xs font-bold text-red-600">Document manquant</div>}
                            <p className="p-2 text-xs font-black text-gray-800">{label}</p>
                          </a>
                        );
                      })}
                    </div>
                  </div>

                  {/* Payment Information */}
                  <div className="bg-neutral-50 rounded-xl p-4 space-y-3">
                    <h4 className="font-semibold text-gray-900 flex items-center gap-2">
                      <CurrencyDollarIcon className="text-neutral-600 h-[18px] w-[18px]" />
                      Informations de paiement
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-semibold text-gray-600">Statut du paiement</label>
                        <p className="text-sm font-semibold mt-1">{({paid:'Payé',awaiting_payment:'En attente de paiement',refunded:'Remboursé',pending_admin_validation:'À contrôler'})[conversionModal.request.paymentStatus] || 'À contrôler'}</p>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-gray-600">Opérateur</label>
                        <p className="text-sm text-gray-900 mt-1 font-semibold">{conversionModal.request.operator || '—'}</p>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-gray-600">Montant</label>
                        <p className="text-sm text-gray-900 mt-1 font-semibold">
                          {conversionModal.request.paymentAmount == null ? '—' : formatCurrency(conversionModal.request.paymentAmount)}
                        </p>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-gray-600 flex items-center gap-1">
                          <CreditCardIcon className="h-3.5 w-3.5" />
                          Nom de la transaction
                        </label>
                        <p className="text-sm text-gray-900 mt-1">{conversionModal.request.transactionName}</p>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-gray-600 flex items-center gap-1">
                          <HashtagIcon className="h-3.5 w-3.5" />
                          Numéro de transaction
                        </label>
                        <p className="text-sm text-gray-900 mt-1 font-mono">{conversionModal.request.transactionNumber}</p>
                      </div>
                    </div>
                  </div>

                  {/* Payment Proof */}
                  <div className="bg-green-50 rounded-xl p-4 space-y-3">
                    <h4 className="font-semibold text-gray-900 flex items-center gap-2">
                      <PhotoIcon className="text-green-600 h-[18px] w-[18px]" />
                      Preuve de paiement
                    </h4>
                    {conversionModal.request.paymentProof && (
                      <div className="mt-2">
                        <img
                          src={conversionModal.request.paymentProof}
                          alt="Preuve de paiement"
                          className="max-w-full h-auto rounded-lg border-2 border-gray-200 shadow-sm"
                          onError={(e) => {
                            e.target.src = '/api/placeholder/400/300';
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Request Details */}
                  <div className="text-xs text-gray-500 space-y-1">
                    <p>Demande soumise le : {formatDate(conversionModal.request.createdAt)}</p>
                    {conversionModal.request.processedAt && (
                      <p>Traitée le : {formatDate(conversionModal.request.processedAt)}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
            {!conversionLoading && conversionModal.request.loaded && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t px-3 py-3 flex-shrink-0">
                <button
                  type="button"
                  onClick={closeConversionModal}
                  className="touch-target px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={() => handleRejectConversion(conversionModal.request._id)}
                  disabled={!canManageSellers || conversionLoading}
                  className="touch-target px-4 py-2 text-sm font-semibold text-red-600 border border-red-500 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50"
                >
                  <XCircleIcon className="inline mr-1 h-4 w-4" />
                  Rejeter
                </button>
                <button
                  type="button"
                  onClick={() => handleApproveConversion(conversionModal.request._id)}
                  disabled={!canManageSellers || conversionLoading}
                  className="touch-target px-4 py-2 text-sm font-semibold text-white bg-green-600 hover:bg-green-700 rounded-lg transition-colors disabled:opacity-50"
                >
                  <CheckCircleIcon className="inline mr-1 h-4 w-4" />
                  Approuver
                </button>
              </div>
            )}
        </BaseModal>
      )}

      {/* Shop Location Review Modal */}
      {locationReviewModal.open && locationReviewModal.user && (
        <BaseModal
          isOpen={locationReviewModal.open}
          onClose={closeLocationReviewModal}
          size="md"
          panelClassName="max-h-[85dvh] sm:max-w-lg p-0"
          ariaLabel="Validation localisation boutique"
        >
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div>
              <h3 className="text-lg font-bold text-gray-900">
                {locationReviewModal.decision === 'reject'
                  ? 'Rejet de localisation'
                  : 'Approbation de localisation'}
              </h3>
              <p className="text-xs text-gray-500">
                {locationReviewModal.user.shopName || locationReviewModal.user.name}
              </p>
            </div>
            <button type="button" onClick={closeLocationReviewModal} className="text-gray-400 hover:text-gray-600">
              <XMarkIcon className="h-5 w-5" />
            </button>
          </div>
          <div className="space-y-4 overflow-y-auto p-4">
            <div className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-xs text-sky-900">
              <p className="font-semibold">Position actuelle</p>
              <p className="mt-1">{formatCoordinates(locationReviewModal.user.shopLocation)}</p>
              <p className="mt-1 text-sky-700">
                Score confiance: {Math.round(Number(locationReviewModal.user.shopLocationTrustScore || 0))}%
              </p>
              {locationReviewModal.user.shopLocationUpdatedAt ? (
                <p className="mt-1 text-sky-700">
                  Dernière mise à jour: {formatDateTime(locationReviewModal.user.shopLocationUpdatedAt)}
                </p>
              ) : null}
            </div>
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700">
              <p>
                Action: <span className="font-semibold">
                  {locationReviewModal.decision === 'reject'
                    ? 'Rejeter la localisation'
                    : 'Approuver la localisation'}
                </span>
              </p>
            </div>
            {locationReviewModal.decision === 'reject' ? (
              <div className="space-y-2">
                <label htmlFor="location-review-reason" className="text-sm font-semibold text-gray-800">
                  Raison du rejet (obligatoire)
                </label>
                <textarea
                  id="location-review-reason"
                  value={locationReviewReason}
                  onChange={(event) => setLocationReviewReason(event.target.value)}
                  rows={4}
                  placeholder="Expliquez pourquoi la localisation doit être rejetée..."
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm text-gray-800 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-100"
                />
                <p className="text-xs text-gray-500">Minimum 3 caractères.</p>
              </div>
            ) : (
              <div className="space-y-2">
                <label htmlFor="location-review-note" className="text-sm font-semibold text-gray-800">
                  Note interne (optionnel)
                </label>
                <textarea
                  id="location-review-note"
                  value={locationReviewReason}
                  onChange={(event) => setLocationReviewReason(event.target.value)}
                  rows={3}
                  placeholder="Commentaire interne (facultatif)..."
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm text-gray-800 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 border-t px-4 py-3">
            <button
              type="button"
              onClick={closeLocationReviewModal}
              disabled={locationReviewLoading}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={submitLocationReview}
              disabled={locationReviewLoading}
              className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
                locationReviewModal.decision === 'reject'
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {locationReviewLoading
                ? 'Traitement...'
                : locationReviewModal.decision === 'reject'
                  ? 'Confirmer le rejet'
                  : 'Confirmer l’approbation'}
            </button>
          </div>
        </BaseModal>
      )}

      {/* Shop Location Timeline Modal */}
      {locationTimelineModal.open && locationTimelineModal.user && (
        <BaseModal
          isOpen={locationTimelineModal.open}
          onClose={closeLocationTimelineModal}
          size="lg"
          panelClassName="max-h-[85dvh] sm:max-w-3xl p-0"
          ariaLabel="Timeline localisation boutique"
        >
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div>
              <h3 className="text-lg font-bold text-gray-900">Timeline localisation</h3>
              <p className="text-xs text-gray-500">
                {locationTimelineModal.user.shopName || locationTimelineModal.user.name}
              </p>
            </div>
            <button type="button" onClick={closeLocationTimelineModal} className="text-gray-400 hover:text-gray-600">
              <XMarkIcon className="h-5 w-5" />
            </button>
          </div>
          <div className="overflow-y-auto p-4">
            {locationTimelineLoading ? (
              <p className="py-8 text-center text-sm text-gray-500">Chargement du timeline...</p>
            ) : locationTimelineEntries.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500">Aucun événement de localisation.</p>
            ) : (
              <div className="space-y-3">
                {locationTimelineEntries.map((entry) => {
                  const entryType = String(entry?.type || '');
                  const createdAt = formatDateTime(entry?.createdAt);
                  if (entryType === 'review_action') {
                    const reason = String(entry?.reason || entry?.details?.reason || '').trim();
                    const actorName = entry?.performedBy?.name || 'Admin';
                    return (
                      <div key={entry.id} className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`rounded-full px-2 py-1 text-xs font-semibold ${getActionColor(entry?.action)}`}>
                            {getActionLabel(entry?.action)}
                          </span>
                          <span className="text-xs text-gray-500">{createdAt}</span>
                        </div>
                        <p className="mt-2 text-xs text-indigo-900">
                          Par: <span className="font-semibold">{actorName}</span>
                        </p>
                        {reason ? (
                          <p className="mt-1 text-xs text-indigo-800">
                            Raison: <span className="italic">{reason}</span>
                          </p>
                        ) : null}
                      </div>
                    );
                  }

                  const coordinatesLabel = formatEntryCoordinates(entry?.coordinates);
                  const source = formatLocationSource(entry?.source);
                  return (
                    <div key={entry.id} className="rounded-xl border border-sky-100 bg-sky-50/50 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-sky-100 px-2 py-1 text-xs font-semibold text-sky-700">
                          {entryType === 'current_location' ? 'Position active' : 'Mise à jour GPS'}
                        </span>
                        <span className="text-xs text-gray-500">{createdAt}</span>
                      </div>
                      <p className="mt-2 text-xs font-semibold text-sky-900">{coordinatesLabel}</p>
                      <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-sky-700">
                        <span>Source: {source}</span>
                        {Number.isFinite(Number(entry?.accuracy)) ? (
                          <span>Précision: {Math.round(Number(entry.accuracy))}m</span>
                        ) : null}
                        {Number.isFinite(Number(entry?.trustScore)) ? (
                          <span>Score: {Math.round(Number(entry.trustScore))}%</span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </BaseModal>
      )}

      {/* Country Scope Modal */}
      {countryScopeModal.open && countryScopeModal.user && (
        <BaseModal
          isOpen={countryScopeModal.open}
          onClose={closeCountryScopeModal}
          size="md"
          panelClassName="max-h-[90dvh] sm:max-w-lg p-0"
          ariaLabel="Pays assignés à l'administrateur"
        >
          <div className="bg-[#fffaf5] border-b border-[#f0d9c6] px-6 py-4">
            <div className="flex items-start justify-between">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-[#ffe9d6]">
                  <GlobeAltIcon className="h-6 w-6 text-[#e85d00]" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-gray-900 mb-1">Pays assignés</h3>
                  <p className="text-sm text-gray-600">{countryScopeModal.user.name}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{countryScopeModal.user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeCountryScopeModal}
                className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-white/60 transition-colors"
                aria-label="Fermer"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <p className="text-sm font-semibold text-gray-600">
              Cochez les pays que cet admin peut gérer. Sans aucune sélection, il garde l’accès global à toute l’application.
            </p>
            <label className="flex items-center justify-between rounded-xl bg-gray-50 p-4 border border-gray-200 cursor-pointer">
              <span className="font-bold text-gray-800">Accès global — tous les pays</span>
              <input
                type="checkbox"
                checked={countryScopeSelected.length === 0}
                onChange={() => setCountryScopeSelected([])}
                className="h-5 w-5 accent-[#e85d00]"
              />
            </label>
            <div className="space-y-2">
              {countryScopeOptions.map((country) => (
                <label key={country.id} className="flex items-center justify-between rounded-xl border border-gray-200 p-3 cursor-pointer transition hover:border-[#e85d00]">
                  <span className="font-semibold text-gray-800">{country.flag} {country.name}</span>
                  <input
                    type="checkbox"
                    checked={countryScopeSelected.includes(country.id)}
                    onChange={() => toggleCountryScope(country.id)}
                    className="h-5 w-5 accent-[#e85d00]"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-gray-100 px-6 py-4">
            <button
              type="button"
              onClick={closeCountryScopeModal}
              className="min-h-11 rounded-xl border border-gray-200 px-4 font-bold text-gray-600"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={saveCountryScope}
              disabled={countryScopeSaving}
              className="min-h-11 rounded-xl bg-[#e85d00] px-5 font-black text-white disabled:opacity-50"
            >
              {countryScopeSaving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </BaseModal>
      )}

      {/* Audit Log Modal */}
      {auditModal.open && (auditModal.user || auditModal.mode === 'founder') && (
        <BaseModal
          isOpen={auditModal.open}
          onClose={closeAuditModal}
          size="lg"
          panelClassName="max-h-[80dvh] sm:max-w-2xl p-0"
          ariaLabel="Historique des actions"
        >
            <div className="flex items-center justify-between border-b px-4 py-3 flex-shrink-0">
              <div>
                <h3 className="text-lg font-bold text-gray-900">
                  {auditModal.mode === 'founder' ? 'Timeline global (Founder)' : 'Historique des actions'}
                </h3>
                {auditModal.mode === 'founder' ? (
                  <p className="text-xs text-gray-500">Journal global des actions sensibles</p>
                ) : (
                  <p className="text-xs text-gray-500">{auditModal.user.name} ({auditModal.user.email})</p>
                )}
              </div>
              <button type="button" onClick={closeAuditModal} className="text-gray-400 hover:text-gray-600">
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {auditModal.mode === 'founder' ? (
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  {FOUNDER_AUDIT_FILTERS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => handleFounderAuditFilterChange(option.value)}
                      disabled={auditLoading}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        auditFilter === option.value
                          ? 'bg-neutral-900 text-white'
                          : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                      } disabled:opacity-60`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : null}
              {auditLoading ? (
                <p className="text-sm text-gray-500 text-center py-8">Chargement...</p>
              ) : auditLogs.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8">Aucune action enregistrée.</p>
              ) : (
                <div className="space-y-3">
                  {auditLogs.map((log) => (
                    <div key={log.id || log._id} className="rounded-xl border border-gray-100 p-3 hover:bg-gray-50">
                      {(() => {
                        const actionKey = log.action || log.actionType || '';
                        const details = log.details || {};
                        const previousValue = log.previousValue || {};
                        const nextValue = log.newValue || {};
                        const actor = log.performedBy || details.performedBy || null;
                        const targetUser = log.targetUser || null;
                        return (
                          <>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-semibold px-2 py-1 rounded-full ${getActionColor(actionKey)}`}>
                            {getActionLabel(actionKey)}
                          </span>
                        </div>
                        <span className="text-xs text-gray-400">{formatDate(log.createdAt)}</span>
                      </div>
                      <div className="text-xs text-gray-600 space-y-1">
                        {actor && (
                          <p>
                            <span className="font-semibold">Par:</span> {actor.name} ({actor.email})
                          </p>
                        )}
                        {targetUser && (
                          <p>
                            <span className="font-semibold">Cible:</span> {targetUser.name} ({targetUser.email})
                          </p>
                        )}
                        {details?.restrictionType && (
                          <p>
                            <span className="font-semibold">Restriction:</span> {details.restrictionLabel || details.restrictionType}
                          </p>
                        )}
                        {(details?.reason || nextValue?.lockReason) && (
                          <p className="italic text-gray-500">
                            <span className="font-semibold not-italic">Raison:</span> {details.reason || nextValue.lockReason}
                          </p>
                        )}
                        {(details?.previousRole || previousValue?.role) && (
                          <p>
                            <span className="font-semibold">Rôle:</span> {details.previousRole || previousValue.role} → {details.newRole || nextValue.role}
                          </p>
                        )}
                        {details?.previousType && (
                          <p>
                            <span className="font-semibold">Type de compte:</span> {log.details.previousType === 'shop' ? 'Boutique' : 'Particulier'} → {log.details.newType === 'shop' ? 'Boutique' : 'Particulier'}
                          </p>
                        )}
                        {log.details?.shopName && (
                          <p>
                            <span className="font-semibold">Nom boutique:</span> {log.details.shopName}
                          </p>
                        )}
                        {log.details?.shopAddress && (
                          <p>
                            <span className="font-semibold">Adresse boutique:</span> {log.details.shopAddress}
                          </p>
                        )}
                        {log.details?.startDate && (
                          <p>
                            <span className="font-semibold">Début:</span> {formatDate(log.details.startDate)}
                          </p>
                        )}
                        {log.details?.endDate && (
                          <p>
                            <span className="font-semibold">Fin:</span> {formatDate(log.details.endDate)}
                          </p>
                        )}
                        {(log.ipAddress || log.ip) && (
                          <p className="text-gray-400">
                            <span className="font-semibold">IP:</span> {log.ipAddress || log.ip}
                          </p>
                        )}
                        {log.device && (
                          <p className="text-gray-400">
                            <span className="font-semibold">Device:</span> {log.device}
                          </p>
                        )}
                      </div>
                          </>
                        );
                      })()}
                    </div>
                  ))}
                </div>
              )}
            </div>
            {auditTotalPages > 1 && (
              <div className="flex items-center justify-center gap-2 border-t px-4 py-3 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => loadAuditPage(auditPage - 1)}
                  disabled={auditPage <= 1 || auditLoading}
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Précédent
                </button>
                <span className="text-xs text-gray-600">Page {auditPage} / {auditTotalPages}</span>
                <button
                  type="button"
                  onClick={() => loadAuditPage(auditPage + 1)}
                  disabled={auditPage >= auditTotalPages || auditLoading}
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Suivant
                </button>
              </div>
            )}
        </BaseModal>
      )}

    </div>
  );
}
