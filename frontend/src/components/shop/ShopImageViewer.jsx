import React, { useRef, useState } from 'react';
import { MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Zoom } from 'swiper/modules';
import { useReducedMotion } from 'framer-motion';
import 'swiper/css';
import 'swiper/css/zoom';
import BaseModal from '../modals/BaseModal';
import './shop-image-viewer.css';

const ZOOM = { minRatio: 1, maxRatio: 3, toggle: true };
const control = 'grid h-11 w-11 shrink-0 place-items-center rounded-lg text-white hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40';

/** Use original shop media, never a cropped thumbnail. No product-favorite action here. */
export default function ShopImageViewer({ image, shopName, onClose, t }) {
  const swiperRef = useRef(null);
  const drag = useRef(null);
  const [scale, setScale] = useState(1);
  const [failed, setFailed] = useState(false);
  const reduceMotion = useReducedMotion();
  const typeLabel = image.kind === 'logo' ? t('shop_profile.logo', 'Logo') : t('shop_profile.cover', 'Couverture');
  const title = `${typeLabel} · ${shopName}`;

  const toggleZoom = () => {
    const zoom = swiperRef.current?.zoom;
    if (!zoom) return;
    if (zoom.scale > 1.01) zoom.out();
    else zoom.in(2);
  };

  // Only dismiss a downward swipe at the normal scale; never interrupt a pinch or pan.
  const start = event => {
    const touch = event.touches[0];
    drag.current = event.touches.length === 1 && touch && (swiperRef.current?.zoom?.scale || 1) <= 1.01
      ? { id: touch.identifier, x: touch.clientX, y: touch.clientY } : null;
  };
  const move = event => {
    if (!drag.current) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || !touch || (swiperRef.current?.zoom?.scale || 1) > 1.01 ||
      Math.abs(touch.clientX - drag.current.x) > Math.abs(touch.clientY - drag.current.y) + 20) {
      drag.current = null;
    }
  };
  const end = event => {
    const initial = drag.current;
    drag.current = null;
    const touch = initial && Array.from(event.changedTouches).find(point => point.identifier === initial.id);
    if (!touch || event.touches.length !== 0 || (swiperRef.current?.zoom?.scale || 1) > 1.01) return;
    const dy = touch.clientY - initial.y;
    if (dy >= 90 && dy > Math.abs(touch.clientX - initial.x) * 1.4) onClose();
  };

  return (
    <BaseModal isOpen fullscreen nativeBackDismiss onClose={onClose} ariaLabel={title}
      rootClassName="!p-0" panelClassName="!max-w-none !border-0">
      <div className="hd-shop-media-overlay flex h-full min-h-0 flex-col overflow-hidden bg-black text-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        <header className="flex shrink-0 items-center gap-2 px-3 py-2">
          <button type="button" data-autofocus="" aria-label={t('common.close', 'Fermer')} onClick={onClose}
            className={control}><XMarkIcon className="h-6 w-6" aria-hidden="true" /></button>
          <h2 className="min-w-0 flex-1 truncate text-center text-sm font-semibold" title={title}>{title}</h2>
          <button type="button" aria-label={scale > 1.01 ? 'Réinitialiser le zoom' : 'Zoomer l’image'} onClick={toggleZoom}
            disabled={failed} className={control}>
            {scale > 1.01 ? <MagnifyingGlassMinusIcon className="h-6 w-6" aria-hidden="true" /> : <MagnifyingGlassPlusIcon className="h-6 w-6" aria-hidden="true" />}
          </button>
        </header>
        {failed ? <p role="alert" className="grid flex-1 place-items-center px-6 text-center text-sm text-white/80">Impossible d’afficher cette image.</p> :
          <div className="flex min-h-0 flex-1" onTouchStartCapture={start} onTouchMoveCapture={move}
            onTouchEndCapture={end} onTouchCancelCapture={() => { drag.current = null; }}>
            <Swiper className="hd-shop-image-viewer min-h-0 w-full flex-1" modules={[Zoom]} zoom={ZOOM}
              allowTouchMove={false} speed={reduceMotion ? 0 : 250} onSwiper={swiper => { swiperRef.current = swiper; }}
              onZoomChange={(_, nextScale) => setScale(nextScale)}>
              <SwiperSlide>
                <div className="swiper-zoom-container select-none">
                  <img src={image.src} alt={title} draggable={false} onError={() => setFailed(true)}
                    className="h-full w-full object-contain" />
                </div>
              </SwiperSlide>
            </Swiper>
          </div>}
        {!failed && <p className="shrink-0 px-4 py-2 text-center text-xs text-white/70">Pincez ou appuyez deux fois pour zoomer</p>}
      </div>
    </BaseModal>
  );
}
