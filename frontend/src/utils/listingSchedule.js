export const MAX_SCHEDULE_DAYS=90;
const pad=value=>String(value).padStart(2,'0');
export function toLocalDateTime(value){
  if(!value)return '';
  const d=new Date(value);
  if(!Number.isFinite(d.getTime()))return '';
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes());
}
export const scheduleFromLocal=value=>{
  if(!value)return '';
  const d=new Date(value);
  return Number.isFinite(d.getTime())?d.toISOString():'';
};
export function tomorrowAtNine(now=new Date()){
  const date=new Date(now);date.setDate(date.getDate()+1);date.setHours(9,0,0,0);
  return date.toISOString();
}
export const isValidSchedule=(value,now=new Date())=>{
  const time=new Date(value).getTime();
  return Number.isFinite(time)&&time>=now.getTime()+60000&&time<=now.getTime()+MAX_SCHEDULE_DAYS*86400000;
};
export function formatScheduledDate(value){
  if(!value)return '';
  const d=new Date(value);
  return Number.isFinite(d.getTime())?d.toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short'}):'';
}
export const canScheduleListing=product=>!product||(!['approved'].includes(product.status)&&!(product.status==='disabled'&&product.lastStatusBeforeDisable==='approved'));
