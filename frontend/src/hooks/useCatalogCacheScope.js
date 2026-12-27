import { useContext, useEffect, useState } from 'react';
import AuthContext from '../context/AuthContext';
import { useCountry } from '../context/CountryContext';
import storage from '../utils/storage';
import { catalogCacheScope } from '../utils/catalogCacheScope';

export default function useCatalogCacheScope() {
  const { user, loading } = useContext(AuthContext);
  const { country } = useCountry();
  const [storedCountry, setStoredCountry] = useState(undefined);
  useEffect(() => {
    let active = true;
    storage.get('hd_selected_country_id').then(id => {
      if (active) setStoredCountry(id || null);
    }).catch(() => { if (active) setStoredCountry(null); });
    return () => { active = false; };
  }, []);
  // Do not start a request or restore a guest snapshot before the persisted
  // identity is resolved. Country selection may be restored even offline.
  const market = country || (user?.selectedCountryId ? { id: user.selectedCountryId } : storedCountry ? { id: storedCountry } : null);
  if (loading || (!market && storedCountry === undefined)) return null;
  return catalogCacheScope(user, market);
}
