// Opt-in user-directory filters. Legacy /admin/users consumers remain unchanged.
import { getRestrictionTypes } from './restrictionCheck.js';
import { buildSearchRegex } from './searchText.js';
const RESTRICTIONS=getRestrictionTypes();
const VALID_ROLES = ['user','admin','manager','founder','delivery_agent'];
const safeInteger = (value,fallback) => { const number=Number(value); return Number.isSafeInteger(number)&&number>0?number:fallback; };
export const normalizeDirectoryPage=(query={})=>({page:Math.min(safeInteger(query.page,1),1_000_000),limit:Math.min(safeInteger(query.limit,15),100)});
export const activeRestrictionFilter=(type,now)=>({
  [`restrictions.${type}.restricted`]:true,
  $and:[{$or:[{[`restrictions.${type}.startDate`]:null},{[`restrictions.${type}.startDate`]:{$lte:now}}]},
    {$or:[{[`restrictions.${type}.endDate`]:null},{[`restrictions.${type}.endDate`]:{$gt:now}}]}]
});
const newSince=now=>new Date(now.getTime()-7*24*60*60*1000);
const requiringReview=pendingUserIds=>({$or:[
  {'reactivationRequest.status':'pending'},{accountType:'shop',shopVerified:{$ne:true}},{accountType:'shop',shopLocationNeedsReview:true},{_id:{$in:pendingUserIds}}
]});
export function buildAdminDirectoryFilter(query,scope,{now=new Date(),pendingUserIds=[],canViewConversions=false}={}){
 const clauses=[scope||{}];
 const search=typeof query.search==='string'?query.search.trim().slice(0,200):'';
 if(search){
   const regex=buildSearchRegex(search);
   if(regex)clauses.push({$or:['name','shopName','slug','city','email','phone'].map(field=>({[field]:regex}))});
   else clauses.push({_id:{$in:[]}});
 }
 if(['person','shop'].includes(query.accountType))clauses.push({accountType:query.accountType});
 if(VALID_ROLES.includes(query.role))clauses.push({role:query.role});
 if(['none','pending','approved','rejected'].includes(query.reactivationStatus))clauses.push({'reactivationRequest.status':query.reactivationStatus});
 if(['true','false'].includes(String(query.betaTester)))clauses.push({betaTester:String(query.betaTester)==='true'});
 if(query.status==='active')clauses.push({isBlocked:{$ne:true},isActive:{$ne:false}});
 if(query.status==='inactive')clauses.push({isActive:false});
 if(query.status==='blocked')clauses.push({isBlocked:true});
 if(query.status==='reactivation_pending')clauses.push({'reactivationRequest.status':'pending'});
 const allRestrictions=RESTRICTIONS.map(type=>activeRestrictionFilter(type,now));
 if(query.restriction==='any_active')clauses.push({$or:allRestrictions});
 if(query.restriction==='none')clauses.push({$nor:allRestrictions});
 if(RESTRICTIONS.includes(query.restriction))clauses.push(activeRestrictionFilter(query.restriction,now));
 if(query.conversion==='pending_conversion')clauses.push({_id:{$in:canViewConversions?pendingUserIds:[]}});
 if(query.review==='attention')clauses.push(requiringReview(canViewConversions?pendingUserIds:[]));
 if(query.recent==='7d')clauses.push({createdAt:{$gte:newSince(now)}});
 return {$and:clauses};
}
export function combineDirectoryRoleTotals(rows=[]){
 const summary={total:0,new7d:0,shops:0,verifiedShops:0,roleBuckets:{}};
 for(const row of rows){const role=VALID_ROLES.includes(row._id)?row._id:'user';
 summary.roleBuckets[role]=(summary.roleBuckets[role]||0)+(row.total||0);
 for(const key of ['total','new7d','shops','verifiedShops'])summary[key]+=row[key]||0;}
 return summary;
}
export function directorySummaryPipeline(scope,now=new Date()){
 return [{$match:scope||{}},{$group:{_id:'$role',total:{$sum:1},
 new7d:{$sum:{$cond:[{$gte:['$createdAt',newSince(now)]},1,0]}},
 shops:{$sum:{$cond:[{$eq:['$accountType','shop']},1,0]}},
 verifiedShops:{$sum:{$cond:[{$and:[{$eq:['$accountType','shop']},{$eq:['$shopVerified',true]}]},1,0]}}
 }}];
}
