// Wait until the user's intent is clearly a downward gesture. Horizontal
// carousels and upward scrolling are never captured by a sheet.
export function sheetGestureIntent(dx, dy) {
  if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return 'pending';
  return dy > 0 && dy >= Math.abs(dx) * 1.35 ? 'down' : 'cancel';
}

export function shouldDismissSheet({ distance, duration, height }) {
  const threshold = Math.min(120, Math.max(84, height * 0.22));
  return distance >= threshold || (distance >= 64 && duration > 0 && distance / duration >= 0.65);
}
