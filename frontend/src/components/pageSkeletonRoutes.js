import { matchPath } from 'react-router-dom';

// Keep literal routes ahead of parameterized siblings (e.g. /orders/checkout).
const layouts = {
  home: '/',
  login: '/login',
  register: '/register',
  reset: '/forgot-password /reset-password',
  video: '/videos',
  clips: '/profile/saved-videos /seller/videos /admin/videos',
  product: '/product/:slug /product-preview/:slug /s/:socialCode',
  editor: '/product/:slug/edit',
  listing: '/seller/products/:id /my/annonce/:id',
  shop: '/shop/:slug',
  stores: '/shop /shops/verified /shops/free-delivery',
  search: '/search /explore /suggestions',
  discover: '/discover /flash-sales',
  catalog: '/products /product /categories/:id /cities /recent /favorites /certified-products /top-deals /top-ranking /top-favorites /top-discounts /top-new /top-used /top-sales',
  cart: '/cart',
  checkout: '/orders/checkout /guest/checkout /quotations/:id/checkout /buy-for-me/new /parcels/new',
  tracking: '/guest/track',
  payment: '/payment/pawapay/return',
  chat: '/orders/messages /seller/assistant/workspace',
  review: '/order/:id/review /orders/:id/review /avis-amelioration',
  detail: '/order/detail/:id /orders/detail/:id /seller/order/detail/:id /seller/orders/detail/:id /seller/quotations/:id /my-quotations/:id /parcels/:id /buy-for-me/:id /delivery/assignment/:id /courier/assignment/:id',
  orders: '/buy-for-me/orders /orders /order /orders/:status /order/:id /seller/order /seller/orders /seller/order/:status /seller/orders/:status /orders/draft /parcels /my-quotations /seller/quotations /sponsorships /delivery/history /courier/history /delivery/parcels /delivery/buy-for-me',
  shopping: '/buy-for-me',
  notifications: '/notifications /seller/global-notifications',
  profile: '/profile /delivery/profile /courier/profile',
  settings: '/settings/preferences /admin/settings /admin/system-settings /admin/features /admin/countries/:id /admin/founder-admin-permissions /seller/assistant /admin/delivery-pricing',
  categories: '/settings/categories /admin/settings/categories',
  delivery: '/delivery /courier /delivery/dashboard /courier/dashboard',
  form: '/shop-conversion-request /delivery/apply /seller/image-edits',
  dashboard: '/admin /admin/dashboard /admin/global /seller /seller/dashboard /seller/growth /seller/more',
  charts: '/stats /stats/* /user-stats /my/stats /seller/analytics /admin/users/:id/stats /admin/reports /admin/founder-intelligence /admin/founder-notifications-intelligence /founder/notifications-intelligence',
  inventory: '/my /seller/products /admin/products /admin/image-edits /admin/product-boosts /seller/boosts',
  finance: '/my/settlements /seller/settlements /admin/payments /admin/pawapay /admin/seller-payouts /admin/payment-verification',
  people: '/admin/users /admin/delivery-guys /admin/payment-verifiers /admin/founder-account-control',
  tasks: '/admin/task-center /admin/founder-tools /admin/boost-management',
  table: '/admin/orders /admin/quotations /admin/delivery-requests /admin/parcel-requests /admin/buy-for-me /admin/complaints /admin/tags /admin/global-notifications /admin/notification-campaigns /admin/onboarding-sequences /admin/social-commerce /admin/feedback /admin/chat-templates /admin/countries /admin/promo-codes /seller/promo-codes /seller/disputes /seller/social-commerce /reclamations /buy-for-me/lists',
  promo: '/plans /avantages /benefits /referrals /r/:code',
  guide: '/guide /help /installer-application /settings/categories/guide /a-propos /about',
  document: '/conditions-utilisation /conditions-vente /confidentialite /mentions-legales /retours-remboursements /cookies /accessibilite'
};

const exact = new Map();
const dynamic = [];
for (const [type, paths] of Object.entries(layouts)) {
  for (const path of paths.split(' ')) {
    if (/[:*]/.test(path)) dynamic.push({ path, type });
    else exact.set(path, type);
  }
}

export function pageSkeletonLayout(pathname, search = '') {
  const key = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (key === '/profile' && new URLSearchParams(search).get('tab') === 'stats') return 'charts';
  return exact.get(key) ?? dynamic.find(({ path }) => matchPath(path, key))?.type ?? 'generic';
}
