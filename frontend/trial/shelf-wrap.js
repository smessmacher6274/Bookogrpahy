export function nearestSlide(scrollLeft, width, count) {
  const last = count > 1 ? count + 1 : 0;
  return Math.max(0, Math.min(Math.round(scrollLeft / width), last));
}

export function collectionIndex(slide, count) {
  return count > 1 ? (slide + count - 1) % count : 0;
}

export function wrapDestination(scrollLeft, width, count, touching) {
  if (count < 2 || touching) return null;
  const slide = nearestSlide(scrollLeft, width, count);
  if (slide !== 0 && slide !== count + 1) return null;
  return (collectionIndex(slide, count) + 1) * width;
}

export function swipeDestination(index, count, deltaX, deltaY) {
  const horizontal = Math.abs(deltaX);
  if (count < 2 || horizontal < 32 || horizontal <= Math.abs(deltaY)) return null;
  const step = deltaX < 0 ? 1 : -1;
  return (index + step + count) % count;
}
