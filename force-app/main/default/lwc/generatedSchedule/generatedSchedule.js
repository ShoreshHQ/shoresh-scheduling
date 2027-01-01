import { LightningElement, api } from "lwc";
import { BuildScreen } from "c/buildScreen";
import { BuildWeek, runsRefused, runsSaved } from "c/buildWeek";
import { doneButUnshown, failed, saveFailed } from "c/errors";
import { savingNow } from "c/savingNow";
import { sendSave } from "c/saveSender";
import { notesWithout, whyOf } from "c/engine";
import {
  ACTION,
  CONFLICT,
  LOCK,
  SAVED,
  addActivity,
  buildInputOf,
  removeAddedActivity,
  builtWeekOf,
  loadWeek,
  notesDropped,
  saveEdits,
  saveWeek,
  setLocks
} from "c/generatedWeek";
import {
  dayLabel,
  days as dayPillsOf,
  divisionsOfGroups,
  groupNamesShown,
  groups
} from "c/scheduleViews";
import { buildInPieces } from "./pieces";
import { namesOf, progressLine } from "./progressWords";
import {
  lockChoices,
  lockedKeys,
  lockedText,
  locksFrom,
  weekCells
} from "./locks";
import { clearedDays, editedKeys, hasCellsToFill } from "./week";
import { checkDays, editorDraftOf } from "./counter";
import { generatedWeekAdapter } from "./weekAdapter";

// What each action is called on its button and while it runs.
const ACTION_LABEL = {
  [ACTION.GENERATE]: "Generate a Schedule",
  [ACTION.REBUILD]: "Rebuild",
  [ACTION.TRY_ANOTHER]: "Try Another",
  [ACTION.FILL_OPEN]: "Fill the Open Cells",
  [ACTION.START_OVER]: "Start Over"
};
/** The button Getting started's week step clicks (guide/guideSteps.js reads it from here). */
export const GENERATE_LABEL = ACTION_LABEL[ACTION.GENERATE];

/**
 * The server's conflict sentence without its closing instruction ("Open it again…"): the box's
 * Reload button is the one way to act on it (one word per idea; Open is a cell here).
 */
function statementOf(message) {
  return String(message || "")
    .replace(/\s*Open it again\b[^.]*\.\s*$/, "")
    .trim();
}

/** Why a save the server answered (c/generatedWeek) made nothing; null when it was made. */
function notSavedText(notDone, { status, message, error }) {
  if (status === SAVED) {
    return null;
  }
  return status === CONFLICT
    ? `${notDone} ${statementOf(message)}`
    : saveFailed(notDone, error);
}

// The rail's Build menu, which is the week editor's: focus goes back to it once a build is done.
const BUILD_MENU = '[data-id="build-menu"]';
const EDIT_MENU = '[data-id="edit-menu"]';
const PUBLISH_MENU = '[data-id="publish-menu"]';
// While a week is built, the line saying what it is doing changes at most this often (ms), so it
// can be read; and is said aloud to a screen reader at most this often.
const LINE_MS = 300;
// What a build offers Undo for, bringing back the version it kept first.
const UNDOABLE = new Set([ACTION.START_OVER, ACTION.REBUILD]);
const SAY_MS = 5000;

/**
 * Generated Schedule (desktop: the generated route of ScheduleScreen.jsx): a program's week built
 * by the engine (c/engine) in the browser and saved whole (c/generatedWeek, ADR
 * 0010). A week not generated yet offers "Generate a schedule". Then:
 *   Rebuild builds the week fresh on setup as it is now, at once, the same as Generate on its
 *     option, keeping only locks and hand-placed cells (protocol 10.13, Greg 2026-11-12): the week
 *     is kept as a version first, with an Undo that brings it back, so nothing is lost and nothing
 *     is asked (10.12);
 *   Try another builds the next option, and Option brings back any option tried;
 *   Fill the open cells fills only the cells left Open;
 *   Start over clears every activity at once (a version is kept first), with an Undo that brings
 *     that version back, as Manual Build's Clear week offers Undo (Greg's decision 2, 2026-10-20).
 * The screen is laid out as Manual Build is: one editor shell from the start (so the week never
 * moves when the week is drawn), its rail with the week, Edit (Undo, Redo and Lock), Build (the
 * actions above and the options), the views and days, the counter, Versions and Publish (ADR
 * 0010 §58).
 * The build runs a little at a time (ADR 0010 §22) with its progress shown, so a big week never
 * freezes the tab. A save someone else's save got in the way of writes nothing: the screen says
 * so and offers to reload. Dots and the counter are worked out from the
 * week on screen with the engine's own rules, whether it was just built or saved before.
 *
 * The week is drawn and edited by hand in the shared week editor (c-week-editor, ADR
 * 0010 §38), the same as Manual Build's, with this screen's saver: every hand edit marks what it
 * changes as changed by hand (LOCK-1.1), so Rebuild keeps it. Builds and Lock wait while an edit saves.
 *
 * Publish and Unpublish work as on Manual Build (ADR 0008 part 5, ADR 0010 "Publish"): what would
 * change and what is still to do are shown first (a clean first publish goes at once); Unpublish
 * asks first. They wait while a build, a read, a hand edit or a Lock is under way, and those wait
 * while a publish is (SchedulePublish).
 *
 * Versions work as on Manual Build (c-versions; ADR 0010 "Versions"): Save version, and
 * Restore, which keeps the week first as "Before Restore" and brings back the version's cells,
 * locks and option; rename; delete, never for a copy that was ever published. They wait for
 * builds, reads, hand edits, Lock and Publish, and those wait for them.
 *
 * Setup changed since the week was built works as on Manual Build (ADR 0008 part 6, ADR 0010
 * §56; Greg's look-and-feel decision 1): each cell that no longer matches setup gets the bronze dot
 * saying why, the menu's foot says so (ADR 0015 §9), and its Update to match
 * setup shows every change first (c-setup-match), one at a time or all; nothing changes
 * unless the director chooses it. Locks stay on every cell an update leaves as it was.
 *
 * setup: the season (SeasonSetupController.getSeasonSetup). terms: the camp's words.
 */
export default class GeneratedSchedule extends BuildScreen(LightningElement) {
  @api terms;
  /**
   * An archived season's week (WEEK-1.10): shown and looked at, never built, edited, saved as a
   * version or published. Its editor is read-only too.
   */
  @api readOnly = false;

  _setup;
  programId;
  weekId;
  // c/generatedWeek loadWeek's answer: { scheduleId, revision, option, notPlaced, input }.
  loaded;
  loadedFor;
  loadTicket = 0;
  // Moves on when the week shown is replaced by a read or a build (not by a hand edit, which
  // moves loadTicket on): a hand edit's answer is set aside only when the week it was made on is gone.
  weekTicket = 0;
  loading = false;
  // A read of the week under way, and one asked for while a build ran (done after it).
  reading = false;
  readAfterRun = false;
  error;
  // The error is a read's (cleared by the next read that works), not a save's.
  errorFromRead = false;
  // A save someone else's got in the way of: { message }.
  conflict;
  // The week Reload is reading after a conflict ("program|week"): edits wait while any read is
  // under way after it (Reload's, or one that took its place), until the latest lands or fails.
  reloading = null;
  // The build under way: { action, progress (0-100, or null until a long build first reports),
  // line (what it is doing now, in camp words, or null), building (Cancel can stop it: the
  // week is being built, not yet sent to be saved) }.
  busy;
  // Cancel was chosen: the build stops before its next piece (buildInPieces' stillWanted).
  stopAsked = false;
  notRun = "";
  // A Lock or Unlock being saved; the cell keyboard focus last reached in the editor's grid (its
  // grid key, and the slot: day, group and block positions in the week shown).
  locking = false;
  focusedCellKey = null;
  focusedSlot = null;
  // The highest option tried this visit, so each stays in Option to bring back.
  triedUpTo = 1;
  // How the editor shows the week (it says so with statechange): what Lock (in Edit) offers.
  view = "day";
  dayIndex = 0;
  groupKey;
  // A hand edit is saving or waiting to (the editor's editstate): builds and Lock wait.
  editBusy = false;
  // Work on this week is on its way or asked about in the editor (the editor's held).
  editorHeld = false;
  editorAsks = false;
  // What the editor is to be told once it is drawn: "fresh", "rebuilt" or "again" (show).
  editorNews = null;
  // Said on the editor's line once it is first drawn (a Restore on a week not generated yet).
  sayWhenShown = null;
  // The week to go on with from the hand edit just saved, until the editor says it is saved.
  lastSaved = null;
  // The locks as the editor takes them (cell keys), worked out once per week loaded.
  locksMemo = { of: undefined, keys: [] };
  // The season as the editor reads it, worked out once per season and week loaded.
  setupMemo = { setup: undefined, input: undefined, value: undefined };
  checksResetKey = 0;
  // What the engine said about the week it last built, as kept with it (notesOf), or null: read
  // with the week, replaced by a build, and without a cell's reason once it is changed by hand.
  engineNotes = null;
  // The same in words for the Why list (whyOf): open, each cell it left Open ("date|groupId|
  // blockId") to its reason; notes, its lines with no cell. Null when there are no notes.
  engineWhy = null;
  // The cells a counter lights up ("date|groupId|blockId"), generated route.
  focusAfterRender = null;
  // Where focus goes once a versions action is over (its control may be gone meanwhile).
  focusAfterVersions = null;
  // The last check and what it was worked out from (changed in place: never @track it).
  checkMemo = { inputs: null, result: null };
  // The week's published schedule ({ id, publishedAt, publishedBy, changedSince }), or null.
  publishState = null;
  // A preview, publish or unpublish is on its way (or its question is open).
  publishing = false;
  // The question before publishing (c-ask): { heading, lines, confirmLabel, preview, week }.
  publishAsk = null;
  // The question before unpublishing: { heading, lines, publishedId, week }.
  unpublishAsk = null;
  // Where focus goes back to once it is drawn enabled again ("publish" or "unpublish"), or null.
  focusOn = null;
  // The week's versions (SchedulesController.getVersions rows), read with the week.
  versions = [];
  // Why the versions couldn't be read (WEEK-6.12), or null.
  versionsUnread = null;
  // A Save version, Restore, rename or delete is on its way.
  versionsWorking = false;
  // Apply to other weeks is open (c-apply-weeks).
  applying = false;
  // Copy from another week (WEEK-6.20): what it can copy from (WeekApplyController rows) for the
  // week shown, why they couldn't be listed, and the dialog when open ({ sourceId, heading }).
  weekSources = [];
  weekSourcesError = null;
  copying = null;
  // What Print and Excel offer in the Publish menu (the week editor's outchange).
  out = null;
  // The version just restored and the revision it was restored at: "on screen now" until the
  // week is saved again (an edit, a Lock, a build), as on the desktop.
  restored = null;
  // A Restore done whose week couldn't be read just after it ({ id, said }): the next read of
  // this week shows it as the restored week (Undo started over, on screen now, said so).
  restoreUnread = null;
  // Start over or Rebuild just saved: { versionId (the version it kept first), revision (the
  // week it saved), label }. Its Undo is offered while the week is still as it left it.
  startedOver = null;
  // The editor is showing this screen's week (it is told to let it go once there is none).
  editorHasWeek = false;
  // What setup changed since the week was built (SetupMatch.Preview), for the week shown, or null.
  setupPreview = null;
  // "Update to match setup" is open, or null: { notice, announcement, said (counts each time
  // its words are to be read out, even the same words again), kept (an update in this opening
  // kept the week as it was, so the next keeps none), updated (an update in this opening was
  // made: its Cancel says Close) }. setupWorking: a read for it or an update
  // is on its way.
  setupAsk = null;
  setupWorking = false;
  // Where the week is saved (the calls to the server of this screen's own, beside
  // c/generatedWeek's).
  adapter = generatedWeekAdapter(this);
  // The week as this screen last read it, and the flows that act on it.
  buildWeek = new BuildWeek(this.adapter);
  // The setup dots as the editor takes them, worked out once per preview.
  setupDotsMemo = { preview: null, dots: null };

  @api
  get setup() {
    return this._setup;
  }
  set setup(value) {
    this.takeSetup(value);
    // The season was read again (setup changed): read the week's inputs again too. For this same
    // week, a build under way goes on first (it is the director's own action),
    // then the week is read again; a conflict stays until the director answers it (Reload reads
    // the week). A build for a week that is gone stops. Not under a hand edit or a box open in
    // the editor either (read once it has settled), and not when this screen's own save asked
    // for this season read: it already has its answer (WEEK-6.7).
    const same = `${this.programId}|${this.weekId}` === this.loadedFor;
    if (this.seasonReadIsOwn() && same) {
      return;
    }
    if (
      same &&
      (this.busy ||
        this.locking ||
        this.editBusy ||
        this.editorHeld ||
        this.publishing ||
        this.versionsWorking ||
        this.setupWorking ||
        this.setupAsk ||
        (this.weekEditor && !this.weekEditor.settled))
    ) {
      this.readAfterRun = true;
      return;
    }
    if (same && this.conflict) {
      return;
    }
    this.load(true);
  }

  /**
   * Kept on the page behind another screen of Camp Setup: coming back to the window reads only
   * what setup changed (the small read behind its menu item's dot), not the week (at a big camp
   * every read counts); the week is read once this screen is shown again. A missed focus stays
   * until a week read runs: one that can't run yet (work under way) runs once that work is done
   * (WEEK-6.16).
   */
  @api
  get offScreen() {
    return this._offScreen;
  }
  set offScreen(value) {
    this.putOffScreen(value);
  }
  _offScreen = false;
  focusMissed = false;

  disconnectedCallback() {
    super.disconnectedCallback();
    // A build under way stops: nobody is looking. The page says so (CORE-6.39).
    if (this.busy && this.busy.building) {
      const why = `${this.notRun} You left this ${this.t.sIn("Week")} before it was done.`;
      savingNow(this, Promise.resolve(), {
        work: `${this.busy.action} ${this.loadedFor}`,
        refused: () => why
      });
    }
    this.loadTicket += 1;
    this.weekTicket += 1;
    this.busy = null;
  }

  renderedCallback() {
    this.tellSetupState();
    this.tellWeekState();
    // The editor is drawn from the start (so the pickers never move); with no week to show any
    // more (another week being read, one not generated yet) it lets the last one go.
    if (this.editorHasWeek && !this.showWeek && this.weekEditor) {
      this.hideWeekInEditor();
    }
    if (this.editorNews && this.weekEditor) {
      const how = this.editorNews;
      this.editorNews = null;
      this.tellEditor(how);
    }
    if (this.sayWhenShown && this.editorHasWeek) {
      this.weekEditor.say(this.sayWhenShown);
      this.sayWhenShown = null;
    }
    // Publish and Unpublish are held while they work and while the week is read again, so focus
    // fell from them: it goes back once they are drawn enabled again (WCAG 2.4.3), unless the
    // director has put it somewhere else meanwhile.
    if (this.focusOn && !this.publishDisabled) {
      this.focusBack();
    }
    this.placeFocus();
  }

  /** This week still shown, with no build or Lock started since. */
  isStill(week) {
    return week === this.loadedFor && !this.busy && !this.locking;
  }

  /** Focus after a read that may have drawn already, so no redraw can be waited for: only if it was
   *  lost, never from where the director has put it meanwhile. */
  focusAfterRead(where) {
    Promise.resolve().then(() => {
      if (this.focusIsLost()) {
        this.focusAfterRender = where;
        this.placeFocus();
      }
    });
  }

  placeFocus() {
    if (!this.focusAfterRender) {
      return;
    }
    const { cellKey, selector, grid: toGrid } = this.focusAfterRender;
    const editMenu = this.focusAfterRender.editMenu || selector === EDIT_MENU;
    this.focusAfterRender = null;
    const editor = this.weekEditor;
    if (editor && (cellKey || toGrid)) {
      editor.focusCell(cellKey);
      return;
    }
    if (editor && (editMenu || selector === BUILD_MENU)) {
      // Lock is in the Edit menu and the build actions in Build, held meanwhile: focus goes back to
      // it, once the editor has drawn the week it was just told of.
      Promise.resolve().then(() =>
        editor[editMenu ? "focusEditMenu" : "focusBuildMenu"]()
      );
      return;
    }
    const target = selector && this.template.querySelector(selector);
    if (target) {
      target.focus();
    } else if (selector && editor) {
      // The build actions sit on the editor's rail, drawn once the editor has drawn the week
      // it was just told of: its render runs first, then this.
      Promise.resolve().then(() => {
        const later = this.template.querySelector(selector);
        if (later) {
          later.focus();
        }
      });
    }
  }

  // ---------- choosing a program and week ----------

  get cannotChoose() {
    return !this.canChoose;
  }
  get chooseMessage() {
    const t = this.t;
    return this.programId
      ? `No ${t.pIn("Week")} yet. Add them on the ${t.p("Week")} screen first.`
      : `No ${t.pIn("Program")} yet. Add one on the ${t.p("Program")} screen first.`;
  }
  /**
   * The screen was left (CampSetup): its message row was about that visit, so it is empty when
   * the screen is opened again (word walk W4).
   */
  @api
  leave() {
    this.startedOver = null;
    if (this.weekEditor) {
      this.weekEditor.clearMessages();
    }
  }

  /**
   * Another screen kept, renamed, deleted or restored a version of a week (WEEK-6.7): this
   * week's Versions list is read again, without a reload.
   */
  @api
  readVersions(changed) {
    if (this.loaded && this.showsWeekOf(changed)) {
      this.buildWeek.loadVersions();
    }
  }

  /**
   * Opens this screen on a week of the season, as choosing it in the week picker does (the
   * Schedules doorway, wiki decision 61). Not while the picker waits on work under way: the
   * week shown stays, and the picker says which it is. True when that week is the one shown.
   */
  @api
  openWeek(weekId) {
    return this.chooseWeek(weekId);
  }

  /**
   * A reload back where this screen was (Greg 2026-11-12; WEEK-6.3): its program, when still the
   * season's, and its week, as openWeek. True when that is what is shown.
   */
  @api
  openPlace(place) {
    return this.choosePlace(place);
  }

  /**
   * Reads the chosen week: the Generated draft if there is one, else the blank week it would
   * start from. again: the same week read again (after a save or a conflict, or coming back to
   * the window), keeping the view; otherwise a week shown fresh. True once the week read is
   * shown.
   */
  async load(again = false) {
    const key = this.canChoose ? `${this.programId}|${this.weekId}` : null;
    const fresh = key !== this.loadedFor;
    if (key && !fresh && !again) {
      return false;
    }
    this.loadTicket += 1;
    this.weekTicket += 1;
    const ticket = this.loadTicket;
    // A build or a Lock under way for another week (or season) stops: its ticket is gone.
    this.busy = null;
    this.locking = false;
    this.readAfterRun = false;
    this.focusMissed = false;
    // The week shown goes from the editor along with it (never drawn over the next one's checks).
    if ((!key || fresh) && this.editorHasWeek && this.weekEditor) {
      this.hideWeekInEditor();
    }
    if (!key) {
      this.loaded = null;
      this.useEngineNotes(null);
      this.loadedFor = null;
      // No week shown: a publish question open for the last one goes (nothing was sent).
      this.buildWeek.forgetPublish();
      this.reading = false;
      this.loading = false;
      this.reloading = null;
      return false;
    }
    this.loadedFor = key;
    // Publish and Unpublish are disabled while the week is read: one focused gets focus back
    // (as on Manual Build).
    const focused = this.template.activeElement;
    const focusedId = focused && focused.dataset ? focused.dataset.id : null;
    if (focusedId === "publish-menu") {
      this.focusOn = "publish";
    }
    this.reading = true;
    if (fresh) {
      this.loaded = null;
      this.useEngineNotes(null);
      this.error = null;
      this.conflict = null;
      this.startedOver = null;
      this.sayWhenShown = null;
      // The last week's versions go; a list still on its way is not this one's.
      this.buildWeek.forgetVersions();
      this.weekSources = [];
      this.weekSourcesError = null;
      this.restored = null;
      // Another week: a publish question open for the last one goes (nothing was sent).
      this.publishState = null;
      this.buildWeek.forgetPublish();
      // The last week's setup changes are not this one's; an answer still on its way is dropped.
      this.buildWeek.forgetSetup();
    }
    this.loading = !this.loaded;
    try {
      const loaded = await loadWeek(this.programId, this.weekId);
      if (ticket !== this.loadTicket) {
        return false;
      }
      if (this.errorFromRead) {
        this.error = null;
        this.errorFromRead = false;
      }
      this.show(loaded, fresh);
      // The week Reload asked for, read again (by Reload or a read that took its place).
      if (!fresh && this.reloading === key) {
        this.reloaded();
      }
      return true;
    } catch (e) {
      if (ticket === this.loadTicket) {
        this.error = failed(`${this.weekName} couldn't be opened.`, e);
        this.errorFromRead = true;
        if (fresh) {
          this.loadedFor = null;
        }
      }
    } finally {
      if (ticket === this.loadTicket) {
        this.loading = false;
        this.reading = false;
        if (this.reloading) {
          this.reloading = null;
          this.resetChecks();
        }
      }
    }
    return false;
  }

  show(loaded, fresh) {
    this.loaded = loaded;
    this.useEngineNotes(loaded.engineNotes);
    this.publishState = loaded.published || null;
    // A week not generated yet lists its versions too: any of them can be restored here
    // (Greg's decision 9). And what it can start from (WEEK-6.20).
    this.buildWeek.loadVersions();
    if (!loaded.scheduleId) {
      this.loadWeekSources();
    }
    if (fresh) {
      this.triedUpTo = loaded.option || 1;
      this.view = "day";
      this.dayIndex = 0;
      const all = groups(this.schedule);
      this.groupKey = all.length ? all[0].key : null;
      this.focusedCellKey = null;
      this.focusedSlot = null;
      this.resetChecks();
    }
    const unread = this.restoreUnread;
    this.restoreUnread = null;
    if (unread && !fresh) {
      this.showRestored(unread, loaded);
      return;
    }
    this.showInEditor(fresh ? "fresh" : "again");
    this.buildWeek.loadSetupChanges();
  }

  refresh() {
    if (
      this.loaded &&
      !this.reading &&
      !this.busy &&
      !this.locking &&
      !this.conflict &&
      !this.publishing &&
      !this.versionsWorking &&
      !this.setupWorking &&
      !this.setupAsk &&
      (!this.weekEditor || this.weekEditor.settled)
    ) {
      this.load(true);
      return true;
    }
    return false;
  }

  // ---------- the week shown ----------

  get isGenerated() {
    return !!(this.loaded && this.loaded.scheduleId);
  }
  get showStart() {
    return (
      this.editable &&
      this.canChoose &&
      !!this.loaded &&
      !this.isGenerated &&
      !this.hasNoDays &&
      !this.conflict &&
      this.stillNeeded.length === 0
    );
  }

  // ---------- what building still needs (as Manual Build: desktop readiness.js) ----------

  /**
   * Before the first Generate only (a week already generated is shown whatever setup lacks),
   * and as the one message: not beside "No weeks yet", a load error or a conflict (as Manual
   * Build's chain).
   */
  get showStillNeeded() {
    return (
      this.editable &&
      this.canChoose &&
      !!this.loaded &&
      !this.loading &&
      !this.error &&
      !this.conflict &&
      !this.isGenerated &&
      this.stillNeeded.length > 0
    );
  }
  /** "Week 1 has no days Main runs.", unless what is still needed already says it. */
  get showNoDays() {
    return this.hasNoDays && !this.showStillNeeded;
  }
  get showWeek() {
    return this.isGenerated && !this.hasNoDays;
  }
  get hasNoDays() {
    return !!this.loaded && this.loaded.input.days.length === 0;
  }
  get noDaysMessage() {
    return `${this.weekName} has no days ${this.programName} runs.`;
  }
  /**
   * What had no room: in a blank week as it starts, or in a week restored, until it is saved; and
   * in a special day it shows, until that one is.
   */
  get notPlaced() {
    const { notPlaced, input } = this.loaded || {};
    const specials = input && input.specials;
    const lines = [
      ...(notPlaced || []),
      ...((specials && specials.notPlaced) || [])
    ];
    return lines.length ? lines.map((text, key) => ({ key, text })) : null;
  }

  /** The week's days a special day replaces ("YYYY-MM-DD"). */
  get replacedDates() {
    const specials = this.loaded && this.loaded.input.specials;
    return ((specials && specials.days) || []).map((day) => day.dateValue);
  }

  /**
   * The week checked by the engine's rules (checkGeneratedWeek), worked out again only when the
   * week or the camp's words change: { days (date order), checked, isAway }.
   */
  get week() {
    const loaded = this.loaded;
    // Keyed on the week's input alone: the camp's words come with the season, and when they
    // change the season (and so the week) is read again.
    const inputs = [loaded && loaded.input, this.engineWhy];
    const memo = this.checkMemo;
    if (memo.inputs && memo.inputs.every((input, i) => input === inputs[i])) {
      return memo.result;
    }
    const result = loaded
      ? this.checkDays(loaded.input.days, loaded.input.locks)
      : null;
    memo.inputs = inputs;
    memo.result = result;
    return result;
  }

  /**
   * Days checked by the engine's rules with these locks ({ date, groupId, blockId }): { days,
   * checked (with openCells and notes, the Why list's), isAway, locked, shortest }. Each Open cell
   * says the engine's own reason when this visit's build left it Open (engineWhy), else what the
   * week as it stands shows.
   */
  checkDays(days, locks) {
    return checkDays(
      this.loaded,
      { terms: this.t, setup: this._setup, engineWhy: this.engineWhy },
      days,
      locks
    );
  }

  /** The week's draft, where the counter keeps accepted lines (CORE-6.8). */
  get checksScheduleId() {
    return (this.loaded && this.loaded.scheduleId) || null;
  }
  get schedule() {
    return this.week ? { days: this.week.days } : null;
  }
  get checked() {
    return this.week ? this.week.checked : null;
  }

  /**
   * A cell changed by hand after the build (filled, cleared or moved) no longer has the engine's
   * reason: it says what the week as it stands shows (wiki engine care plan Q18).
   */
  dropEngineWhy(edits) {
    const notes = this.engineNotes;
    if (!notes || !this.loaded) {
      return false;
    }
    let kept = notesWithout(notes, editedKeys(edits, this.loaded.input.days));
    // The floor note's counts are the build's: any hand edit makes them stale.
    if (kept.floor) {
      kept = { ...kept, floor: null };
    }
    if (kept === notes) {
      return false;
    }
    this.useEngineNotes(kept);
    return true;
  }

  resetChecks() {
    this.checksResetKey += 1;
  }

  /**
   * The engine's notes for the week loaded (wiki engine care plan Q18, ADR 0010 "The engine's
   * notes"), and their words in the camp's words and setup's names now.
   */
  useEngineNotes(notes) {
    this.engineNotes = notes || null;
    this.engineWhy =
      this.engineNotes && this.loaded
        ? whyOf(this.engineNotes, this.namedInput(this.loaded.input), this.t)
        : null;
    this.checkWeekShown = this.weekCheck();
  }

  /**
   * DIV-1.4: the week's input as the Why list's words name its groups: two of one name with their
   * divisions, "Bunk 4 (Hilltop)", as the grid heads them. Only for words, never saved.
   */
  namedInput(input) {
    const named = groupNamesShown({ days: input.days }, this._setup);
    if (!named.size) {
      return input;
    }
    return {
      ...input,
      groups: (input.groups || []).map((g) => ({
        ...g,
        Name: named.get(g.Id) || g.Name
      }))
    };
  }

  // ---------- actions ----------

  get option() {
    return (this.loaded && this.loaded.option) || 1;
  }
  get isBusy() {
    return !!this.busy;
  }
  /**
   * The program and week pickers wait for a build, a Lock, a hand edit (and whatever else the
   * editor has on its way: pickerWaits), a publish or a versions action.
   */
  get pickerDisabled() {
    return (
      this.editorHeld ||
      this.isBusy ||
      this.locking ||
      this.editBusy ||
      this.publishing ||
      this.versionsWorking ||
      this.setupWaits
    );
  }
  /**
   * "Update to match setup" is read, open or updating, or Apply to other weeks is open: what each
   * shows is the week as it is.
   */
  get setupWaits() {
    return (
      this.setupWorking || !!this.setupAsk || this.applying || !!this.copying
    );
  }
  get actionsDisabled() {
    // Also while the week is being read (Reload, coming back to the window): a build started
    // then would build on the week the read is about to replace. And while a hand edit saves,
    // or anything else made in the editor is on its way or asked about (editorHeld): a build then
    // would replace the week it is being made on. And while a publish
    // is on its way: its answer, published or refused, is for the week as it was. And while a
    // version is saved, restored, renamed or deleted: a Restore replaces the week. And while
    // "Update to match setup" is read, open or updating.
    return (
      this.isBusy ||
      this.editorHeld ||
      !!this.conflict ||
      this.loading ||
      this.reading ||
      this.locking ||
      this.editBusy ||
      this.publishing ||
      this.versionsWorking ||
      this.setupWaits
    );
  }
  get cannotFill() {
    return (
      this.actionsDisabled ||
      !this.checked ||
      !hasCellsToFill(this.checked.openCells)
    );
  }
  get optionValue() {
    return String(this.option);
  }
  /** Every option tried this visit (and the one saved), to bring one back. */
  get optionChoices() {
    const top = Math.max(this.triedUpTo, this.option);
    return Array.from({ length: top }, (_, i) => ({
      label: String(i + 1),
      value: String(i + 1)
    }));
  }
  /**
   * What Shoresh builds, last in the Build menu (ADR 0010 §58): Rebuild and Try another, Fill the
   * open cells, any option tried this visit brought back, then Start over.
   */
  get buildItems() {
    const held = this.actionsDisabled;
    const item = (action, label, disabled = held) => ({
      value: `build:${action}`,
      label,
      dataId: `build-${action}`,
      disabled
    });
    return [
      item("Rebuild", ACTION_LABEL[ACTION.REBUILD]),
      item("TryAnother", ACTION_LABEL[ACTION.TRY_ANOTHER]),
      item("FillOpen", ACTION_LABEL[ACTION.FILL_OPEN], this.cannotFill),
      { divider: true },
      ...this.optionChoices.map(({ label, value }) => ({
        ...item(`Option:${value}`, `Option ${label}`),
        checked: value === this.optionValue
      })),
      { divider: true },
      item("StartOver", ACTION_LABEL[ACTION.START_OVER])
    ];
  }
  /** One of them chosen. */
  handleBuildItem(value) {
    const [action, option] = value.split(":");
    if (action === "Option") {
      this.handleOption({ detail: { value: option } });
    } else {
      this[`handle${action}`]();
    }
  }
  get generateLabel() {
    return GENERATE_LABEL;
  }

  handleGenerate() {
    this.run(ACTION.GENERATE, this.option);
  }
  /** Rebuild goes at once, with Undo (Greg 2026-11-12); it keeps a version first. */
  handleRebuild() {
    this.run(ACTION.REBUILD, this.option);
  }
  /** Start over goes at once, with Undo (Greg's decision 2, 2026-10-20); it keeps a version first. */
  handleStartOver() {
    this.run(ACTION.START_OVER, this.option);
  }
  handleTryAnother() {
    this.run(ACTION.TRY_ANOTHER, this.option + 1);
  }
  handleOption(event) {
    const chosen = Number(event.detail.value);
    if (chosen && chosen !== this.option) {
      this.run(ACTION.TRY_ANOTHER, chosen);
    }
  }
  handleFillOpen() {
    this.run(ACTION.FILL_OPEN, this.option);
  }

  /**
   * Builds the week (or clears it, for Start over) and saves it whole. Nothing is shown as saved
   * until the server has it; a conflict or a refusal leaves the week as it was.
   */
  async run(action, option) {
    if (this.busy || !this.loaded || this.editBusy || this.editorHeld) {
      return;
    }
    // The build takes the screen's turn: a read of the week sent before it (coming back to the
    // window) is set aside when it answers, so it can't put back the week this replaces.
    this.loadTicket += 1;
    this.weekTicket += 1;
    let ticket = this.loadTicket;
    this.reading = false;
    this.loading = false;
    const loaded = this.loaded;
    const week = this.loadedFor;
    this.error = null;
    this.errorFromRead = false;
    // No number until a long build first says how far it has got (a short one never does).
    const building = action !== ACTION.START_OVER;
    this.busy = { action, progress: null, line: null, building };
    // What is said if it isn't done, wherever that is said.
    const notRun = this.runFailedText(action, option);
    this.notRun = notRun;
    this.stopAsked = false;
    this.announce(this.busyText);
    let days;
    let built = null;
    // CORE-6.25: a failure before the week is sent to be saved is known to have saved nothing;
    // one after it was saved is said as done.
    let sent = false;
    let done = false;
    try {
      if (!building) {
        days = clearedDays(loaded.input.days, new Set(this.replacedDates));
      } else {
        // The same build as the connector's for an agent (c/generatedWeek build.js),
        // run in pieces.
        const how = { action, option, terms: this.t, setup: this._setup };
        const input = buildInputOf(loaded, how);
        const names = namesOf(input);
        // When the line last changed, and when and what was last said aloud (the start said
        // "Generating…"): a line is said once, never again every few seconds.
        let shownAt = 0;
        let saidAt = Date.now();
        let said = null;
        const result = await buildInPieces(
          input,
          (fraction, now) => {
            if (!this.busy) {
              return;
            }
            const at = Date.now();
            let line = this.busy.line;
            if (at - shownAt >= LINE_MS) {
              const next = progressLine(now, names, this.t);
              if (next) {
                line = next;
                shownAt = at;
              }
            }
            this.busy = {
              action,
              progress: Math.round(fraction * 100),
              line,
              building
            };
            if (line && line !== said && at - saidAt >= SAY_MS) {
              saidAt = at;
              said = line;
              this.announce(line);
            }
          },
          () => ticket === this.loadTicket && !this.stopAsked
        );
        if (!result) {
          if (this.stopAsked && ticket === this.loadTicket) {
            // Shown and said where the editor says what just happened.
            this.say(this.stoppedText);
          }
          return;
        }
        built = builtWeekOf(loaded, how, result);
        if (!built.ok) {
          this.error = built.error;
          return;
        }
        days = built.days;
        // Built: being saved now, so no line and no Cancel. Focus on Cancel goes at once to the
        // progress it was part of (the build actions are held until the save is done; then
        // focus moves on to Build, below).
        const stop = this.template.querySelector('[data-id="stop-build"]');
        if (stop && this.template.activeElement === stop) {
          this.focusAfterRender = { selector: '[data-id="busy"]' };
        }
        if (this.busy) {
          this.busy = {
            action,
            progress: this.busy.progress === null ? null : 100,
            line: null,
            building: false
          };
        }
      }
      // What the engine said about the week it built, kept with it for the Why list.
      sent = true;
      const saved = await this.sendWeek(
        () =>
          savingNow(
            this,
            saveWeek(loaded, {
              action,
              option,
              days,
              engineNotes: built ? built.notes : null
            }),
            {
              work: `${action} ${week}`,
              done: () =>
                this.runDoneText(action, option) ||
                "The open cells were filled.",
              failed: (e) => saveFailed(notRun, e),
              refused: (answer) => notSavedText(notRun, answer)
            }
          ),
        notRun,
        ticket,
        {
          whenDone: () => this.tellSchedulesChanged(!loaded.scheduleId, week),
          // Rebuild and Start over offer Undo from their own reply: with none, Done but not shown.
          needsAnswer: UNDOABLE.has(action),
          notesSent: built ? built.notes : null
        }
      );
      if (!saved) {
        // No answer, or done and not read: where the read that followed took the ticket, the
        // finally below is passed over, so the same week's cursor goes back here (CORE-6.43).
        if (ticket !== this.loadTicket && this.isStill(week)) {
          this.showSavedOption();
          this.focusAfterRead({ selector: this.focusAfterRun(action) });
        }
        return;
      }
      // Done but not shown, then read again: a saved one, on the week its read showed.
      if (saved.reread) {
        ticket = saved.reread;
      }
      if (ticket !== this.loadTicket) {
        // Saved, though the screen has moved on: the other screens still show it (WEEK-6.7).
        if (saved.status === SAVED) {
          this.tellSchedulesChanged(!loaded.scheduleId, week);
        }
        return;
      }
      if (saved.status === SAVED) {
        done = true;
        // The data module's week to go on with (days, revision and the locks the server kept,
        // replaced together; never patched here), on the option just built.
        this.loaded = { ...saved.loaded, option, notPlaced: [] };
        // Beside the week as saved: a Rebuild that changed nothing is not "changed since".
        this.publishState = saved.published;
        this.triedUpTo = Math.max(this.triedUpTo, option);
        // Start over and Rebuild offer Undo: the version they kept first, brought back. It is
        // the message row's one line: an older line ("Published Week 1.") goes (W4).
        if (UNDOABLE.has(action) && this.weekEditor) {
          this.weekEditor.clearMessages();
        }
        this.startedOver =
          UNDOABLE.has(action) && saved.versionId
            ? {
                versionId: saved.versionId,
                revision: saved.revision,
                label:
                  action === ACTION.REBUILD
                    ? `Rebuilt ${this.weekName}`
                    : `Started ${this.weekName} over`
              }
            : null;
        this.resetChecks();
        // What the engine said about the week it just built, as the server kept it, for the Why
        // list: the next Rebuild reads the same notes a reload would.
        this.useEngineNotes(saved.loaded.engineNotes);
        // A whole new week: Undo starts over (its steps were made on the week it replaced).
        this.showInEditor("rebuilt");
        // Notes the server couldn't keep are said, never hidden: Why has no reasons for this
        // week, as after a reload.
        if (saved.notesDropped) {
          this.sayWhenShown = this.notesDroppedText;
        }
        // Rebuild, Try another and Start over kept a version first: Versions lists it, here and
        // on every other screen; a first Generate started the week's schedule (WEEK-6.7).
        this.buildWeek.loadVersions();
        this.tellSchedulesChanged(!loaded.scheduleId, week);
        // What still doesn't match setup in the week just built (locks and leftovers stay).
        this.buildWeek.loadSetupChanges();
        // Said when it ends, not only when it starts (the bar's progress changes silently).
        const { filled, total } = this.checked.cells;
        this.announce(
          // Placed, never "Filled": the counter's word (Greg's pick, 2026-11-12).
          [this.runDoneText(action, option), `${filled} of ${total} placed.`]
            .filter(Boolean)
            .join(" ")
        );
      } else {
        // Someone else's change came first. The box is an alert: it is read out once, there.
        this.conflict = { message: statementOf(saved.message) };
      }
    } catch (e) {
      if (ticket === this.loadTicket) {
        this.error = done
          ? doneButUnshown(e)
          : saveFailed(this.runFailedText(action, option), e, { sent });
      }
    } finally {
      if (ticket === this.loadTicket) {
        this.busy = null;
        this.showSavedOption();
        this.focusAfterRender = { selector: this.focusAfterRun(action) };
        // A read asked for while it ran; not after a conflict, which stays until Reload.
        const readNow = this.readAfterRun && !this.conflict;
        this.readAfterRun = false;
        if (readNow) {
          this.load(true);
        }
      }
    }
  }

  /** What a build that didn't save says first: what didn't happen (then why, failed()). */
  runFailedText(action, option) {
    const week = this.weekName;
    switch (action) {
      case ACTION.GENERATE:
        return `${week} wasn't generated.`;
      case ACTION.TRY_ANOTHER:
        return `Option ${option} wasn't saved.`;
      case ACTION.FILL_OPEN:
        return "The open cells weren't filled.";
      case ACTION.START_OVER:
        return `${week} wasn't started over.`;
      default:
        return `${week} wasn't rebuilt.`;
    }
  }

  /** What a build that saved says, before the count: "Week 1 rebuilt.", "Option 2." */
  runDoneText(action, option) {
    const week = this.weekName;
    switch (action) {
      case ACTION.GENERATE:
        return `${week} generated.`;
      case ACTION.REBUILD:
        return `${week} rebuilt.`;
      case ACTION.TRY_ANOTHER:
        return `Option ${option}.`;
      case ACTION.START_OVER:
        return `Started ${week} over.`;
      default:
        return "";
    }
  }

  /** Option shows the option saved, also after a pick that wasn't saved (refused, conflict). */
  showSavedOption() {
    const picker = this.template.querySelector('[data-id="option"]');
    if (picker) {
      picker.value = this.optionValue;
    }
  }

  /** "Started Week 1 over", while Undo would take it back: the week is still as it left it. */
  get startedOverText() {
    const started = this.startedOver;
    return this.editable &&
      started &&
      this.loaded &&
      this.loaded.revision === started.revision &&
      !this.busy &&
      !this.conflict
      ? started.label
      : null;
  }
  get startOverUndoLabel() {
    return this.startedOver ? `Undo ${this.startedOver.label}` : "Undo";
  }

  /**
   * Start over's or Rebuild's Undo: the version it kept first is restored (its cells, locks and option), the
   * same way Restore does it, so someone else's newer save is never replaced unseen. The line's
   * Undo, Edit's and the keys' alike: focus goes to the Edit menu, where Undo is.
   */
  handleUndoStartOver() {
    const started = this.startedOver;
    if (!started || this.versionsBusy) {
      return;
    }
    this.buildWeek.restore(started.versionId, `Undone: ${started.label}.`, {
      focus: EDIT_MENU,
      name: started.label,
      undo: true
    });
  }

  /**
   * Where focus goes once a build is over: the button that started it (the others were held
   * while building); Reload after a conflict; Rebuild after the first
   * Generate (its button is gone too).
   */
  focusAfterRun(action) {
    if (this.conflict) {
      return '[data-id="reload"]';
    }
    if (!this.isGenerated) {
      return '[data-id="generate"]';
    }
    // Start over or Rebuild: its Undo, the most useful next stop (as after Clear week on Manual
    // Build).
    if (UNDOABLE.has(action) && this.startedOverText) {
      return '[data-id="start-over-undo"]';
    }
    // Every build action is in the Build menu, closed by now: back to Build.
    return BUILD_MENU;
  }

  /** The desktop's "Generating…"; Start over builds nothing, it starts over. */
  get busyText() {
    return this.busy && this.busy.action === ACTION.START_OVER
      ? "Starting over…"
      : "Generating…";
  }
  /** What the build is doing now, in camp words (progressWords.js), once it says. */
  get busyLine() {
    return this.busy ? this.busy.line : null;
  }
  /** Cancel shows while the week is being built (not once it is sent to be saved). */
  get canStopBuild() {
    return !!this.busy && this.busy.building;
  }
  get notesDroppedText() {
    return `${this.weekName} was saved without the reasons for how it was built.`;
  }
  get stoppedText() {
    return `Stopped. ${this.weekName} wasn't changed.`;
  }
  /** Cancel: the build stops before its next piece; nothing was saved, so nothing changes. */
  handleStopBuild() {
    this.stopAsked = true;
  }
  /** Until a long build reports, the bar moves without a number (desktop IndeterminateBar). */
  get progressKnown() {
    return !!this.busy && this.busy.progress !== null;
  }
  get progressValue() {
    return this.progressKnown ? String(this.busy.progress) : null;
  }
  get progressClass() {
    return this.progressKnown ? "progress" : "progress progress_moving";
  }
  get progressStyle() {
    return this.progressKnown ? `width: ${this.busy.progress}%;` : "";
  }

  /** A refused Restore: the quiet line with Reload, not the alert box (as on Manual Build). */
  get quietConflict() {
    return !!(this.conflict && this.conflict.quiet);
  }

  /** Reload waits while a hand edit saves: the read would draw the week without it. */
  get reloadDisabled() {
    return this.editBusy || this.editorHeld;
  }

  /**
   * Someone else saved the week first: read it again, theirs, as it is now. Edits wait until it
   * is shown, so "as saved now" is said only of the week the read brought.
   */
  handleReload() {
    if (this.reloadDisabled) {
      return;
    }
    this.conflict = null;
    this.reloading = this.loadedFor;
    this.load(true);
  }

  /** Reload's week is on screen as saved now: focus to the main action, and said so. */
  reloaded() {
    if (this.conflict) {
      return;
    }
    this.focusAfterRender = {
      selector: this.isGenerated ? BUILD_MENU : '[data-id="generate"]'
    };
    this.announce(`${this.weekName} as saved now.`);
  }

  // ---------- the counter ----------

  /** The week's measure, for the rail's counter (the editor's, from this screen's own check). */
  get measure() {
    return this.week && this.weekEditor ? this.weekEditor.measure : null;
  }

  // ---------- Lock (decision 3) ----------

  /** The cell keyboard focus last reached in the editor's grid, so Lock can offer it. */
  handleCellFocus(event) {
    this.focusedCellKey = event.detail.key;
    this.focusedSlot = event.detail.slot || null;
  }

  /** That cell, if the week shown still has it: what Lock needs of it. */
  get focusedCell() {
    const slot = this.focusedSlot;
    const day = slot && this.schedule ? this.schedule.days[slot.day] : null;
    const grp = day && !day.problem ? day.groups[slot.group] : null;
    const block = grp ? day.blocks[slot.block] : null;
    if (!block) {
      return null;
    }
    // DIV-1.4: named as its column and pill are.
    const name =
      groupNamesShown(this.schedule, this._setup).get(grp.id) || grp.name;
    return {
      dateValue: day.dateValue,
      groupId: grp.id,
      blockId: block.id,
      groupName: name,
      where: [name, dayLabel(day.dateValue).label, block.name].join(" · ")
    };
  }

  /** What Lock offers now: the focused cell, the day or group shown, the cell's group's day. */
  get lockMenu() {
    // A day that can't be read makes the server refuse any change (it reads the whole week):
    // nothing to offer then; the day says why.
    if (
      !this.week ||
      this.isActivity ||
      this.week.days.some((day) => day.problem)
    ) {
      return [];
    }
    // A day a special day replaces has nothing to lock: it shows the special day's schedule.
    const cells = weekCells(
      this.week.checkedDays,
      this.week.locked,
      this.week.isAway
    );
    const pill = this.isDaily
      ? this.dayPills.find((d) => d.index === this.dayIndex)
      : null;
    const grp = this.isGroup
      ? this.groupPills.find((g) => g.key === this.groupKey)
      : null;
    return lockChoices(cells, {
      cell: this.focusedCell,
      day:
        pill && !pill.problem
          ? {
              dateValue: this.schedule.days[pill.index].dateValue,
              name: pill.label
            }
          : null,
      group: grp ? { groupId: grp.key, name: grp.name } : null
    });
  }
  /** With nothing to offer, or while the week is busy, nothing can be locked. */
  get lockDisabled() {
    return this.actionsDisabled || this.lockMenu.length === 0;
  }

  /**
   * The Lock choices in the rail's Edit menu, after Undo and Redo (ADR 0010 §58): locking is done
   * by hand, so it sits with the other hand edits. Held while the week is busy.
   */
  get editItems() {
    const disabled = this.lockDisabled;
    return this.lockMenu.map((choice) => ({
      value: `lock:${choice.value}`,
      label: choice.label,
      dataId: `lock-${choice.value}`,
      disabled
    }));
  }

  /** A Lock choice from the Edit menu. */
  handleEditSelect(event) {
    const value = String(event.detail.value);
    if (value.startsWith("lock:")) {
      this.handleLockSelect({ detail: { value: value.slice(5) } });
    } else if (value.startsWith("build:")) {
      this.handleBuildItem(value.slice(6));
    }
  }

  /**
   * A locked cell was asked to change (Enter or a click in the editor): nothing unlocks without
   * the director choosing Unlock (ADR 0010 §37), so Lock in Edit now offers that cell, focus
   * stays on it, and the line says it is locked (the menu offering it shows where its Unlock is).
   */
  handleUnlockRequest(event) {
    this.focusedSlot = event.detail.slot;
    const cell = this.focusedCell;
    if (cell && this.weekEditor) {
      this.weekEditor.say(`Locked: ${cell.where}`);
    }
  }

  /**
   * A save of the week, through the one sender (CORE-6.44): send() gives the data module's answer.
   * Saved, or someone else's change came first: that answer. Otherwise null, said here: done but
   * not shown reads the week again once and keeps the Done line while it can't; no answer says
   * Shoresh can't tell (CORE-6.25) and reads it again too; a refusal says what didn't happen.
   * Done but not shown and read again on the same week, it is a saved one: the answer is the week
   * as read, with reread, the read's ticket, for the caller to go on with.
   * whenDone(): what a done save tells beyond this screen, heard for done but not shown too. What
   * a failed read leaves said is only said while the same week is shown.
   */
  async sendWeek(
    send,
    notDone,
    ticket,
    { whenDone = () => {}, needsAnswer = false, notesSent = null } = {}
  ) {
    let answer = null;
    // The week as read again after a kept save: what the screen goes on from, never the raw reply.
    let reread = null;
    const here = () => ticket === this.loadTicket;
    // The read again takes a new ticket: after it, only the same week shown counts.
    const week = this.loadedFor;
    const sameWeek = () => this.loadedFor === week;
    const said =
      (words) =>
      async ({ read }) => {
        if (here()) {
          this.error = words;
        }
        // A failed read says the week couldn't be opened: what happened to the save stays said.
        if (read && !(await read).ok && sameWeek()) {
          this.error = words;
        }
      };
    await sendSave(
      {
        save: async () => {
          const result = await send();
          if (result.status !== SAVED && result.status !== CONFLICT) {
            throw result.error;
          }
          return result;
        },
        answerShows: true,
        needsAnswer,
        readAgain: async () => {
          if (!(await this.load(true))) {
            throw new Error("The week couldn't be read again.");
          }
          if (!sameWeek()) {
            throw new Error("Another week is shown now.");
          }
          reread = {
            status: SAVED,
            scheduleId: this.loaded.scheduleId,
            revision: this.loaded.revision,
            loaded: this.loaded,
            published: this.publishState,
            // As saveWeek says it: notes sent, and the week as kept has none.
            notesDropped: notesDropped(notesSent, this.loaded.engineNotes),
            reread: this.loadTicket
          };
          return reread;
        },
        fallback: {
          notDone,
          show: (words) => {
            if (sameWeek()) {
              this.error = words;
            }
          }
        }
      },
      {
        saved: (result) => {
          if (!reread || result === reread) {
            answer = result;
            return;
          }
          // Read again: the week as read, with only what the save's own reply alone holds: the
          // version kept first, for Undo. None when the week read isn't at the revision saved:
          // someone wrote since, and Undo would lay the old week over theirs.
          const isWrittenSince =
            !!result &&
            !!result.revision &&
            result.revision !== reread.revision;
          answer = {
            ...reread,
            versionId: (!isWrittenSince && result && result.versionId) || null
          };
        },
        doneUnshown: async ({ error, read }) => {
          if (here()) {
            this.error = null;
          }
          // Done: the other screens hear it, as after a save shown (WEEK-6.7).
          whenDone();
          if (!(await read).ok && sameWeek()) {
            this.error = doneButUnshown(error);
          }
        },
        cantTell: ({ error, read }) =>
          said(saveFailed(notDone, error, { sent: true }))({ read }),
        refused: ({ error }) => said(saveFailed(notDone, error))({})
      }
    );
    return answer;
  }

  /** Lock or Unlock what the menu named, on the server, then show the week as saved. */
  async handleLockSelect(event) {
    const choice = this.lockMenu.find((c) => c.value === event.detail.value);
    if (!choice || this.lockDisabled) {
      return;
    }
    let ticket = this.loadTicket;
    const loaded = this.loaded;
    const week = this.loadedFor;
    this.locking = true;
    this.error = null;
    this.errorFromRead = false;
    try {
      const notLocked = this.lockFailedText(choice);
      const result = await this.sendWeek(
        () =>
          savingNow(this, setLocks(loaded, [choice.change]), {
            work: choice.keys.map((key) => `lock ${this.weekKey} ${key}`),
            done: () => lockedText(choice),
            failed: (e) => saveFailed(notLocked, e),
            refused: (answer) => notSavedText(notLocked, answer)
          }),
        notLocked,
        ticket
      );
      // Done but not shown, then read again: a saved one, on the week its read showed.
      if (result && result.reread) {
        ticket = result.reread;
      }
      if (ticket !== this.loadTicket) {
        // No answer, or done and not read: the read that followed took the ticket (CORE-6.43).
        if (!result && this.isStill(week)) {
          this.focusAfterRead({ editMenu: true });
        }
        return;
      }
      if (!result) {
        this.focusAfterRender = { editMenu: true };
        return;
      }
      if (result.status === SAVED) {
        // Every cell whose lock the choice set, locked already or not: Undo and Redo of earlier
        // steps leave them as the director chose.
        if (this.weekEditor) {
          this.weekEditor.lockChosen(choice.keys);
        }
        // The week to go on with, its locks as saved (never patched here).
        this.loaded = {
          ...result.loaded,
          option: loaded.option,
          notPlaced: []
        };
        this.showInEditor("again");
        // A line such as "Locked: <cell>" is no longer true once the Lock or Unlock is saved.
        if (this.weekEditor) {
          this.weekEditor.clearNotice();
        }
        this.announce(lockedText(choice));
        // The menu was held while it saved, which drops focus: back to it, or to the grid when
        // the menu has nothing left to offer (it is held then).
        this.focusAfterRender = this.lockMenu.length
          ? { editMenu: true }
          : { cellKey: this.focusedCellKey, grid: true };
      } else {
        this.conflict = { message: statementOf(result.message) };
        this.focusAfterRender = { selector: '[data-id="reload"]' };
      }
    } finally {
      if (ticket === this.loadTicket) {
        this.locking = false;
        // A read asked for while it saved; not after a conflict, which stays until Reload.
        const readNow = this.readAfterRun && !this.conflict;
        this.readAfterRun = false;
        if (readNow) {
          this.load(true);
        }
      }
    }
  }

  /** "Bunk 1, Monday wasn't locked.": what a refused Lock or Unlock didn't do. */
  lockFailedText(choice) {
    const name = choice.label.replace(/^(Lock|Unlock) /, "");
    return `${name} wasn't ${choice.change.action === LOCK ? "locked" : "unlocked"}.`;
  }

  // ---------- hand editing (the shared week editor) ----------

  get isActivity() {
    return this.view === "activity";
  }
  get dayPills() {
    return dayPillsOf(this.schedule);
  }
  get groupPills() {
    // DIV-1.4: two groups of one name with their divisions, as in the grid.
    return groups(this.schedule, divisionsOfGroups(this.setup));
  }
  // Edits wait while a build or a Lock is saved, or Reload reads the week (it is about to be
  // replaced), and while a publish is on its way (its answer is for the week as it was).
  get editsWait() {
    return (
      this.isBusy ||
      this.locking ||
      !!this.reloading ||
      this.publishing ||
      this.versionsWorking ||
      this.setupWaits
    );
  }

  /**
   * The season as the editor reads it (activity names and places), with this week's activities:
   * one added from a cell ("Add <name> to activities") joins them at once, before the season is
   * read again.
   */
  get editorSetup() {
    const input = this.loaded ? this.loaded.input : null;
    const memo = this.setupMemo;
    if (memo.setup !== this._setup || memo.input !== input) {
      memo.setup = this._setup;
      memo.input = input;
      memo.value = input
        ? {
            ...this._setup,
            activities: input.activities,
            locations: input.locations
          }
        : this._setup;
    }
    return memo.value;
  }

  /** The locks as the editor takes them ("date|groupId|blockId"), the same list while the week is the same. */
  get editorLocks() {
    const locks = this.loaded ? this.loaded.input.locks : null;
    const memo = this.locksMemo;
    if (memo.of !== locks) {
      memo.of = locks;
      memo.keys = [...lockedKeys(locks)];
    }
    return memo.keys;
  }

  /** The week as the editor shows it: the days checked, the activities to place, where groups are away. */
  get editorDraft() {
    return editorDraftOf(this.loaded, this.week);
  }

  /** The editor is told of a week from this screen (a read, a build, a Lock) once it is drawn. */
  showInEditor(how) {
    this.editorNews = how;
  }

  tellEditor(how) {
    const editor = this.weekEditor;
    if (!this.showWeek) {
      if (this.editorHasWeek) {
        this.hideWeekInEditor();
      }
      return;
    }
    this.editorHasWeek = true;
    // A week the editor hasn't shown yet starts at the first day and bunk.
    if (how === "fresh" || !editor.savedWeek) {
      // Another week: nothing of the last one is kept (Undo, the typing box, what was picked up).
      editor.clear();
      editor.show(this.editorDraft, true);
    } else if (how === "rebuilt") {
      editor.restored(this.editorDraft);
    } else {
      editor.show(this.editorDraft, false);
    }
  }

  /** No week to show: the editor lets the last one go (nothing of it is kept, Undo included). */
  hideWeekInEditor() {
    const editor = this.weekEditor;
    editor.clear();
    editor.show(null, false);
    this.editorHasWeek = false;
  }

  /**
   * The editor's check of the week as it shows it (with the edits still saving): the engine's,
   * with those locks, so its dots, the Open reasons and the counts are this screen's own. Made
   * again whenever the engine's notes change (useEngineNotes), so the editor checks again.
   */
  checkWeekShown = this.weekCheck();

  weekCheck() {
    return (days, locks) =>
      this.checkDays(days, locks ? locksFrom(locks) : this.loaded.input.locks)
        .checked;
  }

  /**
   * Given to the editor once a week is loaded: the editor is drawn before that (so the pickers
   * never move), and with nothing loaded there is nothing for this screen's check to read.
   */
  get checkWith() {
    return this.loaded ? this.checkWeekShown : null;
  }

  /** The editor saves each hand edit through here (GeneratedScheduleController.saveSlots). */
  saveRuns = async (edits) => {
    // Kept with the week too, so a reload says the same.
    const dropped = this.dropEngineWhy(edits);
    // Each edit moves loadTicket on (handleEdited), also one made while this one saves; the
    // answer still names the revision the next edit in the queue is sent from.
    const ticket = this.weekTicket;
    const loaded = this.loaded;
    const result = await saveEdits(
      loaded,
      edits,
      dropped ? this.engineNotes : undefined
    );
    if (result.status !== SAVED) {
      return runsRefused(result.error, result.message);
    }
    if (ticket === this.weekTicket) {
      // Shown when the editor says it is saved (saved): the week to go on with.
      // An activity added while it saved ("Add <name> to activities") stays in the week's list.
      this.lastSaved = {
        ...result.loaded,
        input: {
          ...result.loaded.input,
          activities: this.loaded.input.activities
        },
        option: loaded.option,
        notPlaced: []
      };
    }
    return runsSaved(result);
  };

  /** "Add <name> to activities" on this week's Generated draft; its record joins the week's. */
  addActivityWith = async (request) => {
    const added = await addActivity(request);
    const loaded = this.loaded;
    if (
      added.record &&
      loaded &&
      !loaded.input.activities.some((a) => a.Id === added.record.Id)
    ) {
      this.loaded = {
        ...loaded,
        input: {
          ...loaded.input,
          activities: [...loaded.input.activities, added.record]
        }
      };
    }
    return added;
  };
  /** Undo of "Add <name>" on this week: the activity, when taken off, leaves the week's records too. */
  removeActivityWith = async (request) => {
    const removed = await removeAddedActivity(request);
    const loaded = this.loaded;
    if (removed && loaded) {
      this.loaded = {
        ...loaded,
        input: {
          ...loaded.input,
          activities: loaded.input.activities.filter(
            (a) => a.Id !== request.activityId
          )
        }
      };
    }
    return removed;
  };

  /**
   * A hand edit saved: the week to go on with is the one the server sent (never patched); then
   * what setup changed is read again as on Manual Build (c/buildScreen).
   */
  handleSaved(event) {
    if (this.lastSaved) {
      this.loaded = this.lastSaved;
      this.lastSaved = null;
    }
    super.handleSaved(event);
  }

  /** What the editor shows (view, day, bunk): Lock offers what is on screen. */
  handleEditorState(event) {
    const { view, dayIndex, groupKey, held, asks } = event.detail;
    this.editorHeld = held;
    this.editorAsks = asks;
    if (
      view !== this.view ||
      dayIndex !== this.dayIndex ||
      groupKey !== this.groupKey
    ) {
      // Grid keys repeat from day to day and bunk to bunk: the cell reached is another grid's.
      this.focusedCellKey = null;
      this.focusedSlot = null;
    }
    this.view = view;
    this.dayIndex = dayIndex;
    this.groupKey = groupKey;
    this.readAfterEdits();
  }

  /** A hand edit saving or waiting holds builds and Lock. */
  handleEditState(event) {
    const { busy, queueEmpty } = event.detail;
    this.editBusy = busy || !queueEmpty;
    this.readAfterEdits();
  }

  /** Once nothing made in the editor is on its way, a read asked for meanwhile is done. */
  readAfterEdits() {
    if (
      this.readAfterRun &&
      !this.editBusy &&
      !this.editorHeld &&
      !this.busy &&
      !this.locking &&
      !this.conflict &&
      !this.publishing &&
      !this.versionsWorking &&
      !this.setupWaits
    ) {
      this.readAfterRun = false;
      this.load(true);
    }
  }

  /** A hand edit was made (c/buildWeek edited): a read on its way is older than it. */
  forgetReadsForEdit() {
    this.loadTicket += 1;
    // No longer the version just restored.
    this.restored = null;
    this.reading = false;
    this.loading = false;
  }

  handleEditorError(event) {
    const { message, was } = event.detail;
    if (!was || was === this.error) {
      this.error = message;
      this.errorFromRead = false;
    }
  }

  // ---------- setup changed since the week was built (as Manual Build: ADR 0008 part 6) ----------

  /** A generated week with days is shown: what setup changed is said for it (c/buildScreen). */
  get showsBuiltWeek() {
    return this.showWeek;
  }
  /** The week picker waits on work under way (c/buildScreen tellWeekState). */
  get weekPickerHeld() {
    return this.pickerDisabled;
  }

  /** The menu's Update to match setup (ADR 0015 §9): the list of what setup changed. */
  @api
  updateToMatchSetup() {
    this.askToMatchSetup();
  }

  /**
   * A read asked for while the list was read, open or updating, or while a publish was on its way
   * (the season read again, a read dropped for it).
   */
  readAfterSetup() {
    const readNow = this.readAfterRun && !this.conflict && !this.setupWaits;
    if (readNow) {
      this.readAfterRun = false;
      this.load(true);
    }
  }

  /**
   * The week as the update left it, read again: a whole new week (Undo starts over, as after
   * Restore), its locks as saved, no longer a version restored. False when it can't be read now
   * (the error says so, and it is read again once the update is over).
   */
  async showUpdated(ticket) {
    let week;
    try {
      week = await loadWeek(this.programId, this.weekId);
    } catch (e) {
      if (ticket === this.loadTicket) {
        this.error = doneButUnshown(
          e,
          `${this.weekName} was updated, but couldn't be shown just now.`
        );
        this.errorFromRead = true;
        this.readAfterRun = true;
      }
      return false;
    }
    if (ticket !== this.loadTicket) {
      return false;
    }
    this.loaded = week;
    this.useEngineNotes(week.engineNotes);
    this.publishState = week.published || null;
    this.restored = null;
    this.resetChecks();
    this.showInEditor("rebuilt");
    return true;
  }

  // ---------- Publish (as Manual Build: ADR 0008 part 5; ADR 0010 "Publish") ----------

  /**
   * Publish and Unpublish wait while a build, a read of the week (Reload, coming back to the
   * window), a hand edit, a Lock or a conflict is out (the question is worked out from the week
   * shown, so it waits for the week as it is), and while a publish is on its way.
   */
  get publishDisabled() {
    return this.actionsDisabled;
  }

  /**
   * Said after a new action that changed the week or published it: it replaces the line there
   * (W4), so "Rebuilt Week 1 · Undo" goes once "Published Week 1." is said.
   */
  sayDone(text) {
    this.startedOver = null;
    this.say(text);
  }

  // ---------- Versions (as Manual Build: desktop VersionsDropdown, useSnapshots) ----------

  /** Versions wait while anything else changes or reads the week, and while one of theirs runs. */
  get versionsBusy() {
    return this.actionsDisabled;
  }

  /** "on screen now": the version just restored, while the week is still as it was restored. */
  get restoredId() {
    const restored = this.restored;
    return restored && this.loaded && this.loaded.revision === restored.revision
      ? restored.id
      : null;
  }

  // ---------- Copy from another week (WEEK-6.20, Greg 2026-12-05) ----------

  get copyLabel() {
    return this.otherWeeks.length
      ? `Copy From Another ${this.t.s("Week")}`
      : null;
  }
  /** The week shown: the one week the copy goes onto. */
  get copyWeeks() {
    return [{ value: this.weekId, label: this.weekName }];
  }

  /** The start box's Start from another week: the dialog opens on the one chosen. */
  handleStartFrom(event) {
    this.copying = {
      sourceId: event.detail.value,
      heading: this.startFromLabel
    };
  }

  /**
   * Versions' Copy from another week: the list read again, then the dialog, nothing chosen; with
   * nothing to copy, that is said instead.
   */
  async handleCopy() {
    const heading = this.copyLabel;
    // Tried again: what stopped it last time goes (any other error stays).
    if (this.weekSourcesError && this.error === this.weekSourcesError) {
      this.error = null;
    }
    if (!(await this.loadWeekSources())) {
      if (this.weekSourcesError) {
        this.error = this.weekSourcesError;
      }
    } else if (this.weekSources.length) {
      this.copying = { sourceId: null, heading };
    } else {
      this.say("There is nothing to copy yet.");
    }
  }

  /**
   * The dialog closed. A copy made replaced the week shown, as a Restore does: it is read again
   * and shown as a new week (Undo starts over), and the other screens are told (WEEK-6.7).
   */
  async handleCopyClose(event) {
    this.copying = null;
    const hadSchedule = this.isGenerated;
    const week = this.weekKey;
    if (!event.detail.changed) {
      this.focusCopyStart(hadSchedule);
      return;
    }
    this.tellSchedulesChanged(!hadSchedule, week);
    if ((await this.load(true)) && week === this.weekKey) {
      this.startedOver = null;
      this.resetChecks();
      this.showInEditor("rebuilt");
      this.focusAfterRender = {
        selector: hadSchedule ? PUBLISH_MENU : BUILD_MENU
      };
    }
  }

  /** Focus back where the dialog was opened from. */
  focusCopyStart(hadSchedule) {
    if (hadSchedule && this.publishMenu) {
      this.publishMenu.focus();
      return;
    }
    const start = this.template.querySelector('[data-id="start-from"]');
    if (start) {
      start.focus();
    }
  }

  get applySourceId() {
    return this.loaded ? this.loaded.scheduleId : null;
  }
  get applySeen() {
    return this.loaded ? this.loaded.revision : null;
  }
  /**
   * A week not generated yet shows its versions under "Let the app propose one", when it has
   * any (desktop ScheduleScreen: earlier versions stay reachable when no week is on screen).
   */
  get showStartVersions() {
    return this.showStart && this.versions.length > 0;
  }

  /**
   * The week as a Restore left it, read again (the server says only that it was done, and what had no room). False when
   * it can't be read now: it is read again once the Restore is over, and shown then as the
   * restored week (its error goes once that read works). A Restore brings back the version's
   * cells, locks and option; after someone else's save since this screen read the week, nothing
   * is restored, and the line offers Reload, held as for any save.
   */
  async showRestoredWeek(ticket, restored) {
    const hadSchedule = this.isGenerated;
    let week;
    try {
      week = await loadWeek(this.programId, this.weekId);
    } catch (e) {
      if (ticket === this.loadTicket) {
        this.error = doneButUnshown(
          e,
          `${this.weekName} was restored, but couldn't be shown just now.`
        );
        this.errorFromRead = true;
        this.readAfterRun = true;
        this.restoreUnread = restored;
      }
      return false;
    }
    if (ticket !== this.loadTicket) {
      return false;
    }
    // A read asked for meanwhile (the season read again) is still done after this.
    this.loaded = week;
    this.useEngineNotes(week.engineNotes);
    this.publishState = week.published || null;
    this.showRestored(restored, week);
    // On a week not generated yet the Versions list goes with the start: focus goes to Rebuild,
    // as after a first Generate.
    this.focusAfterVersions = hadSchedule ? restored.focus : BUILD_MENU;
    return true;
  }

  /** The week a Restore made, as read: a whole new week (Undo starts over), on screen now. */
  showRestored({ id, said, notPlaced }, week) {
    this.loaded = { ...week, notPlaced };
    this.resetChecks();
    // Undo starts over: its steps were made on the week it replaced. So does a Rebuild's Undo.
    this.startedOver = null;
    this.showInEditor("rebuilt");
    this.buildWeek.loadSetupChanges();
    this.restored = { id, revision: week.revision };
    if (this.editorHasWeek) {
      this.say(said);
    } else {
      // A week not generated yet: the editor shows it now, and says it there.
      this.sayWhenShown = said;
    }
  }
}
