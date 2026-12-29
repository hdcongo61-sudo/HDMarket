import { userAllowsNotificationType } from './notificationPreferences.js';

const escape = value => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function layout({ section, title, body, note, code, link, action }) {
  const subject = title + ' · HDMarket';
  const text = [subject, body, code, link && action + ' : ' + link, note].filter(Boolean).join('\n\n');
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;background:#f7f5f2;font:16px Arial,sans-serif;color:#241d19">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:30px 14px">
<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:20px;border:1px solid #eee5de">
<tr><td style="padding:26px 26px 22px;border-bottom:1px solid #f2ebe6;color:#d34a00;font-size:26px;font-weight:bold;letter-spacing:-1px">HDMarket</td></tr>
<tr><td style="padding:30px 26px">
<div style="color:#ad4106;font-size:12px;font-weight:bold;letter-spacing:1.6px;text-transform:uppercase">${escape(section)}</div>
<h1 style="font-size:26px;line-height:1.2;margin:12px 0">${escape(title)}</h1>
<p style="line-height:1.55;color:#504741;margin:0 0 22px">${escape(body)}</p>
${code ? `<div style="background:#fff3e9;color:#9a3600;border-radius:12px;text-align:center;padding:18px 0;font:bold ${String(code).length > 8 ? 20 : 30}px monospace;letter-spacing:${String(code).length > 8 ? 2 : 5}px;overflow-wrap:anywhere">${escape(code)}</div>` : ''}
${link ? `<a href="${escape(link)}" style="display:inline-block;padding:15px 20px;border-radius:12px;background:#bd4100;color:white;font-weight:bold;text-decoration:none">${escape(action)}</a>` : ''}
<p style="font-size:14px;line-height:1.5;color:#655d58;margin:24px 0 0">${escape(note)}</p>
</td></tr></table>
<div style="text-align:center;color:#70655f;font-size:13px;padding:18px">HDMarket &nbsp;·&nbsp; hdmarket.store</div>
</td></tr></table></body></html>`;
  return { subject, html, text };
}

const purposes = {
  guest_checkout: 'Vérifier votre commande invité',
  registration: 'Créer votre compte',
  password_reset: 'Réinitialiser votre mot de passe',
  password_change: 'Modifier votre mot de passe',
  profile_email_add: 'Confirmer votre adresse e-mail'
};

export const verificationEmail = (type, code) => layout({
  section: 'Sécurité du compte', title: purposes[type] || 'Confirmer votre identité',
  body: 'Saisissez ce code dans HDMarket dans les 10 prochaines minutes.', code,
  note: 'Ne communiquez ce code à personne. Si vous n’avez rien demandé, ignorez ce message.'
});

export const guestTrackingReferenceEmail = (reference, link) => layout({
  section: 'Commande sans compte', title: 'Votre référence de suivi',
  body: 'Conservez cette référence pour retrouver votre achat après avoir lancé le paiement. Votre paiement n’est pas encore confirmé.',
  code: reference, link, action: 'Suivre mon achat',
  note: 'Utilisez cette référence et la même adresse e-mail pour vous identifier. Si vous ne finalisez pas votre achat, cette référence expire.'
});

export const guestConfirmationEmail = (reference, link) => layout({
  section: 'Commande invité', title: 'Commande confirmée',
  body: 'Votre paiement est confirmé. Conservez votre référence de suivi.',
  code: reference,
  link, action: 'Suivre ma commande',
  note: 'Pour retrouver votre commande, utilisez cette référence et la même adresse e-mail.'
});

export const resetEmail = (link, minutes, actor) => layout({
  section: 'Sécurité du compte', title: 'Choisissez un nouveau mot de passe',
  body: `Une réinitialisation a été demandée ${actor}. Ce lien à usage unique expire dans ${minutes} minutes.`,
  link, action: 'Réinitialiser mon mot de passe',
  note: 'Si vous n’avez rien demandé, ignorez cet e-mail. Votre mot de passe restera inchangé.'
});

export const roleEmail = (name, role) => layout({
  section: 'Accès au compte', title: 'Vos droits ont changé',
  body: `Bonjour ${name || 'à vous'}, votre nouveau rôle sur HDMarket est « ${role} ».`,
  note: 'Si ce changement vous semble incorrect, contactez l’assistance HDMarket.'
});

// Keep private order details and user-generated messages inside the authenticated app.
export const events = {
  order_created: ['Commande', 'Commande créée', 'Consultez le récapitulatif de la commande.'],
  order_placed: ['Commande', 'Commande enregistrée', 'Retrouvez les articles et le suivi dans votre espace.'],
  order_received: ['Vente', 'Nouvelle commande', 'Consultez les articles commandés et les prochaines étapes.'],
  order_accepted: ['Commande', 'Commande acceptée', 'Le vendeur a accepté la commande. Consultez son suivi.'],
  order_cancelled: ['Commande', 'Commande annulée', 'Consultez le détail de l’annulation dans votre espace.'],
  order_delivering: ['Livraison', 'Livraison en cours', 'Votre commande est en route. Consultez le suivi dans HDMarket.'],
  order_delivered: ['Livraison', 'Commande livrée', 'La commande a été marquée comme livrée.'],
  payment_validated: ['Paiement', 'Paiement validé', 'Le détail de la transaction est disponible dans HDMarket.'],
  order_message: ['Messagerie', 'Nouveau message', 'Vous avez reçu un message au sujet d’une commande.'],
  product_approved: ['Boutique', 'Annonce approuvée', 'Votre annonce a été approuvée. Retrouvez-la dans votre espace de vente.'],
  product_rejected: ['Boutique', 'Annonce à revoir', 'Consultez le motif du refus avant de modifier votre annonce.']
};

export function notificationEmail(notification, user) {
  const { type, channels } = notification;
  if (!channels?.includes('EMAIL') || !user?.emailVerified || !user.email ||
      !Object.hasOwn(events, type) || !userAllowsNotificationType(user, type)) return null;
  const [section, title, body] = events[type];
  return { to: user.email, ...layout({ section, title, body,
    link: new URL('/notifications', process.env.APP_URL || process.env.CLIENT_URL || 'https://hdmarket.store').href,
    action: 'Voir mes notifications', note: 'Vous pouvez modifier vos préférences de notification dans HDMarket.' }) };
}
