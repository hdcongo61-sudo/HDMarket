import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import ProductSections from './ProductSections';

vi.mock('./ProductQuestionsSection', () => ({ default: () => 'Question form' }));

it.each([true, false])('shows all product sections without a click (mobile = %s)', mobile => {
  const html = renderToStaticMarkup(React.createElement(ProductSections, {
    mobile, productId: 'example', commentCount: 3,
    description: 'Description content', specifications: 'Specification content', reviews: 'Review content'
  }));
  expect([...html.matchAll(/data-product-section="([^"]+)"/g)].map(match => match[1]))
    .toEqual(['description', 'specifications', 'reviews', 'questions']);
  for (const id of ['description', 'specifications', 'reviews', 'questions']) {
    expect(html).toContain('aria-controls="product-section-' + id + '"');
    expect(html).toContain('id="product-section-' + id + '"');
  }
  expect(html).toMatch(/Description content.*Specification content.*Review content.*Question form/s);
});
