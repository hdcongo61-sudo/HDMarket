import { describe, expect, it } from 'vitest';
import { schemas, validate } from '../middlewares/validate.js';
import { applyProductImageOrder, parseProductImageOrder, remapProductPhotoVariants } from './productImageOrder.js';
import { photoRatioIndex } from './productPhotoRatios.js';
import Product from '../models/productModel.js';

describe('updating a published product cover', () => {
  it('preserves the multipart order through actual validation, then reorders a Mongoose product', () => {
    const req = { body: { imageOrder: '[2,0,1]', imageDescriptions: '["Face","Dos","Détail"]' } };
    let validated = false;
    validate(schemas.productUpdate)(req, { status: () => { throw new Error('unexpected rejection'); } }, () => { validated = true; });
    expect(validated).toBe(true);
    expect(req.body.imageOrder).toBe('[2,0,1]');
    const product = new Product({
      images: ['face', 'dos', 'detail'],
      imageDescriptions: ['Face', 'Dos', 'Détail'],
      imageRatios: [1, 1.5, 0.8],
      attributes: [{
        name: 'Modèle', type: 'select', options: ['Grand', 'Petit'],
        optionImages: { grand: 2, petit: 0 },
        optionPrices: { grand: 126000, petit: 75000 },
        optionDiscounts: { grand: 10 }, optionOutOfStock: { petit: true }
      }]
    });
    const ratios = photoRatioIndex(product.images, product.imageRatios);
    applyProductImageOrder(product, parseProductImageOrder(req.body.imageOrder, product.images.length));
    product.imageRatios = ratios.ordered(product.images);
    expect(product.images.toObject()).toEqual(['detail','face','dos']);
    expect(product.imageDescriptions.toObject()).toEqual(['Détail','Face','Dos']);
    expect(product.imageRatios.toObject()).toEqual([0.8,1,1.5]);
    expect(product.attributes[0].optionImages).toEqual({ grand: 0, petit: 1 });
    expect(product.attributes[0].optionPrices).toEqual({ grand: 126000, petit: 75000 });
    expect(product.attributes[0].optionDiscounts).toEqual({ grand: 10 });
    expect(product.attributes[0].optionOutOfStock).toEqual({ petit: true });
    const reloaded = Product.hydrate(product.toObject());
    expect(reloaded.images[0]).toBe('detail');
    expect(reloaded.attributes[0].optionImages.grand).toBe(0);
  });

  it.each(['[1,1]', '[2,0]', '[null,0]', '["1",0]', '{}', 'not-json'])('rejects invalid order %s', imageOrder => {
    expect(schemas.productUpdate.validate({ imageOrder }, { stripUnknown: true }).error).toBeDefined();
  });

  it('rejects an order that no longer matches the retained and new photo count', () => {
    expect(parseProductImageOrder('[1,0]', 3)).toBeNull();
    expect(parseProductImageOrder('[2,1,0]', 2)).toBeNull();
    expect(parseProductImageOrder('[0,2,1]', 3)).toEqual([0,2,1]);
  });

  it('retains variant links when the request removes an image and changes the cover without resending variants', () => {
    const attributes = [{ name: 'Couleur', optionImages: { rouge: 0, noir: 2, gris: 1 }, optionPrices: { noir: 75000 } }];
    const retained = remapProductPhotoVariants(attributes, [0,2]);
    const product = { images: ['red','black'], imageDescriptions: ['Rouge','Noir'], attributes: retained };
    applyProductImageOrder(product, [1,0]);
    expect(product.images).toEqual(['black','red']);
    expect(product.attributes[0].optionImages).toEqual({ rouge: 1, noir: 0 });
    expect(product.attributes[0].optionPrices).toEqual({ noir: 75000 });
  });

  it('can make a newly uploaded or replaced photo the cover', () => {
    const product = { images: ['existing','edited','new'], imageDescriptions: ['Existante','Retouchée','Nouvelle'], attributes: [] };
    applyProductImageOrder(product, [2,1,0]);
    expect(product.images[0]).toBe('new');
    expect(product.imageDescriptions[1]).toBe('Retouchée');
    applyProductImageOrder(product, [1,0,2]);
    expect(product.images[0]).toBe('edited');
  });
});
