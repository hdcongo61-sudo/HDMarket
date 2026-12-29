export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const prefersLessMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
// Only visual displacement: callers never move the real touch target.
export function magneticOffset(rect, point, max = 4) {
  if (!rect?.width || !rect?.height) return { x: 0, y: 0 };
  return {
    x: clamp((point.x - rect.left - rect.width / 2) / (rect.width / 2), -1, 1) * max,
    y: clamp((point.y - rect.top - rect.height / 2) / (rect.height / 2), -1, 1) * max
  };
}
export function motionRect(element) {
  const rect = element?.getBoundingClientRect?.();
  if (!rect || !rect.width || !rect.height) return null;
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}
export function originVariables(rect, viewport = {}) {
  const width = Math.max(1, viewport.width || 1);
  const height = Math.max(1, viewport.height || 1);
  if (!rect) return {
    '--hd-origin-x':'50%', '--hd-origin-y':'10%',
    '--hd-clip-top':'5%', '--hd-clip-right':'5%', '--hd-clip-bottom':'85%', '--hd-clip-left':'5%'
  };
  const pc = (n, total) => `${clamp(n / total * 100,0,100)}%`;
  return {
    '--hd-origin-x':pc(rect.left + rect.width / 2,width),
    '--hd-origin-y':pc(rect.top + rect.height / 2,height),
    '--hd-clip-top':pc(rect.top,height),
    '--hd-clip-right':pc(width - rect.left - rect.width,width),
    '--hd-clip-bottom':pc(height - rect.top - rect.height,height),
    '--hd-clip-left':pc(rect.left,width)
  };
}
export function swipeTilt(previous, current, max = 2.5) {
  if (!previous || !current) return 0;
  const elapsed = current.time - previous.time;
  if (elapsed <= 0 || elapsed > 160) return 0;
  const dx = current.x - previous.x;
  const dy = current.y - previous.y;
  if (Math.abs(dx) <= Math.abs(dy) * 1.2) return 0;
  return clamp(dx / elapsed * 1.7, -max, max);
}
export function holdCanConfirm(start, end, duration = 750) {
  return Boolean(start && end && start.id === end.id && end.time - start.time >= duration &&
    Number.isFinite(end.x) && Number.isFinite(end.y) && end.inside &&
    Math.hypot(end.x-start.x,end.y-start.y) <= 24);
}
