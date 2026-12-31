import { useSearchParams } from 'react-router-dom';
import { AdminOpsShell, AdminOpsMetrics, AdminOpsPriority, AdminOpsTabs, AdminOpsButton } from '../components/admin/AdminOperationsSurface';
import '../components/admin/adminLogistics.css';
import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api from '../services/api';
import { ArrowPathIcon, ArrowTopRightOnSquareIcon, CheckCircleIcon, CheckIcon, ExclamationCircleIcon, MagnifyingGlassIcon, PencilSquareIcon, PhoneIcon, PlusIcon, TrashIcon, TruckIcon, UserMinusIcon, UserPlusIcon, UsersIcon, XCircleIcon } from '@heroicons/react/24/outline';
import AuthContext from '../context/AuthContext';
import { useAppSettings } from '../context/AppSettingsContext';
import { resolveDeliveryGuyProfileImage } from '../utils/deliveryGuyAvatar';

export default function AdminDeliveryGuys() {
  const { user } = useContext(AuthContext);
  const { cities, communes } = useAppSettings();
  const isAdmin = user?.role === 'admin' || user?.role === 'founder';
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [formState, setFormState] = useState({
    name: '',
    photoUrl: '',
    phone: '',
    active: true,
    cityId: '',
    communes: [],
    vehicleType: '',
    notes: ''
  });
  const [params,setParams] = useSearchParams();
  const applicationIdFromUrl=params.get('applicationId')||'';
  const [section, setSection] = useState((params.get('tab')==='applications'||applicationIdFromUrl)?'applications':'couriers');
  useEffect(()=>{if(params.get('tab')==='applications'||applicationIdFromUrl)setSection('applications')},[params,applicationIdFromUrl]);
  const [editingId, setEditingId] = useState(null);
  const [searchDraft, setSearchDraft] = useState('');
  const [searchValue, setSearchValue] = useState('');
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 });
  const [cityFilter, setCityFilter] = useState('');
  const [communeFilter, setCommuneFilter] = useState('');
  const [managers, setManagers] = useState([]);
  const [loadingManagers, setLoadingManagers] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [foundUsers, setFoundUsers] = useState([]);
  const [managerMessage, setManagerMessage] = useState('');
  const [managerBusyId, setManagerBusyId] = useState('');
  const [applications, setApplications] = useState([]);
  useEffect(()=>{if(applicationIdFromUrl&&applications.length)document.getElementById('application-'+applicationIdFromUrl)?.scrollIntoView({block:'center'})},[applicationIdFromUrl,applications]);
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [applicationBusyId, setApplicationBusyId] = useState('');
  const [reviewNotes, setReviewNotes] = useState({});

  const summary = items.reduce(
    (acc, item) => {
      acc.total += 1;
      if (item.isActive ?? item.active) acc.active += 1;
      const stats = item.stats || {};
      acc.assigned += Number(stats.totalAssigned || 0);
      acc.delivering += Number(stats.delivering || 0);
      acc.delivered += Number(stats.delivered || 0);
      return acc;
    },
    { total: 0, active: 0, assigned: 0, delivering: 0, delivered: 0 }
  );
  summary.inactive = Math.max(0, summary.total - summary.active);

  const cityOptions = useMemo(
    () =>
      (Array.isArray(cities) ? cities : [])
        .filter((entry) => entry?.isActive !== false)
        .map((entry) => ({ id: entry._id, name: entry.name })),
    [cities]
  );
  const communeOptions = useMemo(() => {
    const activeCommunes = (Array.isArray(communes) ? communes : []).filter((entry) => entry?.isActive !== false);
    if (!formState.cityId) return activeCommunes;
    return activeCommunes.filter((entry) => String(entry.cityId?._id || entry.cityId || '') === String(formState.cityId));
  }, [communes, formState.cityId]);
  const listCommuneOptions = useMemo(() => {
    const activeCommunes = (Array.isArray(communes) ? communes : []).filter((entry) => entry?.isActive !== false);
    if (!cityFilter) return activeCommunes;
    return activeCommunes.filter((entry) => String(entry.cityId?._id || entry.cityId || '') === String(cityFilter));
  }, [communes, cityFilter]);

  const loadDeliveryGuys = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('page', page);
      params.set('limit', 12);
      if (searchValue) params.set('search', searchValue);
      if (cityFilter) params.set('cityId', cityFilter);
      if (communeFilter) params.set('communeId', communeFilter);
      const { data } = await api.get(`/admin/delivery-guys?${params.toString()}`);
      const list = Array.isArray(data) ? data : data?.items || [];
      setItems(list);
      setMeta({
        total: data?.total ?? list.length,
        totalPages: data?.totalPages ?? 1
      });
      if (data?.page && data.page !== page) {
        setPage(data.page);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Impossible de charger les livreurs.');
      setMeta({ total: 0, totalPages: 1 });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDeliveryGuys();
  }, [page, searchValue, cityFilter, communeFilter]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setSearchValue(searchDraft.trim());
    }, 300);
    return () => clearTimeout(handler);
  }, [searchDraft]);

  useEffect(() => {
    setPage(1);
  }, [searchValue, cityFilter, communeFilter]);

  useEffect(() => {
    if (!managerMessage) return;
    const timer = setTimeout(() => setManagerMessage(''), 3000);
    return () => clearTimeout(timer);
  }, [managerMessage]);

  const managerIds = useMemo(() => new Set(managers.map((m) => String(m.id || m._id))), [managers]);

  const loadManagers = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingManagers(true);
    try {
      const { data } = await api.get('/admin/delivery-managers');
      setManagers(Array.isArray(data?.managers) ? data.managers : []);
    } catch (err) {
      console.error('Load delivery managers error:', err);
      setManagers([]);
    } finally {
      setLoadingManagers(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (section === 'access') loadManagers();
  }, [loadManagers, section]);

  const loadApplications = useCallback(async () => {
    setApplicationsLoading(true);
    try {
      const { data } = await api.get('/admin/delivery-guy-applications',{skipCache:true,params:applicationIdFromUrl?{applicationId:applicationIdFromUrl}:{status:'pending'}});
      setApplications(Array.isArray(data?.applications) ? data.applications : []);
    } catch (err) {
      setError(err.response?.data?.message || 'Impossible de charger les candidatures livreur.');
      setApplications([]);
    } finally {
      setApplicationsLoading(false);
    }
  }, [applicationIdFromUrl]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const reviewApplication = async (applicationId, decision) => {
    const reviewNote = String(reviewNotes[applicationId] || '').trim();
    if (decision === 'reject' && !reviewNote) {
      setError('Ajoutez un motif avant de refuser la candidature.');
      return;
    }
    setApplicationBusyId(applicationId);
    setError('');
    try {
      const { data } = await api.patch(`/admin/delivery-guy-applications/${applicationId}/review`, {
        decision,
        reviewNote
      });
      setManagerMessage(data?.message || 'Candidature traitée.');
      await Promise.all([loadApplications(), loadDeliveryGuys()]);
    } catch (err) {
      setError(err.response?.data?.message || 'Impossible de traiter cette candidature.');
    } finally {
      setApplicationBusyId('');
    }
  };

  const resetForm = () => {
    setFormState({
      name: '',
      photoUrl: '',
      phone: '',
      active: true,
      cityId: '',
      communes: [],
      vehicleType: '',
      notes: ''
    });
    setEditingId(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formState.name.trim()) return;
    setSaving(true);
    setError('');
    try {
      if (editingId) {
        await api.patch(`/admin/delivery-guys/${editingId}`, {
          fullName: formState.name.trim(),
          photoUrl: String(formState.photoUrl || '').trim(),
          phone: formState.phone.trim(),
          active: formState.active,
          cityId: formState.cityId || null,
          communes: formState.communes,
          vehicleType: formState.vehicleType || '',
          notes: formState.notes || ''
        });
      } else {
        await api.post('/admin/delivery-guys', {
          fullName: formState.name.trim(),
          photoUrl: String(formState.photoUrl || '').trim(),
          phone: formState.phone.trim(),
          active: formState.active,
          cityId: formState.cityId || null,
          communes: formState.communes,
          vehicleType: formState.vehicleType || '',
          notes: formState.notes || ''
        });
      }
      await loadDeliveryGuys();
      resetForm();
      setSection('couriers');
    } catch (err) {
      setError(err.response?.data?.message || "Impossible d'enregistrer le livreur.");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (deliveryGuy) => {
    setSection('form');
    setEditingId(deliveryGuy._id);
    setFormState({
      name: deliveryGuy.fullName || deliveryGuy.name || '',
      photoUrl: deliveryGuy.profileImage || deliveryGuy.photoUrl || '',
      phone: deliveryGuy.phone || '',
      active: Boolean(deliveryGuy.isActive ?? deliveryGuy.active),
      cityId: deliveryGuy.cityId?._id || deliveryGuy.cityId || '',
      communes: Array.isArray(deliveryGuy.communes)
        ? deliveryGuy.communes.map((entry) => entry?._id || entry).filter(Boolean)
        : [],
      vehicleType: deliveryGuy.vehicleType || '',
      notes: deliveryGuy.notes || ''
    });
  };

  const handleDelete = async (id) => {
    if (!id) return;
    setSaving(true);
    setError('');
    try {
      await api.delete(`/admin/delivery-guys/${id}`);
      await loadDeliveryGuys();
      if (editingId === id) {
        resetForm();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Impossible de supprimer le livreur.');
    } finally {
      setSaving(false);
    }
  };

  const handleSearchUsers = async () => {
    if (!userSearchQuery.trim()) return;
    setSearchingUsers(true);
    try {
      const { data } = await api.get(
        `/admin/users?search=${encodeURIComponent(userSearchQuery.trim())}&limit=10`
      );
      const users = Array.isArray(data) ? data.filter((u) => u.role !== 'admin' && u.role !== 'founder') : [];
      setFoundUsers(users);
    } catch (err) {
      console.error('MagnifyingGlassIcon users error:', err);
      setFoundUsers([]);
    } finally {
      setSearchingUsers(false);
    }
  };

  const handleToggleManager = async (userId) => {
    if (!userId || typeof userId !== 'string') return;
    if (!/^[0-9a-fA-F]{24}$/.test(userId)) {
      setManagerMessage('Identifiant utilisateur invalide.');
      return;
    }
    setManagerBusyId(userId);
    try {
      const { data } = await api.patch(`/admin/delivery-managers/${userId}/toggle`);
      setManagerMessage(data?.message || 'Statut mis à jour.');
      await loadManagers();
      setFoundUsers([]);
      setUserSearchQuery('');
    } catch (err) {
      setManagerMessage(err.response?.data?.message || 'Erreur lors de la mise à jour.');
    } finally {
      setManagerBusyId('');
    }
  };

  return (
    <AdminOpsShell page="delivery-guys" className="admin-logistics" title="Gestion des livreurs" description="Pilotez le réseau de livraison et les nouvelles candidatures." actions={<AdminOpsButton primary onClick={()=>{resetForm();setSection('form')}}>Ajouter un livreur</AdminOpsButton>}>
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <AdminOpsMetrics items={[
        {label:'Livreurs enregistrés',value:loading||error?'—':meta.total,detail:'Total du filtre'},
        {label:'Actifs',value:loading||error?'—':summary.active,detail:'Sur cette page',tone:'green'},
        {label:'En livraison',value:loading||error?'—':summary.delivering,detail:'Sur cette page'},
        {label:'Candidatures',value:applicationsLoading?'—':applications.length,detail:'En attente',tone:'amber',onClick:()=>setSection('applications'),active:section==='applications'}
      ]}/>
      {applications.length>0 && <AdminOpsPriority title={`${applications.length} candidature(s) à examiner`} description="Vérifiez les pièces avant d’activer un livreur." action="Examiner" onClick={()=>setSection('applications')}/>}
      <AdminOpsTabs label="Gestion des livreurs" value={section} onChange={setSection} items={[
        {value:'couriers',label:'Livreurs'},{value:'applications',label:'Candidatures'},{value:'form',label:editingId?'Modifier':'Ajouter'}, ...(isAdmin?[{value:'access',label:'Accès gestion'}]:[])
      ]}/>
      {section==='applications'&&applicationIdFromUrl&&<button className="min-h-11 text-sm font-semibold text-orange-700" onClick={()=>setParams(prev=>{const next=new URLSearchParams(prev);next.delete('applicationId');return next},{replace:true})}>Retour aux candidatures</button>}
      {section==='applications' && (
      <section className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-800">
              Candidatures livreur
            </h2>
            <p className="mt-1 text-xs text-gray-500">
              Vérifiez que l’identité, le numéro, le véhicule, la plaque et le permis correspondent.
            </p>
          </div>
          <span className="rounded-full bg-orange-100 px-3 py-1 text-xs font-black text-orange-800">
            {applications.length} en attente
          </span>
        </div>

        {applicationsLoading ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-gray-500">
            <ArrowPathIcon className="h-4 w-4 animate-spin" /> Chargement des candidatures…
          </p>
        ) : applications.length === 0 ? (
          <p className="mt-4 rounded-xl bg-gray-50 px-4 py-5 text-center text-sm text-gray-500">
            Aucune candidature en attente.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            {applications.map((application) => {
              const applicationId = String(application._id);
              const busy = applicationBusyId === applicationId;
              const documents = [
                ['Identité recto', application.identityFrontUrl],
                ['Identité verso', application.identityBackUrl],
                ['Véhicule', application.vehiclePhotoUrl],
                ['Plaque', application.platePhotoUrl],
                ['Permis', application.driverLicensePhotoUrl]
              ].filter(([, url]) => Boolean(url));
              return (
                <article id={'application-'+applicationId} key={applicationId} className={'rounded-2xl border border-gray-200 p-4 '+(applicationIdFromUrl===applicationId?'ring-2 ring-orange-500':'')}>
                  <div className="flex flex-wrap justify-between gap-3">
                    <div>
                      <p className="font-black text-gray-950">{application.fullName}</p>
                      <p className="mt-1 text-xs text-gray-500">
                        {application.user?.email || 'Email non renseigné'} · {application.phone}
                      </p>
                    </div>
                    <p className="text-xs font-semibold text-gray-500">
                      {new Date(application.createdAt).toLocaleDateString('fr-FR')}
                    </p>
                  </div>

                  <div className="mt-3 grid gap-2 rounded-xl bg-gray-50 p-3 text-xs sm:grid-cols-2">
                    <p>
                      <strong>Pièce :</strong>{' '}
                      {application.identityType === 'passport'
                        ? 'Passeport'
                        : application.identityType === 'driver_license'
                          ? 'Permis de conduire'
                          : 'CNI'}{' '}
                      · {application.identityNumber}
                    </p>
                    <p><strong>Numéro à son nom :</strong> {application.phoneRegisteredInOwnName ? 'Oui' : 'Non'}</p>
                    <p><strong>Véhicule :</strong> {application.vehicleBrand} {application.vehicleModel} · {application.vehicleColor}</p>
                    <p><strong>Plaque :</strong> {application.plateNumber}</p>
                    <p>
                      <strong>Propriétaire :</strong>{' '}
                      {application.vehicleOwnership === 'self' || !application.vehicleOwnerName
                        ? 'Le candidat'
                        : `${application.vehicleOwnerName} · ${application.vehicleOwnerPhone}`}
                    </p>
                    <p><strong>Permis :</strong> {application.driverLicenseNumber || 'Non fourni (optionnel)'}</p>
                    <p><strong>Acheter pour moi :</strong> {application.buyForMeOptIn ? 'Accepté' : 'Refusé'}</p>
                    <p><strong>Ville :</strong> {application.serviceCity}</p>
                    <p className="sm:col-span-2">
                      <strong>Urgence :</strong> {application.emergencyContactName} · {application.emergencyContactRelationship || 'Lien non précisé'} · {application.emergencyContactPhone}
                      {application.emergencyContactUser ? (
                        <span className="ml-2 inline-flex rounded-full bg-emerald-100 px-2 py-0.5 font-black text-emerald-800">
                          Compte HDMarket lié : {application.emergencyContactUser.name}
                        </span>
                      ) : (
                        <span className="ml-2 inline-flex rounded-full bg-gray-200 px-2 py-0.5 font-bold text-gray-600">
                          Aucun compte lié
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {documents.map(([label, url]) => (
                      <a
                        key={label}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-gray-200 px-3 text-xs font-bold text-gray-700 hover:border-orange-300 hover:text-orange-700"
                      >
                        {label}<ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                      </a>
                    ))}
                  </div>

                  {application.applicantNote ? (
                    <p className="mt-3 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                      {application.applicantNote}
                    </p>
                  ) : null}

                  <textarea
                    rows={2}
                    value={reviewNotes[applicationId] || ''}
                    onChange={(event) => setReviewNotes((previous) => ({
                      ...previous,
                      [applicationId]: event.target.value
                    }))}
                    placeholder="Note interne ou motif obligatoire en cas de refus"
                    className="mt-3 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-orange-400"
                  />
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => reviewApplication(applicationId, 'approve')}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-black text-white disabled:opacity-60"
                    >
                      {busy ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <CheckCircleIcon className="h-4 w-4" />}
                      Approuver et activer
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => reviewApplication(applicationId, 'reject')}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-black text-red-700 disabled:opacity-60"
                    >
                      <XCircleIcon className="h-4 w-4" /> Refuser
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>)}

      {isAdmin && section==='access' && (
        <section className="rounded-2xl border border-amber-100 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600">
              <UsersIcon className="h-[18px] w-[18px]" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">
                Accès gestion des livreurs
              </h2>
              <p className="text-xs text-gray-500">
                Autorisez un utilisateur à gérer la page des livreurs.
              </p>
            </div>
          </div>

          {managerMessage && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <ExclamationCircleIcon className="h-4 w-4" />
              {managerMessage}
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              placeholder="Rechercher un utilisateur (nom, email, téléphone)..."
              value={userSearchQuery}
              onChange={(e) => setUserSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearchUsers()}
              className="flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-amber-500 focus:border-transparent"
            />
            <button
              type="button"
              onClick={handleSearchUsers}
              disabled={searchingUsers || !userSearchQuery.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              <MagnifyingGlassIcon className="h-3.5 w-3.5" />
              Rechercher
            </button>
          </div>

          {foundUsers.length > 0 && (
            <div className="space-y-2">
              {foundUsers.map((userItem) => {
                const id = userItem._id || userItem.id;
                const isManagerUser = managerIds.has(String(id));
                const isBusy = managerBusyId === String(id);
                return (
                  <div
                    key={id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-100 bg-gray-50 p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{userItem.name}</p>
                      <p className="text-xs text-gray-500 truncate">
                        {userItem.email} · {userItem.phone}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleManager(String(id))}
                      disabled={isBusy}
                      className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-70 ${
                        isManagerUser
                          ? 'bg-red-600 text-white hover:bg-red-700'
                          : 'bg-amber-600 text-white hover:bg-amber-700'
                      }`}
                    >
                      {isBusy ? (
                        <ArrowPathIcon className="animate-spin h-3.5 w-3.5" />
                      ) : isManagerUser ? (
                        <UserMinusIcon className="h-3.5 w-3.5" />
                      ) : (
                        <UserPlusIcon className="h-3.5 w-3.5" />
                      )}
                      {isBusy ? 'Traitement...' : isManagerUser ? 'Retirer' : 'Ajouter'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="border-t border-gray-100 pt-4">
            <p className="text-xs font-semibold text-gray-500 mb-2">
              Gestionnaires actuels ({managers.length})
            </p>
            {loadingManagers ? (
              <p className="text-sm text-gray-500">Chargement…</p>
            ) : managers.length === 0 ? (
              <p className="text-sm text-gray-500">Aucun gestionnaire pour le moment.</p>
            ) : (
              <div className="space-y-2">
                {managers.map((manager) => (
                  <div
                    key={manager.id || manager._id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-100 bg-white p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{manager.name}</p>
                      <p className="text-xs text-gray-500 truncate">
                        {manager.email} · {manager.phone}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleManager(String(manager.id || manager._id))}
                      disabled={managerBusyId === String(manager.id || manager._id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-70"
                    >
                      {managerBusyId === String(manager.id || manager._id) ? (
                        <ArrowPathIcon className="animate-spin h-3.5 w-3.5" />
                      ) : (
                        <UserMinusIcon className="h-3.5 w-3.5" />
                      )}
                      {managerBusyId === String(manager.id || manager._id) ? 'Traitement...' : 'Retirer'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {section==='form' && <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">
          {editingId ? 'Modifier un livreur' : 'Ajouter un livreur'}
        </h2>
        <form className="mt-4 grid gap-4 md:grid-cols-[1.2fr_1fr_1.2fr_auto]" onSubmit={handleSubmit}>
          <div>
            <label className="text-xs font-semibold uppercase text-gray-500">Nom</label>
            <input
              type="text"
              value={formState.name}
              onChange={(e) => setFormState((prev) => ({ ...prev, name: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
              placeholder="Ex: Jean K."
            />
          </div>
          <div>
            <label className="text-xs font-semibold uppercase text-gray-500">Téléphone</label>
            <div className="mt-1 flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-neutral-500">
              <PhoneIcon className="text-gray-400 h-3.5 w-3.5" />
              <input
                type="text"
                value={formState.phone}
                onChange={(e) => setFormState((prev) => ({ ...prev, phone: e.target.value }))}
                className="w-full border-none p-0 text-sm focus:outline-none"
                placeholder="06 000 00 00"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase text-gray-500">Photo profil (URL)</label>
            <input
              type="text"
              value={formState.photoUrl}
              onChange={(e) => setFormState((prev) => ({ ...prev, photoUrl: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
              placeholder="https://..."
            />
          </div>
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-sm text-gray-600">
              <input
                type="checkbox"
                checked={formState.active}
                onChange={(e) => setFormState((prev) => ({ ...prev, active: e.target.checked }))}
                className="h-4 w-4 rounded border-gray-300 text-neutral-600 focus:ring-neutral-500"
              />
              Actif
            </label>
            <button
              type="submit"
              disabled={saving || !formState.name.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-neutral-600 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-50"
            >
              {editingId ? <CheckIcon className="h-4 w-4" /> : <PlusIcon className="h-4 w-4" />}
              {editingId ? 'Mettre à jour' : 'Ajouter'}
            </button>
          </div>
          <div className="md:col-span-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold uppercase text-gray-500">Ville</label>
              <select
                value={formState.cityId}
                onChange={(e) => {
                  const value = e.target.value;
                  setFormState((prev) => ({ ...prev, cityId: value, communes: [] }));
                }}
                className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
              >
                <option value="">Aucune</option>
                {cityOptions.map((city) => (
                  <option key={city.id || city.name} value={city.id}>
                    {city.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase text-gray-500">Type véhicule</label>
              <select
                value={formState.vehicleType}
                onChange={(e) => setFormState((prev) => ({ ...prev, vehicleType: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
              >
                <option value="">Non précisé</option>
                <option value="bike">Vélo</option>
                <option value="motorcycle">Moto</option>
                <option value="car">Voiture</option>
                <option value="van">Fourgonnette</option>
                <option value="truck">Camion</option>
                <option value="other">Autre</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold uppercase text-gray-500">Communes assignées</label>
              <select
                multiple
                value={formState.communes}
                onChange={(e) => {
                  const values = Array.from(e.target.selectedOptions || []).map((opt) => opt.value);
                  setFormState((prev) => ({ ...prev, communes: values }));
                }}
                className="mt-1 h-28 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
              >
                {communeOptions.map((commune) => (
                  <option key={commune._id} value={commune._id}>
                    {commune.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold uppercase text-gray-500">Notes</label>
              <textarea
                value={formState.notes}
                onChange={(e) => setFormState((prev) => ({ ...prev, notes: e.target.value }))}
                rows={2}
                className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm"
                placeholder="Instructions opérationnelles"
              />
            </div>
          </div>
        </form>
      </section>}

      {section==='couriers' && <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Livreurs</h2>
            <span className="text-sm text-gray-500 tabular-nums">{meta.total} enregistré(s)</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
            <select
              value={cityFilter}
              onChange={(e) => {
                setCityFilter(e.target.value);
                setCommuneFilter('');
              }}
              className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm text-gray-800 focus:border-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-400/30 sm:w-auto sm:min-w-[140px]"
              aria-label="Filtrer par ville"
            >
              <option value="">Ville (toutes)</option>
              {cityOptions.map((city) => (
                <option key={`filter-${city.id || city.name}`} value={city.id}>
                  {city.name}
                </option>
              ))}
            </select>
            <select
              value={communeFilter}
              onChange={(e) => setCommuneFilter(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm text-gray-800 focus:border-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-400/30 sm:w-auto sm:min-w-[140px]"
              aria-label="Filtrer par commune"
            >
              <option value="">Commune (toutes)</option>
              {listCommuneOptions.map((commune) => (
                <option key={`filter-commune-${commune._id}`} value={commune._id}>
                  {commune.name}
                </option>
              ))}
            </select>
            <div className="relative w-full sm:w-56">
              <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 h-[18px] w-[18px]" aria-hidden />
              <input
                type="search"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-gray-200 py-2.5 pl-10 pr-4 text-sm text-gray-800 placeholder:text-gray-400 focus:border-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-400/30 sm:pl-9"
                placeholder="Rechercher un livreur"
                aria-label="Rechercher un livreur"
              />
            </div>
          </div>
        </div>
        {loading ? (
          <p className="mt-4 text-sm text-gray-500">Chargement des livreurs…</p>
        ) : items.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500">Aucun livreur enregistré pour le moment.</p>
        ) : (
          <div className="mt-4 divide-y divide-gray-100">
            {items.map((deliveryGuy) => (
              <div
                key={deliveryGuy._id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="flex items-start gap-3">
                  <div className="h-11 w-11 overflow-hidden rounded-full bg-gray-100 ring-1 ring-gray-200">
                    {resolveDeliveryGuyProfileImage(deliveryGuy) ? (
                      <img
                        src={resolveDeliveryGuyProfileImage(deliveryGuy)}
                        alt={deliveryGuy.fullName || deliveryGuy.name || 'Livreur'}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-sm font-semibold text-gray-500">
                        {String(deliveryGuy.fullName || deliveryGuy.name || 'L').charAt(0).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-gray-900">{deliveryGuy.fullName || deliveryGuy.name}</p>
                    <p className="text-xs text-gray-500">{deliveryGuy.phone || 'Téléphone non renseigné'}</p>
                    <p className="text-xs text-gray-500">
                      {deliveryGuy.cityId?.name || 'Ville non assignée'}
                      {Array.isArray(deliveryGuy.communes) && deliveryGuy.communes.length > 0
                        ? ` · ${deliveryGuy.communes
                            .map((entry) => entry?.name || '')
                            .filter(Boolean)
                            .join(', ')}`
                        : ''}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
                      <span className="rounded-full bg-gray-100 px-2 py-0.5">
                        Assignées: {deliveryGuy.stats?.totalAssigned || 0}
                      </span>
                      <span className="rounded-full bg-neutral-100/70 px-2 py-0.5 text-neutral-700">
                        En cours: {deliveryGuy.stats?.delivering || 0}
                      </span>
                      <span className="rounded-full bg-emerald-100/70 px-2 py-0.5 text-emerald-700">
                        Livrées: {deliveryGuy.stats?.delivered || 0}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                      (deliveryGuy.isActive ?? deliveryGuy.active) ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'
                    }`}
                  >
                    {(deliveryGuy.isActive ?? deliveryGuy.active) ? 'Actif' : 'Inactif'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleEdit(deliveryGuy)}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    <PencilSquareIcon className="h-3.5 w-3.5" />
                    Modifier
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(deliveryGuy._id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                    Supprimer
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {meta.totalPages > 1 && (
          <div className="mt-4 flex flex-col gap-3 border-t border-gray-100 pt-4 text-xs text-gray-500 sm:flex-row sm:items-center sm:justify-between">
            <p>
              Page {page} sur {meta.totalPages} — {meta.total} livreur{meta.total > 1 ? 's' : ''}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                disabled={page <= 1}
                className="rounded-full border border-gray-300 px-3 py-1 font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Précédent
              </button>
              <button
                type="button"
                onClick={() => setPage((prev) => Math.min(meta.totalPages, prev + 1))}
                disabled={page >= meta.totalPages}
                className="rounded-full border border-gray-300 px-3 py-1 font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Suivant
              </button>
            </div>
          </div>
        )}
      </section>}
    </AdminOpsShell>
  );
}
