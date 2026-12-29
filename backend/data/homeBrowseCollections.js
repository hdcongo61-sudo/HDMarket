// These are catalog collections, not invented category IDs. They work for
// existing listings and remain valid if an admin imports the detailed leaves.
export const HOME_BROWSE_COLLECTIONS = [
  { slug: 'maison-meubles-tv', name: 'Meubles TV & living', parent: 'meubles', terms: ['meuble tv', 'meubles tv', 'table plasma', 'meuble plasma', 'support tv', 'pose télé', 'living', 'ensemble salon', 'ensemble de salon'] },
  { slug: 'maison-tables-basses', name: 'Tables basses & d’appoint', parent: 'meubles', terms: ['table basse', 'tables basses', 'table salon', 'table central', 'table centrale', 'table d’appoint', 'table appoint', 'table gigogne', 'tables gigognes'] },
  { slug: 'maison-salle-a-manger', name: 'Salle à manger', parent: 'meubles', terms: ['table à manger', 'tables à manger', 'table de repas', 'salle à manger', 'ensemble repas'] },
  { slug: 'maison-assises', name: 'Canapés, chaises & fauteuils', parent: 'meubles', terms: ['canapé', 'canapés', 'chaise', 'chaises', 'fauteuil', 'fauteuils', 'pouf', 'poufs', 'tabouret', 'tabourets'] },
  { slug: 'maison-rangements', name: 'Commodes & rangements', parent: 'meubles', terms: ['commode', 'commodes', 'étagère', 'étagères', 'caisson', 'armoire', 'armoires', 'buffet', 'porte-manteau', 'porte manteau'] },
  { slug: 'maison-coiffeuses', name: 'Coiffeuses & beauté', parent: 'meubles', terms: ['coiffeuse', 'coiffeuses', 'onglerie'] },
  { slug: 'maison-consoles-vitrines', name: 'Consoles & vitrines', parent: 'meubles', terms: ['console', 'consoles', 'vitrine', 'vitrines', 'chariot de service', 'chariot bar', 'chariots bar'] },
  { slug: 'maison-chambre', name: 'Meubles de chambre', parent: 'meubles', terms: ['table de chevet', 'tables de chevet', 'lit', 'lits', 'chevet'] },
  { slug: 'maison-miroirs', name: 'Miroirs', parent: 'decoration', terms: ['miroir', 'miroirs'] },
  { slug: 'maison-tableaux', name: 'Tableaux & décoration murale', parent: 'decoration', terms: ['tableau', 'tableaux', 'cadre mural', 'cadres muraux', 'décoration murale'] },
  { slug: 'maison-tapis', name: 'Tapis', parent: 'decoration', terms: ['tapis'] },
  { slug: 'maison-horloges', name: 'Horloges & montres murales', parent: 'decoration', terms: ['horloge', 'horloges', 'montre murale'] },
  { slug: 'maison-plantes', name: 'Plantes & fleurs artificielles', parent: 'decoration', terms: ['plante', 'plantes', 'arbre artificiel', 'bananier', 'fleurs artificielles', 'fleur artificielle'] },
  { slug: 'maison-luminaires', name: 'Luminaires & éclairage', parent: 'decoration', terms: ['lampe', 'lampes', 'luminaire', 'luminaires', 'lustre', 'lustres', 'applique', 'appliques'] },
  { slug: 'maison-objets-decoratifs', name: 'Objets décoratifs', parent: 'decoration', terms: ['fontaine', 'statuette', 'statue', 'vase', 'vases', 'livres décoratifs', 'décoration', 'déco', 'aigle', 'cheminée'] }
];
export const HOME_COLLECTION_BY_SLUG = new Map(HOME_BROWSE_COLLECTIONS.map(item => [item.slug, item]));
