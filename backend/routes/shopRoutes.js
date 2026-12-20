import express from 'express';
import { reviewUpload } from '../utils/upload.js';
import {
  deleteShopReview,
  getMyShopReview,
  getShopProfile,
  setShopFeatured,
  setShopIntroVideo,
  getShopReviews,
  listFreeDeliveryShops,
  listShops,
  upsertShopReview
} from '../controllers/shopController.js';
import { protect, optionalProtect } from '../middlewares/authMiddleware.js';
import { attachCountryContext } from '../middlewares/countryMiddleware.js';
import { validate, schemas } from '../middlewares/validate.js';

const router = express.Router();
router.patch('/me/featured/:id', protect, validate(schemas.idParam, 'params'), setShopFeatured);
router.patch('/me/intro-video', protect, setShopIntroVideo);

router.get('/', optionalProtect, attachCountryContext, listShops);
router.get('/free-delivery', optionalProtect, attachCountryContext, listFreeDeliveryShops);
router.get('/:id/reviews', validate(schemas.slugParam, 'params'), getShopReviews);
router.get('/:id/reviews/user', protect, validate(schemas.slugParam, 'params'), getMyShopReview);
router.post(
  '/:id/reviews',
  protect,
  validate(schemas.slugParam, 'params'),
  reviewUpload,
  validate(schemas.shopReviewUpsert),
  upsertShopReview
);
router.delete('/:id/reviews', protect, validate(schemas.slugParam, 'params'), deleteShopReview);
router.get('/:id', optionalProtect, attachCountryContext, validate(schemas.slugParam, 'params'), getShopProfile);

export default router;
