import express from 'express';
import { cacheMiddleware } from '../utils/cache.js';
import { getPublicCategoryTree } from '../controllers/categoryController.js';
import { validateCategory } from '../middlewares/categoryValidation.js';
import { optionalProtect } from '../middlewares/authMiddleware.js';
import { attachCountryContext } from '../middlewares/countryMiddleware.js';

const router = express.Router();

router.get(
  '/tree',
  optionalProtect, attachCountryContext, validateCategory.treeQuery,
  cacheMiddleware({ scope: 'public', ttl: 3 * 60 * 1000, queryTransform: query => ({ ...query, _categoryBrowse: 'v2' }) }),
  getPublicCategoryTree
);

export default router;
