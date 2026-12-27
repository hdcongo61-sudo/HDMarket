import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, HeartIcon, MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useReducedMotion } from 'framer-motion';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Zoom } from 'swiper/modules';
import 'swiper/css/zoom';
import BaseModal from '../modals/BaseModal';
import ProductGalleryPhoto from './ProductGalleryPhoto';

const ZOOM = { maxRatio: 3, minRatio: 1, toggle: false };
const iconButton = 'grid h-11 w-11 shrink-0 place-items-center rounded-full text-white transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white';

export default function ProductPhotoViewer({ isOpen, onClose, images, activeIndex, title,
  onSelect, isFavorite, onFavoriteTap, onFavoriteToggle }) {
  const swiperRef = useRef(null);
  const drag = useRef(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [dragOffset, setDragOffset] = useState(0);
  const reduceMotion = useReducedMotion();
  const activeIsPhoto = images[activeIndex]?.type !== 'video';

  useEffect(() => {
    if (!isOpen) {
      swiperRef.current = null;
      drag.current = null;
      setZoomScale(1);
      setDragOffset(0);
    }
  }, [isOpen]);

  const resetDrag = () => {
    drag.current = null;
    setDragOffset(0);
  };
  const onTouchStart = (event) => {
    const point = event.touches[0];
    if (event.touches.length !== 1 || !activeIsPhoto || !point ||
        swiperRef.current?.zoom?.scale > 1.01 ||
        !event.target.closest?.('[data-gallery-viewer-photo]')) {
      resetDrag();
      return;
    }
    drag.current = { x: point.clientX, y: point.clientY, id: point.identifier };
  };
  const onTouchMove = (event) => {
    if (!drag.current) return;
    const point = event.touches[0];
    if (event.touches.length !== 1 || !point || swiperRef.current?.zoom?.scale > 1.01) {
      resetDrag();
      return;
    }
    const dx = point.clientX - drag.current.x;
    const dy = point.clientY - drag.current.y;
    if (Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy)) {
      // A horizontal gallery swipe, or a zoomed photo pan, belongs to Swiper.
      resetDrag();
      return;
    }
    if (dy > 12 && dy > Math.abs(dx) * 1.4) setDragOffset(Math.min(dy * 0.8, 250));
    else setDragOffset(0);
  };
  const onTouchEnd = (event) => {
    const initial = drag.current;
    const point = initial && Array.from(event.changedTouches).find(touch => touch.identifier === initial.id);
    const dx = point ? point.clientX - initial.x : 0;
    const dy = point ? point.clientY - initial.y : 0;
    const dismiss = point && event.touches.length === 0 &&
      (swiperRef.current?.zoom?.scale || 1) <= 1.01 && dy >= 90 && dy > Math.abs(dx) * 1.4;
    resetDrag();
    if (dismiss) onClose();
  };

  const move = direction => {
    const swiper = swiperRef.current;
    if (swiper && !swiper.destroyed) {
      swiper.zoom?.out();
      if (direction < 0) swiper.slidePrev();
      else swiper.slideNext();
    }
  };
  const toggleZoom = () => {
    const zoom = swiperRef.current?.zoom;
    if (zoom?.scale > 1.01) zoom.out();
    else zoom?.in(2);
  };

  return (
    <BaseModal isOpen={isOpen} fullscreen nativeBackDismiss onClose={onClose} ariaLabel="Photos du produit"
      rootClassName="!p-0" panelClassName="!max-w-none !border-0">
      <div className="product-photo-viewer flex h-full flex-col overflow-hidden bg-black text-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
        onTouchStartCapture={onTouchStart} onTouchMoveCapture={onTouchMove}
        onTouchEndCapture={onTouchEnd} onTouchCancelCapture={resetDrag}
        onKeyDown={event => {
          if (event.target.closest?.('video') || images.length < 2) return;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            move(event.key === 'ArrowLeft' ? -1 : 1);
          }
        }}>
        <div className="relative z-20 flex shrink-0 items-center gap-1 px-3 py-1">
          <button type="button" aria-label="Fermer les photos" data-autofocus=""
            className={iconButton} onClick={onClose}><XMarkIcon className="h-6 w-6" /></button>
          <span aria-live="polite" className="flex-1 text-center text-sm tabular-nums">
            {activeIndex + 1} / {images.length}
          </span>
          {activeIsPhoto && (
            <button type="button" aria-label={zoomScale > 1.01 ? 'Réinitialiser le zoom' : 'Zoomer la photo'}
              className={iconButton} onClick={toggleZoom}>
              {zoomScale > 1.01 ? <MagnifyingGlassMinusIcon className="h-6 w-6" /> : <MagnifyingGlassPlusIcon className="h-6 w-6" />}
            </button>
          )}
          <button type="button" aria-pressed={isFavorite}
            aria-label={isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
            className={iconButton} onClick={onFavoriteToggle}>
            <HeartIcon className="h-6 w-6" fill={isFavorite ? '#FF5000' : 'none'} stroke={isFavorite ? '#FF5000' : 'currentColor'} />
          </button>
        </div>
        <div className="relative flex min-h-0 flex-1 flex-col"
          style={dragOffset && !reduceMotion ? { transform: `translateY(${dragOffset}px)`, opacity: Math.max(0.45, 1 - dragOffset / 380) } : undefined}>
          <Swiper className="product-photo-viewer-swiper min-h-0 w-full flex-1" grabCursor rewind threshold={8}
            modules={[Zoom]} zoom={ZOOM} initialSlide={activeIndex} speed={reduceMotion ? 0 : 300}
            onSwiper={swiper => { swiperRef.current = swiper; }}
            onZoomChange={(_, scale) => setZoomScale(scale)}
            onSlideChange={swiper => {
              resetDrag();
              onSelect(swiper.activeIndex);
            }}>
            {images.map((item, index) => (
              <SwiperSlide key={item.src || index}>
                {item.type === 'video'
                  ? (index === activeIndex && <video src={item.src} controls playsInline preload="none" className="h-full w-full object-contain" />)
                  : <ProductGalleryPhoto fullscreen active={index === activeIndex} onFavorite={onFavoriteTap}
                      imageProps={{ loading: Math.abs(index - activeIndex) <= 1 ? 'eager' : 'lazy',
                        src: item.src, alt: `${title} - ${index + 1}`, className: 'h-full w-full object-contain' }} />}
              </SwiperSlide>
            ))}
          </Swiper>
          {images.length > 1 && (
            <>
              <button type="button" aria-label="Photo précédente" onClick={() => move(-1)}
                className={`absolute left-2 top-1/2 z-10 -translate-y-1/2 bg-black/45 ${iconButton}`}><ChevronLeftIcon className="h-6 w-6" /></button>
              <button type="button" aria-label="Photo suivante" onClick={() => move(1)}
                className={`absolute right-2 top-1/2 z-10 -translate-y-1/2 bg-black/45 ${iconButton}`}><ChevronRightIcon className="h-6 w-6" /></button>
            </>
          )}
        </div>
        {activeIsPhoto && (
          <p className="shrink-0 px-3 py-2 text-center text-xs text-white/70">
            Pincez pour zoomer · Double appui pour ajouter ou retirer des favoris
          </p>
        )}
      </div>
    </BaseModal>
  );
}
