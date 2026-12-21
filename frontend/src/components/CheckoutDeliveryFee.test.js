import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import CheckoutDeliveryFee from './CheckoutDeliveryFee';

const render = props => renderToStaticMarkup(
  React.createElement(CheckoutDeliveryFee, { fee: 2000, formatCurrency: n => n + ' FCFA', t: (_, text) => text, ...props })
);

it('explains the full-payment waiver and restores the fee for partial payment', () => {
  const free = render({ waived: true });
  expect(free).toContain('2000 FCFA</s>');
  expect(free).toContain('>0 FCFA</strong>');
  expect(free).toContain('100 %');
  const paid = render({ waived: false });
  expect(paid).toContain('2000 FCFA</strong>');
  expect(paid).not.toContain('100 %');
});

it('avoids invented savings for pending or already-free delivery', () => {
  expect(render({ pending: true })).toContain('À confirmer');
  expect(render({ pending: true, waived: true })).not.toContain('2000 FCFA');
  expect(render({ fee: 0, waived: true })).not.toContain('100 %');
});
