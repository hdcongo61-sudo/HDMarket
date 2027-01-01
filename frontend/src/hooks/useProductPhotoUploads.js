import {useCallback,useEffect,useRef,useState} from 'react';
import {createProductPhotoQueue} from '../services/productPhotoUpload';
export default function useProductPhotoUploads({sellerId,countryId,sessionToken,items,transfer,concurrency=2,mediaLabel="photo"}){
  const queue=useRef(null),boundScope=useRef(null),latestSession=useRef(null),currentItems=useRef(items);
  currentItems.current=items;latestSession.current=JSON.stringify([sellerId,countryId,sessionToken,transfer,concurrency,mediaLabel]);
  const[statuses,setStatuses]=useState({});
  useEffect(()=>{
    setStatuses({});if(!sellerId||!sessionToken)return;
    const scope=JSON.stringify([sellerId,countryId||'default']),session=latestSession.current;
    if(boundScope.current&&boundScope.current!==scope)return;boundScope.current=scope;
    const service=createProductPhotoQueue({countryId,onChange:setStatuses,readToken:()=>sessionToken,transfer,concurrency,mediaLabel});
    queue.current=service;service.setPhotos(currentItems.current);
    const resume=()=>{if(document.visibilityState==='visible'&&navigator.onLine!==false)service.retry(null,true);};
    window.addEventListener('online',resume);window.addEventListener('focus',resume);document.addEventListener('visibilitychange',resume);
    return()=>{window.removeEventListener('online',resume);window.removeEventListener('focus',resume);document.removeEventListener('visibilitychange',resume);if(latestSession.current===session)service.detach();else service.dispose();if(queue.current===service)queue.current=null;};
  },[sellerId,countryId,sessionToken,transfer,concurrency,mediaLabel]);
  useEffect(()=>{queue.current?.setPhotos(items);},[items]);
  return{statuses,retry:useCallback(keys=>queue.current?.retry(keys),[])};
}
