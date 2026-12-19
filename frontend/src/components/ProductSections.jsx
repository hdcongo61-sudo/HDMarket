import React, { useEffect, useRef, useState } from 'react';
import ProductQuestionsSection from './ProductQuestionsSection';

export function jumpToProductSection(id) {
  const section = document.getElementById('product-section-' + id);
  if (!section) return;
  section.focus({ preventScroll: true });
  section.scrollIntoView({
    block: 'start',
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
  });
}

export default function ProductSections({ productId, focusQuestionId, focusAnswerId, mobile, commentCount, description, specifications, reviews }) {
  const [questionCount, setQuestionCount] = useState(null);
  const [active, setActive] = useState('description');
  const root = useRef(null);
  const nav = useRef(null);
  const sections = [
    ['description', 'Description', description],
    ['specifications', 'Spécifications', specifications],
    ['reviews', 'Avis', reviews, commentCount],
    ['questions', 'Questions',
      <ProductQuestionsSection key={productId + ':' + (focusQuestionId || '') + ':' + (focusAnswerId || '')} focusAnswerId={focusAnswerId} focusQuestionId={focusQuestionId} productId={productId} onCountChange={setQuestionCount} />, questionCount]
  ];

  useEffect(() => {
    const container = root.current;
    const bar = nav.current;
    const header = document.querySelector(mobile ? '.product-detail-page > header' : '.hd-main-nav');
    const targets = [...container.querySelectorAll('[data-product-section]')];
    let frame;
    let offset = 0;
    const updateActive = () => {
      let current = 'description';
      for (const section of targets) {
        if (section.getBoundingClientRect().top > offset + 4) break;
        current = section.dataset.productSection;
      }
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1 &&
          targets[targets.length - 1]?.getBoundingClientRect().top < window.innerHeight) current = 'questions';
      setActive(current);
    };
    const measure = () => {
      const top = header?.offsetHeight || 0;
      offset = top + bar.offsetHeight;
      bar.style.top = top + 'px';
      container.style.setProperty('--section-offset', offset + 'px');
      updateActive();
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        updateActive();
      });
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    [header, bar, ...targets].forEach(node => { if (node) observer?.observe(node); });
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', measure);
    };
  }, [mobile]);

  useEffect(() => {
    const button = nav.current.querySelector('[aria-current]');
    if (button) nav.current.scrollLeft = button.offsetLeft - (nav.current.clientWidth - button.offsetWidth) / 2;
  }, [active]);

  return (
    <div ref={root} className="bg-white dark:bg-neutral-950 sm:rounded-2xl">
      <nav ref={nav} aria-label="Détails du produit"
        className="product-section-menu sticky top-0 z-30 flex overflow-x-auto border-b border-gray-100 bg-white [scrollbar-width:none] dark:border-neutral-800 dark:bg-neutral-950 sm:rounded-t-2xl">
        {sections.map(([id, label, , count]) => (
          <button key={id} type="button" aria-current={active === id ? 'location' : undefined}
            aria-controls={'product-section-' + id} onClick={() => jumpToProductSection(id)}
            className={'no-ui-btn min-h-12 flex-auto shrink-0 whitespace-nowrap border-b-2 px-1 text-[11px] min-[380px]:px-2 min-[380px]:text-[13px] sm:px-3 font-semibold motion-safe:transition-colors sm:text-sm ' +
              (active === id ? 'border-orange-600 text-orange-700 dark:text-orange-300' : 'border-transparent text-neutral-600 dark:text-neutral-300')}>
            {label}
            {count != null && <span className="max-[449px]:sr-only"> ({count})</span>}
          </button>
        ))}
      </nav>
      {sections.map(([id, label, content, count]) => (
        <section key={id} id={'product-section-' + id} tabIndex={-1} data-product-section={id}
          aria-labelledby={'product-heading-' + id} style={{ scrollMarginTop: 'var(--section-offset)' }}
          className="min-w-0 border-b border-neutral-100 px-4 py-5 [overflow-wrap:anywhere] last:border-0 dark:border-neutral-800 sm:p-7">
          <h2 id={'product-heading-' + id} className="mb-4 text-lg font-black text-neutral-900 dark:text-white">{label}{count != null && ` (${count})`}</h2>
          {content}
        </section>
      ))}
    </div>
  );
}
