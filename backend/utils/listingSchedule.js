export const SCHEDULE_MAX_DAYS = 90;
export const scheduleError = (message, code='LISTING_SCHEDULE_INVALID') =>
  Object.assign(new Error(message),{status:400,code});
export function validateListingSchedule(value, { now=new Date(), perishableEndDate=null }={}) {
  if(value==null||value==='')return null;
  if(!(value instanceof Date) && (typeof value!=='string'||!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)))
    throw scheduleError('Indiquez une date et une heure de publication valides.');
  const date=new Date(value);
  if(!Number.isFinite(date.getTime())||date.getTime()<now.getTime()+60000||
    date.getTime()>now.getTime()+SCHEDULE_MAX_DAYS*86400000)
    throw scheduleError('Choisissez une date entre une minute et 90 jours à venir.');
  if(perishableEndDate && date.getTime()>=new Date(perishableEndDate).getTime())
    throw scheduleError('La publication doit précéder la péremption du produit.');
  return date;
}
export function approvalPublicationStatus(product,now=new Date()) {
  return product?.scheduledPublishAt&&!product.scheduledPublishedAt?'scheduled':'approved';
}
export function isScheduledDraft(product) {
  return product?.status==='scheduled'||(product?.status==='disabled'&&product.lastStatusBeforeDisable==='scheduled');
}
export function editListingSchedule(product, value, now=new Date()){
  if(value===undefined)return;
  if(product.status==='approved'||(product.status==='disabled'&&product.lastStatusBeforeDisable==='approved'))
    throw scheduleError('Une annonce déjà publiée ne peut pas être programmée de nouveau.','LISTING_ALREADY_PUBLISHED');
  // Removing an upcoming schedule on an already validated listing requests
  // immediate release through the same guarded worker, not an approval bypass.
  const date=validateListingSchedule(value,{now,perishableEndDate:product.perishableEndDate});
  product.scheduledPublishAt=date||(isScheduledDraft(product)?now:null);
  if(date)product.scheduledPublishedAt=null;
}
