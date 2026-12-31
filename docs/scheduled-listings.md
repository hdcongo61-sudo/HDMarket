# Programmation des annonces
Le vendeur sélectionne « Dès validation » (par défaut) ou « Programmer » sur
l'étape Vérifier du formulaire. L'heure affichée est celle de l'appareil ;
la date est sauvegardée en ISO avec fuseau. Le délai accepté est de 1 minute à
90 jours. Le vendeur peut payer la commission normale dès l'enregistrement.

État métier : une nouvelle annonce, même programmée, commence en `pending`
tant que ses frais ne sont pas vérifiés. Le paiement manuel (ou la confirmation
PawaPay) fait passer une annonce programmée à `scheduled`, sans exposition
publique ; la publication classique reste `approved`. Un traitement
serveur toutes les minutes examine les dates échues. Il ne publie que les
annonces validées, frais intégralement réglés, sans complément à vérifier,
avec un vendeur actif et autorisé, pays actif/test, publication autorisée,
produit non périmé et non désactivé. Le changement vers `approved` est atomique
et met à jour `validationDate` de façon à faire remonter l'article dans le
catalogue. Rejouer le traitement ne recrée ni article ni paiement.

Si validation ou complément arrive après la date, le prochain passage
publie une fois les conditions réunies. Un changement de prix sur une annonce
programmée conserve les garanties de commission du parcours existant.
L'utilisateur peut déplacer la date, choisir « Dès validation » pour rendre
une annonce programmée éligible sans attendre, ou désactiver l'annonce
pour annuler sans la rendre publique. Une annonce déjà publiée ne peut pas
être remise en programmation. En cas de panne, le serveur rattrape le retard
au redémarrage. En cas de blocage, l'annonce reste invisible.

La rubrique Programmées de l'espace vendeur affiche la date prévue. Les
notifications et la mise à jour légère du cache permettent de suivre l'état
sans rouvrir ou recharger la page entière. Les annonces programmées ne sont
pas une validation admin supplémentaire.
