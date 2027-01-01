import api from './api';
import { getVideoFileValidationError } from '../utils/videoUploadErrors';

export const LISTING_VIDEO_MAX_BYTES = 35 * 1024 * 1024;
const VIDEO_MIMES = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
export function prepareListingVideo(file) {
  const error = getVideoFileValidationError(file);
  if (error) throw new Error(error);
  if (file.size > LISTING_VIDEO_MAX_BYTES) throw new Error('Vidéo supérieure à 35 Mo. Raccourcissez-la ou exportez-la en 720p puis réessayez.');
  const type = VIDEO_MIMES[file.name.split('.').pop().toLowerCase()];
  // iOS file providers sometimes omit MIME; normalize the accepted extension.
  return file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified });
}
export async function transferListingVideo({ key, file, muted = false, countryId, token, signal, progress }, client = api) {
  const url = `/products/media/video-stage/${key}`;
  const config = {
    signal, skipCache: true, skipDedupe: true, silentGlobalError: true, keepOnNavigation: true,
    matchesAuthSession: value => Boolean(token) && value === token,
    headers: { 'x-skip-cache': '1', ...(countryId ? { 'x-country-id': String(countryId) } : {}) },
    timeout: 180000
  };
  const ready = response => response?.data?.key === key && response.data.state === 'ready' && response.data.muted === muted;
  try {
    if (ready(await client.get(url, config))) return;
    throw new Error('Réponse vidéo non conforme.');
  } catch (error) {
    if (Number(error?.response?.status) !== 404) throw error;
  }
  const data = new FormData();
  data.append('muted', String(muted));
  data.append('video', file);
  const result = await client.post(url, data, {
    ...config,
    headers: { ...config.headers, 'Content-Type': 'multipart/form-data', 'Idempotency-Key': `listing-video-${key}` },
    onUploadProgress: event => { if (event.total) progress(Math.round(event.loaded * 100 / event.total)); }
  });
  if (!ready(result)) throw new Error('Le serveur n’a pas confirmé l’envoi de la vidéo.');
}
