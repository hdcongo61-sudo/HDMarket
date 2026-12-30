import { buildCountryDataFilter } from '../services/countryService.js';
import asyncHandler from 'express-async-handler';
import mongoose from 'mongoose';
import Cart from '../models/cartModel.js';
import GuestCartMerge from '../models/guestCartMergeModel.js';
import Product from '../models/productModel.js';
import Bundle from '../models/bundleModel.js';
import Commune from '../models/communeModel.js';
import City from '../models/cityModel.js';
import { resolveDeliveryPricing } from '../utils/deliveryPricing.js';
import { getRuntimeConfig } from '../services/configService.js';
import { ensureModelSlugsForItems } from '../utils/slugUtils.js';
import { getWholesalePricing, normalizeWholesaleTiers } from '../utils/wholesaleUtils.js';
import { applyBundleDiscounts } from '../services/bundleService.js';
import { invalidateUserCache } from '../utils/cache.js';
import {
  getVerifiedProductIds,
  isListingFeeSettledForProduct
} from '../utils/publicProductVisibility.js';
import {
  buildSelectedAttributesSelectionKey,
  normalizeSelectedAttributes,
  resolveSelectedAttributesImage,
  resolveSelectedAttributesPrice,
  validateSelectedAttributesForProduct
} from '../utils/productAttributes.js';

const productSelectFields =
  'title price discount priceBeforeDiscount currency countryId images status category user city country whatsappClicks slug installmentEnabled installmentMinAmount installmentDuration installmentStartDate installmentEndDate installmentRequireGuarantor wholesaleEnabled wholesaleTiers warrantyEnabled warrantyPeriodValue warrantyPeriodUnit deliveryAvailable pickupAvailable deliveryFee deliveryFeeEnabled attributes physical';

const getItemProductId = (item) => {
  if (!item) return null;
  const raw = item.product?._id || item.product;
  if (!raw) return null;
  return raw.toString();
};

const getItemSelectionKey = (item) =>
  String(
    item?.selectionKey ||
      buildSelectedAttributesSelectionKey(item?.selectedAttributes || [])
  ).trim();

const resolveRequestedSelectionKey = ({ selectionKey, selectedAttributes }) =>
  String(selectionKey || buildSelectedAttributesSelectionKey(selectedAttributes)).trim();

const sanitizeCart = async (cart) => {
  if (!cart) return null;
  const verifiedProductIds = await getVerifiedProductIds();
  const verifiedProductSet = new Set(verifiedProductIds.map((id) => String(id)));
  let modified = false;
  cart.items = cart.items.filter((item) => {
    if (!item.product) {
      modified = true;
      return false;
    }
    const productId = String(item.product?._id || item.product || '');
    const isApproved = String(item.product?.status || '') === 'approved';
    const hasVerifiedPayment = productId && verifiedProductSet.has(productId);
    if (!isApproved || !hasVerifiedPayment) {
      modified = true;
      return false;
    }
    return true;
  });
  if (modified) {
    await cart.save();
  }
  return cart;
};

const cartCountryFilter = (userId, countryContext) =>
  countryContext?.code === 'CG'
    ? { user: userId, $or: [{ countryId: countryContext.countryId }, { countryId: null }, { countryId: { $exists: false } }] }
    : { user: userId, countryId: countryContext?.countryId };

const populateCart = async (userId, countryContext) => {
  const cart = await Cart.findOne(cartCountryFilter(userId, countryContext)).populate({
    path: 'items.product',
    select: productSelectFields,
    populate: {
      path: 'user',
      select: 'name phone accountType shopName freeDeliveryEnabled freeDeliveryNote'
    }
  });
  if (!cart) return null;
  if (!cart.countryId) {
    cart.countryId = countryContext.countryId;
    cart.currency = countryContext.currency.code;
    await cart.save();
  }
  await sanitizeCart(cart);
  const productRefs = cart.items.map((item) => item.product).filter(Boolean);
  await ensureModelSlugsForItems({ Model: Product, items: productRefs, sourceValueKey: 'title' });
  return cart;
};

const ensureCart = async (userId, countryContext) => {
  const countryId = countryContext.countryId;
  let cart = await populateCart(userId, countryContext);
  if (!cart) {
    cart = await Cart.create({ user: userId, countryId, currency: countryContext.currency.code, items: [] });
    cart = await populateCart(userId, countryContext);
  }
  return cart;
};

const ensureWritableCart = async (userId, countryContext) => {
  const countryId = countryContext.countryId;
  let cart = await Cart.findOne(cartCountryFilter(userId, countryContext));
  if (cart && !cart.countryId) {
    cart.countryId = countryId;
    cart.currency = countryContext.currency.code;
    await cart.save();
  }
  if (!cart) {
    cart = await Cart.create({ user: userId, countryId, currency: countryContext.currency.code, items: [] });
  }
  return cart;
};

const formatCart = async (cart) => {
  if (!cart) {
    return {
      items: [],
      totals: { quantity: 0, subtotal: 0 },
      updatedAt: new Date().toISOString()
    };
  }

  const items = cart.items
    .filter((item) => item.product)
    .map((item) => {
      const product = item.product;
      // Variant price (e.g. size) replaces the base price and skips wholesale.
      const variant = resolveSelectedAttributesPrice({
        productAttributes: product.attributes,
        selectedAttributes: item.selectedAttributes,
        discount: product?.discount,
        basePrice: product.price
      });
      const pricing = variant.applied
        ? {
            unitPrice: variant.unitPrice,
            lineTotal: Number((variant.unitPrice * Number(item.quantity || 1)).toFixed(2)),
            tierApplied: null,
            nextTier: null,
            quantityToNextTier: 0,
            wholesaleEnabled: false,
            savingsAmount: 0,
            savingsPercent: 0
          }
        : getWholesalePricing(product, item.quantity);
      const unitPrice = Number(pricing.unitPrice || 0);
      const lineTotal = Number(pricing.lineTotal || 0);
      const seller =
        product.user && typeof product.user === 'object'
          ? {
              _id: product.user._id,
              name: product.user.name,
              phone: product.user.phone,
              accountType: product.user.accountType,
              shopName: product.user.shopName,
              freeDeliveryEnabled: Boolean(product.user.freeDeliveryEnabled),
              freeDeliveryNote: product.user.freeDeliveryNote || ''
            }
          : null;

      return {
        cartItemId: item._id ? String(item._id) : '',
        selectionKey: getItemSelectionKey(item),
        selectedAttributes: normalizeSelectedAttributes(item.selectedAttributes),
        product: {
          _id: product._id,
          slug: product.slug,
          title: product.title,
          price: product.price,
          discount: product.discount,
          priceBeforeDiscount: product.priceBeforeDiscount,
          images: product.images,
          category: product.category,
          status: product.status,
          city: product.city,
          country: product.country,
          countryId: product.countryId ? String(product.countryId) : '',
          currency: product.currency || cart.currency || 'XAF',
          whatsappClicks: product.whatsappClicks ?? 0,
          installmentEnabled: Boolean(product.installmentEnabled),
          installmentMinAmount: Number(product.installmentMinAmount || 0),
          installmentDuration: Number(product.installmentDuration || 0),
          installmentStartDate: product.installmentStartDate || null,
          installmentEndDate: product.installmentEndDate || null,
          installmentRequireGuarantor: Boolean(product.installmentRequireGuarantor),
          wholesaleEnabled: Boolean(product.wholesaleEnabled),
          wholesaleTiers: normalizeWholesaleTiers(product.wholesaleTiers),
          warrantyEnabled: Boolean(product.warrantyEnabled),
          warrantyPeriodValue: product.warrantyPeriodValue || null,
          warrantyPeriodUnit: product.warrantyPeriodUnit || 'months',
          deliveryAvailable: product.deliveryAvailable !== false,
          pickupAvailable: product.pickupAvailable !== false,
          deliveryFee: Number(product.deliveryFee || 0),
          deliveryFeeEnabled: product.deliveryFeeEnabled !== false,
          attributes: Array.isArray(product.attributes) ? product.attributes : [],
          physical: product.physical && typeof product.physical === 'object' ? product.physical : {},
          user: seller,
          contactPhone: seller?.phone || null
        },
        quantity: item.quantity,
        unitPrice,
        variantPriceApplied: Boolean(variant.applied),
        variantImage:
          resolveSelectedAttributesImage({
            productAttributes: product.attributes,
            selectedAttributes: item.selectedAttributes,
            images: product.images
          }).image || null,
        wholesale: {
          eligible: Boolean(pricing.wholesaleEnabled),
          applied: Boolean(pricing.tierApplied),
          tier: pricing.tierApplied,
          nextTier: pricing.nextTier || null,
          quantityToNextTier: Number(pricing.quantityToNextTier || 0),
          savingsAmount: Number(pricing.savingsAmount || 0),
          savingsPercent: Number(pricing.savingsPercent || 0)
        },
        lineTotal
      };
    });

  // Preview any active bundle discount here too, so the cart total already
  // matches what checkout will actually charge (see bundleService).
  const bundleSellerIds = Array.from(
    new Set(items.map((it) => String(it.product?.user?._id || '')).filter(Boolean))
  );
  if (bundleSellerIds.length) {
    const bundles = await Bundle.find({ sellerId: { $in: bundleSellerIds }, active: true }).lean();
    if (bundles.length) {
      const bundleProxies = items.map((it) => ({
        product: it.product._id,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        lineTotal: it.lineTotal,
        snapshot: { shopId: it.product?.user?._id || null, bundleApplied: false }
      }));
      applyBundleDiscounts(bundleProxies, bundles);
      items.forEach((it, idx) => {
        const proxy = bundleProxies[idx];
        it.unitPrice = proxy.unitPrice;
        it.lineTotal = proxy.lineTotal;
        it.bundle = {
          applied: Boolean(proxy.snapshot.bundleApplied),
          discountPercent: Number(proxy.snapshot.bundleDiscountPercent || 0),
          bundleId: proxy.snapshot.bundleId || null
        };
      });
    }
  }
  items.forEach((it) => {
    if (!it.bundle) it.bundle = { applied: false, discountPercent: 0, bundleId: null };
  });

  const totals = items.reduce(
    (acc, item) => {
      acc.quantity += item.quantity;
      acc.subtotal = Number((acc.subtotal + item.lineTotal).toFixed(2));
      return acc;
    },
    { quantity: 0, subtotal: 0 }
  );

  return {
    items,
    totals,
    countryId: cart.countryId ? String(cart.countryId) : '',
    currency: cart.currency || 'XAF',
    updatedAt: cart.updatedAt
  };
};

export const getCart = asyncHandler(async (req, res) => {
  const cart = await ensureCart(req.user.id, req.countryContext);
  res.json(await formatCart(cart));
});

const resolveGuestItems = async (items, countryContext) => {
  const products = await Product.find({ _id: { $in: items.map((item) => item.productId) }, status: 'approved' })
    .select(`${productSelectFields} payment listingFeeSettled`)
    .populate('user', 'name phone accountType shopName freeDeliveryEnabled freeDeliveryNote');
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const accepted = [];
  const rejected = [];
  for (const item of items) {
    const product = byId.get(item.productId);
    const valid = product && await isListingFeeSettledForProduct(product);
    const selection = product && validateSelectedAttributesForProduct({ productAttributes: product.attributes, selectedAttributes: item.selectedAttributes });
    if (!valid || (!product.countryId && countryContext.code !== 'CG') || String(product.countryId || countryContext.countryId) !== String(countryContext.countryId) ||
        String(product.currency || countryContext.currency.code) !== countryContext.currency.code || !selection?.valid) {
      rejected.push({ productId: item.productId, message: selection?.message || 'Produit indisponible dans ce pays.' });
      continue;
    }
    const existing = accepted.find((entry) => String(entry.product._id) === item.productId && entry.selectionKey === selection.selectionKey);
    if (existing) existing.quantity = Math.min(9999, existing.quantity + item.quantity);
    else accepted.push({ product, quantity: item.quantity, selectionKey: selection.selectionKey, selectedAttributes: selection.selectedAttributes });
  }
  return { accepted, rejected };
};

export const prepareDirectCheckout = asyncHandler(async (req, res, next) => {
  const items = req.body.directItems;
  const partial = req.body.cartSelection === true;
  if (!partial && new Set(items.map(item => item.productId)).size !== 1) {
    return res.status(400).json({ message: 'Choisissez un seul produit.' });
  }
  const { accepted, rejected } = await resolveGuestItems(items, req.countryContext);
  if (rejected.length || accepted.length !== items.length) {
    return res.status(400).json({ message: 'Sélection indisponible ou en double.' });
  }
  if (partial) {
    const cart = await Cart.findOne({ user: req.user._id || req.user.id, ...buildCountryDataFilter(req.countryContext) }).lean();
    const matches = accepted.every(line => cart?.items.some(item =>
      getItemProductId(item) === String(line.product._id) && getItemSelectionKey(item) === line.selectionKey && item.quantity === line.quantity));
    if (!matches) return res.status(409).json({ message: 'Votre panier a changé. Vérifiez votre sélection.' });
    req.purchasedLines = items;
  }
  delete req.body.cartSelection;
  delete req.body.directItems;
  req.directCart = {
    items: accepted.map(({ product, quantity, selectedAttributes }) => ({
      product: product._id, quantity, selectedAttributes
    }))
  };
  next();
});

export const previewGuestCart = asyncHandler(async (req, res) => {
  const { accepted, rejected } = await resolveGuestItems(req.body.items, req.countryContext);
  const cart = await formatCart({ items: accepted, countryId: req.countryContext.countryId, currency: req.countryContext.currency.code });
  res.json({ ...cart, rejected });
});

export const estimateCartDelivery = asyncHandler(async (req, res) => {
  const { items, cityId, communeId, guestFullPayment = false } = req.body;
  const [city, commune, selection] = await Promise.all([
    City.findOne({ _id: cityId, isActive: true }).lean(),
    Commune.findOne({ _id: communeId, cityId, isActive: true }).lean(),
    resolveGuestItems(items, req.countryContext)
  ]);
  const wrongCountry = (record) => record?.countryId
    ? String(record.countryId) !== String(req.countryContext.countryId)
    : req.countryContext.code !== 'CG';
  if (!city || !commune || wrongCountry(city) || wrongCountry(commune)) return res.status(400).json({ message: 'Choisissez une ville et une commune de livraison valides.' });
  if (selection.rejected.length) return res.status(409).json({ message: 'Un article ou une option n’est plus disponible. Actualisez votre panier.' });
  if (selection.accepted.some((item) => item.product.deliveryAvailable === false)) return res.status(400).json({ message: 'Ce panier contient un article disponible uniquement en retrait.' });
  const groups = new Map();
  for (const item of selection.accepted) {
    const id = String(item.product.user?._id || '');
    if (!id) return res.status(409).json({ message: 'Vendeur indisponible. Actualisez votre panier.' });
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(item);
  }
  // Guest checkout always collects 100% via PawaPay. Match its server-side
  // delivery waiver, rather than letting a client flag invent a free quote.
  const deliveryFeeWaived = guestFullPayment && (await Promise.all([
    'full_payment_promotion_enabled', 'enable_full_payment_free_delivery'
  ].map(key => getRuntimeConfig(key, { countryId: req.countryContext.countryId, fallback: true })))).every(Boolean);
  const bySeller = {};
  let deliveryFeeTotal = 0;
  for (const [sellerId, sellerItems] of groups) {
    const pricing = deliveryFeeWaived
      ? { deliveryFeeTotal: 0, deliveryFeeSource: 'FULL_PAYMENT_WAIVER' }
      : resolveDeliveryPricing({ deliveryMode: 'DELIVERY', commune, shop: sellerItems[0].product.user, items: sellerItems });
    bySeller[sellerId] = { fee: pricing.deliveryFeeTotal, source: pricing.deliveryFeeSource, pending: false };
    deliveryFeeTotal += pricing.deliveryFeeTotal;
  }
  const cart = await formatCart({ items: selection.accepted, countryId: req.countryContext.countryId, currency: req.countryContext.currency.code });
  res.json({ bySeller, deliveryFeeTotal, subtotal: cart.totals.subtotal, total: cart.totals.subtotal + deliveryFeeTotal, currency: cart.currency, ...(guestFullPayment && { deliveryFeeWaived }) });
});

export const mergeGuestCart = asyncHandler(async (req, res) => {
  const { mergeId, items } = req.body;
  const { accepted, rejected } = await resolveGuestItems(items, req.countryContext);
  const receipt = { user: req.user.id, countryId: req.countryContext.countryId, mergeId };
  const commitMerge = () => mongoose.connection.transaction(async (session) => {
    if (await GuestCartMerge.exists(receipt).session(session)) return;
    let cart = await Cart.findOne(cartCountryFilter(req.user.id, req.countryContext)).session(session);
    if (!cart) cart = new Cart({ user: req.user.id, countryId: req.countryContext.countryId, currency: req.countryContext.currency.code, items: [] });
    cart.countryId = req.countryContext.countryId;
    for (const item of accepted) {
      const existing = cart.items.find((entry) => getItemProductId(entry) === String(item.product._id) && getItemSelectionKey(entry) === item.selectionKey);
      if (existing) existing.quantity = Math.min(9999, existing.quantity + item.quantity);
      else cart.items.push({ ...item, product: item.product._id });
    }
    await cart.save({ session });
    await GuestCartMerge.create([receipt], { session });
  });
  try {
    await commitMerge();
  } catch (error) {
    // Another request may create the user's first cart (or this receipt) concurrently.
    // Retry the whole transaction; the receipt check makes replay safe.
    if (error?.code !== 11000) throw error;
    await commitMerge();
  }
  await invalidateUserCache(req.user.id, ['cart']);
  const populated = await populateCart(req.user.id, req.countryContext);
  res.json({ ...await formatCart(populated), rejected });
});

export const addItem = asyncHandler(async (req, res) => {
  const { productId, quantity = 1, selectedAttributes } = req.body;
  if (!mongoose.isValidObjectId(productId)) {
    return res.status(400).json({ message: 'Invalid product id' });
  }
  const qty = Number(quantity) || 1;
  if (qty <= 0) {
    return res.status(400).json({ message: 'Quantity must be greater than zero' });
  }

  const product = await Product.findById(productId).select('status payment listingFeeSettled attributes countryId currency');
  const listingFeeSettled = await isListingFeeSettledForProduct(product);
  if (!product || product.status !== 'approved' || !listingFeeSettled) {
    return res.status(404).json({ message: 'Product unavailable' });
  }
  const productCountryId = String(product.countryId || req.countryContext.countryId);
  if (productCountryId !== String(req.countryContext.countryId)) {
    return res.status(409).json({
      message: 'Ce produit appartient à un autre pays. Changez de pays pour l’ajouter au panier.',
      code: 'CROSS_BORDER_NOT_SUPPORTED'
    });
  }
  if (String(product.currency || req.countryContext.currency.code).toUpperCase() !== req.countryContext.currency.code) {
    return res.status(409).json({ message: 'Le panier ne peut pas mélanger plusieurs devises.', code: 'CURRENCY_NOT_SUPPORTED' });
  }

  const selectedAttributesValidation = validateSelectedAttributesForProduct({
    productAttributes: product.attributes,
    selectedAttributes
  });
  if (!selectedAttributesValidation.valid) {
    return res.status(400).json({ message: selectedAttributesValidation.message });
  }

  const cart = await ensureWritableCart(req.user.id, req.countryContext);
  const selectionKey = selectedAttributesValidation.selectionKey;
  const existing = cart.items.find(
    (item) =>
      getItemProductId(item) === productId &&
      getItemSelectionKey(item) === selectionKey
  );
  if (existing) {
    existing.quantity += qty;
  } else {
    cart.items.push({
      product: productId,
      quantity: qty,
      selectionKey,
      selectedAttributes: selectedAttributesValidation.selectedAttributes
    });
  }
  await cart.save();
  await invalidateUserCache(req.user.id, ['cart']);
  const populated = await populateCart(req.user.id, req.countryContext);
  res.status(201).json(await formatCart(populated));
});

export const updateItem = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  if (!mongoose.isValidObjectId(productId)) {
    return res.status(400).json({ message: 'Invalid product id' });
  }
  const { quantity, selectionKey, selectedAttributes } = req.body;
  const qty = Number(quantity);
  if (Number.isNaN(qty) || qty < 0) {
    return res.status(400).json({ message: 'Quantity must be zero or higher' });
  }

  const cart = await ensureWritableCart(req.user.id, req.countryContext);
  const requestedSelectionKey = resolveRequestedSelectionKey({ selectionKey, selectedAttributes });
  const existing = cart.items.find(
    (item) =>
      getItemProductId(item) === productId &&
      getItemSelectionKey(item) === requestedSelectionKey
  );
  if (!existing) {
    return res.status(404).json({ message: 'Item not found in cart' });
  }

  if (qty === 0) {
    cart.items = cart.items.filter(
      (item) =>
        !(
          getItemProductId(item) === productId &&
          getItemSelectionKey(item) === requestedSelectionKey
        )
    );
  } else {
    existing.quantity = qty;
  }

  await cart.save();
  await invalidateUserCache(req.user.id, ['cart']);
  const populated = await populateCart(req.user.id, req.countryContext);
  res.json(await formatCart(populated));
});

export const removeItem = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  if (!mongoose.isValidObjectId(productId)) {
    return res.status(400).json({ message: 'Invalid product id' });
  }

  const requestedSelectionKey = resolveRequestedSelectionKey({
    selectionKey: req.query?.selectionKey || req.body?.selectionKey,
    selectedAttributes: req.body?.selectedAttributes
  });
  const cart = await ensureWritableCart(req.user.id, req.countryContext);
  const beforeLength = cart.items.length;
  cart.items = cart.items.filter(
    (item) =>
      !(
        getItemProductId(item) === productId &&
        getItemSelectionKey(item) === requestedSelectionKey
      )
  );

  if (cart.items.length === beforeLength) {
    // DELETE is idempotent: a repeated request must report the already-current
    // cart instead of turning a successful first removal into a visible error.
    await invalidateUserCache(req.user.id, ['cart']);
    const populated = await populateCart(req.user.id, req.countryContext);
    return res.json(await formatCart(populated));
  }

  await cart.save();
  await invalidateUserCache(req.user.id, ['cart']);
  const populated = await populateCart(req.user.id, req.countryContext);
  res.json(await formatCart(populated));
});

export const clearCart = asyncHandler(async (req, res) => {
  const cart = await ensureWritableCart(req.user.id, req.countryContext);
  cart.items = [];
  await cart.save();
  await invalidateUserCache(req.user.id, ['cart']);
  res.json(await formatCart(cart));
});
