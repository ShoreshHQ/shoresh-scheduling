/**
 * Where something let go between two places goes: the nearest of these elements that is no farther
 * from the pointer than the gap between them (in the container's style), or null. A hand can't see
 * that it let go a few pixels beside a place (CORE-6.41).
 */
export function nearest({ clientX, clientY }, elements, container) {
  let found = null;
  let least = parseFloat(getComputedStyle(container).columnGap) || 0;
  elements.forEach((one) => {
    const { left, right, top, bottom } = one.getBoundingClientRect();
    const away = Math.hypot(
      Math.max(left - clientX, 0, clientX - right),
      Math.max(top - clientY, 0, clientY - bottom)
    );
    if (away <= least) {
      least = away;
      found = one;
    }
  });
  return found;
}
