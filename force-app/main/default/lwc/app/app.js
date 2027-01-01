import { LightningElement } from "lwc";
import termsState from "@salesforce/apex/TermsGate.state";
import { focusedNow, nowhere, reasonOf } from "c/errors";

/*
 * The Shoresh Scheduling tab: the page (c-camp-setup) and nothing else but the line that says a
 * part of it stopped working (CORE-6.23). LWC hands this component every error thrown while a
 * component below it is made, drawn or wired, or while one of its handlers runs, and empties
 * the component that threw. Being outside the page, this line stays when the page itself is
 * the part that stopped. It is not one of the screens' floating refusals (errors
 * floatRefusal): a refusal never puts it away, and while it is up the refusals float above it.
 *
 * Until the camp has accepted this version of Shoresh's terms, the tab shows them instead of the
 * page (c/termsGate, CORE-6.34): to an admin, to accept; to everyone else, that Shoresh waits.
 */

// What the person calls the part that stopped, by its component (LWC's wcStack names them, the
// failing one last). None is a camp word, so none can contradict the camp's own words. Named
// without the namespace: the stack says <c-menu> here and <herecomesthe-menu> once installed.
const PART_NAMES = {
  "camp-setup": "This page", // only when the page itself threw
  menu: "The menu",
  "editable-table": "A table",
  "schedule-grid": "The schedule grid",
  "week-editor": "The schedule grid",
  "rail-pop": "A menu",
  "rail-picker": "A menu",
  "print-menu": "A menu",
  versions: "Versions"
};
export const SOME_PART = "Part of this screen";

/**
 * A component's name in the stack without our namespace: `c-menu` (or `herecomesthe-menu` once
 * installed) is `menu`. Anyone else's (`lightning-button`, `force-...`) keep theirs, so none of
 * them is ever mistaken for one of ours.
 */
function ownName(tag) {
  return tag.replace(/^(c|herecomesthe)-/, "");
}

/** The components an error was thrown in, outermost first (LWC's wcStack: "<c-a>\n\t<c-b>"). */
function componentsOf(error) {
  const stack = error && typeof error === "object" ? error.wcStack : null;
  return typeof stack === "string"
    ? stack
        .split(/\s+/)
        .map((tag) => ownName(tag.replace(/[<>]/g, "")))
        .filter(Boolean)
    : [];
}

const PAGE = "camp-setup";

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

// The most support codes the line gives in one visit to the tab. The page draws about twelve
// tables at once, and each failing its own way is its own problem; past this, a part failing
// again and again, a new way each time, can't keep writing Error Logs: the line says the same
// words with no code (a code that isn't kept is never given, CORE-6.15). The camp's org caps
// one person's logs at 50 an hour as well (ErrorLogCap).
const MOST_CODES = 20;
// How many times the person can open an emptied page again in one visit (Open again).
const MOST_REOPENS = 1;
// Room between this line and a screen's floating refusal raised above it.
const GAP = 8;

/**
 * The reason, for a page emptied with no opening left: nothing to try here but loading the tab
 * again. "Try again." becomes "Reload the page."; any other reason (Salesforce's limit, say) is
 * kept after it.
 */
function reloadInstead(why) {
  return why.startsWith("Try again.")
    ? why.replace(/^Try again\./, "Reload the page.")
    : `Reload the page. ${why}`;
}

export default class App extends LightningElement {
  // The page, as a list of one keyed by how many times it was opened: a new key makes a new page.
  pages = [0];
  // The line: { text, empty (the page is emptied), openAgain (it can be opened again) }, or null.
  line = null;
  // The problem the line says (as problemKey): the same one thrown again as the page redraws is
  // one problem with one code. A new problem replaces it; it goes with the line.
  saying = null;
  codesGiven = 0;
  reopens = 0;
  // The page itself went (LWC emptied it) and hasn't been opened again.
  pageEmptied = false;
  // How far the screens' floating refusals are raised while the line is up (its height and a gap).
  lift = 0;
  // Where the cursor goes at the next render: "line" (the line's button or words), "page".
  focusNext = null;
  // Shoresh's terms as TermsGate.state() answered (null while it is asked), or why they couldn't
  // be read. The page opens only once they are accepted.
  terms = null;
  termsProblem = "";

  connectedCallback() {
    termsState()
      .then((terms) => {
        this.terms = terms;
      })
      .catch((error) => {
        this.termsProblem = reasonOf(error);
      });
  }

  get opened() {
    return !this.termsProblem && !!this.terms && this.terms.accepted === true;
  }
  get gated() {
    return (
      !!this.termsProblem || (!!this.terms && this.terms.accepted !== true)
    );
  }

  /** The terms were accepted on this tab: the page opens, its heading focused. */
  handleAccepted(event) {
    this.terms = event.detail;
    this.focusNext = "page";
  }

  get pageStyle() {
    return this.line ? `--scheduler-float-lift: ${this.lift}px` : "";
  }
  get closable() {
    return !!this.line && !this.line.empty;
  }

  errorCallback(error) {
    const key = problemKey(error);
    if (this.saying === key || this.pageEmptied) {
      // The same problem again as the page redraws, or anything after the page itself went
      // (until it is opened again): the line already says it.
      console.error("Shoresh: a part stopped working again.", error);
      return;
    }
    this.saying = key;
    // Kept now, so each problem has its code even when several come at once (ten tables).
    let why = "Try again.";
    if (this.codesGiven < MOST_CODES) {
      this.codesGiven += 1;
      why = reasonOf(error);
    } else {
      console.error(
        "Shoresh: a part stopped working (no more codes this visit).",
        error
      );
    }
    const text = `${partName(error)} stopped working.`;
    // LWC has already emptied what threw; whether that was the whole page is asked once it is
    // done drawing. The newest problem is the one the line says.
    Promise.resolve().then(() => this.say(key, text, why));
  }

  say(key, text, why) {
    if (this.saying !== key) {
      return;
    }
    const shown = this.template.querySelector('[data-id="camp-setup"]');
    const empty = !!shown && !shown.isDrawn();
    const openAgain = empty && this.reopens < MOST_REOPENS;
    this.pageEmptied = empty;
    this.line = {
      text: `${text} ${empty && !openAgain ? reloadInstead(why) : why}`,
      empty,
      openAgain
    };
    // The cursor was in what went (the page, or the part a key or click was on): it goes to
    // the line, never to the page's top (WCAG 2.4.3). Anywhere else, it stays where it is.
    if (empty || nowhere(focusedNow())) {
      this.focusNext = "line";
    }
  }

  renderedCallback() {
    const box = this.template.querySelector('[data-id="app-line"]');
    if (box) {
      const lift = Math.ceil(box.getBoundingClientRect().height || 40) + GAP;
      if (lift !== this.lift) {
        this.lift = lift;
      }
    }
    const focus = this.focusNext;
    this.focusNext = null;
    if (focus === "line" && box) {
      const target =
        this.template.querySelector('[data-id="open-again"]') ||
        this.template.querySelector('[data-id="error"]');
      target.focus();
    } else if (focus === "page") {
      const shown = this.template.querySelector('[data-id="camp-setup"]');
      if (shown) shown.focusHeading();
    }
  }

  /** Close (the page is drawn): the line goes, and the cursor goes to the screen's heading. */
  handleCloseError() {
    this.line = null;
    this.saying = null;
    this.focusNext = "page";
  }

  /** Open again (the page was emptied): a new page, where the person was, its heading focused. */
  handleOpenAgain() {
    this.reopens += 1;
    this.line = null;
    this.saying = null;
    this.pageEmptied = false;
    this.pages = [this.pages[0] + 1];
    this.focusNext = "page";
  }
}
