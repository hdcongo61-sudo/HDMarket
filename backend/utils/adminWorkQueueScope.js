import mongoose from 'mongoose';
const objectId = value => {
  const raw = String(value?._id || value || '');
  return /^[a-f0-9]{24}$/i.test(raw) ? new mongoose.Types.ObjectId(raw) : null;
};
export const bad = (message, status = 403) => Object.assign(new Error(message), { status });
const countryIds = values => (values || []).map(objectId).filter(Boolean);

// No global fallback for a delegated manager, country admin or verifier.
// The country selector is never a grant of permission. Founder may explicitly
// scope to one market or see all; other accounts are limited to assigned/home countries.
export function resolveWorkQueueScope(user, requested = '') {
  const role = String(user?.role || '').toLowerCase();
  const explicit = requested ? objectId(requested) : null;
  if (requested && !explicit) throw bad('Pays invalide.', 400);
  if (role === 'founder') return explicit ? { countryId: explicit } : {};
  const allowed = role === 'admin'
    ? countryIds(user.adminCountryIds)
    : countryIds(user.adminCountryIds?.length ? user.adminCountryIds : [user.countryId]);
  if (!allowed.length) throw bad('Aucun pays autorisé.');
  if (explicit && !allowed.some(id => id.equals(explicit))) throw bad('Accès pays refusé.');
  return explicit ? { countryId: explicit } : { countryId: { $in: allowed } };
}


export const requestWorkQueueScope = req => resolveWorkQueueScope(req.user,
  String(req.query?.countryId||req.headers?.['x-admin-country-id']||req.headers?.['x-country-id']||'').trim());
export function readWorkQueueTarget(value) {
  if(value===undefined||value==='')return null;
  if(typeof value!=='string'||!objectId(value))throw bad('Identifiant de dossier invalide.',400);
  return objectId(value);
}

// Direct record navigation never bypasses the country filter on subsequent
// operations. The founder's global view is the only unscoped case.
export function assertWorkQueueRecordCountry(req,record) {
  const scope=requestWorkQueueScope(req);
  if(!scope.countryId)return;
  const country=objectId(record?.countryId);
  const allowed=scope.countryId.$in||[scope.countryId];
  if(!country||!allowed.some(id=>id.equals(country)))throw bad('Accès pays refusé.');
}
