// Compatibility for older clients. The business queue is now authoritative;
// notification reads/dismissals cannot complete a validation.
import asyncHandler from 'express-async-handler';
import { getWorkQueueContext, summarizeWorkQueues, listWorkQueue, normalizeWorkQueuePage } from '../services/adminWorkQueueService.js';

const ensureAdminAccess = (req) => {
  if (!['admin','manager','founder'].includes(req.user?.role)) {
    throw Object.assign(new Error('Accès refusé.'),{status:403});
  }
};
const ensureFounderAccess = (req) => {
  if(req.user?.role!=='founder')throw Object.assign(new Error('Accès refusé.'),{status:403});
};
const summary = async(req,res)=>{
  const {scope,sources,now}=await getWorkQueueContext(req);
  res.set('Cache-Control','private, no-store');
  res.json(await summarizeWorkQueues(sources,scope,now));
};
export const getAdminTaskSummary=asyncHandler(async(req,res)=>{ensureAdminAccess(req);return summary(req,res);});
export const getFounderTaskSummary=asyncHandler(async(req,res)=>{ensureFounderAccess(req);return summary(req,res);});

const group = {
  products:'productValidation', payments:'productValidation', pawapay:'productValidation', users:'shopConversion',
  boosts:'boostApproval', deliveryRequests:'deliveryOps', deliveryGuys:'deliveryOps',
  parcelRequests:'deliveryOps', buyForMe:'deliveryOps', complaints:'disputes', disputes:'disputes',
  orders:'other', refunds:'refunds', globalNotifications:'sponsoredAds', sellerPayouts:'other',
  videos:'other', imageEdits:'other'
};

export const listRoleValidationTasks=asyncHandler(async(req,res)=>{
  ensureAdminAccess(req);
  if(req.query.role==='founder')ensureFounderAccess(req);
  const {scope,sources}=await getWorkQueueContext(req);
  const query=normalizeWorkQueuePage({page:req.query.page,limit:Math.min(50,Number(req.query.limit)||20)});
  // Task records are always pending. History lives in the actual business modules.
  const status=String(req.query.status||'PENDING').toUpperCase();
  if(status!=='PENDING')return res.json({items:[],pagination:{page:query.page,limit:query.limit,total:0,pages:1}});
  const kind=String(req.query.validationType||'');
  const picked=kind?sources.filter(source=>group[source.queue]===kind):sources;
  const result=await listWorkQueue(picked,scope,query);
  res.set('Cache-Control','private, no-store');
  return res.json({...result,items:result.items.map(item=>({...item,validationType:group[item.queue],actionStatus:'PENDING',actionType:'REVIEW'}))});
});

export const markRoleValidationTaskDone=asyncHandler(async(req,res)=>{
  ensureAdminAccess(req);
  return res.status(409).json({
    code:'WORK_QUEUE_BUSINESS_ACTION_REQUIRED',
    message:'Ouvrez le dossier concerné pour le traiter. Lire ou masquer une alerte ne termine pas une validation.'
  });
});
