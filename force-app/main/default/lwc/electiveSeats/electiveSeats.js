import { LightningElement, api } from "lwc";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import assignSeats from "@salesforce/apex/ElectiveSeatsController.assignSeats";
import changeSeat from "@salesforce/apex/ElectiveSeatsController.changeSeat";
import finalizeRun from "@salesforce/apex/ElectiveSeatsController.finalizeRun";
import startNewVersion from "@salesforce/apex/ElectiveSeatsController.startNewVersion";
import runDownload from "@salesforce/apex/ElectiveSeatsController.runDownload";
import clearPicture from "@salesforce/apex/ElectiveSeatsController.clearPicture";
import clearElectives from "@salesforce/apex/ElectiveSeatsController.clearElectives";
import { loadStyle } from "lightning/platformResourceLoader";
import PRINT_STYLE from "@salesforce/resourceUrl/Print";
import { BarFit } from "c/barFit";
import {
  History,
  isUndoKey,
  keysOf,
  nothingFocused,
  takesTyping
} from "c/undo";
import { gridMinWidth } from "c/scheduleViews";
import { downloadWorkbook, fileNameOf } from "c/download";
import {
  closeRefusal,
  failed,
  doneButUnshown,
  floatRefusal,
  saveFailed
} from "c/errors";
import { savingNow } from "c/savingNow";
import { buildTerms, countOf, electiveSeatsTitle, shortDate } from "c/terms";
import { scheduleOptions } from "c/electiveEngine";
import { placeSeats } from "./place";
import { assignRequest, engineInput, movedOf } from "./asking";
import { buildBoard, needsLook, problemSections } from "./board";
import { readRun, toldApart } from "./reading";
import { askedFor } from "./asked";
import { askedAt, electiveAt } from "./time";
import { NO_SEAT, seatIn, standOf, standsAsLeft, whyNotBack } from "./takeBack";
import {
  camperScheduleSheets,
  campersSheets,
  downloadTitle,
  fullReportSheets,
  readDownload,
  rosterPages,
  rosterSheets
} from "./downloads";
import {
  campersGoing,
  clearBoard,
  clearCell,
  saysAnything,
  workingWords
} from "./clear";

const MEMO = new WeakMap();
const COMMITTED = "Committed";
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
const TIME = '[data-id="time"]';
const PRIMARY = '[data-id="primary"]';
// Import choices and Assign again: one rail menu, where the cursor goes back after Assign again.
const BUILD_MENU_SELECTOR = '[data-id="build-menu"]';
const EDIT_MENU = '[data-id="edit-menu"]';
// The run's menu: where the cursor goes after Finalize (the main button is then held for good)
// and after Start a new version (the menu it was chosen from).
const STATE_MENU = PRIMARY;
const DOWNLOAD_MENU = PRIMARY;
const CLEAR_HEADING = '[data-id="clear-heading"]';
// A large camp's save goes on in the background (repo ADR 0018 choice 59): the screen reads it
// again this often, its button saying how far it got, until it is done or stopped.
const FOLLOW_MS = 3000;
// Reads in a row that may fail while following before it is said.
const FAILED_READS = 5;
// The one timer: eslint.config.js and code-analyzer.yml allow it in this file only.
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const count = (n) => Number(n || 0).toLocaleString("en-US");
/** "Saving stopped after 9,000 of 12,000. Why." for a save that stopped in the background. */
const stoppedWords = (verb, save) =>
  `${verb} stopped after ${count(save.done)} of ${count(save.total)}. ${save.problem}`;

// The menus' glyphs (the mock-ups' icons), one path each.
const ICONS = {
  rosters: "M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01",
  print: "M4.5 6V2.5h7V6M4.5 11.5h-2v-5h11v5h-2M4.5 9.5h7v4h-7Z",
  person:
    "M5.5 5.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M3 13.5c.6-2.6 2.6-4 5-4s4.4 1.4 5 4",
  sheet: "M2.5 2.5h11v11h-11ZM2.5 6.5h11M6.5 6.5v7",
  edit: "M10.5 3 13 5.5 6 12.5H3.5V10Z",
  trash: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5"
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
export default class ElectiveSeats extends LightningElement {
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
    return this.workingNow;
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
    // The refusal's button goes with it, however it is put away (ELECT-5.12).
    if (!message) this.errorAction = null;
  }
  // The refusal's action in place ("Schedule changed. Assign Again first." offers Assign again).
  errorAction = null;
  status = "";
  focusAfter = null;
  // Undo and Redo (ELECT-5.16): moves and locks made by hand here, and the seats the last of them
  // left. Once anything else has changed those, there is nothing to take back.
  history = new History();
  historyAt = null;
  // By run, whom its last Assign here moved out of something closed: for this visit (ELECT-4.13).
  moved = {};
  // The latest read asked for of a run, and of the season's runs: an earlier one's answer is dropped.
  loadTicket = 0;
  situationTicket = 0;
  // How many times the runs were read again after a save: a read asked for before one is older.
  refreshed = 0;
  // The run openWeek asked for before the season's runs were read. Not its set and week: with no setup
  // yet those are `opening`'s, and if that names others this run isn't there, so the start is the usual one.
  askedEarly = null;
  // How many save answers were shown: a read sent before one never replaces it (ELECT-5.12).
  answered = 0;
  // While a run is read with nothing of it on screen yet.
  reading = false;
  // Downloads: the final run as they read it (one read per run and revision), and the rosters
  // on paper while they print.
  downloadHeld = null;
  printout = null;
  printPending = false;
  printStyleLoaded = false;
  // End-of-season Clear: open, its picture, which week (null: the whole season), why refused,
  // and where the cursor goes back to.
  clearing = false;
  // The camper whose panel is open: what they asked for.
  openAsked = null;
  clearData = null;
  clearWeekId = null;
  clearError = null;
  clearFrom = null;
  // A save going on in the background: { done, total }, shown on the button that started it.
  saveProgress = null;
  failedReads = 0;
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
    this.errorAction = null;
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
    const bar = this.template.querySelector(".bar");
    if (!bar) {
      this.barFit.stop();
      return;
    }
    this.barFit.watch(
      bar,
      [
        bar.childElementCount,
        this.setName,
        this.weekId,
        this.scheduleId,
        this.primaryLabel,
        this.showsAssign,
        this.clearLabel,
        ...this.clearScopes.map(({ label }) => label)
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

  // ---------- the start: the season's runs, and which one is shown ----------

  // Never for two seasons: another one's setup comes to a new screen (campSetup.js loadSeason).
  async loadSituation() {
    const seasonId = this._setup.season.Id;
    // Its own ticket: a week picked meanwhile never drops the season's runs (ELECT-5.11).
    const ticket = ++this.situationTicket;
    const { refreshed } = this;
    try {
      const situation = await seatsSetup({ seasonId });
      if (ticket !== this.situationTicket) return;
      if (refreshed !== this.refreshed) {
        // A save here added or changed a run since: read again, with that run in it.
        await this.loadSituation();
        return;
      }
      const isFirst = !this.situation;
      this.situation = situation;
      this.pickStart(isFirst);
      await this.loadRun();
    } catch (e) {
      if (ticket !== this.situationTicket) return;
      this.error = failed(`Couldn't open ${this.screenTitle}.`, e);
    }
  }

  /**
   * Opens on a run (Roots' hand, repo ADR 0020 choice 10: the offerings kept below their minimum
   * are that run's): its set, week, schedule and the run itself; when that run is gone, its set
   * and week as before. Always true: nothing here waits to change week.
   */
  @api
  openWeek(weekId, setId, scheduleId, runId) {
    const set = this.sets.some((s) => s.Id === setId) ? setId : this.setId;
    const week = this.weeks.some((w) => w.Id === weekId) ? weekId : this.weekId;
    const run = this.runAsked(set, week, scheduleId, runId);
    if (!this.isLoaded) this.askedEarly = { scheduleId, runId };
    if (
      set !== this.setId ||
      week !== this.weekId ||
      (run && run.id !== this.runId)
    ) {
      this.setId = set;
      this.weekId = week;
      this.scheduleId = run ? run.scheduleId : null;
      this.error = null;
      this.runId = run ? run.id : null;
      this.pickSchedule();
      this.loadRun().catch(() => {});
    }
    return true;
  }

  /** The run asked for, while it is still the season's and on that set and week; else null. */
  runAsked(setId, weekId, scheduleId, runId) {
    return (
      this.runs.find(
        (r) =>
          r.id === runId &&
          r.setId === setId &&
          r.weekId === weekId &&
          r.scheduleId === scheduleId
      ) || null
    );
  }

  /**
   * Where the screen starts: as it was, else where it was opened on (opening), else the latest
   * run's set and week, else the first. The run it was opened on is only for the first time: read
   * again, the screen stays where the person has gone since.
   */
  pickStart(isFirst) {
    const runs = this.runs;
    const latest = runs.length ? runs[runs.length - 1] : null;
    const asked = this.opening || {};
    if (!this.sets.some((s) => s.Id === this.setId)) {
      this.setId = this.sets.some((s) => s.Id === asked.setId)
        ? asked.setId
        : latest
          ? latest.setId
          : this.sets.length
            ? this.sets[0].Id
            : null;
    }
    if (!this.weeks.some((w) => w.Id === this.weekId)) {
      this.weekId = this.weeks.some((w) => w.Id === asked.weekId)
        ? asked.weekId
        : latest
          ? latest.weekId
          : this.weeks.length
            ? this.weeks[0].Id
            : null;
    }
    const { scheduleId, runId } = this.askedEarly || asked;
    this.askedEarly = null;
    const run = this.runAsked(this.setId, this.weekId, scheduleId, runId);
    if (isFirst && run && !this.runId) {
      this.scheduleId = run.scheduleId;
      this.runId = run.id;
    }
    this.pickSchedule();
  }

  pickSchedule() {
    const options = this.scheduleOptions;
    if (!options.some((o) => o.value === this.scheduleId)) {
      // The schedule of this set's latest run on the week (as Roots' hand counts it: RootsSeats).
      const latest = this.runs
        .filter(
          (r) =>
            r.setId === this.setId &&
            r.weekId === this.weekId &&
            options.some((o) => o.value === r.scheduleId)
        )
        .pop();
      this.scheduleId = latest
        ? latest.scheduleId
        : options.length
          ? options[0].value
          : null;
    }
    const mine = this.runsHere;
    if (!mine.some((r) => r.id === this.runId)) {
      const committed = mine.find((r) => r.status === COMMITTED);
      this.runId = committed ? committed.id : mine.length ? mine[0].id : null;
    }
  }

  async loadRun() {
    const runId = this.runId;
    this.openCell = null;
    this.openAsked = null;
    // Taken before "no run", so a slow read of a run already left never lands over this.
    const ticket = ++this.loadTicket;
    this.followWaiting = null;
    if (this.view && this.view.run.id !== runId) this.takeOff();
    this.reading = Boolean(runId) && !this.view;
    if (!runId) return;
    // A save's answer shown while this is read is newer than the read, and may be of the version it
    // started: the read then shows nothing, and says nothing if it fails.
    const answered = this.answered;
    try {
      const view = await openRun({ runId });
      if (ticket !== this.loadTicket) return;
      if (this.answered !== answered) return;
      this.view = view;
      this.reading = false;
      if (view.save && view.save.problem) {
        this.sayStopped(view);
      } else if (view.save && this.busy) {
        // Another run's work still holds the buttons: this save is followed once that is done.
        this.followWaiting = view;
      } else if (view.save) {
        await this.followOpened(view);
      }
    } catch (e) {
      // A run already left says nothing over the run now shown.
      if (ticket !== this.loadTicket || this.answered !== answered) return;
      this.reading = false;
      this.sayOpenFailed(e);
    }
  }

  /**
   * ELECT-5.12: another run is opened, so this one's seats go at once, with every button that acts
   * on them, Clear's own too (it named this one's week): never under the other's name, however long
   * its read takes, or if it fails.
   */
  takeOff() {
    this.view = null;
    this.errorAction = null;
    if (this.clearing && !this.busy) this.handleClearCancel();
  }

  /** ELECT-5.11: the run on screen couldn't be read. */
  sayOpenFailed(e) {
    this.error = failed(
      `Couldn't open these ${this.t.sIn("Elective")} ${this.t.pIn("Seats")}.`,
      e
    );
  }

  /**
   * Opened while a large save goes on (by this person or another): its buttons wait for it. A
   * Finalize that ends there tells every screen's Versions (WEEK-6.7; ELECT-5.9: not before).
   */
  async followOpened(view) {
    this.busy = true;
    try {
      const ended = await this.followSave(view);
      if (ended && ended.save && ended.save.problem) {
        this.sayStopped(ended);
      } else if (ended && !ended.save && ended.run.status === FINAL) {
        this.versionsChanged(ended.run);
      }
    } finally {
      this.busy = false;
    }
  }

  /** A save's answer shown: a read of the run sent before it never puts older seats back. */
  showAnswer(view) {
    this.view = view;
    this.reading = false;
    this.answered++;
  }

  /** Its seats were cleared: none is open until the season is read again, whatever was asked before. */
  closeRun() {
    this.runId = null;
    this.view = null;
    this.reading = false;
    this.answered++;
  }

  /**
   * ELECT-5.12: an answer for runId is still this screen's: no run or week was opened since
   * (ticket), or its run is back on screen.
   */
  isHere(ticket, runId) {
    return ticket === this.loadTicket || this.runId === runId;
  }

  /**
   * ELECT-5.12: a save that failed after the screen moved on is said naming its seats ("Chugim ·
   * Week 1"), never over what the screen now says, and with no button: Assign again would act on
   * the run now shown.
   */
  sayElsewhere(seatsName, message) {
    if (this.error) return;
    this.error = `${seatsName}: ${message}`;
    this.errorAction = null;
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

  get runs() {
    return (this.situation && this.situation.runs) || [];
  }
  get sets() {
    return (
      (this._setup && this._setup.electives && this._setup.electives.sets) || []
    );
  }
  get weeks() {
    return (this._setup && this._setup.weeks) || [];
  }
  get setOptions() {
    return this.sets.map((s) => ({ label: s.Name, value: s.Id }));
  }
  /** One set is only named; with more, it is a choice. */
  get asksSet() {
    return this.sets.length > 1;
  }
  get setName() {
    const set = this.sets.find(({ Id }) => Id === this.setId);
    return set ? set.Name : "";
  }
  get weekOptions() {
    return this.weeks.map((w) => ({ label: w.Name, value: w.Id }));
  }
  /** The week's working schedules (Bring in choices' list): a run names the one it assigns against. */
  get scheduleOptions() {
    return scheduleOptions(this._setup, this.weekId);
  }
  /** The schedule picker's whole name, on hover (its choice stops at about 8em). */
  get scheduleName() {
    const shown = this.scheduleOptions.find((o) => o.value === this.scheduleId);
    return shown ? shown.label : null;
  }
  /** "Schedule:" only when the week has more than one schedule (desktop D2.7). */
  get asksSchedule() {
    return this.scheduleOptions.length > 1;
  }
  /** This set's runs on this week's schedule, newest first. */
  get runsHere() {
    return this.runs
      .filter(
        (r) =>
          r.setId === this.setId &&
          r.weekId === this.weekId &&
          r.scheduleId === this.scheduleId
      )
      .reverse();
  }
  /** "Elective seats", or the camp's "Chug spots" (wiki decision 66, word walk W1). */
  get screenTitle() {
    return electiveSeatsTitle(this.t);
  }
  get setWord() {
    return this.t.s("ElectiveSet");
  }
  get weekWord() {
    return this.t.s("Week");
  }
  get isLoaded() {
    return !!this.situation;
  }
  get hasNoSets() {
    return this.isLoaded && this.sets.length === 0;
  }
  get showsPickers() {
    return this.isLoaded && this.sets.length > 0;
  }
  get hasNoRun() {
    return this.showsPickers && !this.runId;
  }
  get noSetsText() {
    return `No ${this.t.pIn("ElectiveSet")} yet. Make one on ${this.t.p("Elective")} first.`;
  }
  get noRunText() {
    const set = this.sets.find((s) => s.Id === this.setId);
    const week = this.weeks.find((w) => w.Id === this.weekId);
    // With more than one schedule, the one picked: Week 1's choices may be on the other one
    // (word walk W6: "…on Week 1's Generated Schedule yet.").
    const schedule = this.asksSchedule
      ? this.scheduleOptions.find((o) => o.value === this.scheduleId)
      : null;
    if (schedule && week) {
      return `No choices imported for ${set ? set.Name : ""} on ${week.Name}'s ${schedule.label.replace(" · Published", "")} yet.`;
    }
    return `No choices imported for ${set ? set.Name : ""} in ${week ? week.Name : ""} yet.`;
  }

  async handleSet(event) {
    this.setId = event.detail.value;
    await this.afterPick();
  }
  async handleWeek(event) {
    this.weekId = event.detail.value;
    this.scheduleId = null;
    await this.afterPick();
  }
  async handleSchedule(event) {
    this.scheduleId = event.detail.value;
    await this.afterPick();
  }
  async afterPick() {
    this.runId = null;
    this.error = null;
    this.pickSchedule();
    await this.loadRun();
  }

  /** Another of this set's runs, from the run's menu. */
  async handleRunMenu(event) {
    const value = event.detail.value;
    if (value === "new") {
      await this.newVersion();
      return;
    }
    // The run named again, when it couldn't be read, reads it again.
    if (value && (value !== this.runId || !this.view)) {
      this.runId = value;
      this.error = null;
      await this.loadRun();
    }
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
  get noTimesText() {
    const set = this.sets.find((s) => s.Id === this.setId);
    const week = this.weeks.find((w) => w.Id === this.weekId);
    const schedule = this.scheduleOptions.find(
      (o) => o.value === this.scheduleId
    );
    return `${set ? set.Name : ""} isn't on ${week ? week.Name : ""}'s ${schedule ? schedule.label : "schedule"} yet.`;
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
  get isByOffering() {
    return this.viewMode === "offering";
  }
  /** Said to a screen reader: the seats of the week just picked are on their way. */
  get isReading() {
    return String(this.reading);
  }
  get workClass() {
    return this.isByCamper ? "work work_campers" : "work";
  }

  get isByCamper() {
    return this.viewMode === "camper";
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

  /** Before Finalize: Assign seats, then Finalize. A final run's main button is Download. */
  get primaryLabel() {
    if (this.saveProgress) {
      return `Saving ${count(this.saveProgress.done)} of ${count(this.saveProgress.total)}`;
    }
    if (this.isFinal) return FINAL;
    // Nothing to finalize (the set isn't on the schedule, or the run isn't read): the menu holds
    // only the versions.
    if (!this.view || this.hasNoTimes) return "Versions";
    return this.isAssigned ? FINALIZE_LABEL : assignLabel(this.t);
  }
  /** What Assign assigns: a phone's bar has room for Assign alone. */
  get assignsWhat() {
    return this.saveProgress ? null : ` ${this.t.p("Seats")}`;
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
  get showsClear() {
    return this.editable && this.showsBoard;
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

  /**
   * A save too big for one request goes on in the background (repo ADR 0018 choice 59): the run
   * is read again until it is done or stopped, the main button saying how far it got. Returns the
   * run as it ended (null when the screen moved on to another run or was left).
   */
  async followSave(view) {
    const runId = view.run.id;
    const now = await this.follow(
      view,
      () => this.runId === runId,
      () => openRun({ runId })
    );
    this.saveProgress = null;
    // Another run may have been opened while it was read this last time.
    if (!now || this.runId !== runId) return null;
    this.showAnswer(now);
    return now;
  }

  /**
   * Reads a save in the background again after a pause, its progress on the button, until it is
   * done or stopped (returned as it ended), or the screen moved on (null).
   */
  async follow(now, stillHere, read) {
    if (!now || !now.save || now.save.problem) return now;
    this.saveProgress = now.save;
    await pause(FOLLOW_MS);
    if (!this.connected || !stillHere()) return null;
    return this.follow(await this.readAgain(read, now), stillHere, read);
  }

  /**
   * One read while a save goes on in the background. A read that fails (the network for a moment)
   * keeps what was last read and tries again on the next turn; it says nothing about the save,
   * which goes on. Only several in a row are said, as a read that failed.
   */
  async readAgain(read, last) {
    try {
      const fresh = await read();
      this.failedReads = 0;
      return fresh;
    } catch (e) {
      this.failedReads = (this.failedReads || 0) + 1;
      if (this.failedReads >= FAILED_READS) {
        this.failedReads = 0;
        throw e;
      }
      return last;
    }
  }

  /** Why a save in the background stopped, said as a refusal is, with Assign again beside it. */
  sayStopped(view) {
    this.error = stoppedWords("Saving", view.save);
    this.errorAction = view.run.status === COMMITTED ? "assign" : null;
  }

  /**
   * Assign seats: the engine places everyone it can around the locks, in the browser, and the
   * server checks and saves the seats. Nothing in a setup stops it (engine care PR 8): what the
   * engine couldn't honour is in the problems.
   * The button that started it is held while saving, so the cursor goes back to it once done
   * (WCAG 2.4.3): focusAfter, the main button unless said otherwise.
   */
  async assign(focusAfter = PRIMARY) {
    if (this.busy || !this.view) return;
    // The run this save is for: a run opened meanwhile never hears about its menu.
    const ticket = this.loadTicket;
    const runId = this.view.run.id;
    const seatsName = this.view.run.name;
    this.busy = true;
    this.error = null;
    this.errorAction = null;
    this.status = `Assigning ${this.t.pIn("Seats")}…`;
    const notAssigned = `${this.t.p("Seats")} weren't assigned.`;
    const assignDone = `Assign ${this.t.pIn("Seats")} for ${seatsName} was done`;
    // CORE-6.25: whether it left the screen, whether the server answered it (then it goes on in
    // the background: never said as not done), and whether it is known to be done.
    let sent = false;
    let accepted = false;
    let done = false;
    try {
      const run = readRun(this.view);
      const placed = await placeSeats(engineInput(run).input);
      const request = assignRequest(run, placed);
      const moved = movedOf(run, request);
      sent = true;
      let view = await this.telling(
        assignSeats({ request: JSON.stringify(request) }),
        {
          work: `assign ${runId}`,
          seatsName,
          done: `${this.t.p("Seats")} assigned.`,
          notDone: notAssigned,
          options: { whether: assignDone }
        }
      );
      accepted = true;
      this.moved = { ...this.moved, [runId]: moved };
      done = !view.save;
      // Another run or week was opened meanwhile: its seats stay on screen, not these (ELECT-5.12).
      if (!this.isHere(ticket, runId)) {
        view = null;
      } else {
        this.showAnswer(view);
        view = await this.followSave(view);
        done = !!view && !(view.save && view.save.problem);
      }
      if (view && view.save && view.save.problem) {
        this.sayStopped(view);
        this.status = "";
      } else if (view) {
        const board = buildBoard(readRun(view), this.t);
        this.status = `${board.counter.placed} of ${board.counter.total} placed.`;
      } else {
        // The screen moved on: "Assigning…" isn't left on another run.
        this.status = "";
      }
      await this.refreshRuns(ticket);
    } catch (e) {
      const said = done
        ? doneButUnshown(e)
        : saveFailed(notAssigned, e, {
            sent,
            accepted,
            whether: assignDone
          });
      if (this.isHere(ticket, runId)) this.error = said;
      else this.sayElsewhere(seatsName, said);
      this.status = "";
    } finally {
      if (this.isHere(ticket, runId)) this.focusAfter = focusAfter;
      this.busy = false;
    }
  }

  async finalize() {
    if (this.busy || !this.view) return;
    // The run this save is for: a run opened meanwhile never hears about its menu.
    const ticket = this.loadTicket;
    const runId = this.view.run.id;
    const seatsName = this.view.run.name;
    this.busy = true;
    this.error = null;
    this.errorAction = null;
    let accepted = false;
    let done = false;
    try {
      const view = await this.telling(
        finalizeRun({ runId, revision: this.view.revision }),
        {
          work: `finalize ${runId}`,
          seatsName,
          done: "Finalized.",
          notDone: "Not finalized.",
          options: { whether: `${seatsName} was finalized` }
        }
      );
      accepted = true;
      done = !view.save;
      // Another run or week was opened meanwhile: that one's screen is shown, not this one's end;
      // the run menu and every screen's Versions still learn of it (ELECT-5.12, WEEK-6.7).
      if (!this.isHere(ticket, runId)) {
        await this.refreshRuns(ticket);
        // Still saving in the background: Versions hears once it is done (ELECT-5.9).
        if (!view.save) this.versionsChanged(view.run);
        return;
      }
      this.showAnswer(view);
      const ended = await this.followSave(view);
      if (!ended) return;
      if (ended.save && ended.save.problem) {
        this.error = stoppedWords("Finalizing", ended.save);
        return;
      }
      done = true;
      this.status = `Finalized: ${this.stateLabel}.`;
      await this.refreshRuns(ticket);
      this.versionsChanged(ended.run);
    } catch (e) {
      const said = done
        ? doneButUnshown(e)
        : saveFailed("Not finalized.", e, {
            accepted,
            whether: `${seatsName} was finalized`
          });
      if (this.isHere(ticket, runId)) {
        this.error = said;
        if (/Assign Again first/.test(said)) this.errorAction = "assign";
      } else {
        this.sayElsewhere(seatsName, said);
      }
    } finally {
      // Final: the main button becomes Download, and the cursor goes to it; refused, back to
      // Finalize.
      if (this.isHere(ticket, runId)) {
        this.focusAfter = [PRIMARY, DOWNLOAD_MENU, STATE_MENU];
      }
      this.busy = false;
    }
  }

  async newVersion() {
    if (this.busy || !this.view) return;
    // The run this save is for: a run opened meanwhile never hears about its menu.
    const ticket = this.loadTicket;
    const runId = this.view.run.id;
    const seatsName = this.view.run.name;
    this.busy = true;
    this.error = null;
    const notReopened = `${this.t.p("Seats")} not reopened.`;
    const reopened = `a new version of ${seatsName} was started`;
    try {
      const view = await this.telling(startNewVersion({ runId }), {
        work: `reopen ${runId}`,
        seatsName,
        done: "A new draft was started.",
        notDone: notReopened,
        options: { whether: reopened }
      });
      // Another run or week was opened meanwhile: the screen stays there (ELECT-5.12).
      if (!this.isHere(ticket, runId)) {
        await this.refreshRuns(ticket);
        return;
      }
      this.showAnswer(view);
      this.runId = view.run.id;
      this.status = `A new draft of these ${this.t.pIn("Seats")}, with the choices, locks and moves made by hand.`;
      await this.refreshRuns(ticket);
    } catch (e) {
      const said = saveFailed(notReopened, e, { whether: reopened });
      if (this.isHere(ticket, runId)) this.error = said;
      else this.sayElsewhere(seatsName, said);
    } finally {
      if (this.isHere(ticket, runId)) this.focusAfter = STATE_MENU;
      this.busy = false;
    }
  }

  /** The season's runs read again after a save (a run's state changed, or one was added). */
  async refreshRuns(ticket = this.loadTicket) {
    this.refreshed++;
    try {
      this.situation = await seatsSetup({ seasonId: this._setup.season.Id });
    } catch (e) {
      // The run on screen is already right; its menu isn't, and the screen says so: never over
      // a run opened since, nor over what is already said (a save that stopped says why).
      if (ticket !== this.loadTicket || this.error) return;
      this.error = doneButUnshown(e);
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

  // ---------- By offering: the counts, and the roster beside ----------

  get offeringRows() {
    const board = this.board;
    if (!board) return [];
    return board.offeringRows.map((row) => ({
      ...row,
      cells: row.cells.map((cell) => ({
        ...cell,
        className: cellClass(cell),
        name: cellName(row, cell, this.lookWords(cell)),
        lookWords: this.lookWords(cell),
        countText: cell.dropped ? "Dropped" : String(cell.count),
        droppedText: cell.dropped
          ? `had ${cell.dropped.had} of ${cell.dropped.needed}`
          : "",
        offeredNot: !cell.offered
      }))
    }));
  }
  /** What a seat cell's needs-a-look dot is about, on hover and read out (word walk W3). */
  lookWords(cell) {
    if (cell.dropped) return "";
    if (cell.over) return `Over its ${this.t.pIn("Seats")}`;
    return cell.below ? "Below its minimum" : "";
  }
  get columns() {
    const board = this.board;
    return board ? board.columns : [];
  }
  /** By camper: the week's times once each, whoever they are for. */
  get camperTimes() {
    const board = this.board;
    return board ? board.camperTimes : [];
  }
  /** A bunk's heading row spans the whole table. */
  get columnSpan() {
    return String(this.camperTimes.length + 1);
  }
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

  handleCell(event) {
    this.openTime(event.currentTarget.dataset.cell);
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
    return this.openAsked
      ? askedAt(this.run, this.board, this.openAsked, this.opened, this.t)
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

  /** One seat by hand, which Undo can then take back: label says it there. */
  async change(fields, said, label, focusAfter = TIME, from = null) {
    if (!this.canChange) return;
    if (!this.historyStands) this.history.clear();
    const before = seatIn(this.view, fields);
    const view = await this.save(fields, said, focusAfter, from);
    if (!view) return;
    const { camperId, day, blockId } = fields;
    const after = seatIn(view, fields);
    this.history.record({
      id: standOf(view),
      label,
      runs: [{ camperId, day, blockId, before, after }]
    });
    this.historyAt = standOf(view);
  }

  // ---------- Undo and Redo ----------

  get historyStands() {
    return !!this.view && this.historyAt === standOf(this.view);
  }
  get cannotUndo() {
    return !(this.canWork && this.historyStands && this.history.canUndo);
  }
  get cannotRedo() {
    return !(this.canWork && this.historyStands && this.history.canRedo);
  }
  get undoTitle() {
    return this.cannotUndo ? "Undo" : `Undo: ${this.history.undoLabel}`;
  }
  get redoTitle() {
    return this.cannotRedo ? "Redo" : `Redo: ${this.history.redoLabel}`;
  }
  get undoKeys() {
    return keysOf("undo");
  }
  get redoKeys() {
    return keysOf("redo");
  }
  handleUndo() {
    if (!this.cannotUndo) this.takeBack("undo", EDIT_MENU);
  }
  handleRedo() {
    if (!this.cannotRedo) this.takeBack("redo", EDIT_MENU);
  }
  /**
   * Undo (or Redo): the camper's seat as it was before (or after) the change, its lock with it, in
   * one save. Refused, the change stays where it was in the list, but for one setup no longer
   * allows (its elective isn't offered then): that is said, and the next press reaches the one before it. A seat
   * changed again since by one passed over like that is left as it is. from: where the cursor was.
   */
  async takeBack(which, from) {
    const { step, runs } = this.history.next(which);
    const [change] = runs;
    const changed = this.view;
    const { camperId, day, blockId, after } = change;
    const notChanged = `That ${this.t.sIn("Seats")} wasn't changed.`;
    if (!standsAsLeft(this.view, change)) {
      this.error = `${notChanged} It was changed again later, and that change can't be ${which === "undo" ? "undone" : "made again"}.`;
      this.focusAfter = [from, TIME, PRIMARY].filter(Boolean);
      return;
    }
    const view = await this.save(
      { camperId, day, blockId, putBack: after || NO_SEAT },
      `${which === "undo" ? "Undone" : "Redone"}: ${step.label}`,
      this.openCell ? TIME : from,
      from,
      async () => {
        const why = await this.goneSince(changed, change);
        if (!why) return null;
        this.history.forget(step.id);
        return `${notChanged} ${why}`;
      }
    );
    if (!view) return;
    this.history[which]();
    this.historyAt = standOf(view);
  }
  /**
   * After a refusal, the seats read again: what in setup keeps this one from going back; null for
   * any other reason (someone else's change, no answer). view: the seats it was made on, as another
   * week may be on screen by now.
   */
  async goneSince(view, change) {
    try {
      const now = await openRun({ runId: view.run.id });
      return standOf(now) === standOf(view) ? whyNotBack(now, change) : null;
    } catch {
      return null;
    }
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

  /**
   * One seat saved; the run comes back as it now is, and what changed is said. The cursor then
   * goes to the roster, or to focusAfter when the change came from elsewhere. Refused, it goes
   * back to the control that asked (from), or the roster heading when that is gone, never to the
   * page (the controls were off while it was sent; WCAG 2.4.3). Returns the run saved, or null.
   */
  async save(fields, said, focusAfter, from, whyRefused = () => null) {
    // The run this change is for: a run or week opened meanwhile keeps its own (ELECT-5.12).
    const ticket = this.loadTicket;
    const runId = this.view.run.id;
    const seatsName = this.view.run.name;
    this.busy = true;
    this.error = null;
    let done = null;
    const notChanged = `That ${this.t.sIn("Seats")} wasn't changed.`;
    const options = { whether: `the change to ${seatsName} was saved` };
    try {
      const { camperId, day, blockId } = fields;
      const view = await this.telling(
        changeSeat({
          request: JSON.stringify({
            runId,
            revision: this.view.revision,
            ...fields
          })
        }),
        {
          work: `seat ${runId} ${camperId} ${day} ${blockId}`,
          seatsName,
          done: said,
          notDone: notChanged,
          options
        }
      );
      if (this.isHere(ticket, runId)) {
        this.showAnswer(view);
        this.status = said;
      }
      done = view;
    } catch (e) {
      const refused =
        (await whyRefused()) ||
        saveFailed(notChanged, e, options);
      if (this.isHere(ticket, runId)) this.error = refused;
      else this.sayElsewhere(seatsName, refused);
    } finally {
      if (this.isHere(ticket, runId)) {
        this.focusAfter = done
          ? focusAfter
          : [from, TIME, PRIMARY].filter(Boolean);
      }
      this.busy = false;
    }
    return done;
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

  async handleUnlockStray(event) {
    const seatId = event.currentTarget.dataset.seat;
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
  get strayRows() {
    const board = this.board;
    if (!board || !this.isCommitted) return [];
    return board.problems.stray.map((s) => ({
      key: s.seat.id,
      seatId: s.seat.id,
      text: `${s.camper.name}'s lock no longer applies.`,
      label: `Unlock ${s.camper.name}`
    }));
  }

  // ---------- By camper ----------

  get camperSections() {
    const board = this.board;
    if (!board) return [];
    return board.camperSections.map((section) => ({
      ...section,
      // Said as one name: "Bunk 1, 2 campers", never "Bunk 12" (word walk 2026-11-12).
      spoken: `${section.name}, ${countOf(this.t, section.count, "Camper")}${
        section.noBunk ? ", needs a look" : ""
      }`,
      dataId: section.noBunk ? "no-bunk" : `group-${section.key}`,
      rows: section.rows.map((row) => ({
        key: row.key,
        camperId: row.camper.id,
        name: row.camper.name,
        ...this.askedOf(row.camper.id),
        cells: row.cells.map((cell) => ({
          ...cell,
          className: cell.unplaced
            ? "camper-cell camper-cell_empty"
            : "camper-cell",
          text: cell.attends && !cell.unplaced ? cell.name : "",
          words: cell.words ? ` · ${cell.words}` : "",
          unplacedName: `${row.camper.name}: no ${this.t.sIn("Seats")}`,
          unplacedWords: `No ${this.t.sIn("Seats")} yet`
        }))
      }))
    }));
  }

  // ---------- What a camper asked for (their name, in both views) ----------

  /** The panel's words, for the one camper whose panel is open. */
  askedOf(camperId) {
    const isOpen = this.openAsked === camperId;
    return {
      askedExpanded: String(isOpen),
      asked: isOpen
        ? askedFor(this.run, this.board.seatAt, camperId, this.t)
        : null
    };
  }

  handleName(event) {
    const id = event.currentTarget.dataset.camper;
    this.openAsked = this.openAsked === id ? null : id;
    if (this.openAsked) this.focusAfter = '[data-id="asked"]';
  }
  /** Closed by a key, the cursor goes back to the name; by a press elsewhere, it stays there. */
  handleAskedClose(event) {
    const id = event.currentTarget.dataset.camper;
    // The press that closes one camper's panel may just have opened another's.
    if (this.openAsked !== id) return;
    this.openAsked = null;
    if (event.detail.back) {
      this.focusAfter = `[data-asks="${cssEscape(id)}"]`;
    }
  }

  /** Said here, but for a time that is open, which says it itself (c/electiveTime). */
  get statusText() {
    return this.openCell ? "" : this.status;
  }

  // ---------- Download (a final run's main button) ----------

  get trashIcon() {
    return ICONS.trash;
  }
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

  // ---------- End-of-season Clear (decision 59, clear-b) ----------

  /** Clear takes over the screen: the summer is read and drawn, the whole season picked. */
  async openClear(from) {
    if (this.busy) return;
    this.clearFrom = from;
    this.clearWeekId = null;
    this.clearError = null;
    this.clearData = null;
    this.clearing = true;
    this.focusAfter = CLEAR_HEADING;
    await this.readClear();
  }

  async readClear() {
    try {
      this.clearData = await clearPicture({ seasonId: this._setup.season.Id });
      if (this.clearData.save && this.clearData.save.problem) {
        this.clearError = this.clearStopped(this.clearData);
      }
    } catch (e) {
      // What a Clear that failed said stays: drawing the season again can't take its place.
      this.clearError =
        this.clearError || failed("Couldn't draw the season.", e);
    }
  }

  clearStopped(picture) {
    return stoppedWords("Clearing", picture.save);
  }

  /**
   * A large season's Clear goes on in the background (repo ADR 0018 choice 59): the season is read
   * again until it is done or stopped, the Clear button saying how far it got. Returns the picture
   * as it ended (stopped: shown with why), or null when Clear was left.
   */
  async followClear(picture) {
    const now = await this.follow(
      picture,
      () => this.clearing,
      () => clearPicture({ seasonId: this._setup.season.Id })
    );
    this.saveProgress = null;
    if (!now) return null;
    if (now.save && now.save.problem) {
      this.clearData = now;
      this.clearError = this.clearStopped(now);
    }
    return now;
  }

  get clearLabel() {
    return this.saveProgress
      ? `Clearing ${count(this.saveProgress.done)} of ${count(this.saveProgress.total)}`
      : "Clear";
  }

  get clearTitle() {
    const season = this._setup && this._setup.season;
    return `Clear ${season ? season.Name : ""}`.trim();
  }
  /**
   * "Whole season · 7 weeks · 52 campers", or the week on screen: every camper it deletes, counted
   * once, those with no seats in any week too.
   */
  get clearScopes() {
    const weeks = this.clearData ? this.clearData.weeks.length : 0;
    const week = this.weeks.find((w) => w.Id === this.weekId);
    const scopes = [
      [
        "season",
        "Whole season",
        `${weeks} ${weeks === 1 ? this.t.sIn("Week") : this.t.pIn("Week")}`
      ]
    ];
    if (week) scopes.push([week.Id, week.Name]);
    return scopes.map(([key, name, length]) => {
      const goes = campersGoing(this.clearData, key === "season" ? null : key);
      const what = [length, goes ? countOf(this.t, goes, "Camper") : null]
        .filter(Boolean)
        .join(" · ");
      const on = key === this.clearScope;
      return {
        key,
        name,
        what,
        label: what ? `${name} · ${what}` : name,
        pressed: String(on),
        className: on
          ? "scheduler-item view-button scheduler-raised"
          : "scheduler-item view-button"
      };
    });
  }
  get clearScope() {
    return this.clearWeekId || "season";
  }
  /** The same on a narrow bar, as a menu; how many campers go is said under the bar. */
  get clearScopeOptions() {
    return this.clearScopes.map(({ key, name }) => ({
      value: key,
      label: name
    }));
  }
  get clearWhat() {
    return this.clearScopes.find(({ key }) => key === this.clearScope).what;
  }
  get clearView() {
    return this.clearData
      ? clearBoard(this.clearData, this.clearWeekId, this.t)
      : null;
  }
  get clearWeeks() {
    return Math.max(this.clearView.columns.length, 1);
  }
  /**
   * The schedule grid's own columns and rows: the labels', then one a week, all of one width; the
   * weeks' names, what goes, the line and what stays.
   */
  get clearGridStyle() {
    const weeks = this.clearWeeks;
    const row = "minmax(var(--scheduler-tile-h), auto)";
    const heights = [
      "var(--scheduler-control-h)",
      ...this.clearRows.map(() => row),
      ...(this.clearHasLine ? ["auto"] : []),
      ...this.clearView.stays.map(() => row)
    ];
    return `grid-template-columns: minmax(var(--scheduler-head-w), max-content) repeat(${weeks}, minmax(0, 1fr)); grid-template-rows: ${heights.join(" ")}; min-width: calc(${gridMinWidth(weeks)} + 2 * var(--scheduler-space-pad) + 6px);`;
  }
  /** The line between what goes and what stays, as between the schedule grid and its tray. */
  get clearHasLine() {
    return this.clearRows.length > 0 && this.clearView.stays.length > 0;
  }
  /** The four rows that go, a cell per week. */
  get clearRows() {
    const view = this.clearView;
    if (!view) return [];
    return [
      ["campers", this.t.p("Camper")],
      ["choices", "Choices"],
      ["seats", this.t.p("Seats")],
      ["runs", "Draft / Final"]
    ]
      .filter(([key]) => saysAnything(key, view.columns))
      .map(([key, label]) => ({
        key,
        label,
        cells: view.columns.map((column) => clearCell(key, column))
      }));
  }
  get clearDisabled() {
    return (
      this.busy ||
      !this.clearView ||
      this.clearView.nothing ||
      !!this.clearWorking
    );
  }
  /**
   * Seats still being worked on where Clear would go: Clear would be refused for them, so it is
   * said before it is pressed, in Clear's own words, and Clear can't be pressed (API-1.181).
   */
  get clearWorking() {
    return workingWords(this.clearView);
  }

  handleClearScope(event) {
    this.pickClearScope(event.currentTarget.dataset.scope);
  }
  handleClearPicked(event) {
    this.pickClearScope(event.detail.value);
  }
  pickClearScope(key) {
    this.clearWeekId = key === "season" ? null : key;
    this.clearError = null;
  }

  handleClearKey(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      this.handleClearCancel();
    }
  }

  handleClearCancel() {
    this.clearing = false;
    this.clearData = null;
    this.clearError = null;
    this.focusAfter = [this.clearFrom, PRIMARY, STATE_MENU].filter(Boolean);
  }

  /**
   * Clear: exactly what the picture shows (its stamp goes with it). Refused, the reason is said
   * and the season drawn again as it now is; done, the screen is read again and says what went.
   */
  async handleClearGo() {
    if (this.clearDisabled) return;
    this.busy = true;
    this.clearError = null;
    const cleared = `these ${this.t.pIn("Seats")} were cleared`;
    let focusAfter;
    let accepted = false;
    let done = false;
    try {
      const result = await this.telling(
        clearElectives({
          request: JSON.stringify({
            seasonId: this._setup.season.Id,
            weekId: this.clearWeekId,
            stamp: this.clearData.stamp
          })
        }),
        {
          work: "clear seats",
          done: `Cleared these ${this.t.pIn("Seats")}.`,
          notDone: "Nothing was cleared.",
          options: { whether: cleared }
        }
      );
      accepted = true;
      done = !(result.picture && result.picture.save);
      if (result.picture && result.picture.save) {
        const ended = await this.followClear(result.picture);
        if (!ended) {
          // Cancel was pressed while it cleared: the cursor goes where Cancel sent it, and the
          // screen is read again (the seats on it are going).
          focusAfter = this.focusAfter;
          this.closeRun();
          this.downloadHeld = null;
          await this.loadSituation();
          return;
        }
        if (ended.save && ended.save.problem) {
          focusAfter = ['[data-id="clear-go"]', '[data-id="clear-cancel"]'];
          return;
        }
        done = true;
      }
      this.clearing = false;
      this.clearData = null;
      // Named, never "runs" (Greg's pick, 2026-11-12): these seats, and the campers that went.
      const campers = result.campers
        ? ` and ${result.campers} ${result.campers === 1 ? this.t.sIn("Camper") : this.t.pIn("Camper")}`
        : "";
      this.status = `Cleared these ${this.t.pIn("Seats")}${campers}.`;
      this.closeRun();
      this.downloadHeld = null;
      focusAfter = "[data-heading]";
      await this.loadSituation();
    } catch (e) {
      this.clearError = done
        ? doneButUnshown(e)
        : saveFailed("Nothing was cleared.", e, {
            accepted,
            whether: cleared
          });
      focusAfter = ['[data-id="clear-go"]', '[data-id="clear-cancel"]'];
      await this.readClear();
    } finally {
      // Set once the buttons are free again, so the cursor can land on them.
      this.busy = false;
      this.focusAfter = focusAfter;
    }
  }
}

function cellClass(cell) {
  const classes = ["seat-cell"];
  if (!cell.offered) classes.push("seat-cell_off");
  if (cell.dropped) classes.push("seat-cell_dropped");
  return classes.join(" ");
}

function cellName(row, cell, lookWords) {
  if (!cell.offered) return `${row.name}, ${cell.column.words}: not offered`;
  if (cell.dropped) {
    return `${row.name}, ${cell.column.words}: dropped, had ${cell.dropped.had} of ${cell.dropped.needed}`;
  }
  const of = cell.seats == null ? "" : ` of ${cell.seats}`;
  const look = lookWords ? `, ${lookWords.toLowerCase()}` : "";
  return `${row.name}, ${cell.column.words}: ${cell.count}${of}${look}`;
}

function firstName(name) {
  return String(name || "").split(" ")[0];
}

function cssEscape(text) {
  return String(text).replace(/["\\]/g, "\\$&");
}
