import api from '../services/api';
import { loadOfflineSnapshot, saveOfflineSnapshot } from './offlineSnapshots';

// The API client already retries transient GET failures once. Keep a separate,
// country/filter-specific first page for when that retry also fails.
export async function readCatalogPage(key, params, signal) {
  try {
    const { data } = await api.get('/products/public', {
      params, signal, skipCache: true, silentGlobalError: true,
      headers: { 'x-skip-cache': '1' }
    });
    signal?.throwIfAborted?.();
    const items = Array.isArray(data) ? data : data?.items;
    if (!Array.isArray(items)) throw new Error('Réponse du catalogue indisponible.');
    if (params.page === 1) {
      // Save successful empty results too, replacing any older non-empty list.
      void saveOfflineSnapshot(key, { items });
    }
    return { data, stale: false };
  } catch (error) {
    const status = error.response?.status;
    if (signal?.aborted || error.code === 'ERR_CANCELED' || error.isCanceled ||
        params.page !== 1 || (status && status < 500 && status !== 408)) throw error;
    const snapshot = await loadOfflineSnapshot(key);
    if (signal?.aborted || !Array.isArray(snapshot?.items) || !snapshot.items.length) throw error;
    return { data: snapshot.items, stale: true };
  }
}
