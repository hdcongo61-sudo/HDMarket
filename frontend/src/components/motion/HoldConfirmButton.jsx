import React,{useRef,useState,useEffect} from 'react';
import { holdCanConfirm } from '../../utils/microMotion';
import './micro-interactions.css';

const HOLD_MS=750;
export default function HoldConfirmButton({onConfirm,label='Confirmer',destructive=false}) {
  const startRef=useRef(null), timer=useRef(null), committed=useRef(false);
  const [holding,setHolding]=useState(false),[armed,setArmed]=useState(false),[alternative,setAlternative]=useState(false);
  const reset=()=>{clearTimeout(timer.current);timer.current=null;startRef.current=null;setHolding(false);setArmed(false);};
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  useEffect(()=>{
    const visibility=()=>{if(document.hidden)reset();};
    window.addEventListener('blur',reset);document.addEventListener('visibilitychange',visibility);
    return()=>{window.removeEventListener('blur',reset);document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const commit=()=>{if(committed.current)return;committed.current=true;reset();onConfirm?.();};
  const onPointerDown=e=>{
    if(e.button!==0||!e.isPrimary||committed.current)return;
    reset();setAlternative(false);
    startRef.current={id:e.pointerId,x:e.clientX,y:e.clientY,time:performance.now()};
    e.currentTarget.setPointerCapture?.(e.pointerId);setHolding(true);
    timer.current=setTimeout(()=>setArmed(true),HOLD_MS);
  };
  const onPointerMove=e=>{
    const s=startRef.current; if(s?.id!==e.pointerId)return;
    const r=e.currentTarget.getBoundingClientRect();
    if(Math.hypot(e.clientX-s.x,e.clientY-s.y)>24||e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)reset();
  };
  const onPointerUp=e=>{
    const r=e.currentTarget.getBoundingClientRect();
    const ok=holdCanConfirm(startRef.current,{id:e.pointerId,x:e.clientX,y:e.clientY,time:performance.now(),
      inside:e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom},HOLD_MS);
    reset();if(ok)commit();
  };
  return <div className="hd-hold-group">
    <button type="button" data-no-click-spinner="true" data-hd-hold="" className={`hd-hold-button ${destructive?'is-destructive':''}`}
      data-holding={holding || undefined} data-armed={armed || undefined} aria-label={`Maintenir pour ${label.toLocaleLowerCase('fr')}`}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={reset} onLostPointerCapture={reset}
      onContextMenu={e=>e.preventDefault()} onClick={e=>{e.preventDefault();if(e.detail===0&&!committed.current)setAlternative(true);}}>
      <span aria-hidden="true" className="hd-hold-progress" style={{'--hd-hold-ms':`${HOLD_MS}ms`}}/>
      <span className="hd-hold-label">{armed?'Relâcher pour confirmer':holding?'Maintenez…':'Maintenir pour confirmer'}</span>
    </button>
    <button type="button" data-no-click-spinner="true" className="hd-hold-alternative" onClick={()=>alternative?commit():setAlternative(true)}
      aria-label={alternative?label:'Confirmer sans maintien'}>{alternative?label:'Confirmer sans maintien'}</button>
  </div>;
}
