import React, { useState } from 'react';
import { QrCodeIcon } from '@heroicons/react/24/outline';
import GlassModal, { GlassModalBody, GlassModalHeader } from '../ui/GlassModal';

export default function ShopQr({ shop }) {
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState('');
  const link = new URL('/shop/' + encodeURIComponent(shop.slug || shop._id), window.location.origin).href;
  async function show() {
    setOpen(true);
    try {
      const { default: QRCode } = await import('qrcode');
      setImage(await QRCode.toDataURL(link, { width: 480, margin: 4 }));
    } catch {
      setImage('error');
    }
  }
  return (
    <>
      <button type="button" aria-label="Code QR de la boutique" onClick={show}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-black/30 text-white">
        <QrCodeIcon className="h-5 w-5" />
      </button>
      <GlassModal isOpen={open} onClose={() => setOpen(false)} ariaLabel="Code QR de la boutique">
        <GlassModalHeader title={shop.shopName || shop.name} onClose={() => setOpen(false)} />
        <GlassModalBody>
          {image === 'error' ? <p>Code QR indisponible</p> : image ? (
            <a href={image} download="boutique.png" className="block text-center font-semibold">
              <img src={image} alt="Code QR de la boutique" className="mx-auto w-60" />Télécharger le code QR
            </a>
          ) : <p>Chargement…</p>}
          <p className="mt-3 break-all text-center text-xs">{link}</p>
        </GlassModalBody>
      </GlassModal>
    </>
  );
}
