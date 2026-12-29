import React from 'react';
import { ArrowLeftIcon, ArrowRightIcon, CameraIcon, CheckIcon, CheckCircleIcon, EyeIcon, PaperAirplaneIcon, PencilSquareIcon, ShieldCheckIcon } from '@heroicons/react/24/outline';
import { formatPriceWithStoredSettings } from '../../utils/priceFormatter';
import './product-form.css';

export const PRODUCT_FORM_STEPS = [
  { title: 'Le produit', short: 'Produit', description: 'Les informations essentielles pour vendre.' },
  { title: 'Photos & médias', short: 'Photos', description: 'Une belle couverture, des détails visibles.' },
  { title: 'Options de vente', short: 'Vente', description: 'Activez seulement les options utiles.' },
  { title: 'Prêt à publier ?', short: 'Vérifier', description: 'Vérifiez les informations et le prix final.' }
];

export function ProductFormNavigation({ activeStep, onStep, isEditing, disabled, onPreview, onCancel, draftStatus }) {
  return <header className="pf-header">
    <div className="pf-bar">
      {onCancel && <button type="button" className="no-ui-btn pf-icon-button" aria-label="Fermer le formulaire" disabled={disabled} onClick={onCancel}><ArrowLeftIcon /></button>}
      <div className="pf-bar-title"><h1>{isEditing ? 'Modifier l’annonce' : 'Nouvelle annonce'}</h1>
        <p className={`pf-draft-status ${draftStatus === 'Brouillon enregistré' ? 'is-saved' : ''}`} role="status">
          {draftStatus === 'Brouillon enregistré' && <CheckIcon />}
          {draftStatus || (isEditing ? 'Modifiez uniquement ce qui change' : 'Votre annonce · 4 étapes')}
        </p>
      </div>
      <button type="button" className="no-ui-btn pf-preview-button" onClick={onPreview} disabled={disabled}><EyeIcon /> Aperçu</button>
    </div>
    <nav className="pf-progress" aria-label="Étapes de l’annonce">
      {PRODUCT_FORM_STEPS.map((item, index) => (
        <button type="button" key={item.short} disabled={disabled || index===activeStep} className={`no-ui-btn pf-progress-step ${index===activeStep ? 'is-active' : index<activeStep ? 'is-past' : ''}`}
          aria-label={index===3 ? 'Vérification' : item.short} aria-current={index===activeStep ? 'step' : undefined} onClick={()=>onStep(index)}>
          <span aria-hidden="true" className="pf-progress-line" /><span>{item.short}</span>
        </button>
      ))}
    </nav>
  </header>;
}

export function ProductFormSummary({ form, image, photoCount, requiredFields, fee, isEditing, onStep }) {
  const checklist = [
    { label: 'Titre du produit', done: requiredFields.title, step: 0 },
    { label: 'Description', done: requiredFields.description, step: 0 },
    { label: 'Catégorie', done: requiredFields.category, step: 0 },
    { label: 'Prix de vente', done: requiredFields.price, step: 0 },
    { label: 'Photos', done: photoCount > 0, step: 1, recommended: isEditing }
  ];
  return <aside className="pf-sidebar" aria-label="Résumé de l’annonce">
    <div className="pf-summary-card">
      <p className="pf-eyebrow"><EyeIcon /> VOTRE ANNONCE PREND FORME</p>
      <div className="pf-cover">
        {image ? <img src={image} alt="Photo principale de votre annonce" /> : <div><CameraIcon /><span>Votre produit, en image</span><button type="button" onClick={() => onStep(1)}>Ajouter des photos <ArrowRightIcon /></button></div>}
        {photoCount > 0 && <span className="pf-photo-count">{photoCount} photo{photoCount > 1 ? 's' : ''}</span>}
      </div>
      <div className="pf-preview-copy">
        <span className="pf-condition">{form.condition === 'new' ? 'Neuf' : 'Occasion'}</span>
        <h3>{form.title || 'Le titre de votre produit'}</h3>
        <p className="pf-preview-price">{Number(form.price) > 0 ? formatPriceWithStoredSettings(Number(form.price) * (1 - Number(form.discount || 0) / 100)) : 'Votre prix de vente'}</p>
      </div>
      <div className="pf-checklist"><h3>Les essentiels</h3>
        {checklist.map(item => <button type="button" key={item.label} onClick={() => onStep(item.step)}>
          <span className={`pf-check ${item.done ? 'is-done' : ''}`}>{item.done && <CheckIcon />}</span>
          <span>{item.label}</span>{item.recommended && <small>Conseillé</small>}
        </button>)}
      </div>
      <div className="pf-fee"><span>{isEditing ? 'Frais supplémentaires estimés' : 'Frais de publication estimés'}</span><strong>{fee == null ? "À confirmer" : formatPriceWithStoredSettings(fee)}</strong></div>
    </div>
    <p className="pf-sidebar-note"><ShieldCheckIcon />Vous pourrez tout vérifier avant de confirmer.</p>
  </aside>;
}

export function ProductFormActions({ activeStep, onStep, onContinue, loading, processing, isEditing, submitLabel, onCancel }) {
  const last = activeStep === PRODUCT_FORM_STEPS.length - 1;
  return <footer className="pf-actions">
    <div className="pf-action-status"><CheckCircleIcon /><span>{last ? 'Une dernière vérification' : `Étape ${activeStep + 1} sur ${PRODUCT_FORM_STEPS.length}`}</span></div>
    <div className="pf-action-buttons">
      {activeStep > 0 ? <button type="button" className="no-ui-btn pf-secondary" disabled={loading || processing} onClick={() => onStep(activeStep - 1)}><ArrowLeftIcon /> Retour</button>
        : onCancel && <button type="button" className="no-ui-btn pf-secondary" disabled={loading || processing} onClick={onCancel}>Fermer</button>}
      {last ? <button key="publish" type="submit" disabled={loading || processing} className="no-ui-btn pf-primary">
        {loading ? <span className="pf-spinner" /> : <PaperAirplaneIcon />}
        {loading ? (isEditing ? 'Enregistrement…' : 'Publication…') : processing ? 'Préparation des médias…' : submitLabel || (isEditing ? 'Enregistrer les modifications' : 'Publier mon annonce')}
      </button> : <button key="continue" type="button" disabled={loading || processing} onClick={onContinue} className="no-ui-btn pf-primary">{processing ? 'Préparation des médias…' : 'Continuer'}<ArrowRightIcon /></button>}
    </div>
  </footer>;
}
