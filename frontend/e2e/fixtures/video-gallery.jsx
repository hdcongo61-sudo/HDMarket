import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import '../../src/index.css';
import AuthContext from '../../src/context/AuthContext';
import CartContext from '../../src/context/CartContext';
import CountryContext from '../../src/context/CountryContext';
import AppSettingsContext from '../../src/context/AppSettingsContext';
import { ToastProvider } from '../../src/context/ToastContext';
import ProductVideos from '../../src/pages/ProductVideos';

const query = new URLSearchParams(location.search);
window.history.replaceState(null, '', '/videos' + (query.get('view') ? '?view=grid' : ''));
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AuthContext.Provider value={{ user: null, loading: false }}>
      <CountryContext.Provider value={{ country: { id: 'CG', code: 'CG' }, loading: false }}>
        <CartContext.Provider value={{ cart: { items: [] }, addItem: async () => {} }}>
          <AppSettingsContext.Provider value={{ getRuntimeValue: (_key, fallback) => fallback, t: (_key, fallback) => fallback, formatPrice: value => String(value) + ' FCFA' }}>
            <ToastProvider>
              <Routes><Route path="/videos" element={<ProductVideos />} /><Route path="/" element={<div>Accueil</div>} /></Routes>
            </ToastProvider>
          </AppSettingsContext.Provider>
        </CartContext.Provider>
      </CountryContext.Provider>
    </AuthContext.Provider>
  </BrowserRouter>
);
