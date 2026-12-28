import { LightningElement, api } from "lwc";
import { campWorkbookSheets } from "c/lists";
import { downloadWorkbook, fileNameOf } from "c/download";
import { ShowToastEvent } from "lightning/platformShowToastEvent";
import { reasonOf } from "c/errors";
import { passOnSaving } from "c/savingNow";
import { menuSections, screenLabels } from "c/screens";
import { FIELD } from "c/schema";
import { campTimeZoneOf, realDivisionsOf } from "c/importEngine";
import getTable from "@salesforce/apex/RootsController.getTable";
import {
  MELD_REST,
  glimpseOf,
  nameWidth,
  pictureSize,
  readCamp,
  restOf,
  smallOf,
  spokenName
} from "c/rootsFaces";
import { createMotion, smooth, W_MOVE } from "c/motion";
import { looksOf } from "c/rootsLooks";
import { showWithSeats } from "./seats";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const COARSE_POINTER = "(pointer: coarse)";
// Hover intent: a meld opens when the pointer rests on it, and closes a moment after it leaves.
const OPEN_AFTER = 170;
const CLOSE_AFTER = 300;
// The fan unfolds card after card.
const STAGGER = 38;
// At rest a meld lies slightly fanned: its front card, and the tops of the two behind it.
const REST_FAN = [
  [0, 0, 0],
  [-4, -1, -1.1],
  [3, -2, 0.9]
];
const GAP = 14;
// The least a card behind the front one shows of itself at rest (px).
const MIN_STRIP = 25;
const KEYS_NEXT = new Set(["ArrowRight", "ArrowDown"]);
const KEYS_MOVE = new Set(["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]);
// A meld settles as a card from the hand lands on it (the mock-up's nudge).
const NUDGE = 950;
const isHand = (key) => typeof key === "string" && key.startsWith("hand:");

// What starts the key of a question a batch from another system kept (IncomingBatch), and the key
// of its closing line when more didn't fit (IncomingQuestions.MORE_KEY).
const INCOMING = "incoming|";
const MORE = `${INCOMING}more`;

/**
 * How many questions an import kept for later (Import__c.Open__c, JSON); 0 if none or unreadable.
 * A batch's closing line that more couldn't be kept (API-6.7) is shown, not counted.
 */
function openQuestions(text) {
  return questionList(text).filter((q) => !(q && q.key === MORE)).length;
}

/** The import's open questions, [{ key, title }] (none when unreadable). */
function questionList(text) {
  if (!text) {
    return [];
  }
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Roots, the home screen: the canasta table (wiki decisions 60 to 68, approved 2026-10-24; repo
 * ADR 0020). Three melds, one per menu section (Camp; Activities & Events; Schedules), lie on a calm
 * table over the living dot field, each slightly fanned. Resting the pointer on a meld (or tabbing
 * into it) fans it open while the others ease aside; every card's face is drawn from the camp's own
 * data. A card opens its real screen: the page grows the screen out of the card (travel, below),
 * and coming back to Roots shrinks it home to the same card, with the cursor on it. All motion is
 * one continuous, interruptible model (c/motion); with reduced motion asked for, nothing
 * moves.
 *
 * Along the bottom lies the hand (slice R2, c-roots-hand): what needs a look in this camp
 * (c/rootsLooks), each card opening the exact thing, grown out of the card. The hand
 * changes only while Roots is shown and still (never behind a screen or mid-journey), once the
 * table's request for this showing is back: so what was dealt with on another screen is played
 * onto its meld as Roots comes back, and anything new is dealt in. The camp's workbook tools
 * (Import last year, Download worksheet, a workbook import, Undo last import) sit under it.
 *
 * Fires: navigate { screen, fromCard?, weekId?, setId?, specialItemId? }; imported;
 * undoimport { importId, files }
 */
export default class Roots extends LightningElement {
  downloading = false;
  // The last import's questions from another system, open under its row.
  showIncoming = false;
  /** The season setup from SeasonSetupController. */
  @api setup;
  @api terms;
  /** An archived season (WEEK-1.10): its worksheet downloads, but nothing is imported. */
  @api readOnly = false;
  /** From setupRules.setupProblems: [{ key, screen, kind, name, why, of }]. */
  @api
  get problems() {
    return this._problems;
  }
  set problems(value) {
    this._problems = value || [];
    this.refreshHand();
  }

  _problems = [];
  /** The hand's cards (c/rootsLooks), as last handed to it. */
  hand = [];
  handSig = "";
  /** The table's request for this showing is back (or failed): the hand may change. */
  tableRead = false;
  /** The last table read, for the hand when a later read fails (nothing is played away then). */
  handTable = null;
  handTableSeason = null;

  /** What the table draws beyond the setup (RootsController.getTable), once read. */
  table = null;
  /** Each shrunk card's picture size (0: its full glimpse). Reactive: a card changes over once. */
  pics = {};
  /** The card a screen is growing out of or shrinking into (its face rides on the sheet). */
  travelKey = null;

  _active = false;
  /** The season's setup the table was last read beside. */
  readSetup = null;
  reading = 0;
  motion = createMotion();
  built = false;
  melded = [];
  cw = 260;
  ch = 186;
  hoverMeld = null;
  cancelIntent = null;
  mediaReduced;
  mediaCoarse;
  resizer;
  faceCache = new Map();
  faceCamp = null;
  campOf = null;
  /** Each pile's order at rest ({ meldKey: [card keys] }), taken once per showing and season. */
  restSnap = null;
  restSeason = null;
  restFailed = false;
  settling = false;

  /** True while Roots is the screen shown: it reads its table each time it is shown, and again with the season. */
  @api
  get active() {
    return this._active;
  }
  set active(value) {
    const was = this._active;
    this._active = !!value;
    if (this._active && !was) {
      // Roots is drawn anew: its piles take their order again from this showing's table.
      this.restSnap = null;
      this.readTable();
    }
  }

  connectedCallback() {
    if (typeof window.matchMedia === "function") {
      this.mediaReduced = window.matchMedia(REDUCED_MOTION);
      this.mediaCoarse = window.matchMedia(COARSE_POINTER);
    }
    window.addEventListener("resize", this.onWindowResize);
  }

  disconnectedCallback() {
    window.removeEventListener("resize", this.onWindowResize);
    this.resizer?.disconnect();
    this.resizer = undefined;
    this.motion.stop();
    this.motion = createMotion();
    this.built = false;
  }

  renderedCallback() {
    // The page read the season again while Roots is shown (an Undo or an import pressed here, a
    // guess confirmed), or another season was chosen: its table may have changed with it.
    if (this._active && this.setup !== this.readSetup) {
      this.readTable();
    }
    if (!this.built) {
      this.build();
    }
  }

  get reduced() {
    return !!this.mediaReduced?.matches;
  }

  get coarse() {
    return !!this.mediaCoarse?.matches;
  }

  /** The screen's heading takes the cursor (the page calls this when Roots opens). */
  @api
  focusHeading() {
    const heading = this.template.querySelector("[data-heading]");
    if (heading) {
      heading.focus();
    }
  }

  // ---------- the one request ----------

  async readTable() {
    const seasonId = this.setup?.season?.Id || null;
    this.readSetup = this.setup;
    this.tableRead = false;
    if (!seasonId) {
      this.tableRead = true;
      this.refreshHand();
      return;
    }
    const mine = ++this.reading;
    if (this.restSeason !== seasonId) {
      // Another camp's season: its piles are drawn anew.
      this.restSnap = null;
    }
    try {
      showWithSeats(seasonId, await getTable({ seasonId }), (table) => {
        if (mine === this.reading) {
          this.table = table;
          this.settlePiles(seasonId);
          this.handTable = table;
          this.handTableSeason = seasonId;
          this.tableRead = true;
          this.refreshHand();
        }
      });
    } catch (e) {
      // The table still draws everything the setup holds; the schedule cards show their
      // outlines, and the director is told why the rest is missing (never silently).
      if (mine === this.reading) {
        this.table = null;
        this.settlePiles(seasonId, true);
        this.tableRead = true;
        this.refreshHand();
        this.dispatchEvent(
          new ShowToastEvent({
            title: "Roots could not read your schedules",
            message: reasonOf(e),
            variant: "error"
          })
        );
      }
    }
  }

  /**
   * The order each pile rests in, taken from the table once per showing (and season), never again
   * while Roots stays shown: a card must not jump under someone's eyes (ADR 0020 choice 2). The
   * pile is drawn before the table arrives, so the one re-order that follows is made at once, not
   * as a glide: nothing is seen moving, and no card is left part-way. A read that failed settles
   * nothing for good: a later good read in the same showing still does.
   */
  settlePiles(seasonId, failed = false) {
    if (this.restSnap && !this.restFailed) {
      return;
    }
    const camp = this.camp;
    this.restSeason = seasonId;
    this.restFailed = failed;
    this.restSnap = Object.fromEntries(
      Object.keys(MELD_REST).map((key) => [key, restOf(key, camp)])
    );
    let moved = false;
    this.melded.forEach((meld) => {
      const next = this.restSnap[meld.key] || meld.rest;
      moved = moved || next.join() !== meld.rest.join();
      meld.rest = next;
    });
    if (moved && !this.travelKey) {
      // A meld held open is fanned by its cards' places, not the pile's order: it moves as usual.
      this.settling = !this.melded.some((meld) => meld.open);
      try {
        this.layout();
      } finally {
        this.settling = false;
      }
    }
  }

  // ---------- what the template shows ----------

  /** The camp as the faces draw it, read again only when the setup or the table changes. */
  get camp() {
    if (
      this.campOf?.setup !== this.setup ||
      this.campOf?.table !== this.table
    ) {
      this.campOf = {
        setup: this.setup,
        table: this.table,
        camp: readCamp(this.setup, this.table)
      };
    }
    return this.campOf.camp;
  }

  get labels() {
    return screenLabels(this.terms);
  }

  /** The menu's three sections, in its order, each card in the camp's words. */
  get melds() {
    const camp = this.camp;
    if (camp !== this.faceCamp) {
      this.faceCamp = camp;
      this.faceCache = new Map();
    }
    const terms = this.terms;
    return menuSections(terms, true)
      .filter((section) => section.title)
      .map((section) => ({
        key: section.key,
        title: section.title,
        door: section.door ? section.door.key : null,
        cards: section.items
          .filter((item) => !item.disabled)
          .map((item) => {
            const f = this.pics[item.key] || 0;
            const small = smallOf(item.key, camp, terms);
            return {
              key: item.key,
              label: item.label,
              spoken: spokenName(item.key, item.label, camp, terms, small),
              small,
              glimpse: this.faceOf(item.key, camp, f)
            };
          })
      }));
  }

  faceOf(key, camp, f) {
    const id = `${key}|${f}`;
    if (!this.faceCache.has(id)) {
      this.faceCache.set(id, glimpseOf(key, camp, f));
    }
    return this.faceCache.get(id);
  }

  /** The card a screen travels to or from, worn by the sheet. */
  get travelCard() {
    if (!this.travelKey || isHand(this.travelKey)) {
      return null;
    }
    for (const meld of this.melds) {
      const card = meld.cards.find((c) => c.key === this.travelKey);
      if (card) {
        return card;
      }
    }
    return null;
  }

  /** The hand card a screen travels to or from. */
  get travelHand() {
    return isHand(this.travelKey)
      ? this.hand.find((c) => c.key === this.travelKey) || null
      : null;
  }

  get travelPic() {
    return (this.pics[this.travelKey] || 0) > 0 ? "true" : null;
  }

  // ---------- the hand ----------

  /**
   * The hand anew, when it may change: Roots shown, no journey under way, and this showing's table
   * read. A season read of another camp's table is never mixed in (handTable is this season's).
   */
  refreshHand() {
    if (!this._active || this.travelKey || !this.tableRead || !this.terms) {
      return;
    }
    const seasonId = this.setup?.season?.Id || null;
    const table =
      this.handTable && this.handTableSeason === seasonId
        ? this.handTable
        : null;
    const openable = this.melds.flatMap((m) => [
      m.door,
      ...m.cards.map((c) => c.key)
    ]);
    const next = looksOf({
      problems: this._problems,
      setup: this.setup,
      table,
      terms: this.terms,
      openable: openable.filter(Boolean)
    });
    const sig = JSON.stringify(next);
    if (sig !== this.handSig) {
      this.handSig = sig;
      this.hand = next;
    }
  }

  /** Whether a card may still come: seats not read yet, or that couldn't be (seats.js). */
  get handWaits() {
    return !!(this.table?.seatsComing || this.table?.seatsUnread);
  }

  get handEl() {
    return this.template.querySelector('[data-id="roots-hand"]');
  }

  /** A hand card: the exact thing it is about, grown out of the card. */
  handleHandOpen(event) {
    const card = this.hand.find((c) => c.key === event.detail.key);
    if (!card) {
      return;
    }
    this.dispatchEvent(
      new CustomEvent("navigate", {
        detail: { ...card.nav, screen: card.screen, fromCard: card.key }
      })
    );
  }

  /** Where a meld's front card is, for a hand card played onto it. */
  playTo = (meldKey) => {
    const meld = this.melded.find((m) => m.key === meldKey);
    const front = meld && (meld.rest[0] || meld.cards[0]?.key);
    const pose = front ? this.cardPose(front) : null;
    return pose ? { x: pose.x, y: pose.y, w: pose.w, r: pose.r } : null;
  };

  /** A card from the hand landed on its meld: the stack settles. */
  handleLanded(event) {
    const meld = this.melded.find((m) => m.key === event.detail.meld);
    const front = meld?.cards.find((c) => c.key === meld.rest[0]);
    if (!front || this.reduced) {
      return;
    }
    front.b.removeAttribute("data-nudge");
    front.b.setAttribute("data-nudge", "");
    if (front.cancelNudge) {
      front.cancelNudge();
    }
    front.cancelNudge = this.motion.after(NUDGE, () =>
      front.b.removeAttribute("data-nudge")
    );
  }

  /**
   * The hand card with the cursor was played away and none is left: the cursor goes to its meld's
   * front card, the meld resting closed (as after Escape) so the card lands where it was aimed;
   * the meld opens when the cursor moves on.
   */
  handleLeftFocus(event) {
    const meld = this.melded.find((m) => m.key === event.detail.meld);
    const front =
      meld && (meld.cards.find((c) => c.key === meld.rest[0]) || meld.cards[0]);
    if (front) {
      meld.held = front.b;
      front.b.focus({ preventScroll: true });
    }
  }

  /** Setup screens' rows, for whether the camp has any setup yet. */
  rowsFor(key) {
    const programs = (this.setup && this.setup.programs) || [];
    const divisions = programs.flatMap((entry) => entry.divisions || []);
    switch (key) {
      case "groups":
        return divisions.flatMap((d) => d.groups || []);
      case "divisions":
        // DIV-1.1: a holding record is no division.
        return programs.flatMap((entry) => realDivisionsOf(entry));
      case "timeBlocks":
        return programs.flatMap((entry) => entry.timeBlocks || []);
      default:
        return [];
    }
  }

  /**
   * Whether the camp has any setup yet: divisions, groups or time blocks (desktop
   * campHasSetupData, the required areas). An empty camp sees "Import last year" as the first
   * thing to do (desktop SeedScreen.jsx); once it has data the import recedes to a quiet
   * "Re-import last year", still reachable (desktop navSections.js ADMIN_MENU_ITEMS).
   */
  get editable() {
    return !this.readOnly;
  }
  get offersImport() {
    return this.editable && this.campIsEmpty;
  }
  get offersReimport() {
    return this.editable && this.campHasData;
  }
  get offersUndoImport() {
    return this.editable && !!this.lastImport;
  }
  get campHasData() {
    return ["divisions", "groups", "timeBlocks"].some(
      (key) => this.rowsFor(key).length > 0
    );
  }

  get campIsEmpty() {
    return !this.campHasData;
  }

  /** The last import's row: asks for more room beside the buttons while it holds the questions button. */
  get lastImportClass() {
    return this.lastImport && this.lastImport.open
      ? "last-import last-import_open"
      : "last-import";
  }

  /**
   * The season's last import that stands: "Last import: <files>", and <when> under it (the
   * whole line, "Last import: <files>, <when>", when the pointer rests on it).
   */
  get lastImport() {
    const last = this.setup && this.setup.lastImport;
    if (!last) {
      return null;
    }
    // On the camp's clock (CORE-6.11).
    const when = new Date(last.CreatedDate).toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: campTimeZoneOf(this.setup.season)
    });
    const what = `Last import: ${last[FIELD.Import.Files] || "a file"}`;
    const open = openQuestions(last[FIELD.Import.Open]);
    const questions = questionList(last[FIELD.Import.Open]);
    return {
      id: last.Id,
      files: last[FIELD.Import.Files],
      what,
      when,
      line: `${what}, ${when}`,
      // docs/import/review.md INGEST-5.5: the questions it kept for later wait here.
      open,
      openLabel: `${open} import ${open === 1 ? "question" : "questions"} left`,
      // API-2.2, 4.1: a batch from another system has no file to reopen: its questions are
      // shown here, for a person to settle where the camper or choice lives.
      incoming:
        open > 0 &&
        questions.every((q) => String(q && q.key).startsWith(INCOMING)),
      questions: questions.map((q, i) => ({ key: `${i}`, title: q && q.title }))
    };
  }

  /** Answer the last import's open questions: Import last year opens on them. */
  handleOpenQuestions() {
    if (this.lastImport.incoming) {
      this.showIncoming = !this.showIncoming;
      return;
    }
    this.dispatchEvent(
      new CustomEvent("navigate", {
        detail: { screen: "import", resumeImport: this.lastImport.id }
      })
    );
  }

  // ---------- doing ----------

  /** A card: its real screen, grown out of the card (the page runs the travel). */
  handleCardClick(event) {
    const key = event.currentTarget.dataset.card;
    this.dispatchEvent(
      new CustomEvent("navigate", { detail: { screen: key, fromCard: key } })
    );
  }

  /** A door (the Schedules title), or Import last year: that screen. */
  handleOpen(event) {
    this.dispatchEvent(
      new CustomEvent("navigate", {
        detail: { screen: event.currentTarget.dataset.screen }
      })
    );
  }

  handleUndoImport() {
    this.dispatchEvent(
      new CustomEvent("undoimport", {
        detail: { importId: this.lastImport.id, files: this.lastImport.files }
      })
    );
  }

  /** A screen in here is saving: the page hears it (c/savingNow, CORE-6.39). */
  passOnSaving(event) {
    passOnSaving(this, event);
  }

  /** A camp workbook was imported or undone: the page reloads the season. */
  handleImported() {
    this.dispatchEvent(new CustomEvent("imported"));
  }

  /**
   * The whole camp in one workbook (slice 4c part C): a sheet per setup list, in the layout each
   * screen imports, plus location types, camp words, weeks, and the weeks each item runs in.
   */
  async handleDownloadWorkbook() {
    if (this.downloading) {
      return;
    }
    this.downloading = true;
    try {
      await downloadWorkbook(
        this,
        campWorkbookSheets(this.setup, this.terms),
        fileNameOf(`${this.setup.season.Name} - worksheet`)
      );
    } catch (e) {
      this.dispatchEvent(
        new ShowToastEvent({
          title: "The worksheet could not be downloaded",
          message: reasonOf(e),
          variant: "error"
        })
      );
    } finally {
      this.downloading = false;
    }
  }

  // ---------- the table: building it and its motion ----------

  get tableEl() {
    return this.template.querySelector('[data-id="table"]');
  }

  /** Finds the melds and cards on the page and starts following them (once they are drawn). */
  build() {
    const table = this.tableEl;
    if (!table) {
      return;
    }
    const roots = [...this.template.querySelectorAll("[data-meld]")];
    if (!roots.length) {
      return;
    }
    this.built = true;
    const sections = this.melds;
    this.melded = roots.map((root, mi) => {
      const section = sections.find((s) => s.key === root.dataset.meld);
      const label = root.querySelector("[data-label]");
      const spread = root.querySelector("[data-spread]");
      const cards = [...root.querySelectorAll("[data-card]")].map((b) => {
        const card = { key: b.dataset.card, b, pos: null, picF: null };
        this.motion.track(
          `card:${card.key}`,
          (v) => this.applyCard(card, v),
          W_MOVE
        );
        return card;
      });
      const meld = {
        key: root.dataset.meld,
        mi,
        root,
        label,
        spread,
        cards,
        rest:
          this.restSnap?.[root.dataset.meld] ||
          MELD_REST[root.dataset.meld] ||
          [],
        restLabels: (section?.cards || [])
          .filter((c) => (MELD_REST[root.dataset.meld] || []).includes(c.key))
          .map((c) => c.label),
        open: false,
        cancelClose: null
      };
      this.motion.track(`label:${meld.key}`, (v) => {
        label.style.transform = `translate(${(v.x - (label._w || 0) / 2).toFixed(2)}px, ${(v.y - 12).toFixed(2)}px)`;
      });
      return meld;
    });
    if (typeof ResizeObserver === "function") {
      this.resizer = new ResizeObserver(() => this.layout());
      this.resizer.observe(table);
      // The worksheet bar changing (an import opened in it), or the hand taking cards in or
      // going calm, changes what the window leaves the table (fitTable).
      const tools = this.template.querySelector('[data-id="tools"]');
      if (tools) {
        this.resizer.observe(tools);
      }
      if (this.handEl) {
        this.resizer.observe(this.handEl);
      }
    }
    this.fit();
    this.layout();
  }

  /** Roots is as tall as the window leaves it (the table is the screen; nothing scrolls past it). */
  fit() {
    const root = this.template.querySelector('[data-id="roots"]');
    const room = this.room();
    if (root && room) {
      root.style.minHeight = `${Math.max(520, Math.round(room))}px`;
    }
  }

  /** The height the window leaves Roots below the page's header (0 while Roots is not shown). */
  room() {
    const root = this.template.querySelector('[data-id="roots"]');
    if (!root || !root.getClientRects().length) {
      return 0;
    }
    const top = root.getBoundingClientRect().top + (window.scrollY || 0);
    return Math.max(0, (window.innerHeight || 0) - Math.max(0, top) - 12);
  }

  onWindowResize = () => {
    this.fit();
    this.layout();
  };

  // Hover intent: a meld opens when the pointer rests on it; the table never has to stand still
  // first, since whatever is moving bends toward the new layout.
  handleMeldOver(event) {
    if (this.coarse) {
      return;
    }
    const meld = this.meldOf(event.currentTarget);
    if (!meld) {
      return;
    }
    this.hoverMeld = meld;
    if (this.cancelIntent) {
      this.cancelIntent();
    }
    if (meld.open) {
      if (meld.cancelClose) {
        meld.cancelClose();
      }
      return;
    }
    this.cancelIntent = this.motion.after(OPEN_AFTER, () => {
      if (this.hoverMeld === meld) {
        this.openMeld(meld, { again: true });
      }
    });
  }

  handleMeldOut(event) {
    const meld = this.meldOf(event.currentTarget);
    if (!meld || meld.root.contains(event.relatedTarget)) {
      return;
    }
    if (this.hoverMeld === meld) {
      this.hoverMeld = null;
    }
    if (meld.cancelClose) {
      meld.cancelClose();
    }
    meld.cancelClose = this.motion.after(CLOSE_AFTER, () => {
      if (this.hoverMeld !== meld && !meld.root.contains(this.focused())) {
        this.closeMeld(meld);
      }
    });
  }

  handleMeldFocusIn(event) {
    const meld = this.meldOf(event.currentTarget);
    if (meld) {
      // The cursor moved on from the card Escape left it on (Tab, say): that is moving it, so
      // the meld opens again and the card it lands on shows (WCAG 2.4.7, 2.4.11).
      this.openMeld(meld, {
        again: !!meld.held && event.target !== meld.held
      });
    }
  }

  handleMeldFocusOut(event) {
    const meld = this.meldOf(event.currentTarget);
    if (meld && !meld.root.contains(event.relatedTarget)) {
      meld.held = false;
      this.closeMeld(meld);
    }
  }

  /** Arrows move between a meld's cards; Escape closes it, the cursor on its front card. */
  handleMeldKeydown(event) {
    const meld = this.meldOf(event.currentTarget);
    if (!meld) {
      return;
    }
    if (event.key === "Escape" && meld.open) {
      const front =
        meld.cards.find((c) => c.key === meld.rest[0]) || meld.cards[0];
      // The cursor stays in the meld, on its front card, and the meld rests closed until the
      // cursor moves again (held: the card it was left on).
      meld.held = front?.b || null;
      meld.open = false;
      meld.root.removeAttribute("data-open");
      this.layout();
      front?.b.focus({ preventScroll: true });
      event.preventDefault();
      return;
    }
    if (!KEYS_MOVE.has(event.key)) {
      return;
    }
    const at = meld.cards.findIndex((c) => c.b === this.focused());
    if (at < 0) {
      return;
    }
    const step = KEYS_NEXT.has(event.key) ? 1 : -1;
    const next =
      meld.cards[(at + step + meld.cards.length) % meld.cards.length];
    this.openMeld(meld, { again: true });
    next.b.focus({ preventScroll: true });
    event.preventDefault();
  }

  focused() {
    return this.template.activeElement || null;
  }

  meldOf(root) {
    return this.melded.find((m) => m.root === root);
  }

  /** again: the pointer rested on it or an arrow moved the cursor (a meld Escape closed opens). */
  openMeld(meld, { again = false } = {}) {
    if (meld.cancelClose) {
      meld.cancelClose();
    }
    if (again) {
      meld.held = false;
    }
    if (meld.open || meld.held) {
      return;
    }
    this.melded.forEach((other) => {
      if (other === meld || !other.open) {
        return;
      }
      const holds = other.root.contains(this.focused());
      // The pointer resting on another meld wins over a cursor left in this one (after coming
      // home, say): the cursor lets go rather than stay on a card that steps aside.
      if (holds && again) {
        this.focused().blur();
      }
      if (!holds || again) {
        other.open = false;
        other.root.removeAttribute("data-open");
      }
    });
    meld.open = true;
    meld.root.setAttribute("data-open", "");
    this.layout(true);
  }

  closeMeld(meld) {
    // While a screen is grown over the table, the table holds still behind it.
    if (!meld.open || this.travelKey) {
      return;
    }
    meld.open = false;
    meld.root.removeAttribute("data-open");
    this.layout();
    if (this.hoverMeld && this.hoverMeld !== meld) {
      this.handleMeldOver({ currentTarget: this.hoverMeld.root });
    }
  }

  // ---------- geometry (the approved mock-up's layout) ----------

  /** Where every card and label goes for the melds as they are (one open, or all at rest). */
  layout(stagger = false) {
    const table = this.tableEl;
    if (!table || !this.melded.length) {
      return;
    }
    const Wt = table.clientWidth;
    const Ht = table.clientHeight;
    if (!Wt || !Ht) {
      return;
    }
    // Never smaller than 248: the glimpse's 11 px words stay 11 px on a front card.
    const cw = Math.round(Math.max(248, Math.min(300, Wt * 0.25)));
    const ch = Math.round(cw * 0.72);
    this.cw = cw;
    this.ch = ch;
    table.style.setProperty("--cw", `${cw}px`);
    table.style.setProperty("--ch", `${ch}px`);
    const fan = Math.round(ch * 0.17);
    this.fitTable(cw, ch, Wt, fan);
    const open = this.melded.find((m) => m.open);
    // As large as the width lets them, smaller only when the table is too short for a meld at
    // rest exactly (the same need fitTable gives the table), so the spare room goes before the cards.
    const restS = restScale(ch, fan, Ht, Math.min(1, (Wt / 3 - 20) / cw));
    // A stepped-aside meld is small, but never so small that its cards' names (11.5 px) are cut.
    const longest = Math.max(
      1,
      ...this.melded.flatMap((m) => m.restLabels.map((l) => nameWidth(l)))
    );
    const sideS = Math.max(restS * 0.46, (longest * 11.5 + 4) / (cw - 28));
    const sideW = cw * sideS + 36;
    let region = null;
    if (open) {
      // The closed melds step aside into one column on each side that has any (two, stacked, when
      // the open meld is at an end), so the open meld keeps the width its words need.
      const nL = open.mi ? 1 : 0;
      const nR = open.mi < this.melded.length - 1 ? 1 : 0;
      const x0 = 18 + nL * sideW;
      const x1 = Wt - 18 - nR * sideW;
      const n = open.cards.length;
      let best = null;
      for (let rows = 1; rows <= 3; rows++) {
        const cols = Math.ceil(n / rows);
        if (rows > 1 && cols * (rows - 1) >= n) {
          continue;
        }
        const vg = GAP + ((cols - 1) / 2) ** 2 * 2.5;
        const s = Math.min(
          1.04,
          (x1 - x0 - (cols - 1) * GAP) / (cols * cw),
          (Ht - 64 - (rows - 1) * vg) / (rows * ch)
        );
        if (!best || s > best.s + 0.02) {
          best = { s, cols, rows };
        }
      }
      region = { x0, x1, ...best, n };
    }
    this.melded.forEach((meld) => {
      meld.root.style.zIndex = meld.open ? "5" : "1";
      if (meld === open) {
        this.fanOpen(meld, region, Ht, stagger);
        return;
      }
      let cx;
      let cy;
      let s;
      if (!open) {
        cx = (Wt * (meld.mi + 0.5)) / this.melded.length;
        s = restS;
        cy = this.restY([Ht * 0.5 + fan * s], s, fan, Ht)[0];
      } else {
        s = sideS;
        const leftSide = meld.mi < open.mi;
        const same = this.melded.filter(
          (x) => x !== open && x.mi < open.mi === leftSide
        );
        const k = same.indexOf(meld);
        cx = leftSide ? 18 + sideW * 0.5 : region.x1 + sideW * 0.5;
        cy = this.restY(
          same.length === 1
            ? [Ht * 0.5 + fan * s]
            : [Ht * 0.3 + fan * s, Ht * 0.74 + fan * s],
          s,
          fan,
          Ht
        )[k];
      }
      this.rest(meld, cx, cy, s, fan);
    });
  }

  /**
   * Table, hand and worksheet bar share the window (decision 68; at 1440 by 900, 1280 by 800 and
   * 1024 by 768, a last import in the bar included). The table never gets shorter than its melds
   * need at rest, as large as its width lets them (full size where it can): that is the screen
   * as it first shows. Past that, it would like the height of two rows of cards at full face
   * with the meld names above them (an open meld's, as at 1440 by 900), and takes what it can of
   * that while the hand keeps its narrowest cards (196 wide). The hand then takes what is left,
   * its cards the mock-up's size when that is room enough, smaller when not (never under 196).
   * Only a window too short for the table at rest and the narrowest hand (1440 by 560) has Roots
   * grow past it (the page scrolls), rather than the table or the hand giving way. The room the
   * table keeps around its melds at rest (about 50 px) is the first to go when a taller bar
   * (the last import's two rows) leaves too little: down to what the melds themselves need.
   */
  fitTable(cw, ch, Wt, fan) {
    const field = this.template.querySelector('[data-id="field"]');
    if (!field) {
      return;
    }
    const restS = Math.min(1, (Wt / 3 - 20) / cw);
    const rest = Math.ceil(70 + (ch + 2 * fan + 40) * restS);
    const wish = Math.ceil(2 * ch * fullFace(cw, ch) + GAP + 2.5 + 64);
    const hand = this.handEl;
    const body = this.template.querySelector('[data-id="body"]');
    const room = this.room();
    // The least a meld at rest needs, to the pixel: its stack and its name between restY's own
    // margins (12 above, 8 below). `rest` is that with room to spare around it.
    const snug = restNeed(ch, fan, restS);
    let least = Math.max(rest, wish);
    let handMost = null;
    if (hand && body && room) {
      // Everything but the table and the hand: the table's margin, the hairline and the bar.
      // Each measured itself, never as what the hand leaves (that moves while the hand eases to
      // its height); layout heights, since the body is scaled while a screen grows out of a card.
      const margins = (el) => {
        const style = window.getComputedStyle(el);
        return (
          (parseFloat(style.marginTop) || 0) +
          (parseFloat(style.marginBottom) || 0)
        );
      };
      let others = margins(field);
      [...body.children].forEach((el) => {
        if (el !== field && el !== hand) {
          others += el.offsetHeight + margins(el);
        }
      });
      const left = Math.floor(room - others);
      const handLeast = hand.leastHeight();
      // The spare room around the melds at rest goes first when the window is too short for it
      // and the narrowest hand (a bar of two rows takes 38 px more); the cards keep their size.
      // A window too short even for the melds exactly (1440 by 560) keeps the spare room, and Roots
      // grows past the window. That step, about 50 px in a window one pixel shorter, is deliberate:
      // the page scrolls from there anyway, so a table cut to the bone would only add a second
      // change at the very place the page starts to scroll, and 1440 by 560 stays as it was.
      const floor =
        rest + handLeast > left && snug + handLeast <= left ? snug : rest;
      least = Math.max(floor, Math.min(wish, left - handLeast));
      handMost = left - least;
    }
    const value = `${least}px`;
    if (field.style.minHeight !== value) {
      field.style.minHeight = value;
    }
    if (hand && handMost !== null) {
      hand.fitHeight(handMost);
    }
  }

  /**
   * Where melds at rest lie, one above the other (each wanted at its y): every meld's name stays
   * on the table, and a lower meld's name clears the cards above it, however tall a short window
   * and the cards' least strip (MIN_STRIP) make the stacks.
   */
  restY(wanted, s, fan, Ht) {
    const { above, below } = restReach(this.ch, fan, s);
    const ys = [];
    wanted.forEach((y, i) => {
      const least = i ? ys[i - 1] + below + 10 + above : 12 + above;
      ys.push(Math.max(least, y));
    });
    // Over the bottom: lift them all, as far as the first name allows.
    const over = ys[ys.length - 1] - (Ht - 8 - below);
    const room = ys[0] - (12 + above);
    const shift = Math.max(0, Math.min(over, room));
    return ys.map((y) => y - shift);
  }

  /** A meld's cards keep one stacking order, open or at rest, so nothing pops in front. */
  restOrder(meld) {
    const order = meld.rest
      .map((k) => meld.cards.findIndex((c) => c.key === k))
      .filter((i) => i >= 0);
    meld.cards.forEach((c, i) => {
      if (!order.includes(i)) {
        order.push(i);
      }
    });
    return order;
  }

  rest(meld, cx, cy, s, fan) {
    // Room for a far meld's larger names; and each card behind shows at least a 24 px strip,
    // so it stays a target a finger or pointer can hit (WCAG 2.5.8).
    const strip = fan * s;
    const lift = liftOf(s, strip);
    this.restOrder(meld).forEach((ci, d) => {
      const card = meld.cards[ci];
      const [dx, dy, rot] = REST_FAN[Math.min(d, 2)];
      toggle(card.b, "data-gone", d > 2);
      toggle(card.b, "data-front", d === 0);
      this.put(
        card,
        cx + dx * s,
        cy + dy * fan * s * lift,
        rot,
        s,
        30 - d,
        0,
        d > 2 ? 0 : 1
      );
    });
    this.placeLabel(meld, cx, cy - (this.ch * s) / 2 - 2 * fan * s * lift - 22);
    meld.spread.style.cssText = "";
  }

  /** Open: every card of the meld, in gently arced rows. */
  fanOpen(meld, R, Ht, stagger) {
    const order = this.restOrder(meld);
    const { s, cols, n, rows } = R;
    const cwS = this.cw * s;
    const chS = this.ch * s;
    const vgap = GAP + ((cols - 1) / 2) ** 2 * 2.5;
    const spanW = cols * cwS + (cols - 1) * GAP;
    const spanH = rows * chS + (rows - 1) * vgap;
    const left = (R.x0 + R.x1) / 2 - spanW / 2;
    const top = Math.max(40, (Ht - spanH) / 2 + 12);
    meld.cards.forEach((card, i) => {
      const r = Math.floor(i / cols);
      const k = i % cols;
      const rowLen = r === rows - 1 ? n - r * cols : cols;
      const off = ((cols - rowLen) * (cwS + GAP)) / 2;
      const kk = k - (rowLen - 1) / 2;
      const x = left + off + k * (cwS + GAP) + cwS / 2;
      const y = top + r * (chS + vgap) + chS / 2 + kk * kk * 2.5;
      toggle(card.b, "data-gone", false);
      toggle(card.b, "data-front", false);
      this.put(
        card,
        x,
        y,
        kk * 0.9,
        s,
        30 - order.indexOf(i),
        stagger ? i * STAGGER : 0,
        1
      );
    });
    this.placeLabel(meld, left + spanW / 2, top - 30);
    Object.assign(meld.spread.style, {
      left: `${left - 26}px`,
      top: `${top - 44}px`,
      width: `${spanW + 52}px`,
      height: `${spanH + 70}px`
    });
  }

  put(card, x, y, r, s, z, delay, o) {
    card.pos = { x, y, s, r };
    card.b.style.zIndex = String(z);
    this.motion.to(
      `card:${card.key}`,
      { x, y, r, s, o },
      {
        delay,
        snap: this.reduced || this.settling
      }
    );
  }

  applyCard(card, v) {
    const s = v.s;
    const { cw, ch } = this;
    card.b.style.transform = `translate(${(v.x - cw / 2).toFixed(2)}px, ${(v.y - ch / 2).toFixed(2)}px) rotate(${v.r.toFixed(3)}deg) scale(${s.toFixed(4)})`;
    card.b.style.opacity = v.o >= 0.999 ? "" : v.o.toFixed(3);
    // A shrunk card's name is set larger so it still reads at 11.5 px or more, and a glimpse whose
    // words would fall under 11 px becomes a picture only. The picture is drawn for the size the
    // card is going to, and changes over once, as the card's size passes the point where its words
    // stop (or start) reading.
    const nfs = s < 0.9 ? Math.max(13, 11.5 / s) : 13;
    card.b.style.setProperty("--nfs", `${nfs.toFixed(2)}px`);
    const goal = card.pos ? card.pos.s : s;
    const fT = pictureSize(goal, cw, ch);
    const fN = pictureSize(s, cw, ch);
    const settled = Math.abs(s - goal) < 1e-3;
    const crossed =
      card.picF != null && fN > 0 !== card.picF > 0 && fT > 0 === fN > 0;
    const f = card.picF == null || settled || crossed ? fT : card.picF;
    if (card.picF !== f) {
      card.picF = f;
      toggle(card.b, "data-pic", f > 0);
      if ((this.pics[card.key] || 0) !== f) {
        this.pics = { ...this.pics, [card.key]: f };
      }
    }
  }

  placeLabel(meld, x, y) {
    meld.label._w = meld.label.offsetWidth;
    this.motion.to(`label:${meld.key}`, { x, y }, { snap: this.reduced });
  }

  // ---------- travel: the page grows a screen out of a card, and back ----------

  meldCard(key) {
    for (const meld of this.melded) {
      const card = meld.cards.find((c) => c.key === key);
      if (card) {
        return { meld, card };
      }
    }
    return null;
  }

  /** Whether Roots has a card for that screen. */
  @api
  hasCard(key) {
    if (isHand(key)) {
      return !!this.handEl?.hasCard(key);
    }
    return !!this.meldCard(key);
  }

  /**
   * Where a card is now, in the window's coordinates, as the sheet should be when it is that card:
   * { x, y (its centre), w, h, r (degrees), s (its scale), radius }, or null.
   */
  @api
  cardPose(key, { going = false } = {}) {
    if (isHand(key)) {
      return this.handEl?.cardPose(key, { going }) || null;
    }
    const found = this.meldCard(key);
    const table = this.tableEl;
    if (!found || !table) {
      return null;
    }
    const { card } = found;
    const box = table.getBoundingClientRect();
    // The table, measured unscaled (it recedes a little while a screen grows over it).
    const ox = box.left + box.width / 2 - table.offsetWidth / 2;
    const oy = box.top + box.height / 2 - table.offsetHeight / 2;
    const at = going
      ? this.motion.target(`card:${key}`)
      : this.motion.now(`card:${key}`);
    const v = at.s != null ? at : card.pos || { x: 0, y: 0, s: 1, r: 0 };
    return {
      x: ox + v.x,
      y: oy + v.y,
      w: this.cw * v.s,
      h: this.ch * v.s,
      r: v.r || 0,
      s: v.s,
      radius: this.radius() * v.s
    };
  }

  /** How fast the card is moving now, as the sheet's own values (it carries on from there). */
  @api
  cardVelocity(key) {
    if (isHand(key)) {
      return this.handEl?.cardVelocity(key) || {};
    }
    const vel = this.motion.vel(`card:${key}`);
    const out = {};
    ["x", "y", "r"].forEach((n) => {
      if (vel[n]) {
        out[n] = vel[n];
      }
    });
    if (vel.s) {
      out.w = { v: vel.s.v * this.cw, lead: vel.s.lead * this.cw };
      out.h = { v: vel.s.v * this.ch, lead: vel.s.lead * this.ch };
    }
    return out;
  }

  /**
   * Coming home to a card: its meld opens (its neighbours make room as the sheet comes back), the
   * cursor goes to it, and its pose is where it is going. Null when Roots has no such card.
   */
  @api
  prepareHome(key) {
    // The journey home is under way from here: the hand holds still until it is over.
    this.travelKey = key;
    if (isHand(key)) {
      // Home to the hand card it left from: still in the hand (the hand holds still until the
      // journey is over), the cursor on it.
      if (!this.handEl?.hasCard(key)) {
        return null;
      }
      this.fit();
      this.layout();
      this.handEl.focusCard(key);
      return this.handEl.cardPose(key, { going: true });
    }
    const found = this.meldCard(key);
    if (!found) {
      return null;
    }
    this.fit();
    this.layout();
    found.card.b.focus({ preventScroll: true });
    this.openMeld(found.meld, { again: true });
    return this.cardPose(key, { going: true });
  }

  /** Puts the cursor on a card. */
  @api
  focusCard(key) {
    if (isHand(key)) {
      return !!this.handEl?.focusCard(key);
    }
    const found = this.meldCard(key);
    if (found) {
      found.card.b.focus({ preventScroll: true });
      return true;
    }
    return false;
  }

  radius() {
    const value = parseFloat(
      window
        .getComputedStyle?.(this.template.host)
        ?.getPropertyValue?.("--scheduler-radius-piece")
    );
    return Number.isFinite(value) && value > 0 ? value : 12;
  }

  /**
   * One frame of the travel (the page drives it): the sheet at { x, y, w, h, r } in the window's
   * coordinates, p from 0 (the card) to 1 (the screen). The sheet wears the card's face, which gives
   * way as it grows; the table recedes in the same breath.
   */
  @api
  travel(v, key) {
    if (this.travelKey !== key) {
      this.showFace(this.travelKey, true);
      this.travelKey = key;
    }
    this.showFace(key, false);
    const root = this.template.querySelector('[data-id="roots"]');
    const sheet = this.template.querySelector('[data-id="sheet"]');
    const body = this.template.querySelector('[data-id="body"]');
    if (!root || !sheet || !body) {
      return;
    }
    const box = root.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, v.p));
    const shade = this.template.querySelector('[data-id="sheet-shade"]');
    const place = {
      width: `${v.w.toFixed(2)}px`,
      height: `${v.h.toFixed(2)}px`,
      transform: `translate(${(v.x - v.w / 2 - box.left).toFixed(2)}px, ${(v.y - v.h / 2 - box.top).toFixed(2)}px) rotate(${v.r.toFixed(3)}deg)`,
      borderRadius: `${(v.radius != null ? v.radius : this.radius()).toFixed(2)}px`
    };
    [sheet, shade].forEach((el) => {
      if (el) {
        el.hidden = false;
        Object.assign(el.style, place);
      }
    });
    const shelf = sheet.querySelector('[data-id="sheet-shelf"]');
    const ghost = sheet.querySelector('[data-id="ghost"]');
    if (shelf) {
      shelf.style.opacity = smooth(0.04, 0.6, p).toFixed(3);
    }
    if (shade) {
      shade.style.opacity = (1 - smooth(0, 0.85, p)).toFixed(3);
    }
    if (ghost) {
      const size = isHand(key)
        ? this.handEl?.cardSize() || { w: this.cw, h: this.ch }
        : { w: this.cw, h: this.ch };
      const k = v.w / size.w;
      Object.assign(ghost.style, {
        width: `${size.w}px`,
        height: `${size.h}px`,
        transform: `scale(${k.toFixed(4)})`,
        opacity: (1 - smooth(0.03, 0.4, p)).toFixed(3)
      });
      ghost.style.setProperty(
        "--nfs",
        this.meldCard(key)?.card.b.style.getPropertyValue("--nfs") || "13px"
      );
    }
    const recede = smooth(0, 0.72, p);
    body.style.opacity = recede ? (1 - recede).toFixed(3) : "";
    body.style.transform = recede
      ? `scale(${(1 - 0.015 * recede).toFixed(4)})`
      : "";
  }

  /** The travel is over: the sheet goes, the card wears its own face again, the table returns. */
  @api
  endTravel() {
    this.showFace(this.travelKey, true);
    this.travelKey = null;
    const sheet = this.template.querySelector('[data-id="sheet"]');
    const shade = this.template.querySelector('[data-id="sheet-shade"]');
    const body = this.template.querySelector('[data-id="body"]');
    [sheet, shade].forEach((el) => {
      if (el) {
        el.hidden = true;
      }
    });
    if (body) {
      body.style.opacity = "";
      body.style.transform = "";
    }
    // The hand held still for the journey: now it may change (what was dealt with is played).
    this.refreshHand();
  }

  showFace(key, on) {
    if (isHand(key)) {
      this.handEl?.showFace(key, on);
      return;
    }
    const found = key && this.meldCard(key);
    const face = found && found.card.b.querySelector('[data-id="face"]');
    if (face) {
      face.style.opacity = on ? "" : "0";
    }
  }
}

/**
 * How much further apart the cards of a meld at rest lie than the fan's own spacing: a far meld's
 * larger names need room, and each card behind shows at least MIN_STRIP.
 */
/** The least scale at which a card of cw by ch keeps its full face (its words at 11 px). */
function fullFace(cw, ch) {
  let s = 0.5;
  while (s < 1.04 && pictureSize(s, cw, ch) > 0) {
    s += 0.01;
  }
  return s;
}

/** How far a meld's cards at rest reach above and below their centre line, its name included. */
function restReach(ch, fan, s) {
  const strip = fan * s;
  return {
    above: (ch * s) / 2 + 2 * strip * liftOf(s, strip) + 22 + 12,
    below: (ch * s) / 2 + 6
  };
}

/** The table height a meld at rest needs at scale s: its stack and name between restY's margins. */
function restNeed(ch, fan, s) {
  const { above, below } = restReach(ch, fan, s);
  return Math.ceil(12 + above + below + 8);
}

/** The largest scale up to `widest` at which a meld at rest fits a table Ht tall. */
function restScale(ch, fan, Ht, widest) {
  if (restNeed(ch, fan, widest) <= Ht) {
    return widest;
  }
  let low = 0;
  let high = widest;
  for (let i = 0; i < 20; i++) {
    const mid = (low + high) / 2;
    if (restNeed(ch, fan, mid) <= Ht) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return low;
}

function liftOf(s, strip) {
  return Math.max(s < 0.6 ? 1.5 : 1, strip > 0 ? MIN_STRIP / strip : 1);
}

function toggle(element, attribute, on) {
  if (on) {
    element.setAttribute(attribute, "");
  } else {
    element.removeAttribute(attribute);
  }
}
