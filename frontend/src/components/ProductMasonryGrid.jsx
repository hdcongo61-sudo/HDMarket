import React, { useEffect, useMemo, useState } from 'react';
import ProductCard from './ProductCard';
import { dedupeProducts } from '../utils/dedupeProducts';

// Column counts mirror the old `columns-2 sm:columns-3 lg:columns-4 xl:columns-5`.
const getColumnCount = (width) => {
  if (width >= 1280) return 5;
  if (width >= 1024) return 4;
  if (width >= 640) return 3;
  return 2;
};

/**
 * Masonry-style feed WITHOUT CSS multi-column: `columns-*` balances by height,
 * so items hop between columns while images load (visible flicker, and the
 * reading order runs down-then-across). Here each product is pinned to a column
 * (round-robin, left-to-right order) so nothing moves once rendered.
 */
export default function ProductMasonryGrid({
  products = [],
  mobileColumns = 2,
  onProductClick,
  className = '',
  cardProps = {}
}) {
  const [responsiveCount, setColumnCount] = useState(() =>
    typeof window === 'undefined' ? 2 : getColumnCount(window.innerWidth)
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let frame = null;
    const onResize = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        setColumnCount(getColumnCount(window.innerWidth));
      });
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const columnCount = responsiveCount === 2 && mobileColumns === 1 ? 1 : responsiveCount;
  const columns = useMemo(() => {
    // Paginated feeds can contain the same product twice (ordering shifts
    // between pages) — dedupe so React never renders duplicate keys.
    const list = dedupeProducts(products);
    const buckets = Array.from({ length: columnCount }, () => []);
    list.forEach((product, index) => {
      buckets[index % columnCount].push(product);
    });
    return buckets;
  }, [products, columnCount]);

  if (!Array.isArray(products) || products.length === 0) return null;

  return (
    <div className={`flex items-start gap-2 sm:gap-3 ${className}`.trim()}>
      {columns.map((columnProducts, columnIndex) => (
        <div key={columnIndex} className="min-w-0 flex-1">
          {columnProducts.map((product, productIndex) => (
            <div
              key={product._id || product.slug || `${columnIndex}-${productIndex}`}
              className="home-anim-fade-up mb-2 sm:mb-3"
              style={{ '--home-anim-delay': `${Math.min(productIndex, 8) * 60}ms` }}
            >
              {/* homeFeed matches the card style used on the home page's own
                  product grid (badges, favorite button, image aspect ratio) —
                  this grid used to render a denser "commerceFeed"-only style
                  that looked like a different app section. */}
              <ProductCard
                p={product}
                priority={productIndex === 0 && columnIndex < 2}
                singleColumn={columnCount === 1}
                commerceFeed
                homeFeed
                onProductClick={onProductClick}
                {...cardProps}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
