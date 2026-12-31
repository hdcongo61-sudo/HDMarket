import User from '../models/userModel.js';
import { createNotification } from '../utils/notificationService.js';
import { getWorkQueueContext, summarizeWorkQueues } from './adminWorkQueueService.js';

const id=value=>String(value?._id||value||'');
// Run once in the morning in Congo. One reminder per staff member/day, even
// after restarts or multiple instances. No reminder about unread info alone.
export function workQueueReminderDay(now=new Date()){
  return now.getUTCHours()===8 ? now.toISOString().slice(0,10) : null;
}
export function staffReminderCountry(user){
  const assigned=(user.adminCountryIds||[]).map(id).filter(Boolean);
  const selected=id(user.selectedCountryId);
  const home=id(user.countryId);
  if(user.role==='admin'||assigned.length){
    return assigned.includes(selected)?selected:assigned.includes(home)?home:assigned[0]||'';
  }
  return user.role==='founder' ? selected||home : home;
}

export async function runAdminWorkQueueReminderSweep({now=new Date()}={}){
  const day=workQueueReminderDay(now);
  if(!day)return {skipped:true,sent:0,failed:0};
  const cursor=User.find({role:{$in:['admin','manager','founder']},isActive:{$ne:false},isBlocked:{$ne:true},isLocked:{$ne:true}})
    .select('_id role countryId selectedCountryId adminCountryIds permissionMode permissions canVerifyPayments canManageBoosts canManageProducts canManageDelivery canManageComplaints')
    .lean().cursor();
  let sent=0,failed=0;
  for await(const user of cursor){
    const countryId=staffReminderCountry(user);
    if(!countryId)continue;
    try{
      const {sources,scope}=await getWorkQueueContext({user,query:{countryId},headers:{}});
      const summary=await summarizeWorkQueues(sources,scope,now);
      if(!summary.overdueCount)continue;
      const message=summary.overdueCount===1
        ? 'Un dossier reste à traiter depuis plus de 24 h.'
        : summary.overdueCount+' dossiers restent à traiter depuis plus de 24 h.';
      const result=await createNotification({
        userId:user._id,actorId:user._id,allowSelf:true,type:'staff_event',
        audience:user.role==='founder'?'FOUNDER':user.role==='admin'?'ADMIN':'ROLE_GROUP',
        targetRole:[user.role.toUpperCase()],countryId,priority:'HIGH',
        actionRequired:false,actionStatus:'DONE',entityType:'user',entityId:id(user),
        title:'Rappel des validations en attente',message,actionLabel:'Voir les dossiers',
        deepLink:'/admin/task-center',actionLink:'/admin/task-center',
        metadata:{title:'Rappel des validations en attente',message,eventKind:'admin-work-queue-reminder'},
        dedupeKey:'admin-work-queue-reminder-'+id(user)+'-'+day,
        dedupeOnce:true,throwOnError:true
      });
      if(result)sent++;
    }catch{
      // No PII or provider details in logs; next scheduler attempt can retry.
      failed++;
    }
  }
  return {sent,failed,skipped:false};
}
