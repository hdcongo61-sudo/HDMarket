import { CubeIcon, CurrencyDollarIcon, UsersIcon, SparklesIcon, TruckIcon, ShoppingBagIcon, ExclamationCircleIcon, ClipboardDocumentListIcon, MegaphoneIcon, WalletIcon, FilmIcon, DocumentTextIcon, ShieldExclamationIcon, ArrowUturnLeftIcon, ChatBubbleLeftRightIcon } from '@heroicons/react/24/outline';
import { hasAnyPermission } from './permissions';
export const ADMIN_WORK_QUEUE_EVENT='hdmarket:admin-counts-refresh';
export const ADMIN_QUEUE_TYPES=Object.freeze([
  {key:'products',label:'Annonces',icon:CubeIcon,route:'/admin/products?status=pending'},
  {key:'payments',label:'Paiements à vérifier',icon:CurrencyDollarIcon,route:'/admin/payment-verification?status=waiting'},
  {key:'pawapay',label:'Finalisations PawaPay',icon:CurrencyDollarIcon,route:'/admin/pawapay?queue=failed'},
  {key:'users',label:'Comptes à examiner',icon:UsersIcon,route:'/admin/users?status=reactivation_pending'},
  {key:'boosts',label:'Demandes de boost',icon:SparklesIcon,route:'/admin/boost-management?tab=requests&status=PENDING'},
  {key:'deliveryRequests',label:'Demandes livraison',icon:TruckIcon,route:'/admin/delivery-requests'},
  {key:'deliveryGuys',label:'Livreurs',icon:TruckIcon,route:'/admin/delivery-guys?tab=applications'},
  {key:'parcelRequests',label:'Courses colis',icon:TruckIcon,route:'/admin/parcel-requests?status=PENDING'},
  {key:'buyForMe',label:'Acheter pour moi',icon:ShoppingBagIcon,route:'/admin/buy-for-me'},
  {key:'complaints',label:'Réclamations',icon:ExclamationCircleIcon,route:'/admin/dashboard?tab=complaints'},
  {key:'disputes',label:'Litiges',icon:ShieldExclamationIcon,route:'/admin/complaints'},
  {key:'orders',label:'Commandes',icon:ClipboardDocumentListIcon,route:'/admin/orders'},
  {key:'globalNotifications',label:'Notifications globales',icon:MegaphoneIcon,route:'/admin/global-notifications'},
  {key:'sellerPayouts',label:'Versements vendeurs',icon:WalletIcon,route:'/admin/seller-payouts?status=attention'},
  {key:'refunds',label:'Remboursements',icon:ArrowUturnLeftIcon,route:'/admin/orders'},
  {key:'videos',label:'Vidéos produits',icon:FilmIcon,route:'/admin/videos'},
  {key:'quotations',label:'Prix à débattre',icon:DocumentTextIcon,route:'/admin/quotations'},
  {key:'imageEdits',label:'Retouches IA',icon:SparklesIcon,route:'/admin/image-edits'},
  {key:'feedback',label:'Avis & suggestions',icon:ChatBubbleLeftRightIcon,route:'/admin/feedback'}
]);
export const ADMIN_QUEUE_BY_KEY=Object.fromEntries(ADMIN_QUEUE_TYPES.map(item=>[item.key,item]));
const LEGACY_FLAGS=['canManageProducts','canVerifyPayments','canManageBoosts','canManageDelivery','canManageComplaints','canReadFeedback'];
const PERMISSIONS=['view_admin_dashboard','manage_products','manage_users','manage_sellers','verify_payments','manage_orders','manage_delivery','manage_boosts','manage_complaints','manage_settings'];
export const canAccessAdminWorkQueue=user=>Boolean(user&&(['admin','founder','manager'].includes(String(user.role||'').toLowerCase())||LEGACY_FLAGS.some(flag=>user[flag]===true)||hasAnyPermission(user,PERMISSIONS)));
export const isTaskCenterRole=user=>['admin','founder','manager'].includes(String(user?.role||'').toLowerCase());
export const validQueueCount=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null;
export const emptyWorkQueue=()=>({queueCounts:{},pendingTasks:null,pendingTasksByType:{},urgentTasks:null,overdueTasks:null,waitingPayments:null,unreadFeedback:null});
export function normalizeAdminWorkQueue(raw){
  if(!raw||typeof raw!=='object'||!raw.counts||typeof raw.counts!=='object'||Array.isArray(raw.counts))throw new Error('Centre de commande indisponible.');
  const queueCounts=Object.fromEntries(Object.entries(raw.counts).filter(([key])=>Object.hasOwn(ADMIN_QUEUE_BY_KEY,key)).map(([key,value])=>[key,validQueueCount(value)]));
  return {queueCounts,pendingTasks:validQueueCount(raw.pendingTotal),pendingTasksByType:raw.pendingByType&&typeof raw.pendingByType==='object'?raw.pendingByType:{},urgentTasks:validQueueCount(raw.urgentCount),overdueTasks:validQueueCount(raw.overdueCount),waitingPayments:validQueueCount(queueCounts.payments),unreadFeedback:validQueueCount(queueCounts.feedback)};
}
export function queueBadge(counts,...keys){
  const values=keys.filter(key=>Object.hasOwn(counts||{},key)).map(key=>validQueueCount(counts[key]));
  if(!values.length)return undefined;
  return values.some(value=>value===null)?null:values.reduce((sum,value)=>sum+value,0);
}
export const taskCenterQueueLink=key=>`/admin/task-center?queue=${encodeURIComponent(key)}`;
export const queueLabel=key=>ADMIN_QUEUE_BY_KEY[key]?.label||'Action à traiter';
// Server links are restricted to the internal admin surface.
export function safeAdminQueueLink(value){
  if(typeof value!=='string'||!/^\/admin(?:\/|\?|$)/.test(value)||/[\\\r\n]/.test(value))return null;
  try{const url=new URL(value,'https://hdmarket.invalid');return url.origin==='https://hdmarket.invalid'&&/^\/admin(?:\/|$)/.test(url.pathname)?url.pathname+url.search+url.hash:null;}catch{return null;}
}
export function normalizeAdminQueueItems(raw){
  if(!raw||!Array.isArray(raw.items)||!raw.pagination||typeof raw.pagination!=='object')throw new Error('File de traitement indisponible.');
  return {items:raw.items.filter(item=>item&&item.id&&Object.hasOwn(ADMIN_QUEUE_BY_KEY,item.queue)).map(item=>({...item,deepLink:safeAdminQueueLink(item.deepLink)})),pagination:{page:validQueueCount(raw.pagination.page)||1,limit:validQueueCount(raw.pagination.limit)||20,total:validQueueCount(raw.pagination.total),pages:validQueueCount(raw.pagination.pages)}};
}
