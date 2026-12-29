import React, { useContext } from 'react';
import AuthContext from './AuthContext';
import CountryContext from './CountryContext';
import { NotificationContext, useNotificationStore } from '../hooks/useUserNotifications';

export default function NotificationProvider({ children }) {
  const { user, loading: authLoading } = useContext(AuthContext);
  const { country, loading: countryLoading } = useContext(CountryContext) || {};
  const id = user?._id || user?.id;
  const countryId = String(country?._id || country?.id || user?.selectedCountryId || user?.countryId?._id || user?.countryId || '');
  const countryCode = String(country?.code || user?.countryCode || '');
  const marketKnown = Boolean(country?._id || country?.id || country?.code);
  const ready = !authLoading && (marketKnown || !countryLoading);
  const scope = id && ready ? JSON.stringify([String(id), countryId || countryCode || 'default', user?.role || '', user?.accountType || '']) : '';
  // Reset only the data for a different account/market, never remount the app.
  const state = useNotificationStore({ enabled: Boolean(ready && scope && user?.token), scope, token: user?.token, countryId, countryCode });
  return <NotificationContext.Provider value={state}>{children}</NotificationContext.Provider>;
}
