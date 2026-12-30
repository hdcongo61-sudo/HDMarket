// A draft template, never a migration of a live sequence. Admins can edit it
// before explicit activation; existing enrollments retain their own sequence.
const step = (order, title, message, delayValue, label, target) => ({
  order, title, message, delayValue, delayUnit: 'hours',
  conditions: ['hasPlacedOrder'],
  action: { enabled: true, type: 'internal_route', label, target },
  channels: { inApp: true, push: false, email: false, sms: false }
});

export const recommendedBuyerSequence = () => ({
  name: 'Première commande · recommandé',
  description: 'Parcours de découverte pour les nouveaux comptes particuliers. 5 étapes maximum, sur 6 jours, en notifications internes uniquement. Les étapes restantes sont ignorées dès qu’une commande existe.',
  roleRules: ['user'],
  accountTypeRules: ['person'],
  countryRules: [],
  steps: [
    step(0, 'HDMarket sur votre téléphone', 'Si ce n’est pas déjà fait, installez HDMarket sur votre écran d’accueil depuis votre navigateur. Aucun App Store ni Play Store nécessaire.', 0, 'Installer HDMarket', '/installer-application'),
    step(1, 'Vos premiers pas sur HDMarket', 'Découvrez comment trouver un article et commander en ligne, en livraison ou en retrait selon le vendeur.', 24, 'Voir le guide', '/guide'),
    step(2, 'Découvrez les boutiques vérifiées', 'Consultez leur catalogue, leurs coordonnées et les options de réception proposées avant de commander.', 24, 'Voir les boutiques', '/shops/verified'),
    step(3, 'Les offres disponibles en ligne', 'Retrouvez les articles marqués exclusivité HDMarket et comparez leur prix directement dans le catalogue.', 48, 'Voir les exclusivités', '/products?onlineExclusive=true'),
    step(4, 'Prêt pour votre première commande ?', 'Choisissez un article disponible, vérifiez ses options et ajoutez-le au panier. Le total et les modalités de paiement sont confirmés avant de régler.', 48, 'Choisir un article', '/products')
  ]
});
