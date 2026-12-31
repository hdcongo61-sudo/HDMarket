import { toLocalDateTime,scheduleFromLocal,tomorrowAtNine,isValidSchedule,canScheduleListing,MAX_SCHEDULE_DAYS } from '../utils/listingSchedule';
import MarketingPackLauncher from './commerce-ai/MarketingPackLauncher';
import ProductWritingAssistant from './ProductWritingAssistant';
import StudioErrorBoundary from './image-studio/StudioErrorBoundary';
import React, { useContext, useEffect, useLayoutEffect, useState, useRef, useCallback, useMemo } from 'react';
import api, { isApiPossiblyCommittedError } from '../services/api';
import AuthContext from '../context/AuthContext';
import CountryContext from '../context/CountryContext';
import { readProductDraft, writeProductDraft, deleteProductDraft, hasProductDraftContent } from '../utils/productDraftStore';
import { useAppSettings } from '../context/AppSettingsContext';
import { AdjustmentsHorizontalIcon, ArrowPathIcon, ArrowRightIcon, ArrowUpTrayIcon, ArrowUturnLeftIcon, ArrowUturnRightIcon, ArrowsPointingInIcon, ArrowsPointingOutIcon, ArrowsRightLeftIcon, ArrowsUpDownIcon, BeakerIcon, CalendarIcon, CameraIcon, CheckCircleIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon, ClockIcon, BuildingStorefrontIcon, TruckIcon, CreditCardIcon, CubeIcon, CurrencyDollarIcon, DocumentTextIcon, ExclamationCircleIcon, EyeIcon, LockClosedIcon, MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon, MegaphoneIcon, PaperAirplaneIcon, PencilIcon, PlusIcon, ReceiptPercentIcon, ScissorsIcon, ShieldCheckIcon, SparklesIcon, SunIcon, TagIcon, TrashIcon, UsersIcon, VideoCameraIcon, XMarkIcon } from '@heroicons/react/24/outline';
import useCategories from '../hooks/useCategories';
import ProductCard from './ProductCard';
import useIsMobile from '../hooks/useIsMobile';
import useCommissionRate from '../hooks/useCommissionRate';
import { formatPriceWithStoredSettings } from '../utils/priceFormatter';
import BaseModal from './modals/BaseModal';
import { appAlert, appConfirm } from '../utils/appDialog';
import { optionPricing, buildImageVariantAttribute as serializeImageVariants, getHighestProductPrice, hydrateImageVariantsFromAttributes, normalizeProductAttributes } from '../utils/productAttributes';
import { isValidSocialVideoUrl } from '../utils/socialVideo';
import { formatFileSize, optimizeImageFiles, PRODUCT_IMAGE_ACCEPT } from '../utils/mediaOptimizer';
import { invalidateProductViews } from '../utils/routeViewCache';
import { createIdempotencyKey } from '../utils/idempotency';
import { createPhotoKey, withPhotoKey } from '../services/productPhotoUpload';
import useProductPhotoUploads from '../hooks/useProductPhotoUploads';
import { applyOrder, isValidPermutation, moveInOrder, reconcileOrderAfterAdd, reconcileOrderAfterRemove } from '../utils/imageOrdering';
import TagSelector from './tags/TagSelector';
import { getInstallmentEndDate, getListingFeeChangePreview, getMissingProductFormFields } from '../utils/productFormUx';
import { PRODUCT_FORM_STEPS, ProductFormNavigation, ProductFormSummary, ProductFormActions } from './product-form/ProductFormLayout';

const ProductImageStudio = React.lazy(() => import('./image-studio/ProductImageStudio'));
const CompleteImageStudio = React.lazy(() => import('./image-studio/CompleteImageStudio'));

// Categories are admin-managed free text, not a fixed enum — mirrors the
// same keyword list used server-side in productController.js so both sides
// agree on which categories require a perishable expiry window.
const PERISHABLE_CATEGORY_KEYWORDS = [
  'food', 'alimentation', 'alimentaire', 'perissable', 'denree', 'nourriture'
];
const stripAccents = (value = '') =>
  String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const isPerishableCategoryValue = (value, getCategoryMeta) => {
  if (!value || typeof getCategoryMeta !== 'function') return false;
  const meta = getCategoryMeta(value);
  if (!meta) return false;
  const haystack = stripAccents(`${meta.label || ''} ${meta.group?.label || ''}`);
  return PERISHABLE_CATEGORY_KEYWORDS.some((keyword) => haystack.includes(keyword));
};

const isCloudinaryUrl = (url = '') =>
  typeof url === 'string' && url.includes('res.cloudinary.com') && url.includes('/upload/');

const thumbImageUrl = (url = '', size = 300) => {
  if (!isCloudinaryUrl(url)) return url;
  return url.replace('/upload/', `/upload/c_limit,w_${size},h_${size},q_auto,f_auto/`);
};

const DEFAULT_MAX_IMAGES = 3;
const MAX_IMAGE_DESCRIPTION_LENGTH = 500;
const MAX_VIDEO_SIZE_MB = 20;
const BYTES_PER_MB = 1024 * 1024;
const MAX_VIDEO_SIZE_BYTES = MAX_VIDEO_SIZE_MB * BYTES_PER_MB;
const VIDEO_COMPRESS_TARGET_BYTES = Math.floor(MAX_VIDEO_SIZE_BYTES * 0.86);
const VIDEO_COMPRESS_MAX_WIDTH = 1280;
const VIDEO_COMPRESS_MAX_HEIGHT = 720;
const VIDEO_COMPRESS_FPS = 24;
const VIDEO_MIN_BITRATE = 550_000;
const VIDEO_MAX_BITRATE = 2_200_000;
const VIDEO_AUDIO_BITRATE = 64_000;
const MAX_PDF_SIZE_MB = 10;
// Minimum gap between backend draft heartbeats (the local autosave runs every 5s,
// but the server only needs ~1 activity tick per minute for the 24h reminder).
const DRAFT_SYNC_MIN_MS = 60_000;
const ATTRIBUTE_TYPE_OPTIONS = [
  'Color',
  'Size',
  'Weight',
  'Material',
  'Custom'
];
const ATTRIBUTE_INPUT_TYPES = [
  { value: 'select', label: 'Choix' },
  { value: 'text', label: 'Texte' },
  { value: 'number', label: 'Nombre' }
];
const ATTRIBUTE_TEMPLATE = {
  name: 'Color',
  type: 'select',
  options: [''],
  required: false,
  defaultValue: ''
};
const createEmptyProductForm = () => ({
  title: '',
  description: '',
  brand: '',
  tagIds: [],
  aiTagIds: [],
  price: '',
  category: '',
  condition: 'new',
  operator: 'MTN',
  discount: '',
  onlineExclusive: false,
  perishableStartDate: '',
  perishableEndDate: '',
  installmentEnabled: false,
  installmentMinAmount: '',
  installmentDuration: '',
  installmentStartDate: '',
  installmentEndDate: '',
  installmentLatePenaltyRate: '',
  installmentMaxMissedPayments: 3,
  installmentRequireGuarantor: false,
  wholesaleEnabled: false,
  wholesaleTiers: [],
  quotationEnabled: true,
  warrantyEnabled: false,
  warrantyPeriodValue: '',
  warrantyPeriodUnit: 'months',
  attributes: [],
  physical: {
    weight: { value: '', unit: 'kg' },
    dimensions: { length: '', width: '', height: '', unit: 'cm' }
  },
  deliveryAvailable: true,
  pickupAvailable: true,
  deliveryFeeEnabled: true,
  deliveryFee: '',
  socialVideoUrl: '',
  scheduledPublishAt: ''
});
const createDefaultExpandedSections = () => ({
  info: true,
  commercialisation: true,
  options: true,
  images: true,
  media: false,
  validation: true,
  preview: false
});
const pickVideoRecorderMimeType = () => {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm'
  ];
  return candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) || '';
};

const calculateVideoOutputSize = (width, height) => {
  const safeWidth = Math.max(1, Number(width) || 1);
  const safeHeight = Math.max(1, Number(height) || 1);
  const scale = Math.min(1, VIDEO_COMPRESS_MAX_WIDTH / safeWidth, VIDEO_COMPRESS_MAX_HEIGHT / safeHeight);
  const outputWidth = Math.max(2, Math.round((safeWidth * scale) / 2) * 2);
  const outputHeight = Math.max(2, Math.round((safeHeight * scale) / 2) * 2);
  return { width: outputWidth, height: outputHeight, scale };
};
const DeleteIcon = ({ className = '' }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <path
      fill="currentColor"
      d="M9 3h6l1 2h5v2H3V5h5l1-2zm1 6h2v9h-2V9zm4 0h2v9h-2V9zM6 7h12l-1 14H7L6 7z"
    />
  </svg>
);

export default function ProductForm(props) {
  const {
    onCreated,
    onUpdated,
    initialValues,
    productId,
    submitLabel,
    embeddedInModal = false,
    onCancel
  } = props;
  const isEditing = Boolean(productId);
  const scheduleAllowed = !isEditing || Boolean(initialValues&&canScheduleListing(initialValues));
  const { runtime, app, defaultCurrency, isFeatureEnabled } = useAppSettings();
  const installmentsEnabled = isFeatureEnabled('enable_installments', { defaultValue: true });
  const { commissionRatePercent, commissionRateLabel, hasConfiguredRate } = useCommissionRate();
  const { categoryGroups, getCategoryMeta } = useCategories();
  const [form, setForm] = useState(createEmptyProductForm);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [imagePreviews, setImagePreviews] = useState([]);
  const imagePreviewsRef = useRef([]);
  const imageReplacementsRef = useRef({});
  const [existingImages, setExistingImages] = useState([]);
  // Permutation of combined image indices in display order (null = natural).
  // Sellers can reorder photos regardless of upload order.
  const [displayOrder, setDisplayOrder] = useState(null);
  const [removedImages, setRemovedImages] = useState([]);
  const [imageReplacements, setImageReplacements] = useState({});
  const [studioImageIndex, setStudioImageIndex] = useState(null);
  const [completeStudioIndex, setCompleteStudioIndex] = useState(null);
  const [imageError, setImageError] = useState('');
  // Image-first variants (Taobao style): each photo can carry an option label
  // and its price, edited right below the image. Keyed by the combined image
  // index ([existing…, new…]); serialized into one select attribute at submit.
  const [imageVariantName, setImageVariantName] = useState('Couleur');
  const [imageVariants, setImageVariants] = useState({});
  const [imageDescriptions, setImageDescriptions] = useState({});
  const { user } = useContext(AuthContext);
  const isBoutiqueOwner = user?.accountType === 'shop';
  const canUploadVideo = Boolean(user?.shopVerified && user?.accountType === 'shop');
  const canUploadPdf = user?.accountType === 'shop';
  const [videoFile, setVideoFile] = useState(null);
  const [existingVideoUrl, setExistingVideoUrl] = useState(null);
  const [removeExistingVideo, setRemoveExistingVideo] = useState(false);
  // videoMuted is also the upload intent: a muted video is stored without audio.
  const [videoMuted, setVideoMuted] = useState(false);
  const [videoError, setVideoError] = useState('');
  const [pdfFile, setPdfFile] = useState(null);
  const [pdfError, setPdfError] = useState('');
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [installmentError, setInstallmentError] = useState('');
  const [wholesaleError, setWholesaleError] = useState('');
  const [warrantyError, setWarrantyError] = useState('');
  const [existingPdf, setExistingPdf] = useState(null);
  const [removePdf, setRemovePdf] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [mediaOptimization, setMediaOptimization] = useState({
    active: false,
    optimizedCount: 0,
    savedBytes: 0
  });
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [isCompressingVideo, setIsCompressingVideo] = useState(false);
  const [compressionProgress, setCompressionProgress] = useState(0);
  const [originalVideoSize, setOriginalVideoSize] = useState(0);

  // Stable preview URL: creating the blob URL inline in JSX made a new URL on
  // every render (each keystroke reloaded the video and shifted the layout).
  const videoPreviewUrl = useMemo(
    () => (videoFile ? URL.createObjectURL(videoFile) : ''),
    [videoFile]
  );
  useEffect(
    () => () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    },
    [videoPreviewUrl]
  );

  // Image cropping states
  const [croppingImage, setCroppingImage] = useState(null);
  const [cropData, setCropData] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [imageScale, setImageScale] = useState(1);
  const [imagePosition, setImagePosition] = useState({ x: 0, y: 0 });
  const [cropAspect, setCropAspect] = useState(null);
  const [cropTab, setCropTab] = useState('crop'); // 'crop' | 'filters'
  const [imageFilters, setImageFilters] = useState({ brightness: 100, contrast: 100, saturate: 100 });
  const [isResizingCrop, setIsResizingCrop] = useState(null); // null | 'se' | 'sw' | 'ne' | 'nw'
  const cropCanvasRef = useRef(null);
  const cropContainerRef = useRef(null);
  const imageRef = useRef(null);
  const cropMoveRef = useRef(() => {});
  const cropUpRef = useRef(() => {});
  const submitIdempotencyKeyRef = useRef('');
  // Snapshot of the form as hydrated from initialValues — used on update to
  // send only the fields the seller actually changed.
  const initialFormRef = useRef(null);
  const draftGenerationRef = useRef(0);
  // Server-side draft heartbeat throttle — keeps the 24h inactivity reminder from
  // firing while the seller is actively working on the form (max 1 request/min).
  const draftSyncAtRef = useRef(0);
  // New: pinch-to-zoom tracking refs
  const pinchDistRef = useRef(null);
  const pinchScaleRef = useRef(null);
  // New: natural image dimensions (reliable source of truth for crop math)
  const [naturalSize, setNaturalSize] = useState({ w: 0, h: 0 });

  // Relative to the scale that fills the frame: 1 = fitted, 0.1 = 10%.
  const CROP_MIN_ZOOM = 0.1;
  const CROP_MAX_ZOOM = 5;
  const ASPECT_PRESETS = { '1:1': 1, '4:5': 4 / 5, '3:4': 3 / 4, '4:3': 4 / 3, '16:9': 16 / 9 };
  const DEFAULT_IMAGE_FILTERS = { brightness: 100, contrast: 100, saturate: 100 };
  const filtersAreDefault =
    imageFilters.brightness === 100 && imageFilters.contrast === 100 && imageFilters.saturate === 100;
  // CSS filter string used for both the live preview and the exported canvas.
  const filterCss = filtersAreDefault
    ? 'none'
    : `brightness(${imageFilters.brightness}%) contrast(${imageFilters.contrast}%) saturate(${imageFilters.saturate}%)`;
  const [showPreview, setShowPreview] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [reorderPhotos, setReorderPhotos] = useState(false);
  const dragPhotoRef = useRef(null);
  const isMobile = useIsMobile(768);
  const maxImagesLimit = useMemo(() => {
    const candidates = [runtime?.max_image_upload, runtime?.maxUploadImages, app?.maxUploadImages, DEFAULT_MAX_IMAGES];
    for (const candidate of candidates) {
      const parsed = Number(candidate);
      if (Number.isInteger(parsed) && parsed >= 1) {
        return Math.min(parsed, 20);
      }
    }
    return DEFAULT_MAX_IMAGES;
  }, [app?.maxUploadImages, runtime?.maxUploadImages, runtime?.max_image_upload]);
  const [expandedSections, setExpandedSections] = useState(createDefaultExpandedSections);
  const [openPanels, setOpenPanels] = useState({});
  const togglePanel = (name) => setOpenPanels(current => ({ ...current, [name]: !current[name] }));
  const [activeStep, setActiveStep] = useState(0);
  const stepHeadingRef = useRef(null);
  const goToStep = (step) => {
    if (loading || mediaOptimization.active || isCompressingVideo) return;
    setActiveStep(step);
    setShowPreview(false);
    setExpandedSections(current => ({ ...current, info: true, images: true, commercialisation: true, options: true }));
    window.requestAnimationFrame(() => {
      formShellRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
      stepHeadingRef.current?.focus({ preventScroll: true });
    });
  };
  const formShellRef = useRef(null);
  const sectionRefs = useRef({});
  const fieldRefs = useRef({});
  const submissionViewportRef = useRef(null);
  const [draftOffer, setDraftOffer] = useState(null);
  const [draftSavedAt, setDraftSavedAt] = useState(null);
  const [draftReadyKey, setDraftReadyKey] = useState(null);
  const [draftMediaFailed, setDraftMediaFailed] = useState(false);
  const [draftSaving, setDraftSaving] = useState(false);
  const draftPendingRef = useRef(null);
  const draftWriteSequence = useRef(0);
  const draftMountedRef = useRef(true);
  const [validationSummary, setValidationSummary] = useState([]);
  const isEmbeddedMobile = Boolean(isMobile && embeddedInModal);

  useLayoutEffect(() => {
    if (!loading) return undefined;
    const snapshot = submissionViewportRef.current;
    const scrollContainer = snapshot?.scrollContainer;
    if (!(scrollContainer instanceof HTMLElement)) return undefined;

    const previousOverflowAnchor = scrollContainer.style.overflowAnchor;
    const keepPositionStable = () => {
      scrollContainer.scrollTop = snapshot.scrollTop;
    };
    scrollContainer.style.overflowAnchor = 'none';
    keepPositionStable();
    const frameId = window.requestAnimationFrame(keepPositionStable);

    return () => {
      window.cancelAnimationFrame(frameId);
      scrollContainer.style.overflowAnchor = previousOverflowAnchor;
      submissionViewportRef.current = null;
    };
  }, [loading]);

  // Local full draft, with legacy text-only drafts restored explicitly.
  const countryContext = useContext(CountryContext);
  const country = countryContext?.country;
  const countryScope = country?.id || country?._id || user?.selectedCountryId || '';
  const legacyDraftKey = !isEditing && user?._id ? `hdmarket:draft:new:${user._id}` : null;
  const draftBaseKey = isEditing && user?._id ? `hdmarket:draft:edit:${user._id}:${productId}` : legacyDraftKey;
  const draftKey = draftBaseKey && (!countryContext || countryScope) ? (countryScope ? `${draftBaseKey}:${countryScope}` : draftBaseKey) : null;
  // Do not overwrite a listing modified from another device; analytics/view
  // counters alone do not invalidate the edit draft.
  const editRevision = isEditing ? JSON.stringify(Object.fromEntries([
    'title','description','brand','tags','price','priceBeforeDiscount','discount','category','categoryId','subcategoryId',
    'condition','images','imageDescriptions','attributes','pendingListingAttributes','video','pdf','socialVideoUrl',
    'physical','onlineExclusive','deliveryAvailable','pickupAvailable','deliveryFee','deliveryFeeEnabled','quotationEnabled',
    'installmentEnabled','installmentMinAmount','installmentDuration','installmentStartDate','installmentEndDate',
    'installmentLatePenaltyRate','installmentMaxMissedPayments','installmentRequireGuarantor','wholesaleEnabled','wholesaleTiers',
    'warrantyEnabled','warrantyPeriodValue','warrantyPeriodUnit','pendingPrice','pendingDiscount','pendingPriceBeforeDiscount',
    'listingFeeStatus','requiresAdditionalPayment','status'
  ].map(field=>[field,initialValues?.[field]??null]))) : '';
  const photoUploadItems=useMemo(()=>[...files,...Object.values(imageReplacements)].filter(item=>item?.file instanceof Blob),[files,imageReplacements]);
  const [persistedPhotoKeys,setPersistedPhotoKeys]=useState([]);
  const eligibleUploadItems=useMemo(()=>photoUploadItems.filter(item=>persistedPhotoKeys.includes(item.uploadKey)),[photoUploadItems,persistedPhotoKeys]);
  const {statuses:photoUploadStatuses,retry:retryPhotoUploads}=useProductPhotoUploads({sellerId:draftKey?user?._id||user?.id:null,countryId:countryScope,sessionToken:user?.token,items:eligibleUploadItems});
  const editCompletedRef=useRef(false);
  const readyPhotoCount=photoUploadItems.filter(item=>photoUploadStatuses[item.uploadKey]?.state==='ready').length;
  const pendingPhotos=photoUploadItems.length-readyPhotoCount;
  const failedPhotoKeys=photoUploadItems.filter(item=>photoUploadStatuses[item.uploadKey]?.state==='error').map(item=>item.uploadKey);

  useEffect(() => {
    draftMountedRef.current = true;
    return () => { draftMountedRef.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setDraftReadyKey(null);
    setPersistedPhotoKeys([]);
    setDraftOffer(null);
    setDraftSavedAt(null);
    setDraftMediaFailed(false);
    setDraftSaving(false);
    if (!draftKey) return;
    const load = async () => {
      let saved;
      try { saved = await readProductDraft(draftKey); } catch { /* old text draft fallback */ }
      let text;
      try {
        text = JSON.parse(localStorage.getItem(draftKey) || 'null');
        if (!text && legacyDraftKey && legacyDraftKey !== draftKey) text = JSON.parse(localStorage.getItem(legacyDraftKey) || 'null');
      } catch {}
      // Prefer the latest complete snapshot. If the last write was interrupted,
      // do not combine newer text with stale photo/variant indices.
      if (!saved?.form && text?.form) saved = text;
      else if (saved?.form && Number(text?.savedAt || 0) > Number(saved.savedAt || 0)) saved = {...saved, newerTextPending:true};
      if (!active) return;
      if(isEditing && saved?.form && (saved.editRevision!==editRevision||!saved.existingImages)) saved={...saved,staleEdit:true};
      if (saved?.form && hasProductDraftContent(saved.form, saved.files || [], saved.videoFile, saved.pdfFile)) setDraftOffer(saved);
      setDraftReadyKey(draftKey);
    };
    load();
    return () => { active = false; };
  }, [draftKey, legacyDraftKey,isEditing,editRevision]);

  const resumeDraft = useCallback(() => {
    if (!draftOffer?.form || draftOffer.staleEdit) return;
    const restored = Array.isArray(draftOffer.files) ? draftOffer.files.filter(item => item?.file instanceof Blob).map(item=>withPhotoKey({
      ...item, file: item.file instanceof File ? item.file : new File([item.file], item.name || 'photo.jpg', {type:item.file.type})
    })) : [];
    imagePreviewsRef.current.forEach(preview => { if (preview?.url?.startsWith('blob:')) URL.revokeObjectURL(preview.url); });
    setForm({ ...createEmptyProductForm(), ...draftOffer.form });
    setFiles(restored);
    setImagePreviews(restored.map(item => ({url: URL.createObjectURL(item.file), name:item.file.name})));
    const retainedImages=isEditing?(draftOffer.existingImages||[]):[];
    if(isEditing){
      setExistingImages(retainedImages);setRemovedImages(draftOffer.removedImages||[]);
      setRemoveExistingVideo(Boolean(draftOffer.removeExistingVideo));setRemovePdf(Boolean(draftOffer.removePdf));
      setImageReplacements(Object.fromEntries(Object.entries(draftOffer.imageReplacements||{}).filter(([,item])=>item?.file instanceof Blob).map(([index,item])=>{
        const file=item.file instanceof File?item.file:new File([item.file],item.name||'photo.jpg',{type:item.file.type});
        return[index,withPhotoKey({...item,file,url:URL.createObjectURL(file)})];
      })));
    }
    const photoCount=retainedImages.length+restored.length;
    setDisplayOrder(isValidPermutation(draftOffer.displayOrder,photoCount)?draftOffer.displayOrder:null);
    setImageVariantName(draftOffer.imageVariantName||'Couleur');setImageVariants(photoCount?(draftOffer.imageVariants||{}):{});setImageDescriptions(photoCount?(draftOffer.imageDescriptions||{}):{});
    if(!isEditing)submitIdempotencyKeyRef.current=draftOffer.creationRequestId||createIdempotencyKey('product-create');
    setVideoFile(draftOffer.videoFile instanceof File ? draftOffer.videoFile : null);
    setVideoMuted(Boolean(draftOffer.videoMuted));
    setPdfFile(draftOffer.pdfFile instanceof File ? draftOffer.pdfFile : null);
    setExpandedSections(createDefaultExpandedSections());
    setOpenPanels({});
    const step = Number(draftOffer.activeStep);
    setActiveStep(Number.isInteger(step) && step >= 0 && step <= 3 ? step : 0);
    setDraftSavedAt(Number(draftOffer.savedAt || 0) || null);
    setDraftMediaFailed(Boolean(draftOffer.mediaUnavailable));
    setDraftOffer(null);
  }, [draftOffer,isEditing]);

  const clearDraftLocal = useCallback(() => {
    if (!draftKey) return;
    draftGenerationRef.current += 1;
    draftPendingRef.current = null;
    try {
      localStorage.removeItem(draftKey);
      if (legacyDraftKey && legacyDraftKey !== draftKey) localStorage.removeItem(legacyDraftKey);
    } catch {}
    deleteProductDraft(draftKey).catch(()=>{});
    setDraftOffer(null);setPersistedPhotoKeys([]);setDraftSavedAt(null);setDraftMediaFailed(false);setDraftSaving(false);submitIdempotencyKeyRef.current='';
  },[draftKey,legacyDraftKey]);

  const persistDraft = useCallback((pending) => {
    if (!pending || pending.generation !== draftGenerationRef.current) return Promise.resolve(false);
    if (draftPendingRef.current === pending) draftPendingRef.current = null;
    const {key, snapshot, generation} = pending;
    const sequence = ++draftWriteSequence.current;
    // A small text snapshot is a fallback for denied/quota-limited IDB.
    // Never preserve photo-index bindings without the corresponding files.
    const { form: savedForm, savedAt, activeStep: savedStep } = snapshot;
    const mediaUnavailable=Boolean(snapshot.files.length||Object.keys(snapshot.imageReplacements||{}).length||snapshot.videoFile||snapshot.pdfFile);
    const textForm=mediaUnavailable?{...savedForm,attributes:(savedForm.attributes||[]).map(a=>({...a,optionImages:undefined}))}:savedForm;
    let textSaved=false;
    try{localStorage.setItem(key,JSON.stringify({form:textForm,savedAt,activeStep:savedStep,mediaUnavailable,creationRequestId:snapshot.creationRequestId,editRevision:snapshot.editRevision}));textSaved=true;}catch{}
    const keys=[...snapshot.files,...Object.values(snapshot.imageReplacements||{})].map(item=>item.uploadKey).filter(Boolean);
    return writeProductDraft(key,snapshot).then(()=>{
      if(generation===draftGenerationRef.current&&sequence===draftWriteSequence.current&&draftMountedRef.current){setPersistedPhotoKeys(keys);setDraftSavedAt(savedAt);setDraftMediaFailed(false);setDraftSaving(false);}
      return true;
    }).catch(()=>{
      if(generation===draftGenerationRef.current&&sequence===draftWriteSequence.current&&draftMountedRef.current){setPersistedPhotoKeys(keys);setDraftSavedAt(null);setDraftMediaFailed(true);setDraftSaving(false);}
      return textSaved;
    });
  },[]);

  const buildDraftSnapshot=()=>{
    if(!isEditing&&!submitIdempotencyKeyRef.current)submitIdempotencyKeyRef.current=createIdempotencyKey('product-create');
    return {
      form,activeStep,files:files.map(({file,cropped,leftAsIs,uploadKey,studioMetadata})=>({file,name:file?.name,cropped:Boolean(cropped),leftAsIs:Boolean(leftAsIs),uploadKey,studioMetadata})),
      displayOrder,imageVariants,imageVariantName,imageDescriptions,videoFile,videoMuted,pdfFile,savedAt:Date.now(),
      creationRequestId:isEditing?undefined:submitIdempotencyKeyRef.current,
      ...(isEditing?{editRevision,existingImages,removedImages,removeExistingVideo,removePdf,imageReplacements:Object.fromEntries(Object.entries(imageReplacements).map(([index,{url,...item}])=>[index,item]))}:{})
    };
  };
  useEffect(()=>{
    if(!draftKey||draftReadyKey!==draftKey||draftOffer||loading||mediaOptimization.active||isCompressingVideo||editCompletedRef.current)return;
    if(isEditing&&!photoUploadItems.length&&!removedImages.length&&!draftSavedAt)return;
    if(!hasProductDraftContent(form,files,videoFile,pdfFile)&&!draftSavedAt)return;
    const pending={key:draftKey,snapshot:buildDraftSnapshot(),generation:draftGenerationRef.current};
    draftPendingRef.current=pending;setDraftSaving(true);
    const timeout=window.setTimeout(()=>persistDraft(pending),300);return()=>window.clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[draftKey,draftReadyKey,draftOffer,loading,mediaOptimization.active,isCompressingVideo,form,activeStep,files,displayOrder,imageVariants,imageVariantName,imageDescriptions,videoFile,videoMuted,pdfFile,persistDraft,isEditing,editRevision,existingImages,removedImages,removeExistingVideo,removePdf,imageReplacements,photoUploadItems]);

  useEffect(() => {
    const flush = () => persistDraft(draftPendingRef.current);
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide',flush);
    document.addEventListener('visibilitychange',onVisibility);
    return () => { window.removeEventListener('pagehide',flush);document.removeEventListener('visibilitychange',onVisibility);flush(); };
  }, [persistDraft]);

  useEffect(() => {
    if (isEditing || !draftKey || draftOffer || !String(form.title || '').trim()) return;
    const ping = () => {
      const now = Date.now();
      if (now - draftSyncAtRef.current < DRAFT_SYNC_MIN_MS) return;
      draftSyncAtRef.current = now;
      api.post('/products/draft', {title:String(form.title || '').trim().slice(0,200)}).catch(()=>{});
    };
    ping();
    const timer = window.setInterval(ping,DRAFT_SYNC_MIN_MS);
    return () => window.clearInterval(timer);
  }, [draftKey,draftOffer,form.title,isEditing]);

  const discardDraft = useCallback(() => { clearDraftLocal(); if(draftKey && !isEditing) api.delete('/products/draft').catch(()=>{}); },[clearDraftLocal,draftKey,isEditing]);
  const clearDraft = useCallback(() => {
    clearDraftLocal();
    if (draftKey && !isEditing) api.delete('/products/draft').catch(()=>{});
  }, [clearDraftLocal,draftKey,isEditing]);

  const closeComposer = useCallback(() => {
    persistDraft(draftPendingRef.current);
    onCancel?.();
  }, [persistDraft,onCancel]);

  const resetPublishedForm = useCallback(() => {
    draftGenerationRef.current += 1;
    clearDraft();

    imagePreviewsRef.current.forEach((preview) => {
      if (preview?.url?.startsWith('blob:')) URL.revokeObjectURL(preview.url);
    });
    Object.values(imageReplacementsRef.current).forEach((replacement) => {
      if (replacement?.url?.startsWith('blob:')) URL.revokeObjectURL(replacement.url);
    });
    imagePreviewsRef.current = [];
    imageReplacementsRef.current = {};

    setForm(createEmptyProductForm());
    setFiles([]);
    setImagePreviews([]);
    setExistingImages([]);
    setRemovedImages([]);
    setImageReplacements({});
    setStudioImageIndex(null);
    setCompleteStudioIndex(null);
    setImageError('');
    setImageVariantName('Couleur');
    setImageVariants({});
    setImageDescriptions({});
    setDisplayOrder(null);

    setVideoFile(null);
    setExistingVideoUrl(null);
    setRemoveExistingVideo(false);
    setVideoMuted(false);
    setVideoError('');
    setPdfFile(null);
    setPdfError('');
    setExistingPdf(null);
    setRemovePdf(false);

    setUploadProgress(0);
    setMediaOptimization({ active: false, optimizedCount: 0, savedBytes: 0 });
    setIsUploadingVideo(false);
    setIsCompressingVideo(false);
    setCompressionProgress(0);
    setOriginalVideoSize(0);

    setCroppingImage(null);
    setCropData({ x: 0, y: 0, width: 0, height: 0 });
    setIsDragging(false);
    setIsPanning(false);
    setIsResizingCrop(null);
    setImageScale(1);
    setImagePosition({ x: 0, y: 0 });
    setCropAspect(null);
    setCropTab('crop');
    setImageFilters({ brightness: 100, contrast: 100, saturate: 100 });
    setShowPreview(false);
    setSelectedPhoto(null);
    setReorderPhotos(false);
    setOpenPanels({});
    setActiveStep(0);

    setExpandedSections(createDefaultExpandedSections());
    setFieldErrors({});
    setInstallmentError('');
    setWholesaleError('');
    setWarrantyError('');
    submissionViewportRef.current = null;
    submitIdempotencyKeyRef.current = '';
  }, [clearDraft]);

  // ── Per-field validation ──────────────────────────────────────────────
  const [fieldErrors, setFieldErrors] = useState({});

  const validateField = (name, value) => {
    if (name === 'title' && (!value || !String(value).trim())) return 'Le titre est requis.';
    if (name === 'price' && (!value || Number(value) <= 0)) return 'Le prix est requis.';
    if (name === 'category' && (!value || !String(value).trim())) return 'La catégorie est requise.';
    if (name === 'description' && (!value || !String(value).trim())) return 'La description est requise.';
    return '';
  };

  const handleBlur = (name) => (e) => {
    const error = validateField(name, e.target.value);
    setFieldErrors((prev) => {
      if (!error && !prev[name]) return prev;
      return { ...prev, [name]: error };
    });
  };

  const clearFieldIssue = (name) => {
    setFieldErrors((current) => ({ ...current, [name]: '' }));
    setValidationSummary((current) => current.filter((field) => field.name !== name));
  };

  const focusFirstInvalidField = useCallback((missingFields) => {
    const first = missingFields[0];
    if (!first) return;
    setActiveStep(first.name === 'images' ? 1 : 0);
    setExpandedSections((current) => ({ ...current, info: true }));
    window.setTimeout(() => {
      const target = fieldRefs.current[first.name] || stepHeadingRef.current;
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      target?.focus?.({ preventScroll: true });
    }, 80);
  }, []);

  useEffect(() => {
    if (!isEmbeddedMobile || !formShellRef.current) return undefined;

    const container = formShellRef.current;
    let frameId = null;
    const shouldAutoScrollFocusedField = (target) => {
      if (!(target instanceof HTMLElement)) return false;
      if (!target.matches('input, textarea, select')) return false;
      if (target.classList.contains('sr-only')) return false;

      const inputType = String(target.getAttribute('type') || '').toLowerCase();
      if (['checkbox', 'radio', 'file', 'hidden', 'button', 'submit'].includes(inputType)) {
        return false;
      }

      const rect = target.getBoundingClientRect();
      return rect.width > 8 && rect.height > 8;
    };

    const handleFocusIn = (event) => {
      const target = event.target;
      if (!shouldAutoScrollFocusedField(target)) return;

      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(() => {
        target.scrollIntoView({
          block: 'center',
          behavior: 'auto'
        });
      });
    };

    container.addEventListener('focusin', handleFocusIn);
    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      container.removeEventListener('focusin', handleFocusIn);
    };
  }, [isEmbeddedMobile]);

  useEffect(() => {
    const targetSection = installmentError ? 'installment' : wholesaleError ? 'wholesale' : warrantyError ? 'warranty' : '';
    if (!targetSection) return;
    setActiveStep(2);
    setOpenPanels(current => ({ ...current, [targetSection]: true }));
    window.setTimeout(() => {
      sectionRefs.current[targetSection]?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }, 80);
  }, [installmentError, warrantyError, wholesaleError]);

  const handleImageChange = async (e) => {
    const selectedFiles = Array.from(e.target.files || []);
    if (!selectedFiles.length) return;
    const maxSelectable = Math.max(0, maxImagesLimit - existingImages.length - files.length);
    if (maxSelectable === 0) {
      setImageError(`Maximum ${maxImagesLimit} photos au total. Supprimez une image pour en ajouter.`);
      e.target.value = '';
      return;
    }
    const limitedFiles = selectedFiles.slice(0, maxSelectable);
    if (selectedFiles.length > maxSelectable) {
      setImageError(`Maximum ${maxImagesLimit} photos au total. Seules les premières ont été conservées.`);
    } else {
      setImageError('');
    }

    setMediaOptimization((prev) => ({ ...prev, active: true }));
    let optimizedFiles = limitedFiles;
    let optimizationResult = null;
    try {
      optimizationResult = await optimizeImageFiles(limitedFiles);
      optimizedFiles = optimizationResult.files;
      if (optimizationResult.errors?.length) {
        setImageError(optimizationResult.errors.map((entry) => entry.message).join(' '));
      }
    } catch (error) {
      optimizedFiles = [];
      setImageError(error?.message || 'Impossible de préparer les photos sélectionnées.');
    } finally {
      setMediaOptimization({
        active: false,
        optimizedCount: optimizationResult?.optimizedCount || 0,
        savedBytes: optimizationResult?.savedBytes || 0
      });
    }

    if (!optimizedFiles.length) {
      e.target.value = '';
      return;
    }

    const newItems = optimizedFiles.map(f=>withPhotoKey({file:f,cropped:false,leftAsIs:false}));
    const newPreviews = optimizedFiles.map((file) => ({
      url: URL.createObjectURL(file),
      name: file.name
    }));

    setFiles((prev) => [...prev, ...newItems]);
    clearFieldIssue('images');
    setImagePreviews((prev) => [...prev, ...newPreviews]);
    reconcileImageOrderAfterAdd(newItems.length, existingImages.length + files.length);
    e.target.value = '';
  };

  // ── NEW CROP SYSTEM: fixed frame, image pans/zooms behind it ──────────
  // The crop frame IS the canvas. Image must always cover the frame.
  // Aspect ratio buttons resize the frame overlay, image adjusts to cover it.

  // Pure helper: compute crop frame rectangle (canvas-relative, px)
  const computeCropFrame = (cw, ch, aspect) => {
    if (!aspect) return { x: 0, y: 0, w: cw, h: ch };
    const ratio = ASPECT_PRESETS[aspect];
    let w = cw;
    let h = w / ratio;
    if (h > ch) { h = ch; w = h * ratio; }
    return {
      x: Math.round((cw - w) / 2),
      y: Math.round((ch - h) / 2),
      w: Math.round(w),
      h: Math.round(h)
    };
  };

  // Minimum scale to make the image exactly cover the crop frame
  const computeMinScale = (frame, nw, nh) => {
    if (!nw || !nh) return 0.1;
    return Math.max(frame.w / nw, frame.h / nh);
  };

  // Keep the image reachable inside the frame. When zoomed below the fitted
  // size, allow it to move freely across the available empty space.
  const clampImagePos = (pos, scale, frame, nw, nh) => {
    const sw = nw * scale;
    const sh = nh * scale;
    const clampAxis = (value, frameStart, frameSize, imageSize) => {
      if (imageSize <= frameSize) {
        return Math.min(frameStart + frameSize - imageSize, Math.max(frameStart, value));
      }
      return Math.min(frameStart, Math.max(frameStart + frameSize - imageSize, value));
    };
    return {
      x: clampAxis(pos.x, frame.x, frame.w, sw),
      y: clampAxis(pos.y, frame.y, frame.h, sh)
    };
  };

  // Pinch distance helper
  const getTouchDist = (t1, t2) => {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  };

  // Zoom toward a canvas pivot point; clamp scale + position
  const doZoom = useCallback((newScale, pivotX, pivotY, currentScale, currentPos, aspect) => {
    const container = cropContainerRef.current;
    if (!container) return;
    const { w: nw, h: nh } = naturalSize;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    const frame = computeCropFrame(cw, ch, aspect);
    const minScale = computeMinScale(frame, nw, nh);
    const lowestScale = minScale * CROP_MIN_ZOOM;
    const highestScale = Math.max(CROP_MAX_ZOOM, minScale * 5);
    const clampedScale = Math.max(lowestScale, Math.min(highestScale, newScale));
    const ratio = clampedScale / currentScale;
    const rawPos = {
      x: pivotX - (pivotX - currentPos.x) * ratio,
      y: pivotY - (pivotY - currentPos.y) * ratio
    };
    setImageScale(clampedScale);
    setImagePosition(clampImagePos(rawPos, clampedScale, frame, nw, nh));
  }, [naturalSize]);

  // Mouse/touch event handlers
  const handleCropMouseDown = (e) => {
    if (!croppingImage) return;
    setIsPanning(true);
    setPanStart({ startX: e.clientX, startY: e.clientY, startPos: { ...imagePosition } });
  };

  const handleCropTouchStart = (e) => {
    if (!croppingImage) return;
    if (e.touches.length === 2) {
      pinchDistRef.current = getTouchDist(e.touches[0], e.touches[1]);
      pinchScaleRef.current = imageScale;
      setIsPanning(false);
      return;
    }
    if (!e.touches[0]) return;
    setIsPanning(true);
    setPanStart({ startX: e.touches[0].clientX, startY: e.touches[0].clientY, startPos: { ...imagePosition } });
  };

  const handleCropMouseMove = (e) => {
    if (!isPanning || !croppingImage) return;
    const container = cropContainerRef.current;
    if (!container) return;
    const { w: nw, h: nh } = naturalSize;
    const frame = computeCropFrame(container.clientWidth, container.clientHeight, cropAspect);
    setImagePosition(clampImagePos(
      { x: panStart.startPos.x + (e.clientX - panStart.startX), y: panStart.startPos.y + (e.clientY - panStart.startY) },
      imageScale, frame, nw, nh
    ));
  };

  const handleCropTouchMove = (e) => {
    if (!croppingImage) return;
    // Pinch-to-zoom
    if (e.touches.length === 2 && pinchDistRef.current !== null && pinchScaleRef.current !== null) {
      e.preventDefault();
      const d = getTouchDist(e.touches[0], e.touches[1]);
      const container = cropContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const pivotX = ((e.touches[0].clientX + e.touches[1].clientX) / 2) - rect.left;
      const pivotY = ((e.touches[0].clientY + e.touches[1].clientY) / 2) - rect.top;
      doZoom(pinchScaleRef.current * (d / pinchDistRef.current), pivotX, pivotY, pinchScaleRef.current, imagePosition, cropAspect);
      return;
    }
    // Single-finger pan
    if (!isPanning || !e.touches[0]) return;
    const container = cropContainerRef.current;
    if (!container) return;
    const { w: nw, h: nh } = naturalSize;
    const frame = computeCropFrame(container.clientWidth, container.clientHeight, cropAspect);
    setImagePosition(clampImagePos(
      { x: panStart.startPos.x + (e.touches[0].clientX - panStart.startX), y: panStart.startPos.y + (e.touches[0].clientY - panStart.startY) },
      imageScale, frame, nw, nh
    ));
  };

  const handleCropMouseUp = () => {
    setIsDragging(false);
    setIsPanning(false);
    setIsResizingCrop(null);
    pinchDistRef.current = null;
    pinchScaleRef.current = null;
  };

  const handleCropTouchEnd = () => {
    setIsDragging(false);
    setIsPanning(false);
    setIsResizingCrop(null);
    pinchDistRef.current = null;
    pinchScaleRef.current = null;
  };

  // Mouse-wheel zoom (desktop)
  const handleCropWheel = (e) => {
    e.preventDefault();
    const container = cropContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const { w: nw, h: nh } = naturalSize;
    const frame = computeCropFrame(container.clientWidth, container.clientHeight, cropAspect);
    const step = computeMinScale(frame, nw, nh) * 0.12;
    doZoom(
      imageScale + (e.deltaY < 0 ? step : -step),
      e.clientX - rect.left, e.clientY - rect.top,
      imageScale, imagePosition, cropAspect
    );
  };

  const handleZoomChange = (delta) => {
    const container = cropContainerRef.current;
    if (!container) return;
    const { w: nw, h: nh } = naturalSize;
    const frame = computeCropFrame(container.clientWidth, container.clientHeight, cropAspect);
    const fittedScale = computeMinScale(frame, nw, nh);
    doZoom(imageScale + (fittedScale * delta), container.clientWidth / 2, container.clientHeight / 2, imageScale, imagePosition, cropAspect);
  };

  const handleZoomInput = (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isNaN(v)) return;
    const container = cropContainerRef.current;
    if (!container) return;
    doZoom(v, container.clientWidth / 2, container.clientHeight / 2, imageScale, imagePosition, cropAspect);
  };

  // Reset image to cover-fit (minimum zoom, centered)
  const resetCropFit = () => {
    const container = cropContainerRef.current;
    if (!container) return;
    const { w: nw, h: nh } = naturalSize;
    const frame = computeCropFrame(container.clientWidth, container.clientHeight, cropAspect);
    const minScale = computeMinScale(frame, nw, nh);
    const sw = nw * minScale;
    const sh = nh * minScale;
    setImageScale(minScale);
    setImagePosition({ x: frame.x + (frame.w - sw) / 2, y: frame.y + (frame.h - sh) / 2 });
  };

  // Measure after React applies the original dimensions or the chosen crop.
  useLayoutEffect(() => {
    if (naturalSize.w && naturalSize.h) resetCropFit();
  }, [naturalSize, cropAspect]);

  // Extract the image region visible inside the crop frame
  const cropImage = useCallback(() => {
    if (!croppingImage) return null;
    const container = cropContainerRef.current;
    if (!container) return null;
    const { w: nw, h: nh } = naturalSize;
    const frame = computeCropFrame(container.clientWidth, container.clientHeight, cropAspect);

    // Export exactly what is visible, including the background revealed when
    // the user zooms below the fitted size.
    const maxOutputSide = 2400;
    const exportScale = Math.min(
      1 / imageScale,
      maxOutputSide / frame.w,
      maxOutputSide / frame.h
    );
    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.max(1, Math.round(frame.w * exportScale));
    outCanvas.height = Math.max(1, Math.round(frame.h * exportScale));
    const ctx = outCanvas.getContext('2d');

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
        // Bake the live brightness/contrast/saturation adjustments into the export.
        if (filterCss && filterCss !== 'none') ctx.filter = filterCss;
        ctx.drawImage(
          img,
          (imagePosition.x - frame.x) * exportScale,
          (imagePosition.y - frame.y) * exportScale,
          nw * imageScale * exportScale,
          nh * imageScale * exportScale
        );
        ctx.filter = 'none';
        outCanvas.toBlob((blob) => {
          resolve(new File([blob], croppingImage.file.name, { type: croppingImage.file.type, lastModified: Date.now() }));
        }, croppingImage.file.type, 0.95);
      };
      img.src = croppingImage.url;
    });
  }, [croppingImage, imagePosition, imageScale, cropAspect, filterCss, naturalSize]);

  const handleCropConfirm = async () => {
    const croppedFile = await cropImage();
    if (!croppedFile) return;

    const newPreview = {
      url: URL.createObjectURL(croppedFile),
      name: croppingImage.file.name
    };

    setFiles((prev) => {
      const updated = [...prev];
      updated[croppingImage.index] = { file: croppedFile, cropped: true, uploadKey: createPhotoKey() };
      return updated;
    });

    setImagePreviews((prev) => {
      const updated = [...prev];
      const previousUrl = updated[croppingImage.index]?.url;
      if (previousUrl?.startsWith('blob:')) URL.revokeObjectURL(previousUrl);
      updated[croppingImage.index] = newPreview;
      return updated;
    });

    setCroppingImage(null);
    setImageError('');
  };

  const handleCropCancel = () => {
    setCroppingImage(null);
    setCropData({ x: 0, y: 0, width: 0, height: 0 });
  };

  const applyImageTransform = useCallback(async (rotateDeg = 0, flipH = false, flipV = false) => {
    if (!croppingImage?.url) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = croppingImage.url;
    });
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const rad = (rotateDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const outW = Math.round(cos * w + sin * h);
    const outH = Math.round(sin * w + cos * h);
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate(rad);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.translate(-w / 2, -h / 2);
    ctx.drawImage(img, 0, 0, w, h, 0, 0, w, h);
    const blob = await new Promise((res) => canvas.toBlob(res, croppingImage.file.type, 0.95));
    const file = new File([blob], croppingImage.file.name, { type: croppingImage.file.type, lastModified: Date.now() });
    const url = URL.createObjectURL(file);
    if (croppingImage.url && croppingImage.url.startsWith('blob:')) URL.revokeObjectURL(croppingImage.url);
    setCroppingImage((prev) => ({ ...prev, file, url }));
  }, [croppingImage]);

  const handleRotateLeft = () => applyImageTransform(-90, false, false);
  const handleRotateRight = () => applyImageTransform(90, false, false);
  const handleFlipH = () => applyImageTransform(0, true, false);
  const handleFlipV = () => applyImageTransform(0, false, true);

  const editImageCrop = (index) => {
    const fileItem = files[index];
    const preview = imagePreviews[index];
    if (!fileItem || !preview?.url) return;
    const file = fileItem?.file || fileItem;
    if (!(file instanceof File)) return;
    setNaturalSize({ w: 0, h: 0 });
    pinchDistRef.current = null;
    pinchScaleRef.current = null;
    setCropAspect(null);
    setCropTab('crop');
    setImageFilters(DEFAULT_IMAGE_FILTERS);
    setCroppingImage({ file, url: preview.url, index });
  };

  const handleLeaveAsIs = (index) => {
    setFiles((prev) => {
      const updated = [...prev];
      if (updated[index]) updated[index] = { ...updated[index], leftAsIs: true };
      return updated;
    });
  };

  const removeImage = (index) => {
    const removedPreview = imagePreviews[index];
    if (removedPreview?.url?.startsWith('blob:')) URL.revokeObjectURL(removedPreview.url);
    const newFiles = files.filter((_, i) => i !== index);
    const newPreviews = imagePreviews.filter((_, i) => i !== index);
    setFiles(newFiles);
    setImagePreviews(newPreviews);
    // Option→image links use the combined [existing…, new…] index space.
    shiftAttributeOptionImages(existingImages.length + index);
    reconcileImageOrderAfterRemove(existingImages.length + index);
    if (newFiles.length < maxImagesLimit) setImageError('');
  };

  const removeExistingImage = (index) => {
    const target = existingImages[index];
    if (!target) return;
    const replacement = imageReplacements[index];
    if (replacement?.url?.startsWith('blob:')) URL.revokeObjectURL(replacement.url);
    setImageReplacements((prev) => {
      const next = {};
      Object.entries(prev).forEach(([key, value]) => {
        const numericKey = Number(key);
        if (numericKey < index) next[numericKey] = value;
        if (numericKey > index) next[numericKey - 1] = value;
      });
      return next;
    });
    setExistingImages(existingImages.filter((_, i) => i !== index));
    setRemovedImages((prev) => [...prev, target]);
    shiftAttributeOptionImages(index);
    reconcileImageOrderAfterRemove(index);
    if (existingImages.length - 1 + files.length < maxImagesLimit) setImageError('');
  };

  useEffect(() => {
    imagePreviewsRef.current = imagePreviews;
  }, [imagePreviews]);

  useEffect(() => {
    imageReplacementsRef.current = imageReplacements;
  }, [imageReplacements]);

  useEffect(
    () => () => {
      imagePreviewsRef.current.forEach((preview) => {
        if (preview?.url?.startsWith('blob:')) URL.revokeObjectURL(preview.url);
      });
      Object.values(imageReplacementsRef.current).forEach((replacement) => {
        if (replacement?.url?.startsWith('blob:')) URL.revokeObjectURL(replacement.url);
      });
    },
    []
  );

  const compressVideoFile = useCallback((file) => new Promise((resolve, reject) => {
    const mimeType = pickVideoRecorderMimeType();
    if (!mimeType || typeof MediaRecorder === 'undefined') {
      reject(new Error('Compression vidéo non supportée par ce navigateur.'));
      return;
    }

    let objectUrl = '';
    let progressInterval = null;
    let drawFrameId = 0;
    let stopped = false;
    let stream = null;
    let sourceStream = null;
    let recorder = null;
    const chunks = [];

    const video = document.createElement('video');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });

    const cleanup = () => {
      stopped = true;
      if (progressInterval) {
        clearInterval(progressInterval);
        progressInterval = null;
      }
      if (drawFrameId) {
        cancelAnimationFrame(drawFrameId);
        drawFrameId = 0;
      }
      try {
        recorder?.state === 'recording' && recorder.stop();
      } catch {
        // no-op
      }
      try {
        video.pause();
      } catch {
        // no-op
      }
      stream?.getTracks?.().forEach((track) => track.stop());
      sourceStream?.getTracks?.().forEach((track) => track.stop());
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (video.parentNode) video.parentNode.removeChild(video);
    };

    const fail = (error) => {
      cleanup();
      reject(error instanceof Error ? error : new Error('Compression vidéo impossible.'));
    };

    if (!ctx || typeof canvas.captureStream !== 'function') {
      fail(new Error('Compression vidéo non supportée par ce navigateur.'));
      return;
    }

    objectUrl = URL.createObjectURL(file);
    video.preload = 'auto';
    video.muted = false;
    video.volume = 0;
    video.playsInline = true;
    video.src = objectUrl;
    video.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
    document.body.appendChild(video);

    video.onloadedmetadata = async () => {
      try {
        const duration = Number(video.duration || 0);
        if (!Number.isFinite(duration) || duration <= 0) {
          throw new Error('Durée vidéo illisible.');
        }
        if (!video.videoWidth || !video.videoHeight) {
          throw new Error('Dimensions vidéo illisibles.');
        }

        const output = calculateVideoOutputSize(video.videoWidth, video.videoHeight);
        canvas.width = output.width;
        canvas.height = output.height;

        const totalBitsPerSecond = Math.max(
          VIDEO_MIN_BITRATE,
          Math.min(VIDEO_MAX_BITRATE + VIDEO_AUDIO_BITRATE, Math.floor((VIDEO_COMPRESS_TARGET_BYTES * 8) / duration))
        );
        const hasSourceAudio = typeof video.captureStream === 'function';
        const videoBitsPerSecond = Math.max(
          VIDEO_MIN_BITRATE,
          Math.min(VIDEO_MAX_BITRATE, totalBitsPerSecond - (hasSourceAudio ? VIDEO_AUDIO_BITRATE : 0))
        );

        const canvasStream = canvas.captureStream(VIDEO_COMPRESS_FPS);
        const streamTracks = [...canvasStream.getVideoTracks()];

        if (hasSourceAudio) {
          try {
            sourceStream = video.captureStream();
            const audioTrack = sourceStream.getAudioTracks?.()[0];
            if (audioTrack) streamTracks.push(audioTrack);
          } catch {
            sourceStream = null;
          }
        }

        stream = new MediaStream(streamTracks);
        const recorderOptions = {
          mimeType,
          videoBitsPerSecond
        };
        if (stream.getAudioTracks().length) {
          recorderOptions.audioBitsPerSecond = VIDEO_AUDIO_BITRATE;
        }

        recorder = new MediaRecorder(stream, recorderOptions);
        recorder.ondataavailable = (event) => {
          if (event.data?.size) chunks.push(event.data);
        };
        recorder.onerror = (event) => {
          fail(event?.error || new Error('Erreur MediaRecorder.'));
        };
        recorder.onstop = () => {
          if (stopped && !chunks.length) return;
          const blob = new Blob(chunks, { type: mimeType });
          if (!blob.size) {
            fail(new Error('La vidéo compressée est vide.'));
            return;
          }
          const containerMimeType = String(mimeType || 'video/webm').split(';')[0] || 'video/webm';
          const compressedFile = new File(
            [blob],
            `${file.name.replace(/\.[^/.]+$/, '')}-hdmarket.webm`,
            { type: containerMimeType, lastModified: Date.now() }
          );
          const result = {
            file: compressedFile,
            outputWidth: output.width,
            outputHeight: output.height,
            originalWidth: video.videoWidth,
            originalHeight: video.videoHeight
          };
          cleanup();
          resolve(result);
        };

        const drawFrame = () => {
          if (stopped || video.ended || video.paused) return;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          drawFrameId = requestAnimationFrame(drawFrame);
        };

        progressInterval = setInterval(() => {
          const progress = duration > 0 ? Math.min(97, (video.currentTime / duration) * 100) : 0;
          setCompressionProgress(progress);
        }, 250);

        video.onended = () => {
          setCompressionProgress(99);
          if (drawFrameId) {
            cancelAnimationFrame(drawFrameId);
            drawFrameId = 0;
          }
          setTimeout(() => {
            if (recorder?.state === 'recording') recorder.stop();
          }, 150);
        };

        recorder.start(1000);
        video.currentTime = 0;
        await video.play();
        drawFrame();
      } catch (error) {
        fail(error);
      }
    };

    video.onerror = () => fail(new Error('Erreur lors du chargement de la vidéo.'));
  }), []);

  const handleVideoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('video/')) {
      setVideoError('Le fichier doit être une vidéo (MP4, MOV, ...).');
      e.target.value = '';
      return;
    }

    setOriginalVideoSize(file.size);
    setVideoError('');
    setRemoveExistingVideo(false);

    // If file is larger than the accepted limit, compress it before upload.
    if (file.size > MAX_VIDEO_SIZE_BYTES) {
      setIsCompressingVideo(true);
      setCompressionProgress(0);

      try {
        const result = await compressVideoFile(file);
        const compressedFile = result.file;
        setCompressionProgress(100);

        if (compressedFile.size >= file.size) {
          throw new Error('La compression ne réduit pas cette vidéo.');
        }
        if (compressedFile.size > MAX_VIDEO_SIZE_BYTES) {
          throw new Error('La vidéo reste trop lourde après compression.');
        }

        setVideoFile(compressedFile);
        setVideoError('');
      } catch (error) {
        console.error('VideoCameraIcon compression error:', error);
        setVideoFile(null);
        setVideoError(
          error?.message === 'Compression vidéo non supportée par ce navigateur.'
            ? 'Votre navigateur ne permet pas de compresser cette vidéo. Essayez avec une vidéo déjà sous 20 Mo.'
            : 'La vidéo reste trop volumineuse. Essayez une vidéo plus courte ou exportée en 720p.'
        );
      } finally {
        setIsCompressingVideo(false);
        setTimeout(() => setCompressionProgress(0), 300);
        e.target.value = '';
      }
    } else {
      // File is already under 20MB, use as is
      setVideoFile(file);
      e.target.value = '';
    }
  };

  const removeVideo = () => {
    setVideoFile(null);
    setVideoError('');
    setIsCompressingVideo(false);
    setCompressionProgress(0);
    setOriginalVideoSize(0);
  };

  const handleReplaceVideo = () => {
    setRemoveExistingVideo(false);
    document.getElementById('product-form-video-input')?.click();
  };

  const handleRemoveExistingVideo = async () => {
    const confirmed = await appConfirm(
      'Supprimer la vidéo actuelle ? La suppression sera appliquée lorsque vous enregistrerez les modifications.'
    );
    if (!confirmed) return;
    setRemoveExistingVideo(true);
    setVideoError('');
  };

  const handleKeepExistingVideo = () => {
    setRemoveExistingVideo(false);
  };

  const handlePdfChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf') {
      setPdfError('Le fichier doit être un PDF.');
      return;
    }
    if (file.size > MAX_PDF_SIZE_MB * 1024 * 1024) {
      setPdfError(`Le PDF doit faire moins de ${MAX_PDF_SIZE_MB} Mo.`);
      return;
    }
    setPdfError('');
    setPdfFile(file);
    setRemovePdf(false);
    e.target.value = '';
  };

  const removePdfFile = () => {
    setPdfFile(null);
    setPdfError('');
  };

  // Builds the fiche produit PDF straight from what's already in the form —
  // no need to leave HDMarket, design a document, and come back to upload
  // it. The generated file lands in the exact same `pdfFile` state a manual
  // upload would, so everything downstream (preview, remove, submit) just works.
  const handleGeneratePdf = async () => {
    if (generatingPdf) return;
    const title = form.title?.trim();
    const price = Number(form.price);
    if (!title || !Number.isFinite(price) || price <= 0) {
      setPdfError('Ajoutez au moins un titre et un prix avant de générer la fiche.');
      return;
    }
    setGeneratingPdf(true);
    setPdfError('');
    try {
      const data = new FormData();
      data.append('title', title);
      data.append('description', form.description || '');
      data.append('price', String(price));
      if (form.discount) data.append('discount', String(form.discount));
      if (form.category) data.append('category', form.category);
      if (form.brand) data.append('brand', form.brand);
      if (form.condition) data.append('condition', form.condition);
      data.append('attributes', JSON.stringify(Array.isArray(form.attributes) ? form.attributes : []));
      const firstNewImage = files.find((item) => (item?.file || item) instanceof File);
      if (firstNewImage) {
        data.append('image', firstNewImage.file || firstNewImage);
      } else if (existingImages[0]) {
        data.append('existingImageUrl', existingImages[0]);
      }
      const response = await api.post('/products/generate-spec-sheet', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
        responseType: 'blob',
        silentGlobalError: true
      });
      const blob = response.data instanceof Blob ? response.data : new Blob([response.data], { type: 'application/pdf' });
      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'produit';
      setPdfFile(new File([blob], `fiche-${slug}.pdf`, { type: 'application/pdf' }));
      setRemovePdf(false);
    } catch (requestError) {
      let message = 'Impossible de générer la fiche PDF. Réessayez.';
      const blobData = requestError?.response?.data;
      if (blobData instanceof Blob && String(blobData.type || '').includes('json')) {
        try {
          const parsed = JSON.parse(await blobData.text());
          if (parsed?.message) message = parsed.message;
        } catch {
          // Keep the default message.
        }
      }
      setPdfError(message);
    } finally {
      setGeneratingPdf(false);
    }
  };

  const addWholesaleTier = () => {
    setForm((prev) => ({
      ...prev,
      wholesaleTiers: [...(Array.isArray(prev.wholesaleTiers) ? prev.wholesaleTiers : []), { minQty: '', unitPrice: '', label: '' }]
    }));
  };

  const updateWholesaleTier = (index, field, value) => {
    setForm((prev) => {
      const tiers = Array.isArray(prev.wholesaleTiers) ? [...prev.wholesaleTiers] : [];
      const current = tiers[index] || { minQty: '', unitPrice: '', label: '' };
      tiers[index] = { ...current, [field]: value };
      return { ...prev, wholesaleTiers: tiers };
    });
  };

  const removeWholesaleTier = (index) => {
    setForm((prev) => {
      const tiers = Array.isArray(prev.wholesaleTiers) ? [...prev.wholesaleTiers] : [];
      tiers.splice(index, 1);
      return { ...prev, wholesaleTiers: tiers };
    });
  };

  const addProductAttribute = () => {
    setForm((prev) => ({
      ...prev,
      attributes: [...(Array.isArray(prev.attributes) ? prev.attributes : []), { ...ATTRIBUTE_TEMPLATE }]
    }));
  };

  const updateProductAttribute = (index, field, value) => {
    setForm((prev) => {
      const attributes = Array.isArray(prev.attributes) ? [...prev.attributes] : [];
      const current = attributes[index] || { ...ATTRIBUTE_TEMPLATE };
      const next = { ...current, [field]: value };
      if (field === 'type' && value !== 'select') {
        next.options = [];
      }
      if (field === 'type' && value === 'select' && !Array.isArray(current.options)) {
        next.options = [''];
      }
      attributes[index] = next;
      return { ...prev, attributes };
    });
  };

  const removeProductAttribute = (index) => {
    setForm((prev) => {
      const attributes = Array.isArray(prev.attributes) ? [...prev.attributes] : [];
      attributes.splice(index, 1);
      return { ...prev, attributes };
    });
  };

  const addProductAttributeOption = (attributeIndex) => {
    setForm((prev) => {
      const attributes = Array.isArray(prev.attributes) ? [...prev.attributes] : [];
      const current = attributes[attributeIndex];
      if (!current) return prev;
      attributes[attributeIndex] = {
        ...current,
        options: [...(Array.isArray(current.options) ? current.options : []), '']
      };
      return { ...prev, attributes };
    });
  };

  const updateProductAttributeOption = (attributeIndex, optionIndex, value) => {
    setForm((prev) => {
      const attributes = Array.isArray(prev.attributes) ? [...prev.attributes] : [];
      const current = attributes[attributeIndex];
      if (!current) return prev;
      const options = Array.isArray(current.options) ? [...current.options] : [];
      const previousKey = String(options[optionIndex] || '').trim().toLowerCase();
      options[optionIndex] = value;
      // Keep any per-option price/image/availability attached to the renamed option.
      const nextKey = String(value || '').trim().toLowerCase();
      const migrateKey = (map) => {
        if (!map || !previousKey || previousKey === nextKey || map[previousKey] == null) return map;
        const next = { ...map, [nextKey]: map[previousKey] };
        delete next[previousKey];
        return next;
      };
      attributes[attributeIndex] = {
        ...current,
        options,
        optionPrices: migrateKey(current.optionPrices),
        optionDiscounts: migrateKey(current.optionDiscounts),
        optionImages: migrateKey(current.optionImages),
        optionOutOfStock: migrateKey(current.optionOutOfStock)
      };
      return { ...prev, attributes };
    });
  };

  const updateImageVariant = (combinedIndex, field, value) => {
    setImageVariants((prev) => {
      const current = prev[combinedIndex] || { label: '', price: '', outOfStock: false };
      const entry = { ...current, [field]: value };
      if (field === 'price' && !Number(value)) delete entry.discount;
      const next = { ...prev, [combinedIndex]: entry };
      if (!String(entry.label || '').trim() && String(entry.price ?? '') === '' && !entry.outOfStock) {
        delete next[combinedIndex];
      }
      return next;
    });
  };

  const updateImageDescription = (combinedIndex, value) => {
    const description = String(value || '').slice(0, MAX_IMAGE_DESCRIPTION_LENGTH);
    setImageDescriptions((prev) => {
      const next = { ...prev };
      if (description) next[combinedIndex] = description;
      else delete next[combinedIndex];
      return next;
    });
  };

  // Keep descriptions and option→image links aligned when an image is removed:
  // drop the removed slot and shift every entry after it.
  const shiftAttributeOptionImages = (removedIndex) => {
    setImageDescriptions((prev) => {
      const next = {};
      Object.entries(prev).forEach(([key, description]) => {
        const index = Number(key);
        if (!Number.isInteger(index) || index === removedIndex) return;
        next[index > removedIndex ? index - 1 : index] = description;
      });
      return next;
    });
    setImageVariants((prev) => {
      const next = {};
      Object.entries(prev).forEach(([key, entry]) => {
        const index = Number(key);
        if (!Number.isInteger(index) || index === removedIndex) return;
        next[index > removedIndex ? index - 1 : index] = entry;
      });
      return next;
    });
    setForm((prev) => {
      const attributes = (Array.isArray(prev.attributes) ? prev.attributes : []).map((attribute) => {
        if (!attribute?.optionImages) return attribute;
        const optionImages = {};
        Object.entries(attribute.optionImages).forEach(([key, value]) => {
          const index = Number(value);
          if (!Number.isInteger(index) || index === removedIndex) return;
          optionImages[key] = index > removedIndex ? index - 1 : index;
        });
        return {
          ...attribute,
          optionImages: Object.keys(optionImages).length ? optionImages : undefined
        };
      });
      return { ...prev, attributes };
    });
  };

  // Serialize the per-photo variants into one select attribute (options in
  // photo order; a variant price requires the buyer to choose, so the
  // attribute becomes required as soon as any price is set).
  const buildImageVariantAttribute = () => {
    return serializeImageVariants(imageVariants, imageVariantName);
  };

  // Keep the option and its price together; descriptions are optional detail.
  const renderImageVariantFields = (combinedIndex) => {
    const entry = imageVariants[combinedIndex] || {};
    const imageDescription = imageDescriptions[combinedIndex] || '';
    const preview = optionPricing({ optionPrices: { photo: entry.price } }, 'photo',
      entry.discount === '' || entry.discount == null ? form.discount : entry.discount);
    return <div className="pf-variant-fields">
      <label><span>{String(imageVariantName || '').trim() || 'Option'}</span>
        <input type="text" value={entry.label || ''} onChange={e => updateImageVariant(combinedIndex, 'label', e.target.value)}
          placeholder={`Photo ${combinedIndex + 1} (nom optionnel)`} className="pf-input" />
      </label>
      <label><span>Prix de cette option</span>
        <input type="number" min="0" inputMode="numeric" value={entry.price ?? ''}
          onChange={e => updateImageVariant(combinedIndex, 'price', e.target.value)} placeholder="Utiliser le prix principal" className="pf-input" />
      </label>
      {preview && <>
        <label><span>Remise de cette option (%)</span>
          <input type="number" min="0" max="99" step="0.01" inputMode="decimal"
            value={entry.discount ?? ''} placeholder={String(form.discount || 0)}
            onChange={e => updateImageVariant(combinedIndex, 'discount', e.target.value === '' ? '' : Math.min(99, Math.max(0, Number(e.target.value))))}
            className="pf-input" />
        </label>
        <p>Vide = remise globale · 0 = sans remise</p>
        <p>Prix final <strong>{formatPriceWithStoredSettings(preview.unitPrice)}</strong>
          {preview.originalPrice && <> · <s>{formatPriceWithStoredSettings(preview.originalPrice)}</s>
            {' '}· Économie de {formatPriceWithStoredSettings(preview.originalPrice - preview.unitPrice)}</>}
        </p>
      </>}
      <label className="pf-stock"><span>Rupture de stock</span>
        <input type="checkbox" checked={Boolean(entry.outOfStock)} onChange={e => updateImageVariant(combinedIndex, 'outOfStock', e.target.checked)} />
      </label>
      <details><summary>Description de cette photo</summary>
        <label><span className="sr-only">Description de la photo {combinedIndex + 1}</span>
          <textarea value={imageDescription} onChange={e => updateImageDescription(combinedIndex, e.target.value)}
            maxLength={MAX_IMAGE_DESCRIPTION_LENGTH} rows={2} placeholder="Vue de face, détail du tissu…" className="pf-input" />
        </label>
        <small>{imageDescription.length}/{MAX_IMAGE_DESCRIPTION_LENGTH}</small>
      </details>
    </div>;
  };

  const removeProductAttributeOption = (attributeIndex, optionIndex) => {
    setForm((prev) => {
      const attributes = Array.isArray(prev.attributes) ? [...prev.attributes] : [];
      const current = attributes[attributeIndex];
      if (!current) return prev;
      const options = Array.isArray(current.options) ? [...current.options] : [];
      const removedKey = String(options[optionIndex] || '').trim().toLowerCase();
      options.splice(optionIndex, 1);
      const dropKey = (map) => {
        if (!map || !removedKey || map[removedKey] == null) return map;
        const next = { ...map };
        delete next[removedKey];
        return Object.keys(next).length ? next : undefined;
      };
      attributes[attributeIndex] = {
        ...current,
        options: options.length ? options : [''],
        optionPrices: dropKey(current.optionPrices),
        optionDiscounts: dropKey(current.optionDiscounts),
        optionImages: dropKey(current.optionImages),
        optionOutOfStock: dropKey(current.optionOutOfStock)
      };
      return { ...prev, attributes };
    });
  };

  const updatePhysicalField = (group, field, value) => {
    setForm((prev) => ({
      ...prev,
      physical: {
        ...(prev.physical || {}),
        [group]: {
          ...((prev.physical && prev.physical[group]) || {}),
          [field]: value
        }
      }
    }));
  };

  const findRecentlyCreatedProduct=async()=>{
    if(productId||!submitIdempotencyKeyRef.current)return null;
    const{data}=await api.get(`/products/creation-request/${submitIdempotencyKeyRef.current}`,{skipCache:true,silentGlobalError:true,matchesAuthSession:token=>Boolean(user?.token)&&token===user.token,headers:{'x-skip-cache':'1',...(countryScope?{'x-country-id':String(countryScope)}:{})}});
    return data?.creationRequestId===submitIdempotencyKeyRef.current?data:null;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (loading || mediaOptimization.active || isCompressingVideo) return;
    // Enter in a field advances the form; publishing is reserved for review.
    if (activeStep !== 3) { continueStep(); return; }
    if(!user?.token||(countryContext&&!countryScope)){await appAlert('Votre session ou marché n’est pas prêt. Réessayez.');return;}
    if(pendingPhotos||draftOffer){await appAlert('Attendez la confirmation des photos ou reprenez votre brouillon.');return;}
    setInstallmentError('');
    setWholesaleError('');
    setWarrantyError('');

    const missingFields = getMissingProductFormFields(form, {
      requireImage: !isEditing,
      hasImages: totalImageCount > 0
    });
    if (missingFields.length) {
      const nextErrors = missingFields.reduce((errors, field) => ({
        ...errors,
        [field.name]: `${field.label} requis.`
      }), {});
      setFieldErrors((current) => ({ ...current, ...nextErrors }));
      setValidationSummary(missingFields);
      focusFirstInvalidField(missingFields);
      return;
    }
    setValidationSummary([]);
    if (scheduleAllowed && form.scheduledPublishAt && (!isEditing || form.scheduledPublishAt!==initialFormRef.current?.scheduledPublishAt) && !isValidSchedule(form.scheduledPublishAt)) {
      await appAlert('Choisissez une date de publication entre une minute et 90 jours à venir.');
      return;
    }

    if (form.socialVideoUrl?.trim() && !isValidSocialVideoUrl(form.socialVideoUrl)) {
      goToStep(1);
      setOpenPanels(current => ({...current, social:true}));
      await appAlert('Le lien vidéo doit être un lien Facebook ou TikTok valide.');
      return;
    }

    if (!isEditing && isPerishableCategory) {
      const start = form.perishableStartDate ? new Date(form.perishableStartDate) : null;
      const end = form.perishableEndDate ? new Date(form.perishableEndDate) : null;
      if (!start || Number.isNaN(start.getTime()) || !end || Number.isNaN(end.getTime())) {
        goToStep(0);
        await appAlert('Une date de début et une date de péremption sont requises pour cette catégorie.');
        return;
      }
      if (end <= start) {
        goToStep(0);
        await appAlert('La date de péremption doit être postérieure à la date de début.');
        return;
      }
    }

    const showSaleIssue = (setError, message) => {
      goToStep(2);
      const section = setError === setWarrantyError ? 'warranty' : setError === setInstallmentError ? 'installment' : 'wholesale';
      setOpenPanels(previous => ({ ...previous, [section]: true }));
      setError(message);
      window.setTimeout(()=>sectionRefs.current[section]?.scrollIntoView({ block:'start' }),100);
    };
    if (form.installmentEnabled) {
      if (!isBoutiqueOwner) {
        showSaleIssue(setInstallmentError, 'Seules les boutiques peuvent activer le paiement par tranche.');
        return;
      }
      const minAmount = Number(form.installmentMinAmount || 0);
      const duration = Number(form.installmentDuration || 0);
      const startDate = form.installmentStartDate ? new Date(form.installmentStartDate) : null;
      const endDate = form.installmentEndDate ? new Date(form.installmentEndDate) : null;
      const priceValue = Number(form.price || 0);
      if (!Number.isFinite(minAmount) || minAmount <= 0) {
        showSaleIssue(setInstallmentError, 'Le minimum du premier paiement est requis.');
        return;
      }
      if (Number.isFinite(priceValue) && priceValue > 0 && minAmount > priceValue) {
        showSaleIssue(setInstallmentError, 'Le minimum du premier paiement ne peut pas dépasser le prix du produit.');
        return;
      }
      if (!Number.isInteger(duration) || duration <= 0) {
        showSaleIssue(setInstallmentError, 'La durée du paiement par tranche doit être exprimée en jours.');
        return;
      }
      if (!startDate || Number.isNaN(startDate.getTime()) || !endDate || Number.isNaN(endDate.getTime())) {
        showSaleIssue(setInstallmentError, 'Les dates de début et de fin sont requises.');
        return;
      }
      if (endDate <= startDate) {
        showSaleIssue(setInstallmentError, 'La date de fin doit être après la date de début.');
        return;
      }
      const dateDuration = Math.round((endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000));
      if (dateDuration !== duration) {
        showSaleIssue(setInstallmentError, `La durée doit correspondre à l'écart des dates (${dateDuration} jours).`);
        return;
      }
    }

    if (form.wholesaleEnabled) {
      if (!isBoutiqueOwner) {
        showSaleIssue(setWholesaleError, 'Seules les boutiques peuvent activer la vente en gros.');
        return;
      }
      const rawTiers = Array.isArray(form.wholesaleTiers) ? form.wholesaleTiers : [];
      if (!rawTiers.length) {
        showSaleIssue(setWholesaleError, 'Ajoutez au moins un palier de quantité.');
        return;
      }
      const normalizedTiers = rawTiers
        .map((tier) => ({
          minQty: Number(tier?.minQty),
          unitPrice: Number(tier?.unitPrice),
          label: String(tier?.label || '').trim()
        }))
        .sort((a, b) => a.minQty - b.minQty);

      const seen = new Set();
      let previousUnitPrice = null;
      for (const tier of normalizedTiers) {
        if (!Number.isInteger(tier.minQty) || tier.minQty < 2) {
          showSaleIssue(setWholesaleError, 'Chaque palier doit commencer à partir de 2 unités.');
          return;
        }
        if (!Number.isFinite(tier.unitPrice) || tier.unitPrice <= 0) {
          showSaleIssue(setWholesaleError, 'Chaque palier doit avoir un prix unitaire valide.');
          return;
        }
        if (seen.has(tier.minQty)) {
          showSaleIssue(setWholesaleError, 'Les quantités minimum doivent être uniques.');
          return;
        }
        seen.add(tier.minQty);
        if (previousUnitPrice !== null && tier.unitPrice > previousUnitPrice) {
          showSaleIssue(setWholesaleError,
            'Le prix unitaire ne peut pas augmenter quand la quantité minimum augmente.'
          );
          return;
        }
        previousUnitPrice = tier.unitPrice;
      }
    }

    if (form.warrantyEnabled) {
      const period = Number(form.warrantyPeriodValue || 0);
      if (!Number.isInteger(period) || period < 1 || period > 120) {
        showSaleIssue(setWarrantyError, 'Indiquez une période de garantie entre 1 et 120.');
        return;
      }
    }

    if (!form.deliveryAvailable && !form.pickupAvailable) {
      goToStep(2);
      await appAlert('Activez au moins un mode de réception: retrait boutique ou livraison.');
      return;
    }
    if (!form.deliveryAvailable) {
      setForm((prev) => ({ ...prev, deliveryFeeEnabled: false, deliveryFee: '' }));
    }
    if (form.deliveryAvailable && form.deliveryFeeEnabled) {
      const deliveryFeeValue = Number(form.deliveryFee || 0);
      if (!Number.isFinite(deliveryFeeValue) || deliveryFeeValue < 0) {
        goToStep(2);
        await appAlert('Les frais de livraison doivent être un montant positif ou nul.');
        return;
      }
    }

    const scrollContainer = isEmbeddedMobile ? formShellRef.current?.parentElement : null;
    submissionViewportRef.current = {
      scrollContainer,
      scrollTop: scrollContainer instanceof HTMLElement ? scrollContainer.scrollTop : 0
    };
    if (isEmbeddedMobile && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setLoading(true);
    if (videoFile) {
      setIsUploadingVideo(true);
      setUploadProgress(0);
    }
    try {
      const imageVariantAttribute = buildImageVariantAttribute();
      const normalizedAttributes = normalizeProductAttributes([
        ...(imageVariantAttribute ? [imageVariantAttribute] : []),
        // Prices and image links belong to the photo variants only; the
        // generic attribute editor carries price-neutral choices.
        ...(Array.isArray(form.attributes) ? form.attributes : []).map((attribute) =>
          attribute && typeof attribute === 'object'
            ? { ...attribute, optionImages: undefined, optionPrices: undefined, optionDiscounts: undefined, optionOutOfStock: undefined }
            : attribute
        )
      ]);
      const physicalPayload = {
        weight: {
          value: form.physical?.weight?.value,
          unit: form.physical?.weight?.unit || 'kg'
        },
        dimensions: {
          length: form.physical?.dimensions?.length,
          width: form.physical?.dimensions?.width,
          height: form.physical?.dimensions?.height,
          unit: form.physical?.dimensions?.unit || 'cm'
        }
      };
      // On update the backend applies fields partially (anything omitted keeps
      // its current value), so only send what actually changed since the form
      // was hydrated — smaller payloads and no accidental overwrites.
      const baseline = productId ? initialFormRef.current : null;
      const unchanged = (key, current) => {
        if (!baseline) return false;
        try {
          return JSON.stringify(current ?? null) === JSON.stringify(baseline[key] ?? null);
        } catch {
          return false;
        }
      };
      const data=new FormData();
      if(!productId){
        const snapshot=buildDraftSnapshot();
        if(draftKey && !(await persistDraft({key:draftKey,snapshot,generation:draftGenerationRef.current}))){
          await appAlert('Impossible de conserver la référence de publication sur cet appareil. Libérez de l’espace et réessayez.');return;
        }
        data.append('creationRequestId',snapshot.creationRequestId);
      }else if(draftKey&&photoUploadItems.length)await persistDraft({key:draftKey,snapshot:buildDraftSnapshot(),generation:draftGenerationRef.current});
      Object.entries(form).forEach(([k, v]) => {
        if (['wholesaleTiers', 'attributes', 'physical', 'tagIds', 'aiTagIds'].includes(k)) return;
        if(k==='scheduledPublishAt'){
          if(!scheduleAllowed||unchanged(k,v)||(!productId&&!v))return;
          data.append(k,v||'');
          return;
        }
        if (['wholesaleEnabled', 'onlineExclusive'].includes(k) && !isBoutiqueOwner) return;
        if (
          ['discount', 'installmentMinAmount', 'installmentDuration', 'installmentLatePenaltyRate', 'deliveryFee'].includes(k) &&
          (v === '' || v === null || v === undefined)
        ) {
          if (k === 'discount' && Number(baseline?.discount) > 0) data.append(k, '0');
          return;
        }
        if (['installmentStartDate', 'installmentEndDate'].includes(k) && !v) return;
        // Immutable after creation — never resend on an update (would be
        // rejected server-side anyway), and skip if empty on create too.
        if (['perishableStartDate', 'perishableEndDate'].includes(k) && (isEditing || !v)) return;
        if (unchanged(k, v)) return;
        data.append(k, v);
      });
      if (isBoutiqueOwner) {
        const normalizeTiers = (tiers) => (Array.isArray(tiers) ? tiers : [])
          .map((tier) => ({
            minQty: Number(tier?.minQty),
            unitPrice: Number(tier?.unitPrice),
            label: String(tier?.label || '').trim()
          }))
          .filter((tier) => Number.isFinite(tier.minQty) && Number.isFinite(tier.unitPrice))
          .sort((a, b) => a.minQty - b.minQty);
        const normalizedWholesaleTiers = normalizeTiers(form.wholesaleTiers);
        const baselineTiers = baseline ? normalizeTiers(baseline.wholesaleTiers) : null;
        if (!baseline || JSON.stringify(normalizedWholesaleTiers) !== JSON.stringify(baselineTiers)) {
          data.append('wholesaleTiers', JSON.stringify(normalizedWholesaleTiers));
        }
      }
      // Attributes are always sent: their payload merges the form state with
      // the image-variant editor, so a cheap baseline comparison can't tell
      // whether they changed. The backend write is idempotent.
      data.append('attributes', JSON.stringify(normalizedAttributes));
      if (!unchanged('physical', form.physical)) data.append('physical', JSON.stringify(physicalPayload));
      if (!unchanged('tagIds', form.tagIds || [])) data.append('tagIds', JSON.stringify(form.tagIds || []));
      if (!unchanged('aiTagIds', form.aiTagIds || [])) data.append('aiTagIds', JSON.stringify(form.aiTagIds || []));
      // New photos are appended to the product's existing photos server-side.
      // On create the append order IS the final order, so append in display
      // order. On update the whole final array is permuted via `imageOrder`.
      const appendFilesInDisplayOrder = (() => {
        const natural = files.slice(0, maxImagesLimit);
        if (productId) return natural;
        const newOrder = Array.isArray(displayOrder)
          ? displayOrder
              .filter((index) => index >= existingImages.length)
              .map((index) => index - existingImages.length)
          : null;
        if (!newOrder || newOrder.length !== natural.length) return natural;
        return newOrder.map((index) => natural[index]).filter(Boolean);
      })();
      if(appendFilesInDisplayOrder.length)data.append('stagedImageKeys',JSON.stringify(appendFilesInDisplayOrder.map(item=>item.uploadKey)));
      const submittedImageCount = existingImages.length + Math.min(files.length, maxImagesLimit);
      // Permutation of the final images array in display order (updates only).
      if (productId && isValidPermutation(displayOrder, submittedImageCount)) {
        data.append('imageOrder', JSON.stringify(displayOrder));
      }
      const descriptionIndices = isValidPermutation(displayOrder, submittedImageCount) && !productId
        ? displayOrder
        : Array.from({ length: submittedImageCount }, (_, index) => index);
      data.append('imageDescriptions', JSON.stringify(
        descriptionIndices.map((imageIndex) =>
          String(imageDescriptions[imageIndex] || '').trim().slice(0, MAX_IMAGE_DESCRIPTION_LENGTH)
        )
      ));
      data.append('newImageStudioMetadata', JSON.stringify(
        appendFilesInDisplayOrder.map((item) => item?.studioMetadata ? {
          output: item.studioMetadata.state?.output,
          qualityScore: item.studioMetadata.quality?.score,
          complianceStatus: item.studioMetadata.quality?.checks,
          aiOperationsApplied: item.studioMetadata.state?.aiOperations || [],
          editState: item.studioMetadata.state
        } : null)
      ));
      const replacementTargets = [];
      const replacementMetadata = [];
      const stagedEditedKeys=[];
      Object.entries(imageReplacements)
        .sort(([left], [right]) => Number(left) - Number(right))
        .forEach(([index, replacement]) => {
          if (!(replacement?.file instanceof File) || !existingImages[Number(index)]) return;
          stagedEditedKeys.push(replacement.uploadKey);
          replacementTargets.push(existingImages[Number(index)]);
          replacementMetadata.push({
            originalImage: existingImages[Number(index)],
            output: replacement.state?.output,
            qualityScore: replacement.quality?.score,
            complianceStatus: replacement.quality?.checks,
            aiOperationsApplied: replacement.state?.aiOperations || [],
            editState: replacement.state
          });
        });
      if (replacementTargets.length) {
        data.append('stagedEditedImageKeys',JSON.stringify(stagedEditedKeys));
        data.append('imageReplacementTargets', JSON.stringify(replacementTargets));
        data.append('imageStudioMetadata', JSON.stringify(replacementMetadata));
      }
      removedImages.forEach((image) => data.append('removeImages', image));
      if (videoFile) {
        data.append('video', videoFile);
        data.append('videoMuted', videoMuted ? 'true' : 'false');
      }
      if (pdfFile) {
        data.append('pdf', pdfFile);
      }
      if (removePdf) {
        data.append('removePdf', 'true');
      }
      if (removeExistingVideo) {
        data.append('removeVideo', 'true');
      }
      const url = `/products${productId ? `/${productId}` : ''}`;
      const method = productId ? 'put' : 'post';
      const idempotencyKey=createIdempotencyKey(productId?'product-update':'product-attempt');
      const res=await api[method](url,data,{
        matchesAuthSession:token=>Boolean(user?.token)&&token===user.token,
        headers:{'Content-Type':'multipart/form-data','Idempotency-Key':idempotencyKey,...(countryScope?{'x-country-id':String(countryScope)}:{})},
        onUploadProgress: (event) => {
          if (event.total) {
            const percentCompleted = Math.round((event.loaded * 100) / event.total);
            setUploadProgress(percentCompleted);
          }
        }
      });
      if (productId) {
        editCompletedRef.current=true;
        clearDraft();
        invalidateProductViews(res.data?._id || productId, res.data?.slug || initialValues?.slug);
        onUpdated?.(res.data);
      } else {
        // Reset before notifying the parent, because the success callback can
        // close the modal while this component remains mounted for its next use.
        resetPublishedForm();
        onCreated?.(res.data);
      }

    } catch (e) {
      if (!productId && isApiPossiblyCommittedError(e)) {
        try {
          const recoveredProduct = await findRecentlyCreatedProduct();
          if (recoveredProduct?._id) {
            resetPublishedForm();
            onCreated?.(recoveredProduct);
            await appAlert(
              'Annonce enregistrée. Le réseau a mis du temps à répondre, mais le produit est déjà dans vos annonces.'
            );
            return;
          }
        } catch {
          // Keep the original upload error below.
        }
      }
      if(e.response?.data?.code==='PHOTO_STAGE_MISSING')retryPhotoUploads(photoUploadItems.map(item=>item.uploadKey));
      await appAlert(e.response?.data?.message || e.message);
    } finally {
      setLoading(false);
      setIsUploadingVideo(false);
      setUploadProgress(0);
    }
  };

  const getEffectiveBaseListingPrice = () => {
    const rawBasePrice = Number(form.price) || 0;
    const discountRate = Number(form.discount) || 0;
    return discountRate > 0 && discountRate < 100
      ? Number((rawBasePrice * (1 - discountRate / 100)).toFixed(2))
      : rawBasePrice;
  };

  const getHighestListingPrice = () => {
    const imageVariantAttribute = buildImageVariantAttribute();
    const paymentAttributes = normalizeProductAttributes([
      ...(imageVariantAttribute ? [imageVariantAttribute] : []),
      ...(Array.isArray(form.attributes) ? form.attributes : []).map((attribute) =>
        attribute && typeof attribute === 'object'
          ? { ...attribute, optionImages: undefined, optionPrices: undefined, optionDiscounts: undefined, optionOutOfStock: undefined }
          : attribute
      )
    ]);
    return getHighestProductPrice({
      productAttributes: paymentAttributes,
      basePrice: getEffectiveBaseListingPrice()
    });
  };

  const calculateCommission = () => {
    const price = getHighestListingPrice();
    return Math.round(price * commissionRatePercent + Number.EPSILON) / 100;
  };

  cropMoveRef.current = handleCropMouseMove;
  cropUpRef.current = handleCropMouseUp;

  useEffect(() => {
    if (!croppingImage) return;
    const onMove = (e) => {
      if (e.touches) return;
      cropMoveRef.current(e);
    };
    const onUp = () => cropUpRef.current();
    if (isDragging || isPanning || isResizingCrop) {
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    }
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, [croppingImage, isDragging, isPanning, isResizingCrop]);

  useEffect(() => {
    if (!initialValues) {
      setExistingImages([]);
      setExistingVideoUrl(null);
      setRemoveExistingVideo(false);
      setExistingPdf(null);
      setRemovePdf(false);
      setRemovedImages([]);
      setImageVariants({});
      setImageVariantName('Couleur');
      setImageDescriptions({});
      return;
    }
    // The photo-linked attribute is edited under the image cards; explode it
    // back into per-image entries and keep the rest in the generic editor.
    const {
      attributes: hydratedAttributes,
      imageLinkedAttribute,
      imageVariants: hydratedVariants
    } = hydrateImageVariantsFromAttributes(initialValues.pendingListingAttributes || initialValues.attributes);
    if (imageLinkedAttribute) {
      setImageVariants(hydratedVariants);
      setImageVariantName(imageLinkedAttribute.name || 'Couleur');
    } else {
      setImageVariants({});
      setImageVariantName('Couleur');
    }
    editCompletedRef.current=false;
    const hydratedForm = {
      scheduledPublishAt: canScheduleListing(initialValues)&&initialValues.scheduledPublishAt?new Date(initialValues.scheduledPublishAt).toISOString():'',
      title: initialValues.title || '',
      description: initialValues.description || '',
      brand: initialValues.brand || '',
      tagIds: Array.isArray(initialValues.tags)
        ? initialValues.tags.filter((tag) => !tag?.assignmentSource || tag.assignmentSource === 'manual').map((tag) => String(tag?._id || tag)).filter(Boolean).slice(0, 10)
        : [],
      aiTagIds: Array.isArray(initialValues.tags)
        ? initialValues.tags.filter((tag) => tag?.assignmentSource === 'ai').map((tag) => String(tag?._id || tag)).filter(Boolean)
        : [],
      price:
        initialValues.pendingPriceBeforeDiscount !== undefined && initialValues.pendingPriceBeforeDiscount !== null
          ? initialValues.pendingPriceBeforeDiscount
          : initialValues.pendingPrice !== undefined && initialValues.pendingPrice !== null
            ? initialValues.pendingPrice
        : initialValues.priceBeforeDiscount !== undefined && initialValues.priceBeforeDiscount !== null
          ? initialValues.priceBeforeDiscount
          : initialValues.price || '',
      category: initialValues.category || '',
      perishableStartDate: initialValues.perishableStartDate
        ? new Date(initialValues.perishableStartDate).toISOString().slice(0, 10)
        : '',
      perishableEndDate: initialValues.perishableEndDate
        ? new Date(initialValues.perishableEndDate).toISOString().slice(0, 10)
        : '',
      condition: initialValues.condition || 'new',
      operator: initialValues.operator || 'MTN',
      discount:
        typeof initialValues.pendingDiscount === 'number' || typeof initialValues.pendingDiscount === 'string'
          ? initialValues.pendingDiscount
          : typeof initialValues.discount === 'number' || typeof initialValues.discount === 'string'
          ? initialValues.discount
          : '',
      onlineExclusive: initialValues.onlineExclusive === true,
      installmentEnabled: Boolean(initialValues.installmentEnabled),
      installmentMinAmount:
        initialValues.installmentMinAmount !== undefined && initialValues.installmentMinAmount !== null
          ? initialValues.installmentMinAmount
          : '',
      installmentDuration:
        initialValues.installmentDuration !== undefined && initialValues.installmentDuration !== null
          ? initialValues.installmentDuration
          : '',
      installmentStartDate: initialValues.installmentStartDate
        ? new Date(initialValues.installmentStartDate).toISOString().slice(0, 10)
        : '',
      installmentEndDate: initialValues.installmentEndDate
        ? new Date(initialValues.installmentEndDate).toISOString().slice(0, 10)
        : '',
      installmentLatePenaltyRate:
        initialValues.installmentLatePenaltyRate !== undefined &&
        initialValues.installmentLatePenaltyRate !== null
          ? initialValues.installmentLatePenaltyRate
          : '',
      installmentMaxMissedPayments:
        initialValues.installmentMaxMissedPayments !== undefined &&
        initialValues.installmentMaxMissedPayments !== null
          ? initialValues.installmentMaxMissedPayments
          : 3,
      installmentRequireGuarantor: Boolean(initialValues.installmentRequireGuarantor),
      wholesaleEnabled: Boolean(initialValues.wholesaleEnabled),
      wholesaleTiers: Array.isArray(initialValues.wholesaleTiers)
        ? initialValues.wholesaleTiers.map((tier) => ({
            minQty: tier?.minQty ?? '',
            unitPrice: tier?.unitPrice ?? '',
            label: tier?.label || ''
          }))
        : [],
      quotationEnabled: initialValues.quotationEnabled !== false,
      warrantyEnabled: Boolean(initialValues.warrantyEnabled),
      warrantyPeriodValue:
        initialValues.warrantyPeriodValue !== undefined && initialValues.warrantyPeriodValue !== null
          ? initialValues.warrantyPeriodValue
          : '',
      warrantyPeriodUnit: initialValues.warrantyPeriodUnit || 'months',
      attributes: hydratedAttributes
        .filter((attribute) => attribute !== imageLinkedAttribute)
        .map((attribute) => ({
          ...attribute,
          options:
            attribute.type === 'select'
              ? Array.isArray(attribute.options) && attribute.options.length
                ? attribute.options
                : ['']
              : []
        })),
      physical: {
        weight: {
          value: initialValues.physical?.weight?.value ?? '',
          unit: initialValues.physical?.weight?.unit || 'kg'
        },
        dimensions: {
          length: initialValues.physical?.dimensions?.length ?? '',
          width: initialValues.physical?.dimensions?.width ?? '',
          height: initialValues.physical?.dimensions?.height ?? '',
          unit: initialValues.physical?.dimensions?.unit || 'cm'
        }
      },
      deliveryAvailable: initialValues.deliveryAvailable !== false,
      pickupAvailable: initialValues.pickupAvailable !== false,
      deliveryFeeEnabled: initialValues.deliveryFeeEnabled !== false,
      deliveryFee:
        initialValues.deliveryFee !== undefined && initialValues.deliveryFee !== null
          ? initialValues.deliveryFee
          : '',
      socialVideoUrl: initialValues.socialVideoUrl || ''
    };
    setForm(hydratedForm);
    initialFormRef.current = hydratedForm;
    setExistingImages(Array.isArray(initialValues.images) ? initialValues.images : []);
    setImageDescriptions(
      (Array.isArray(initialValues.imageDescriptions) ? initialValues.imageDescriptions : []).reduce(
        (descriptions, description, index) => {
          const normalized = String(description || '').slice(0, MAX_IMAGE_DESCRIPTION_LENGTH);
          if (normalized) descriptions[index] = normalized;
          return descriptions;
        },
        {}
      )
    );
    setImageReplacements({});
    setVideoFile(null);
    setExistingVideoUrl(initialValues.video || null);
    setRemoveExistingVideo(false);
    setVideoError('');
    setExistingPdf(initialValues.pdf || null);
    setRemovePdf(false);
    setRemovedImages([]);
    setDisplayOrder(null);
  }, [initialValues]);

  const studioImages = useMemo(() => [
    ...existingImages.map((url, index) => ({
      url: imageReplacements[index]?.url || url,
      originalUrl: url,
      file: imageReplacements[index]?.file,uploadKey:imageReplacements[index]?.uploadKey,
      name: imageReplacements[index]?.file?.name || `produit-${index + 1}.webp`,
      existing: true
    })),
    ...imagePreviews.map((preview, index) => ({
      ...preview,
      file: files[index]?.file || files[index],uploadKey:files[index]?.uploadKey,
      existing: false
    }))
  ], [existingImages, files, imagePreviews, imageReplacements]);

  // Photos in display order — the first one becomes the cover / main photo.
  const orderedStudioImages = useMemo(
    () => applyOrder(studioImages, displayOrder),
    [studioImages, displayOrder]
  );
  const totalImageCount = studioImages.length;

  const moveImage = (combinedIndex, direction) => {
    const next = moveInOrder(displayOrder, totalImageCount, combinedIndex, direction);
    if (next) setDisplayOrder(next);
  };

  const reconcileImageOrderAfterRemove = (combinedIndex) => {
    setDisplayOrder((prev) => reconcileOrderAfterRemove(prev, combinedIndex));
  };

  const reconcileImageOrderAfterAdd = (addedCount, previousTotal) => {
    setDisplayOrder((prev) => reconcileOrderAfterAdd(prev, addedCount, previousTotal));
  };

  const handleStudioSave = useCallback(async ({ file, files: batchFiles, sourceIndex, state, quality }) => {
    const results = Array.isArray(batchFiles) ? batchFiles : [{ file, sourceIndex }];
    const existingCount = existingImages.length;
    const newReplacementPreviews = [];

    results.forEach(({ file: editedFile, sourceIndex: absoluteIndex }) => {
      if (!(editedFile instanceof File)) return;
      const previewUrl = URL.createObjectURL(editedFile);
      if (absoluteIndex < existingCount) {
        setImageReplacements((prev) => {
          if (prev[absoluteIndex]?.url?.startsWith('blob:')) URL.revokeObjectURL(prev[absoluteIndex].url);
          return {
            ...prev,
            [absoluteIndex]: { file: editedFile, url: previewUrl, state, quality, uploadKey: createPhotoKey() }
          };
        });
        return;
      }
      newReplacementPreviews.push({ index: absoluteIndex - existingCount, file: editedFile, url: previewUrl });
    });

    if (newReplacementPreviews.length) {
      setFiles((prev) => {
        const next = [...prev];
        newReplacementPreviews.forEach(({ index, file: editedFile }) => {
          if (next[index]) next[index] = { ...next[index], file: editedFile, cropped: true, uploadKey: createPhotoKey(), studioMetadata: { state, quality } };
        });
        return next;
      });
      setImagePreviews((prev) => {
        const next = [...prev];
        newReplacementPreviews.forEach(({ index, file: editedFile, url }) => {
          if (next[index]?.url?.startsWith('blob:')) URL.revokeObjectURL(next[index].url);
          if (next[index]) next[index] = { ...next[index], name: editedFile.name, url };
        });
        return next;
      });
    }
    setImageError('');
  }, [existingImages.length]);

  const isPerishableCategory = useMemo(
    () => isPerishableCategoryValue(form.category, getCategoryMeta),
    [form.category, getCategoryMeta]
  );

  // Live preview of the installment plan shown inside the "vente en tranche" card.
  const installmentPlanPreview = useMemo(() => {
    if (!form.installmentEnabled) return null;
    const price = getHighestListingPrice();
    const firstPayment = Number(form.installmentMinAmount) || 0;
    const remaining = Math.max(0, price - firstPayment);
    let days = Number(form.installmentDuration) || 0;
    if (!days && form.installmentStartDate && form.installmentEndDate) {
      const start = new Date(form.installmentStartDate);
      const end = new Date(form.installmentEndDate);
      if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end > start) {
        days = Math.round((end - start) / (1000 * 60 * 60 * 24));
      }
    }
    if (!price && !firstPayment && !days) return null;
    return { price, firstPayment, remaining, days };
  }, [
    form.installmentEnabled,
    form.price,
    form.installmentMinAmount,
    form.installmentDuration,
    form.installmentStartDate,
    form.installmentEndDate
  ]);

  const requiredFields = useMemo(
    () => ({
      title: Boolean(String(form.title || '').trim()),
      description: Boolean(String(form.description || '').trim()),
      category: Boolean(String(form.category || '').trim()),
      price: Number(form.price || 0) > 0
    }),
    [form.category, form.description, form.price, form.title]
  );
  const listingReferencePrice = getHighestListingPrice();
  const listingFeeRequiredPreview = calculateCommission();
  const {
    approvedReferencePrice,
    estimatedPreviouslyPaidFee,
    returnsToApprovedPrice,
    additionalFee: additionalListingFeePreview
  } = getListingFeeChangePreview({
    isEditing,
    approvedPrice: getHighestProductPrice({ productAttributes: initialValues?.attributes || [], basePrice: initialValues?.approvedPrice ?? initialValues?.price ?? 0 }),
    currentReferencePrice: listingReferencePrice,
    currentRequiredFee: listingFeeRequiredPreview,
    previouslyPaidFee: initialValues?.listingFeePaid,
    ratePercent: commissionRatePercent
  });
  const priceGridClass = 'grid-cols-1 md:grid-cols-2';
  const normalizedWholesalePreviewTiers = (Array.isArray(form.wholesaleTiers) ? form.wholesaleTiers : [])
    .map((tier) => ({
      minQty: Number(tier?.minQty),
      unitPrice: Number(tier?.unitPrice),
      label: String(tier?.label || '').trim()
    }))
    .filter((tier) => Number.isInteger(tier.minQty) && tier.minQty >= 2 && Number.isFinite(tier.unitPrice) && tier.unitPrice > 0)
    .sort((a, b) => a.minQty - b.minQty);
  const wholesalePreviewBasePrice = Number(form.price || 0);
  const setInstallmentEnabled = (enabled) => {
    setForm((prev) => ({
      ...prev,
      installmentEnabled: enabled,
      installmentMinAmount: enabled ? prev.installmentMinAmount : '',
      installmentDuration: enabled ? prev.installmentDuration : '',
      installmentStartDate: enabled ? prev.installmentStartDate : '',
      installmentEndDate: enabled ? prev.installmentEndDate : '',
      installmentLatePenaltyRate: enabled ? prev.installmentLatePenaltyRate : '',
      installmentMaxMissedPayments: enabled ? prev.installmentMaxMissedPayments || 3 : 3,
      installmentRequireGuarantor: enabled ? prev.installmentRequireGuarantor : false
    }));
  };
  const setWholesaleEnabled = (enabled) => {
    setForm((prev) => ({
      ...prev,
      wholesaleEnabled: enabled,
      wholesaleTiers: enabled
        ? Array.isArray(prev.wholesaleTiers) && prev.wholesaleTiers.length
          ? prev.wholesaleTiers
          : [{ minQty: '', unitPrice: '', label: '' }]
        : []
    }));
  };
  const renderSwitchButton = ({ checked, disabled = false, onChange, label }) => (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange?.(!checked);
      }}
      className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:ring-offset-2 ${
        checked ? 'border-[#FF5000] bg-[#FF5000]' : 'border-gray-200 bg-gray-100'
      } ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer active:scale-95'}`}
    >
      <span
        className={`inline-block h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-7' : 'translate-x-1'
        }`}
      />
    </button>
  );
  const renderDisclosure = (name, icon, title, detail, content, status) => (
    <div className="pf-disclosure" ref={node => { sectionRefs.current[name] = node; }}>
      <button type="button" className="no-ui-btn pf-disclosure-trigger" aria-expanded={Boolean(openPanels[name])}
        aria-controls={`pf-disclosure-${name}`} onClick={() => togglePanel(name)}>
        <span className="pf-section-icon">{React.createElement(icon)}</span>
        <span className="pf-disclosure-copy"><strong>{title}</strong><small>{detail}</small></span>
        {status && <span className={`pf-disclosure-status ${status === 'Actif' ? 'is-active' : ''}`}>{status}</span>}
        <ChevronRightIcon className={openPanels[name] ? 'is-open' : ''} />
      </button>
      <div id={`pf-disclosure-${name}`} className="pf-disclosure-content" hidden={!openPanels[name]}>{content}</div>
    </div>
  );
  const sectionShellClass = 'pf-card';
  const innerPanelClass = 'pf-inner';
  const inputClass = 'pf-input min-w-0 placeholder-gray-400';
  const continueStep = () => {
    if (activeStep === 0) {
      const missing = getMissingProductFormFields(form);
      if (missing.length) {
        setFieldErrors(current => ({ ...current, ...Object.fromEntries(missing.map(field => [field.name, field.label + ' requis.'])) }));
        setValidationSummary(missing);
        focusFirstInvalidField(missing);
        return;
      }
      setValidationSummary([]);
    }
    goToStep(Math.min(3, activeStep + 1));
  };

  return (
    <div
      ref={formShellRef}
      className={`pf-workspace ${isEmbeddedMobile ? 'pf-embedded' : ''}`}
    >
      <ProductFormNavigation activeStep={activeStep} onStep={goToStep} isEditing={isEditing} onPreview={()=>setShowPreview(true)}
        onCancel={onCancel ? closeComposer : undefined} draftStatus={draftSaving ? 'Enregistrement du brouillon…' : draftMediaFailed ? 'Brouillon incomplet · stockage indisponible' : draftSavedAt && !draftOffer ? 'Brouillon enregistré' : ''}
        disabled={loading || mediaOptimization.active || isCompressingVideo} />

      {draftOffer && (
        <div className="mx-4 mt-4 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sky-950" role="status">
          <div className="flex items-start gap-3">
            <ClockIcon className="mt-0.5 h-5 w-5 shrink-0 text-sky-700" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-black">{draftOffer.staleEdit?'Brouillon ancien':'Brouillon retrouvé'}</p>
              <p className="mt-1 text-xs font-semibold leading-5 text-sky-800">
                {draftOffer.staleEdit?'L’annonce a changé depuis ce brouillon. Pour éviter d’écraser un prix ou une photo plus récente, ce brouillon ne sera pas restauré.':draftOffer.savedAt
                  ? `Enregistré le ${new Date(draftOffer.savedAt).toLocaleString('fr-FR')}. ${draftOffer.files?.length ? draftOffer.files.length + ' photo(s) conservée(s).' : draftOffer.mediaUnavailable ? 'Les médias non enregistrés devront être ajoutés à nouveau.' : 'Vous pouvez reprendre votre annonce.'}${draftOffer.newerTextPending ? ' Une modification plus récente n’a pas été enregistrée complètement.' : ''}`
                  : 'Reprenez votre annonce là où vous vous étiez arrêté.'}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {!draftOffer.staleEdit&&<button type="button" onClick={resumeDraft} className="min-h-10 rounded-full bg-sky-700 px-4 text-xs font-black text-white">Reprendre</button>}
                <button type="button" onClick={discardDraft} className="min-h-10 rounded-full bg-white px-4 text-xs font-black text-sky-800 ring-1 ring-sky-200">
                  Ignorer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {draftMediaFailed && !draftOffer && <p role="status" className="pf-review-note">Le stockage complet n’a pas pu être enregistré. Gardez cet écran ouvert pour conserver les médias.</p>}
      {photoUploadItems.length > 0 && (
        <div className="pf-upload-notice" role="status" aria-live="polite">
          <span>{readyPhotoCount}/{photoUploadItems.length} photo(s) envoyée(s){pendingPhotos > 0 && !failedPhotoKeys.length ? ' · Vous pouvez continuer le formulaire.' : ''}</span>
          {failedPhotoKeys.length > 0 && <>
            <span className="pf-upload-error">{photoUploadStatuses[failedPhotoKeys[0]]?.message || 'L’envoi de la photo a été interrompu.'}</span>
            <button type="button" className="no-ui-btn pf-text-action" onClick={() => retryPhotoUploads(failedPhotoKeys)}>Réessayer {failedPhotoKeys.length} photo(s)</button>
          </>}
        </div>
      )}
      <div className="pf-layout">
      <form
        onSubmit={submit}
        noValidate
        aria-busy={loading}
        lang="fr"
        spellCheck="true"
        autoCorrect="on"
        autoCapitalize="sentences"
        className="pf-form"
      >
        <div ref={stepHeadingRef} tabIndex={-1} className="pf-step-intro">

          <h2>{PRODUCT_FORM_STEPS[activeStep].title}</h2>
          <p>{PRODUCT_FORM_STEPS[activeStep].description}</p>
        </div>
        {isEditing && activeStep !== 3 && <button type="button" className="no-ui-btn pf-quick-review" disabled={loading || mediaOptimization.active || isCompressingVideo} onClick={()=>goToStep(3)}>Vérifier et enregistrer <ArrowRightIcon /></button>}
        <div className="pf-panel" hidden={activeStep !== 0}>
        {/* Section Informations de base */}
        <div ref={(node) => { sectionRefs.current.info = node; }} className={sectionShellClass}>
          {(!isMobile || expandedSections.info) && (
                <div className="space-y-3 pf-essential">
          {/* Titre */}
          <div className="space-y-2">
            <label className="flex items-center space-x-2 text-sm font-medium text-gray-700">
              <DocumentTextIcon className="w-4 h-4 text-neutral-500" />
              <span>Titre de l'annonce *</span>
            </label>
            <input
              aria-label="Titre de l’annonce"
              aria-invalid={Boolean(fieldErrors.title)}
              ref={(node) => { fieldRefs.current.title = node; }}
              className={`${inputClass} min-h-[50px] text-base ${fieldErrors.title ? 'border-red-300 ring-1 ring-red-200' : ''}`}
              placeholder="Ex: iPhone 13 Pro Max 256GB - État neuf"
              value={form.title}
              onChange={(e) => { setForm({ ...form, title: e.target.value }); clearFieldIssue('title'); }}
              onBlur={handleBlur('title')}
              required
            />
            {fieldErrors.title && <p className="text-xs font-semibold text-red-500 mt-1">{fieldErrors.title}</p>}
          </div>

          {/* Catégorie et Prix en ligne */}
          <div className={`grid ${priceGridClass} gap-4`}>
            {/* Catégorie */}
            <div className="space-y-2">
              <label className="flex items-center space-x-2 text-sm font-medium text-gray-700">
                <TagIcon className="w-4 h-4 text-neutral-500" />
                <span>Catégorie *</span>
              </label>
              <select
                aria-label="Catégorie"
                aria-invalid={Boolean(fieldErrors.category)}
                ref={(node) => { fieldRefs.current.category = node; }}
                className={`${inputClass} ${fieldErrors.category ? 'border-red-300 ring-1 ring-red-200' : ''}`}
                value={form.category}
                onChange={(e) => { setForm({ ...form, category: e.target.value }); clearFieldIssue('category'); }}
                required
              >
                <option value="">Sélectionnez une catégorie</option>
                {categoryGroups.map((group, index) => (
                  <optgroup key={index} label={group.label}>
                    {group.options.map(option => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {fieldErrors.category && <p className="mt-1 text-xs font-semibold text-red-500">{fieldErrors.category}</p>}
            </div>

            {/* Prix */}
            <div className="space-y-2">
              <label className="flex items-center space-x-2 text-sm font-medium text-gray-700">
                <CurrencyDollarIcon className="w-4 h-4 text-neutral-500" />
                <span>Prix de vente *</span>
              </label>
              <div className="pf-price-field"><input
                aria-label="Prix de vente"
                aria-invalid={Boolean(fieldErrors.price)}
                ref={(node) => { fieldRefs.current.price = node; }}
                type="number" inputMode="decimal"
                className={`${inputClass} pf-price-input ${fieldErrors.price ? 'border-red-300 ring-1 ring-red-200' : ''}`}
                placeholder="Ex: 250000"
                value={form.price}
                onChange={(e) => { setForm({ ...form, price: e.target.value }); clearFieldIssue('price'); }}
                onBlur={handleBlur('price')}
                required
                min="0"
              />{(country?.currency?.symbol || country?.currency?.code || defaultCurrency?.symbol || defaultCurrency?.code) && <span className="pf-currency-suffix">{country?.currency?.symbol || country?.currency?.code || defaultCurrency?.symbol || defaultCurrency?.code}</span>}</div>
              {fieldErrors.price && <p className="text-xs font-semibold text-red-500 mt-1">{fieldErrors.price}</p>}
            </div>

          </div>

          {isPerishableCategory && (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <label className="flex items-center space-x-2 text-sm font-medium text-amber-900">
                <CalendarIcon className="w-4 h-4 text-amber-600" />
                <span>Durée de fraîcheur (denrée périssable)</span>
              </label>
              {isEditing ? (
                form.perishableStartDate && form.perishableEndDate ? (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <span className="mb-1 block text-xs font-semibold text-amber-800">Date de début</span>
                        <input
                          type="date"
                          className={`${inputClass} cursor-not-allowed bg-amber-100/60 opacity-80`}
                          value={form.perishableStartDate}
                          disabled
                        />
                      </div>
                      <div>
                        <span className="mb-1 block text-xs font-semibold text-amber-800">Date de péremption</span>
                        <input
                          type="date"
                          className={`${inputClass} cursor-not-allowed bg-amber-100/60 opacity-80`}
                          value={form.perishableEndDate}
                          disabled
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-amber-700">
                      Ces dates ont été fixées à la création de l’annonce et ne peuvent plus être modifiées.
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-amber-700">
                    Aucune date de péremption n’a été enregistrée à la création de cette annonce. Elle ne peut pas être
                    ajoutée rétroactivement.
                  </p>
                )
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <span className="mb-1 block text-xs font-semibold text-amber-800">Date de début *</span>
                      <input
                        type="date"
                        className={inputClass}
                        value={form.perishableStartDate}
                        onChange={(e) => setForm((prev) => ({ ...prev, perishableStartDate: e.target.value }))}
                        required
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-xs font-semibold text-amber-800">Date de péremption *</span>
                      <input
                        type="date"
                        className={inputClass}
                        value={form.perishableEndDate}
                        onChange={(e) => setForm((prev) => ({ ...prev, perishableEndDate: e.target.value }))}
                        min={form.perishableStartDate || undefined}
                        required
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-amber-700">
                    Obligatoire pour cette catégorie — informe l’acheteur de la fraîcheur du produit. Ces dates ne
                    pourront plus être modifiées une fois l’annonce publiée.
                  </p>
                </>
              )}
            </div>
          )}

          {/* Condition et Opérateur */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Condition */}
            <div className="space-y-3">
              <label className="block text-sm font-medium text-gray-700">État du produit</label>
              <div className="pf-condition-choices">
                <label className={`pf-condition-choice ${form.condition === 'new' ? 'is-selected' : ''}`}>
                  <div className="relative flex-shrink-0">
                    <input
                      type="radio"
                      name="condition"
                      value="new"
                      checked={form.condition === 'new'}
                      onChange={(e) => setForm({ ...form, condition: e.target.value })}
                      className="sr-only"
                    />
                    <div className={`border-2 rounded-full flex items-center justify-center transition-all ${isMobile ? 'w-6 h-6' : 'w-5 h-5'} ${
                      form.condition === 'new'
                        ? 'border-neutral-500 bg-neutral-500'
                        : 'border-gray-300'
                    }`}>
                      {form.condition === 'new' && (
                        <div className={`bg-white rounded-full ${isMobile ? 'w-2.5 h-2.5' : 'w-2 h-2'}`}></div>
                      )}
                    </div>
                  </div>
                  <span className="text-sm text-gray-700">Neuf</span>
                </label>
                <label className={`pf-condition-choice ${form.condition === 'used' ? 'is-selected' : ''}`}>
                  <div className="relative flex-shrink-0">
                    <input
                      type="radio"
                      name="condition"
                      value="used"
                      checked={form.condition === 'used'}
                      onChange={(e) => setForm({ ...form, condition: e.target.value })}
                      className="sr-only"
                    />
                    <div className={`border-2 rounded-full flex items-center justify-center transition-all ${isMobile ? 'w-6 h-6' : 'w-5 h-5'} ${
                      form.condition === 'used'
                        ? 'border-neutral-500 bg-neutral-500'
                        : 'border-gray-300'
                    }`}>
                      {form.condition === 'used' && (
                        <div className={`bg-white rounded-full ${isMobile ? 'w-2.5 h-2.5' : 'w-2 h-2'}`}></div>
                      )}
                    </div>
                  </div>
                  <span className="text-sm text-gray-700">Occasion</span>
                </label>
              </div>
            </div>

          </div>

                </div>
          )}
        </div>

        <div className="pf-card pf-description">
          {/* Description */}
          <div className="space-y-2">
            <label className="flex items-center space-x-2 text-sm font-medium text-gray-700">
              <DocumentTextIcon className="w-4 h-4 text-neutral-500" />
              <span>Description détaillée *</span>
            </label>
            <textarea
              aria-label="Description détaillée"
              aria-invalid={Boolean(fieldErrors.description)}
              ref={(node) => { fieldRefs.current.description = node; }}
              rows={3}
              className={`${inputClass} resize-none ${fieldErrors.description ? 'border-red-300 ring-1 ring-red-200' : ''}`}
              placeholder="Décrivez votre produit en détail : caractéristiques, état, accessoires inclus..."
              value={form.description}
              onChange={(e) => { setForm({ ...form, description: e.target.value }); clearFieldIssue('description'); }}
              onBlur={handleBlur('description')}
              required
            />
            {fieldErrors.description && <p className="text-xs font-semibold text-red-500 mt-1">{fieldErrors.description}</p>}
          </div>

          <details className="pf-writing"><summary><SparklesIcon /> Aide à rédiger</summary>
            <ProductWritingAssistant form={form} onApply={(suggestion) => { setForm(prev => ({ ...prev, ...suggestion })); Object.keys(suggestion).forEach(clearFieldIssue); }} />
            <MarketingPackLauncher productFacts={form} />
          </details>
        </div>
        <div className="pf-card pf-disclosures">
          {renderDisclosure("brand", TagIcon, "Marque et mots-clés", "Facultatif", <div className="space-y-4">          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <label className="flex items-center space-x-2 text-sm font-medium text-gray-700">
                <CubeIcon className="h-4 w-4 text-neutral-500" />
                <span>Marque</span>
              </label>
              <input
                className={inputClass}
                placeholder="Ex: Apple, Samsung, Nike"
                value={form.brand}
                onChange={(event) => setForm((current) => ({ ...current, brand: event.target.value }))}
                maxLength={100}
              />
            </div>
          </div>

        <div>
          <TagSelector
            value={form.tagIds || []}
            aiValue={form.aiTagIds || []}
            initialTags={Array.isArray(initialValues?.tags) ? initialValues.tags.filter((tag) => tag && typeof tag === 'object') : []}
            onChange={(tagIds) => setForm((current) => ({ ...current, tagIds }))}
            onAiChange={(aiTagIds) => setForm((current) => ({ ...current, aiTagIds }))}
            productContext={{
              title: form.title,
              description: form.description,
              category: form.category,
              brand: form.brand
            }}
          />

        </div>
</div>)}
        </div>
        </div>

        <div className="pf-panel" hidden={activeStep !== 2}>
        <div ref={node => { sectionRefs.current.fulfillment = node; }} className={sectionShellClass}>
          <h2 className="pf-group-heading">Modes de réception</h2>
          <div className="space-y-4">
          <div className="pf-reception">
            <div className="pf-reception-row"><span className="pf-section-icon"><BuildingStorefrontIcon /></span><div><strong>Retrait en boutique</strong><small>Le client récupère sa commande</small></div>
              {renderSwitchButton({ checked: Boolean(form.pickupAvailable), label: 'Retrait boutique',
                onChange: enabled => setForm(prev => ({ ...prev, pickupAvailable: enabled })) })}
            </div>
            <div className="pf-reception-row"><span className="pf-section-icon"><TruckIcon /></span><div><strong>Livraison</strong><small>Selon les frais configurés</small></div>
              {renderSwitchButton({ checked: Boolean(form.deliveryAvailable), label: 'Livraison disponible',
                onChange: enabled => setForm(prev => ({ ...prev, deliveryAvailable: enabled, deliveryFeeEnabled: enabled ? prev.deliveryFeeEnabled : false })) })}
            </div>
            {form.deliveryAvailable && renderDisclosure("delivery", AdjustmentsHorizontalIcon, "Frais de livraison", form.deliveryFeeEnabled ? (form.deliveryFee ? formatPriceWithStoredSettings(Number(form.deliveryFee)) : "À définir") : "Désactivés",
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="flex items-center justify-between rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm">
                  <span>Frais livraison actifs</span>
                  <input
                    type="checkbox"
                    checked={Boolean(form.deliveryFeeEnabled)}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        deliveryFeeEnabled: e.target.checked,
                        deliveryFee: e.target.checked ? prev.deliveryFee : ''
                      }))
                    }
                    className="h-4 w-4 rounded border-gray-300 text-neutral-600 focus:ring-neutral-500"
                  />
                </label>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">Frais livraison (FCFA)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.deliveryFee}
                    disabled={!form.deliveryFeeEnabled}
                    onChange={(e) => setForm((prev) => ({ ...prev, deliveryFee: e.target.value }))}
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm disabled:bg-gray-100"
                    placeholder="Ex: 1500"
                  />
                </div>
              </div>
            )}
            {!form.deliveryAvailable && form.pickupAvailable && (
              <p className="text-xs text-neutral-700 bg-neutral-50 border border-neutral-200 rounded-lg px-3 py-2">
                Ce produit sera affiché comme <strong>Retrait boutique uniquement</strong>.
              </p>
            )}
          </div>
          </div>
        </div>
        <div className="pf-card pf-disclosures">
          <div className="pf-advanced-heading"><h2 className="pf-group-heading">Réglages avancés</h2><small>Facultatifs</small></div>
          {renderDisclosure("promo", TagIcon, "Promotions & exclusivité", Number(form.discount) > 0 ? `Remise de ${form.discount} %` : "Prix & offre en ligne", <div className="space-y-3">              <div className="space-y-2">
                <label className="flex items-center space-x-2 text-sm font-medium text-gray-700">
                  <TagIcon className="w-4 h-4 text-amber-500" />
                  <span>Remise (%)</span>
                </label>
                <input
                  type="number"
                  className={inputClass}
                  placeholder="Ex: 5"
                  aria-label="Remise (%)" step="0.01" value={form.discount}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === '') {
                      setForm((prev) => ({ ...prev, discount: '' }));
                      return;
                    }
                    const numeric = Math.max(0, Math.min(99, Number(value)));
                    setForm((prev) => ({ ...prev, discount: numeric }));
                  }}
                  min="0"
                  max="99"
                />
                <p className="text-[11px] text-gray-500">
                  Appliquée à chaque prix individuel sauf remise personnalisée. Maximum 99 %.
                </p>
              </div>

          {isBoutiqueOwner && (
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm text-stone-900">
              <input type="checkbox" checked={form.onlineExclusive === true}
                onChange={(event) => setForm((prev) => ({ ...prev, onlineExclusive: event.target.checked }))}
                className="mt-1 h-5 w-5 shrink-0 rounded border-orange-300 text-orange-700 focus:ring-orange-600" />
              <span className="min-w-0">
                <span className="block font-bold text-orange-900">Exclusivité HDMarket</span>
                <span className="mt-1 block text-xs leading-relaxed">Activez uniquement si ce produit ou cette offre (prix ou lot) est réservé aux commandes sur HDMarket. Le client paie le prix affiché, sans code promo. Retrait et livraison restent configurés comme d’habitude.</span>
              </span>
            </label>
          )}

</div>, Number(form.discount) > 0 || form.onlineExclusive ? "Actif" : null)}
          {renderDisclosure("installment", CreditCardIcon, "Paiement en tranches", "Conditions de paiement", <div className={`min-w-0 space-y-4 overflow-hidden rounded-2xl border p-4 transition-colors ${form.installmentEnabled ? 'border-[#FF5000]/40 bg-[#FFEDE3]' : 'border-gray-200 bg-white'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${form.installmentEnabled ? 'bg-[#FF5000] text-white' : 'bg-gray-100 text-gray-500'}`}>
                  <CreditCardIcon className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-black text-gray-900">Paiement par tranche</p>
                  <p className="mt-0.5 text-xs leading-snug text-gray-500">
                    Proposez un échéancier de paiement sur ce produit.
                  </p>
                </div>
              </div>
              {renderSwitchButton({
                checked: Boolean(form.installmentEnabled),
                disabled: !isBoutiqueOwner || (!installmentsEnabled && !form.installmentEnabled),
                label: 'Activer le paiement par tranche',
                onChange: setInstallmentEnabled
              })}
            </div>

            {!isBoutiqueOwner && (
              <p className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                <LockClosedIcon className="h-3.5 w-3.5 shrink-0" />
                Réservé aux comptes convertis en boutique.
              </p>
            )}

            {!installmentsEnabled && <p className="text-xs text-gray-600">Le paiement par tranche est suspendu pour les nouveaux achats. Les échéanciers existants restent disponibles.</p>}

            {form.installmentEnabled && (
              <div className="space-y-3">
                {/* Live plan preview */}
                {installmentPlanPreview && (
                  <div className="rounded-xl border border-[#FF5000]/30 bg-white p-3">
                    <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wide text-[#FF5000]">
                      <CreditCardIcon className="h-3.5 w-3.5" />
                      Aperçu de l'échéancier
                    </div>
                    <div className="mt-2.5 flex items-stretch gap-2">
                      <div className="flex-1 rounded-lg bg-gray-50 px-3 py-2">
                        <p className="text-[11px] font-semibold text-gray-500">Premier versement</p>
                        <p className="mt-0.5 text-sm font-black text-gray-900">
                          {installmentPlanPreview.firstPayment > 0
                            ? formatPriceWithStoredSettings(installmentPlanPreview.firstPayment)
                            : '—'}
                        </p>
                      </div>
                      <div className="flex items-center text-gray-300">
                        <ArrowRightIcon className="h-4 w-4" />
                      </div>
                      <div className="flex-1 rounded-lg bg-gray-50 px-3 py-2">
                        <p className="text-[11px] font-semibold text-gray-500">Solde restant</p>
                        <p className="mt-0.5 text-sm font-black text-gray-900">
                          {installmentPlanPreview.remaining > 0
                            ? formatPriceWithStoredSettings(installmentPlanPreview.remaining)
                            : '—'}
                        </p>
                      </div>
                    </div>
                    {installmentPlanPreview.days > 0 && (
                      <p className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-gray-500">
                        <ClockIcon className="h-3.5 w-3.5 text-[#FF5000]" />
                        Solde à régler sur {installmentPlanPreview.days} jour
                        {installmentPlanPreview.days > 1 ? 's' : ''}.
                      </p>
                    )}
                  </div>
                )}

                {/* Group: amount & duration */}
                <div className="rounded-xl border border-gray-200 bg-white p-3">
                  <div className="mb-3 flex items-center gap-2">
                    <CurrencyDollarIcon className="h-4 w-4 text-[#FF5000]" />
                    <p className="text-xs font-black uppercase tracking-wide text-gray-700">Montant &amp; durée</p>
                  </div>
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-gray-700">Premier paiement minimum</label>
                      <input
                        type="number"
                        min="1"
                        inputMode="numeric"
                        value={form.installmentMinAmount}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, installmentMinAmount: e.target.value }))
                        }
                        className={inputClass}
                        placeholder="Ex: 30000"
                      />
                      <p className="text-[11px] text-gray-400">Acompte requis à la commande (≤ prix du produit).</p>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-gray-700">Durée (jours)</label>
                      <input
                        type="number"
                        min="1"
                        inputMode="numeric"
                        value={form.installmentDuration}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            installmentDuration: e.target.value,
                            installmentEndDate: prev.installmentStartDate
                              ? getInstallmentEndDate(prev.installmentStartDate, e.target.value)
                              : prev.installmentEndDate
                          }))
                        }
                        className={inputClass}
                        placeholder="Ex: 30"
                      />
                      <p className="text-[11px] text-gray-400">La date de fin est calculée à partir de ce nombre de jours.</p>
                    </div>
                  </div>
                </div>

                {/* Group: schedule window */}
                <div className="rounded-xl border border-gray-200 bg-white p-3">
                  <div className="mb-3 flex items-center gap-2">
                    <CalendarIcon className="h-4 w-4 text-[#FF5000]" />
                    <p className="text-xs font-black uppercase tracking-wide text-gray-700">Période de l'échéancier</p>
                  </div>
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-gray-700">Date de début</label>
                      <input
                        type="date"
                        value={form.installmentStartDate}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            installmentStartDate: e.target.value,
                            installmentEndDate: prev.installmentDuration
                              ? getInstallmentEndDate(e.target.value, prev.installmentDuration)
                              : prev.installmentEndDate
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-gray-700">Date de fin</label>
                      <input
                        type="date"
                        value={form.installmentEndDate}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, installmentEndDate: e.target.value }))
                        }
                        readOnly
                        className={inputClass}
                      />
                      <p className="text-[11px] text-gray-400">Calculée automatiquement à partir de la durée et de la date de début.</p>
                    </div>
                  </div>
                </div>

                {/* Group: late rules & guarantees */}
                <div className="rounded-xl border border-gray-200 bg-white p-3">
                  <div className="mb-3 flex items-center gap-2">
                    <ShieldCheckIcon className="h-4 w-4 text-[#FF5000]" />
                    <p className="text-xs font-black uppercase tracking-wide text-gray-700">Règles &amp; garanties</p>
                  </div>
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700">
                        <ReceiptPercentIcon className="h-3.5 w-3.5 text-gray-400" />
                        Pénalité de retard (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        inputMode="numeric"
                        value={form.installmentLatePenaltyRate}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, installmentLatePenaltyRate: e.target.value }))
                        }
                        className={inputClass}
                        placeholder="Ex: 5"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700">
                        <ExclamationCircleIcon className="h-3.5 w-3.5 text-gray-400" />
                        Impayés max avant suspension
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="12"
                        inputMode="numeric"
                        value={form.installmentMaxMissedPayments}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, installmentMaxMissedPayments: e.target.value }))
                        }
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <label
                    className={`mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-3 transition-colors ${
                      form.installmentRequireGuarantor
                        ? 'border-[#FF5000]/40 bg-[#FFEDE3]'
                        : 'border-gray-200 bg-gray-50'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                          form.installmentRequireGuarantor ? 'bg-[#FF5000] text-white' : 'bg-gray-100 text-gray-500'
                        }`}
                      >
                        <UsersIcon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-gray-800">Exiger un garant</span>
                        <span className="block text-[11px] text-gray-500">
                          L'acheteur devra fournir les informations d'un garant.
                        </span>
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(form.installmentRequireGuarantor)}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, installmentRequireGuarantor: e.target.checked }))
                      }
                      className="h-4 w-4 shrink-0 rounded border-gray-300 text-[#FF5000] focus:ring-[#FF5000]"
                    />
                  </label>
                </div>
              </div>
            )}

            {installmentError && (
              <p className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
                <ExclamationCircleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{installmentError}</span>
              </p>
            )}
          </div>, form.installmentEnabled ? "Actif" : "Non")}
          {renderDisclosure("warranty", ShieldCheckIcon, "Garantie", "Durée et conditions", <div className={`${innerPanelClass} space-y-4`}>
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-neutral-700 shadow-sm ring-1 ring-gray-200">
                  <ShieldCheckIcon className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-900">Garantie</p>
                  <p className="text-xs text-gray-500">
                    Confirmez si le produit est couvert après l'achat et indiquez la durée.
                  </p>
                </div>
              </div>
              {renderSwitchButton({
                checked: Boolean(form.warrantyEnabled),
                label: 'Activer la garantie',
                onChange: (enabled) =>
                  setForm((prev) => ({
                    ...prev,
                    warrantyEnabled: enabled,
                    warrantyPeriodValue: enabled ? prev.warrantyPeriodValue : '',
                    warrantyPeriodUnit: prev.warrantyPeriodUnit || 'months'
                  }))
              })}
            </div>

            {form.warrantyEnabled && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_160px]">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-gray-700">Période après achat</label>
                  <input
                    type="number"
                    min="1"
                    max="120"
                    value={form.warrantyPeriodValue}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, warrantyPeriodValue: e.target.value }))
                    }
                    className={inputClass}
                    placeholder="Ex: 12"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-gray-700">Unité</label>
                  <select
                    value={form.warrantyPeriodUnit}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, warrantyPeriodUnit: e.target.value }))
                    }
                    className={inputClass}
                  >
                    <option value="days">Jours</option>
                    <option value="months">Mois</option>
                    <option value="years">Années</option>
                  </select>
                </div>
                <p className="md:col-span-2 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs text-gray-600">
                  Cette garantie sera visible sur la fiche produit et sauvegardée dans la commande.
                </p>
              </div>
            )}

            {warrantyError && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
                {warrantyError}
              </p>
            )}
          </div>, form.warrantyEnabled ? "Actif" : "Non")}
          {renderDisclosure("wholesale", CubeIcon, "Vente en gros & négociation", "Tarifs et prix à débattre", <div className="space-y-3"><div className={`min-w-0 space-y-4 overflow-hidden rounded-2xl border p-4 transition-colors ${form.wholesaleEnabled ? 'border-[#FF5000]/40 bg-[#FFEDE3]' : 'border-gray-200 bg-white'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${form.wholesaleEnabled ? 'bg-[#FF5000] text-white' : 'bg-gray-100 text-gray-500'}`}>
                  <CubeIcon className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-black text-gray-900">Vente en gros</p>
                  <p className="mt-0.5 text-xs leading-snug text-gray-500">
                    Des paliers: plus la quantité augmente, plus le prix unitaire baisse.
                  </p>
                </div>
              </div>
              {renderSwitchButton({
                checked: Boolean(form.wholesaleEnabled),
                disabled: !isBoutiqueOwner,
                label: 'Activer la vente en gros',
                onChange: setWholesaleEnabled
              })}
            </div>

            {!isBoutiqueOwner && (
              <p className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                <LockClosedIcon className="h-3.5 w-3.5 shrink-0" />
                Réservé aux comptes convertis en boutique.
              </p>
            )}

            {form.wholesaleEnabled && (
              <div className="space-y-3">
                {(Array.isArray(form.wholesaleTiers) ? form.wholesaleTiers : []).map((tier, index) => (
                  <div
                    key={`wholesale-tier-${index}`}
                    className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-gray-200 bg-white p-3 md:grid-cols-[1fr_1fr_1fr_auto]"
                  >
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-gray-700">Qté min</label>
                      <input
                        type="number"
                        min="2"
                        value={tier?.minQty ?? ''}
                        onChange={(e) => updateWholesaleTier(index, 'minQty', e.target.value)}
                        className={inputClass}
                        placeholder="Ex: 10"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-gray-700">Prix / unité</label>
                      <input
                        type="number"
                        min="1"
                        value={tier?.unitPrice ?? ''}
                        onChange={(e) => updateWholesaleTier(index, 'unitPrice', e.target.value)}
                        className={inputClass}
                        placeholder="Ex: 9500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-gray-700">Libellé (optionnel)</label>
                      <input
                        type="text"
                        value={tier?.label ?? ''}
                        onChange={(e) => updateWholesaleTier(index, 'label', e.target.value)}
                        className={inputClass}
                        placeholder="Ex: 10-49"
                      />
                    </div>
                    <div className="flex items-end justify-end">
                      <button
                        type="button"
                        onClick={() => removeWholesaleTier(index)}
                        className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50 p-2 text-red-600 hover:bg-red-100 transition-colors"
                        aria-label="Supprimer ce palier"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={addWholesaleTier}
                  className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  <PlusIcon className="w-4 h-4" />
                  Ajouter un palier
                </button>

                {normalizedWholesalePreviewTiers.length > 0 && (
                  <div className="rounded-xl border border-[#FF5000]/30 bg-white p-3">
                    <div className="mb-2 flex items-center gap-2 text-[11px] font-black uppercase tracking-wide text-[#FF5000]">
                      <CubeIcon className="h-3.5 w-3.5" />
                      Aperçu des prix appliqués
                    </div>
                    <div className="space-y-1.5 text-xs text-gray-700">
                      {Number.isFinite(wholesalePreviewBasePrice) &&
                        wholesalePreviewBasePrice > 0 &&
                        normalizedWholesalePreviewTiers[0]?.minQty > 1 && (
                          <p>
                            Qté 1-{normalizedWholesalePreviewTiers[0].minQty - 1}:{" "}
                            <span className="font-semibold">
                              {formatPriceWithStoredSettings(wholesalePreviewBasePrice)}
                            </span>{" "}
                            / unité
                          </p>
                        )}
                      {normalizedWholesalePreviewTiers.map((tier, index) => {
                        const nextTier = normalizedWholesalePreviewTiers[index + 1];
                        const rangeLabel = nextTier
                          ? `${tier.minQty}-${nextTier.minQty - 1}`
                          : `${tier.minQty}+`;
                        return (
                          <p key={`wholesale-preview-${tier.minQty}-${index}`}>
                            {tier.label ? `${tier.label}:` : `Qté ${rangeLabel}:`}{" "}
                            <span className="font-semibold">
                              {formatPriceWithStoredSettings(tier.unitPrice)}
                            </span>{" "}
                            / unité
                          </p>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {wholesaleError && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {wholesaleError}
              </p>
            )}
          </div><div className={`min-w-0 overflow-hidden rounded-2xl border p-4 transition-colors ${form.quotationEnabled ? 'border-[#FF5000]/40 bg-[#FFEDE3]' : 'border-gray-200 bg-white'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${form.quotationEnabled ? 'bg-[#FF5000] text-white' : 'bg-gray-100 text-gray-500'}`}>
                  <DocumentTextIcon className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-black text-gray-900">Autoriser les demandes de prix à débattre</p>
                  <p className="mt-0.5 text-xs leading-snug text-gray-500">
                    Les acheteurs peuvent négocier un prix privé sans modifier le prix public.
                  </p>
                </div>
              </div>
              {renderSwitchButton({
                checked: Boolean(form.quotationEnabled),
                label: 'Autoriser les demandes de prix à débattre',
                onChange: (enabled) => setForm((previous) => ({ ...previous, quotationEnabled: enabled }))
              })}
            </div>
          </div></div>, form.wholesaleEnabled || form.quotationEnabled ? "Actif" : "Non")}
          {renderDisclosure("options", PlusIcon, "Options & dimensions", "Couleurs, modèles, tailles", <div className="space-y-4 pt-1">
              <div className={`${innerPanelClass} space-y-4`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-gray-900">Attributs acheteur</p>
                    <p className="text-xs text-gray-500">
                      Choix sans impact sur le prix (ex: taille, matière). Pour des prix différents par variante, renseignez le prix sous chaque photo, dans la section Photos.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addProductAttribute}
                    className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                  >
                    <PlusIcon className="w-4 h-4" />
                    Ajouter
                  </button>
                </div>

                {(Array.isArray(form.attributes) ? form.attributes : []).length > 0 ? (
                  <div className="space-y-3">
                    {(Array.isArray(form.attributes) ? form.attributes : []).map((attribute, index) => {
                      const attributeType = attribute?.type || 'select';
                      const attributeName = String(attribute?.name || '').trim();
                      const canUseOptions = attributeType === 'select';
                      return (
                        <div
                          key={`product-attribute-${index}`}
                          className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3"
                        >
                          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.2fr_0.9fr_auto]">
                            <div className="space-y-1.5">
                              <label className="text-xs font-medium text-gray-700">Nom affiché</label>
                              <div className="flex flex-wrap gap-2">
                                <select
                                  value={ATTRIBUTE_TYPE_OPTIONS.includes(attributeName) ? attributeName : 'Custom'}
                                  onChange={(e) => {
                                    const nextName = e.target.value === 'Custom' ? '' : e.target.value;
                                    updateProductAttribute(index, 'name', nextName);
                                  }}
                                  className="min-w-[132px] rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                                >
                                  {ATTRIBUTE_TYPE_OPTIONS.map((option) => (
                                    <option key={option} value={option}>
                                      {option}
                                    </option>
                                  ))}
                                </select>
                                {(!ATTRIBUTE_TYPE_OPTIONS.includes(attributeName) || attributeName === '') && (
                                  <input
                                    type="text"
                                    value={attribute.name || ''}
                                    onChange={(e) => updateProductAttribute(index, 'name', e.target.value)}
                                    className="min-w-[180px] flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                                    placeholder="Ex: Pointure"
                                  />
                                )}
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <label className="text-xs font-medium text-gray-700">Type de saisie</label>
                              <select
                                value={attributeType}
                                onChange={(e) => updateProductAttribute(index, 'type', e.target.value)}
                                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                              >
                                {ATTRIBUTE_INPUT_TYPES.map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="flex items-start justify-end">
                              <button
                                type="button"
                                onClick={() => removeProductAttribute(index)}
                                className="inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50 p-2 text-red-600 hover:bg-red-100 transition-colors"
                                aria-label="Supprimer cet attribut"
                              >
                                <TrashIcon className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            <label className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm">
                              <span>Champ obligatoire</span>
                              <input
                                type="checkbox"
                                checked={Boolean(attribute?.required)}
                                onChange={(e) => updateProductAttribute(index, 'required', e.target.checked)}
                                className="h-4 w-4 rounded border-gray-300 text-neutral-600 focus:ring-neutral-500"
                              />
                            </label>
                            <div className="space-y-1.5">
                              <label className="text-xs font-medium text-gray-700">Valeur par défaut (optionnelle)</label>
                              <input
                                type={attributeType === 'number' ? 'number' : 'text'}
                                value={attribute?.defaultValue || ''}
                                onChange={(e) => updateProductAttribute(index, 'defaultValue', e.target.value)}
                                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                                placeholder={canUseOptions ? 'Ex: Rouge' : 'Valeur par défaut'}
                              />
                            </div>
                          </div>

                          {canUseOptions && (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-3">
                                <div>
                                  <p className="text-xs font-medium text-gray-700">Choix disponibles</p>
                                  <p className="text-[11px] text-gray-500">
                                    Ajoutez autant d'options que nécessaire.
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => addProductAttributeOption(index)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                                >
                                  <PlusIcon className="w-3.5 h-3.5" />
                                  Option
                                </button>
                              </div>
                              <div className="grid gap-2 md:grid-cols-2">
                                {(Array.isArray(attribute?.options) ? attribute.options : ['']).map((option, optionIndex) => (
                                  <div key={`product-attribute-${index}-option-${optionIndex}`} className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      value={option || ''}
                                      onChange={(e) => updateProductAttributeOption(index, optionIndex, e.target.value)}
                                      className="flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                                      placeholder={`Option ${optionIndex + 1}`}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => removeProductAttributeOption(index, optionIndex)}
                                      className="inline-flex items-center justify-center rounded-lg border border-gray-200 bg-white p-2 text-gray-500 hover:bg-gray-50"
                                      aria-label="Supprimer cette option"
                                    >
                                      <XMarkIcon className="w-4 h-4" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-4 text-sm text-gray-500">
                    Aucun attribut configuré. Ajoutez-en seulement si l'acheteur doit choisir une option avant de commander.
                  </div>
                )}
              </div>

              <div className={`${innerPanelClass} space-y-4`}>
                <div>
                  <p className="text-sm font-semibold text-gray-900">Caractéristiques physiques</p>
                  <p className="text-xs text-gray-500">
                    Facultatif. Prépare le produit pour la livraison, les futures variantes et les recommandations.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Poids</p>
                    <div className="grid grid-cols-[1fr_96px] gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.physical?.weight?.value ?? ''}
                        onChange={(e) => updatePhysicalField('weight', 'value', e.target.value)}
                        className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                        placeholder="Ex: 2.5"
                      />
                      <select
                        value={form.physical?.weight?.unit || 'kg'}
                        onChange={(e) => updatePhysicalField('weight', 'unit', e.target.value)}
                        className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                      >
                        <option value="kg">kg</option>
                        <option value="g">g</option>
                      </select>
                    </div>
                  </div>

                  <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Dimensions</p>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.physical?.dimensions?.length ?? ''}
                        onChange={(e) => updatePhysicalField('dimensions', 'length', e.target.value)}
                        className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                        placeholder="Long."
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.physical?.dimensions?.width ?? ''}
                        onChange={(e) => updatePhysicalField('dimensions', 'width', e.target.value)}
                        className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                        placeholder="Larg."
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.physical?.dimensions?.height ?? ''}
                        onChange={(e) => updatePhysicalField('dimensions', 'height', e.target.value)}
                        className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                        placeholder="Haut."
                      />
                    </div>
                    <select
                      value={form.physical?.dimensions?.unit || 'cm'}
                      onChange={(e) => updatePhysicalField('dimensions', 'unit', e.target.value)}
                      className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:ring-2 focus:ring-neutral-500 focus:border-transparent"
                    >
                      <option value="cm">cm</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>)}
        </div>
        </div>
        <div className="pf-panel" hidden={activeStep !== 1}>
        {/* Section Images */}
        <div className={sectionShellClass}>
          <div className="pf-gallery-heading"><h2>{totalImageCount} photo{totalImageCount !== 1 ? 's' : ''} sur {maxImagesLimit}</h2>
            {totalImageCount > 1 && <button type="button" className="no-ui-btn pf-text-action" aria-pressed={reorderPhotos} onClick={() => setReorderPhotos(v => !v)}>{reorderPhotos ? 'Terminer' : 'Réorganiser'}</button>}
          </div>
          {fieldErrors.images && <p role="alert" className="text-sm font-semibold text-red-600">Ajoutez au moins une photo avant de publier.</p>}
          <p className="pf-help">{reorderPhotos ? 'Glissez une photo ou utilisez les flèches pour changer son ordre.' : 'La première photo est la couverture. Touchez une photo pour la modifier.'}</p>
          <div className="pf-photo-grid">
            {orderedStudioImages.map((image, displayIndex) => {
              const combinedIndex = isValidPermutation(displayOrder, totalImageCount) ? displayOrder[displayIndex] : displayIndex;
              const entry = imageVariants[combinedIndex] || {};
              const isSelected = selectedPhoto === combinedIndex;
              return <div key={combinedIndex} data-photo-index={combinedIndex} className={`pf-gallery-tile ${isSelected ? 'is-selected' : ''}`}>
                <button type="button" className="no-ui-btn pf-gallery-image" aria-label={`Modifier la photo ${displayIndex + 1}`}
                  aria-pressed={isSelected} onClick={() => { setSelectedPhoto(combinedIndex); setReorderPhotos(false); }}>
                  <img src={image.url} alt={entry.label || `Photo ${displayIndex + 1}`} />
                  {displayIndex === 0 && <span className="pf-cover-label">Couverture</span>}
                  {displayIndex > 0 && entry.label && <span className="pf-cover-label is-secondary">{entry.label}</span>}
                </button>
                {image.uploadKey&&!reorderPhotos&&(()=>{
                  const status=photoUploadStatuses[image.uploadKey]||{state:'queued',progress:0};
                  const label=status.state==='ready'?'Envoyée':status.state==='error'?'Échec · Réessayer':status.state==='waiting'?'Nouvelle tentative…':status.state==='uploading'?(status.progress>=100?'Vérification…':`Envoi ${status.progress}%`):'En attente';
                  return <div className={`pf-photo-upload-state is-${status.state}`}>{status.state==='error'?<button type="button" className="no-ui-btn" title={status.message} onClick={()=>retryPhotoUploads([image.uploadKey])}>{label}</button>:<span>{label}</span>}{status.state==='uploading'&&<progress aria-label={`Envoi photo ${displayIndex+1}`} max="100" value={status.progress}/>}</div>;
                })()}
                {reorderPhotos ? <div className="pf-reorder-controls">
                  <button type="button" className="no-ui-btn" aria-label="Déplacer la photo vers la gauche" disabled={displayIndex === 0} onClick={() => moveImage(combinedIndex, -1)}><ChevronLeftIcon /></button>
                  <button type="button" className="no-ui-btn pf-grip" aria-label={`Glisser la photo ${displayIndex+1}`}
                    onPointerDown={e => { dragPhotoRef.current = combinedIndex; e.currentTarget.setPointerCapture(e.pointerId); }}
                    onPointerCancel={() => { dragPhotoRef.current = null; }}
                    onPointerUp={e => {
                      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-photo-index]');
                      const from = dragPhotoRef.current; dragPhotoRef.current = null;
                      if (from == null || !target) return;
                      const to = Number(target.dataset.photoIndex);
                      setDisplayOrder(previous => {
                        const order = isValidPermutation(previous, totalImageCount) ? [...previous] : Array.from({length:totalImageCount}, (_, i) => i);
                        const source = order.indexOf(from), destination = order.indexOf(to);
                        if (source < 0 || destination < 0 || source === destination) return previous;
                        order.splice(source,1); order.splice(destination,0,from); return order;
                      });
                    }}><ArrowsUpDownIcon /></button>
                  <button type="button" className="no-ui-btn" aria-label="Déplacer la photo vers la droite" disabled={displayIndex === totalImageCount-1} onClick={() => moveImage(combinedIndex, 1)}><ChevronRightIcon /></button>
                </div> : <button type="button" className="no-ui-btn pf-photo-edit" aria-label={`Options de la photo ${displayIndex+1}`} onClick={() => setSelectedPhoto(combinedIndex)}><AdjustmentsHorizontalIcon /></button>}
              </div>;
            })}
            {totalImageCount < maxImagesLimit && <label className="pf-upload pf-gallery-add">
              <PlusIcon /><strong>Ajouter des photos</strong><small>Galerie · {maxImagesLimit} maximum</small>
              <input aria-label="Ajouter des photos" type="file" multiple onChange={handleImageChange} className="sr-only" accept={PRODUCT_IMAGE_ACCEPT} disabled={mediaOptimization.active} />
            </label>}
          </div>
          {totalImageCount < maxImagesLimit && isMobile && <label className="pf-camera-action"><CameraIcon /> Prendre une photo
            <input aria-label="Prendre une photo" type="file" accept="image/*" capture="environment" className="sr-only" disabled={mediaOptimization.active} onChange={handleImageChange} />
          </label>}
          {imageError && <p role="alert" className="text-xs text-red-600">{imageError}</p>}
          {mediaOptimization.active && <p role="status" className="pf-help">Optimisation des photos en cours…</p>}
          {!mediaOptimization.active && mediaOptimization.optimizedCount > 0 && <p className="pf-help">{mediaOptimization.optimizedCount} photo(s) optimisée(s), {formatFileSize(mediaOptimization.savedBytes)} économisés.</p>}
          {totalImageCount > 0 && <button type="button" className="no-ui-btn pf-photo-tools" onClick={() => setSelectedPhoto(orderedStudioImages.length ? (isValidPermutation(displayOrder,totalImageCount) ? displayOrder[0] : 0) : null)}>
            <AdjustmentsHorizontalIcon /><span><strong>Modifier les photos</strong><small>Studio, variantes, prix et stock</small></span><ChevronRightIcon />
          </button>}
        </div>
        {selectedPhoto !== null && selectedPhoto < totalImageCount && (() => {
          const index = selectedPhoto;
          const isExisting = index < existingImages.length;
          const localIndex = isExisting ? index : index - existingImages.length;
          const displayIndex = isValidPermutation(displayOrder,totalImageCount) ? displayOrder.indexOf(index) : index;
          return <BaseModal isOpen onClose={() => setSelectedPhoto(null)} ariaLabel="Options de la photo" size="md" mobileSheet swipeToDismiss>
            <div className="pf-workspace pf-photo-dialog">
              <div className="pf-dialog-heading"><div><h2>Photo {displayIndex+1}</h2><p>{displayIndex===0 ? 'Couverture de l’annonce' : 'Retouche et options de vente'}</p></div><button type="button" className="no-ui-btn pf-icon-button" aria-label="Fermer les options photo" onClick={() => setSelectedPhoto(null)}><XMarkIcon /></button></div>
              <img className="pf-photo-detail-image" src={studioImages[index]?.url} alt={`Photo ${displayIndex+1}`} />
              <div className="pf-photo-dialog-actions">
                <button type="button" className="no-ui-btn pf-secondary" onClick={() => { setSelectedPhoto(null); setStudioImageIndex(index); }}>Retoucher</button>
                <button type="button" className="no-ui-btn pf-primary" onClick={() => { setSelectedPhoto(null); setCompleteStudioIndex(index); }}>Studio complet</button>
                {displayIndex>0 && <button type="button" className="no-ui-btn pf-secondary" onClick={() => { setDisplayOrder(prev => [index,...(isValidPermutation(prev,totalImageCount)?prev:Array.from({length:totalImageCount},(_,i)=>i)).filter(i=>i!==index)]); }}>Choisir comme couverture</button>}
                {!isExisting && <button type="button" className="no-ui-btn pf-secondary" disabled={Boolean(files[localIndex]?.leftAsIs)} onClick={() => handleLeaveAsIs(localIndex)}>Laisser tel quel</button>}
                <button type="button" className="no-ui-btn pf-secondary pf-danger" aria-label="Supprimer l'image" onClick={() => { setSelectedPhoto(null); if(isExisting) removeExistingImage(localIndex); else removeImage(localIndex); }}><TrashIcon /> Supprimer</button>
              </div>
              <label className="pf-option-name"><span>Nom du choix (ex. couleur, modèle)</span><input className={inputClass} value={imageVariantName} onChange={e=>setImageVariantName(e.target.value)} /></label>
              {renderImageVariantFields(index)}
              <button type="button" className="no-ui-btn pf-primary w-full" onClick={()=>setSelectedPhoto(null)}>Terminer</button>
            </div>
          </BaseModal>;
        })()}
        {canUploadVideo || (isEditing && Boolean(existingVideoUrl)) ? (
          <div className="pf-card pf-disclosures">
            {renderDisclosure("video", VideoCameraIcon, "Ajouter une vidéo", videoFile || existingVideoUrl && !removeExistingVideo ? "Vidéo sélectionnée" : `Facultatif · ${MAX_VIDEO_SIZE_MB} Mo max.`, <div className="space-y-3">
            {canUploadVideo ? (
              <input
                id="product-form-video-input"
                type="file"
                accept="video/*"
                onChange={handleVideoChange}
                className="hidden"
              />
            ) : null}
            {existingVideoUrl && !videoFile && !removeExistingVideo ? (
              <div className="space-y-3">
                <p className="text-sm font-medium text-gray-700">Vidéo actuelle</p>
                <div className="rounded-xl overflow-hidden bg-black border border-gray-200">
                  <div className="relative">
                    <video
                      src={existingVideoUrl}
                      controls
                      playsInline
                      muted={videoMuted}
                      className="w-full aspect-video object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setVideoMuted((m) => !m)}
                      className="absolute bottom-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white text-xs font-bold backdrop-blur-sm transition hover:bg-black/80"
                      title={videoMuted ? 'Activer le son' : 'Couper le son'}
                      aria-label={videoMuted ? 'Activer le son de l’aperçu' : 'Couper le son de l’aperçu'}
                      aria-pressed={videoMuted}
                    >
                      {videoMuted ? '🔇' : '🔊'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 p-3 bg-gray-50 border-t border-gray-200">
                    <button
                      type="button"
                      onClick={handleKeepExistingVideo}
                      className="px-3 py-2 text-sm font-semibold rounded-full bg-orange-600 text-white hover:bg-orange-700 transition-colors"
                    >
                      Conserver
                    </button>
                    {canUploadVideo ? (
                      <button
                        type="button"
                        onClick={handleReplaceVideo}
                        className="px-3 py-2 text-sm font-semibold rounded-full bg-white text-gray-800 border border-gray-300 hover:bg-gray-50 transition-colors"
                      >
                        Remplacer
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={handleRemoveExistingVideo}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-full bg-red-600 text-white hover:bg-red-700 transition-colors"
                      aria-label="Supprimer la vidéo actuelle"
                    >
                      <TrashIcon className="h-4 w-4" /> Supprimer
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
            {removeExistingVideo && !videoFile ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800" role="status">
                <div className="flex items-start gap-2.5">
                  <TrashIcon className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">Suppression de la vidéo programmée</p>
                    <p className="mt-1 text-xs leading-5 text-red-700">
                      Enregistrez les modifications pour supprimer définitivement cette vidéo du produit.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleKeepExistingVideo}
                    className="shrink-0 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            ) : null}
            {canUploadVideo && !videoFile && !isCompressingVideo && (!existingVideoUrl || removeExistingVideo) ? (
              <label
                htmlFor="product-form-video-input"
                className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-gray-300 rounded-2xl cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors group"
              >
                <VideoCameraIcon className="w-8 h-8 text-gray-400 group-hover:text-orange-500 transition-colors mb-2" />
                <span className="text-sm text-gray-500 text-center">
                  {removeExistingVideo ? 'Ajouter une vidéo de remplacement' : 'Cliquez pour uploader votre vidéo'}
                </span>
              </label>
            ) : null}
            {isCompressingVideo && (
              <div className="space-y-3 p-4 rounded-xl border-2 border-neutral-300 bg-neutral-50 shadow-sm">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 border-3 border-neutral-600 border-t-transparent rounded-full animate-spin flex-shrink-0"></div>
                    <div>
                      <p className="text-sm font-semibold text-neutral-900">Compression de la vidéo en cours...</p>
                      <p className="text-xs text-neutral-600 mt-0.5">
                        Optimisation en 720p pour réduire le poids et accélérer l'upload
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-lg font-bold text-neutral-700">{Math.round(compressionProgress)}%</span>
                    <span className="text-[10px] text-neutral-500 font-medium">Progression</span>
                  </div>
                </div>

                {/* Main Progress Bar */}
                <div className="space-y-1">
                  <div className="w-full rounded-full bg-gray-200 h-3 overflow-hidden shadow-inner">
                    <div
                      className="h-full bg-neutral-500 transition-all duration-300 ease-out shadow-sm relative"
                      style={{ width: `${compressionProgress}%` }}
                    >
                      {/* Subtle animated shine effect */}
                      <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-pulse"></div>
                    </div>
                  </div>

                  {/* Progress indicators */}
                  <div className="flex items-center justify-between text-[10px] text-gray-600">
                    <span>0%</span>
                    <span className="font-semibold text-neutral-600">En cours...</span>
                    <span>100%</span>
                  </div>
                </div>

                {/* Additional info */}
                <div className="flex items-center gap-2 pt-2 border-t border-neutral-200">
                  <div className="flex-1">
                    <p className="text-xs text-gray-600">
                      <span className="font-semibold text-neutral-700">Taille originale:</span>{' '}
                      {(originalVideoSize / (1024 * 1024)).toFixed(2)} MB
                    </p>
                  </div>
                  <div className="w-px h-4 bg-neutral-200"></div>
                  <div className="flex-1 text-right">
                    <p className="text-xs text-gray-600">
                      <span className="font-semibold text-neutral-700">Cible:</span>{' '}
                      {MAX_VIDEO_SIZE_MB} MB max
                    </p>
                  </div>
                </div>
              </div>
            )}

            {videoFile && !isCompressingVideo && (
              <div className="space-y-2">
                <div className="relative rounded-xl overflow-hidden bg-black border border-gray-200">
                  <video
                    src={videoPreviewUrl}
                    controls
                    playsInline
                    muted={videoMuted}
                    className="w-full aspect-video object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setVideoMuted((m) => !m)}
                    className="absolute bottom-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white text-xs font-bold backdrop-blur-sm transition hover:bg-black/80"
                    title={videoMuted ? 'Activer le son' : 'Couper le son'}
                    aria-label={videoMuted ? 'Activer le son' : 'Couper le son'}
                    aria-pressed={videoMuted}
                    disabled={isUploadingVideo}
                  >
                    {videoMuted ? '🔇' : '🔊'}
                  </button>
                </div>
                {videoMuted && (
                  <p className="text-xs text-amber-600 px-1">
                    Le son est coupé : la vidéo sera publiée sans audio.
                  </p>
                )}
                <div className="flex items-center justify-between px-3 py-2 rounded-xl border border-gray-200 bg-white">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-700 truncate font-medium">{videoFile.name}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <p className="text-xs text-gray-500">
                        {(videoFile.size / (1024 * 1024)).toFixed(2)} MB
                      </p>
                      {originalVideoSize > videoFile.size && (
                        <>
                          <span className="text-xs text-gray-400">•</span>
                          <p className="text-xs text-orange-600 font-semibold">
                            Réduit de {((1 - videoFile.size / originalVideoSize) * 100).toFixed(1)}%
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={removeVideo}
                    className="ml-3 text-xs font-semibold text-red-600 hover:text-red-500 px-2 py-1 hover:bg-red-50 rounded transition-colors"
                  >
                    Supprimer
                  </button>
                </div>
                {originalVideoSize > MAX_VIDEO_SIZE_MB * 1024 * 1024 && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-orange-50 border border-orange-200">
                    <CheckCircleIcon className="w-4 h-4 text-orange-600 flex-shrink-0" />
                    <p className="text-xs text-orange-700">
                      Vidéo optimisée avec succès pour un upload plus rapide.
                    </p>
                  </div>
                )}
              </div>
            )}

            {videoError && (
              <div className="px-3 py-2 rounded-xl border border-red-200 bg-red-50">
                <p className="text-xs text-red-600">{videoError}</p>
              </div>
            )}

            {isUploadingVideo && (
              <div className="mt-2 space-y-1">
                <div className="flex items-center justify-between text-xs text-gray-600">
                  <span>Envoi en cours…</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="w-full rounded-full bg-gray-100 h-2 overflow-hidden">
                  <div
                    className="h-full bg-neutral-600 transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}
            </div>)}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-neutral-200 bg-white p-4 text-sm text-gray-500 shadow-sm">
            <p className="font-semibold text-gray-700">Vidéo réservée aux boutiques certifiées</p>
            <p>
              Contactez un administrateur via{' '}
              <a href="/help" className="font-semibold text-neutral-600 hover:underline">
                le centre d'aide
              </a>{' '}
              pour valider votre boutique.
            </p>
          </div>
        )}

        <div className="pf-card pf-disclosures">
          {renderDisclosure("social", VideoCameraIcon, "Vidéo Facebook / TikTok", form.socialVideoUrl ? "Lien renseigné" : "Facultatif · lien de présentation", <div>
          <input
            type="url"
            inputMode="url"
            value={form.socialVideoUrl}
            onChange={(e) => setForm((prev) => ({ ...prev, socialVideoUrl: e.target.value }))}
            placeholder="https://www.tiktok.com/@compte/video/123…  ·  https://www.facebook.com/…"
            className={inputClass}
          />
          {form.socialVideoUrl?.trim() && !isValidSocialVideoUrl(form.socialVideoUrl) && (
            <p className="mt-2 text-xs font-medium text-red-600">
              Lien non reconnu. Utilisez un lien Facebook ou TikTok valide.
            </p>
          )}
          </div>)}
        </div>

        {canUploadPdf && (
          <div className="pf-card pf-disclosures">
            {renderDisclosure("pdf", DocumentTextIcon, "Catalogue PDF", pdfFile || existingPdf && !removePdf ? "PDF sélectionné" : `Facultatif · ${MAX_PDF_SIZE_MB} Mo max.`, <div className="space-y-3">
            <button
              type="button"
              onClick={handleGeneratePdf}
              disabled={generatingPdf}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#e85d00]/30 bg-[#FFF0E4] px-4 py-3 text-sm font-semibold text-[#e85d00] transition hover:bg-[#ffe4cc] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {generatingPdf ? (
                <>
                  <ArrowPathIcon className="h-4 w-4 animate-spin" />
                  Génération en cours…
                </>
              ) : (
                <>
                  <SparklesIcon className="h-4 w-4" />
                  Générer la fiche automatiquement
                </>
              )}
            </button>
            <p className="text-center text-xs text-gray-400">— ou uploadez votre propre PDF —</p>
            {existingPdf && !pdfFile && !removePdf && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700">
                <div>
                  <span className="font-medium">PDF actuel :</span>{' '}
                  <a
                    href={existingPdf}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-neutral-600 hover:underline"
                  >
                    Ouvrir
                  </a>
                </div>
                <button
                  type="button"
                  onClick={() => setRemovePdf(true)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-100"
                  aria-label="Supprimer le PDF"
                  title="Supprimer le PDF"
                >
                  <TrashIcon className="h-4 w-4" />
                </button>
              </div>
            )}
            {removePdf && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <span>Le PDF sera supprimé lors de l'enregistrement.</span>
                <button
                  type="button"
                  onClick={() => setRemovePdf(false)}
                  className="text-xs font-semibold text-red-600 hover:text-red-500"
                >
                  Annuler
                </button>
              </div>
            )}
            <label className="flex flex-col items-center justify-center w-full h-28 border-2 border-dashed border-gray-300 rounded-2xl cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors group">
              <DocumentTextIcon className="w-8 h-8 text-gray-400 group-hover:text-slate-600 transition-colors mb-2" />
              <span className="text-sm text-gray-500 text-center">Cliquez pour uploader un PDF</span>
              <input
                type="file"
                accept="application/pdf"
                onChange={handlePdfChange}
                className="hidden"
              />
            </label>
            {pdfFile && (
              <div className="flex items-center justify-between px-3 py-2 rounded-xl border border-gray-200 bg-white">
                <span className="text-sm text-gray-700 truncate">{pdfFile.name}</span>
                <button
                  type="button"
                  onClick={removePdfFile}
                  className="text-xs font-semibold text-red-600 hover:text-red-500"
                >
                  Supprimer
                </button>
              </div>
            )}
            {pdfError && <p className="text-xs text-red-500">{pdfError}</p>}
            </div>)}
          </div>
        )}

        </div>
        <div className="pf-panel" hidden={activeStep !== 3}>
        <div className="pf-card pf-review-preview">
          <div className="pf-review-preview-main">
            {orderedStudioImages[0]?.url ? <img src={orderedStudioImages[0].url} alt="Couverture de l’annonce" /> : <div className="pf-review-placeholder"><CameraIcon /></div>}
            <div>{form.onlineExclusive && <span className="pf-review-exclusive">Exclusivité HDMarket</span>}
              <h3>{form.title || "Titre à compléter"}</h3>
              <strong>{formatPriceWithStoredSettings(getEffectiveBaseListingPrice())}</strong>
              {Number(form.discount)>0 && <s>{formatPriceWithStoredSettings(Number(form.price)||0)}</s>}
            </div>
          </div>
          <button type="button" className="no-ui-btn pf-photo-tools" onClick={()=>setShowPreview(true)}><EyeIcon /><strong>Voir comme un acheteur</strong></button>
        </div>
        <div className={sectionShellClass}>
          <h2 className="pf-group-heading">Résumé de l’annonce</h2>
          <dl className="pf-review-details">
            <div><dt>Catégorie</dt><dd>{getCategoryMeta(form.category)?.label || 'À compléter'}</dd><button type="button" onClick={()=>goToStep(0)}>Modifier</button></div>
            <div><dt>Photos</dt><dd>{existingImages.length + files.length} photo(s)</dd><button type="button" onClick={() => goToStep(1)}>Modifier</button></div>
            <div><dt>Réception</dt><dd>{[form.deliveryAvailable && 'Livraison', form.pickupAvailable && 'Retrait boutique'].filter(Boolean).join(' · ') || 'À compléter'}</dd><button type="button" onClick={() => goToStep(2)}>Modifier</button></div>
          </dl>
          <details className="pf-review-description"><summary>Description et informations du produit</summary>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-600">{form.description || 'À compléter'}</p>
            <button type="button" className="no-ui-btn pf-text-action" onClick={()=>goToStep(0)}>Modifier les informations</button>
          </details>
        </div>
        {scheduleAllowed && <section className="pf-card space-y-3" aria-label="Programmation de publication">
          <div>
            <h2 className="pf-group-heading">Date de publication</h2>
            <p className="text-xs text-neutral-500 mt-1">Préparez votre annonce maintenant et choisissez quand elle sera visible.</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" aria-pressed={!form.scheduledPublishAt} onClick={()=>setForm(f=>({...f,scheduledPublishAt:''}))}
              className={`no-ui-btn min-h-11 rounded-xl border px-3 py-2 text-sm font-bold ${!form.scheduledPublishAt?'border-[#e85d00] bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-200':'border-neutral-200 text-neutral-700 dark:border-neutral-700 dark:text-neutral-200'}`}>Dès validation</button>
            <button type="button" aria-pressed={Boolean(form.scheduledPublishAt)} onClick={()=>setForm(f=>({...f,scheduledPublishAt:f.scheduledPublishAt||tomorrowAtNine()}))}
              className={`no-ui-btn min-h-11 rounded-xl border px-3 py-2 text-sm font-bold ${form.scheduledPublishAt?'border-[#e85d00] bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-200':'border-neutral-200 text-neutral-700 dark:border-neutral-700 dark:text-neutral-200'}`}>Programmer</button>
          </div>
          {form.scheduledPublishAt&&<label className="grid gap-1.5 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
            Date et heure (heure locale de votre appareil)
            <input aria-label="Date et heure de publication" type="datetime-local" className="min-h-12 w-full min-w-0 rounded-xl border border-neutral-300 bg-white px-3 text-sm dark:bg-neutral-900 dark:border-neutral-700"
              min={isEditing&&form.scheduledPublishAt===initialFormRef.current?.scheduledPublishAt?undefined:toLocalDateTime(new Date(Date.now()+60000))} max={toLocalDateTime(new Date(Date.now()+MAX_SCHEDULE_DAYS*86400000))}
              value={toLocalDateTime(form.scheduledPublishAt)} onChange={event=>setForm(f=>({...f,scheduledPublishAt:scheduleFromLocal(event.target.value)}))}/>
          </label>}
          <p className="text-xs leading-5 text-neutral-500">{form.scheduledPublishAt?'Payez les frais dès maintenant. L’annonce restera invisible jusqu’à la date choisie et la validation du paiement. Aucun deuxième paiement le jour prévu.':'L’annonce sera visible après la validation des frais.'}</p>
          {isEditing&&['scheduled','disabled'].includes(initialValues?.status)&&<p className="text-xs text-neutral-500">Pour annuler la publication sans rendre l’annonce visible, désactivez-la depuis vos annonces.</p>}
        </section>}
        <div className={`pf-card pf-fee-card ${hasConfiguredRate && (isEditing ? additionalListingFeePreview : listingFeeRequiredPreview) === 0 ? 'is-free' : ''}`}>
            <div className="space-y-3">
                  {isEditing && <h2 className="pf-group-heading">Impact de cette modification</h2>}
                  {!hasConfiguredRate ? <p className="pf-review-note">Les frais seront confirmés par le serveur. Tarif momentanément indisponible.</p> : isEditing ? (
                    <div className="space-y-2 text-sm text-amber-800">
                      <div className="grid grid-cols-2 gap-2 rounded-xl border border-amber-200 bg-white p-3">
                        <div>
                          <p className="text-[11px] font-semibold text-gray-500">Prix approuvé</p>
                          <p className="font-black text-gray-950">{formatPriceWithStoredSettings(approvedReferencePrice)}</p>
                        </div>
                        <div>
                          <p className="text-[11px] font-semibold text-gray-500">Nouveau prix de référence</p>
                          <p className="font-black text-gray-950">{formatPriceWithStoredSettings(listingReferencePrice)}</p>
                        </div>
                        <div>
                          <p className="text-[11px] font-semibold text-gray-500">Frais déjà couverts</p>
                          <p className="font-black text-gray-950">{formatPriceWithStoredSettings(estimatedPreviouslyPaidFee)}</p>
                        </div>
                        <div>
                          <p className="text-[11px] font-semibold text-gray-500">Différence estimée</p>
                          <p className="font-black text-[#e85d00]">{formatPriceWithStoredSettings(additionalListingFeePreview)}</p>
                        </div>
                      </div>
                      <div className={`rounded-xl border px-3 py-2.5 font-bold ${
                        additionalListingFeePreview > 0
                          ? 'border-orange-200 bg-orange-100 text-orange-900'
                          : 'border-orange-200 bg-orange-50 text-orange-800'
                      }`}>
                        {returnsToApprovedPrice
                          ? 'Aucun paiement supplémentaire estimé : le prix correspond au prix approuvé. Le serveur confirme le statut.'
                          : additionalListingFeePreview > 0
                            ? `Après enregistrement : paiement complémentaire requis (${formatPriceWithStoredSettings(additionalListingFeePreview)}). L’ancien prix reste visible jusqu’au paiement. Montant confirmé par le serveur.`
                            : 'Aucun paiement supplémentaire estimé. Le serveur confirme le statut après enregistrement.'}
                      </div>
                    </div>
                  ) : (
                    <div className={`pf-fee-total ${listingFeeRequiredPreview === 0 ? 'is-free' : ''}`}>
                      <span>Frais de publication estimés</span><strong>{formatPriceWithStoredSettings(listingFeeRequiredPreview)}</strong>
                      <small>{listingFeeRequiredPreview === 0 ? 'Aucun frais estimé. Le serveur confirme le montant et le statut.' : `${commissionRateLabel}% du prix de référence · montant confirmé par le serveur.`}</small>
                    </div>
                  )}
                  <details className="pf-fee-detail"><summary>Détails du calcul et du statut</summary><div className="space-y-3 pt-2">                  <div className="rounded-xl border border-amber-200 bg-white px-3 py-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-gray-600">Prix retenu pour le calcul</span>
                      <span className="text-sm font-black text-gray-950">
                        {formatPriceWithStoredSettings(listingReferencePrice)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-medium leading-4 text-gray-500">
                      {listingReferencePrice > getEffectiveBaseListingPrice()
                        ? 'Votre annonce contient plusieurs prix : l’option la plus élevée est utilisée pour calculer les frais.'
                        : 'Le prix principal est le prix le plus élevé de cette annonce.'}
                    </p>
                  </div>

                  {!isEditing && (
                    <p className="text-sm text-amber-800">
                      Le paiement et les codes promo seront disponibles depuis la fiche de l’annonce dans <span className="font-semibold">Mes annonces</span>.
                    </p>
                  )}
                  <div className="flex items-center space-x-2 text-xs text-amber-600">
                    <CheckCircleIcon className="w-4 h-4" />
                    <span>Le règlement est sécurisé par PawaPay et confirmé automatiquement.</span>
                  </div>
                  </div></details>
            </div>
        </div>


        </div>
        {validationSummary.length > 0 && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4" role="alert" aria-live="assertive">
            <div className="flex items-start gap-3">
              <ExclamationCircleIcon className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div>
                <p className="text-sm font-black text-red-900">
                  {validationSummary.length} champ{validationSummary.length > 1 ? 's' : ''} à compléter
                </p>
                <ul className="mt-1 list-disc pl-4 text-xs font-semibold text-red-700">
                  {validationSummary.map((field) => <li key={field.name}>{field.label}</li>)}
                </ul>
              </div>
            </div>
          </div>
        )}

        <ProductFormActions activeStep={activeStep} onStep={goToStep} onContinue={continueStep}
          loading={loading} processing={mediaOptimization.active || isCompressingVideo} submitBlocked={pendingPhotos>0||Boolean(draftOffer)} uploadProgress={uploadProgress} isEditing={isEditing}
          submitLabel={form.scheduledPublishAt&&scheduleAllowed?(isEditing?'Enregistrer la programmation':'Programmer mon annonce'):submitLabel} onCancel={onCancel ? closeComposer : undefined} />
      </form>
      <ProductFormSummary form={form} image={orderedStudioImages[0]?.url} photoCount={existingImages.length + files.length}
        requiredFields={requiredFields} fee={hasConfiguredRate ? (isEditing ? additionalListingFeePreview : listingFeeRequiredPreview) : null}
        isEditing={isEditing} onStep={goToStep} />
      </div>

      <BaseModal isOpen={showPreview} onClose={()=>setShowPreview(false)} size="md" mobileSheet swipeToDismiss ariaLabel="Aperçu de l’annonce">
        <div className="pf-workspace pf-preview-dialog">
          <div className="pf-dialog-heading"><div><h2>Aperçu de l’annonce</h2><p>Votre annonce côté acheteur</p></div><button type="button" className="no-ui-btn pf-icon-button" aria-label="Fermer l’aperçu" onClick={()=>setShowPreview(false)}><XMarkIcon /></button></div>
          <div className="mx-auto max-w-sm pointer-events-none" inert="">
                  <ProductCard
                    p={{
                      _id: 'preview',
                      title: form.title || 'Titre du produit',
                      description: form.description || 'Description du produit',
                      price: (() => {
                        const basePrice = Number(form.price || 0);
                        const discount = Number(form.discount || 0);
                        return discount > 0 && discount < 100
                          ? Number((basePrice * (1 - discount / 100)).toFixed(2))
                          : basePrice;
                      })(),
                      priceBeforeDiscount: Number(form.discount || 0) > 0 ? Number(form.price || 0) : undefined,
                      category: form.category || '',
                      condition: form.condition || 'new',
                      discount: form.discount || 0,
                      onlineExclusive: form.onlineExclusive === true,
                      deliveryAvailable: Boolean(form.deliveryAvailable),
                      pickupAvailable: Boolean(form.pickupAvailable),
                      deliveryFeeEnabled: Boolean(form.deliveryFeeEnabled),
                      deliveryFee: Number(form.deliveryFee) || 0,
                      attributes: normalizeProductAttributes([
                        ...(buildImageVariantAttribute() ? [buildImageVariantAttribute()] : []),
                        ...(Array.isArray(form.attributes) ? form.attributes : [])
                      ]),
                      warrantyEnabled: Boolean(form.warrantyEnabled),
                      warrantyPeriodValue: form.warrantyPeriodValue || null,
                      warrantyPeriodUnit: form.warrantyPeriodUnit || 'months',
                      images: orderedStudioImages.map((image) => image.url).filter(Boolean),
                      user: user ? {
                        _id: user.id,
                        name: user.name,
                        shopName: user.shopName,
                        shopVerified: user.shopVerified,
                        shopLogo: user.shopLogo
                      } : null,
                      createdAt: new Date().toISOString(),
                      views: 0,
                      favoritesCount: 0,
                      commentCount: 0,
                      ratingAverage: 0,
                      ratingCount: 0
                    }}
                    hideMobileDiscountBadge={false}
                    disableProductNavigation
                    enableImageCarousel
                  />
          </div>
        </div>
      </BaseModal>

      {/* ── CROP MODAL (new system: fixed frame, image pans/zooms) ── */}
      {croppingImage && (() => {
        const cw = cropContainerRef.current?.clientWidth || 400;
        const ch = cropContainerRef.current?.clientHeight || 400;
        const { w: nw, h: nh } = naturalSize;
        const frame = computeCropFrame(cw, ch, cropAspect);
        const minScale = computeMinScale(frame, nw, nh);
        const frameRatio = ASPECT_PRESETS[cropAspect] || (nw && nh ? nw / nh : 1);
        const zoomPct = nw > 0 ? Math.round((imageScale / minScale) * 100) : 100;
        const sliderMinScale = minScale * CROP_MIN_ZOOM;
        const sliderMaxScale = Math.max(CROP_MAX_ZOOM, minScale * 5);
        return (
          <BaseModal
            isOpen={Boolean(croppingImage)}
            onClose={handleCropCancel}
            size="full"
            mobileSheet
            ariaLabel="Recadrer image"
            rootClassName={isMobile ? '!p-0' : ''}
            panelClassName="border-0 bg-transparent shadow-none sm:max-w-none"
            backdropClassName="!bg-black/90"
          >
            <div className={`bg-[#1a1a1a] shadow-sm overflow-hidden flex flex-col ${isMobile ? 'w-full h-full max-h-none rounded-none' : 'rounded-2xl max-w-2xl w-full max-h-[95vh]'}`}>

              {/* ── Header ── */}
              <div className={`flex items-center justify-between bg-[#1a1a1a] border-b border-white/10 flex-shrink-0 ${isMobile ? 'px-4 py-3 safe-area-top' : 'px-4 py-3'}`}>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-[#FF5000] flex items-center justify-center flex-shrink-0">
                    <ScissorsIcon className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-white">Modifier la photo</p>
                    <p className="text-[11px] text-white/50">Recadrez, pivotez et retouchez votre image</p>
                  </div>
                </div>
                <button type="button" onClick={handleCropCancel}
                  className="w-9 h-9 flex items-center justify-center rounded-full bg-white/10 text-white active:bg-white/20 transition-colors touch-manipulation"
                  aria-label="Fermer">
                  <XMarkIcon className="w-4 h-4" />
                </button>
              </div>

              {/* ── Aspect ratio pills ── */}
              <div className="flex-shrink-0 flex items-center gap-2 overflow-x-auto bg-[#111] px-4 py-2.5 border-b border-white/10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:justify-center">
                <span className="flex-shrink-0 text-[10px] font-black uppercase tracking-wide text-white/40">Format</span>
                {[
                  { key: null, label: 'Original', hint: 'Format original' },
                  { key: '1:1', label: 'Carré', hint: '' },
                  { key: '4:5', label: 'Portrait', hint: '' },
                  { key: '4:3', label: 'Paysage', hint: '' },
                  { key: '3:4', label: '3:4', hint: '' },
                  { key: '16:9', label: '16:9', hint: '' },
                ].map(({ key, label }) => (
                  <button key={label} type="button" onClick={() => key === cropAspect ? resetCropFit() : setCropAspect(key)}
                    className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all touch-manipulation ${
                      cropAspect === key
                        ? 'bg-[#FF5000] text-white shadow-sm'
                        : 'bg-white/10 text-white/70 active:bg-white/20'
                    }`}>
                    {label}
                  </button>
                ))}
              </div>

              {/* ── Canvas ── */}
              <div className="flex-1 min-h-0 flex items-center justify-center bg-black overflow-hidden [container-type:size]">
                <div
                  ref={cropContainerRef}
                  className={`relative overflow-hidden touch-none select-none cursor-grab active:cursor-grabbing ${
                    isMobile ? 'w-full' : 'w-full max-w-lg'
                  }`}
                  onMouseDown={handleCropMouseDown}
                  onMouseMove={(e) => cropMoveRef.current(e)}
                  onMouseUp={handleCropMouseUp}
                  onMouseLeave={handleCropMouseUp}
                  onWheel={handleCropWheel}
                  onTouchStart={handleCropTouchStart}
                  onTouchMove={(e) => { e.preventDefault(); handleCropTouchMove(e); }}
                  onTouchEnd={handleCropTouchEnd}
                  onTouchCancel={handleCropTouchEnd}
                  style={{
                    aspectRatio: frameRatio,
                    width: `min(100%, ${frameRatio * 100}cqh, ${isMobile ? frameRatio * 55 + 'vh' : frameRatio * 480 + 'px'})`,
                    touchAction: 'none',
                    backgroundColor: '#000'
                  }}
                >
                  {/* The image — pans and zooms inside the canvas */}
                  <img
                    ref={imageRef}
                    src={croppingImage.url}
                    alt="A recadrer"
                    draggable={false}
                    className="absolute max-w-none pointer-events-none select-none"
                    style={{
                      width: `${nw * imageScale || 0}px`,
                      height: `${nh * imageScale || 0}px`,
                      left: `${imagePosition.x}px`,
                      top: `${imagePosition.y}px`,
                      filter: filterCss,
                      willChange: 'transform',
                    }}
                    onLoad={(e) => {
                      const img = e.target;
                      const container = cropContainerRef.current;
                      if (!container) return;
                      const natW = img.naturalWidth;
                      const natH = img.naturalHeight;
                      setNaturalSize({ w: natW, h: natH });
                    }}
                  />

                  {/* Rule-of-thirds grid (always visible) */}
                  <div className="absolute inset-0 pointer-events-none">
                    {[1, 2].map((i) => (
                      <div key={`v${i}`} className="absolute top-0 bottom-0 w-px bg-white/20" style={{ left: `${(i / 3) * 100}%` }} />
                    ))}
                    {[1, 2].map((i) => (
                      <div key={`h${i}`} className="absolute left-0 right-0 h-px bg-white/20" style={{ top: `${(i / 3) * 100}%` }} />
                    ))}
                    {/* Orange border frame */}
                    <div className="absolute inset-0 border-2 border-[#FF5000]/80 pointer-events-none" />
                    {/* Corner accents */}
                    {[
                      'top-0 left-0 border-t-2 border-l-2',
                      'top-0 right-0 border-t-2 border-r-2',
                      'bottom-0 left-0 border-b-2 border-l-2',
                      'bottom-0 right-0 border-b-2 border-r-2',
                    ].map((cls, i) => (
                      <div key={i} className={`absolute w-5 h-5 border-[#FF5000] ${cls}`} />
                    ))}
                  </div>
                </div>
              </div>

              {/* ── Tabbed editor: Recadrer / Filtres ── */}
              <div className="flex-shrink-0 bg-[#111] border-t border-white/10">
                {/* Tab switcher */}
                <div className="flex items-center gap-2 px-4 pt-3">
                  {[
                    { id: 'crop', label: 'Recadrer', icon: ScissorsIcon },
                    { id: 'filters', label: 'Filtres', icon: AdjustmentsHorizontalIcon }
                  ].map(({ id, label, icon: Icon }) => {
                    const active = cropTab === id;
                    return (
                      <button key={id} type="button" onClick={() => setCropTab(id)}
                        className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition touch-manipulation ${
                          active ? 'bg-white text-[#1a1a1a]' : 'bg-white/10 text-white/60 active:bg-white/20'
                        }`}>
                        <Icon className="w-3.5 h-3.5" />
                        {label}
                        {id === 'filters' && !filtersAreDefault && (
                          <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-[#FF5000]" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Tab content */}
                {cropTab === 'crop' ? (
                  <div className="px-4 py-3 space-y-3">
                    {/* Rotate / flip / fit */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {[
                          { fn: handleRotateLeft, icon: ArrowUturnLeftIcon, label: 'Tourner gauche' },
                          { fn: handleRotateRight, icon: ArrowUturnRightIcon, label: 'Tourner droite' },
                          { fn: handleFlipH, icon: ArrowsRightLeftIcon, label: 'Miroir H' },
                          { fn: handleFlipV, icon: ArrowsUpDownIcon, label: 'Miroir V' }
                        ].map(({ fn, icon: Icon, label }) => (
                          <button key={label} type="button" onClick={fn}
                            className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white transition-colors active:bg-white/20 touch-manipulation"
                            aria-label={label} title={label}>
                            <Icon className="w-4 h-4" />
                          </button>
                        ))}
                      </div>
                      <button type="button" onClick={resetCropFit}
                        className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white/80 active:bg-white/20 touch-manipulation">
                        <ArrowsPointingOutIcon className="w-3.5 h-3.5" />
                        Ajuster
                      </button>
                    </div>

                    {/* Zoom */}
                    <div className="flex items-center gap-3">
                      <button type="button" onClick={() => handleZoomChange(-0.15)}
                        className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-white/10 text-white active:bg-white/20 touch-manipulation"
                        aria-label="Zoom arrière">
                        <MagnifyingGlassMinusIcon className="w-4 h-4" />
                      </button>
                      <input type="range" min={sliderMinScale} max={sliderMaxScale} step={0.001} value={imageScale}
                        onChange={handleZoomInput}
                        className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-white/20"
                        style={{ accentColor: '#FF5000' }} />
                      <button type="button" onClick={() => handleZoomChange(0.15)}
                        className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-white/10 text-white active:bg-white/20 touch-manipulation"
                        aria-label="Zoom avant">
                        <MagnifyingGlassPlusIcon className="w-4 h-4" />
                      </button>
                      <span className="w-12 flex-shrink-0 text-right text-xs font-black text-[#FF5000]">{zoomPct}%</span>
                    </div>
                  </div>
                ) : (
                  <div className="px-4 py-3 space-y-3.5">
                    {[
                      { key: 'brightness', label: 'Luminosité', icon: SunIcon, min: 50, max: 150 },
                      { key: 'contrast', label: 'Contraste', icon: AdjustmentsHorizontalIcon, min: 50, max: 150 },
                      { key: 'saturate', label: 'Saturation', icon: BeakerIcon, min: 0, max: 200 }
                    ].map(({ key, label, icon: Icon, min, max }) => (
                      <div key={key}>
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-xs font-semibold text-white/80">
                            <Icon className="w-3.5 h-3.5 text-white/50" />
                            {label}
                          </span>
                          <span className="w-12 text-right text-[11px] font-black text-[#FF5000]">
                            {imageFilters[key]}%
                          </span>
                        </div>
                        <input type="range" min={min} max={max} step={1} value={imageFilters[key]}
                          onChange={(e) => setImageFilters((f) => ({ ...f, [key]: Number(e.target.value) }))}
                          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/20"
                          style={{ accentColor: '#FF5000' }} />
                      </div>
                    ))}
                    <button type="button" onClick={() => setImageFilters(DEFAULT_IMAGE_FILTERS)} disabled={filtersAreDefault}
                      className="w-full rounded-xl bg-white/10 py-2.5 text-xs font-bold text-white/80 transition active:bg-white/20 disabled:opacity-40 touch-manipulation">
                      Réinitialiser les filtres
                    </button>
                  </div>
                )}
              </div>

              {/* ── Footer: cancel + confirm ── */}
              <div className={`flex items-stretch gap-0 border-t border-white/10 bg-[#1a1a1a] flex-shrink-0 ${isMobile ? 'pb-[env(safe-area-inset-bottom)]' : ''}`}>
                <button type="button" onClick={handleCropCancel}
                  className="flex-1 py-4 text-sm font-semibold text-white/60 active:bg-white/5 transition-colors touch-manipulation border-r border-white/10">
                  Annuler
                </button>
                <button type="button" onClick={handleCropConfirm}
                  className="flex-1 py-4 text-sm font-bold text-[#FF5000] active:bg-[#FF5000]/10 transition-colors touch-manipulation">
                  Confirmer
                </button>
              </div>

            </div>
          </BaseModal>
        );
      })()}
      {completeStudioIndex !== null && (
        <StudioErrorBoundary onClose={() => setCompleteStudioIndex(null)}>
        <React.Suspense fallback={
          <BaseModal isOpen fullscreen onClose={() => setCompleteStudioIndex(null)} ariaLabel="Chargement du studio photo">
            <div className="flex h-full flex-col items-center justify-center gap-4 p-6">
              <p role="status">Chargement du studio photo…</p>
              <button type="button" onClick={() => setCompleteStudioIndex(null)} className="min-h-11 rounded-full border px-5">Annuler</button>
            </div>
          </BaseModal>
        }>
          <CompleteImageStudio image={studioImages[completeStudioIndex]} sourceIndex={completeStudioIndex}
            onSave={handleStudioSave} onClose={() => setCompleteStudioIndex(null)} />
        </React.Suspense>
        </StudioErrorBoundary>
      )}
      {studioImageIndex !== null && (
        <React.Suspense fallback={null}>
          <ProductImageStudio
            isOpen
            image={studioImages[studioImageIndex]}
            images={studioImages}
            initialIndex={studioImageIndex}
            shopName={user?.shopName || user?.name || user?.fullName || ''}
            onClose={() => setStudioImageIndex(null)}
            onSave={handleStudioSave}
          />
        </React.Suspense>
      )}
    </div>
  );
}
