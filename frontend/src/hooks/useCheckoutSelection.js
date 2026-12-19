import { useContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import CartContext from '../context/CartContext';
import AuthContext from '../context/AuthContext';
import { useCountry } from '../context/CountryContext';
import api from '../services/api';
import { finishBuyNow, readBuyNow } from '../utils/buyNow';

const empty = { items: [], totals: {} };

export default function useCheckoutSelection(tracking = false) {
  const normal = useContext(CartContext);
  const { user } = useContext(AuthContext);
  const { country } = useCountry();
  const { search } = useLocation();
  const id = tracking ? null : new URLSearchParams(search).get('buy');
  const partial = Boolean(id?.startsWith('buy-cart-lines-'));
  const userId = user?._id || user?.id;
  const countryId = country?.id || country?._id;
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState(null);
  const scope = JSON.stringify([id, userId, countryId, retry]);

  useEffect(() => {
    if (id === null || !countryId) return;
    const controller = new AbortController();
    const preview = async () => {
      try {
        const items = readBuyNow(id, userId, countryId);
        const { data } = await api.post('/cart/preview', { items }, { signal: controller.signal });
        if (data?.rejected?.length || data?.items?.length !== items.length) {
          throw new Error('Un produit ou une option n’est plus disponible.');
        }
        if (!controller.signal.aborted) setResult({ scope, cart: data, items });
      } catch (error) {
        if (!controller.signal.aborted) setResult({
          scope, error: error.response?.data?.message || error.message || 'Sélection indisponible.'
        });
      }
    };
    preview();
    return () => controller.abort();
  }, [id, userId, countryId, scope]);

  if (id === null) return normal;
  // A missing or rejected direct selection must never fall back to the saved cart.
  const current = result?.scope === scope ? result : null;
  return {
    direct: true, partial, buyId: id, directItems: current?.items,
    cart: current?.cart || empty, loading: !current, error: current?.error,
    refresh: () => setRetry(n => n + 1),
    clearCart: () => { finishBuyNow(id); if (partial) return normal.refresh(); }
  };
}
