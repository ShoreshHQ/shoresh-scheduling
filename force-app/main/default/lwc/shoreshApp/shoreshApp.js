import { LightningElement } from "lwc";
import { closeRefusal, failed, floatRefusal } from "c/shoreshErrors";

/*
 * The Shoresh tab: the page (c-shoresh-camp-setup) and nothing else but the line that says a
 * part of it stopped working (CORE-6.23). LWC hands this component every error thrown while a
 * component below it is made, drawn or wired, or while one of its handlers runs, and empties
 * the component that threw. Being outside the page, this line stays when the page itself is
 * the part that stopped.
 */

// What the person calls the part that stopped, by its component (LWC's wcStack names them, the
// failing one last). None is a camp word, so none can contradict the camp's own words.
const PART_NAMES = {
  "c-shoresh-camp-setup": "This page", // only when the page itself threw
  "c-shoresh-menu": "The menu",
  "c-shoresh-editable-table": "A table",
  "c-shoresh-schedule-grid": "The schedule grid",
  "c-shoresh-week-editor": "The schedule grid",
  "c-shoresh-rail-pop": "A menu",
  "c-shoresh-rail-picker": "A menu",
  "c-shoresh-print-menu": "A menu",
  "c-shoresh-versions": "Versions"
};
const SOME_PART = "Part of this screen";

/** The components an error was thrown in, outermost first (LWC's wcStack: "<c-a>\n\t<c-b>"). */
function componentsOf(error) {
  const stack = error && typeof error === "object" ? error.wcStack : null;
  return typeof stack === "string"
    ? stack
        .split(/\s+/)
        .map((tag) => tag.replace(/[<>]/g, ""))
        .filter(Boolean)
    : [];
}

const PAGE = "c-shoresh-camp-setup";

/**
 * What to call the part: "This page" when the page itself threw, else the innermost named part
 * it was in ("A table" for a mark inside a table), else "Part of this screen".
 */
export function partName(error) {
  const inside = componentsOf(error);
  if (inside[inside.length - 1] === PAGE) {
    return PART_NAMES[PAGE];
  }
  const named = inside
    .slice(inside.indexOf(PAGE) + 1)
    .reverse()
    .find((tag) => PART_NAMES[tag]);
  return named ? PART_NAMES[named] : SOME_PART;
}

/** What an error says: its kind and message, or the thrown value written out. */
function wordsOf(error) {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
}

/**
 * One problem: where it was thrown and what it said. An error LWC couldn't mark (frozen: no
 * wcStack) is still told apart by its words.
 */
function problemKey(error) {
  return `${componentsOf(error).join(">")}\n${wordsOf(error)}`;
}

export default class ShoreshApp extends LightningElement {
  // The page, as a list of one keyed by how many times it was opened: a new key makes a new page.
  pages = [0];
  floatingError = null;
  // The problems said while their line is up: the same one thrown again as the page redraws is
  // one problem with one code. Forgotten once the line goes (closed, or replaced by another).
  said = new Set();
  // The problem the page was last opened again for (errorCallback).
  reopened = null;

  get error() {
    return this.floatingError;
  }
  set error(message) {
    floatRefusal(this, message, this.floatingError);
    this.floatingError = message || null;
    if (!message) {
      this.said.clear();
    }
  }

  errorCallback(error) {
    const key = problemKey(error);
    if (this.said.has(key)) {
      console.error("Shoresh: the same part stopped working again.", error);
      return;
    }
    const message = failed(`${partName(error)} stopped working.`, error);
    this.error = message;
    this.said.add(key);
    // When what stopped was the page itself, or a part made while the page drew, LWC emptied
    // the whole page. It is opened again once for each problem, fresh and where the person was
    // (c/shoreshPlace), so they aren't left with a blank tab; failing the same way again, the
    // line stays and the page stays empty.
    Promise.resolve().then(() => this.reopenIfEmptied(key));
  }

  reopenIfEmptied(key) {
    const shown = this.template.querySelector("c-shoresh-camp-setup");
    if (!shown || shown.isDrawn() || this.reopened === key) {
      return;
    }
    this.reopened = key;
    this.pages = [this.pages[0] + 1];
  }

  handleCloseError() {
    closeRefusal(this, () => null);
  }
}
