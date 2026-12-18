// Only animate successful additions. Missing or offscreen cart links are common on mobile.
export function animateCartAddition(button, image) {
  // A browser animation failure must never turn a confirmed addition into a cart error.
  try {
    playCartMotion(button, image);
  } catch {
    // The button state still confirms the addition.
  }
}

function playCartMotion(button, image) {
  if (!button?.isConnected || !button.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const origin = button.getBoundingClientRect();
  const x = origin.left + origin.width / 2;
  const y = origin.top + origin.height / 2;
  if (!origin.width || y < 0 || y > window.innerHeight) return;
  const scope = button.closest('[role="dialog"]') || document;
  const target = [...scope.querySelectorAll('a[href="/cart"]')].find(link => {
    const rect = link.getBoundingClientRect();
    return rect.width && rect.height && rect.left >= 0 && rect.right <= window.innerWidth &&
      rect.top >= 0 && rect.bottom <= window.innerHeight && getComputedStyle(link).visibility === 'visible';
  });
  const pulse = element => element.animate?.(
    [{ scale: 1 }, { scale: 1.12 }, { scale: 1 }], { duration: 250, easing: 'ease-out' }
  );
  if (!target || !image) { pulse(target || button); return; }
  const destination = target.getBoundingClientRect();
  const dx = destination.left + destination.width / 2 - x;
  const dy = destination.top + destination.height / 2 - y;
  const thumb = document.createElement('img');
  thumb.alt = '';
  thumb.setAttribute('aria-hidden', 'true');
  thumb.src = image;
  thumb.className = 'pointer-events-none fixed z-[9999] h-12 w-12 rounded-full border-2 border-orange-500 bg-white object-contain shadow-lg';
  thumb.style.left = (x - 24) + 'px';
  thumb.style.top = (y - 24) + 'px';
  const flight = thumb.animate([
    { transform: 'scale(.6)', opacity: 0 },
    { transform: 'translate(0,-40px) scale(1)', opacity: 1, offset: .23 },
    { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.24)', opacity: .4 }
  ], { duration: 510, easing: 'ease-in-out', fill: 'both' });
  document.body.append(thumb);
  flight.oncancel = () => thumb.remove();
  flight.onfinish = () => {
    thumb.remove();
    if (target.isConnected) pulse(target);
  };
}
