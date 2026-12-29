import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import StaffProfileHeader from './StaffProfileHeader';
import TaobaoProfileHeader from './TaobaoProfileHeader';

vi.mock('../../hooks/useRecentlyViewed', () => ({ default: () => ({ items: [] }) }));
vi.mock('../../context/FavoriteContext', async () => ({
  default: (await import('react')).createContext({ favorites: [] })
}));
const render = element => renderToStaticMarkup(React.createElement(MemoryRouter, null, element));
const header = accountType => render(React.createElement(TaobaoProfileHeader, {
  user: { name: 'Marie', accountType },
  stats: { orders: { purchases: { totalCount: 13 }, sales: { totalCount: 42 } } },
  formatNumber: String, profileCompletionPercent: 100, onTab: () => {}
}));

it('shows staff management without a buyer panel', () => {
  const html = render(React.createElement(StaffProfileHeader, { user: { name: 'Marie' }, label: 'Administrateur' }));
  expect(html).toContain('href="/admin"');
  expect(html).not.toContain('commandes');
});
it('uses seller links and sales counts for shops', () => {
  const html = header('shop');
  expect(html).toContain('href="/seller/orders/all"');
  expect(html).toContain('>42<');
  expect(html).not.toContain('href="/orders');
});
it('keeps purchases and buyer navigation on personal profiles', () => {
  const html = header('person');
  expect(html).toContain('href="/orders"');
  expect(html).toContain('>13<');
  expect(html).not.toContain('href="/seller/orders');
});
