import RoutePageSkeleton from '../components/RoutePageSkeleton';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeftIcon, ArrowPathIcon, ArrowUpTrayIcon, BuildingStorefrontIcon, ChartBarIcon, CheckCircleIcon, CheckIcon, ClockIcon, CursorArrowRaysIcon, EyeIcon, HeartIcon, PlayIcon, PlusIcon, ShoppingCartIcon, TrashIcon, WifiIcon, XCircleIcon } from '@heroicons/react/24/outline';
import api, { isApiCanceledError } from '../services/api';
import VideoAudioEditor from '../components/VideoAudioEditor';
import AuthContext from '../context/AuthContext';
import { useAppSettings } from '../context/AppSettingsContext';
import { useToast } from '../context/ToastContext';
import {
  getVideoFileValidationError,
  getVideoUploadErrorMessage
} from '../utils/videoUploadErrors';
import {
  discardResumableProductVideoUpload,
  runSequentialVideoUploadQueue,
  uploadResumableProductVideo
} from '../services/resumableProductVideoUpload';

const statusStyles = {
  approved: 'bg-emerald-100 text-emerald-700',
  pending: 'bg-amber-100 text-amber-700',
  rejected: 'bg-rose-100 text-rose-700',
  hidden: 'bg-neutral-200 text-neutral-700',
  deleted: 'bg-neutral-200 text-neutral-500'
};

const statusLabels = {
  approved: 'Publiée',
  pending: 'En modération',
  rejected: 'Refusée',
  hidden: 'Masquée',
  deleted: 'Supprimée'
};

const readDuration = (file) =>
  new Promise((resolve, reject) => {
    const element = document.createElement('video');
    const url = URL.createObjectURL(file);
    const finish = (duration) => {
      clearTimeout(timeout);
      element.onloadedmetadata = null;
      element.onerror = null;
      element.removeAttribute('src');
      URL.revokeObjectURL(url);
      if (Number.isFinite(duration) && duration > 0) resolve(duration);
      else reject(new Error('Durée de la vidéo illisible.'));
    };
    const timeout = window.setTimeout(() => finish(0), 15000);
    element.preload = 'metadata';
    element.onloadedmetadata = () => finish(element.duration);
    element.onerror = () => finish(0);
    element.src = url;
  });

function Metric({ icon: Icon, label, value, accent = 'text-neutral-900 dark:text-white' }) {
  return (
    <div className="min-w-0 rounded-xl border border-[#e6e1da] bg-white p-3 dark:border-white/10 dark:bg-neutral-900">
      <div className="flex min-w-0 items-start gap-2 text-xs font-medium leading-snug text-neutral-600 dark:text-neutral-300"><Icon aria-hidden="true" className="size-4 shrink-0 text-[#ad4600] dark:text-orange-400" /> <span className="min-w-0 break-words">{label}</span></div>
      <p className={`mt-1.5 break-words text-xl font-bold tabular-nums sm:text-2xl ${accent}`}>{value}</p>
    </div>
  );
}

function FeedbackAlert({ feedback }) {
  if (!feedback?.message) return null;
  const presentation = {
    success: {
      icon: CheckCircleIcon,
      className: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200'
    },
    error: {
      icon: XCircleIcon,
      className: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-200'
    },
    info: {
      icon: ClockIcon,
      className: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-500/25 dark:bg-sky-500/10 dark:text-sky-200'
    }
  }[feedback.type] || {};
  const Icon = presentation.icon || ClockIcon;
  return (
    <div
      role={feedback.type === 'error' ? 'alert' : 'status'}
      aria-live="polite"
      className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs font-bold leading-5 ${presentation.className || ''}`}
    >
      <Icon className="mt-0.5 shrink-0 h-[17px] w-[17px]" />
      <span>{feedback.message}</span>
    </div>
  );
}

function SellerVideoPlayer({ video }) {
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const source = String(
    video?.videoUrl ||
      video?.playbackSources?.find((item) => String(item?.type || '').includes('mp4'))?.url ||
      video?.playbackSources?.find((item) => item?.url)?.url ||
      ''
  );
  const poster = video?.thumbnailUrl || video?.product?.images?.[0] || '';

  useEffect(() => setPlaybackFailed(false), [source]);

  if (!source || playbackFailed) {
    return (
      <div className="relative h-full w-full">
        {poster ? <img src={poster} alt="" className="h-full w-full object-cover opacity-70" loading="lazy" /> : null}
        <div className="absolute inset-0 grid place-items-center bg-black/45 px-5 text-center text-white">
          <div>
            <XCircleIcon className="mx-auto h-7 w-7" />
            <p className="mt-2 text-xs font-bold">
              {source ? 'Cette vidéo ne peut pas être lue pour le moment.' : 'Source vidéo indisponible.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <video
      key={source}
      src={source}
      poster={poster || undefined}
      controls
      playsInline
      preload="metadata"
      onError={() => setPlaybackFailed(true)}
      className="h-full w-full object-contain"
      aria-label={`Lire la vidéo de ${video?.product?.title || 'ce produit'}`}
    >
      Votre navigateur ne peut pas lire cette vidéo.
    </video>
  );
}

export default function SellerProductVideos() {
  const { user } = useContext(AuthContext);
  const location = useLocation();
  const navigate = useNavigate();
  const createMode = new URLSearchParams(location.search).get('create') === '1';
  const { getRuntimeValue, formatPrice } = useAppSettings();
  const { showToast } = useToast();
  const [videos, setVideos] = useState([]);
  const [products, setProducts] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [productId, setProductId] = useState('');
  const [caption, setCaption] = useState('');
  const [files, setFiles] = useState([]);
  const [fileUploadProgress, setFileUploadProgress] = useState([]);
  const [fileUploadStates, setFileUploadStates] = useState([]);
  const [uploadAttemptStatus, setUploadAttemptStatus] = useState('idle');
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [uploadFeedback, setUploadFeedback] = useState(null);
  const [videoFeedback, setVideoFeedback] = useState({});
  const [replacingVideoId, setReplacingVideoId] = useState('');
  const fileInputRef = useRef(null);
  const uploadControllerRef = useRef(null);
  const maxDuration = Number(getRuntimeValue('product_video_max_duration_seconds', 60));
  const maxUploads = Number(getRuntimeValue('product_video_max_uploads_per_product', 5));

  const load = useCallback(async (options = {}) => {
    const silent = options?.silent === true;
    if (!silent) setLoading(true);
    try {
      const [videosResult, analyticsResult, productsResult] = await Promise.all([
        api.get('/product-videos/seller/mine', { headers: { 'x-skip-cache': '1' } }),
        createMode ? Promise.resolve({ data: null }) : api.get('/product-videos/seller/analytics', { headers: { 'x-skip-cache': '1' } }),
        api.get('/products', { headers: { 'x-skip-cache': '1' } })
      ]);
      setVideos(videosResult.data?.items || []);
      setAnalytics(analyticsResult.data || null);
      const productPayload = productsResult.data;
      setProducts(Array.isArray(productPayload) ? productPayload : productPayload?.products || productPayload?.items || []);
    } catch (error) {
      showToast(error.response?.data?.message || 'Impossible de charger votre espace vidéo.', { variant: 'error' });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [showToast, createMode]);

  useEffect(() => {
    if (user && user.accountType !== 'shop') {
      setLoading(false);
      return;
    }
    load();
  }, [load, user]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!uploading) return undefined;
    const warnBeforeLeaving = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [uploading]);

  useEffect(
    () => () => uploadControllerRef.current?.abort('VIDEO_UPLOAD_PAGE_CLOSED'),
    []
  );

  const selectedProductVideos = useMemo(
    () => videos.filter((video) => String(video.product?._id || video.product) === String(productId) && video.status !== 'deleted').length,
    [productId, videos]
  );

  const chooseFiles = async (event) => {
    const selected = Array.from(event.target.files || []);
    if (!selected.length) return;
    fileUploadStates.forEach((item) => {
      if (item?.session?.uploadId && item.status !== 'completed') {
        discardResumableProductVideoUpload(item.session.uploadId).catch(() => {});
      }
    });
    setFiles([]);
    setFileUploadProgress([]);
    setFileUploadStates([]);
    setUploadProgress(0);
    setUploadAttemptStatus('idle');
    setUploadFeedback(null);
    if (!productId) {
      const message = 'Choisissez d’abord le produit associé à cette vidéo.';
      setUploadFeedback({ type: 'error', message });
      showToast(message, { variant: 'error' });
      event.target.value = '';
      return;
    }
    const fileError = selected.map(getVideoFileValidationError).find(Boolean);
    if (fileError) {
      setUploadFeedback({ type: 'error', message: fileError });
      showToast(fileError, { variant: 'error' });
      event.target.value = '';
      return;
    }
    if (selected.length + selectedProductVideos > maxUploads) {
      const message = `Maximum ${maxUploads} vidéos pour ce produit. Supprimez ou remplacez une vidéo existante.`;
      setUploadFeedback({ type: 'error', message });
      showToast(message, { variant: 'error' });
      event.target.value = '';
      return;
    }
    try {
      setUploadFeedback({ type: 'info', message: 'Vérification des vidéos sélectionnées…' });
      const durations = await Promise.all(
        selected.map(async (file) => {
          try {
            return await readDuration(file);
          } catch {
            throw new Error(`${file.name} est illisible ou endommagée.`);
          }
        })
      );
      const invalidIndex = durations.findIndex((duration) => duration > maxDuration);
      if (invalidIndex >= 0) {
        const message = `${selected[invalidIndex].name} dépasse la durée maximale de ${maxDuration} secondes.`;
        setUploadFeedback({ type: 'error', message });
        showToast(message, { variant: 'error' });
        event.target.value = '';
        return;
      }
      setFiles(selected);
      setFileUploadProgress(selected.map(() => 0));
      setFileUploadStates(selected.map(() => ({ status: 'ready', session: null, error: '' })));
      setUploadAttemptStatus('ready');
      setUploadFeedback({
        type: 'success',
        message: `${selected.length} vidéo${selected.length > 1 ? 's' : ''} prête${selected.length > 1 ? 's' : ''} à être envoyée${selected.length > 1 ? 's' : ''}.`
      });
    } catch (error) {
      const message = error.message || 'Une vidéo est illisible.';
      setUploadFeedback({ type: 'error', message });
      showToast(message, { variant: 'error' });
      event.target.value = '';
    }
  };

  const removeSelectedFile = (index) => {
    if (uploading) return;
    const removedState = fileUploadStates[index];
    if (removedState?.session?.uploadId && removedState.status !== 'completed') {
      discardResumableProductVideoUpload(removedState.session.uploadId).catch(() => {});
    }
    const remaining = files.filter((_, fileIndex) => fileIndex !== index);
    setFiles(remaining);
    const remainingProgress = fileUploadProgress.filter((_, fileIndex) => fileIndex !== index);
    setFileUploadProgress(remainingProgress);
    setFileUploadStates((current) => current.filter((_, fileIndex) => fileIndex !== index));
    const remainingBytes = remaining.reduce((sum, file, fileIndex) => {
      return sum + Number(file?.size || 0) * (Number(remainingProgress[fileIndex] || 0) / 100);
    }, 0);
    const remainingTotal = remaining.reduce((sum, file) => sum + Number(file?.size || 0), 0);
    setUploadProgress(remainingTotal ? Math.round((remainingBytes / remainingTotal) * 100) : 0);
    setUploadAttemptStatus(remaining.length ? 'ready' : 'idle');
    if (fileInputRef.current) fileInputRef.current.value = '';
    setUploadFeedback(
      remaining.length
        ? { type: 'success', message: `${remaining.length} vidéo${remaining.length > 1 ? 's' : ''} prête${remaining.length > 1 ? 's' : ''} à être envoyée${remaining.length > 1 ? 's' : ''}.` }
        : null
    );
  };

  const clearSelectedFiles = () => {
    if (uploading) return;
    fileUploadStates.forEach((item) => {
      if (item?.session?.uploadId && item.status !== 'completed') {
        discardResumableProductVideoUpload(item.session.uploadId).catch(() => {});
      }
    });
    setFiles([]);
    setFileUploadProgress([]);
    setFileUploadStates([]);
    setUploadProgress(0);
    setUploadAttemptStatus('idle');
    setUploadFeedback(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const cancelUpload = () => {
    if (!uploading) return;
    setUploadFeedback({ type: 'info', message: 'Annulation de l’envoi…' });
    uploadControllerRef.current?.abort('VIDEO_UPLOAD_USER_CANCELED');
  };

  const upload = async (event, requestedIndexes = null) => {
    event?.preventDefault?.();
    if (uploading) return;
    if (!productId || !files.length) {
      setUploadFeedback({ type: 'error', message: 'Sélectionnez un produit et au moins une vidéo.' });
      return;
    }
    if (!isOnline) {
      setUploadAttemptStatus('error');
      setUploadFeedback({ type: 'error', message: 'Vous êtes hors connexion. Reconnectez-vous puis appuyez sur Réessayer.' });
      return;
    }
    const requested = Array.isArray(requestedIndexes)
      ? new Set(requestedIndexes.filter((index) => Number.isInteger(index)))
      : null;
    const pendingIndexes = files
      .map((_, index) => index)
      .filter((index) => (!requested || requested.has(index)) && fileUploadStates[index]?.status !== 'completed');
    if (!pendingIndexes.length) {
      setUploadFeedback({ type: 'success', message: 'Toutes les vidéos sont déjà envoyées.' });
      return;
    }
    setUploading(true);
    setUploadAttemptStatus('uploading');
    const controller = new AbortController();
    uploadControllerRef.current = controller;
    const totalBytes = files.reduce((sum, file) => sum + Number(file?.size || 0), 0);
    const updateFileState = (index, patch) => {
      setFileUploadStates((current) => {
        const next = [...current];
        next[index] = { ...(next[index] || { status: 'ready', session: null, error: '' }), ...patch };
        return next;
      });
    };
    const updateFileProgress = (index, progress) => {
      setFileUploadProgress((current) => {
        const next = files.map((_, fileIndex) => Number(current[fileIndex] || 0));
        next[index] = Math.min(100, Math.max(0, Number(progress || 0)));
        const uploadedBytes = files.reduce(
          (sum, file, fileIndex) => sum + Number(file?.size || 0) * (next[fileIndex] / 100),
          0
        );
        setUploadProgress(totalBytes ? Math.round((uploadedBytes / totalBytes) * 100) : 0);
        return next;
      });
    };
    setFileUploadStates((current) =>
      current.map((item, index) =>
        pendingIndexes.includes(index)
          ? { ...(item || {}), status: 'queued', error: '' }
          : item
      )
    );
    setUploadFeedback({
      type: 'info',
      message: pendingIndexes.length > 1
        ? `${pendingIndexes.length} vidéos dans la file. Elles sont envoyées une par une.`
        : `Envoi de ${files[pendingIndexes[0]]?.name || 'la vidéo'}…`
    });
    try {
      const outcomes = await runSequentialVideoUploadQueue(pendingIndexes, async (index) => {
        const file = files[index];
        const existingState = fileUploadStates[index] || {};
        updateFileState(index, { status: 'uploading', error: '' });
        try {
          const result = await uploadResumableProductVideo({
            file,
            productId,
            caption,
            session: existingState.session || {},
            signal: controller.signal,
            onSession: (session) => updateFileState(index, { session }),
            onProgress: ({ progress, state }) => {
              updateFileProgress(index, progress);
              updateFileState(index, { status: state === 'processing' ? 'processing' : state });
            }
          });
          updateFileProgress(index, 100);
          updateFileState(index, { status: 'completed', session: result.session, error: '' });
          return { status: 'completed', result };
        } catch (error) {
          if (controller.signal.aborted || isApiCanceledError(error)) {
            updateFileState(index, { status: 'cancelled', error: '' });
            return { status: 'cancelled', error };
          }
          const message = getVideoUploadErrorMessage(error);
          updateFileState(index, { status: 'error', error: message });
          return { status: 'error', error, message };
        }
      }, controller.signal);

      pendingIndexes
        .filter((index) => !outcomes.has(index))
        .forEach((index) => updateFileState(index, { status: 'ready', error: '' }));

      const completedCount = Array.from(outcomes.values()).filter((item) => item.status === 'completed').length;
      const failedCount = Array.from(outcomes.values()).filter((item) => item.status === 'error').length;
      const cancelledCount = Array.from(outcomes.values()).filter((item) => item.status === 'cancelled').length;
      const previouslyCompletedCount = fileUploadStates.filter((item) => item?.status === 'completed').length;
      const allCompleted = previouslyCompletedCount + completedCount === files.length;

      if (completedCount) await load({ silent: true });
      if (allCompleted) {
        const message = `${files.length} vidéo${files.length > 1 ? 's envoyées' : ' envoyée'} avec succès.`;
        showToast(message, { variant: 'success' });
        setUploadFeedback({ type: 'success', message });
        setUploadAttemptStatus('success');
        setCaption('');
        setFiles([]);
        setFileUploadProgress([]);
        setFileUploadStates([]);
        setUploadProgress(100);
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else if (cancelledCount || controller.signal.aborted) {
        const message = 'Envoi annulé. Vos vidéos restent sélectionnées et vous pouvez réessayer.';
        setUploadAttemptStatus('cancelled');
        setUploadFeedback({ type: 'info', message });
        showToast(message, { variant: 'info' });
      } else if (failedCount) {
        const message = `${completedCount} vidéo${completedCount > 1 ? 's terminées' : ' terminée'}, ${failedCount} à réessayer. La reprise continuera au dernier bloc reçu.`;
        setUploadAttemptStatus('error');
        setUploadFeedback({ type: 'error', message });
        showToast(message, { variant: 'error' });
      } else {
        const remainingCount = files.length - previouslyCompletedCount - completedCount;
        const message = `${completedCount} vidéo${completedCount > 1 ? 's envoyées' : ' envoyée'}. ${remainingCount} reste${remainingCount > 1 ? 'nt' : ''} à envoyer.`;
        setUploadAttemptStatus('ready');
        setUploadFeedback({ type: 'success', message });
        showToast(message, { variant: 'success' });
      }
    } finally {
      if (uploadControllerRef.current === controller) uploadControllerRef.current = null;
      setUploading(false);
    }
  };

  const replaceVideo = async (video, file, input) => {
    if (!file) return;
    const setFeedback = (feedback) =>
      setVideoFeedback((current) => ({ ...current, [video._id]: feedback }));
    const fileError = getVideoFileValidationError(file);
    if (fileError) {
      setFeedback({ type: 'error', message: fileError });
      showToast(fileError, { variant: 'error' });
      input.value = '';
      return;
    }

    setReplacingVideoId(video._id);
    setFeedback({ type: 'info', message: 'Vérification de la nouvelle vidéo…' });
    try {
      const duration = await readDuration(file);
      if (duration > maxDuration) {
        throw new Error(`${file.name} dépasse la durée maximale de ${maxDuration} secondes.`);
      }
      const body = new FormData();
      body.append('video', file);
      setFeedback({ type: 'info', message: 'Remplacement en cours…' });
      await api.patch(`/product-videos/seller/${video._id}`, body, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setFeedback({ type: 'success', message: 'Nouvelle version envoyée avec succès.' });
      showToast('Nouvelle version envoyée.', { variant: 'success' });
      await load();
    } catch (error) {
      const localValidationMessage = String(error?.message || '');
      const message =
        !error?.response &&
        (localValidationMessage.includes('durée maximale') ||
          localValidationMessage.includes('illisible'))
          ? localValidationMessage
          : getVideoUploadErrorMessage(error, 'Remplacement impossible.');
      setFeedback({ type: 'error', message });
      showToast(message, { variant: 'error' });
    } finally {
      setReplacingVideoId('');
      input.value = '';
    }
  };

  if (user && user.accountType !== 'shop') {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-100 text-emerald-700"><BuildingStorefrontIcon className="h-[26px] w-[26px]" /></span>
        <h1 className="mt-4 text-2xl font-black text-neutral-950 dark:text-white">Réservé aux boutiques</h1>
        <p className="mt-2 text-sm text-neutral-500">
          Seuls les comptes Boutique peuvent publier des vidéos produit. Transformez votre compte pour présenter vos
          articles en vidéo et suivre leurs performances.
        </p>
        <Link to="/shop-conversion-request" className="mt-6 inline-flex h-12 items-center gap-2 rounded-xl bg-emerald-500 px-6 font-black text-white transition active:scale-95">
          <BuildingStorefrontIcon className="h-[18px] w-[18px]" /> Devenir Boutique
        </Link>
      </div>
    );
  }

  if (loading) return <RoutePageSkeleton />;

  const leaveCreate = (destination) => {
    if (uploading) return;
    if ((files.some((_, index) => fileUploadStates[index]?.status !== 'completed') || caption.trim()) &&
        !window.confirm('Quitter la publication ? Les modifications non envoyées seront perdues.')) return;
    if (destination === 'feed') {
      if (location.state?.fromVideoFeed && window.history.state?.idx > 0) navigate(-1);
      else navigate('/videos', { replace: true });
    } else {
      clearSelectedFiles();
      setCaption('');
      setProductId('');
      navigate('/seller/videos', { replace: true });
    }
  };

  return (
    <div className={createMode ? 'mx-auto max-w-lg px-4 py-4 sm:px-6 sm:py-6' : 'mx-auto max-w-7xl px-4 py-8 sm:px-6'}>
      {createMode ? (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => leaveCreate('feed')} disabled={uploading} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold disabled:opacity-50">
            <ArrowLeftIcon aria-hidden="true" className="h-5 w-5" /> Retour aux vidéos
          </button>
          <button type="button" onClick={() => leaveCreate('library')} disabled={uploading} className="min-h-11 rounded-lg px-2 text-sm font-bold text-[#ad4600] disabled:opacity-50 dark:text-orange-400">Mes vidéos</button>
        </header>
      ) : (
      <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-bold uppercase tracking-[0.18em] text-emerald-600">Vendre en vidéo</p>
          <h1 className="mt-1 text-3xl font-black text-neutral-950 dark:text-white">Mes HDMarket Videos</h1>
          <p className="mt-2 max-w-2xl text-sm text-neutral-500">Montrez le produit en situation, publiez plusieurs angles et suivez ce qui transforme les vues en ventes.</p>
        </div>
        <button type="button" onClick={load} className="flex h-10 items-center gap-2 rounded-xl border border-neutral-200 px-4 text-sm font-bold dark:border-white/10"><ArrowPathIcon className="h-4 w-4" /> Actualiser</button>
      </div>

      <section aria-label="Performance des vidéos" className="mt-5 min-w-0 rounded-2xl border border-[#e6e1da] bg-white p-3 dark:border-white/10 dark:bg-neutral-900 sm:p-4">
        <h2 className="mb-3 text-base font-bold">Performance des vidéos</h2>
        {!analytics && <p className="mb-3 text-xs text-neutral-500" role="status">Statistiques indisponibles.</p>}
        <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          <Metric icon={PlayIcon} label="Vidéos" value={analytics?.videos ?? '—'} />
          <Metric icon={EyeIcon} label="Vues" value={analytics?.views ?? '—'} />
          <Metric icon={ClockIcon} label="Visionnage moyen" value={analytics?.averageWatchSeconds == null ? '—' : `${analytics.averageWatchSeconds} s`} />
          <Metric icon={CheckCircleIcon} label="Visionnages complets" value={analytics?.completionRate == null ? '—' : `${analytics.completionRate}%`} />
          <Metric icon={CursorArrowRaysIcon} label="Taux de clic produit" value={analytics?.clickThroughRate == null ? '—' : `${analytics.clickThroughRate}%`} />
          <Metric icon={ShoppingCartIcon} label="Ajouts au panier" value={analytics?.addToCarts ?? '—'} accent="text-emerald-700 dark:text-emerald-400" />
        </div>
      </section>
      </>
      )}

      <div className={createMode ? '' : 'mt-8 grid gap-7 lg:grid-cols-[380px_1fr]'}>
        <form onSubmit={upload} aria-label="Nouvelle vidéo" className="h-fit rounded-3xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-neutral-900">
          <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-100 text-emerald-700"><PlusIcon /></span><div>{createMode ? <h1 className="text-lg font-bold">Nouvelle vidéo</h1> : <h2 className="font-black">Nouvelle vidéo</h2>}<p className="text-xs text-neutral-500">MP4, MOV ou WEBM · {maxDuration}s max.</p></div></div>
          <label htmlFor="video-product" className="mt-5 block text-xs font-bold uppercase tracking-wide text-neutral-500">Produit</label>
          <select
            id="video-product"
            required
            value={productId}
            onChange={(event) => {
              fileUploadStates.forEach((item) => {
                if (item?.session?.uploadId && item.status !== 'completed') {
                  discardResumableProductVideoUpload(item.session.uploadId).catch(() => {});
                }
              });
              setProductId(event.target.value);
              setFiles([]);
              setFileUploadProgress([]);
              setFileUploadStates([]);
              setUploadProgress(0);
              setUploadAttemptStatus('idle');
              setUploadFeedback(null);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
            disabled={uploading}
            className="mt-2 h-12 w-full rounded-xl border border-neutral-200 bg-transparent px-3 outline-none focus:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/10"
          >
            <option value="">Sélectionner un produit</option>
            {products.map((product) => <option key={product._id} value={product._id}>{product.title} · {formatPrice(product.price)}</option>)}
          </select>
          <label htmlFor="video-caption" className="mt-4 block text-xs font-bold uppercase tracking-wide text-neutral-500">Légende et hashtags</label>
          <textarea id="video-caption" disabled={uploading} value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={500} placeholder="Montrez le détail qui fait la différence… #nouveauté" className="mt-2 min-h-24 w-full rounded-xl border border-neutral-200 bg-transparent p-3 outline-none focus:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/10" />
          {!isOnline ? (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200" role="alert">
              <WifiIcon className="mt-0.5 shrink-0 h-[17px] w-[17px]" />
              <span>Connexion indisponible. Les fichiers restent sur cet appareil jusqu’à votre reconnexion.</span>
            </div>
          ) : null}
          <label className={`mt-4 flex min-h-28 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-neutral-200 bg-neutral-50 p-4 text-center transition dark:border-white/10 dark:bg-white/[0.03] ${uploading ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-emerald-400'}`}>
            <ArrowUpTrayIcon className="text-emerald-600" />
            <span className="mt-2 text-sm font-bold">{maxUploads > 1 ? `Choisir jusqu’à ${maxUploads} vidéos` : 'Choisir une vidéo'}</span>
            <span className="text-xs text-neutral-500">La compression adaptative est appliquée après l’envoi.</span>
            <input ref={fileInputRef} disabled={uploading} type="file" multiple={maxUploads > 1} accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" onChange={chooseFiles} className="sr-only" />
          </label>
          {files.length ? (
            <div className="mt-3 space-y-2">
              {files.map((file, index) => {
                const progress = fileUploadProgress[index] || 0;
                const fileState = fileUploadStates[index] || { status: 'ready', error: '' };
                const fileStatus = fileState.status || 'ready';
                const progressColor = {
                  completed: 'bg-emerald-500',
                  processing: 'bg-violet-500',
                  error: 'bg-rose-500',
                  cancelled: 'bg-amber-500'
                }[fileStatus] || 'bg-sky-500';
                const statusMessage = {
                  ready: 'Prête à envoyer',
                  queued: 'Dans la file d’attente…',
                  uploading: `Envoi en cours — ${progress}% reçu`,
                  processing: 'Transfert terminé — traitement en cours…',
                  completed: 'Vidéo envoyée — elle ne sera pas renvoyée',
                  cancelled: `Envoi suspendu à ${progress}% — Réessayer continuera ici`,
                  error: `${fileState.error || 'Envoi interrompu.'} Réessayer continuera à ${progress}%.`
                }[fileStatus] || 'Prête à envoyer';
                return (
                  <div key={`${file.name}-${file.size}-${file.lastModified || index}`} className="rounded-xl bg-neutral-100 px-3 py-2.5 text-xs dark:bg-white/10">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 flex-1 truncate font-bold">{file.name}</span>
                      <span className="shrink-0 text-neutral-500">
                        {fileStatus !== 'ready' || progress > 0 ? `${progress}%` : `${Math.max(1, Math.round(file.size / 1024 / 1024))} Mo`}
                      </span>
                      {['ready', 'error', 'cancelled'].includes(fileStatus) ? (
                        <button
                          type="button"
                          disabled={uploading || !isOnline}
                          onClick={() => upload(null, [index])}
                          className="flex h-7 shrink-0 items-center gap-1 rounded-lg border border-emerald-200 px-2 font-bold text-emerald-700 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-emerald-500/30 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
                          aria-label={`${fileStatus === 'ready' ? 'Envoyer' : 'Réessayer'} ${file.name}`}
                          title={fileStatus === 'ready' ? 'Envoyer uniquement cette vidéo' : 'Réessayer uniquement cette vidéo'}
                        >
                          {fileStatus === 'ready' ? <ArrowUpTrayIcon className="h-3.5 w-3.5" /> : <ArrowPathIcon className="h-3.5 w-3.5" />}
                          <span className="hidden sm:inline">{fileStatus === 'ready' ? 'Envoyer' : 'Réessayer'}</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => removeSelectedFile(index)}
                        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-rose-600 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-rose-500/10"
                        aria-label={`Retirer ${file.name} de l’envoi`}
                        title="Retirer cette vidéo"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div
                      className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-white/10"
                      role="progressbar"
                      aria-label={`Progression de ${file.name}`}
                      aria-valuemin="0"
                      aria-valuemax="100"
                      aria-valuenow={progress}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${progressColor}`}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <p className={`mt-1 text-[11px] font-semibold ${fileStatus === 'error' ? 'text-rose-600 dark:text-rose-300' : fileStatus === 'cancelled' ? 'text-amber-700 dark:text-amber-300' : fileStatus === 'completed' ? 'text-emerald-700 dark:text-emerald-300' : 'text-neutral-500'}`}>
                      {statusMessage}
                    </p>
                    {!fileState.session && fileStatus !== 'completed' && <VideoAudioEditor
                      file={file}
                      disabled={uploading}
                      onApply={edited => {
                        setFiles(current => current.map((item, position) => position === index ? edited : item));
                        setFileUploadProgress(current => current.map((item, position) => position === index ? 0 : item));
                        setFileUploadStates(current => current.map((item, position) => position === index ? { status: 'ready', session: null, error: '' } : item));
                      }}
                    />}
                  </div>
                );
              })}
            </div>
          ) : null}
          {uploadFeedback ? <div className="mt-3"><FeedbackAlert feedback={uploadFeedback} /></div> : null}
          {uploading || ((uploadAttemptStatus === 'error' || uploadAttemptStatus === 'cancelled') && uploadProgress > 0) ? (
            <div className="mt-4 space-y-1.5" role="status" aria-live="polite">
              <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-white/10">
                <div className={`h-full rounded-full transition-all duration-200 ${uploadAttemptStatus === 'error' ? 'bg-rose-500' : uploadAttemptStatus === 'cancelled' ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${uploadProgress}%` }} />
              </div>
              <p className="text-center text-xs font-bold text-neutral-500">
                {uploadAttemptStatus === 'cancelled' ? 'Envoi annulé' : uploadAttemptStatus === 'error' ? 'Envoi interrompu' : uploadProgress === 100 ? 'Traitement des vidéos…' : 'Envoi des vidéos…'} {uploadProgress}%
              </p>
            </div>
          ) : null}
          <div className="mt-5 flex gap-2">
            <button type="submit" disabled={uploading || !isOnline || !productId || !files.length} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 font-black text-white disabled:cursor-not-allowed disabled:opacity-50">
              {uploading ? <ArrowPathIcon className="animate-spin h-[18px] w-[18px]" /> : uploadAttemptStatus === 'error' || uploadAttemptStatus === 'cancelled' ? <ArrowPathIcon className="h-[18px] w-[18px]" /> : <ArrowUpTrayIcon className="h-[18px] w-[18px]" />}
              {uploading ? `Envoi… ${uploadProgress}%` : uploadAttemptStatus === 'error' || uploadAttemptStatus === 'cancelled' ? 'Réessayer' : 'Envoyer'}
            </button>
            {uploading ? (
              <button type="button" onClick={cancelUpload} className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-rose-200 px-3 text-sm font-black text-rose-700 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-300 dark:hover:bg-rose-500/10">
                <XCircleIcon className="h-[17px] w-[17px]" /> Annuler
              </button>
            ) : files.length ? (
              <button type="button" onClick={clearSelectedFiles} className="flex h-12 items-center justify-center rounded-xl border border-neutral-200 px-3 text-sm font-bold text-neutral-600 hover:bg-neutral-50 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5">
                Tout retirer
              </button>
            ) : null}
          </div>
        </form>

        {!createMode && <section>
          <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-black">Bibliothèque</h2><span className="text-sm text-neutral-500">{videos.filter((video) => video.status !== 'deleted').length} vidéo(s)</span></div>
          {!videos.length ? <div className="rounded-3xl border border-dashed border-neutral-300 p-12 text-center dark:border-white/15"><ChartBarIcon className="mx-auto text-neutral-400" /><p className="mt-3 font-bold">Votre première vidéo peut être publiée maintenant.</p></div> : null}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {videos.filter((video) => video.status !== 'deleted').map((video) => (
              <article key={video._id} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-white/10 dark:bg-neutral-900">
                <div className="relative aspect-[4/5] bg-neutral-950">
                  <SellerVideoPlayer video={video} />
                  <span className={`pointer-events-none absolute left-3 top-3 z-10 rounded-full px-2.5 py-1 text-[11px] font-bold shadow-sm ${statusStyles[video.status] || statusStyles.hidden}`}>{statusLabels[video.status] || video.status}</span>
                  <span className="pointer-events-none absolute right-3 top-3 z-10 flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-white shadow-sm"><EyeIcon className="h-3 w-3" /> {video.counters?.views || 0}</span>
                </div>
                <div className="p-4">
                  <p className="line-clamp-1 font-bold">{video.product?.title || 'Produit'}</p>
                  <p className="mt-1 line-clamp-2 min-h-9 text-xs text-neutral-500">{video.caption || 'Sans légende'}</p>
                  {video.moderationReason ? <p className="mt-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30">{video.moderationReason}</p> : null}
                  {videoFeedback[video._id] ? <div className="mt-2"><FeedbackAlert feedback={videoFeedback[video._id]} /></div> : null}
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs"><span><EyeIcon className="mx-auto h-[13px] w-[13px]" />{video.counters?.views || 0}</span><span><HeartIcon className="mx-auto h-[13px] w-[13px]" />{video.counters?.likes || 0}</span><span><CheckIcon className="mx-auto h-[13px] w-[13px]" />{video.counters?.saves || 0}</span></div>
                  <div className="mt-4 flex gap-2">
                    <label className={`flex h-9 flex-1 items-center justify-center gap-1 rounded-lg border border-neutral-200 text-xs font-bold dark:border-white/10 ${replacingVideoId === video._id ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}>
                      {replacingVideoId === video._id ? <ArrowPathIcon className="animate-spin h-[13px] w-[13px]" /> : <ArrowPathIcon className="h-[13px] w-[13px]" />}
                      {replacingVideoId === video._id ? 'Envoi…' : 'Remplacer'}
                      <input
                        type="file"
                        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                        disabled={Boolean(replacingVideoId)}
                        className="sr-only"
                        onChange={(event) => replaceVideo(video, event.target.files?.[0], event.target)}
                      />
                    </label>
                    <button type="button" aria-label="Supprimer" onClick={async () => { if (!window.confirm('Supprimer définitivement cette vidéo ? Cette action est irréversible.')) return; try { await api.delete(`/product-videos/seller/${video._id}`); setVideos((items) => items.filter((item) => item._id !== video._id)); showToast('Vidéo supprimée.', { variant: 'success' }); } catch (error) { showToast(error.response?.data?.message || 'Suppression impossible.', { variant: 'error' }); } }} className="grid h-9 w-9 place-items-center rounded-lg border border-rose-200 text-rose-600"><TrashIcon className="h-[15px] w-[15px]" /></button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>}
      </div>
      <div className="mt-8 flex flex-wrap gap-4 rounded-2xl bg-neutral-100 p-4 text-sm dark:bg-white/5"><span className="flex items-center gap-2"><CheckCircleIcon className="text-emerald-500 h-[18px] w-[18px]" /> Formats contrôlés</span><span className="flex items-center gap-2"><ClockIcon className="text-amber-500 h-[18px] w-[18px]" /> Modération configurable</span><span className="flex items-center gap-2"><XCircleIcon className="text-rose-500 h-[18px] w-[18px]" /> Contenu trompeur refusé</span></div>
    </div>
  );
}
