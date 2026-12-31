import {useContext,useEffect,useMemo} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import api from '../services/api';
import AuthContext from '../context/AuthContext';
import CountryContext from '../context/CountryContext';
import {ADMIN_WORK_QUEUE_EVENT,canAccessAdminWorkQueue,emptyWorkQueue,normalizeAdminWorkQueue,normalizeAdminQueueItems} from '../utils/adminWorkQueue';
export function useAdminQueueScope(enabled=true){
  const{user}=useContext(AuthContext);const context=useContext(CountryContext);const country=context?.country;
  const id=String(user?._id||user?.id||''),countryId=String(country?.id||country?._id||user?.selectedCountryId||'');
  const scope=JSON.stringify([id,countryId,user?.role,user?.permissionMode,(Array.isArray(user?.permissions)?user.permissions:[]).slice().sort(),(Array.isArray(user?.adminCountryIds)?user.adminCountryIds:[]).map(String).sort(),user?.canManageProducts===true,user?.canVerifyPayments===true,user?.canManageBoosts===true,user?.canManageDelivery===true,user?.canManageComplaints===true,user?.canReadFeedback===true]);
  const prefix=useMemo(()=>['admin','work-queue',scope],[scope]);
  const ready=Boolean(enabled&&id&&user?.token&&canAccessAdminWorkQueue(user)&&(!context||countryId));
  return{prefix,scope,countryId,token:user?.token,ready};
}
const registries=new WeakMap();
// A single bounded refresh subscription per market, shared by all surfaces.
function subscribe(client,prefix){
  if(typeof window==='undefined')return()=>{};
  let registry=registries.get(client);if(!registry){registry=new Map();registries.set(client,registry);}
  const key=prefix.join(':');let entry=registry.get(key);
  if(entry){entry.refs++;return()=>release(entry);}
  entry={refs:1,closed:false,timer:null,running:false,queued:false,last:0};
  const visible=()=>document.visibilityState!=='hidden'&&navigator.onLine!==false;
  const schedule=()=>{
    if(entry.closed||!visible())return;
    if(entry.running){entry.queued=true;return;}if(entry.timer)return;
    entry.timer=setTimeout(async()=>{
      entry.timer=null;if(entry.closed||!visible())return;entry.running=true;entry.last=Date.now();
      try{await client.invalidateQueries({queryKey:prefix},{cancelRefetch:false});}
      finally{entry.running=false;if(entry.queued&&!entry.closed){entry.queued=false;schedule();}}
    },Math.max(180,2000-(Date.now()-entry.last)));
  };
  const events=[ADMIN_WORK_QUEUE_EVENT,'hdmarket:notifications-refresh','hdmarket:orders-refresh','paymentStatusChanged','focus','online'];
  for(const event of events)window.addEventListener(event,schedule);
  document.addEventListener('visibilitychange',schedule);const poll=setInterval(schedule,60000);
  entry.cleanup=()=>{entry.closed=true;clearTimeout(entry.timer);clearInterval(poll);for(const event of events)window.removeEventListener(event,schedule);document.removeEventListener('visibilitychange',schedule);registry.delete(key);};
  registry.set(key,entry);return()=>release(entry);
}
function release(entry){if(--entry.refs===0)entry.cleanup();}
const authError=error=>[401,403].includes(Number(error?.response?.status||0));
const configFor=({token,countryId,signal})=>({signal,skipCache:true,skipDedupe:true,silentGlobalError:true,keepOnNavigation:true,matchesAuthSession:value=>Boolean(token)&&value===token,headers:{'x-skip-cache':'1',...(countryId?{'x-country-id':countryId}:{})}});
export default function useAdminCounts(enabled=true){
  const {prefix,ready,countryId,token}=useAdminQueueScope(enabled);const client=useQueryClient();
  useEffect(()=>ready?subscribe(client,prefix):undefined,[client,prefix,ready]);
  const query=useQuery({queryKey:[...prefix,'summary'],enabled:ready,staleTime:20000,gcTime:120000,retry:false,refetchOnWindowFocus:false,meta:{silentGlobalError:true},queryFn:async({signal})=>{
    const{data}=await api.get('/admin/work-queue',{...configFor({token,countryId,signal}),params:countryId?{countryId}:{}});return normalizeAdminWorkQueue(data);
  }});
  const unavailable=authError(query.error);return{counts:ready&&!unavailable&&query.data?query.data:emptyWorkQueue(),loading:ready&&query.isPending,refreshing:ready&&query.isFetching,error:ready&&query.isError?query.error:null,hasData:ready&&!unavailable&&Boolean(query.data),refresh:query.refetch,updatedAt:query.dataUpdatedAt};
}
export function useAdminQueueItems({queue='',page=1,limit=20,enabled=true}={}){
  const{prefix,ready,countryId,token}=useAdminQueueScope(enabled);
  const query=useQuery({queryKey:[...prefix,'items',queue,page,limit],enabled:ready,staleTime:20000,gcTime:120000,retry:false,refetchOnWindowFocus:false,meta:{silentGlobalError:true},queryFn:async({signal})=>{
    const{data}=await api.get('/admin/work-queue/items',{...configFor({token,countryId,signal}),params:{...(countryId?{countryId}:{}),...(queue?{queue}:{}),page,limit}});return normalizeAdminQueueItems(data);
  }});
  return{...query,data:ready&&!authError(query.error)?query.data:undefined};
}
