// Product drafts remain on this device, scoped to seller and market.
// Store File objects directly as structured clones; object URLs are never persisted.
const DB_NAME = 'hdmarket-product-drafts-v2';
const STORE = 'drafts';
let connection;
const open = () => {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Draft storage blocked'));
    }).catch(error => { connection = undefined; throw error; });
  }
  return connection;
};
const transaction = async (mode, fn) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error || request.error || new Error('Draft storage failure'));
  });
};
export const readProductDraft = key => transaction('readonly', store => store.get(key));
export const writeProductDraft = (key, value) => transaction('readwrite', store => store.put(value, key));
export const deleteProductDraft = key => transaction('readwrite', store => store.delete(key));
export const hasProductDraftContent = (form = {}, files = [], videoFile = null, pdfFile = null) => Boolean(
  String(form.title || '').trim() || String(form.description || '').trim() ||
  String(form.price || '').trim() || String(form.category || '').trim() ||
  String(form.brand || '').trim() || String(form.socialVideoUrl || '').trim() ||
  files.length || videoFile || pdfFile || (form.attributes || []).length || (form.tagIds || []).length ||
  (form.discount !== '' && form.discount != null) || form.onlineExclusive || form.installmentEnabled ||
  form.wholesaleEnabled || form.warrantyEnabled || form.quotationEnabled === false ||
  form.pickupAvailable === false || form.deliveryAvailable === false || form.deliveryFeeEnabled === false ||
  String(form.deliveryFee || '').trim()
);
