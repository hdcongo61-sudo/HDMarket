import React from 'react';
import { useLocation } from 'react-router-dom';
import { ShimmerBlock as Block } from './ui/ShimmerSkeleton';
import ProductCardSkeleton from './ProductCardSkeleton';
import ShopLoadingSkeleton from './shop/ShopLoadingSkeleton';
import NotificationSkeleton from './notifications/NotificationSkeleton';
import { OrderDetailSkeleton, OrderListSkeleton } from './orders/OrderSkeletons';
import { pageSkeletonLayout } from './pageSkeletonRoutes';

const repeat = (count, render) => Array.from({ length: count }, (_, i) => render(i));
const panel = 'space-y-4 rounded-2xl border border-slate-200/60 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900';
const grid = 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4';

function Heading() {
  return <div className="space-y-2"><Block className="h-6 w-2/3 max-w-xs" /><Block className="h-3 w-2/5 max-w-48" /></div>;
}

function Tabs({ count = 4 }) {
  return <div className="flex gap-2">{repeat(count, i => <Block key={i} className="h-10 min-w-0 flex-1 !rounded-full" />)}</div>;
}

function Rows({ count = 5, avatar = false, image = false }) {
  return <div className={panel}>{repeat(count, i =>
    <div key={i} className="flex items-center gap-3">
      {avatar && <Block className="h-11 w-11 shrink-0 !rounded-full" />}
      {image && <Block className="h-20 w-20 shrink-0" />}
      <div className="min-w-0 flex-1 space-y-2">
        <Block className={i % 2 ? 'h-4 w-1/2' : 'h-4 w-3/4'} /><Block className="h-3 w-2/5" />
        {image && <Block className="h-6 w-16" />}
      </div>
      <Block className="h-7 w-12 sm:w-20" />
    </div>)}</div>;
}

function Fields({ count = 3 }) {
  return <div className={panel}>{repeat(count, i =>
    <div key={i} className="space-y-2"><Block className="h-3 w-1/3" /><Block className="h-12" /></div>)}
    <Block className="h-14 !rounded-2xl" /></div>;
}

function Tiles({ count = 4 }) {
  return <div className={grid}>{repeat(count, i => <div key={i} className={panel}>
    <Block className="h-4 w-1/2" /><Block className="h-7 w-3/4" /></div>)}</div>;
}

function Chart() {
  return <div className={panel}><Heading />
    <div className="flex h-36 items-end gap-2 sm:h-52">
      {['h-1/3','h-1/2','h-2/5','h-3/4','h-1/2','h-5/6','h-full'].map((h, i) =>
        <Block key={i} className={'flex-1 ' + h} />)}
    </div><Tabs count={3} /></div>;
}

function Layout({ type }) {
  switch (type) {
    case 'home': return <><Block className="h-32 sm:h-40 lg:h-44" /><Tabs /><Heading /><ProductCardSkeleton count={8} viewMode="masonry" homeFeed /></>;
    case 'shop': return <ShopLoadingSkeleton />;
    case 'stores': return <><Heading /><Tabs /><Rows count={6} avatar /></>;
    case 'discover': return <><Heading /><Block className="h-36 sm:h-56" /><ProductCardSkeleton count={8} /></>;
    case 'search': return <><Block className="h-12 !rounded-full" /><Tabs /><Rows count={3} /><ProductCardSkeleton count={4} /></>;
    case 'catalog': return <><Heading /><Tabs /><ProductCardSkeleton count={8} /></>;
    case 'product': case 'listing': return <div className="grid gap-5 md:grid-cols-2">
      <div className="space-y-3"><Block className="aspect-square max-h-[55vh] w-full" /><Tabs count={5} /></div>
      <div className="space-y-5"><Heading /><Block className="h-8 w-1/2" /><Rows count={1} avatar />
        {type === 'listing' ? <Tiles count={2} /> : <Block className="h-24" />}<Block className="h-14" /></div>
    </div>;
    case 'video': return <div className="relative mx-auto h-[85dvh] max-w-md overflow-hidden rounded-2xl bg-neutral-950">
      <div className="absolute bottom-8 left-4 w-2/3 space-y-4"><Block className="h-10 w-10 !rounded-full" /><Heading /><Block className="h-16" /></div>
      <div className="absolute bottom-24 right-4 space-y-5">{repeat(4, i => <Block key={i} className="h-10 w-10 !rounded-full" />)}</div>
    </div>;
    case 'clips': return <><Heading /><div className="grid grid-cols-3 gap-2 md:grid-cols-5">{repeat(9, i => <Block key={i} className="aspect-[9/16]" />)}</div></>;
    case 'login': case 'register': case 'reset': case 'tracking': case 'review':
      return <div className="mx-auto max-w-md space-y-5 py-6">
        {['register','reset'].includes(type) ? <Tabs count={2} /> : <Block className="h-14 w-14 !rounded-full" />}
        <Heading />{['login','register'].includes(type) && <Tabs count={2} />}
        <Fields count={type === 'register' ? 4 : type === 'login' ? 2 : 1} />
        {type === 'review' && <Block className="h-32" />}
      </div>;
    case 'cart': return <><Heading /><div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]"><Rows image count={3} /><div className="space-y-3"><Rows count={3} /><Block className="h-14" /></div></div></>;
    case 'checkout': case 'editor': case 'form': return <div className="mx-auto max-w-3xl space-y-4"><Heading />
      {type !== 'form' && <Tabs count={type === 'editor' ? 4 : 3} />}
      {type === 'checkout' && <Tabs count={2} />}<Fields count={type === 'editor' ? 5 : 4} /></div>;
    case 'payment': return <div className="mx-auto max-w-md space-y-5 py-16"><Block className="mx-auto h-20 w-20 !rounded-full" /><Rows count={2} /></div>;
    case 'orders': return <><Heading /><Tabs /><OrderListSkeleton items={4} /></>;
    case 'detail': return <OrderDetailSkeleton />;
    case 'notifications': return <><Heading /><Tabs count={3} /><NotificationSkeleton /></>;
    case 'chat': return <><Rows avatar count={1} />{repeat(6, i => <Block key={i} className={i % 2 ? 'ml-auto h-16 w-1/2' : 'h-12 w-2/3'} />)}<Block className="h-12 !rounded-full" /></>;
    case 'profile': return <><Block className="mx-auto h-24 w-24 !rounded-full" /><Heading /><Tiles count={2} /><Rows /></>;
    case 'dashboard': return <><Heading /><Tabs /><div className="lg:hidden"><Chart /></div><Tiles /><div className="hidden lg:block"><Chart /></div><Rows count={3} /></>;
    case 'charts': return <><Heading /><Tabs count={3} /><Tiles /><Chart /></>;
    case 'finance': return <><Heading /><Tiles count={3} /><Tabs /><Rows /></>;
    case 'delivery': return <><Heading /><Block className="h-52" /><Tiles count={2} /><OrderListSkeleton items={2} /></>;
    case 'shopping': case 'promo': return <><Block className="h-48" /><Heading /><Tiles count={type === 'promo' ? 3 : 2} /><Rows count={3} /></>;
    case 'settings': return <><Heading /><Tabs /><Rows count={6} /><Fields count={2} /></>;
    case 'categories': case 'tasks': return <><Heading /><Tiles count={type === 'tasks' ? 6 : 12} /></>;
    case 'people': case 'table': case 'inventory': return <><Heading /><Block className="h-11" /><Tabs />
      <Rows count={6} avatar={type === 'people'} image={type === 'inventory'} /></>;
    case 'guide': return <><Heading /><Block className="h-44" /><Rows count={5} /></>;
    case 'document': return <div className="mx-auto max-w-3xl space-y-6"><Heading />{repeat(4, i =>
      <div key={i} className="space-y-3"><Block className="h-5 w-1/3" /><Block className="h-3" /><Block className="h-3" /><Block className="h-3 w-2/3" /></div>)}</div>;
    default: return <><Heading /><Rows count={3} /></>;
  }
}

export function LoadingRows({ avatar = false, image = false, count = 3 }) {
  return <div role="status" aria-busy="true" aria-label="Chargement de la liste" className="motion-reduce:[&_*]:!animate-none">
    <Rows count={count} avatar={avatar} image={image} />
  </div>;
}

export default function RoutePageSkeleton() {
  const { pathname, search } = useLocation();
  const type = pageSkeletonLayout(pathname, search);
  return <div role="status" aria-label="Chargement du contenu" aria-busy="true" data-skeleton={type}
    className="mx-auto w-full min-w-0 max-w-7xl space-y-4 overflow-hidden px-4 py-4 sm:px-6 lg:px-8 motion-reduce:[&_*]:!animate-none">
    <div aria-hidden="true" className="space-y-4"><Layout type={type} /></div>
  </div>;
}
