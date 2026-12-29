import React,{useEffect} from 'react';
import {magneticOffset} from '../../utils/microMotion';
import './micro-interactions.css';

// Desktop hover enhancement only. The element and its click hitbox stay
// stationary; its designated decorative content follows the pointer.
export default function MicroInteractionRuntime(){
  useEffect(()=>{
    const query=window.matchMedia?.('(hover: hover) and (pointer: fine)');
    const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let active=null;
    const reset=()=>{if(active){active.style.removeProperty('--hd-mag-x');active.style.removeProperty('--hd-mag-y');active=null;}};
    const move=e=>{
      if(!query?.matches||reduced?.matches||e.pointerType==='touch'){reset();return;}
      const target=e.target?.closest?.('[data-hd-magnetic]');
      if(!target||target.disabled||target.getAttribute('aria-busy')==='true'){reset();return;}
      if(target!==active){reset();active=target;}
      const {x,y}=magneticOffset(target.getBoundingClientRect(),{x:e.clientX,y:e.clientY});
      target.style.setProperty('--hd-mag-x',`${x}px`);target.style.setProperty('--hd-mag-y',`${y}px`);
    };
    const out=e=>{if(active&&!active.contains(e.relatedTarget))reset();};
    document.addEventListener('pointermove',move,{passive:true});
    document.addEventListener('pointerout',out,{passive:true});
    document.addEventListener('pointercancel',reset);
    window.addEventListener('blur',reset);
    reduced?.addEventListener?.('change',reset);query?.addEventListener?.('change',reset);
    return()=>{reset();document.removeEventListener('pointermove',move);document.removeEventListener('pointerout',out);document.removeEventListener('pointercancel',reset);window.removeEventListener('blur',reset);reduced?.removeEventListener?.('change',reset);query?.removeEventListener?.('change',reset);};
  },[]);
  return null;
}
