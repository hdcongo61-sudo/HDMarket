import { getShopLinkIdentifier } from './links';
import { profileView } from './profileView';

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

/**
 * A merchant's setup is derived from saved account fields and the public catalog
 * summary already loaded by SellerLayout. Approved-but-unpublished listings do
 * not count, and opening a QR never implies it was printed or shared.
 */
export function getSellerActivation({ user, publicShop, listings, selling = true, shopUnavailable = false } = {}) {
  if (profileView(user).kind !== 'shop' || user?.isBlocked === true || user?.isActive === false) return null;
  const ownerId = String(user._id || user.id || '');
  if (!ownerId) return null;
  const catalog = publicShop && String(publicShop._id || publicShop.id || '') === ownerId && !shopUnavailable
    ? publicShop : null;
  const knownCount = typeof catalog?.productCount === 'number' && Number.isInteger(catalog.productCount) && catalog.productCount >= 0;
  const published = knownCount && catalog.productCount > 0;
  const profileDone = [user.shopName, user.shopAddress, user.shopDescription].every(hasText);
  const logoDone = hasText(user.shopLogo);
  const coverMissing = user.shopVerified === true && !hasText(user.shopBanner) && !hasText(user.shopBannerMobile);
  const ownedListings = Array.isArray(listings) ? listings.filter(item => item && typeof item === 'object' &&
    (!item.user || String(item.user?._id || item.user?.id || item.user) === ownerId)) : null;
  const pending = ownedListings?.some(item => item.status === 'pending');
  const canStart = selling && (!ownedListings || ownedListings.length === 0) && (knownCount || ownedListings?.length === 0);

  const steps = [
    { id: 'profile', label: 'Renseignez votre boutique', done: profileDone,
      hint: profileDone ? 'Nom, adresse et présentation enregistrés.' : 'Nom, adresse et présentation de votre activité.',
      to: '/profile#profile-shop-information', action: 'Compléter' },
    { id: 'visual', label: 'Ajoutez votre logo', done: logoDone,
      hint: logoDone ? (coverMissing ? 'Logo enregistré. La couverture reste facultative.' : 'Identité visuelle enregistrée.') : 'Aidez vos clients à reconnaître votre enseigne.',
      to: '/profile#profile-shop-visuals', action: logoDone ? 'Ajouter une couverture' : 'Ajouter le logo', optional: logoDone && coverMissing },
    { id: 'listing', label: 'Publiez une première annonce', done: published,
      unknown: !knownCount,
      hint: published ? 'Au moins une annonce visible dans le catalogue.' : !knownCount ? 'Visibilité à confirmer. Actualisez votre tableau de bord.' : pending ? 'Une annonce attend sa finalisation ou sa validation.' : !selling ? 'La publication est momentanément indisponible.' : 'Titre, photos, catégorie et prix, puis validation.',
      to: pending ? '/seller/products?status=pending' : !canStart ? '/seller/products' : '/seller/products?create=1',
      action: pending ? 'Suivre' : !canStart ? 'Mes annonces' : 'Créer la première annonce' }
  ];
  const doneCount = steps.filter(step => step.done).length;
  const qrReady = Boolean(published && catalog && getShopLinkIdentifier(catalog));
  return { steps, doneCount, total: steps.length, complete: doneCount === steps.length, firstPublicListing: knownCount && catalog.productCount === 1, qrReady, publicShop: qrReady ? catalog : null };
}
