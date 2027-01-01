import api from './api';
export const createPhotoKey=()=>{const bytes=new Uint8Array(16);globalThis.crypto.getRandomValues(bytes);return Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');};
export const validPhotoKey=key=>/^[a-f0-9]{32}$/.test(String(key||''));
export const withPhotoKey=item=>({...item,uploadKey:validPhotoKey(item?.uploadKey)?item.uploadKey:createPhotoKey()});
const retryable=error=>{const status=Number(error?.response?.status||0);return !status||status>=500||error?.response?.data?.code==='PHOTO_STAGE_BUSY'||error?.response?.data?.code==='VIDEO_STAGE_BUSY';};
export async function transferProductPhoto({key,file,countryId,token,signal,progress},client=api){
  const url=`/products/media/stage/${key}`;
  const config={signal,skipCache:true,skipDedupe:true,silentGlobalError:true,keepOnNavigation:true,matchesAuthSession:value=>Boolean(token)&&value===token,headers:{'x-skip-cache':'1',...(countryId?{'x-country-id':String(countryId)}:{})}};
  const ready=response=>response?.data?.key===key&&response.data.state==='ready';
  try{if(ready(await client.get(url,config)))return;}catch(error){if(Number(error?.response?.status)!==404)throw error;}
  const data=new FormData();data.append('photo',file);
  const result=await client.post(url,data,{...config,headers:{...config.headers,'Content-Type':'multipart/form-data','Idempotency-Key':`photo-${key}`},onUploadProgress:event=>{if(event.total)progress(Math.round(event.loaded*100/event.total));}});
  if(!ready(result))throw new Error('Le serveur n’a pas confirmé l’envoi de la photo.');
}
// All jobs belong to the captured authenticated seller/market. The durable
// key is stored with its File in the draft before transfer. On return, check
// receipts before sending missing bytes.
export function createProductPhotoQueue({countryId,onChange,transfer=transferProductPhoto,readToken=()=>null,concurrency=2,mediaLabel='photo',online=()=>globalThis.navigator?.onLine!==false,schedule=setTimeout,cancelTimer=clearTimeout}){
  const jobs=new Map();let active=0,disposed=false;
  const tokenPromise=Promise.resolve().then(readToken);
  const notify=()=>{if(!disposed)onChange(Object.fromEntries(Array.from(jobs,([key,job])=>[key,{state:job.state,progress:job.progress,message:job.message||''}])));};
  const pump=()=>{
    if(disposed||!online())return;
    for(const job of jobs.values()){
      if(active>=concurrency)break;if(job.state!=='queued')continue;
      job.state='uploading';job.progress=0;job.controller=new AbortController();active++;notify();
      void(async()=>{
        try{
          const token=await tokenPromise;
          if(!token)throw Object.assign(new Error('Session indisponible.'),{response:{status:401,data:{message:`Reconnectez-vous pour envoyer votre ${mediaLabel}.`}}});
          if(disposed||jobs.get(job.key)!==job||job.controller.signal.aborted)return;
          await transfer({key:job.key,file:job.file,muted:job.muted,countryId,token,signal:job.controller.signal,progress:value=>{
            if(disposed||jobs.get(job.key)!==job)return;job.progress=Math.max(0,Math.min(100,value));notify();
          }});
          if(disposed||jobs.get(job.key)!==job)return;job.state='ready';job.progress=100;job.message='';
        }catch(error){
          if(disposed||jobs.get(job.key)!==job)return;
          job.state='error';job.retryable=retryable(error);job.message=error?.response?.data?.message||`Connexion interrompue. Réessayez cette ${mediaLabel}.`;
          if(job.retryable&&job.attempts<2&&online()){
            job.state='waiting';job.attempts++;job.timer=schedule(()=>{
              if(disposed||jobs.get(job.key)!==job||job.state!=='waiting')return;job.state='queued';notify();pump();
            },job.attempts*2500);
          }
        }finally{active--;notify();pump();}
      })();
    }
  };
  const retry=(keys,onlyTransient=false)=>{
    for(const job of jobs.values()){
      if(keys&&!keys.includes(job.key))continue;if(job.state==='uploading')continue;
      if(onlyTransient&&(job.state==='ready'||(job.state==='error'&&!job.retryable)))continue;
      cancelTimer(job.timer);job.state='queued';job.progress=0;job.attempts=0;job.message='';
    }notify();pump();
  };
  return {
    setPhotos(items){
      const wanted=new Set(items.map(item=>item.uploadKey));
      for(const[key,job]of jobs)if(!wanted.has(key)){jobs.delete(key);cancelTimer(job.timer);job.controller?.abort();}
      for(const item of items){if(!validPhotoKey(item.uploadKey)||!(item.file instanceof Blob)||jobs.has(item.uploadKey))continue;jobs.set(item.uploadKey,{key:item.uploadKey,file:item.file,muted:item.muted,state:'queued',progress:0,attempts:0});}notify();pump();
    },
    retry,
    // Let already started requests finish on in-app navigation, but don't
    // start further queued jobs without a live form.
    detach(){disposed=true;for(const job of jobs.values())cancelTimer(job.timer);jobs.clear();},
    dispose(){disposed=true;for(const job of jobs.values()){cancelTimer(job.timer);job.controller?.abort();}jobs.clear();}
  };
}
