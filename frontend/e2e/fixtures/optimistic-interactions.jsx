import React, { useContext, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../src/index.css';
import AuthContext from '../../src/context/AuthContext';
import CountryContext from '../../src/context/CountryContext';
import AppSettingsContext from '../../src/context/AppSettingsContext';
import CartContext, { CartProvider } from '../../src/context/CartContext';
import FavoriteContext, { FavoriteProvider } from '../../src/context/FavoriteContext';
import { ToastProvider } from '../../src/context/ToastContext';
import { AlertDialogProvider } from '../../src/context/AlertDialogContext';
import Cart from '../../src/pages/Cart';
import ProductCard from '../../src/components/ProductCard';
import storage from '../../src/utils/storage.js';

const country = { id: 'cccccccccccccccccccccccc', name: 'République du Congo', code: 'CG', phoneCode: '+242', currency: { code: 'XAF' } };
const providerSettings = { language: 'fr', t: (_key, fallback) => fallback, getRuntimeValue: (_key, value) => value, formatPrice: String, isFeatureEnabled: (_key, { defaultValue }) => defaultValue, runtime: {}, app: {}, cities: [], communes: [] };
const userFor = name => ({ _id: name, id: name, token: 'test-token-' + name, name, countryId: country.id, accountType: 'person' });
const p1 = { _id: '111111111111111111111111', title: 'Produit un', price: 1000, images: [], user: { _id: 'ssssssssssssssssssssssss', name: 'Boutique test' }, attributes: [] };
const p2 = { ...p1, _id: '222222222222222222222222', title: 'Produit deux' };
const quiet = promise => void promise.catch(() => {});
function Screen({ switchUser }) {
  const { favorites, addFavorite, loading: favLoading } = useContext(FavoriteContext);
  const { cart, displayQuantity, loading: cartLoading, addItem, error } = useContext(CartContext);
  return <>
    <button onClick={() => switchUser('accountA')}>Switch A</button>
    <button onClick={() => switchUser('accountB')}>Switch B</button>
    <button onClick={() => quiet(addItem(p1._id, 1))}>Add cart 1</button>
    <button onClick={() => quiet(addItem(p2._id, 1))}>Add cart 2</button>
    <button onClick={() => quiet(addFavorite(p1))}>Add favorite 1</button>
    <button onClick={() => quiet(addFavorite(p2))}>Add favorite 2</button>
    <output data-testid="cart-badge">{displayQuantity}</output>
    <output data-testid="cart-priced-quantity">{cart.totals.quantity}</output>
    <output data-testid="cart-priced-total">{cart.totals.subtotal}</output>
    <output data-testid="busy">{String(cartLoading || favLoading)}</output>
    <output data-testid="cart-error">{error}</output>
    <output data-testid="favorite-ids">{favorites.map(p => p._id).sort().join(',')}</output>
    <div className="grid grid-cols-2"><ProductCard p={p1} /><ProductCard p={p2} /></div>
    <Cart />
  </>;
}
function Fixture() {
  const [user, setUser] = useState(null);
  const switchUser = async name => {
    const next = userFor(name);
    await storage.set('qm_token', next.token);
    setUser(next);
  };
  return <QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>
    <BrowserRouter><AuthContext.Provider value={{ user, loading: false }}>
      <CountryContext.Provider value={{ country, countries: [country], loading:false }}>
        <AppSettingsContext.Provider value={providerSettings}><ToastProvider><AlertDialogProvider><CartProvider><FavoriteProvider>
          <Screen switchUser={switchUser} />
        </FavoriteProvider></CartProvider></AlertDialogProvider></ToastProvider></AppSettingsContext.Provider>
      </CountryContext.Provider>
    </AuthContext.Provider></BrowserRouter>
  </QueryClientProvider>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><Fixture /></React.StrictMode>);
