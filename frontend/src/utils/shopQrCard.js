// A6 portrait at approximately 300 DPI. No server or per-shop setup is needed.
export const SHOP_QR_CARD_WIDTH = 1240;
export const SHOP_QR_CARD_HEIGHT = 1748;
// Printed cards must remain usable outside the app, even if generated in a
// preview deployment or the native app (where location.origin can be localhost).
const PUBLIC_CATALOG_ORIGIN = 'https://www.hdmarket.store';

export function buildShopQrDetails(shop) {
  const id = String(shop?.slug ?? '').trim() || String(shop?._id ?? '').trim();
  if (!id) return null;
  const name = String(shop?.shopName || shop?.name || 'Boutique HDMarket').trim() || 'Boutique HDMarket';
  const url = new URL('/shop/' + encodeURIComponent(id), PUBLIC_CATALOG_ORIGIN).href;
  const filename = 'hdmarket-' + (id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 90) || 'boutique');
  return { name, url, filename };
}

function centeredText(ctx, text, y, font, color, maxWidth = 1020) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.fillText(text, SHOP_QR_CARD_WIDTH / 2, y, maxWidth);
}

function drawShopName(ctx, name) {
  ctx.font = '700 58px system-ui, sans-serif';
  if (ctx.measureText(name).width <= 1020) {
    centeredText(ctx, name, 205, '700 58px system-ui, sans-serif', '#1A2744');
    return;
  }
  const words = name.split(/\s+/);
  let first = '', second = '';
  for (const word of words) {
    const candidate = first ? first + ' ' + word : word;
    if (!second && ctx.measureText(candidate).width <= 1020) first = candidate;
    else second = second ? second + ' ' + word : word;
  }
  if (!first) {
    centeredText(ctx, name, 205, '700 48px system-ui, sans-serif', '#1A2744');
    return;
  }
  centeredText(ctx, first, 175, '700 48px system-ui, sans-serif', '#1A2744');
  centeredText(ctx, second, 233, '700 48px system-ui, sans-serif', '#1A2744');
}

export async function createShopQrCard(details) {
  const { default: QRCode } = await import('qrcode');
  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, details.url, {
    width: 660, margin: 4, errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' }
  });

  const canvas = document.createElement('canvas');
  canvas.width = SHOP_QR_CARD_WIDTH;
  canvas.height = SHOP_QR_CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponible');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Keep a white print margin and a generous QR quiet zone.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#F7F4EF';
  ctx.fillRect(65, 65, 1110, 1618);
  ctx.strokeStyle = '#C9A84C';
  ctx.lineWidth = 3;
  ctx.strokeRect(90, 90, 1060, 1568);
  drawShopName(ctx, details.name);
  ctx.strokeStyle = '#9B782F';
  ctx.beginPath();
  ctx.moveTo(530, 290);
  ctx.lineTo(710, 290);
  ctx.stroke();

  centeredText(ctx, 'Notre catalogue', 420, '108px Georgia, serif', '#1A2744');
  centeredText(ctx, 'Retrouvez-nous sur HDMarket', 545, '44px system-ui, sans-serif', '#1A2744');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(265, 640, 710, 710);
  // Draw at the native QR resolution rather than interpolating the modules.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qr, Math.round((canvas.width - qr.width) / 2), Math.round(995 - qr.height / 2));
  centeredText(ctx, 'Scannez pour voir le catalogue', 1450, '700 48px system-ui, sans-serif', '#1A2744');
  centeredText(ctx, details.url.replace(/^https?:\/\/(www\.)?/, ''), 1545, '35px system-ui, sans-serif', '#1A2744');
  return { qr: qr.toDataURL('image/png'), card: canvas.toDataURL('image/png') };
}

export async function saveShopQrCardPdf(details, image) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [105, 148], compress: true });
  doc.setProperties({ title: details.name + ' — Catalogue HDMarket' });
  doc.addImage(image, 'PNG', 0, 0, 105, 148);
  doc.link(8, 121, 89, 13, { url: details.url });
  doc.save(details.filename + '-carte-A6.pdf');
}
