import { releaseScheduledListings } from './services/scheduledListingService.js';
import commerceAiRoutes from './routes/commerceAiRoutes.js';
import mongoose from 'mongoose';
import { isChatStaff, supportRoom, isTrustedMediaUrl } from './utils/chatSecurity.js';
import { schemas } from './middlewares/validate.js';
import { isRestricted } from './utils/restrictionCheck.js';
import 'dotenv/config';
import { initErrorTracking } from './utils/errorTracking.js';

import express from 'express';
import morgan from 'morgan';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';

import http from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';

import connectDB from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import productRoutes from './routes/productRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import cartRoutes from './routes/cartRoutes.js';
import userRoutes from './routes/userRoutes.js';
import shopRoutes from './routes/shopRoutes.js';
import searchRoutes from './routes/searchRoutes.js';
import onboardingUserRoutes from './routes/onboardingUserRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import guestOrderRoutes from './routes/guestOrderRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import quotationRoutes from './routes/quotationRoutes.js';
import { expireDueQuotations } from './controllers/quotationController.js';
import conversationRoutes from './routes/conversationRoutes.js';
import supportRoutes from './routes/supportRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import cityRoutes from './routes/cityRoutes.js';
import communeRoutes from './routes/communeRoutes.js';
import currencyRoutes from './routes/currencyRoutes.js';
import userPreferenceRoutes from './routes/userPreferenceRoutes.js';
import deviceRoutes from './routes/deviceRoutes.js';
import marketplacePromoCodeRoutes from './routes/marketplacePromoCodeRoutes.js';
import disputeRoutes from './routes/disputeRoutes.js';
import { blockPrivateUploads } from './utils/privateAttachments.js';
import { downloadPrivateAttachment } from './controllers/privateAttachmentController.js';
import boostRoutes from './routes/boostRoutes.js';
import globalNotificationRoutes from './routes/globalNotificationRoutes.js';
import notificationCampaignRoutes from './routes/notificationCampaignRoutes.js';
import onboardingSequenceRoutes from './routes/onboardingSequenceRoutes.js';
import founderRoutes from './routes/founderRoutes.js';
import courierRoutes from './routes/courierRoutes.js';
import deliveryRoutes from './routes/deliveryRoutes.js';
import flashSaleRoutes from './routes/flashSaleRoutes.js';
import sellerReputationRoutes from './routes/sellerReputationRoutes.js';
import sellerAnalyticsV2Routes from './routes/sellerAnalyticsV2Routes.js';
import productQuestionRoutes from './routes/productQuestionRoutes.js';
import rewardPointsRoutes from './routes/rewardPointsRoutes.js';
import referralRoutes from './routes/referralRoutes.js';
import groupBuyRoutes from './routes/groupBuyRoutes.js';
import parcelRequestRoutes from './routes/parcelRequestRoutes.js';
import courierParcelRoutes from './routes/courierParcelRoutes.js';
import shopAssistantRoutes from './routes/shopAssistantRoutes.js';
import homeRoutes from './routes/homeRoutes.js';
import imageStudioRoutes from './routes/imageStudioRoutes.js';
import deliveryPricingRoutes from './routes/deliveryPricingRoutes.js';
import buyForMeRoutes from './routes/buyForMeRoutes.js';
import featureRoutes from './routes/featureRoutes.js';
import tagRoutes from './routes/tagRoutes.js';
import productVideoRoutes from './routes/productVideoRoutes.js';
import countryRoutes from './routes/countryRoutes.js';
import adminCountryRoutes from './routes/adminCountryRoutes.js';
import socialWebhookRoutes from './routes/socialWebhookRoutes.js';
import socialSellerRoutes from './routes/socialSellerRoutes.js';
import socialAdminRoutes from './routes/socialAdminRoutes.js';
import devSocialRoutes from './routes/devSocialRoutes.js';

import User from './models/userModel.js';
import Conversation from './models/conversationModel.js';
import { resolveConversationAccess } from './services/conversationService.js';
import ChatMessage from './models/chatMessageModel.js';
import { createNotification } from './utils/notificationService.js';
import {
  setChatSocket,
  buildOrderConversationRoom,
  buildOrderUserRoom
} from './sockets/chatSocket.js';
import { registerNotificationSocket, configureSocketRedisAdapter } from './sockets/notificationSocket.js';
import { requestTracker, getDailyRequestStats } from './middlewares/requestTracker.js';
import {
  performanceMetricsMiddleware,
  getPerformanceSnapshot
} from './middlewares/performanceMetrics.js';
import { requestContextMiddleware } from './middlewares/requestContext.js';
import {
  requestTimeoutMiddleware,
  slowRequestLogger,
  requestReliabilityConfig,
  getRequestReliabilityConfig
} from './middlewares/requestReliability.js';
import { globalErrorHandler, notFoundApiHandler } from './middlewares/globalErrorHandler.js';
import { protect, admin } from './middlewares/authMiddleware.js';
import { sendReviewReminders } from './utils/reviewReminder.js';
import { processInstallmentReminders } from './utils/installmentReminder.js';
import { runProductDraftReminderSweep } from './services/productDraftReminderService.js';
import { expireBoostRequests } from './utils/boostService.js';
import { expireStaleSponsorships } from './controllers/orderController.js';
import { startCacheSnapshotScheduler } from './utils/cache.js';
import { ensureDefaultSettingsBootstrap } from './controllers/settingsController.js';
import { initRedis, closeRedis } from './config/redisClient.js';
import { getRuntimeConfig, preloadRuntimeConfigCache } from './services/configService.js';
import { maintenanceModeMiddleware } from './middlewares/maintenanceModeMiddleware.js';
import { reconcilePendingRefunds } from './services/refundService.js';
import { processShoppingTransfers } from './services/buyForMeTransferService.js';
import { blockLegacyShoppingReceipts } from './controllers/buyForMeMediaController.js';
import { reconcilePendingPawaPayCheckouts } from './controllers/pawapayController.js';
import { cleanupStagedProductVideos } from './services/stagedProductVideoService.js';
import { cleanupStagedProductPhotos } from './services/stagedProductPhotoService.js';
import { runAdminWorkQueueReminderSweep, workQueueReminderDay } from './services/adminWorkQueueReminderService.js';
import { cleanupAbandonedShopConversionRequests, reconcilePendingShopConversionRefunds } from './controllers/shopConversionController.js';
import {
  processSellerSettlements,
  reconcilePendingSellerPayouts
} from './services/sellerSettlementService.js';
import { processEscrowAutoReleases } from './services/escrowService.js';
import { initNotificationQueue, closeNotificationQueue } from './queues/notificationQueue.js';
import { initNotificationWorker, closeNotificationWorker } from './workers/notificationWorker.js';
import {
  closeOrderAutomationQueue,
  ensureOrderAutomationSchedules,
  initOrderAutomationQueue
} from './queues/orderAutomationQueue.js';
import { closeOrderAutomationWorker, initOrderAutomationWorker } from './workers/orderAutomationWorker.js';
import {
  closeNotificationCampaignQueue,
  ensureNotificationCampaignSchedules,
  initNotificationCampaignQueue,
  isNotificationCampaignQueueRedisEnabled
} from './queues/notificationCampaignQueue.js';
import {
  closeNotificationCampaignWorker,
  initNotificationCampaignWorker,
  runNotificationCampaignFallbackSweep
} from './workers/notificationCampaignWorker.js';
import {
  closeRealtimeAnalyticsQueue,
  ensureRealtimeAnalyticsSchedules,
  initRealtimeAnalyticsQueue
} from './queues/realtimeAnalyticsQueue.js';
import {
  closeRealtimeAnalyticsWorker,
  initRealtimeAnalyticsWorker
} from './workers/realtimeAnalyticsWorker.js';
import { closeEngagementQueue, ensureEngagementSchedules, initEngagementQueue } from './queues/engagementQueue.js';
import { closeEngagementWorker, initEngagementWorker } from './workers/engagementWorker.js';
import { closeSideEffectQueue, initSideEffectQueue } from './queues/sideEffectQueue.js';
import { closeSideEffectWorker, initSideEffectWorker } from './workers/sideEffectWorker.js';
import { isTokenBlacklisted, wasSessionInvalidated } from './services/sessionSecurityService.js';
import { ensureDefaultCountry } from './services/countryService.js';

connectDB();
initRedis().catch(() => {
  // Redis is optional; cache layer keeps a memory fallback.
});
preloadRuntimeConfigCache().catch(() => {
  // Runtime config service keeps lazy fallback if preload fails.
});
ensureDefaultCountry().catch((error) => {
  console.error('Country bootstrap failed:', error?.message || error);
});
startCacheSnapshotScheduler();
initNotificationQueue().catch(() => {
  // Queue is optional if BullMQ/Redis not configured.
});
initNotificationWorker().catch(() => {
  // Worker fallback is handled inside notification service.
});
initSideEffectQueue().catch(() => {
  // Queue is optional; controllers keep a best-effort fallback if Redis is unavailable.
});
initSideEffectWorker().catch(() => {
  // Optional side-effect worker.
});
const orderAutomationEnabled = String(process.env.ORDER_AUTOMATION_ENABLED || 'true') !== 'false';
const realtimeAnalyticsEnabled = String(process.env.REALTIME_ANALYTICS_ENABLED || 'true') !== 'false';
const notificationCampaignEnabled = String(process.env.NOTIFICATION_CAMPAIGN_ENABLED || 'true') !== 'false';
if (orderAutomationEnabled) {
  initOrderAutomationQueue().catch(() => {
    // Optional automation queue; system continues with manual fallback.
  });
  initOrderAutomationWorker().catch(() => {
    // Optional automation worker.
  });
}
if (notificationCampaignEnabled) {
  initNotificationCampaignQueue().catch(() => {
    // Optional campaign/onboarding queue; falls back to the setInterval sweep below.
  });
  initNotificationCampaignWorker().catch(() => {
    // Optional campaign/onboarding worker.
  });
}
if (realtimeAnalyticsEnabled) {
  initRealtimeAnalyticsQueue().catch(() => {
    // Optional analytics queue.
  });
  initRealtimeAnalyticsWorker().catch(() => {
    // Optional analytics worker.
  });
}

// Engagement notifications (Proposal 8) — smart re-engagement engine
const engagementEnabled = String(process.env.ENGAGEMENT_ENABLED || 'true') !== 'false';
if (engagementEnabled) {
  initEngagementQueue().catch(() => {
    // Optional engagement queue.
  });
  initEngagementWorker().catch(() => {
    // Optional engagement worker.
  });
  ensureEngagementSchedules().catch(() => {
    // Optional engagement schedules.
  });
}

// const logCloudinaryEnv = () => {
//   if (process.env.NODE_ENV === 'production') return;
//   console.log('Cloudinary credentials:', {
//     CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || '(not set)',
//     CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY || '(not set)',
//     CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET ? '********' : '(not set)'
//   });
// };
// logCloudinaryEnv();

initErrorTracking();

const app = express();
app.set('trust proxy', 1);
// ✅ CORS setup (dev + production)
const envOrigins = [
  process.env.CLIENT_URL,
  process.env.CLIENT_URLS
]
  .filter(Boolean)
  .flatMap((value) => value.split(','))
  .map((value) => value.trim())
  .filter(Boolean);

const isProduction = process.env.NODE_ENV === 'production';

const devOrigins = isProduction
  ? []
  : [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:4173',
      'http://127.0.0.1:4173',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost',
      'https://localhost'
    ];

const allowedOrigins = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'https://hdmarket.onrender.com',
  'https://www.hdmarket.store',
  'https://api.pawapay.io',
  'https://api.sandbox.pawapay.io',
  ...devOrigins,
  ...envOrigins
]);

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'x-guest-token',
    'Content-Type',
    'Authorization',
    'Cache-Control',
    'Pragma',
    'Accept',
    'x-skip-cache',
    'x-skip-dedupe',
    'x-request-id',
    'x-correlation-id',
    'x-device-id',
    'x-session-id',
    'x-app-platform',
    'x-platform',
    'x-app-version',
    'x-user-city',
    'x-user-country',
    'x-country-id',
    'x-country-code',
    'x-config-environment',
    'Idempotency-Key',
    'idempotency-key',
    'x-idempotency-key',
    'x-upload-offset'
  ],
  optionsSuccessStatus: 200
};

// Use CORS before all other middleware
app.use(cors(corsOptions));
app.options('*', cors(corsOptions)); // Handle preflight requests

app.use(requestContextMiddleware);
app.use(requestTracker);
app.use(performanceMetricsMiddleware);
app.use(slowRequestLogger);

// Rate limit global (skip long-lived streams + allow higher burst during dev)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 min
  max: async () => {
    const fallback = Number(process.env.RATE_LIMIT_MAX ?? 10000);
    const configured = await getRuntimeConfig('api_rate_limit_max', { fallback });
    const parsed = Number(configured);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(100, parsed);
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, _next, options) => {
    res.status(options.statusCode || 429).json({
      success: false,
      message: 'Trop de requêtes, veuillez réessayer plus tard.',
      code: 'RATE_LIMIT_ERROR',
      requestId: res.locals?.requestId || req.requestId || 'unknown'
    });
  },
  skip: (req) =>
    req.originalUrl?.startsWith('/api/users/notifications/stream') ||
    req.originalUrl?.startsWith('/api/payments/pawapay/callbacks/') ||
    (process.env.NODE_ENV === 'development' && req.ip === '::1')
});
app.use(limiter);

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  compression({
    threshold: 1024,
    filter: (req, res) => {
      if (req.headers['x-no-compression']) return false;
      return compression.filter(req, res);
    }
  })
);
if (process.env.NODE_ENV !== 'production') {
  app.use(morgan('dev'));
}
app.use(
  express.json({
    limit: '2mb',
    verify: (req, _res, buffer) => {
      if (
        req.originalUrl?.startsWith('/api/payments/pawapay/callbacks/') ||
        req.originalUrl?.startsWith('/api/webhooks/social/')
      ) {
        req.rawBody = Buffer.from(buffer);
      }
    }
  })
);
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(requestTimeoutMiddleware);

// Static for local uploads
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
app.use(
  '/uploads',
    blockPrivateUploads,
    blockLegacyShoppingReceipts,
  express.static(path.join(__dirname, 'uploads'), {
    maxAge: '30d',
    immutable: true,
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    }
  })
);

app.get('/', (req, res) => res.json({ ok: true, name: 'HDMarket API' }));
app.get('/api/private-attachments/:kind/:filename', protect, downloadPrivateAttachment);
const releaseRevision = process.env.RENDER_GIT_COMMIT || process.env.GITHUB_SHA || '';
app.get('/api/health', (req, res) => res.set('Cache-Control', 'no-store').json({
  ok: true, timestamp: new Date().toISOString(),
  revision: /^[a-f0-9]{40}$/i.test(releaseRevision) ? releaseRevision : null
}));

app.get('/api/health/details', protect, admin, async (req, res) => {
  const memory = process.memoryUsage();
  const reliability = await getRequestReliabilityConfig();
  res.json({
    ok: true,
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    requestTimeoutMs: reliability?.requestTimeoutMs ?? requestReliabilityConfig.requestTimeoutMs,
    checkoutRequestTimeoutMs:
      reliability?.checkoutRequestTimeoutMs ?? requestReliabilityConfig.checkoutRequestTimeoutMs,
    paymentRequestTimeoutMs:
      reliability?.paymentRequestTimeoutMs ?? requestReliabilityConfig.paymentRequestTimeoutMs,
    uploadRequestTimeoutMs:
      reliability?.uploadRequestTimeoutMs ?? requestReliabilityConfig.uploadRequestTimeoutMs,
    slowRequestThresholdMs:
      reliability?.slowRequestThresholdMs ?? requestReliabilityConfig.slowRequestThresholdMs,
    memory: {
      rss: memory.rss,
      heapTotal: memory.heapTotal,
      heapUsed: memory.heapUsed
    }
  });
});
app.get('/api/health/requests', protect, admin, (req, res) => {
  res.json({
    success: true,
    ...getDailyRequestStats()
  });
});
app.get('/api/health/performance', protect, admin, (req, res) => {
  const windowMinutes = Math.max(5, Number(req.query.windowMinutes || 60));
  res.json({
    success: true,
    windowMinutes,
    ...getPerformanceSnapshot({ windowMinutes })
  });
});

app.use(maintenanceModeMiddleware);

app.use('/api/auth', authRoutes);
app.use('/api/home', homeRoutes);
app.use('/api/image-studio', imageStudioRoutes);
app.use('/api/products', productRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/users', userRoutes);
app.use('/api/shops', shopRoutes);
app.use('/api/shops', shopAssistantRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/commerce-ai', commerceAiRoutes);
app.use('/api/onboarding', onboardingUserRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/guest-orders', guestOrderRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/quotations', quotationRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/cities', cityRoutes);
app.use('/api/communes', communeRoutes);
app.use('/api/currencies', currencyRoutes);
app.use('/api/countries', countryRoutes);
app.use('/api/user', userPreferenceRoutes);
app.use('/api/devices', deviceRoutes);
app.use('/api/marketplace-promo-codes', marketplacePromoCodeRoutes);
app.use('/api/disputes', disputeRoutes);
app.use('/api/boosts', boostRoutes);
app.use('/api/global-notifications', globalNotificationRoutes);
app.use('/api/admin/notification-campaigns', notificationCampaignRoutes);
app.use('/api/admin/onboarding-sequences', onboardingSequenceRoutes);
app.use('/api/founder', founderRoutes);
app.use('/api/courier', courierRoutes);
app.use('/api/delivery', deliveryRoutes);
app.use('/api/flash-sales', flashSaleRoutes);
app.use('/api/seller-reputation', sellerReputationRoutes);
app.use('/api/seller-analytics-v2', sellerAnalyticsV2Routes);
app.use('/api/product-questions', productQuestionRoutes);
app.use('/api/rewards', rewardPointsRoutes);
app.use('/api/referrals', referralRoutes);
app.use('/api/group-buys', groupBuyRoutes);
app.use('/api/parcels', parcelRequestRoutes);
app.use('/api/courier/parcel-jobs', courierParcelRoutes);
app.use('/api/buy-for-me', buyForMeRoutes);
app.use('/api/delivery-pricing', deliveryPricingRoutes);
app.use('/api/features', featureRoutes);
app.use('/api/tags', tagRoutes);
app.use('/api/product-videos', productVideoRoutes);
app.use('/api/admin/countries', adminCountryRoutes);
app.use('/api/webhooks/social', socialWebhookRoutes);
app.use('/api/social-commerce', socialSellerRoutes);
app.use('/api/admin/social-commerce', socialAdminRoutes);
if (process.env.NODE_ENV !== 'production') {
  // Dev-only inbound-message simulator (spec §55) — never mounted in prod.
  app.use('/api/dev/social', devSocialRoutes);
}
app.use('/api/*', notFoundApiHandler);

app.use(globalErrorHandler);

const httpServer = http.createServer(app);
const keepAliveTimeoutMs = Number(process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS || 65_000);
const headersTimeoutMs = Number(process.env.HTTP_HEADERS_TIMEOUT_MS || 66_000);
if (Number.isFinite(keepAliveTimeoutMs) && keepAliveTimeoutMs > 0) {
  httpServer.keepAliveTimeout = Math.round(keepAliveTimeoutMs);
}
if (Number.isFinite(headersTimeoutMs) && headersTimeoutMs > 0) {
  httpServer.headersTimeout = Math.round(headersTimeoutMs);
}
const socketCors = {
  origin: [...allowedOrigins],
  credentials: true
};

const io = new Server(httpServer, { cors: socketCors });

configureSocketRedisAdapter(io).catch(() => {
  // Adapter is optional; single-node socket delivery still works.
});

setChatSocket(io);
registerNotificationSocket(io);

io.use(async (socket, next) => {
  const token =
    socket.handshake.auth?.token || socket.handshake.query?.token || socket.handshake.headers?.authorization?.split(' ')[1];
  if (!token) {
    socket.data.user = {
      id: `guest-${socket.id}`,
      name: 'Visiteur',
      role: 'user'
    };
    return next();
  }
  try {
    if (await isTokenBlacklisted(token)) {
      return next(new Error('Token blacklisted'));
    }
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select(
      'name role isBlocked blockedReason isActive isLocked restrictions sessionsInvalidatedAt'
    );
    if (!user || isRestricted(user, 'canLogin') || user.isBlocked || !user.isActive || user.isLocked || wasSessionInvalidated(user, decoded)) {
      return next(new Error('Not authorized'));
    }
    socket.data.authToken = token;
    socket.data.authIssuedAt = decoded.iat;
    socket.data.user = {
      id: user._id.toString(),
      name: user.name || 'Utilisateur',
      role: user.role
    };
    return next();
  } catch (error) {
    return next(new Error('Token invalid'));
  }
});

io.on('connection', (socket) => {
  if (isChatStaff(socket.data.user)) socket.join('support:staff');
  const socketUserId = socket?.data?.user?.id;
  const socketRole = socket?.data?.user?.role;
  const isGuest = String(socketUserId || '').startsWith('guest-');
  if (!isGuest && socketUserId) {
    socket.join(buildOrderUserRoom(socketUserId));
    socket.join(supportRoom(socketUserId));
  }
  socket.data.orderConversationIds = new Set();
  socket.emit('connected', { user: socket.data.user });

  socket.on('orders:conversation:join', async (payload) => {
    const targetId = typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : '';
    if (!targetId || isGuest || socket.data.orderConversationIds.size >= 20) return;

    try {
      const conversation = await Conversation.findById(targetId).select('buyerId sellerId').lean();
      if (!conversation) return;

      const isAdmin = isChatStaff({ role: socketRole });
      if (!isAdmin) {
        const access = await resolveConversationAccess({ userId: socketUserId, conversation });
        if (!access.canAccess) return;
      }

      const roomName = buildOrderConversationRoom(targetId);
      socket.join(roomName);
      socket.data.orderConversationIds.add(String(targetId));
      socket.emit('orders:conversation:joined', { conversationId: String(targetId) });
    } catch {
      // Ignore join errors to avoid exposing access details.
    }
  });

  socket.on('orders:conversation:leave', (payload) => {
    const targetId = typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : '';
    if (!targetId) return;
    socket.leave(buildOrderConversationRoom(targetId));
    socket.data.orderConversationIds?.delete(String(targetId));
  });

  socket.on('orders:typing', (payload) => {
    const isTyping = payload?.isTyping === true;
    const targetId = typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : '';
    if (!targetId || isGuest) return;
    if (!socket.data.orderConversationIds?.has(targetId)) return;
    socket.to(buildOrderConversationRoom(targetId)).emit('orders:typing', {
      conversationId: targetId,
      userId: String(socketUserId),
      isTyping: Boolean(isTyping),
      at: new Date().toISOString()
    });
  });

  let sendWindow = { started: Date.now(), count: 0 };
  socket.on('sendMessage', async (input = {}) => {
    try {
      if (isGuest) return socket.emit('chat:error', { message: 'Connectez-vous pour envoyer un message.' });
      if (Date.now() - sendWindow.started > 60_000) sendWindow = { started: Date.now(), count: 0 };
      if (++sendWindow.count > 30) return socket.emit('chat:error', { message: 'Trop de messages. Réessayez dans une minute.' });
      const sender = await User.findById(socketUserId).select('name role restrictions isBlocked isActive isLocked');
      if (!sender || isRestricted(sender, 'canLogin') || sender.isBlocked || !sender.isActive || sender.isLocked || isRestricted(sender, 'canMessage')) {
        return socket.emit('chat:error', { message: 'Envoi de messages non autorisé.' });
      }
      const { error, value } = schemas.orderMessage.validate(input, { stripUnknown: true });
      if (error || !value || !(value.text?.trim() || value.encryptedText || value.attachments?.length || value.voiceMessage?.url)) {
        return socket.emit('chat:error', { message: 'Message invalide.' });
      }
      const urls = (value.attachments || []).map(item => item.url);
      if (value.voiceMessage?.url) urls.push(value.voiceMessage.url);
      if (urls.some(url => !isTrustedMediaUrl(url))) return socket.emit('chat:error', { message: 'Pièce jointe invalide.' });
      const staff = isChatStaff(sender);
      const target = staff ? value.recipientId : socketUserId;
      if (typeof target !== 'string' || !mongoose.isValidObjectId(target)) return socket.emit('chat:error', { message: 'Destinataire requis.' });
      const message = await ChatMessage.create({
        user: target, username: sender.name, from: staff ? 'support' : 'user',
        text: value.text, encryptedText: value.encryptedText,
        encryptionKey: value.encryptionData?.key,
        metadata: value.encryptionData ? { iv: value.encryptionData.iv, tag: value.encryptionData.tag, salt: value.encryptionData.salt } : {},
        attachments: value.attachments, voiceMessage: value.voiceMessage
      });
      const payload = { ...message.toObject(), id: String(message._id), userId: target };
      io.to(supportRoom(target)).to('support:staff').emit('message', payload);
    } catch {
      socket.emit('chat:error', { message: 'Impossible d’envoyer le message. Réessayez.' });
    }
  });

  // Revoke existing room subscriptions after account/assistant permissions change.
  let accessCheckRunning = false;
  const accessTimer = isGuest ? null : setInterval(async () => {
    if (accessCheckRunning) return;
    accessCheckRunning = true;
    try {
      const current = await User.findById(socketUserId).select('role isBlocked isActive isLocked restrictions sessionsInvalidatedAt');
      if (!current || isRestricted(current, 'canLogin') || current.isBlocked || !current.isActive || current.isLocked || current.role !== socketRole ||
          wasSessionInvalidated(current, { iat: socket.data.authIssuedAt }) ||
          await isTokenBlacklisted(socket.data.authToken)) return socket.disconnect(true);
      // jwt.verify also closes connections whose access token expired while open.
      jwt.verify(socket.data.authToken, process.env.JWT_SECRET);
      for (const id of socket.data.orderConversationIds || []) {
        const conversation = await Conversation.findById(id).select('buyerId sellerId').lean();
        const allowed = conversation && (isChatStaff(current) || (await resolveConversationAccess({ userId: socketUserId, conversation })).canAccess);
        if (!allowed) {
          socket.leave(buildOrderConversationRoom(id));
          socket.data.orderConversationIds.delete(id);
        }
      }
    } catch { socket.disconnect(true); }
    finally { accessCheckRunning = false; }
  }, 30_000);
  accessTimer?.unref?.();

  socket.on('disconnect', () => {
    if (accessTimer) clearInterval(accessTimer);
    socket.data.orderConversationIds?.clear?.();
  });
});

// If the requested port is taken (stale dev server, another app), fall back to
// the next ports instead of crashing with EADDRINUSE. The startup callback
// stays registered across retries, so schedulers/keep-alive still run once bound.
const basePort = Number(process.env.PORT) || 5010;
const MAX_PORT_ATTEMPTS = 10;
let portAttempts = 0;
let port = basePort;

httpServer.on('error', (error) => {
  if (error?.code === 'EADDRINUSE' && portAttempts < MAX_PORT_ATTEMPTS) {
    portAttempts += 1;
    port = basePort + portAttempts;
    console.warn(`⚠️  Port ${port - 1} already in use — retrying on port ${port}...`);
    setTimeout(() => httpServer.listen(port), 250);
    return;
  }
  throw error;
});

httpServer.listen(port, () => {
  console.log(`Server running on port ${port}`);
  if (port !== basePort) {
    console.warn(
      `⚠️  Port ${basePort} was unavailable — the API is on port ${port}. ` +
        'Update the frontend API base URL (or free the original port) if requests fail.'
    );
  }
  const keepAliveEnabled = String(process.env.RENDER_KEEP_ALIVE_ENABLED || 'false') === 'true';
  const keepAliveIntervalMs = Number(process.env.RENDER_KEEP_ALIVE_INTERVAL_MS || 10 * 60 * 1000);
  const keepAliveBaseUrl = String(
    process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || ''
  ).replace(/\/$/, '');
  if (
    keepAliveEnabled &&
    keepAliveBaseUrl &&
    Number.isFinite(keepAliveIntervalMs) &&
    keepAliveIntervalMs >= 60_000 &&
    typeof fetch === 'function'
  ) {
    const pingUrl = `${keepAliveBaseUrl}/api/health`;
    const runKeepAlivePing = () => {
      fetch(pingUrl, { method: 'GET', headers: { 'x-hdmarket-probe': '1' } }).catch(() => {
        // noop: keep-alive is best-effort.
      });
    };
    setTimeout(runKeepAlivePing, 15_000);
    setInterval(runKeepAlivePing, Math.round(keepAliveIntervalMs));
  }
  ensureDefaultSettingsBootstrap().catch((error) => {
    console.error('Settings bootstrap failed:', error);
  });
  let quotationExpirationRunning = false;
  const runQuotationExpiration = async () => {
    if (quotationExpirationRunning) return;
    quotationExpirationRunning = true;
    try {
      await expireDueQuotations();
    } catch (error) {
      console.error('[quotations] expiration sweep failed:', error?.message || error);
    } finally {
      quotationExpirationRunning = false;
    }
  };
  setTimeout(runQuotationExpiration, 25_000);
  setInterval(runQuotationExpiration, 60_000);
  const schedulerNotificationsEnabled = process.env.SCHEDULER_NOTIFICATIONS_ENABLED === 'true';

  const runRefundReconciliation = async () => {
    const results = await Promise.allSettled([
      reconcilePendingRefunds(),
      processShoppingTransfers(),
      reconcilePendingShopConversionRefunds()
    ]);
    results.forEach((result, index) => {
      if (result.status === 'rejected') console.error(index ? '[shopping-transfers] reconciliation failed' : '[pawapay-refunds] reconciliation failed', result.reason?.code || 'RETRY_REQUIRED');
    });
  };
  setTimeout(runRefundReconciliation, 30_000);
  setInterval(runRefundReconciliation, 5 * 60 * 1000);

  let checkoutReconciliationRunning = false;
  const runPawaPayCheckoutReconciliation = async () => {
    if (checkoutReconciliationRunning) return;
    checkoutReconciliationRunning = true;
    try {
      await reconcilePendingPawaPayCheckouts();
    } catch (error) {
      console.error('[pawapay-checkouts] reconciliation failed:', error?.message || error);
    } finally {
      checkoutReconciliationRunning = false;
    }
  };
  setTimeout(runPawaPayCheckoutReconciliation, 40_000);
  setInterval(runPawaPayCheckoutReconciliation, 2 * 60 * 1000);

  let shopConversionCleanupRunning = false;
  const runShopConversionCleanup = async () => {
    if (shopConversionCleanupRunning) return;
    shopConversionCleanupRunning = true;
    try {
      await cleanupAbandonedShopConversionRequests();
    } catch (error) {
      console.error('[shop-conversion] abandoned document cleanup failed:', error?.message || error);
    } finally {
      shopConversionCleanupRunning = false;
    }
  };
  setTimeout(runShopConversionCleanup, 60_000);
  setInterval(runShopConversionCleanup, 60 * 60 * 1000);

  let stagedPhotoCleanupRunning=false;
  const runStagedPhotoCleanup=async()=>{if(stagedPhotoCleanupRunning)return;stagedPhotoCleanupRunning=true;try{await cleanupStagedProductPhotos();}catch(error){console.error('[staged-photos] cleanup failed:',error?.message);}finally{stagedPhotoCleanupRunning=false;}};
  setTimeout(runStagedPhotoCleanup,75000);
  setInterval(runStagedPhotoCleanup,3600000);
  let stagedVideoCleanupRunning = false;
  const runStagedVideoCleanup = async () => {
    if (stagedVideoCleanupRunning) return;
    stagedVideoCleanupRunning = true;
    try { await cleanupStagedProductVideos(); }
    catch (error) { console.error('[staged-videos] cleanup failed:', error?.message); }
    finally { stagedVideoCleanupRunning = false; }
  };
  setTimeout(runStagedVideoCleanup, 90000);
  setInterval(runStagedVideoCleanup, 3600000);
  // Morning admin digest: bounded to one per user/day by a durable
  // notification dedupe key. Reuse existing services; no new worker/service.
  let lastAdminQueueReminderDay = '';
  let adminQueueReminderRunning = false;
  const runAdminQueueReminder = async () => {
    const now = new Date(), day = workQueueReminderDay(now);
    if (!day || day === lastAdminQueueReminderDay || adminQueueReminderRunning) return;
    adminQueueReminderRunning = true;
    try {
      const result = await runAdminWorkQueueReminderSweep({ now });
      if (!result.failed) lastAdminQueueReminderDay = day;
    } catch {
      console.error('[admin-work-queue] reminder sweep failed');
    } finally {
      adminQueueReminderRunning = false;
    }
  };
  setTimeout(runAdminQueueReminder, 10 * 60 * 1000);
  setInterval(runAdminQueueReminder, 15 * 60 * 1000);
  let listingReleaseRunning=false;
  const releaseListingPass=async()=>{
    if(listingReleaseRunning)return;
    listingReleaseRunning=true;
    try{await releaseScheduledListings();}catch{console.error('[scheduled-listings] publication sweep failed');}
    finally{listingReleaseRunning=false;}
  };
  setTimeout(releaseListingPass,60000);
  setInterval(releaseListingPass,60000);
  let escrowReleaseRunning = false;
  const runEscrowReleasePass = async () => {
    if (escrowReleaseRunning) return;
    escrowReleaseRunning = true;
    try {
      await processEscrowAutoReleases();
    } catch (error) {
      console.error('[escrow] automatic release failed:', error?.message || error);
    } finally {
      escrowReleaseRunning = false;
    }
  };
  setTimeout(runEscrowReleasePass, 20_000);
  setInterval(runEscrowReleasePass, 60_000);

  let settlementPassRunning = false;
  const runSellerSettlementPass = async () => {
    if (settlementPassRunning) return;
    settlementPassRunning = true;
    try {
      await processSellerSettlements();
      await reconcilePendingSellerPayouts();
    } catch (error) {
      console.error('[seller-settlements] processing failed:', error?.message || error);
    } finally {
      settlementPassRunning = false;
    }
  };
  setTimeout(runSellerSettlementPass, 45_000);
  setInterval(runSellerSettlementPass, 5 * 60 * 1000);

  const notifyBackoffice = async ({ title, message, metadata = {} }) => {
    if (!schedulerNotificationsEnabled) return;
    try {
      const recipients = await User.find({ role: { $in: ['admin', 'manager'] } })
        .select('_id')
        .lean();
      if (!recipients.length) return;

      await Promise.all(
        recipients.map((recipient) =>
          createNotification({
            userId: recipient._id,
            actorId: recipient._id,
            type: 'admin_broadcast',
            metadata: {
              title,
              message,
              source: 'scheduler',
              ...metadata
            },
            allowSelf: true
          })
        )
      );
    } catch (error) {
      console.error('Failed to send scheduler notification', error);
    }
  };
  
  if (orderAutomationEnabled) {
    ensureOrderAutomationSchedules()
      .then(() => {
        console.log('[order-automation] recurring schedules registered');
      })
      .catch((error) => {
        console.error('[order-automation] failed to register schedules:', error?.message || error);
      });
  }
  if (realtimeAnalyticsEnabled) {
    ensureRealtimeAnalyticsSchedules()
      .then(() => {
        console.log('[realtime-analytics] recurring schedules registered');
      })
      .catch((error) => {
        console.error('[realtime-analytics] failed to register schedules:', error?.message || error);
      });
  }
  if (notificationCampaignEnabled) {
    if (isNotificationCampaignQueueRedisEnabled()) {
      ensureNotificationCampaignSchedules()
        .then(() => {
          console.log('[notification-campaign] recurring schedules registered');
        })
        .catch((error) => {
          console.error('[notification-campaign] failed to register schedules:', error?.message || error);
        });
    } else {
      // No Redis configured — same graceful-degradation pattern as the
      // review-reminder fallback below: poll on a plain setInterval instead
      // of relying on BullMQ's repeatable jobs.
      const NOTIFICATION_CAMPAIGN_SWEEP_INTERVAL = 5 * 60 * 1000; // 5 minutes
      const runNotificationCampaignSweep = async () => {
        try {
          await runNotificationCampaignFallbackSweep();
        } catch (error) {
          console.error('[notification-campaign] fallback sweep failed:', error?.message || error);
        }
      };
      setTimeout(runNotificationCampaignSweep, 30 * 1000);
      setInterval(runNotificationCampaignSweep, NOTIFICATION_CAMPAIGN_SWEEP_INTERVAL);
      console.log('[notification-campaign] Redis not configured — using setInterval fallback sweep (every 5 min)');
    }
  }

  // Schedule review reminder checks every hour (legacy scheduler fallback)
  // Check for delivered orders that are 1+ hour old and send review reminders
  const REVIEW_REMINDER_INTERVAL = 60 * 60 * 1000; // 1 hour
  const INSTALLMENT_REMINDER_INTERVAL = 60 * 60 * 1000; // 1 hour
  const BOOST_EXPIRATION_INTERVAL = 60 * 60 * 1000; // 1 hour
  
  const runReviewReminders = async () => {
    try {
      const result = await sendReviewReminders();
      if (result.sent > 0) {
        await notifyBackoffice({
          title: 'Review reminders exécutés',
          message: `Rappels avis envoyés: ${result.sent}. Commandes traitées: ${result.processed}.`,
          metadata: {
            scheduler: 'review_reminder',
            sent: result.sent,
            processed: result.processed
          }
        });
      }
    } catch (error) {
      console.error('Error running review reminders:', error);
    }
  };
  
  if (!orderAutomationEnabled) {
    // Run immediately on startup (with a 5 minute delay to let server stabilize)
    setTimeout(runReviewReminders, 5 * 60 * 1000);
    // Then run every hour
    setInterval(runReviewReminders, REVIEW_REMINDER_INTERVAL);

    notifyBackoffice({
      title: 'Scheduler démarré',
      message: 'Review reminder scheduler started (runs every hour).',
      metadata: {
        scheduler: 'review_reminder',
        intervalMinutes: 60
      }
    });
  }

  const runInstallmentReminders = async () => {
    try {
      const result = await processInstallmentReminders();
      if (
        result.remindersSent > 0 ||
        result.overdueWarningsSent > 0 ||
        result.suspendedProducts > 0
      ) {
        await notifyBackoffice({
          title: 'Installment scheduler exécuté',
          message: `Rappels envoyés: ${result.remindersSent}, retards: ${result.overdueWarningsSent}, produits suspendus: ${result.suspendedProducts}.`,
          metadata: {
            scheduler: 'installment',
            remindersSent: result.remindersSent,
            overdueWarningsSent: result.overdueWarningsSent,
            suspendedProducts: result.suspendedProducts
          }
        });
      }
    } catch (error) {
      console.error('Error running installment scheduler:', error);
    }
  };

  setTimeout(runInstallmentReminders, 7 * 60 * 1000);
  setInterval(runInstallmentReminders, INSTALLMENT_REMINDER_INTERVAL);
  notifyBackoffice({
    title: 'Scheduler démarré',
    message: 'Installment scheduler started (runs every hour).',
    metadata: {
      scheduler: 'installment',
      intervalMinutes: 60
    }
  });

  // Remind sellers who abandoned a half-finished new-product draft for 24h+.
  const PRODUCT_DRAFT_REMINDER_INTERVAL = 60 * 60 * 1000; // 1 hour
  const runProductDraftReminders = async () => {
    try {
      const result = await runProductDraftReminderSweep();
      if (result.reminded > 0) {
        await notifyBackoffice({
          title: 'Rappels brouillon produit exécutés',
          message: `Rappels envoyés: ${result.notificationsSent}. Brouillons relancés: ${result.reminded}. Nettoyés: ${result.clearedStale}.`,
          metadata: {
            scheduler: 'product_draft_reminder',
            ...result
          }
        });
      }
    } catch (error) {
      console.error('Error running product draft reminders:', error);
    }
  };

  setTimeout(runProductDraftReminders, 8 * 60 * 1000);
  setInterval(runProductDraftReminders, PRODUCT_DRAFT_REMINDER_INTERVAL);
  notifyBackoffice({
    title: 'Scheduler démarré',
    message: 'Product draft reminder scheduler started (runs every hour).',
    metadata: {
      scheduler: 'product_draft_reminder',
      intervalMinutes: 60
    }
  });

  const runBoostExpiration = async () => {
    try {
      await expireBoostRequests();
    } catch (error) {
      console.error('Error running boost expiration scheduler:', error);
    }
  };

  setTimeout(runBoostExpiration, 10 * 60 * 1000);
  setInterval(runBoostExpiration, BOOST_EXPIRATION_INTERVAL);

  // Expire "pay for me" sponsorship requests past their TTL and notify requesters.
  const SPONSORSHIP_EXPIRATION_INTERVAL = 15 * 60 * 1000; // 15 minutes
  const runSponsorshipExpiration = async () => {
    try {
      await expireStaleSponsorships();
    } catch (error) {
      console.error('Error running sponsorship expiration scheduler:', error);
    }
  };

  setTimeout(runSponsorshipExpiration, 3 * 60 * 1000);
  setInterval(runSponsorshipExpiration, SPONSORSHIP_EXPIRATION_INTERVAL);
});

const gracefulShutdown = async () => {
  try {
    await closeRealtimeAnalyticsWorker();
    await closeRealtimeAnalyticsQueue();
    await closeOrderAutomationWorker();
    await closeOrderAutomationQueue();
    await closeNotificationCampaignWorker();
    await closeNotificationCampaignQueue();
    await closeEngagementWorker();
    await closeEngagementQueue();
    await closeSideEffectWorker();
    await closeSideEffectQueue();
    await closeNotificationWorker();
    await closeNotificationQueue();
    await closeRedis();
  } catch {
    // noop
  }
};

process.on('SIGINT', () => {
  gracefulShutdown().finally(() => process.exit(0));
});

process.on('SIGTERM', () => {
  gracefulShutdown().finally(() => process.exit(0));
});

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

process.on('uncaughtException', (error) => {
  console.error('[uncaughtException]', error);
});
