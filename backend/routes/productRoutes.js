import { normalizeSearchCacheQuery } from '../utils/searchText.js';
import express from 'express';
import { writeProduct } from '../controllers/productWritingController.js';
import { optionalProtect } from '../middlewares/authMiddleware.js';
import { attachCountryContext } from '../middlewares/countryMiddleware.js';
import rateLimit from 'express-rate-limit';
import { protect } from '../middlewares/authMiddleware.js';
import { requireRole } from '../middlewares/roleMiddleware.js';
import { getBundleSuggestions } from '../services/bundleService.js';
import { upload, stagedPhotoUpload, stagedVideoUpload } from '../utils/upload.js';
import { getStagedVideoStatus, uploadStagedVideo, requireListingVideoUpload } from '../controllers/stagedProductVideoController.js';
import { getStagedPhotoStatus, uploadStagedPhoto } from '../controllers/stagedProductPhotoController.js';
import { validateStageKey } from '../services/stagedProductPhotoService.js';
import { validate, schemas } from '../middlewares/validate.js';
import { cacheMiddleware } from '../utils/cache.js';
import { idempotencyMiddleware } from '../middlewares/idempotencyMiddleware.js';
import {
  createProduct,
  generateProductSpecSheet,
  getPublicProducts,
  getPublicInstallmentProducts,
  getPublicWholesaleProducts,
  getPublicPickupOnlyProducts,
  getPublicHighlights,
  getPublicProductById,
  registerPublicProductView,
  getMyProducts,
  getMyProductByCreationRequest,
  getAssistantShopProducts,
  requestAssistantProductAction,
  getAllProductsAdmin,
  getProductById,
  updateProduct,
  deleteProduct,
  disableProduct,
  enableProduct,
  bulkEnableProducts,
  bulkDisableProducts,
  bulkDeleteProducts,
  registerWhatsappClick,
  getTopSales,
  getTopSalesTodayByCity,
  getProductAnalytics
} from '../controllers/productController.js';
import { addComment, deleteCommentAdmin, deleteMyComment, getCommentsForProduct } from '../controllers/commentController.js';
import {
  clearProductDraftActivity,
  saveProductDraftActivity
} from '../controllers/productDraftController.js';
import {
  deleteRating,
  getRatingSummary,
  getUserRating,
  upsertRating
} from '../controllers/ratingController.js';
import { getUserRecommendations } from '../controllers/recommendationController.js';

import { getRestrictionMessage, isRestricted } from '../utils/restrictionCheck.js';

const requirePublishing = (req, res, next) => req.user.publishingRestricted
  ? res.status(403).json({ message: getRestrictionMessage('canPublish'), restrictionType: 'canPublish' })
  : next();
const router = express.Router();
router.use(optionalProtect, attachCountryContext);
router.post('/writing-assistant', protect, rateLimit({
  windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => String(req.user._id || req.user.id),
  message: { message: 'Limite de 20 générations par heure atteinte. Réessayez plus tard.' }
}), writeProduct);
const productMutationIdempotency = idempotencyMiddleware({ ttlMs: 10 * 60 * 1000 });
const productViewRateLimiter = rateLimit({
  windowMs: Math.max(30_000, Number(process.env.PRODUCT_VIEW_RATE_WINDOW_MS || 60_000)),
  max: Math.max(10, Number(process.env.PRODUCT_VIEW_RATE_MAX || 80)),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, _next, options) => {
    res.status(options.statusCode || 429).json({
      success: false,
      message: 'Trop de vues enregistrées en peu de temps. Réessayez dans un instant.',
      code: 'PRODUCT_VIEW_RATE_LIMITED'
    });
  }
});

// Personalized recommendations (authenticated, cached)
router.get(
  '/recommendations',
  protect,
  cacheMiddleware({ ttl: 120000, scope: 'user' }),
  getUserRecommendations
);

// Guest recommendations — same engine, popular fallback, publicly cached.
// Used by empty search results to suggest products from browsing history.
router.get(
  '/recommendations/guest',
  optionalProtect,
  cacheMiddleware({ ttl: 300000, scope: 'public' }),
  getUserRecommendations
);

// Public (validation query) - with caching
router.get('/public/highlights', cacheMiddleware({ ttl: 300000 }), getPublicHighlights);
router.get('/public/installments', cacheMiddleware({ ttl: 300000 }), getPublicInstallmentProducts);
router.get('/public/wholesale', cacheMiddleware({ ttl: 300000, queryTransform: normalizeSearchCacheQuery }), getPublicWholesaleProducts);
router.get('/wholesale', cacheMiddleware({ ttl: 300000, queryTransform: normalizeSearchCacheQuery }), getPublicWholesaleProducts);
router.get('/public/pickup-only', cacheMiddleware({ ttl: 300000 }), getPublicPickupOnlyProducts);
router.get('/public/top-sales', cacheMiddleware({ ttl: 300000 }), getTopSales);
router.get('/public/top-sales/today', cacheMiddleware({ ttl: 120000 }), getTopSalesTodayByCity);
router.get('/public', cacheMiddleware({ ttl: 180000, queryTransform: normalizeSearchCacheQuery }), validate(schemas.publicQuery, 'query'), getPublicProducts);
router.get('/public/:id/comments', cacheMiddleware({ ttl: 120000 }), getCommentsForProduct);
router.get('/public/:id/ratings', cacheMiddleware({ ttl: 120000 }), getRatingSummary);
// Bundle suggestions — frequently bought together (Proposal 7)
router.get('/public/:id/bundle-suggestions', cacheMiddleware({ ttl: 600000 }), async (req, res) => {
  try {
    const result = await getBundleSuggestions(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Erreur suggestion bundle' });
  }
});
router.post(
  '/public/:id/view',
  productViewRateLimiter,
  validate(schemas.identifierParam, 'params'),
  registerPublicProductView
);
router.get('/public/:id', cacheMiddleware({
  ttl: 300000,
  skipCache: (req) => req.headers['x-skip-cache'] === '1'
}), getPublicProductById);
router.post('/public/:id/whatsapp-click', validate(schemas.identifierParam, 'params'), registerWhatsappClick);

// Authenticated, bounded, independent photo transfer and receipt check.
const stagePhotoLimiter=rateLimit({windowMs:3600000,max:180,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>String(req.user._id||req.user.id),message:{message:'Trop de tentatives d’envoi de photos.'}});
const requireImageUpload=(req,res,next)=>isRestricted(req.user,'canUploadImages')?res.status(403).json({message:getRestrictionMessage('canUploadImages')}):next();
const activeStageUploads=new Map();let activeStageUploadCount=0;
const admitStageUpload=(req,res,next)=>{
  if(!validateStageKey(req.params.key))return res.status(400).json({message:'Identifiant photo invalide.'});
  if(req.user.countryId&&req.countryContext?.countryId&&String(req.user.countryId)!==String(req.countryContext.countryId))return res.status(403).json({message:'Marché incompatible.'});
  const owner=String(req.user.id||req.user._id), count=activeStageUploads.get(owner)||0;
  if(count>=2||activeStageUploadCount>=4)return res.status(503).json({message:'Plusieurs photos sont en cours d’envoi. Réessayez.',code:'PHOTO_STAGE_BUSY'});
  activeStageUploads.set(owner,count+1);activeStageUploadCount++;
  let released=false;const release=()=>{if(released)return;released=true;activeStageUploadCount--;const current=(activeStageUploads.get(owner)||1)-1;if(current>0)activeStageUploads.set(owner,current);else activeStageUploads.delete(owner);};
  req.releaseStageUpload = release;
  // A disconnected client must not free a Cloudinary-processing slot while
  // the upload still holds its buffer. Before Multer completes, close can
  // safely release the slot; afterwards the controller owns release.
  const releaseBeforeProcessing = () => { if (!req.stageUploadProcessing) release(); };
  res.once('finish',releaseBeforeProcessing);
  res.once('close',releaseBeforeProcessing);
  next();
};
const performStageUpload = async (req,res,next) => {
  req.stageUploadProcessing = true;
  try {
    await uploadStagedPhoto(req,res);
  } catch (error) {
    next(error);
  } finally {
    req.releaseStageUpload?.();
  }
};
router.get('/creation-request/:requestId',protect,getMyProductByCreationRequest);
router.get('/media/stage/:key',protect,requirePublishing,requireImageUpload,stagePhotoLimiter,getStagedPhotoStatus);
router.post('/media/stage/:key',protect,requirePublishing,requireImageUpload,stagePhotoLimiter,admitStageUpload,stagedPhotoUpload,performStageUpload);
// Video buffers are larger than photos: allow only one staged video in this
// process until its Cloudinary work finishes, including disconnected clients.
const stageVideoLimiter = rateLimit({ windowMs: 3600000, max: 120, standardHeaders: true, legacyHeaders: false, keyGenerator: req => String(req.user._id || req.user.id), message: { message: 'Trop de tentatives d’envoi de vidéos.' } });
let activeVideoUpload = false;
const admitVideoUpload = (req, res, next) => {
  if (activeVideoUpload) return res.status(503).json({ message: 'Un envoi vidéo est en cours. Réessayez.', code: 'VIDEO_STAGE_BUSY' });
  activeVideoUpload = true;
  let released = false;
  const release = () => { if (released) return; released = true; activeVideoUpload = false; };
  req.releaseVideoUpload = release;
  const releaseBeforeProcessing = () => { if (!req.stageVideoProcessing) release(); };
  res.once('finish', releaseBeforeProcessing);
  res.once('close', releaseBeforeProcessing);
  next();
};
const performVideoUpload = async (req, res, next) => {
  req.stageVideoProcessing = true;
  try { await uploadStagedVideo(req, res); }
  catch (error) { next(error); }
  finally { req.releaseVideoUpload?.(); }
};
router.get('/media/video-stage/:key', protect, requirePublishing, requireListingVideoUpload, stageVideoLimiter, getStagedVideoStatus);
router.post('/media/video-stage/:key', protect, requirePublishing, requireListingVideoUpload, stageVideoLimiter, admitVideoUpload, stagedVideoUpload, performVideoUpload);


// Détail protégé si non approuvé
router.post('/:id/comments', protect, validate(schemas.identifierParam, 'params'), validate(schemas.commentCreate), addComment);
router.delete('/comments/:id', protect, deleteMyComment);
router.delete('/comments/:id/admin', protect, requireRole(['admin', 'manager']), deleteCommentAdmin);
router.get('/:id/rating', protect, validate(schemas.identifierParam, 'params'), getUserRating);
router.put('/:id/rating', protect, validate(schemas.identifierParam, 'params'), validate(schemas.ratingUpsert), upsertRating);
router.delete('/:id/rating', protect, validate(schemas.identifierParam, 'params'), deleteRating);
router.get('/:id/analytics', protect, validate(schemas.identifierParam, 'params'), getProductAnalytics);
router.get('/assistant/shop-products', protect, getAssistantShopProducts);
router.post('/assistant/products/:id/action-request', protect, requestAssistantProductAction);
router.get('/:id', protect, validate(schemas.identifierParam, 'params'), getProductById);

// User
router.post(
  '/',
  protect,
  requirePublishing,
  upload.fields([
    { name: 'images', maxCount: 20 },
    { name: 'editedImages', maxCount: 20 },
    { name: 'video', maxCount: 1 },
    { name: 'pdf', maxCount: 1 }
  ]),
  productMutationIdempotency,
  validate(schemas.productCreate),
  createProduct
);
// Builds the fiche produit PDF from the form fields directly — no DB/Cloudinary
// writes, just hands the buffer back (see productController.generateProductSpecSheet).
router.post(
  '/generate-spec-sheet',
  protect,
  upload.fields([{ name: 'image', maxCount: 1 }]),
  generateProductSpecSheet
);
router.get('/', protect, getMyProducts);

// Product form draft heartbeat — powers the 24h inactivity reminder.
router.post('/draft', protect, saveProductDraftActivity);
router.delete('/draft', protect, clearProductDraftActivity);

router.put(
  '/:id',
  protect,
  requirePublishing,
  upload.fields([
    { name: 'images', maxCount: 20 },
    { name: 'editedImages', maxCount: 20 },
    { name: 'video', maxCount: 1 },
    { name: 'pdf', maxCount: 1 }
  ]),
  productMutationIdempotency,
  validate(schemas.productUpdate),
  updateProduct
);
router.delete('/:id', protect, productMutationIdempotency, deleteProduct);
router.patch('/:id/disable', protect, productMutationIdempotency, disableProduct);
router.patch('/:id/enable', protect, requirePublishing, productMutationIdempotency, enableProduct);
// Bulk actions
router.post('/bulk/enable', protect, requirePublishing, productMutationIdempotency, validate(schemas.bulkProductAction), bulkEnableProducts);
router.post('/bulk/disable', protect, productMutationIdempotency, validate(schemas.bulkProductAction), bulkDisableProducts);
router.post('/bulk/delete', protect, productMutationIdempotency, validate(schemas.bulkProductAction), bulkDeleteProducts);

// Admin
router.get('/admin/all', protect, requireRole(['admin']), getAllProductsAdmin);

// Promo code preview for listing fees
router.post('/promo-preview', protect, async (req, res) => {
  try {
    const { code, price } = req.body || {};
    if (!code || !price) {
      return res.status(400).json({ valid: false, message: 'Code promo et prix requis.' });
    }
    const { previewPromoForSeller } = await import('../utils/promoCodeService.js');
    const { getListingCommissionRate } = await import('../services/listingCommissionService.js');
    const commissionRate = await getListingCommissionRate(req.user?.countryId || req.countryContext?.countryId);
    const preview = await previewPromoForSeller({
      code: String(code).trim().toUpperCase(),
      sellerId: req.user.id,
      productPrice: Number(price),
      commissionRate
    });
    res.json(preview);
  } catch (error) {
    res.status(400).json({ valid: false, message: error.message || 'Erreur code promo.' });
  }
});

export default router;
