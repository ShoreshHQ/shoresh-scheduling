/**
 * Keeps a schedule's bar (c/scheduleBar) on one line at every width (Greg 2026-12-25: "no two
 * lines"). The spaces between its groups shrink first, then the message's place, both by CSS. When
 * even that is too wide, the bar folds a step at a time, written on it as data-fold for its CSS:
 *   1: the days are a drop-down, as the week is
 *   2: the views too
 *   3: a phone: no thin lines, items close together, and a message at the window's foot
 * Measured rather than set by width, because a camp's own words decide how long the bar is. Only
 * the bar's width and what is on it change the answer: never a message, or which day or view shows.
 */
const LAST = 3;

/** Whether the bar's last part ends inside it. An open menu may reach outside: it doesn't count. */
function fits(bar) {
  const end = bar.lastElementChild.getBoundingClientRect().right;
  const inside = parseFloat(getComputedStyle(bar).paddingRight) || 0;
  return end <= bar.getBoundingClientRect().right - inside + 1;
}

export class BarFit {
  bar = null;
  shows = null;
  observer =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => this.fit())
      : null;

  /** On each redraw: the bar, and words for what is on it (they change when it must be measured). */
  watch(bar, shows) {
    if (bar === this.bar && shows === this.shows) {
      return;
    }
    if (bar !== this.bar) {
      this.stop();
      this.bar = bar;
      this.observer?.observe(bar);
      // The words are wider or narrower once their font has come.
      document.fonts?.ready.then(() => this.fit());
    }
    this.shows = shows;
    this.fit();
  }

  fit() {
    const { bar } = this;
    if (!bar) {
      return;
    }
    let fold = 0;
    bar.dataset.fold = fold;
    while (fold < LAST && !fits(bar)) {
      fold += 1;
      bar.dataset.fold = fold;
    }
  }

  stop() {
    this.observer?.disconnect();
    this.bar = null;
  }
}
