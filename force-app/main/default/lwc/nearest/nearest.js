/**
 * Where something let go between two places goes: the nearest of these elements that is no farther
 * from the pointer than the gap between them (in the container's style), or null. A hand can't see
 * that it let go a few pixels beside a place (CORE-6.41); nor can it mean one it can't see, scrolled
 * away or under something, so a place counts only where it shows beside the pointer.
 */
export function nearest({ clientX, clientY }, elements, container) {
  const gap = parseFloat(getComputedStyle(container).columnGap) || 0;
  let found = null;
  let least = gap;
  elements.forEach((one) => {
    const { left, right, top, bottom } = one.getBoundingClientRect();
    const away = Math.hypot(
      Math.max(left - clientX, 0, clientX - right),
      Math.max(top - clientY, 0, clientY - bottom)
    );
    if (away > least) return;
    // Half a gap inside its edge: past a rounded corner, and the shadow beside a week's times.
    const inside = (at, from, to) =>
      Math.min(Math.max(at, from + gap / 2), to - gap / 2);
    const shows = container
      .getRootNode()
      .elementFromPoint(
        inside(clientX, left, right),
        inside(clientY, top, bottom)
      );
    if (one.contains(shows)) {
      least = away;
      found = one;
    }
  });
  return found;
}
