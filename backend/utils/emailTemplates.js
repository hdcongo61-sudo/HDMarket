import { createHash } from 'node:crypto';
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

const WELCOME_GUIDE_URL = 'https://www.hdmarket.store/guide';
const WELCOME_CATALOG_URL = 'https://www.hdmarket.store/products';
const WELCOME_LOGO_URL = 'https://www.hdmarket.store/icons/launch-app-icon.png';
const welcomeBenefits = [
  'Explorez les produits et les boutiques locales, retrouvez les exclusivités en ligne et les bonnes affaires.',
  'Découvrez les articles en vidéo avant de choisir.',
  'Choisissez la livraison ou le retrait en boutique lorsque ces options sont proposées.',
  'Selon le produit et les options disponibles, payez en plusieurs tranches ou faites régler votre achat par un proche.'
];

// Bind the queued welcome to the exact address verified at account creation.
// The notification stores only the hash, not a duplicate plaintext address.
export const welcomeEmailAddressHash = email => createHash('sha256').update(String(email || '').trim().toLowerCase()).digest('hex');

export function welcomeEmail(name = '') {
  const firstName = String(name || '').trim().split(/\s+/)[0].slice(0, 80);
  const greeting = firstName ? `Bonjour ${firstName},` : 'Bonjour,';
  const subject = 'Bienvenue sur HDMarket !';
  const intro = 'Votre compte est prêt. Retrouvez vos boutiques et vos produits préférés, où que vous soyez.';
  const action = 'Comment passer ma première commande ?';
  const footer = 'À bientôt, l’équipe HDMarket.';
  const text = [subject, greeting, intro, ...welcomeBenefits.map(benefit => '• ' + benefit), action + ' : ' + WELCOME_GUIDE_URL, 'Découvrir les produits : ' + WELCOME_CATALOG_URL, footer].join('\n\n');
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;background:#f7f5f2;color:#241d19;font:16px Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" align="center" style="max-width:540px;background:#ffffff;border:1px solid #eee5de;border-radius:18px">
<tr><td style="padding:24px;border-bottom:1px solid #f2ebe6">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="padding-right:12px"><img src="${WELCOME_LOGO_URL}" width="44" height="44" alt="Logo HDMarket" style="display:block;border:0;border-radius:10px"></td><td style="color:#d34a00;font-size:25px;font-weight:bold;letter-spacing:-1px">HDMarket</td></tr></table>
</td></tr>
<tr><td style="padding:26px 24px 30px">
<div style="color:#ad4106;font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase">Votre marché digital</div>
<h1 style="font-size:27px;line-height:1.2;margin:12px 0 20px">Bienvenue sur HDMarket !</h1>
<p style="margin:0 0 10px;font-weight:bold">${escape(greeting)}</p><p style="margin:0 0 22px;line-height:1.55;color:#504741">${escape(intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff5ed;border:1px solid #f5e4d6;border-radius:14px"><tr><td style="padding:17px 16px">
<h2 style="margin:0 0 12px;font-size:17px;color:#692b07">Tout ce que vous pouvez faire sur HDMarket</h2>
<ul style="margin:0;padding-left:19px;color:#504741;line-height:1.55">${welcomeBenefits.map(benefit => '<li style="margin:0 0 8px">' + escape(benefit) + '</li>').join('')}</ul></td></tr></table>
<p style="margin:24px 0 13px;font-weight:bold;color:#241d19">Prêt pour votre premier achat ?</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#bd4100" align="center" style="border-radius:12px"><a href="${WELCOME_GUIDE_URL}" style="display:block;padding:16px 14px;color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold">${escape(action)}</a></td></tr></table>
<p style="text-align:center;margin:18px 0 25px"><a href="${WELCOME_CATALOG_URL}" style="color:#ad4106;font-weight:bold;text-decoration:underline">Découvrir les produits</a></p>
<p style="color:#655d58;font-size:14px;line-height:1.5;margin:0">${escape(footer)}</p>
</td></tr></table>
<p style="text-align:center;color:#70655f;font-size:12px;line-height:1.5;padding:15px;margin:0">HDMarket · hdmarket.store<br>Vous recevez ce message parce que vous venez de créer votre compte.</p>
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
      !userAllowsNotificationType(user, type)) return null;
  if (type === 'welcome_email') {
    if (user.isBlocked || user.isActive === false ||
        notification.metadata?.welcomeEmailAddressHash !== welcomeEmailAddressHash(user.email)) return null;
    return { to: user.email, ...welcomeEmail(notification.snapshot?.actorName || '') };
  }
  if (!Object.hasOwn(events, type)) return null;
  const [section, title, body] = events[type];
  return { to: user.email, ...layout({ section, title, body,
    link: new URL('/notifications', process.env.APP_URL || process.env.CLIENT_URL || 'https://hdmarket.store').href,
    action: 'Voir mes notifications', note: 'Vous pouvez modifier vos préférences de notification dans HDMarket.' }) };
}
