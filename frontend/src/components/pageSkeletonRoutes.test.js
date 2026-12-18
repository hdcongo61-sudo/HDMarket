import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { expect, it } from 'vitest';
import RoutePageSkeleton from './RoutePageSkeleton';
import { pageSkeletonLayout } from './pageSkeletonRoutes';

it('renders a loading layout for every declared page', () => {
  const source = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8');
  let parent = '';
  const missing = [];
  const samples = new Map();
  for (const [, path] of source.matchAll(/\bpath="([^"]+)"/g)) {
    if (path === '*') continue;
    if (path.startsWith('/')) parent = path;
    const url = (path.startsWith('/') ? path : parent + '/' + path).replace(/:\w+|\*/g, 'example');
    const type = pageSkeletonLayout(url);
    if (type === 'generic') missing.push(url);
    samples.set(type, url);
  }
  expect(missing).toEqual([]);
  expect(samples.size).toBeGreaterThan(30);
  for (const [type, url] of samples) {
    const html = renderToStaticMarkup(React.createElement(StaticRouter, { location: url }, React.createElement(RoutePageSkeleton)));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('data-skeleton="' + type + '"');
    expect(html).not.toMatch(/<(button|input|a)\b/);
  }
});

it.each([
  ['/orders/checkout', 'checkout'], ['/orders/messages', 'chat'], ['/orders/draft', 'orders'],
  ['/buy-for-me/lists', 'table'], ['/buy-for-me/orders', 'orders'], ['/parcels/new', 'checkout'],
  ['/product/my-item/edit/', 'editor'], ['/admin/users/abc/stats', 'charts'],
  ['/admin/dashboard', 'dashboard'], ['/unknown', 'generic']
])('selects the right layout for %s', (path, expected) => {
  expect(pageSkeletonLayout(path)).toBe(expected);
});
