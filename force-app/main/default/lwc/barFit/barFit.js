import { NotePlace } from "./notePlace";

/**
 * Keeps a schedule's bar (c/scheduleBar) on one line at every width (Greg 2026-12-25: "no two
 * lines"). The spaces between its groups shrink first, then the message's place, both by CSS. When
 * even that is too wide, the bar folds a step at a time, written on it as data-fold for its CSS:
 *   1: the days are a drop-down, as the week is
 *   2: the views too
 *   3: a phone: no thin lines, items close together, a message at the window's foot, and one
 *      part's name cut to what the others leave; where that hides which week it is, or all of
 *      the program's name, the view's room is less too (data-short)
 * Measured rather than set by width, because a camp's own words decide how long the bar is. Only
 * the bar's width and what is on it change the answer: never a message, or which day or view shows.
 */
const LAST = 3;

/** Whether the bar's last part ends inside it. An open menu may reach outside: it doesn't count. */
const fits = (bar) => roomLeft(bar) >= -1;

function roomLeft(bar) {
  const end = bar.lastElementChild.getBoundingClientRect().right;
  const inside = parseFloat(getComputedStyle(bar).paddingRight) || 0;
  return bar.getBoundingClientRect().right - inside - end;
}

// A name's start: "Spe…". Less than this says nothing of it, and its arrow alone shows.
const ITS_START = 24;
// A week's name cut to less than this doesn't say which week.
const WHICH_WEEK = 48;

// What a name may be wide: the part that gives way, then the week beside it (c/scheduleBar).
const GIVES = "--scheduler-bar-gives";
const WEEK = "--scheduler-bar-label-two";

const uncut = (bar) =>
  [GIVES, WEEK].forEach((names) => bar.style.removeProperty(names));

/**
 * Lets the names that go by this width have just what the rest of the bar leaves them. Answers how
 * wide a cut one is (0 is its arrow alone), Infinity when they are whole.
 */
function fill(bar, names) {
  const leftAt = (room) => {
    bar.style.setProperty(names, `${room}px`);
    return roomLeft(bar);
  };
  const whole = leftAt(window.innerWidth);
  let room = Math.max(0, Math.floor(leftAt(0)));
  if (leftAt(room) < -1) {
    // Two names go by it: half each.
    room = Math.floor(room / 2);
  }
  if (leftAt(room) > whole) {
    // An arrow alone is wider than no name at all: what that hid.
    room += Math.max(0, Math.floor(roomLeft(bar)));
  }
  if (leftAt(room) <= whole) {
    return Infinity;
  }
  if (room < ITS_START) {
    room = 0;
    leftAt(room);
  }
  return room;
}

/** Whether the week is beside the part that gives way (a camp with several programs), not that part. */
function weekIsBeside(bar) {
  const leftAt = (room) => {
    bar.style.setProperty(WEEK, `${room}px`);
    return roomLeft(bar);
  };
  const beside = leftAt(0) !== leftAt(window.innerWidth);
  bar.style.removeProperty(WEEK);
  return beside;
}

/**
 * On a phone the part whose name may be long (bar-gives) has just what the others leave, so the
 * last part is never past the edge: its name ends in "…", or shows as its arrow alone. The week
 * gives way only when that isn't enough. Answers whether the bar says enough: which week it is, and the
 * start of the program's name beside it.
 */
function giveWay(bar) {
  bar.dataset.measured = "";
  uncut(bar);
  const shown = fill(bar, GIVES);
  const enough = weekIsBeside(bar) ? ITS_START : WHICH_WEEK;
  const saysEnough = shown >= enough && fits(bar);
  if (!fits(bar)) {
    fill(bar, WEEK);
  }
  delete bar.dataset.measured;
  return saysEnough;
}

const isDrawn = (element) => element.getClientRects().length > 0;

export class BarFit {
  bar = null;
  shows = null;
  messages = new NotePlace();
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
      bar.addEventListener("barnote", this.messages.come);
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
    const held = bar.getRootNode().activeElement;
    uncut(bar);
    delete bar.dataset.short;
    let fold = 0;
    bar.dataset.fold = fold;
    while (fold < LAST && !fits(bar)) {
      fold += 1;
      bar.dataset.fold = fold;
    }
    if (fold === LAST && !giveWay(bar)) {
      bar.dataset.short = "";
      giveWay(bar);
    }
    this.keepFocus(held);
  }

  /** What had focus was folded away, or unfolded: focus goes to what stands in its place now. */
  keepFocus(held) {
    const part = held?.closest(".bar-part");
    if (!part || !this.bar.contains(part) || isDrawn(held)) {
      return;
    }
    const places = [
      ...part.querySelectorAll(
        '.bar-folded, .bar-group > [aria-pressed="true"]'
      )
    ];
    places.find(isDrawn)?.focus();
  }

  stop() {
    this.observer?.disconnect();
    this.bar?.removeEventListener("barnote", this.messages.come);
    this.bar = null;
  }
}
