import { normalizeProductAttributes, optionPricing } from './productAttributes.js';

const toPositivePrice = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

// The visible catalog price is the lowest price among photo-linked options,
// falling back to the persisted product price when no linked option is priced.
export const getLowestOptionPricing = (productAttributes, discount) => {
  let lowest = null;
  for (const attribute of normalizeProductAttributes(productAttributes)) {
    for (const key of Object.keys(attribute.optionImages || {})) {
      if (attribute.optionOutOfStock?.[key]) continue;
      const price = optionPricing(attribute, key, discount);
      if (price && (!lowest || price.unitPrice < lowest.unitPrice)) lowest = price;
    }
  }
  return lowest;
};

export const getLowestProductPrice = ({ productAttributes = [], basePrice = 0, discount = 0 } = {}) =>
  getLowestOptionPricing(productAttributes, discount)?.unitPrice ?? toPositivePrice(basePrice);

// Match overrides by option key. Missing values inherit, including when the
// product rate is zero. Round positive currency half up, as in optionPricing.
const overrideRate = {
  $arrayElemAt: [
    { $map: {
      input: { $filter: {
        input: { $objectToArray: { $ifNull: ['$$this.optionDiscounts', {}] } },
        as: 'override',
        cond: { $eq: ['$$override.k', '$$priceEntry.k'] }
      } },
      as: 'match',
      in: '$$match.v'
    } },
    0
  ]
};
const cents = value => ({ $floor: { $add: [0.5, { $multiply: [value, 100] }] } });
const discountedEntryPrice = {
  $let: {
    vars: {
      gross: { $convert: { input: '$$priceEntry.v', to: 'double', onError: null, onNull: null } },
      rate: { $ifNull: [overrideRate, { $ifNull: ['$discount', 0] }] }
    },
    in: { $cond: [
      { $gt: ['$$gross', 0] },
      { $max: [0.01, { $divide: [
        { $floor: { $add: [0.5, { $divide: [
          { $multiply: [cents('$$gross'), { $subtract: [10000, cents('$$rate')] }] }, 10000
        ] }] } }, 100
      ] }] },
      null
    ] }
  }
};

// MongoDB expression equivalent of getLowestProductPrice. It is used before
// pagination so public price filters and sorting match the price rendered by
// ProductCard and ProductDetails, including older products without a cached
// derived price field.
export const buildPublicDisplayPriceExpression = () => ({
  $let: {
    vars: {
      linkedPrices: {
        $reduce: {
          input: { $ifNull: ['$attributes', []] },
          initialValue: [],
          in: {
            $concatArrays: [
              '$$value',
              {
                $map: {
                  input: {
                    $filter: {
                      input: {
                        $objectToArray: { $ifNull: ['$$this.optionPrices', {}] }
                      },
                      as: 'priceEntry',
                      cond: {
                        $and: [
                          { $in: [
                            '$$priceEntry.k',
                            { $map: {
                                input: { $objectToArray: { $ifNull: ['$$this.optionImages', {}] } },
                                as: 'imageEntry', in: '$$imageEntry.k'
                            } }
                          ] },
                          { $not: [{ $in: [
                            '$$priceEntry.k',
                            { $map: {
                                input: { $filter: {
                                  input: { $objectToArray: { $ifNull: ['$$this.optionOutOfStock', {}] } },
                                  as: 'stockEntry',
                                  cond: { $in: ['$$stockEntry.v', [true, 1, 'true', '1']] }
                                } },
                                as: 'stockEntry', in: '$$stockEntry.k'
                            } }
                          ] }] }
                        ]
                      }
                    }
                  },
                  as: 'priceEntry',
                  in: discountedEntryPrice
                }
              }
            ]
          }
        }
      }
    },
    in: {
      $let: {
        vars: {
          validLinkedPrices: {
            $filter: {
              input: '$$linkedPrices',
              as: 'value',
              cond: { $gt: ['$$value', 0] }
            }
          }
        },
        in: {
          $cond: [
            { $gt: [{ $size: '$$validLinkedPrices' }, 0] },
            { $min: '$$validLinkedPrices' },
            {
              $convert: {
                input: '$price',
                to: 'double',
                onError: 0,
                onNull: 0
              }
            }
          ]
        }
      }
    }
  }
});

