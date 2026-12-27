import React, { useEffect, useRef, useState } from 'react';
import { QrCodeIcon } from '@heroicons/react/24/outline';
import GlassModal, { GlassModalBody, GlassModalHeader } from '../ui/GlassModal';
import { buildShopQrDetails, createShopQrCard, saveShopQrCardPdf } from '../../utils/shopQrCard';
import { createQrImageFile, exportShopQrImage } from '../../utils/shopQrExport';

export default function ShopQr({ shop, renderTrigger }) {
  const [open, setOpen] = useState(false);
  const [images, setImages] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const previewRef = useRef(null);
  useEffect(() => {
    if (preview) previewRef.current?.scrollIntoView({ block: 'nearest' });
  }, [preview]);
  const details = buildShopQrDetails(shop);
  const prepared = images?.url === details?.url && images?.name === details?.name ? images : null;

  async function show() {
    if (!details || loading) return;
    setOpen(true);
    setPreview(null);
    setError('');
    if (prepared) return;
    setLoading(true);
    setError('');
    try {
      const generated = await createShopQrCard(details);
      setImages({
        ...generated,
        cardFile: createQrImageFile(generated.card, details.filename + '-carte.png'),
        qrFile: createQrImageFile(generated.qr, details.filename + '-qr.png'),
        url: details.url, name: details.name
      });
    } catch {
      setError('Code QR indisponible. Veuillez réessayer.');
    } finally {
      setLoading(false);
    }
  }

  async function downloadPdf() {
    if (!prepared || pdfBusy || imageBusy) return;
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

  async function downloadImage(kind) {
    if (!prepared || imageBusy || pdfBusy) return;
    setImageBusy(true);
    setError('');
    setPreview(null);
    try {
      const result = await exportShopQrImage(kind === 'qr' ? prepared.qrFile : prepared.cardFile);
      if (result === 'preview') setPreview(kind);
    } catch {
      setPreview(kind);
    } finally {
      setImageBusy(false);
    }
  }

  if (!details) return null;
  const buttonClass = 'flex min-h-11 w-full items-center justify-center rounded-xl border border-neutral-200 px-3 py-2 text-center text-sm font-bold dark:border-neutral-700';

  return (
    <>
      {renderTrigger ? renderTrigger({ onClick: show, disabled: loading }) : (
        <button type="button" aria-label="Code QR de la boutique" onClick={show}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-neutral-200 bg-white text-neutral-800 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white">
          <QrCodeIcon className="h-5 w-5" />
        </button>
      )}
      <GlassModal isOpen={open} swipeToDismiss={!pdfBusy && !imageBusy} onClose={() => setOpen(false)} ariaLabel="Code QR de la boutique">
        <GlassModalHeader title={details.name} onClose={() => setOpen(false)} />
        <GlassModalBody>
          <p className="mb-3 text-center text-sm text-neutral-600 dark:text-neutral-300">
            Partagez votre catalogue ou imprimez une carte à poser sur le comptoir.
          </p>
          {prepared ? (
            <>
              {preview && (
                <p ref={previewRef} role="status" className="mb-2 text-center text-sm font-medium text-neutral-600 dark:text-neutral-300">
                  Appuyez longuement sur l’image ci-dessous, puis choisissez Enregistrer dans Photos (ou Enregistrer l’image).
                </p>
              )}
              <img src={preview === 'qr' ? prepared.qr : prepared.card}
                alt={preview === 'qr' ? 'Code QR de ' + details.name : 'Carte QR imprimable de ' + details.name}
                className="allow-text-select mx-auto mb-4 max-h-64 w-auto rounded border border-neutral-200 object-contain"
                style={{ WebkitTouchCallout: 'default', WebkitUserSelect: 'auto', WebkitUserDrag: 'auto' }} />
              <div className="space-y-2">
                <button type="button" onClick={downloadPdf} disabled={pdfBusy || imageBusy}
                  className="min-h-11 w-full rounded-xl bg-[#FF3D00] px-3 py-2 text-sm font-bold text-white disabled:opacity-60">
                  {pdfBusy ? 'Préparation du PDF…' : 'Télécharger la carte A6 (PDF)'}
                </button>
                <button type="button" onClick={() => downloadImage('card')} disabled={imageBusy || pdfBusy} className={buttonClass}>
                  Télécharger la carte (PNG)
                </button>
                <button type="button" onClick={() => downloadImage('qr')} disabled={imageBusy || pdfBusy} className={buttonClass}>
                  Télécharger le code QR
                </button>
                <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 pt-1 text-xs text-neutral-600 dark:text-neutral-300">
                  <button type="button" className="min-h-9 underline" onClick={() => setPreview('card')}>Afficher la carte seule</button>
                  <button type="button" className="min-h-9 underline" onClick={() => setPreview('qr')}>Afficher le QR seul</button>
                </div>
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
