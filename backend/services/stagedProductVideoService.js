import crypto from 'crypto';
import StagedProductVideo from '../models/stagedProductVideoModel.js';
import Product from '../models/productModel.js';
import { getCloudinaryFolder, uploadToCloudinary, destroyCloudinaryAsset } from '../utils/cloudinaryUploader.js';

// Keep synchronous processing below the common free-plan transformation
// threshold and below the legacy multipart memory ceiling.
const configuredLimit = Number(process.env.UPLOAD_MAX_FILE_SIZE_BYTES);
export const STAGED_VIDEO_MAX_BYTES = Math.min(35 * 1024 * 1024, configuredLimit > 0 ? Math.floor(configuredLimit) : Infinity);
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const UPLOAD_LEASE_MS = 10 * 60 * 1000;
const later = ms => new Date(Date.now() + ms);
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
export const validVideoStageKey = key => typeof key === 'string' && /^[a-f0-9]{32}$/.test(key);
export const videoStageId = ({ userId, countryId, key }) => crypto.createHash('sha256').update(`video:${userId}:${countryId}:${key}`).digest('hex');
const identity = scope => {
  if (!scope.userId || !scope.countryId || !validVideoStageKey(scope.key)) throw fail(400, 'Identifiant vidéo invalide.', 'VIDEO_STAGE_INVALID');
  return { _id: videoStageId(scope), user: scope.userId, countryId: scope.countryId, key: scope.key };
};
export function isSupportedStageVideo(file) {
  const bytes = file?.buffer;
  if (!Buffer.isBuffer(bytes) || bytes.length < 16 || bytes.length > STAGED_VIDEO_MAX_BYTES) return false;
  const mime = String(file.mimetype || '').split(';')[0].toLowerCase();
  if (mime === 'video/webm') return bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (mime === 'video/mp4' || mime === 'video/quicktime') return bytes.toString('ascii', 4, 8) === 'ftyp';
  return false;
}
const findReady = filter => StagedProductVideo.findOneAndUpdate(
  { ...filter, state: { $in: ['ready', 'attached'] }, url: { $exists: true } },
  { $set: { leaseUntil: later(RETENTION_MS) } }, { new: true }
);
export const findStagedVideo = scope => findReady(identity(scope));

export async function stageProductVideo(scope, file, muted = false) {
  const id = identity(scope);
  if (!isSupportedStageVideo(file)) throw fail(422, 'Vidéo invalide. Choisissez un MP4, MOV ou WEBM dans la limite autorisée.', 'VIDEO_STAGE_INVALID_FILE');
  const digest = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const folder = getCloudinaryFolder(['products', 'staged-videos']);
  const publicId = `${folder}/${id._id}`;
  const compatible = record => record?.digest === digest && record?.muted === muted;
  let existing = await StagedProductVideo.findOne(id);
  if (existing && !compatible(existing)) throw fail(409, 'Une autre version de la vidéo utilise cet identifiant.', 'VIDEO_STAGE_CONTENT_CHANGED');
  if (existing && ['ready', 'attached'].includes(existing.state)) {
    const ready = await findReady({ ...id, digest, muted });
    if (ready) return ready;
  }
  const leaseToken = crypto.randomUUID();
  let claim;
  if (!existing) {
    if (await StagedProductVideo.countDocuments({ user: id.user, countryId: id.countryId, state: { $ne: 'attached' } }) >= 20) throw fail(429, 'Trop de vidéos provisoires. Réessayez plus tard.', 'VIDEO_STAGE_LIMIT');
    try {
      claim = await StagedProductVideo.create({ ...id, digest, muted, publicId, state: 'uploading', leaseToken, leaseUntil: later(UPLOAD_LEASE_MS) });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      existing = await StagedProductVideo.findOne(id);
    }
  }
  if (!claim && compatible(existing)) {
    claim = await StagedProductVideo.findOneAndUpdate({ ...id, digest, muted, state: 'uploading', leaseUntil: { $lte: new Date() } }, { $set: { leaseToken, leaseUntil: later(UPLOAD_LEASE_MS) } }, { new: true });
    if (!claim) {
      const ready = await findReady({ ...id, digest, muted });
      if (ready) return ready;
    }
  }
  if (!claim) throw fail(409, 'La vidéo est déjà en cours de traitement. Réessayez.', 'VIDEO_STAGE_BUSY');
  try {
    const result = await uploadToCloudinary({
      buffer: file.buffer, folder, resourceType: 'video',
      options: {
        public_id: id._id, overwrite: true, timeout: 120000,
        // Store the optimized video. When mute is requested, the incoming
        // transformation removes the audio from the saved original itself.
        transformation: [{ width: 1280, height: 1280, crop: 'limit' }, { quality: 'auto:good', video_codec: 'h264', ...(muted ? { audio_codec: 'none' } : {}) }],
        format: 'mp4'
      }
    });
    const url = result.secure_url;
    if (!url || (muted && result.audio?.codec && result.audio.codec !== 'none') || result.public_id !== publicId || !(Number(result.duration) > 0) || !(Number(result.width) > 0 && Number(result.height) > 0)) throw fail(502, 'La vidéo n’a pas pu être vérifiée.', 'VIDEO_STAGE_PROVIDER_INVALID');
    const ready = await StagedProductVideo.findOneAndUpdate({ ...id, digest, muted, state: 'uploading', leaseToken }, {
      $set: { state: 'ready', url, leaseUntil: later(RETENTION_MS) }, $unset: { leaseToken: 1 }
    }, { new: true });
    if (!ready) throw fail(409, 'Réessayez la vérification de cette vidéo.', 'VIDEO_STAGE_BUSY');
    return ready;
  } catch (err) {
    await StagedProductVideo.updateOne({ ...id, state: 'uploading', leaseToken }, { $set: { leaseUntil: new Date() }, $unset: { leaseToken: 1 } }).catch(() => {});
    if (err.status) throw err;
    throw fail(502, 'Le traitement de la vidéo a échoué. Réessayez.', 'VIDEO_STAGE_UPLOAD_FAILED');
  }
}

export async function resolveStagedVideo({ userId, countryId, key, muted }) {
  const record = await findStagedVideo({ userId, countryId, key });
  if (!record || record.muted !== muted) throw fail(409, 'La vidéo n’est pas confirmée. Relancez son envoi.', 'VIDEO_STAGE_MISSING');
  return record;
}

export async function markVideoAttached(record) {
  if (!record) return;
  await StagedProductVideo.updateOne({ _id: record._id, state: 'ready' }, { $set: { state: 'attached' } }).catch(error => console.warn('[staged-videos] attach bookkeeping:', error?.message));
}

export async function cleanupStagedProductVideos() {
  const stale = new Date(Date.now() - RETENTION_MS);
  const candidates = await StagedProductVideo.find({ $or: [
    { state: { $in: ['ready', 'deleting'] }, leaseUntil: { $lte: new Date() } },
    { state: 'uploading', leaseUntil: { $lte: stale } }
  ] }).select('_id state leaseUntil').sort({ leaseUntil: 1 }).limit(20).lean();
  for (const candidate of candidates) {
    const record = await StagedProductVideo.findOneAndUpdate({ _id: candidate._id, state: candidate.state, leaseUntil: candidate.leaseUntil }, { $set: { state: 'deleting', leaseUntil: later(3600000) } }, { new: true });
    if (!record) continue;
    try {
      if (record.url && await Product.exists({ video: record.url })) {
        await StagedProductVideo.updateOne({ _id: record._id, state: 'deleting' }, { $set: { state: 'attached' } });
      } else {
        const result = await destroyCloudinaryAsset(record.publicId, { resourceType: 'video' });
        if (!['ok', 'not found'].includes(result?.result)) throw new Error('Provider delete not confirmed');
        await StagedProductVideo.deleteOne({ _id: record._id, state: 'deleting' });
      }
    } catch (err) {
      console.warn('[staged-videos] cleanup deferred:', err?.message);
    }
  }
}
