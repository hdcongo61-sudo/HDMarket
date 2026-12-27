import React, { useState } from 'react';
import { QrCodeIcon } from '@heroicons/react/24/outline';
import GlassModal, { GlassModalBody, GlassModalHeader } from '../ui/GlassModal';
import { buildShopQrDetails, createShopQrCard, saveShopQrCardPdf } from '../../utils/shopQrCard';

export default function ShopQr({ shop, renderTrigger }) {
  const [open, setOpen] = useState(false);
  const [images, setImages] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const details = buildShopQrDetails(shop);
  const prepared = images?.url === details?.url && images?.name === details?.name ? images : null;

  async function show() {
    if (!details || loading) return;
    setOpen(true);
    if (prepared) return;
    setLoading(true);
    setError('');
    try {
      setImages({ ...await createShopQrCard(details), url: details.url, name: details.name });
    } catch {
      setError('Code QR indisponible. Veuillez réessayer.');
    } finally {
      setLoading(false);
    }
  }

  async function downloadPdf() {
    if (!prepared || pdfBusy) return;
    setPdfBusy(true);
    setError('');
    try {
      await saveShopQrCardPdf(details, prepared.card);
    } catch {
      setError('Téléchargement PDF indisponible. Vous pouvez télécharger la carte en PNG.');
    } finally {
      setPdfBusy(false);
    }
  }

  if (!details) return null;
  const buttonClass = 'flex min-h-11 w-full items-center justify-center rounded-xl border border-neutral-200 px-3 py-2 text-center text-sm font-bold dark:border-neutral-700';

  return (
    <>
      {renderTrigger ? renderTrigger({ onClick: show, disabled: loading }) : (
        <button type="button" aria-label="Code QR de la boutique" onClick={show}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-black/30 text-white">
          <QrCodeIcon className="h-5 w-5" />
        </button>
      )}
      <GlassModal isOpen={open} swipeToDismiss={!pdfBusy} onClose={() => setOpen(false)} ariaLabel="Code QR de la boutique">
        <GlassModalHeader title={details.name} onClose={() => setOpen(false)} />
        <GlassModalBody>
          <p className="mb-3 text-center text-sm text-neutral-600 dark:text-neutral-300">
            Partagez votre catalogue ou imprimez une carte à poser sur le comptoir.
          </p>
          {prepared ? (
            <>
              <img src={prepared.card} alt={'Carte QR imprimable de ' + details.name}
                className="mx-auto mb-4 max-h-64 w-auto rounded border border-neutral-200 object-contain" />
              <div className="space-y-2">
                <button type="button" onClick={downloadPdf} disabled={pdfBusy}
                  className="min-h-11 w-full rounded-xl bg-[#FF3D00] px-3 py-2 text-sm font-bold text-white disabled:opacity-60">
                  {pdfBusy ? 'Préparation du PDF…' : 'Télécharger la carte A6 (PDF)'}
                </button>
                <a href={prepared.card} download={details.filename + '-carte.png'} className={buttonClass}>
                  Télécharger la carte (PNG)
                </a>
                <a href={prepared.qr} download={details.filename + '-qr.png'} className={buttonClass}>
                  Télécharger le code QR
                </a>
              </div>
              <p className="mt-3 text-center text-xs text-neutral-500">Format A6 · 10,5 × 14,8 cm · Imprimer à 100 %</p>
            </>
          ) : loading ? <p role="status" className="text-center">Chargement…</p> : null}
          {error && <p role="alert" className="mt-3 text-center text-sm text-red-600">{error}</p>}
          {!prepared && !loading && error && (
            <button type="button" className={buttonClass} onClick={show}>Réessayer</button>
          )}
          <p className="mt-3 break-all text-center text-xs">
            <a href={details.url} className="underline">{details.url}</a>
          </p>
        </GlassModalBody>
      </GlassModal>
    </>
  );
}
