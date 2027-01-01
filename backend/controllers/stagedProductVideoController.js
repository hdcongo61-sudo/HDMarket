import { ensureDefaultCountry } from '../services/countryService.js';
import { findStagedVideo, stageProductVideo, validVideoStageKey } from '../services/stagedProductVideoService.js';
import { getRestrictionMessage, isRestricted } from '../utils/restrictionCheck.js';
import { isCloudinaryConfigured } from '../utils/cloudinaryUploader.js';

export const requireListingVideoUpload = (req, res, next) => {
  if (req.user.accountType !== 'shop' || !req.user.shopVerified) return res.status(403).json({ message: 'Seules les boutiques certifiées peuvent ajouter une vidéo produit.' });
  if (isRestricted(req.user, 'canUploadImages')) return res.status(403).json({ message: getRestrictionMessage('canUploadImages') });
  if (!validVideoStageKey(req.params.key)) return res.status(400).json({ message: 'Identifiant vidéo invalide.' });
  if (req.user.countryId && req.countryContext?.countryId && String(req.user.countryId) !== String(req.countryContext.countryId)) return res.status(403).json({ message: 'Marché incompatible.' });
  next();
};
const controller = operation => async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const countryId = req.user.countryId || (await ensureDefaultCountry())._id;
    if (!countryId || (req.countryContext?.countryId && String(countryId) !== String(req.countryContext.countryId))) return res.status(403).json({ message: 'Marché incompatible.' });
    const scope = { userId: req.user.id || req.user._id, countryId, key: req.params.key };
    if (operation === 'upload' && !['true', 'false'].includes(req.body?.muted)) return res.status(400).json({ message: 'Réglage audio invalide.' });
    if (operation === 'upload' && !isCloudinaryConfigured()) return res.status(503).json({ message: 'Service vidéo temporairement indisponible.' });
    const record = operation === 'upload' ? await stageProductVideo(scope, req.file, req.body?.muted === 'true') : await findStagedVideo(scope);
    if (!record) return res.status(404).json({ message: 'Vidéo à envoyer.' });
    return res.json({ key: scope.key, state: 'ready', muted: record.muted });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
    console.error('[staged-videos] request failed:', error?.message);
    return res.status(503).json({ message: 'Service vidéo temporairement indisponible.' });
  }
};
export const getStagedVideoStatus = controller('status');
export const uploadStagedVideo = controller('upload');
