import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../src/index.css';
import {AlertDialogProvider,useAppAlertDialog} from '../../src/context/AlertDialogContext';
import MicroInteractionRuntime from '../../src/components/motion/MicroInteractionRuntime';
import {ProductFormActions,ProductFormNavigation} from '../../src/components/product-form/ProductFormLayout';
function Fixture(){
  const {confirm}=useAppAlertDialog();
  const [count,setCount]=useState(0),[step,setStep]=useState(0),[busy,setBusy]=useState(false),[percent,setPercent]=useState(0);
  return <div style={{width:360,padding:10}}>
    <MicroInteractionRuntime />
    <button type="button" onClick={async()=>{if(await confirm('Suppression de démonstration',{holdToConfirm:true,tone:'destructive',confirmText:'Supprimer définitivement'}))setCount(c=>c+1)}}>Ouvrir confirmation</button>
    <p data-count="">{count}</p>
    <ProductFormNavigation activeStep={step} onStep={setStep} onPreview={()=>{}} disabled={busy}/>
    <form onSubmit={e=>{e.preventDefault();setBusy(true);setPercent(0)}}>
      <ProductFormActions activeStep={step} onStep={setStep} onContinue={()=>setStep(s=>s+1)} loading={busy} uploadProgress={percent} />
    </form>
    <button type="button" onClick={()=>setPercent(38)}>Simuler 38 %</button>
    <button type="button" onClick={()=>setPercent(100)}>Simuler 100 %</button>
    <button type="button" onClick={()=>setBusy(false)}>Réponse serveur</button>
  </div>;
}
createRoot(document.getElementById('root')).render(<AlertDialogProvider><Fixture /></AlertDialogProvider>);
