import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '../../src/index.css';
import ProductForm from '../../src/components/ProductForm';
import SellerProductVideos from '../../src/pages/SellerProductVideos';
import AuthContext from '../../src/context/AuthContext';
import CountryContext from '../../src/context/CountryContext';
import AppSettingsContext from '../../src/context/AppSettingsContext';
import { ToastProvider } from '../../src/context/ToastContext';

const params = new URLSearchParams(window.location.search);
const fixtureToken=`fixture-photo-session-${params.get('seller')||'test-seller'}`;
localStorage.setItem('qm_token',fixtureToken);
const editing = params.has('edit');
const embedded = params.has('embedded');
const existing = {
  _id: 'test-product', title: params.has('newRevision')?'Annonce modifiée ailleurs':'Commode en bois clair', description: 'Une commode avec trois tiroirs et des poignées en laiton.',
  ...(params.has('scheduledEdit')?{status:'scheduled',scheduledPublishAt:new Date(Date.now()+48*60*60*1000).toISOString(),listingFeeSettled:true,listingFeeStatus:'PAID'}:params.has('approvedEdit')?{status:'approved',listingFeeSettled:true}:{}),
  price: 75000, category: 'meubles', condition: 'new', deliveryAvailable: true, pickupAvailable: true,
  images: ['/favicon.svg'], attributes: [{ name: 'Modèle', type: 'select', options: ['Petit modèle'], optionPrices: { 'petit modèle': 45000 }, optionImages: { 'petit modèle': 0 } }]
};
const coverFixture = params.has('cover') ? JSON.parse(sessionStorage.getItem('test-cover-product') || 'null') || {
  ...existing, slug: 'test-product', images: ['/favicon.svg', '/faviconCop.svg'],
  imageDescriptions: ['Vue de face', 'Vue de dos'],
  attributes: [{ name: 'Modèle', type: 'select', options: ['Petit modèle', 'Grand modèle'],
    optionPrices: { 'petit modèle': 45000, 'grand modèle': 90000 },
    optionImages: { 'petit modèle': 0, 'grand modèle': 1 }, optionOutOfStock: { 'petit modèle': true } }]
} : existing;
const settings = {
  defaultCurrency:{code:'XAF',symbol:'FCFA'}, runtime: params.has('unknownFee') ? {} : { commission_rate: 0 }, app: { maxUploadImages: 10 }, featureFlags: {},
  getRuntimeValue: (_key, fallback) => fallback,
  isFeatureEnabled: () => false,
  t: (_key, fallback) => fallback,
  formatPrice: value => `${Number(value).toLocaleString('fr-FR')} FCFA`
};
function Harness() {
  return <BrowserRouter><AuthContext.Provider value={{ user: { _id: params.get('seller') || 'test-seller', id: params.get('seller') || 'test-seller', token:fixtureToken, accountType: 'shop', shopVerified: true, shopName: 'Ma boutique' } }}>
    <CountryContext.Provider value={params.has('country') ? {country:{id:params.get('country')}} : null}><AppSettingsContext.Provider value={settings}><ToastProvider>
      <div className={embedded ? 'hd-my-flow' : undefined} style={embedded ? { height: '100dvh', display: 'flex', flexDirection: 'column' } : { padding: '16px 0' }}>
        <div style={embedded ? { flex: 1, minHeight: 0, overflowY: 'auto' } : undefined}>
          {params.has('videos') ? <SellerProductVideos /> : <ProductForm initialValues={editing ? coverFixture : undefined} productId={editing ? existing._id : undefined}
            embeddedInModal={embedded} hideHeader={embedded} onCancel={() => {}}
            onCreated={() => { window.formSaved = true; }} onUpdated={(product) => {
              if (params.has('cover')) sessionStorage.setItem('test-cover-product', JSON.stringify(product));
              window.formSaved = true;
            }} />}
        </div>
      </div>
    </ToastProvider></AppSettingsContext.Provider></CountryContext.Provider>
  </AuthContext.Provider></BrowserRouter>;
}
createRoot(document.getElementById('root')).render(<Harness />);
