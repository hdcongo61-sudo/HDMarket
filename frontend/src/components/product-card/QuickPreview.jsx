import { Swiper, SwiperSlide } from 'swiper/react';
import 'swiper/css';
import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingCartIcon } from '@heroicons/react/24/outline';
import BaseModal, { ModalBody, ModalFooter, ModalHeader } from '../modals/BaseModal';
import { getProductCardImageUrl } from '../../utils/productImageUrl';
import { PLACEHOLDER_IMAGE } from '../../utils/placeholderImage';

export default function QuickPreview({
  product, images, price, originalPrice, city, owner, inCart, adding, error, onAdd, onClose, to
}) {
  const gallery = useRef(null);
  const [index, setIndex] = useState(0);
  const options = Boolean(product.attributes?.length);
  const stock = Number(product.stock ?? product.quantity ?? product.availableStock ?? NaN);
  const unavailable = Number.isFinite(stock) && stock <= 0;
  const seller = product.user?.shopName || product.user?.name;
  const image = getProductCardImageUrl(images[index] || images[0], { width: 760 });
  const action = 'inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-orange-700 px-3 text-sm font-bold text-white disabled:opacity-60';
  return (
    <BaseModal isOpen swipeToDismiss={!adding} panelClassName="hd-quick-preview" onClose={onClose} ariaLabel={'Aperçu de ' + product.title}>
      <ModalHeader title="Aperçu rapide" onClose={onClose}
        actions={<Link to="/cart" aria-label="Voir le panier" className="grid h-11 w-11 place-items-center rounded-full bg-orange-50 text-orange-800">
          <ShoppingCartIcon className="h-5 w-5" />
        </Link>} />
      <ModalBody className="space-y-3">
        <div className="relative rounded-2xl bg-white">
          <Swiper
            className="w-full rounded-2xl"
            aria-label="Photos du produit"
            threshold={8}
            watchOverflow
            onSwiper={swiper => { gallery.current = swiper; }}
            onSlideChange={swiper => setIndex(swiper.activeIndex)}
          >
            {images.map((src, i) => (
              <SwiperSlide key={i}>
                <img
                  src={getProductCardImageUrl(src, { width: 760 })}
                  alt={product.title + ' (' + (i + 1) + '/' + images.length + ')'}
                  draggable={false}
                  loading={i === 0 ? 'eager' : 'lazy'}
                  className="h-[min(33dvh,310px)] w-full select-none object-contain"
                  onError={event => { if (event.currentTarget.getAttribute('src') !== PLACEHOLDER_IMAGE) event.currentTarget.src = PLACEHOLDER_IMAGE; }}
                />
              </SwiperSlide>
            ))}
          </Swiper>
          {images.length > 1 && (
            <span aria-live="polite" className="pointer-events-none absolute bottom-2 right-2 z-10 rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-white">
              {index + 1} / {images.length}
            </span>
          )}
        </div>
        {images.length > 1 && <div className="flex gap-2 overflow-x-auto py-1">
          {images.map((src, i) => <button key={i} type="button" aria-label={'Photo ' + (i + 1)}
            aria-pressed={index === i} onClick={() => gallery.current?.slideTo(i)}
            className={'h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 bg-white ' + (index === i ? 'border-orange-600' : 'border-stone-200')}>
            <img src={getProductCardImageUrl(src, { width: 100 })} loading="lazy" alt="" className="h-full w-full object-contain" />
          </button>)}
        </div>}
        <h3 className="break-words text-lg font-black leading-tight">{product.title}</h3>
        <p className="flex flex-wrap items-baseline gap-2"><strong className="text-xl text-orange-700 dark:text-orange-300">{price}</strong>
          {originalPrice && <del className="text-sm">{originalPrice}</del>}</p>
        <p className="text-sm font-medium">{[seller, city].filter(Boolean).join(' · ')}</p>
        {typeof product.description === 'string' && <p className="line-clamp-3 break-words text-sm">{product.description}</p>}
        {unavailable && <p className="text-sm font-bold">Rupture de stock</p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </ModalBody>
      <ModalFooter>
        {!owner && !unavailable && (options ?
          <Link className={action} state={{ focusProductOptions: true }} to={to}>Choisir les options</Link>
          : inCart ? <Link className={action} to="/cart">Voir le panier</Link>
          : <button className={action} type="button" disabled={adding} onClick={event => onAdd(event.currentTarget, image)}>
            {adding ? 'Ajout en cours…' : 'Ajouter au panier'}
          </button>)}
        <Link to={to} className="flex min-h-11 items-center justify-center text-sm font-bold underline">Voir la fiche produit</Link>
      </ModalFooter>
    </BaseModal>
  );
}
