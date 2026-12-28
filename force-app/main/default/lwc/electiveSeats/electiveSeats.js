import { LightningElement, api } from "lwc";
import runDownload from "@salesforce/apex/ElectiveSeatsController.runDownload";
import { loadStyle } from "lightning/platformResourceLoader";
import PRINT_STYLE from "@salesforce/resourceUrl/Print";
import { BarFit } from "c/barFit";
import { isUndoKey, keysOf, nothingFocused, takesTyping } from "c/undo";
import { downloadWorkbook, fileNameOf } from "c/download";
import { closeRefusal, failed, floatRefusal, saveFailed } from "c/errors";
import { savingNow } from "c/savingNow";
import { buildTerms, shortDate } from "c/terms";
import { scheduleOptions } from "c/electiveEngine";
import { buildBoard, needsLook, problemSections } from "./board";
import { readRun, toldApart } from "./reading";
import { BoardView } from "./boardView";
import { Clearing } from "./clearing";
import { askedAt, electiveAt } from "./time";
import { PRIMARY, Saves, TIME } from "./saves";
import { COMMITTED, WhichRun } from "./whichRun";
import {
  camperScheduleSheets,
  campersSheets,
  downloadTitle,
  fullReportSheets,
  readDownload,
  rosterPages,
  rosterSheets
} from "./downloads";

const MEMO = new WeakMap();
// What people see for a run being worked on (stored as Committed): Greg's pick, 2026-11-12.
const DRAFT = "Draft";
const CHANGED = "Changed since";
// The words of the buttons Getting started's steps click (guide/guideSteps.js reads them from here).
export const BUILD_MENU_LABEL = "Build";
export const IMPORT_CHOICES_LABEL = "Import Choices";
export const FINALIZE_LABEL = "Finalize";
/** The main button before the seats are final: "Assign Seats", in the camp's own word. */
export function assignLabel(t) {
  return `Assign ${t.p("Seats")}`;
}

const FINAL = "Final";
// Import choices and Assign again: one rail menu, where the cursor goes back after Assign again.
const BUILD_MENU_SELECTOR = '[data-id="build-menu"]';
const DOWNLOAD_MENU = PRIMARY;
const count = (n) => Number(n || 0).toLocaleString("en-US");

// The menus' glyphs (the mock-ups' icons), one path each.
const ICONS = {
  rosters: "M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01",
  print: "M4.5 6V2.5h7V6M4.5 11.5h-2v-5h11v5h-2M4.5 9.5h7v4h-7Z",
  person:
    "M5.5 5.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M3 13.5c.6-2.6 2.6-4 5-4s4.4 1.4 5 4",
  sheet: "M2.5 2.5h11v11h-11ZM2.5 6.5h11M6.5 6.5v7",
  edit: "M10.5 3 13 5.5 6 12.5H3.5V10Z"
};

/**
 * Elective seats (electives slice E7; repo ADR 0018 choices 28 to 37): who sits in which offering
 * at each elective time, for one elective set in one week. Greg's approved mock-ups
 * (design-research/electives-r1: seats-offering-a, seats-camper, seats-problems, seats-final,
 * seats-out-of-date) and decisions 48 and 53; behaviour and words from the desktop's
 * ScheduleElectivesScreen.jsx and elective/run (DraftRunView, FinalRunView, runStateCopy.js).
 *
 * The rail: the week and the set on the left (and "Schedule" when the week has more than
 * one schedule); By offering and By camper in the middle; on the right Build (first "212 of 214
 * placed", opening to who isn't; then Why, Import choices, Assign again), the seats' state (Draft;
 * Final · Oct 14 · Greg; Changed since), and the one main button: Assign seats, then Finalize, then
 * Download (slice E10). Seats are worked out in the browser (c/electiveEngine) and checked
 * by the server as it saves them; locks and hand moves always beat the engine.
 */
export default class ElectiveSeats extends Clearing(
  Saves(BoardView(WhichRun(LightningElement)))
) {
  @api terms;
  // Where the screen starts when Roots' hand opened it ({ weekId, setId, scheduleId, runId }),
  // before the latest run.
  @api opening;
  /**
   * An archived season (WEEK-1.10): seats are looked at and downloaded; nothing imported,
   * assigned, moved, locked, finalized or cleared.
   */
  @api readOnly = false;

  _setup;
  @api
  get setup() {
    return this._setup;
  }
  set setup(value) {
    this._setup = value;
    if (value && value.season && value.season.Id) {
      this.loadSituation();
    }
  }

  situation = null;
  setId = null;
  weekId = null;
  scheduleId = null;
  runId = null;
  view = null;
  viewMode = "offering";
  openCell = null;
  openFor = null;
  // Work under way: the buttons wait for it. A save in the background on a run opened meanwhile
  // is followed once it is done (ELECT-5.8, ELECT-5.12).
  workingNow = false;
  followWaiting = null;
  get busy() {
    return this.workingNow || Boolean(this.clearsHere);
  }
  set busy(value) {
    this.workingNow = value;
    const waiting = this.followWaiting;
    if (!value && waiting) {
      this.followWaiting = null;
      if (waiting === this.view) {
        this.followOpened(waiting).catch((e) => {
          if (this.runId === waiting.run.id) this.sayOpenFailed(e);
        });
      }
    }
  }
  // The floating refusal at the window's foot: one at a time on the page, and Close puts the
  // cursor back where it was (errors floatRefusal).
  floatingError = null;
  get error() {
    return this.floatingError;
  }
  set error(message) {
    floatRefusal(this, message, this.floatingError);
    this.floatingError = message || null;
    // A refusal's button goes with it, put away or replaced (ELECT-5.12): another's is set after it.
    this.errorAction = null;
  }
  // The last thing said of a read that failed, and of which run ({ message, runId }: sayNotOpened).
  notOpened = null;
  // That message went by itself with the cursor on its Close: once drawn, it goes where Close sends it.
  cursorLeft = false;
  // The refusal's action in place ("Schedule changed. Assign Again first." offers Assign again).
  errorAction = null;
  status = "";
  focusAfter = null;
  // Undo and Redo (ELECT-5.16): moves and locks made by hand here, and the seats the last of them
  // left (saves.js). Once anything else has changed those, there is nothing to take back.
  historyAt = null;
  // By run, whom its last Assign here moved out of something closed: for this visit (ELECT-4.13).
  moved = {};
  // The latest read asked for of a run: an earlier one's answer is dropped.
  loadTicket = 0;
  // While a run is read with nothing of it on screen yet.
  reading = false;
  // Downloads: the final run as they read it (one read per run and revision), and the rosters
  // on paper while they print.
  downloadHeld = null;
  printout = null;
  printPending = false;
  printStyleLoaded = false;
  // End-of-season Clear: open, its season and week as they were then, its picture and the latest
  // asked for, which week (null: the whole season), why refused, and where the cursor goes back to.
  clearing = false;
  // The camper whose panel is open: what they asked for.
  openAsked = null;
  clearSeason = null;
  clearWeek = null;
  clearAsked = null;
  clearData = null;
  clearWeekId = null;
  clearError = null;
  clearFrom = null;
  // A save going on in the background: { done, total }, shown on the button that started it.
  saveProgress = null;
  // A Clear going on in the background: its week (null: the whole season), and how far it got.
  clearGoing = null;
  connected = false;

  /** The screen's heading takes the cursor when it opens (the page asks). */
  @api
  focusHeading() {
    const heading = this.template.querySelector("[data-heading]");
    if (heading) heading.focus();
  }

  /**
   * The screen was left (CampSetup): its line ("Cleared these Seats…") and floating refusal were
   * about that visit, so they go. A run still under way says its own result when it ends.
   */
  @api
  leave() {
    this.error = null;
    if (!this.busy) {
      this.status = "";
    }
  }

  /** The floating refusal is put away (the next change takes it away too; word walk W4). */
  handleCloseError() {
    closeRefusal(this, () => this.template.querySelector("[data-heading]"));
  }

  /**
   * After a change, the cursor goes where focusAfter says (WCAG 2.4.3): one selector, or several
   * in order of preference, the first that is on the screen and can take it.
   */
  barFit = new BarFit();

  /** What is on the bar, for how much room it needs (c/barFit): not which view shows. */
  fitBar() {
    const where = this.whereShown();
    const bar = this.template.querySelector(".bar");
    if (!bar) {
      this.barFit.stop();
      return;
    }
    this.barFit.watch(
      bar,
      [
        bar.childElementCount,
        where,
        this.primaryLabel,
        this.showsAssign,
        ...this.clearWords
      ].join()
    );
  }

  renderedCallback() {
    this.fitBar();
    if (
      this.printPending &&
      this.template.querySelector('[data-id="roster-print"]')
    ) {
      this.startPrint();
    }
    if (this.cursorLeft) {
      this.cursorLeft = false;
      // Now, not before: the seats it came from may have gone with the message.
      if (!this.error) this.handleCloseError();
    }
    this.placeCursor();
  }
  placeCursor() {
    if (!this.focusAfter) return;
    const selectors = [].concat(this.focusAfter);
    this.focusAfter = null;
    const target = selectors
      .map((selector) => this.template.querySelector(selector))
      .find((el) => el && !el.disabled && typeof el.focus === "function");
    if (target) target.focus();
  }

  get t() {
    return this.terms || buildTerms([]);
  }

  // ---------- the start: the season's runs, and which one is shown (whichRun.js) ----------

  /** Opens on a run (Roots' hand). Always true: nothing here waits to change week. */
  @api
  openWeek(weekId, setId, scheduleId, runId) {
    return this.goTo(weekId, setId, scheduleId, runId);
  }

  /**
   * ELECT-5.12: another run is opened, so this one's seats go at once, with every button that acts
   * on them, Clear's own too (it named this one's week): never under the other's name, however long
   * its read takes, or if it fails.
   */
  takeOff() {
    this.view = null;
    this.dropErrorAction();
    if (this.clearing) this.handleClearCancel();
  }

  /** ELECT-5.11: the run on screen couldn't be read. */
  sayOpenFailed(e) {
    this.sayNotOpened(
      failed(
        `Couldn't open these ${this.t.sIn("Elective")} ${this.t.pIn("Seats")}.`,
        e
      ),
      this.runId
    );
  }
  /** Assign Again goes from beside what is said; the cursor on it goes to the Close there. */
  dropErrorAction() {
    if (this.cursorIn("error-action")) {
      this.focusAfter = '[data-id="error-close"]';
    }
    this.errorAction = null;
  }
  /** A read that failed: of a run, or (null) of the season's runs. */
  sayNotOpened(message, runId) {
    // The message before goes with its button.
    this.dropErrorAction();
    this.error = message;
    this.notOpened = { message, runId };
  }
  /**
   * ELECT-5.11: the season is read, and this run is opened. What was said of a read before goes, but
   * for the same run's: that stays until its seats are in, so a second failure isn't read aloud twice.
   */
  runOpened(runId) {
    const { notOpened } = this;
    if (notOpened && (!notOpened.runId || notOpened.runId !== runId)) {
      this.forgetNotOpened();
    }
  }
  /** The run's seats are in: read, or a save's answer. That the season's runs couldn't be read since is still so. */
  seatsRead() {
    if (this.notOpened && this.notOpened.runId) this.forgetNotOpened();
    // The camper whose panel is open may be withdrawn since (API-4.3).
    if (!this.run.camperById.has(this.openAsked)) this.openAsked = null;
  }
  /** Never what was said since of something the person did (a save that failed). */
  forgetNotOpened() {
    const { message, also = null } = this.notOpened;
    if (this.error === message) {
      this.cursorLeft = !also && this.cursorIn("error-close");
      this.error = also;
    }
    this.notOpened = null;
  }
  /** Said after what is said already, whose button stays: a Clear can't be undone (ELECT-5.12). */
  sayAlso(also) {
    const { error, errorAction, notOpened } = this;
    this.error = error ? `${error} ${also}` : also;
    this.errorAction = errorAction;
    if (error && notOpened && notOpened.message === error) {
      this.notOpened = { ...notOpened, message: this.error, also };
    }
  }
  cursorIn(id) {
    const on = this.template.activeElement;
    return Boolean(on && on.dataset.id === id);
  }

  /**
   * A save sent, told to the page too (c/savingNow, CORE-6.39): said there, naming its seats, once
   * this screen has gone. A big one still goes on in the background then: its seats, opened
   * again, show how far it got or why it stopped. notDone, options: as saveFailed's.
   */
  telling(save, { work, seatsName, done, notDone, options }) {
    const named = (text) => (seatsName ? `${seatsName}: ${text}` : text);
    return savingNow(this, save, {
      work,
      done: (view) => {
        const { save: going } = (view && view.picture) || view || {};
        return named(going ? "still being saved." : done);
      },
      failed: (e) => named(saveFailed(notDone, e, options))
    });
  }

  /** Finalize kept the week as a version: every screen's Versions lists it (WEEK-6.7). */
  versionsChanged(run) {
    const schedule = scheduleOptions(this._setup, run.weekId).find(
      (o) => o.value === run.scheduleId
    );
    this.dispatchEvent(
      new CustomEvent("scheduleschanged", {
        detail: {
          weekId: run.weekId,
          programId: schedule ? schedule.programId : null,
          season: false
        }
      })
    );
  }

  /** Another of this set's runs, from the run's menu. */
  async handleRunMenu(event) {
    const value = event.detail.value;
    if (value === "new") {
      await this.newVersion();
      return;
    }
    await this.openVersion(value);
  }

  // ---------- what is shown ----------

  /** The run and its board, worked out once per run read (the views read them many times). */
  get run() {
    return this.remembered().run;
  }
  get board() {
    return this.remembered().board;
  }
  // Kept outside the component's fields, so working it out during a render changes nothing
  // the render reads.
  remembered() {
    const held = MEMO.get(this);
    if (held && held.view === this.view && held.terms === this.terms) {
      return held;
    }
    const run = this.view ? readRun(this.view) : null;
    const made = {
      view: this.view,
      terms: this.terms,
      run,
      board: run ? buildBoard(run, this.t) : null
    };
    MEMO.set(this, made);
    return made;
  }
  get isFinal() {
    return !!this.view && this.view.run.status === FINAL;
  }
  get isCommitted() {
    return !!this.view && this.view.run.status === COMMITTED;
  }
  get editable() {
    return !this.readOnly;
  }
  /** A draft's seats can be changed here: never in an archived season. */
  get changeable() {
    return this.isCommitted && this.editable;
  }
  get isAssigned() {
    return !!this.view && this.view.assigned;
  }
  get showsBoard() {
    return !!this.view;
  }
  /**
   * The run's schedule holds no cell of the set, so there is no elective time to seat anyone at:
   * said in place of the seats, with no Assign seats or Finalize ("0 of 0 placed" read as done).
   * Only while no one has a seat: seats from before the set left the schedule stay on the board,
   * with their locks, under "Schedule changed since seats were assigned" (ELECT-6.4).
   */
  get hasNoTimes() {
    return (
      !!this.view &&
      !this.isFinal &&
      !(this.view.times || []).length &&
      !(this.view.seats || []).length
    );
  }
  get showsPrimary() {
    return this.editable && !this.hasNoTimes;
  }
  /** Something in Build needs a look: someone not placed, or what its Why says. */
  get buildMark() {
    return (
      !this.hasNoTimes &&
      (this.isAssigned || this.isFinal) &&
      !!this.board &&
      needsLook(this.board)
    );
  }
  get buildMenu() {
    return BUILD_MENU_LABEL;
  }
  get importChoicesLabel() {
    return IMPORT_CHOICES_LABEL;
  }
  get finalizeLabel() {
    return FINALIZE_LABEL;
  }
  get buildName() {
    return this.buildMark
      ? `${BUILD_MENU_LABEL}, needs a look`
      : BUILD_MENU_LABEL;
  }
  get problemList() {
    const board = this.board;
    return board
      ? problemSections(board, this.t).filter(({ key }) => key !== "unplaced")
      : [];
  }
  get hasProblems() {
    return this.problemList.length > 0;
  }

  get viewButtons() {
    return [
      ["offering", `By ${this.t.s("Activity")}`],
      ["camper", `By ${this.t.s("Camper")}`]
    ].map(([key, label]) => ({
      key,
      label,
      className:
        key === this.viewMode
          ? "scheduler-item view-button scheduler-raised"
          : "scheduler-item view-button",
      pressed: String(key === this.viewMode)
    }));
  }

  /** The View menu on a phone, which leaves "By" out so the week beside it is said whole. */
  get viewOptions() {
    return this.viewButtons.map(({ key, label }) => ({
      value: key,
      label: label.replace("By ", "")
    }));
  }

  handleView(event) {
    this.showView(event.currentTarget.dataset.view);
  }

  handleViewPicked(event) {
    this.showView(event.detail.value);
  }

  showView(view) {
    this.viewMode = view;
    this.openAsked = null;
  }

  // ---------- the run's state ----------

  /**
   * "Draft", "Final · Oct 14 · Greg", or "Changed since" (said on the seats' own screen; what
   * changed is the menu's first line). Greg's picks, 2026-11-12: Draft, never "Committed"; one
   * "Changed since" for something that changed after. A draft always says Draft: "Draft ·
   * Changed since".
   */
  get stateLabel() {
    if (!this.view) return "";
    const changed = this.view.scheduleChanged;
    if (this.isFinal) return changed ? CHANGED : `Final · ${this.finalWhen}`;
    return changed ? `${DRAFT} · ${CHANGED}` : DRAFT;
  }
  get stateMark() {
    return !!this.view && this.view.scheduleChanged;
  }
  get finalWhen() {
    const run = this.view.run;
    const when = run.finalizedAt ? shortDate(run.finalizedAt) : "";
    return run.finalizedBy ? `${when} · ${firstName(run.finalizedBy)}` : when;
  }
  /** Named, never "the run": "Chugim · Week 1: Draft", and what changed when it did. */
  get stateName() {
    const name = this.view && this.view.run ? this.view.run.name : "";
    const note = this.stateNote ? `, ${this.stateNote}` : "";
    return `${name ? `${name}: ` : ""}${this.stateLabel}${note}`;
  }
  /** Why the state needs a look, at the top of its menu. */
  get stateNote() {
    if (!this.view || !this.view.scheduleChanged) return null;
    return this.isFinal
      ? "Schedule changed since it was finalized"
      : `Schedule changed since ${this.t.pIn("Seats")} were assigned`;
  }
  get runRows() {
    return this.runsHere.map((r) => ({
      key: r.id,
      value: r.id,
      checked: String(r.id === this.runId),
      locked: r.status === FINAL,
      label: r.status === FINAL ? "Final" : DRAFT,
      aside:
        r.status === FINAL
          ? `${r.finalizedAt ? shortDate(r.finalizedAt) : ""}${r.finalizedBy ? ` · ${firstName(r.finalizedBy)}` : ""}`
          : shortDate(r.createdAt)
    }));
  }
  /** "Change seats" (the camp's word), in the menu of final seats. */
  get changeSeatsLabel() {
    return `Change ${this.t.p("Seats")}`;
  }
  /** Change seats: from final seats, while no draft is being worked on. */
  get offersNewVersion() {
    return (
      this.editable &&
      this.isFinal &&
      !this.runsHere.some((r) => r.status === COMMITTED)
    );
  }

  // ---------- the main button and Assign again ----------

  /** What goes on in the background with the seats on screen: a save, or a Clear that was left. */
  get saving() {
    return this.clearsHere ? this.clearGoing.save : this.saveProgress;
  }
  /** Before Finalize: Assign seats, then Finalize. A final run's main button is Download. */
  get primaryLabel() {
    const { saving } = this;
    if (saving) {
      return `Saving ${count(saving.done)} of ${count(saving.total)}`;
    }
    if (this.isFinal) return FINAL;
    // Nothing to finalize (the set isn't on the schedule, or the run isn't read): the menu holds
    // only the versions.
    if (!this.view || this.hasNoTimes) return "Versions";
    return this.isAssigned ? FINALIZE_LABEL : assignLabel(this.t);
  }
  /** What Assign assigns: a phone's bar has room for Assign alone. */
  get assignsWhat() {
    return this.saving ? null : ` ${this.t.p("Seats")}`;
  }
  /** Every word the green button may show, but the counting as seats are saved. */
  get primaryWords() {
    return [
      { word: "Assign", more: ` ${this.t.p("Seats")}` },
      { word: FINALIZE_LABEL },
      { word: FINAL }
    ];
  }
  /** Nobody seated yet: the green button seats them; then it is Finalize's menu. */
  get showsAssign() {
    return (
      this.showsBoard && this.changeable && !this.hasNoTimes && !this.isAssigned
    );
  }
  /**
   * The green button's menu: it has something in it, or is counting as seats are saved. With more
   * than one version it stays while one is read, the cursor on it, and when that one can't be.
   */
  get showsMenu() {
    return (this.showsBoard && !this.hasNoTimes) || this.runRows.length > 1;
  }
  /** What the green button shows, then whose seats and how they stand. */
  get primaryName() {
    const { primaryLabel: label, stateName: name } = this;
    if (!name) return label;
    return name.includes(label) ? name : `${label}, ${name}`;
  }
  get canFinalize() {
    return this.changeable && this.isAssigned && !this.hasNoTimes;
  }
  // The season still has campers (the setup read): Clear is offered for them with no run open.
  get hasCampers() {
    return Boolean(this.situation && this.situation.hasCampers);
  }
  get showsClear() {
    return this.editable && (this.showsBoard || this.hasCampers);
  }
  async handleFinalizeMenu(event) {
    const { value } = event.detail;
    if (value === "finalize") {
      await this.finalize();
    } else if (this.downloadRows.some((row) => row.value === value)) {
      await this.download(value);
    } else if (value === "print") {
      await this.printRosters();
    } else {
      await this.handleRunMenu(event);
    }
  }
  get showsAssignAgain() {
    return this.changeable && this.isAssigned && !this.hasNoTimes;
  }
  get showsBringIn() {
    return this.editable && !this.isFinal;
  }
  get showsBringInRow() {
    return this.showsPickers && this.showsBringIn;
  }
  /** The rail's Build menu: Import choices and Assign again, when either can be done. */
  get showsBuildMenu() {
    return (
      this.showsBringInRow ||
      this.showsAssignAgain ||
      this.showsClear ||
      !!this.placedWords ||
      this.hasProblems
    );
  }
  handleBuildMenu(event) {
    if (event.detail.value === "bring-in") {
      this.handleBringIn();
    } else if (event.detail.value === "assign-again") {
      this.handleAssignAgain();
    } else if (event.detail.value === "clear") {
      this.openClear(BUILD_MENU_SELECTOR);
    }
  }

  async handlePrimary() {
    await this.assign();
  }
  async handleAssignAgain() {
    await this.assign([BUILD_MENU_SELECTOR, PRIMARY]);
  }
  async handleErrorAction() {
    if (this.errorAction === "assign") {
      // The button goes with the message: the cursor goes to the main button.
      await this.assign(PRIMARY);
    }
  }

  /** Import choices, for the set, week and schedule on screen (not the season's first). */
  handleBringIn() {
    this.dispatchEvent(
      new CustomEvent("navigate", {
        detail: {
          screen: "bringInChoices",
          choices: {
            setId: this.setId,
            weekId: this.weekId,
            scheduleId: this.scheduleId
          }
        }
      })
    );
  }

  // ---------- An elective at a time ----------

  /** The elective and time being worked in (c/electiveTime), or null. */
  get opened() {
    return this.board && this.openCell
      ? electiveAt(this.run, this.board, this.openCell, this.t)
      : null;
  }
  get canWork() {
    return this.changeable && !this.busy;
  }
  get camperWord() {
    return this.t.pIn("Camper");
  }
  /** Said in the pop-out while it is open, else at the window's foot. */
  get floats() {
    return !!this.error && !this.opened;
  }
  get canChange() {
    return this.isCommitted && !this.busy;
  }

  /** camperId: whom the cursor starts on, when it was opened for them. */
  openTime(key, camperId = null) {
    this.openCell = key;
    this.openFor = camperId;
    this.openAsked = null;
    this.error = null;
    this.status = "";
    this.focusAfter = TIME;
  }
  /** Another elective at the same time, in the open one's place. */
  handleOpenOther(event) {
    const { offeringId } = event.detail;
    const cells = this.board.offeringRows.flatMap((row) => row.cells);
    const { column } = cells.find(({ key }) => key === this.openCell);
    const other = cells.find(
      (one) => one.column.key === column.key && one.offering.id === offeringId
    );
    this.openTime(other.key);
  }
  handleAsk(event) {
    this.openAsked = event.detail.camperId;
    if (this.openAsked) this.focusAfter = TIME;
  }
  /** The open camper's panel in the pop-out, with where they are at its time. */
  get askedHere() {
    const { opened, openAsked } = this;
    return opened && openAsked
      ? askedAt(this.run, this.board, openAsked, opened, this.t)
      : null;
  }
  handleCloseTime() {
    const key = this.openCell;
    this.openCell = null;
    this.openAsked = null;
    this.error = null;
    // Heard already, in there.
    this.status = "";
    this.focusAfter = `button[data-cell="${cssEscape(key)}"]`;
  }

  async handleLock(event) {
    const { camperId, locked } = event.detail;
    const { day, blockId } = this.opened;
    const camper = this.run.camperById.get(camperId);
    await this.change(
      { camperId, day, blockId, locked },
      `${locked ? "Locked" : "Unlocked"} ${camper.name}.`,
      `${locked ? "Locked" : "Unlocked"} ${camper.name} · ${this.opened.when}`
    );
  }

  async handleMove(event) {
    const { camperId, offeringId } = event.detail;
    const { day, blockId } = this.opened;
    const camper = this.run.camperById.get(camperId);
    const offering = this.run.offeringById.get(offeringId);
    await this.change(
      { camperId, day, blockId, offeringId },
      `Moved ${camper.name} to ${offering.name}, locked.`,
      `Moved ${camper.name} to ${offering.name} · ${this.opened.when}`
    );
  }

  /** "212 of 214 placed", once seats are assigned; nothing where there is nobody to place. */
  get placedWords() {
    if (!this.board || !this.isAssigned || this.hasNoTimes) return null;
    const { placed, total } = this.board.counter;
    return total ? `${placed} of ${total} placed` : null;
  }
  /** Everyone with no seat at a time that is theirs, by name. */
  get notPlaced() {
    const board = this.board;
    if (!board || !this.isAssigned) return [];
    // One row for a camper; it opens at the first time they have no seat.
    const columnsOf = new Map();
    for (const { camper, column } of board.problems.unplaced) {
      columnsOf.set(camper, [...(columnsOf.get(camper) || []), column]);
    }
    const opensAt = new Map();
    for (const [camper, [column]] of columnsOf) {
      const cell = board.offeringRows
        .flatMap(({ cells }) => cells)
        .filter((one) => one.offered && one.column.key === column.key)
        .sort(
          (a, b) =>
            this.rankOf(camper, column, a) - this.rankOf(camper, column, b)
        )[0];
      opensAt.set(camper, cell ? cell.key : null);
    }
    return this.namesOf(opensAt);
  }
  /**
   * Whom Assign moved because their elective closed (ELECT-4.13), by name, until the next Assign;
   * each opens where they are now, the first time they were moved. Seated nowhere, a camper is Not
   * Placed instead.
   */
  get movedRows() {
    const board = this.board;
    if (!board || !this.isAssigned) return [];
    const opensAt = new Map();
    for (const { camperId, timeKey, to } of this.moved[this.runId] || []) {
      const now = board.seatAt.get(`${camperId}|${timeKey}`);
      if (to && now && !opensAt.has(now.camper)) {
        opensAt.set(now.camper, `${timeKey}|${now.seat.offeringId}`);
      }
    }
    return this.namesOf(opensAt);
  }
  /** A row for each camper, by name: camper -> the board's cell it opens. */
  namesOf(opensAt) {
    const apart = toldApart(this.run, this.t);
    const byName = ([a], [b]) =>
      (a.name || "").localeCompare(b.name || "", "en");
    return [...opensAt].sort(byName).map(([camper, opens]) => ({
      camperId: camper.id,
      opens,
      name: camper.name,
      apart: apart.get(camper.id)
    }));
  }
  /** What the row "212 of 214 placed" opens to: the lists with someone in them. */
  get placedLists() {
    return [
      { key: "not-placed", head: "Not Placed", rows: this.notPlaced },
      { key: "moved", head: "Moved", rows: this.movedRows }
    ].filter(({ rows }) => rows.length > 0);
  }
  get hasPlacedLists() {
    return this.placedLists.length > 0;
  }
  /** Where an elective is among a camper's choices then; one not chosen comes last. */
  rankOf(camper, column, { offering }) {
    const ranked = this.board.chosen.rankAt(
      camper.id,
      column.key,
      offering.activityId
    );
    return ranked ? ranked.rank || 1 : Infinity;
  }
  get hasNotPlaced() {
    return this.notPlaced.length > 0;
  }
  /** At their time, where they are or on what they asked for first, the cursor on them. */
  handlePlacedRow(event) {
    const { opens, camper } = event.currentTarget.dataset;
    if (opens) this.openTime(opens, camper);
  }

  // ---------- Undo and Redo ----------

  get undoKeys() {
    return keysOf("undo");
  }
  get redoKeys() {
    return keysOf("redo");
  }
  /** A typing box keeps its own Undo. */
  handleUndoKey(event) {
    const path = event.composedPath ? event.composedPath() : [event.target];
    if (!path.some(takesTyping)) this.undoByKey(event);
  }
  /** The same keys with nothing focused, while this screen is the one shown. */
  handlePageKey(event) {
    const root = this.template.querySelector('[data-id="seats"]');
    const shown = !!root && root.getClientRects().length > 0;
    if (shown && !event.defaultPrevented && nothingFocused(event)) {
      this.undoByKey(event);
    }
  }
  undoByKey(event) {
    if (this.clearing || !this.changeable) return;
    const which = ["undo", "redo"].find((one) => isUndoKey(event, one));
    if (!which) return;
    event.preventDefault();
    const nothing = which === "undo" ? this.cannotUndo : this.cannotRedo;
    if (!nothing) this.takeBack(which, null);
  }

  // ---------- the counter's problems ----------

  handleProblem(event) {
    const key = event.currentTarget.dataset.key;
    const row = this.problemList
      .flatMap((s) => s.rows)
      .find((r) => r.key === key);
    if (!row || !row.target) return;
    if (row.target.view === "offering") {
      this.viewMode = "offering";
      this.openTime(row.target.cell);
    } else {
      this.viewMode = "camper";
      this.focusAfter = row.target.camperId
        ? `[data-camper-row="${cssEscape(row.target.camperId)}"]`
        : '[data-id="no-bunk"]';
    }
  }

  /** A lock that no longer applies is let go. */
  async unlockStray(seatId) {
    const seat = (this.view.seats || []).find((s) => s.id === seatId);
    const camper = seat && this.run.camperById.get(seat.camperId);
    if (!seat) return;
    await this.change(
      {
        camperId: seat.camperId,
        day: seat.day,
        blockId: seat.blockId,
        locked: false
      },
      `Unlocked ${camper ? camper.name : ""}.`,
      `Unlocked ${camper ? camper.name : ""}`,
      // The notice goes once unlocked: the next one's Unlock, or the main button.
      ['[data-id="stray"] button', PRIMARY],
      `[data-id="stray"] button[data-seat="${cssEscape(seatId)}"]`
    );
  }

  // ---------- What a camper asked for ----------

  /** A camper's name opens their panel, and closes it. */
  toggleAsked(camperId) {
    this.openAsked = this.openAsked === camperId ? null : camperId;
    if (this.openAsked) this.focusAfter = '[data-id="asked"]';
  }
  /** Closed by a key, the cursor goes back to the name; by a press elsewhere, it stays there. */
  closeAsked(camperId, isBack) {
    // The press that closes one camper's panel may just have opened another's.
    if (this.openAsked !== camperId) return;
    this.openAsked = null;
    if (isBack) this.focusAfter = `[data-asks="${cssEscape(camperId)}"]`;
  }

  /** Said here, but for a time that is open, which says it itself (c/electiveTime). */
  get statusText() {
    return this.openCell ? "" : this.status;
  }

  // ---------- Download (a final run's main button) ----------

  /** The mock-up's menu (downloads.png), and the rosters on paper (decision 53.4). */
  get downloadRows() {
    return [
      ["rosters", "Rosters", ICONS.rosters, ""],
      ["schedules", `${this.t.s("Camper")} Schedules`, ICONS.person, ""],
      ["report", "Full Report", ICONS.sheet, ""],
      ["campers", this.t.p("Camper"), ICONS.edit, "to edit and import again"]
    ].map(([value, label, icon, aside]) => ({
      value,
      label,
      icon,
      aside,
      dataId: `download-${value}`,
      name: aside ? `${label}, ${aside}` : label
    }));
  }

  /** The final run as the downloads read it: read once per run and revision. */
  async downloadData() {
    const view = this.view;
    const held = this.downloadHeld;
    if (
      held &&
      held.runId === view.run.id &&
      held.revision === view.revision &&
      held.terms === this.terms
    ) {
      return held.reading;
    }
    const data = await runDownload({ runId: view.run.id });
    const reading = readDownload(data, this.t);
    // One read while the engine gave no answer isn't kept: trying again reads it again.
    this.downloadHeld = reading.board.chosen.known
      ? {
          runId: view.run.id,
          revision: view.revision,
          terms: this.terms,
          reading
        }
      : null;
    return reading;
  }

  /** The season's activities by Id: names for choices of activities the set doesn't offer. */
  get activityNames() {
    const list = (this._setup && this._setup.activities) || [];
    return new Map(list.map((a) => [a.Id, a.Name]));
  }

  async download(kind) {
    if (this.busy || !this.isFinal) return;
    this.busy = true;
    this.error = null;
    try {
      const d = await this.downloadData();
      const made = {
        rosters: () => [rosterSheets(d), "rosters"],
        schedules: () => [camperScheduleSheets(d), "camper schedules"],
        report: () => [fullReportSheets(d), "full report"],
        campers: () => [
          campersSheets(d, this.activityNames),
          this.t.pIn("Camper")
        ]
      }[kind];
      if (!made) return;
      const [sheets, what] = made();
      const file = fileNameOf(downloadTitle(d, what));
      await downloadWorkbook(this, sheets, file);
      this.status = `Downloaded ${file}.`;
    } catch (e) {
      this.error = failed("Nothing was downloaded.", e);
    } finally {
      this.focusAfter = DOWNLOAD_MENU;
      this.busy = false;
    }
  }

  /** The rosters on paper: a page per offering, put on the page, printed, then taken off. */
  async printRosters() {
    if (this.busy || !this.isFinal) return;
    this.busy = true;
    this.error = null;
    try {
      const d = await this.downloadData();
      if (!this.printStyleLoaded) {
        try {
          await loadStyle(this, PRINT_STYLE);
          this.printStyleLoaded = true;
        } catch {
          // Without it the paper also shows the page around the rosters; they still print.
        }
      }
      this.printout = {
        pages: rosterPages(d),
        header: d.header,
        file: downloadTitle(d, "rosters")
      };
      this.printPending = true;
    } catch (e) {
      this.error = failed("The rosters weren't printed.", e);
    } finally {
      this.focusAfter = DOWNLOAD_MENU;
      this.busy = false;
    }
  }

  startPrint() {
    this.printPending = false;
    this.afterPrint = () => this.endPrint();
    window.addEventListener("afterprint", this.afterPrint);
    window.print();
  }
  endPrint() {
    if (this.afterPrint) {
      window.removeEventListener("afterprint", this.afterPrint);
      this.afterPrint = null;
    }
    this.printout = null;
  }
  connectedCallback() {
    this.connected = true;
    this.onPageKey = (event) => this.handlePageKey(event);
    window.addEventListener("keydown", this.onPageKey);
  }
  disconnectedCallback() {
    this.barFit.stop();
    window.removeEventListener("keydown", this.onPageKey);
    this.connected = false;
    this.endPrint();
  }
}

function firstName(name) {
  return String(name || "").split(" ")[0];
}

function cssEscape(text) {
  return String(text).replace(/["\\]/g, "\\$&");
}
