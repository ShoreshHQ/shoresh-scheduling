import { LightningElement, api } from "lwc";
import { FIELD } from "c/schema";
import { areaWord, article } from "c/terms";
import { BarFit } from "c/barFit";
import { passOnSaving } from "c/savingNow";
import { daysAWeek } from "c/setupRules";
import { electivesOf, openCount } from "c/electiveDetails";
import {
  activityCards,
  activityGrid,
  dailyGrid,
  dayLabel,
  days,
  divisionsOfGroups,
  groupGrid,
  gridMinWidth,
  groups,
  withDivisionNames,
  withSpecials
} from "c/scheduleViews";
import {
  OPEN,
  applyRun,
  editRun,
  identity,
  isSetTime,
  owner,
  placement,
  slotKey
} from "./slotEdits";
import { planGrid, replacedDays, specialsOf } from "./specials";
import {
  canMove,
  deleteStep,
  editContextOf,
  isAwayIn,
  lockedText,
  lockedWords,
  moveStep,
  placeStep,
  resizeStep,
  serverRunsOf,
  slotName,
  takeOutStep,
  toolLabel,
  toolWords
} from "./handEdits";
import {
  handleClearAnswer,
  rainyItem,
  replanTool,
  runClear,
  runRainyDay,
  runTool
} from "./toolFlows";
import { pick, redoAdded, undoAdded } from "./addedActivities";
import {
  handleSetUp,
  handleTakeOffSpecial,
  placeElective,
  placeEvent
} from "./placeAndSetUp";
import {
  clipboardShortcut,
  handleCellSelect,
  handleCopy,
  handlePaste,
  pasteOnlyShows
} from "./clipboard";
import { SaveQueue } from "./saveQueue";
import { dropWaiting, leavePlace, wrongWhileLeaving } from "./stayPut";
import { drawerTiles, shortCount } from "./counts";
import { dayNameOf, weekMeasure, withPriority } from "./measure";
import { checkManualDays, electivePlacesOf } from "./manualChecks";
import { closeActivities, loose } from "./nearNames";
import { isLockedAt } from "./locks";
import { RULE, measureWeek, reasonFor } from "c/engine";
import {
  History,
  isUndoKey,
  keysOf,
  nothingFocused,
  onMac,
  takesTyping
} from "c/undo";

// What "Set it up" makes from a cell a file noted: a special event or day (ADR 0014 slice 4), a
// trip as a special day (SPECIAL-1.5), or an elective set, which binds the cells by name (ADR 0018
// slice E5).
const SET_UP_HERE = new Set(["S", "D", "T", "E"]);

/**
 * The week editor (desktop: the schedule screen's editing): draws one week of one program in
 * Daily, Group and Activity View and edits it by hand. In Daily and Group View an activity is
 * dragged from the list onto a slot, a placement dragged to another slot (moved, or swapped with
 * what is there) or back to the list (taken out), its bottom handle dragged to make it longer or
 * shorter; or a name is typed (double-click, Enter, or F2) and Delete clears. From the keyboard,
 * Space picks up a placement or a list activity and Space puts it down; Shift with Up or Down
 * changes the length. Each edit saves at once and can be undone (50 steps). An edit to a slot
 * someone else changed since asks "keep theirs or use yours" (Greg, 2026-10-17); nothing is
 * overwritten unseen. Activity View is read-only.
 *
 * The host (Manual Build) chooses the week, loads and starts it, and keeps its versions: it hands
 * the week over with show(), and the editor tells it what changed (statechange, edited,
 * errorchange, reload); it shows another only once held is over (./stayPut). Saving goes through
 * the host's saveRuns(edits), which answers { status: "saved" | "refused", conflicts, schedule,
 * message }. The host's own controls go in the slots: pickers, end, status and outcome (the rail's,
 * below).
 *
 * terms: the camp's words. setup: the season (SeasonSetupController.getSeasonSetup).
 *
 * What Generated Schedule adds, all off until the host passes it (Manual Build passes none):
 * - locks: the locked cells ("date|groupId|blockId"). A locked cell shows its lock, can't be
 *   dragged, dropped on, picked up or typed into; Enter or a click asks the host to unlock it
 *   ("unlockrequest", with the slot) and keeps focus on the cell. Every run saved names the locks
 *   the screen saw (locksBefore), and an Undo or Redo the locks to leave (locksAfter).
 * - "cellfocus" says which cell keyboard focus reached; "saved" says each save's answer (the
 *   host shows the schedule it carries, never a patched copy); "editstate" says whether edits are
 *   saving (busy) or waiting (queueEmpty), so a host can hold a Rebuild.
 * - checkWith(days, locks): the host's own check of the week (Generated's engine check, with its
 *   locks), used instead of the editor's: its flags, openCells (each with its words) and notes
 *   (lines with no cell) are rows in the Why list (the counter's dropdown). The editor only
 *   lists what it is given; nothing from a check is drawn on the grid (wiki engine care plan Q18).
 * - addActivityWith({ scheduleId, name }): how "Add <name> to activities" adds on the host's draft
 *   (Manual Build's draft when left out).
 * - say(text) and clearNotice(): the host's own line on the quiet line, and taking it away once
 *   it is no longer true (a Lock or Unlock saved).
 *
 * What Manual Build adds: setupDots, a Map of cell ("date|groupId|blockId") to the words of its
 * "setup changed since the week started" note (ADR 0008 part 6): a row each in the Why list.
 *
 * Special days and events on a week (ADR 0014 slice 4): the draft's `specials` ({ days },
 * WeekSpecials) and the season setup's special events. A day a special day replaces shows its own schedule, read-only, in Daily View
 * (its name on the day's pill, "Fri · Visiting Day"), one named cell in Group View, and nothing in
 * Activity View; it is left out of the checks and counts, and what there is to
 * look at is not shown on it, and the drawer's place has the special day's line: its name, notes, "Take off
 * <day>" when the host gives takeOffWith (slice 6) and "Open <name>" ("openspecial" { itemId }). The season's special events are placed from the drawer's
 * Events section or by typing a name, over one cell or the cells chosen together; bunks side by
 * side holding one over the same blocks are one cell. A cell noted from a file as a special event
 * or day "not set up yet" offers "Set it up" while it has focus: the host's setUpWith({ kind, name
 * }) makes it (and answers with what to say).
 *
 * What a special day's or event's own schedule adds (c/specialSchedule, ADR 0014 choice
 * 15): planName. Its one day is drawn as Daily View with no view buttons, day pills or drawer,
 * and called by that name wherever a week's lines would name a weekday.
 *
 * The rail (c/scheduleBar; Greg 2026-12-25): Week, the days (or the bunk), the views, Build, Edit,
 * messages, Publish. The host's slots are pickers (the week and program, first) and end (Publish,
 * last). Build is what there is to look at (c/weekChecks) and Movement, each opening beside its row
 * (c/railSub) and there only when they say something, then the host's buildItems (Rebuild and the
 * rest) with Rainy Day…. Edit is Undo, Redo, Copy and Paste, then the host's editItems. Both are
 * [{ value, label, dataId, disabled, checked }, { divider: true }, { value, label, dataId, children:
 * [...] }]: a row with children opens them under it. Choosing one fires editselect { value }.
 */
// Asks to unlock the same cell closer together than this are one gesture (a double-click).
const UNLOCK_ASK_MS = 600;

export default class WeekEditor extends SaveQueue(LightningElement) {
  @api terms;
  @api setup;
  // The names the host's pickers show, for the lines that name the week and the program.
  @api weekName;
  @api programName;
  // Saves edits for the host: (edits) => Promise<{ status, conflicts, schedule, message }>.
  @api saveRuns;
  // True while the host is restoring or saving a version: edits wait (Restore would paint over them).
  @api restoring = false;
  // What the host can take back once this visit's own steps are gone ("Rebuilt Week 1"), or null:
  // Undo is then for it, asked with undobefore. A Rebuild's step can't be in the history: its week
  // was built whole, and only the server's version kept first brings back its cells and its locks.
  @api undoBefore = null;
  // The week's draft, where its accepted lines are kept (CORE-6.8), and what changes when the week
  // is shown fresh or rebuilt (c-week-checks scheduleId, resetKey).
  @api checksScheduleId;
  @api checksResetKey;
  /** Built by hand: Open and short cells are counted, not marked, until something is wrong. */
  @api byHand = false;
  /** Setup changed since the week was built: the Build list says so (a row that opens Update to match setup). */
  @api setupChanged = false;
  // The host's check of the week: (days, locks) => checkWeek's answer, plus openCells and notes. Left out,
  // the editor checks the week itself (Manual Build).
  @api checkWith;
  // The host's rows in the Build menu, after Paste (see above), and its building rows, last.
  @api editItems;
  @api buildItems;
  // Adds an activity on the host's draft: ({ scheduleId, name }) => the activity as offered.
  @api addActivityWith;
  // Takes an activity a step added off again, when unused: ({ scheduleId, activityId }) =>
  // Promise of whether it was (LOCK-5.5). Left out, Undo leaves it on Activities.
  @api removeActivityWith;
  // An activity is being taken off or added again for an Undo or Redo (addedBusy).
  addedPending = false;
  // Setup changed since the week started (Manual Build): cell key to its words, or nothing.
  @api setupDots;
  // A special day's or event's own schedule (ADR 0014 choice 15): its one day, called this, with
  // no views, day pills or drawer. Left out for a week.
  @api planName;
  // The screen's name, on each printed page and in a downloaded file's name beside the week's
  // ("Week 1 · Manual Build"): Excel and Print are offered only with it (PUB-6.6).
  @api printName;
  // A special day's own schedule takes the season's elective sets as a week does (SPECIAL-1.3);
  // an event's, whose columns are stations, doesn't.
  @api takesElectives = false;
  /**
   * An archived season's week (WEEK-1.10): read, not changed. Nothing in Build that changes it,
   * no drawer of tiles and no typing or dragging in the grid; the views stay.
   */
  @api readOnly = false;
  // Sets up what a cell noted from a file names (ADR 0014 slice 4): ({ kind, name }) => Promise
  // of the words to say. Left out, no "Set it up" is offered.
  @api setUpWith;
  // Rainy day (repo docs/adr/0019): keeps the week as a version under the name given ("Before
  // rainy Monday") before a day is switched: (name) => Promise. Left out, no "Rainy day…" in Edit.
  // Clear day and Clear week keep theirs with it too ("Before Clear Monday", WEEK-6.14).
  @api rainyWith;
  // The version before a rainy day or a Clear is being kept.
  keepingVersion = false;
  // Clear's preview, asked before it is made (WEEK-6.15): { asked, heading, lines, confirmLabel }.
  clearAsk = null;
  // For each rainy-day Undo step: { date, before, after }, the day's "Rain plan full" marks
  // before and after it (what its Undo and Redo leave).
  stepRain = new Map();
  // "Set it up" is under way.
  settingUp = false;
  // Takes a special day off the day it replaces (ADR 0014 slice 6): ({ specialDayId, day }) =>
  // Promise of the words to say. Left out, no "Take off <day>" is offered.
  @api takeOffWith;
  // "Take off <day>" is under way.
  takingOff = false;
  // The Edit menu's row that has its rows open under it (Copy day to…), or null.
  openGroup = null;
  // Cells chosen together (Shift or Cmd/Ctrl with a click, a Shift-drag, Shift with Left or
  // Right, Cmd/Ctrl+Shift with an arrow): { anchor, keys } by grid key, or null (then the cell
  // with keyboard focus is the one Copy takes).
  chosen = null;
  // The grid cell keyboard focus last reached (Copy's and Paste's cell), or null.
  focusKey = null;
  // What Copy took, by where it sat on the grid: { items: [{ dr, dc, slot, length, name, gone
  // }], opens: [{ dr, dc }] }, offsets from its top left cell; kept for this visit to the week.
  clipboard = null;

  // ManualBuildController's DraftView: { schedule, activities, away }, or null (not started).
  _draft = null;
  _view = "day";
  _dayIndex = 0;
  _groupKey;
  // Edits waiting for the server, oldest first; each { edit, key, label }.
  _queue = [];
  _saving = false;
  // The week as the server last sent it, without edits still waiting to save.
  server;
  activityId;
  // The slot being typed into: { key, slot, top, left, text, highlight }.
  editor;
  // An edit someone else's change got in the way of: { entry, rows, made } (conflict, below).
  _conflict = null;
  // Work under way that waits on the server, and the schedule being left (./stayPut).
  waits = 0;
  leaving = null;
  announcement = "";
  // A short line under the rail when something the director chose couldn't be made.
  notice;
  // A line said that the next save's announcement would talk over: said again with it, once.
  unrepeated = null;
  // The activity list's Filter box.
  filter = "";
  shortOnly = false;
  // "Cleared Monday" after a day or week tool: { text, stepId }, shown with Undo while Undo
  // would take back that step.
  toolNotice = null;
  // After the line's Undo, focus goes to the Edit menu (the line itself goes away).
  focusUndoAfterRender = false;
  // After a day or week tool, focus goes to its line's Undo.
  focusToolUndoAfterRender = false;
  // Clear's question closed with nothing cleared: focus goes back to the Edit menu (WCAG 2.4.3).
  focusEditMenuAfterRender = false;
  // Where keyboard focus goes once the page has drawn (after a list line was clicked).
  focusAfterRender = null;
  // "Set it up" done: { key } of its cell, focused once drawn ("Open <name>" if the day is replaced).
  focusAfterSetUp = null;
  // "Take off <day>" done: { index } of that day's pill, focused once drawn.
  focusPillAfterRender = null;
  // focusCell asked before the grid was drawn (a week just started): { key }, kept until it is.
  focusCellWhenDrawn = null;
  // Cells a rainy day just switched to their rain plan: a quiet pulse shows what changed.
  pulseKeys = [];
  // The cell a counter line took the director to: ringed as keyboard focus is, so a click on the
  // line shows where it landed too (UX pass 2026-11-10), until focus moves on.
  locatedKey = null;
  pulseFlip = false;
  // The last check and what it was worked out from. Changed in place, so updating it while the
  // page renders doesn't ask for another render (so never @track it).
  checkMemo = { inputs: null, result: null };
  measureMemo = { checked: null, activities: null, result: null };
  // The drawer's measure in Group View (one bunk's), and the Open cells a held activity fits.
  bunkMeasureMemo = { key: null, checked: null, result: null };
  // Where the drawer's tiles sit (tileOrder), until another week, day, view or bunk is opened.
  tileOrderMemo = { key: null, ids: [] };
  fitsMemo = { key: null, checked: null, result: [] };
  barFit = new BarFit();
  // The week's replaced days, worked out once per draft's specials.
  replacedMemo = { of: null, days: new Map() };
  // The season's special events, worked out once per setup.
  eventsMemo = { of: null, list: [] };
  // The season's elective sets, with their counts and places, worked out once per setup.
  electivesMemo = { of: null, list: [], places: new Map() };
  // The drawer tile under the pointer or with keyboard focus (its activity is outlined).
  hoverActivityId = null;
  // The key held now only showed its cell (onlyShows).
  onlyShowed = false;
  // Picked up from the keyboard, or being dragged: { kind: "activity", id } or
  // { kind: "cell" | "resize", slot, key }.
  picked;
  dragging;
  history = new History();
  // Bumped whenever history changes, so Undo and Redo show what they would do.
  historyVersion = 0;
  stepSeq = 0;
  // What the host was last told by statechange, and by editstate.
  told = null;
  toldEditState = null;
  // The locks the host passed, as a set (null: none passed, so runs carry none), as of the last
  // save the editor knows of; and, for each Undo step, the locks before and after it.
  lockBase = null;
  _locks;
  stepLocks = new Map();
  // Each cell a Lock-menu choice last covered, with the newest step made by then (stepSeq): an
  // Undo or Redo of that step or an earlier one leaves its lock as it is now.
  lockChosenAt = new Map();

  connectedCallback() {
    this.leaving = null;
    // The slot box sits where the slot was on screen; scrolling would leave it behind.
    this.onScroll = () => this.followEditor();
    window.addEventListener("scroll", this.onScroll, true);
    // Ctrl+Z with nothing focused (after a click on the page or a drag): still this week's Undo.
    this.onPageKeyDown = (event) => this.handlePageKeyDown(event);
    window.addEventListener("keydown", this.onPageKeyDown);
  }

  disconnectedCallback() {
    window.removeEventListener("scroll", this.onScroll, true);
    window.removeEventListener("keydown", this.onPageKeyDown);
    this.barFit.stop();
    // Off the page: edits waiting are still sent, and what fails is told to the host.
    leavePlace(this);
  }

  get t() {
    return this.terms;
  }

  /** The locked cells ("date|groupId|blockId"): an array or a set. Leave unset for none. */
  @api
  get locks() {
    return this._locks;
  }
  set locks(value) {
    this._locks = value;
    this.lockBase = value ? new Set(value) : null;
  }

  /**
   * A Lock-menu choice covered these cells ("date|groupId|blockId"), locked already or not: an
   * Undo or Redo of any step made before leaves their locks as they are (Greg, 2026-10-18).
   */
  @api
  lockChosen(keys) {
    [...(keys || [])].forEach((key) =>
      this.lockChosenAt.set(key, this.stepSeq)
    );
  }

  /**
   * Undo and Redo start over. The Lock choices are kept: steps made from now on come after them,
   * so they hold none of those (the map has at most one entry per cell).
   */
  startHistoryOver() {
    this.history.clear();
    this.historyVersion += 1;
  }

  // What the Why list last said there is to look at. It can't take it back once it is gone.
  look = { words: "", marked: false };
  handleLookChange(event) {
    this.look = event.detail;
  }
  /** What the week has to look at, in the Build menu's first row's words ("3 Open"); "" for nothing. */
  get lookWords() {
    return this.showChecks ? this.look.words : "";
  }
  /** Whether that brings the mark on Build. */
  get lookMarked() {
    return this.showChecks && this.look.marked;
  }
  get nothingToLookAt() {
    return !this.lookWords;
  }
  /** What the counter says (an Accept, a problem keeping one): said in the editor's one live region. */
  handleChecksSaid(event) {
    this.announce(event.detail.text);
  }
  // Marks Why as a row of the menu (c-rail-pop) only while it shows.
  get lookRow() {
    return this.lookWords ? "" : null;
  }
  /** The last line was accepted, so Why is gone: focus goes to what is first now. */
  /** The Build list's "Changed since: setup" row: the screen opens Update to match setup. */
  handleMatchSetup() {
    this.dispatchEvent(new CustomEvent("matchsetup"));
  }

  /** A screen in here is saving: the page hears it (c/savingNow, CORE-6.39). */
  passOnSaving(event) {
    passOnSaving(this, event);
  }

  handleLooked() {
    const build = this.menu("build");
    if (this.nothingToBuild) {
      build.close(false);
      this.focusView();
    } else {
      build.focusAt("first");
    }
  }
  /** Build is left out while it has no row (a season only read, a special day's own schedule). */
  get nothingToBuild() {
    return !this.lookWords && !this.movement && !this.buildRows.length;
  }
  menu(id) {
    return this.template.querySelector(`[data-id="${id}-menu"]`);
  }
  /**
   * Movement (CORE-6.21): the measure's changes of area, a row for each group, its days shown
   * under the one that is open; or null.
   */
  get movement() {
    const rows = (this.showChecks && this.measure?.movement) || [];
    const of = `changes of ${areaWord(this.terms)}`;
    const short = new Map(
      this.dayPills.map(({ index, short: name }) => [
        this.schedule.days[index].dateValue,
        name
      ])
    );
    return rows.length
      ? rows.map((row) => {
          const value = `movement:${row.groupId}`;
          const open = this.openGroup === value;
          return {
            key: row.key,
            value,
            name: row.name,
            total: row.total,
            said: `${row.name}: ${row.total} ${of}`,
            expanded: String(open),
            shown: open
              ? row.days.map(({ dateValue, changes }) => ({
                  value: `movement|${row.groupId}|${dateValue}`,
                  name: short.get(dateValue),
                  said: `${short.get(dateValue)}: ${changes} ${of}`,
                  changes
                }))
              : []
          };
        })
      : null;
  }
  /** One of a group's days there: its schedule, on that day's first cell. */
  showMovementDay(value) {
    const [, groupId, dateValue] = value.split("|");
    const day = this.schedule.days.find((one) => one.dateValue === dateValue);
    if (day) {
      this.showLine({ groupId, dateValue, blockId: day.blocks[0].id });
    }
  }
  get movementHeading() {
    return `Changes of ${areaWord(this.terms)}`;
  }
  get messagesClass() {
    return this.showChoice ? "bar-messages" : "bar-messages bar-messages_wide";
  }
  /** The days' place on the bar, held at the days' width whichever view shows (c/scheduleBar). */
  get showChoice() {
    return !!this.draft && !this.hasNoDays && !this.planName;
  }
  get daysClass() {
    return this.isDaily ? "bar-group" : "bar-group bar-choice_held";
  }
  get dayPickerClass() {
    return this.isDaily ? "bar-folded" : "bar-folded bar-choice_held";
  }
  get dayValue() {
    return String(this.dayIndex);
  }
  get dayOptions() {
    return this.dayPills.map((day) => ({
      value: String(day.index),
      label: `${day.short}${day.special || ""}`
    }));
  }
  /** The days its program runs that this week hasn't (a holiday week): their room is kept. */
  get daysAway() {
    const shown = this.dayPills;
    const program = ((this.setup && this.setup.programs) || []).find(
      (one) => one.program && one.program.Name === this.programName
    );
    const runs = program ? daysAWeek(program.program) : 0;
    const { short } = shown[shown.length - 1];
    return Array.from({ length: Math.max(0, runs - shown.length) }, (_, n) => ({
      key: `away-${n}`,
      short
    }));
  }
  get viewOptions() {
    return this.viewButtons.map(({ key, label }) => ({ value: key, label }));
  }
  /** What is on the bar, for how much room it needs (c/barFit): not which day or view shows. */
  fitBar() {
    const bar = this.template.querySelector('[data-id="rail"]');
    this.barFit.watch(
      bar,
      [
        this.showChoice && this.dayPills.map((day) => day.short),
        this.viewButtons.map((button) => button.label),
        bar.childElementCount,
        this.nothingToBuild
      ].join()
    );
  }
  handleBarFilled() {
    this.barFit.fit();
  }
  /** "Build, needs a look: 3 Open": what the corner says to the eye. */
  get menuName() {
    return this.lookMarked ? `Build, needs a look: ${this.lookWords}` : null;
  }
  /** A season only read has nothing to do here, but may have something to look at. */
  get showMenu() {
    return this.editable || this.showChecks;
  }
  get editable() {
    return !this.readOnly;
  }

  // ---------- what the host is told ----------

  // The week and what the host's own controls depend on are kept behind setters, so the host
  // hears of every change as it happens (and only when something it shows really changed).
  get draft() {
    return this._draft;
  }
  set draft(value) {
    this._draft = value;
    this.tell();
  }
  get view() {
    return this._view;
  }
  set view(value) {
    this._view = value;
    this.tell();
  }
  get dayIndex() {
    return this._dayIndex;
  }
  set dayIndex(value) {
    this._dayIndex = value;
    this.tell();
  }
  get groupKey() {
    return this._groupKey;
  }
  set groupKey(value) {
    this._groupKey = value;
    this.tell();
  }
  get queue() {
    return this._queue;
  }
  set queue(value) {
    this._queue = value;
    this.tell();
  }
  get saving() {
    return this._saving;
  }
  set saving(value) {
    this._saving = value;
    this.tell();
  }

  get conflict() {
    return this._conflict;
  }
  set conflict(value) {
    this._conflict = value;
    this.tell();
  }

  /**
   * Work on this schedule is still on its way or asked about, so the host shows no other yet
   * (statechange says it too): an edit saving, "keep theirs or use yours", an activity being added
   * or taken off, a tool keeping its safety copy, "Set it up" or "Take off" (CORE-6.40).
   */
  @api
  get held() {
    return this.busy || !!this._conflict || this.waits > 0;
  }

  /**
   * Another schedule was asked for from outside: what is on its way goes on, and a question open
   * keeps theirs, said with its cell. The host shows the other once held is over.
   */
  @api
  leave() {
    leavePlace(this);
  }
  /** Asked back before it was left. */
  @api
  stay() {
    this.leaving = null;
  }

  /** An edit is saving or waiting to. */
  @api
  get busy() {
    return this._saving || this._queue.length > 0;
  }

  /** Nothing is under way, so the week may be read again: no edit saving, no box or question open. */
  @api
  get settled() {
    return !this.busy && !this.editor && !this.conflict && !this.clearAsk;
  }

  tell() {
    const next = {
      draft: this._draft,
      view: this._view,
      dayIndex: this._dayIndex,
      groupKey: this._groupKey,
      busy: this.busy,
      held: this.held,
      asks: !!this._conflict
    };
    const queueEmpty = this._queue.length === 0;
    const state = this.toldEditState;
    if (!state || state.busy !== next.busy || state.queueEmpty !== queueEmpty) {
      this.toldEditState = { busy: next.busy, queueEmpty };
      this.dispatchEvent(
        new CustomEvent("editstate", { detail: this.toldEditState })
      );
    }
    const told = this.told;
    if (told && Object.keys(next).every((name) => next[name] === told[name])) {
      return;
    }
    this.told = next;
    this.dispatchEvent(new CustomEvent("statechange", { detail: next }));
  }

  /** Said to the host: an edit changed the week (a reload on its way is now older than it). */
  edited() {
    this.dispatchEvent(new CustomEvent("edited"));
  }

  /** Said to the host: the line for an error to show (null clears it); tried: what failed (trying). */
  reportError(message, tried = null) {
    if (this.leaving) {
      wrongWhileLeaving(this, message);
      return;
    }
    this.problem = tried ? { tried, message } : null;
    this.dispatchEvent(new CustomEvent("errorchange", { detail: { message } }));
  }
  // The last error reported, while it is one a new try takes away: { tried, message }.
  problem = null;

  /** Something is tried again: what it last said went wrong goes, if that is still shown (was). */
  trying(tried) {
    const { problem } = this;
    if (problem && problem.tried === tried) {
      this.problem = null;
      this.dispatchEvent(
        new CustomEvent("errorchange", {
          detail: { message: null, was: problem.message }
        })
      );
    }
  }

  // ---------- what the host does with the week ----------

  /**
   * Shows a week the server sent (null for none). A fresh one (another week, or one just started)
   * starts at the first day and bunk; a refreshed one stays where it was.
   */
  @api
  show(draft, fresh) {
    this.draft = draft;
    // What was picked up was a position in the old copy of the week: let it go.
    this.picked = null;
    // The week as the server last sent it, without edits still waiting to save.
    this.server = draft ? draft.schedule : null;
    if (fresh && draft) {
      this.tileOrderMemo.key = null;
      this.toolNotice = null;
      this.pulseKeys = [];
      this.chosen = null;
      this.focusKey = null;
      this.dayIndex = 0;
      const all = groups(draft.schedule);
      this.groupKey = all.length ? all[0].key : null;
      this.activityId = null;
    }
  }

  /** Another week is about to be shown: nothing of this visit to the last one is kept. */
  @api
  clear() {
    dropWaiting(this);
    this.focusCellWhenDrawn = null;
    // A Clear asked about another week is never made on this one.
    this.clearAsk = null;
    this.locatedKey = null;
    this.draft = null;
    this.notice = null;
    this.unrepeated = null;
    this.closeEditor();
    // Undo is for this visit to this week (Greg #10).
    this.startHistoryOver();
    this.picked = null;
    // So is what was copied (Copy day to… works within the week too).
    this.chosen = null;
    this.focusKey = null;
    this.clipboard = null;
  }

  /** The week after a Restore: Undo starts over, as on the desktop. */
  @api
  restored(draft) {
    this.startHistoryOver();
    this.tileOrderMemo.key = null;
    this.toolNotice = null;
    this.show(draft, false);
  }

  /** The week as the server last sent it (the host compares its revisions), or null. */
  @api
  get savedWeek() {
    return this.server || null;
  }

  /** While a version is being restored or saved, edits wait (Restore would paint over them). */
  refuseWhileRestoring() {
    if (!this.restoring) {
      return false;
    }
    this.say(
      `One moment: the ${this.t.sIn("Week")} is being saved or restored.`
    );
    return true;
  }

  /**
   * Puts keyboard focus on a cell of the grid on screen (its grid key; the first cell without one).
   * Asked before the grid is drawn (a week just shown), it waits until the grid is, unless focus
   * has gone somewhere by then.
   */
  @api
  focusCell(key) {
    const grid = this.template.querySelector('[data-id="edit-grid"]');
    if (grid) {
      this.focusCellWhenDrawn = null;
      grid.focusCell(key);
    } else {
      this.focusCellWhenDrawn = { key };
    }
  }

  /** A line on the quiet line, said by screen readers once (the host's own news). */
  @api
  setNotice(text) {
    this.notice = text;
    this.announce(text);
  }

  /** The quiet line is no longer true (the host's Lock or Unlock saved): it goes, and isn't said again. */
  @api
  clearNotice() {
    this.notice = null;
    this.unrepeated = null;
  }

  /**
   * The message row empties (word walk W4): the host has a new line of its own to show there, or
   * the screen was left. A tool's Undo line goes too; Undo itself stays in the toolbar.
   */
  @api
  clearMessages() {
    this.clearNotice();
    this.toolNotice = null;
  }

  // ---------- the week ----------

  get schedule() {
    return this.draft ? this.draft.schedule : null;
  }
  get hasNoDays() {
    return !!this.schedule && this.schedule.days.length === 0;
  }

  // ---------- getting it out: Excel and Print (PUB-6.6) ----------

  /** Excel and Print sit on the rail for a week (not a special schedule) on a screen that names itself. */
  get showsOut() {
    return !!this.draft && !!this.printName && !this.planName;
  }
  /** The week as printed: each day a special day replaces is its own schedule, as on screen. */
  get printView() {
    const draft = this.draft;
    if (this.printMemo.of !== draft) {
      this.printMemo = {
        of: draft,
        view: draft
          ? withSpecials({ ...draft.schedule, specials: draft.specials })
          : null
      };
    }
    return this.printMemo.view;
  }
  printMemo = {};
  get cannotGetOut() {
    return !this.schedule || this.hasNoDays || !!this.restoring;
  }
  handleOutStarting() {
    this.trying("out");
  }
  handleOutFailed(event) {
    this.reportError(event.detail.message, "out");
  }
  get outInPublish() {
    return !this.readOnly;
  }
  toldOut = null;
  /** Says to the host what its Publish menu offers under Print and Excel (null: nothing yet). */
  tellOut() {
    const out = this.template.querySelector('[data-id="out"]');
    const next = out ? { choices: out.choices, disabled: out.disabled } : null;
    const told = this.toldOut;
    if (
      next === told ||
      (next &&
        told &&
        next.choices === told.choices &&
        next.disabled === told.disabled)
    ) {
      return;
    }
    this.toldOut = next;
    this.dispatchEvent(new CustomEvent("outchange", { detail: next }));
  }
  /** Chosen in the host's Publish menu: { way: "excel" | "print", kind, key }. */
  @api
  takeOut({ way, ...choice }) {
    const out = this.template.querySelector('[data-id="out"]');
    return out ? out.take(way, choice) : undefined;
  }

  // ---------- checks ----------

  /** The week checked (c/engine checkWeek), worked out again only when the week or setup changes. */
  @api
  get checked() {
    const schedule = this.schedule;
    // Everything the checks read comes with the draft and is read again with the week (one
    // source): activities, places, the program's groups and divisions, where its fixed and
    // recurring activities are, the away blocks, and other programs at places and activities.
    // A host's own check also reads the locks (the server's, with the edits waiting made).
    const inputs = [
      schedule,
      this.draft,
      this.t,
      this.checkWith,
      this.lockBase,
      this._queue,
      this.electivePlaces,
      // The camp's short-week choice is the season's (WEEK-4.2).
      this.setup
    ];
    const memo = this.checkMemo;
    if (memo.inputs && memo.inputs.every((input, i) => input === inputs[i])) {
      return memo.result;
    }
    memo.inputs = inputs;
    memo.result = this.checkDays((schedule && schedule.days) || []);
    return memo.result;
  }

  /**
   * A week's days checked: the host's own check when it gives one (Generated, with its locks),
   * else checkWeek on the draft's setup. Used for the week shown, and for the week as it would be
   * with an activity put down somewhere (the drawer's "fits here").
   */
  checkDays(weekDays) {
    const named = this.namedDays(weekDays);
    if (this.checkWith) {
      // The host's engine leaves out the days a special day replaces itself.
      return this.checkWith(named, this.liveLocks);
    }
    // Manual Build's own check, shared with Shoresh's connector (manualChecks.js).
    return checkManualDays(this.draft, named, {
      t: this.t,
      setup: this.setup,
      electivePlaces: this.electivePlaces,
      replaced: this.replaced,
      dayName: (dateValue) => this.dayNameOf(dateValue)
    });
  }

  /**
   * DIV-1.4: the days as the checks and the Why list name their groups: two of one name with
   * their divisions, "Bunk 4 (Hilltop)", as the grid heads them. Only for words, never saved.
   */
  namedDays(weekDays) {
    return withDivisionNames({ days: weekDays }, this.setup).days;
  }

  /**
   * The week's measure (c/engine measureWeek): what the rail's counter and the drawer
   * show, from the same check, so they never disagree. Worked out again only with the check.
   */
  @api
  get measure() {
    const checked = this.checked;
    const activities = (this.draft && this.draft.activities) || null;
    const weekDays = (this.schedule && this.schedule.days) || [];
    const memo = this.measureMemo;
    if (
      memo.checked !== checked ||
      memo.activities !== activities ||
      memo.setupDots !== this.setupDots ||
      memo.days !== weekDays
    ) {
      memo.checked = checked;
      memo.activities = activities;
      memo.setupDots = this.setupDots;
      memo.days = weekDays;
      memo.result = weekMeasure({
        checked,
        draft: this.draft,
        weekDays: this.namedDays(weekDays),
        setupDots: this.setupDots,
        planName: this.planName
      });
    }
    return memo.result;
  }

  /** The counter's row: that activity, in Activity View (the editor's own drill-down). */
  @api
  showActivity(activityId) {
    if (!activityId || !this.draft) {
      return;
    }
    this.closeEditor();
    this.picked = null;
    this.pulseKeys = [];
    this.view = "activity";
    this.activityId = activityId;
  }

  /**
   * A line takes the director to its bunk's week (desktop: Group View of that group, the list
   * closed); an overlapping cell's line also puts keyboard focus on that cell. A line on a
   * special day goes to that day, where its own schedule shows (GEN-9.12).
   */
  @api
  showLine(line) {
    if (!line || !line.groupId) {
      return;
    }
    this.closeEditor();
    this.picked = null;
    this.pulseKeys = [];
    this.activityId = null;
    if (this.replaced.has(line.dateValue)) {
      this.view = "day";
      this.dayIndex = this.schedule.days.findIndex(
        (day) => day.dateValue === line.dateValue
      );
      this.locatedKey = null;
      this.focusAfterRender = null;
      this.focusPillAfterRender = { index: this.dayIndex };
      return;
    }
    this.view = "group";
    this.groupKey = line.groupId;
    const cellKey = this.cellKeyOf(line);
    this.locatedKey = cellKey;
    this.focusAfterRender = { cellKey };
  }

  /** In Group View, the grid cell holding a line's day and time block, if it names one. */
  cellKeyOf(line) {
    if (!line.dateValue || !this.schedule) {
      return null;
    }
    const d = this.schedule.days.findIndex(
      (day) => day.dateValue === line.dateValue
    );
    const day = this.schedule.days[d];
    const g = day ? day.groups.findIndex((grp) => grp.id === line.groupId) : -1;
    const b = day ? day.blocks.findIndex((blk) => blk.id === line.blockId) : -1;
    if (g < 0 || b < 0) {
      return null;
    }
    const first = placement(day, g, b).first;
    const grid = groupGrid(this.schedule, line.groupId, this.t);
    const found = grid.cells.find(
      (c) => c.slot && c.slot.day === d && c.slot.block === first
    );
    return found ? found.key : null;
  }
  get noDaysMessage() {
    return `${this.weekName} has no days ${this.programName} runs.`;
  }

  /** Daily, then the camp's Group and Activity words: rail items, the one shown raised (the rail's one selected look). */
  get viewButtons() {
    return [
      ["day", "Daily"],
      ["group", this.t.s("Group")],
      ["activity", this.t.s("Activity")]
    ].map(([key, label]) => ({
      key,
      label,
      className:
        key === this.view
          ? "scheduler-item view-button view-button_on scheduler-raised"
          : "scheduler-item view-button",
      pressed: String(key === this.view)
    }));
  }
  get isDaily() {
    return this.view === "day";
  }
  get isGroup() {
    return this.view === "group";
  }
  get isActivity() {
    return this.view === "activity";
  }
  /** The view shown: its button, or the views' drop-down on a narrow bar. */
  focusView() {
    const button = this.template.querySelector(`[data-view="${this.view}"]`);
    button.focus();
    if (this.template.activeElement !== button) {
      this.template.querySelector('[data-id="view-picker"]')?.focus();
    }
  }
  handleView(event) {
    this.showView(event.currentTarget.dataset.view);
  }
  handleViewPicked(event) {
    this.showView(event.detail.value);
  }
  showView(view) {
    this.view = view;
    this.closeEditor();
    this.pulseKeys = [];
    this.picked = null;
    this.letGoOfCells();
    if (this.view !== "activity") {
      this.activityId = null;
    }
  }
  get corner() {
    return this.t.s("TimeBlock");
  }

  /** The week's days on the rail: "Mon" to "Fri", no dates (decision 33); read out in full. */
  get dayPills() {
    return days(this.schedule).map((day) => {
      const named = this.specialOn(day.index);
      return {
        ...day,
        // A day a special day replaces carries its name: "Fri · Visiting Day".
        special: named && ` · ${named}`,
        // Said from what is seen, "Tue, Visiting Day", then the date (WCAG 2.5.3); the full day is its title.
        name: [day.short, named, day.sub].filter(Boolean).join(", "),
        pressed: String(day.index === this.dayIndex),
        title: [day.label, day.sub, named].filter(Boolean).join(", "),
        className: [
          "scheduler-item pill",
          day.index === this.dayIndex && "pill_on scheduler-raised",
          named && "pill_named"
        ]
          .filter(Boolean)
          .join(" ")
      };
    });
  }
  /** Daily, Group and Activity: a week's, not a special day's or event's own schedule. */
  get showViews() {
    return !this.planName;
  }
  /** What a day is called in lines and questions: its weekday, or the plan's name. */
  dayNameOf(dateValue) {
    return dayNameOf(dateValue, this.planName);
  }
  get showGroupPicker() {
    return this.isGroup;
  }
  get dayWord() {
    return "Day";
  }
  get groupWord() {
    return this.t.s("Group");
  }
  /**
   * A day that can't be read, in camp words. Why (the server's reason, about how the day is
   * stored) is no help to a director and isn't shown; nothing on the day is changed.
   */
  get dayProblem() {
    const day = this.schedule && this.schedule.days[this.dayIndex];
    return day && day.problem
      ? `${this.dayNameOf(day.dateValue)} can't be shown. Nothing on it was changed.`
      : null;
  }
  get dailyGridLabel() {
    if (this.planName) {
      return this.planName;
    }
    const day = this.dayPills.find((pill) => pill.index === this.dayIndex);
    return day ? day.label : null;
  }
  handleDay(event) {
    this.showDay(Number(event.currentTarget.dataset.index));
  }
  handleDayPicked(event) {
    this.showDay(Number(event.detail.value));
  }
  showDay(index) {
    this.dayIndex = index;
    this.closeEditor();
    this.pulseKeys = [];
    this.picked = null;
    this.letGoOfCells();
  }

  get groupOptions() {
    // DIV-1.4: two groups of one name shown with their divisions.
    return groups(this.schedule, divisionsOfGroups(this.setup)).map((grp) => ({
      value: grp.key,
      label: grp.note ? `${grp.name} ${grp.note}` : grp.name,
      name: grp.name
    }));
  }
  get groupGridLabel() {
    const grp = this.groupOptions.find((one) => one.value === this.groupKey);
    return grp ? grp.name : null;
  }
  handleGroup(event) {
    this.groupKey = event.detail.value;
    this.closeEditor();
    this.pulseKeys = [];
    this.picked = null;
    this.letGoOfCells();
  }

  /** The grid on screen (Daily or Group View), with away and saving slots marked. */
  get editGrid() {
    if (!this.schedule) {
      return null;
    }
    const grid = this.isDaily
      ? dailyGrid(
          this.schedule,
          this.dayIndex,
          this.t,
          divisionsOfGroups(this.setup)
        )
      : this.groupKey && groupGrid(this.schedule, this.groupKey, this.t);
    if (!grid) {
      return null;
    }
    const saving = new Set(this.queue.map((entry) => entry.slotKey));
    const locks = this.liveLocks;
    const cells = grid.cells.map((cell) => this.decorate(cell, saving, locks));
    return {
      ...grid,
      cells: this.isGroup ? this.withReplacedColumns(cells, grid) : cells
    };
  }

  // ---------- special days and events (ADR 0014 slice 4) ----------

  /** The week's special days ({ days }, WeekSpecials): also what Publish asks about (PUB-6.5). */
  @api
  get specials() {
    return specialsOf(this.draft);
  }

  /** The week's days a special day replaces, by date (worked out once per draft). */
  get replaced() {
    const specials = this.specials;
    if (this.replacedMemo.of !== specials) {
      this.replacedMemo = { of: specials, days: replacedDays(this.draft) };
    }
    return this.replacedMemo.days;
  }

  /** The special day's name on a day of the week (by index), or null. */
  specialOn(dayIndex, replaced = this.replaced) {
    const day = this.schedule && this.schedule.days[dayIndex];
    const special = day && replaced.get(day.dateValue);
    return special ? special.name : null;
  }

  /** The day a special day replaces, shown in Daily View (a week's, not a plan's), or null. */
  get replacedShown() {
    if (!this.isDaily || this.planName || !this.schedule) {
      return null;
    }
    const day = this.schedule.days[this.dayIndex];
    return (day && this.replaced.get(day.dateValue)) || null;
  }

  /** Its own schedule, as that day's grid (read-only). */
  get planShown() {
    return planGrid(
      this.replacedShown,
      this.t,
      divisionsOfGroups(this.setup),
      (this.schedule && this.schedule.days) || []
    );
  }

  /** Why its schedule isn't drawn: it can't be read, or it has no time blocks yet. */
  get planMissing() {
    const shown = this.replacedShown;
    if (!shown || this.planShown) {
      return null;
    }
    return shown.plan && shown.plan.problem
      ? `${shown.name}'s schedule can't be shown.`
      : `${shown.name} has no schedule yet.`;
  }

  /** The drawer's place on a replaced day: the special day, its notes, and the way to open it. */
  get specialLine() {
    const shown = this.replacedShown;
    if (!shown) {
      return null;
    }
    return {
      name: shown.name,
      kind: this.t.sFirst("SpecialDay"),
      notes: shown.notes || "",
      open: `Open ${shown.name}`,
      // The mock-up's "Take off Friday" (placed-day.png), when the host can: the day as its pill
      // calls it, so "Take off Day 4" in a season of numbered days.
      takeOff: this.takeOffWith ? `Take Off ${this.shownDayName}` : null
    };
  }

  /** The day shown, as its pill calls it ("Thursday", or "Day 4" in a numbered season). */
  get shownDayName() {
    return dayLabel(this.schedule.days[this.dayIndex].dateValue).label;
  }

  handleTakeOffSpecial() {
    return handleTakeOffSpecial(this);
  }

  /** The week's checks: not a special day's own schedule, nor a day one replaces (47.4). */
  get showChecks() {
    return !this.planName && !this.hasNoDays && !this.replacedShown;
  }
  /** A line to look at was chosen: the menu closes and the grid goes to its cell. */
  handleLocate(event) {
    this.closeMenu();
    if (event.detail.groupId) {
      this.showLine(event.detail);
    }
  }
  /** A short or over row: that activity, in Activity View. */
  handleShowActivity(event) {
    this.closeMenu();
    this.showActivity(event.detail.activityId);
  }
  closeMenu() {
    this.template.querySelector('[data-id="build-menu"]').close(true);
  }

  handleOpenSpecial() {
    const shown = this.replacedShown;
    if (shown) {
      this.dispatchEvent(
        new CustomEvent("openspecial", {
          detail: { itemId: shown.specialDayId }
        })
      );
    }
  }

  /**
   * Group View: a day a special day replaces is one cell down its column, named for it (its
   * schedule is the special day's, shown in Daily View).
   */
  withReplacedColumns(cells, grid) {
    const replaced = this.replaced;
    if (!replaced.size) {
      return cells;
    }
    const rows = Math.max(1, grid.rows.length);
    const out = cells.filter(
      (cell) =>
        !cell.slot || !replaced.has(this.schedule.days[cell.slot.day].dateValue)
    );
    this.schedule.days.forEach((day, d) => {
      const special = replaced.get(day.dateValue);
      if (special) {
        out.push({
          key: `${d}-special`,
          row: 0,
          column: d,
          length: rows,
          style: `grid-row: 1 / span ${rows}; grid-column: ${d + 2} / span 1;`,
          text: special.name,
          className: "cell cell_plan",
          title: `${special.name}: ${this.t.sFirst("SpecialDay")}`
        });
      }
    });
    return out;
  }

  /**
   * The week for Activity View: a day a special day replaces counts nothing. DIV-1.4: two bunks
   * of one name are named with their divisions, "Bunk 4 (Hilltop)", as the Schedules page does.
   */
  get activitySchedule() {
    const replaced = this.replaced;
    if (!replaced.size || !this.schedule) {
      return withDivisionNames(this.schedule, this.setup);
    }
    return withDivisionNames(
      {
        ...this.schedule,
        days: this.schedule.days.map((day) => {
          if (!replaced.has(day.dateValue)) {
            return day;
          }
          return {
            ...day,
            rows: day.rows.map((row) => row.replace(/[^,]/g, ""))
          };
        })
      },
      this.setup
    );
  }

  /**
   * The season's special events, to place ({ id, name, location }), from the season setup
   * (SeasonSetupController: special.specialEvents, in the Special events screen's order).
   */
  get events() {
    const setup = this.setup || {};
    const memo = this.eventsMemo;
    if (memo.of !== setup) {
      const places = new Map(
        (setup.locations || []).map((place) => [place.Id, place.Name])
      );
      memo.of = setup;
      memo.list = ((setup.special && setup.special.specialEvents) || []).map(
        (event) => ({
          id: event.Id,
          name: event.Name,
          location: places.get(event[FIELD.SpecialEvent.Location]) || null
        })
      );
    }
    return memo.list;
  }

  eventFor(item) {
    return this.events.find((e) => `S:${e.id}` === item) || null;
  }

  /** The drawer's Events section: the events, filtered as the activities are. */
  get eventTiles() {
    if (this.isShortOnly) {
      return [];
    }
    const typed = loose(this.filter);
    return this.events
      .filter((e) => !typed || loose(e.name).includes(typed))
      .map((e) => ({
        id: e.id,
        name: e.name,
        said: [e.name, this.t.sFirst("SpecialEvent"), e.location]
          .filter(Boolean)
          .join(", ")
      }));
  }

  get eventsHeading() {
    return !this.t.custom("SpecialEvent") ? "Events" : this.t.p("SpecialEvent");
  }

  /** The event held: picked up from its tile, or being dragged. */
  get heldEventId() {
    if (this.picked && this.picked.kind === "event") {
      return this.picked.id;
    }
    return this.dragging && this.dragging.kind === "event"
      ? this.dragging.id
      : null;
  }

  handlePickEvent(event) {
    const { id } = event.detail;
    if (this.heldEventId === id) {
      this.letGo();
      return;
    }
    const found = this.events.find((e) => e.id === id);
    // Cells already chosen together: the event goes over them at once (decision 47.2).
    const chosen =
      this.chosen && this.editGrid
        ? this.editGrid.cells.find((c) => c.slot && this.chosen.keys.has(c.key))
        : null;
    if (chosen) {
      placeEvent(this, id, chosen);
      return;
    }
    this.picked = { kind: "event", id };
    this.announce(`${found ? found.name : ""} picked up.`);
    this.goToWeek(event);
  }

  handleEventDragStart(event) {
    const { id } = event.detail;
    const found = this.events.find((e) => e.id === id);
    this.picked = null;
    this.dragging = { kind: "event", id, name: found ? found.name : "" };
  }

  // ---------- elective sets on the week (ADR 0018 slice E5) ----------

  /**
   * The season's elective sets, to place ({ id, name, count }), from the season setup
   * (SeasonSetupController: electives, ElectiveMenus): count is its confirmed, open offerings
   * (decision 53), what its cell shows ("Chugim (4)").
   */
  get electives() {
    const setup = this.setup || {};
    const memo = this.electivesMemo;
    if (memo.of !== setup || memo.draft !== this.draft) {
      const { sets, offerings } = electivesOf(setup);
      memo.of = setup;
      memo.draft = this.draft;
      memo.list = sets.map((set) => ({
        id: set.Id,
        name: set.Name,
        count: openCount(
          offerings.filter((o) => o[FIELD.Offering.ElectiveSet] === set.Id)
        )
      }));
      // Where each set takes place (its offerings' places), for "more groups than fit".
      memo.places = electivePlacesOf(setup, this.draft);
    }
    return memo.list;
  }

  /** Each elective set's places (readElectivePlaces), for the checks. */
  get electivePlaces() {
    return this.electives && this.electivesMemo.places;
  }

  /** The sets a cell can be given: a week's, or a special day's own schedule's (SPECIAL-1.3). */
  get offeredElectives() {
    return this.ownPlan && !this.takesElectives ? [] : this.electives;
  }

  electiveFor(item) {
    return this.electives.find((e) => `E:${e.id}` === item) || null;
  }

  /** "Chugim (4)": the set and how many of its offerings are confirmed and open; "Chugim" at 0 (CORE-6.13). */
  electiveLabel(set) {
    return set.count ? `${set.name} (${set.count})` : set.name;
  }

  /** "4 Chugim" for a set's tile, or nothing at 0 (CORE-6.13). */
  electiveCount(set) {
    if (!set.count) return "";
    const word =
      set.count === 1 ? this.t.sIn("Elective") : this.t.pIn("Elective");
    return `${set.count} ${word}`;
  }

  /**
   * The drawer's elective sets, first, before the activities (mock-up electives-r1 grid-a), and
   * only when the camp has any: filtered as the activities are.
   */
  get electiveTiles() {
    if (this.isShortOnly) {
      return [];
    }
    const typed = loose(this.filter);
    const word = this.t.sFirst("ElectiveSet");
    return this.electives
      .filter((e) => !typed || loose(e.name).includes(typed))
      .map((e) => ({
        id: e.id,
        name: e.name,
        words: this.electiveCount(e),
        said: [e.name, this.electiveCount(e), word].filter(Boolean).join(", ")
      }));
  }

  /** The elective set held: picked up from its tile, or being dragged. */
  get heldElectiveId() {
    if (this.picked && this.picked.kind === "elective") {
      return this.picked.id;
    }
    return this.dragging && this.dragging.kind === "elective"
      ? this.dragging.id
      : null;
  }

  handlePickElective(event) {
    const { id } = event.detail;
    if (this.heldElectiveId === id) {
      this.letGo();
      return;
    }
    const found = this.electives.find((e) => e.id === id);
    // Cells already chosen together: the set goes over them at once, as an event does.
    const chosen =
      this.chosen && this.editGrid
        ? this.editGrid.cells.find((c) => c.slot && this.chosen.keys.has(c.key))
        : null;
    if (chosen) {
      placeElective(this, id, chosen);
      return;
    }
    this.picked = { kind: "elective", id };
    this.announce(`${found ? found.name : ""} picked up.`);
    this.goToWeek(event);
  }

  handleElectiveDragStart(event) {
    const { id } = event.detail;
    const found = this.electives.find((e) => e.id === id);
    this.picked = null;
    this.dragging = { kind: "elective", id, name: found ? found.name : "" };
  }

  /**
   * Clears a cell (deleteStep); an event drawn as one across bunks (Daily View) is cleared from
   * all of them, as one Undo step (it was placed as one).
   */
  clearRange(cell) {
    const result = deleteStep(this.editCtx, cell.slot, {
      sideBySide: this.isDaily,
      name: cell.text
    });
    if (!result) {
      return;
    }
    if (result.refused) {
      this.refuse(result.refused);
      return;
    }
    this.commit(result.runs, result.label, cell.key);
  }

  /**
   * "Set it up" on the cell with focus: offered while it holds a special event or day noted from
   * a file ("not set up yet"), when the host can make it.
   */
  get setUpOffer() {
    if (this.readOnly) {
      return null;
    }
    // A day a special day replaces shows its own schedule: the week's hidden cells under it,
    // noted ones too, have nothing to offer (once set up, the day is replaced at once).
    if (
      !this.setUpWith ||
      !this.focusKey ||
      this.isActivity ||
      this.replacedShown
    ) {
      return null;
    }
    const cell = this.cellByKey(this.focusKey);
    if (!cell || !cell.slot || !cell.notSetUp) {
      return null;
    }
    const day = this.dayOf(cell.slot);
    const item = this.savedItem(
      placement(day, cell.slot.group, cell.slot.block).slot,
      day
    );
    if (!item || !SET_UP_HERE.has(item.kind)) {
      return null;
    }
    return {
      kind: item.kind,
      name: item.name,
      text: `${item.name} isn't set up yet`,
      label: `Set Up ${item.name} As ${this.setUpAs(item.kind)}`
    };
  }

  /** "an Event", "a Special Day", "an Elective Set": what Set it up makes, in the camp's words, as a button's name has them. */
  setUpAs(kind) {
    if (kind === "S") {
      return "an Event";
    }
    return article(this.t.s(kind === "E" ? "ElectiveSet" : "SpecialDay"));
  }

  /** A press on "Set it up" keeps focus on the cell, so the offer stays while it works. */
  handleKeepFocus(event) {
    event.preventDefault();
  }

  handleSetUp() {
    return handleSetUp(this);
  }

  /** Whether any time block of the placement a slot is part of is locked (locks.js isLockedAt). */
  isLockedSlot(slot, locks = this.liveLocks) {
    return isLockedAt(this.schedule.days, locks, slot);
  }

  decorate(cell, saving, locks) {
    let result = cell;
    if (cell.slot) {
      const here = placement(
        this.dayOf(cell.slot),
        cell.slot.group,
        cell.slot.block
      ).slot;
      result = {
        ...cell,
        ...(this.ownPlan && cell.setTime
          ? {
              setTime: false,
              className: "cell cell_activity",
              title: cell.text
            }
          : {}),
        readOnly: false,
        // Nothing from the checks on the grid (wiki engine care plan Q18): the Why list says it.
        movable: canMove(here)
      };
      if (cell.elective) {
        // "Chugim (4)": the set as setup has it now, and its confirmed, open offerings
        // (decision 53; mock-up electives-r1 grid-a).
        const set = this.electiveFor(cell.electiveKey);
        if (set) {
          result.text = this.electiveLabel(set);
          result.title = `${result.text}: ${this.t.sFirst("ElectiveSet")}`;
        }
      }
      if (cell.event) {
        // An event's place, under its name (mockup placed.html: "Carnival / Main field").
        const event = this.eventFor(cell.eventKey);
        result.where = event ? event.location : null;
        if (event) {
          result.title = [cell.title, event.location]
            .filter(Boolean)
            .join(", ");
        }
      }
      if (this.isLockedSlot(cell.slot, locks)) {
        result.locked = true;
        result.movable = false;
        if (cell.open && !this.isAwaySlot(cell.slot)) {
          // Kept empty on purpose (a Lock on an Open cell): not "Open", which is a cell to fill.
          result.text = "";
          result.className = "cell cell_locked-empty";
          result.title = "Locked empty";
          result.lockLabel = "Locked empty";
        }
      }
      if (this.picked && this.picked.key === cell.key) {
        result.className = `${result.className} cell_picked`;
        result.selected = true;
      } else if (this.chosen && this.chosen.keys.has(cell.key)) {
        result.className = `${result.className} cell_chosen`;
        result.selected = true;
      }
      if (this.locatedKey === cell.key) {
        result.className = `${result.className} cell_located`;
      }
      if (this.pulseKeys.includes(this.placementKeyOf(cell.slot))) {
        // Two names in turn, so a second change to the same cell pulses again.
        result.className = `${result.className} ${this.pulseFlip ? "cell_pulse2" : "cell_pulse"}`;
      }
    }
    if (cell.slot && cell.open && this.isAwaySlot(cell.slot)) {
      const grp = this.dayOf(cell.slot).groups[cell.slot.group];
      result = {
        ...result,
        text: "Not at camp",
        away: true,
        className: "cell cell_away",
        title: `${grp.name}: not at camp`
      };
    }
    if (cell.slot && saving.has(slotKey(cell.slot))) {
      result = { ...result, className: `${result.className} cell_saving` };
    }
    return result;
  }

  /** The check's key for the placement a slot is in: "date|groupId|firstBlockId". */
  placementKeyOf(slot) {
    const day = this.dayOf(slot);
    const first = placement(day, slot.group, slot.block).first;
    return `${day.dateValue}|${day.groups[slot.group].id}|${day.blocks[first].id}`;
  }

  get catalogue() {
    return (this.setup && this.setup.activities) || [];
  }
  locationName(activityId) {
    const activity = this.catalogue.find((a) => a.Id === activityId);
    const location =
      activity &&
      ((this.setup && this.setup.locations) || []).find(
        (l) => l.Id === activity[FIELD.Activity.Location]
      );
    return location ? location.Name : null;
  }
  get activityCards() {
    return activityCards(this.activitySchedule, this.catalogue, this.t).map(
      (card) => ({
        ...card,
        nameClass: card.gone ? "card-name card-name_gone" : "card-name",
        location: this.locationName(card.key)
      })
    );
  }
  get selectedActivity() {
    return this.activityCards.find((card) => card.key === this.activityId);
  }
  get activityGrid() {
    return activityGrid(this.activitySchedule, this.activityId);
  }
  get allActivitiesLabel() {
    return `← All ${this.t.p("Activity")}`;
  }
  handleActivity(event) {
    this.activityId = event.currentTarget.dataset.key;
  }
  handleAllActivities() {
    this.activityId = null;
  }

  // ---------- slots ----------

  dayOf(slot) {
    return this.schedule.days[slot.day];
  }

  isAwaySlot(slot) {
    return this.isAwayOn(this.schedule.days, slot.day, slot.group, slot.block);
  }

  awayIn(slot) {
    return (block) => this.isAwaySlot({ ...slot, block });
  }

  /** "Bunk 3 · Monday · Period 2" */
  slotName(slot, block = slot.block) {
    return slotName(this.editCtx, slot, block);
  }

  /** The grid's zone: it scrolls sideways under a grid; with no week yet it doesn't clip. */
  get belowClass() {
    return this.draft ? "below" : "below below_plain";
  }

  /** What the shared hand edits (handEdits.js) work with: this week and its words, as an AI's have them. */
  get editCtx() {
    return editContextOf({
      draft: this.draft,
      t: this.t,
      setup: this.setup,
      locks: this.liveLocks,
      planName: this.planName,
      replaced: this.replaced
    });
  }

  /**
   * A special day's or event's own schedule: what it started with (a fixed or recurring activity
   * brought in) is an ordinary cell of it, as on the desktop (ADR 0014 choice 15).
   */
  get ownPlan() {
    return Boolean(this.planName);
  }

  cellByKey(key) {
    const grid = this.editGrid;
    return grid ? grid.cells.find((cell) => cell.key === key) : null;
  }

  /** The day's saved item a slot's identity is, if the day has it. */
  savedItem(slot, day) {
    const item = owner(slot);
    return day.items.find((i) => identity(i) === item);
  }

  /** What a slot's identity is called: the day's saved name, else the activity's. */
  nameOf(slot, day) {
    return this.editCtx.nameOf(slot, day);
  }

  activityFor(item) {
    return ((this.draft && this.draft.activities) || []).find(
      (a) => `A:${a.id}` === item
    );
  }

  handleEditCell(event) {
    const cell = this.cellByKey(event.detail.key);
    if (!cell || !cell.slot) {
      return;
    }
    const { rect, typed = "" } = event.detail;
    if (this.picked && typed) {
      // Typing a name isn't putting down what is held.
      this.letGo();
    } else if (this.picked) {
      this.handleCellSpace(event);
      return;
    }
    if (cell.locked) {
      this.requestUnlock(cell);
      return;
    }
    this.editor = {
      key: cell.key,
      slot: cell.slot,
      top: rect.bottom + 4,
      left: rect.left,
      text: typed,
      highlight: 0
    };

    Promise.resolve().then(() => {
      const input = this.template.querySelector('[data-id="slot-input"]');
      if (input) {
        input.focus();
      }
    });
  }

  handleClearCell(event) {
    const cell = this.cellByKey(event.detail.key);
    if (!cell || !cell.slot) {
      return;
    }
    if (cell.locked) {
      this.refuseLocked(cell.slot);
      return;
    }
    this.clearRange(cell);
  }

  /** A locked cell was asked to change: the host is asked to unlock it, and focus stays on it. */
  requestUnlock(cell) {
    const grid = this.template.querySelector('[data-id="edit-grid"]');
    const now = Date.now();
    const last = this.lastUnlockAsk;
    this.lastUnlockAsk = { key: cell.key, at: now };
    if (last && last.key === cell.key && now - last.at < UNLOCK_ASK_MS) {
      // A double-click (click, click, double-click) or Enter after a click is one request.
      if (grid) {
        grid.focusCell(cell.key, { still: true });
      }
      return;
    }
    this.dispatchEvent(
      new CustomEvent("unlockrequest", {
        detail: { slot: cell.slot, key: this.placementKeyOf(cell.slot) }
      })
    );
    if (grid) {
      grid.focusCell(cell.key, { still: true });
    }
  }

  refuseLocked(slot) {
    this.refuse(lockedWords(this.editCtx, slot));
  }

  /** Said to the host: the cell keyboard focus reached (the grid's key, and where it is). */
  handleCellFocus(event) {
    // Focus moved on by itself (an arrow, a click): the cells chosen together are let go.
    if (!event.detail.extend) {
      this.chosen = null;
    }
    if (event.detail.key !== this.locatedKey) {
      this.locatedKey = null;
    }
    this.focusKey = event.detail.key;
    const cell = this.cellByKey(event.detail.key);
    this.dispatchEvent(
      new CustomEvent("cellfocus", {
        detail: {
          key: event.detail.key,
          slot: cell ? cell.slot : null,
          cell: cell && cell.slot ? this.placementKeyOf(cell.slot) : null
        }
      })
    );
  }

  // ---------- the slot editor (type a name) ----------

  get editorStyle() {
    return this.editor
      ? `top: ${this.editor.top}px; left: ${this.editor.left}px;`
      : "";
  }
  get editorLabel() {
    return this.editor ? this.slotName(this.editor.slot) : "";
  }

  /**
   * What can go in the slot: Open (when filled), the activities (those whose names hold what was
   * typed, else the closest: LOCK-4.11), and adding a new one, last.
   */
  get editorOptions() {
    if (!this.editor) {
      return [];
    }
    const { slot, text } = this.editor;
    const day = this.dayOf(slot);
    const grp = day.groups[slot.group];
    const typed = loose(text);
    const activities = (this.draft && this.draft.activities) || [];
    const named = activities.filter(
      (a) => !typed || loose(a.name).includes(typed)
    );
    // A name no activity has: the closest ones first, before adding it (LOCK-4.11).
    const matches =
      typed && !named.length ? closeActivities(text, activities) : named;
    const forGroup = matches.filter((a) => !a.notFor.includes(grp.id));
    const notForGroup = matches.filter((a) => a.notFor.includes(grp.id));
    const options = [];
    const here = placement(day, slot.group, slot.block);
    const filled = here.slot !== OPEN;
    if (filled && !typed) {
      options.push({ key: "open", kind: "open", label: "Open" });
    }
    // The season's elective sets first, as in the drawer (mock-up electives-r1 grid-a; desktop
    // CellInlineEditor offers them), each with its mark; a week's or a special day's, not an
    // event's own schedule.
    this.offeredElectives
      .filter((e) => !typed || loose(e.name).includes(typed))
      .forEach((e) =>
        options.push({
          key: `elective-${e.id}`,
          kind: "elective",
          label: this.electiveLabel(e),
          elective: e,
          setMark: true
        })
      );
    forGroup.forEach((a) =>
      options.push({ key: a.id, kind: "activity", label: a.name, activity: a })
    );
    notForGroup.forEach((a) =>
      options.push({
        key: a.id,
        kind: "activity",
        label: a.name,
        activity: a,
        tag: reasonFor(RULE.ELIGIBILITY, { groupName: grp.name })
      })
    );
    // The season's special events, after the activities (desktop: the typeahead lists them).
    this.events
      .filter((e) => !typed || loose(e.name).includes(typed))
      .forEach((e) =>
        options.push({
          key: `event-${e.id}`,
          kind: "event",
          label: e.name,
          event: e,
          flag: true
        })
      );
    const name = text.trim().replace(/\s+/g, " ");
    if (
      name &&
      !this.events.some((e) => loose(e.name) === typed) &&
      !this.offeredElectives.some((e) => loose(e.name) === typed) &&
      !((this.draft && this.draft.activities) || []).some(
        (a) => loose(a.name) === typed
      )
    ) {
      options.push({
        key: "add",
        kind: "add",
        // Plurals here: "to activities". An article before a camp word goes through article() (word walk W1).
        label: `Add "${name}" to ${this.t.pIn("Activity")}`,
        name
      });
    }
    return this.marked(options);
  }

  /** The options with ids for the listbox and the one highlighted. */
  marked(options) {
    const highlight = Math.min(this.editor.highlight, options.length - 1);
    return options.map((option, i) => ({
      ...option,
      id: `slot-option-${i}`,
      selected: String(i === highlight),
      highlighted: i === highlight,
      className: i === highlight ? "option option_on" : "option"
    }));
  }
  get activeOptionId() {
    const option = this.editorOptions.find((o) => o.selected === "true");
    return option ? option.id : null;
  }
  get editorExpanded() {
    return String(this.editorOptions.length > 0);
  }

  handleEditorInput(event) {
    this.editor = { ...this.editor, text: event.target.value, highlight: 0 };
  }

  handleEditorKeyDown(event) {
    const count = this.editorOptions.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      this.editor = {
        ...this.editor,
        highlight: Math.max(
          0,
          Math.min(count - 1, this.editor.highlight + step)
        )
      };
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = this.editorOptions.find((o) => o.selected === "true");
      if (option) {
        pick(this, option);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.closeEditor(true);
    }
  }

  handleOptionMouseDown(event) {
    // Keeps focus in the input until the click picks.
    event.preventDefault();
  }

  handleOptionClick(event) {
    const option = this.editorOptions.find(
      (o) => o.id === event.currentTarget.dataset.option
    );
    if (option) {
      pick(this, option);
    }
  }

  handleEditorFocusOut(event) {
    const editor = this.template.querySelector('[data-id="slot-editor"]');
    if (editor && event.relatedTarget && editor.contains(event.relatedTarget)) {
      return;
    }
    this.closeEditor();
  }

  /** Scrolling moves the slot box with its slot, or closes it when the slot is out of sight. */
  followEditor() {
    if (!this.editor) {
      return;
    }
    const grid = this.template.querySelector('[data-id="edit-grid"]');
    const rect = grid ? grid.cellRect(this.editor.key) : null;
    if (!rect) {
      this.closeEditor();
      return;
    }
    this.editor = { ...this.editor, top: rect.bottom + 4, left: rect.left };
  }

  closeEditor(refocus = false) {
    const key = this.editor && this.editor.key;
    this.editor = null;
    if (refocus && key) {
      const grid = this.template.querySelector('[data-id="edit-grid"]');
      if (grid) {
        grid.focusCell(key, { still: true });
      }
    }
  }

  /** After an Undo that added an activity is saved (./addedActivities). */
  undoAdded(entry) {
    return undoAdded(this, entry);
  }

  /**
   * An activity is being taken off or added again for an Undo or Redo, or an Undo that will take
   * one off is still saving: Undo and Redo wait, so no step names an activity that is going.
   */
  get addedBusy() {
    return (
      this.addedPending ||
      this.queue.some(
        (waiting) =>
          waiting.kind === "undo" && !!waiting.added && !waiting.added.removed
      )
    );
  }

  // ---------- saving ----------

  /**
   * Makes an edit on screen at once and queues it for the server. slot: the day, group, and time
   * block; key: the grid cell to put focus back on; next: what the slot should hold.
   */
  change(slot, key, next, length, added = null) {
    const result = placeStep(this.editCtx, slot, next, length);
    if (!result) {
      return;
    }
    if (result.refused) {
      this.refuse(result.refused);
      return;
    }
    this.commit(result.runs, result.label, key, null, added);
  }

  /** Runs as the server takes them, each noted with its whole row after it (for the locks it brings). */
  toServerRuns(runs, week = this.schedule.days) {
    return serverRunsOf(runs, week);
  }

  /** The Why list's rows about a cell (Open, clashes, placements), from the measure now. */
  whyRowsNow() {
    const m = this.measure;
    return [...(m.open || []), ...m.look].filter((row) => row.dateValue);
  }

  /**
   * One short line on what an edit did to the Why list, for screen readers: the first row it
   * brought or changed, in the list's words ("Bunk 1 · Monday · Period 2: Over its limit of 1
   * Bunk at once"), or else the first it took away whose placement is still there ("Bunk 1 ·
   * Monday · Period 2: fine now"), with how many more. Null when no row changed. An Open row gone
   * because its cell was filled, or a row gone with its placement, isn't news: the edit's own
   * line says that.
   */
  whyNews(before, after, checked) {
    const keyOf = (row) =>
      `${row.kind}|${row.dateValue}|${row.groupId}|${row.blockId}`;
    const was = new Map(before.map((row) => [keyOf(row), row]));
    const now = new Map(after.map((row) => [keyOf(row), row]));
    const brought = after.filter((row) => {
      const old = was.get(keyOf(row));
      return !old || old.text !== row.text;
    });
    const still = new Set(checked.placements.map((p) => p.key));
    const gone = before.filter(
      (row) =>
        !now.has(keyOf(row)) &&
        row.kind !== "open" &&
        still.has(`${row.dateValue}|${row.groupId}|${row.blockId}`)
    );
    let line = null;
    let more = 0;
    if (brought.length) {
      line = brought[0].text;
      more = brought.length - 1;
    } else if (gone.length) {
      const text = gone[0].text;
      line = `${text.slice(0, text.indexOf(": "))}: fine now`;
      more = gone.length - 1;
    }
    return line && more ? `${line}, and ${more} more` : line;
  }

  itemFor(item) {
    if (isSetTime(item)) {
      // A fixed or recurring activity moved by hand onto another day: as a day of the week has it.
      for (const day of this.schedule.days) {
        const found = (day.items || []).find((i) => identity(i) === item);
        if (found) {
          return { kind: found.kind, id: found.id, name: found.name };
        }
      }
      // One put back by Clear where it was typed over everywhere: setup's name for it.
      const cell = ((this.draft && this.draft.setUpCells) || []).find(
        (c) => c.slot === item
      );
      if (cell) {
        return { kind: item[0], id: item.slice(2), name: cell.name };
      }
    }
    if (item.startsWith("S:")) {
      const event = this.eventFor(item);
      return { kind: "S", id: item.slice(2), name: event ? event.name : "" };
    }
    if (item.startsWith("E:")) {
      const set = this.electiveFor(item);
      return { kind: "E", id: item.slice(2), name: set ? set.name : "" };
    }
    const activity = this.activityFor(item);
    return {
      kind: "A",
      id: item.slice(2),
      name: activity ? activity.name : ""
    };
  }

  // ---------- undo and redo ----------

  get canUndo() {
    return !!this.undoWhat && !this.addedBusy;
  }
  /** What Undo would take back: this visit's last step, else the host's (not over a save under way). */
  get undoWhat() {
    return (
      (this.historyVersion >= 0 && this.history.undoLabel) ||
      (this.busy ? null : this.undoBefore)
    );
  }
  get cannotUndo() {
    return !this.canUndo;
  }
  get cannotRedo() {
    return !(
      this.historyVersion >= 0 &&
      this.history.canRedo &&
      !this.addedBusy
    );
  }
  get undoTitle() {
    return this.canUndo ? `Undo: ${this.undoWhat}` : "Undo";
  }
  get redoTitle() {
    return this.cannotRedo ? "Redo" : `Redo: ${this.history.redoLabel}`;
  }

  // ---------- the Edit menu ----------

  /** The keys Undo and Redo answer to (undoShortcut), shown as on this computer. */
  get onMac() {
    return onMac();
  }
  get undoHint() {
    return keysOf("undo").hint;
  }
  get redoHint() {
    return keysOf("redo").hint;
  }
  get undoKeys() {
    return keysOf("undo").shortcuts;
  }
  get redoKeys() {
    return keysOf("redo").shortcuts;
  }
  get copyHint() {
    return this.onMac ? "⌘C" : "Ctrl+C";
  }
  get pasteHint() {
    return this.onMac ? "⌘V" : "Ctrl+V";
  }
  get copyKeys() {
    return "Control+C Meta+C";
  }
  get pasteKeys() {
    return "Control+V Meta+V";
  }

  /** Edit's rows after Undo, Redo, Copy and Paste: the host's, set off by a line. */
  get editRows() {
    return this.rowsOf(this.editItems || [], true);
  }
  /**
   * Build's rows after what there is to look at: the host's (Rebuild and the rest), with Rainy Day…
   * last of its first group.
   */
  get buildRows() {
    if (!this.editable) {
      return [];
    }
    const items = [...(this.buildItems || [])];
    const rainy = rainyItem(this);
    if (rainy) {
      const end = items.findIndex((item) => item.divider);
      items.splice(end < 0 ? items.length : end, 0, rainy);
    }
    return this.rowsOf(items, !!this.lookWords || !!this.movement);
  }
  /** A menu's items as rows: one with children opens them under it, one step in. */
  rowsOf(items, setOff) {
    const rows =
      setOff && items.length ? [{ key: "divider-top", divider: true }] : [];
    items.forEach((item, i) => {
      if (item.divider) {
        rows.push({ key: `divider-${i}`, divider: true });
        return;
      }
      const children = item.children || null;
      if (children) {
        const open = this.openGroup === item.value && !item.disabled;
        rows.push({
          key: item.value,
          group: true,
          value: item.value,
          label: item.label,
          dataId: item.dataId,
          disabled: !!item.disabled || children.length === 0,
          expanded: String(open),
          chevronClass: open
            ? "scheduler-chevron chevron_open"
            : "scheduler-chevron"
        });
        if (open) {
          children.forEach((child) =>
            rows.push({
              key: `${item.value}|${child.value}`,
              value: child.value,
              label: child.label,
              dataId: child.dataId,
              disabled: !!child.disabled,
              className: "scheduler-pop-row scheduler-pop-row_inner"
            })
          );
        }
        return;
      }
      rows.push({
        key: item.value,
        radio: item.checked !== undefined,
        checked: String(!!item.checked),
        value: item.value,
        label: item.label,
        dataId: item.dataId,
        disabled: !!item.disabled,
        className: "scheduler-pop-row"
      });
    });
    return rows;
  }

  /** A row with rows under it (Copy day to…, a group's Movement): they open, or close again. */
  handleGroupRow(event) {
    const value = event.currentTarget.dataset.group;
    this.openGroup = this.openGroup === value ? null : value;
  }

  /** Build or Edit closed: a row's open rows close with it. */
  handleMenuToggle(event) {
    if (!event.detail.open) {
      this.openGroup = null;
    }
  }

  /** One of the host's rows was chosen: the host does it (a rainy day the editor does). */
  handleMenuSelect(event) {
    this.openGroup = null;
    const value = String(event.detail.value);
    if (value.startsWith("movement|")) {
      this.showMovementDay(value);
      return;
    }
    if (value.startsWith("rainy:")) {
      runRainyDay(this, value.slice("rainy:".length));
      return;
    }
    this.dispatchEvent(
      new CustomEvent("editselect", { detail: { value: event.detail.value } })
    );
  }

  /** Focus on the Edit menu's word (after a host's Edit row, when focus has nowhere better). */
  @api
  focusEditMenu() {
    this.menu("edit")?.focus();
  }
  /** Focus on Build's word (after a Rebuild and the rest). */
  @api
  focusBuildMenu() {
    this.menu("build")?.focus();
  }

  handleUndo() {
    if (!this.canUndo || this.refuseWhileRestoring()) {
      return;
    }
    if (!this.history.canUndo) {
      this.dispatchEvent(new CustomEvent("undobefore"));
      return;
    }
    const { step, runs } = this.history.undo();
    this.historyVersion += 1;
    this.send(
      runs,
      `Undone: ${step.label}`,
      null,
      step.id,
      null,
      "undo",
      step.label
    );
  }

  handleRedo() {
    if (this.cannotRedo || this.refuseWhileRestoring()) {
      return;
    }
    const { step, runs } = this.history.redo();
    this.historyVersion += 1;
    if (step.added && step.added.removed) {
      redoAdded(this, step, step.added);
      return;
    }
    this.send(
      runs,
      `Redone: ${step.label}`,
      null,
      step.id,
      null,
      "redo",
      step.label
    );
  }

  /**
   * Ctrl or Cmd with Z undoes, with Shift (or Ctrl+Y) redoes (desktop useUndoRedo.js); typing
   * boxes keep their own, so it never acts while the key comes from one.
   */
  handleKeyDown(event) {
    if (this.readOnly) {
      return;
    }
    // Every element the key passed through that this editor can see; never while the typing box
    // or the "keep theirs or use yours" question is open. In Salesforce the path stops at another
    // component's edge, so the activity list's Filter and the Versions name boxes keep their
    // Ctrl+Z themselves (they don't pass it on).
    const path = event.composedPath ? event.composedPath() : [event.target];
    if (path.some(takesTyping)) {
      return;
    }
    const inGrid = path.some(
      (node) => node && node.dataset && node.dataset.id === "edit-grid"
    );
    if (inGrid && clipboardShortcut(this, event)) {
      return;
    }
    // Escape on a tile picked with the mouse: the grid hears its own.
    if (this.picked && event.key === "Escape" && !event.defaultPrevented) {
      this.letGo();
      return;
    }
    this.undoShortcut(event);
  }

  /**
   * The same keys pressed with nothing focused (a click on the page's background or a drag
   * leaves focus there), while this editor is on screen: a screen visited earlier stays in the
   * page, hidden. Anything focused elsewhere on the page keeps its own keys.
   */
  handlePageKeyDown(event) {
    if (this.readOnly) {
      return;
    }
    const root = this.template.querySelector('[data-id="manual-build"]');
    if (
      event.defaultPrevented ||
      !nothingFocused(event) ||
      !root ||
      root.getClientRects().length === 0
    ) {
      return;
    }
    // Copy only takes cells chosen together here: with nothing chosen, Ctrl+C is the page's.
    const key = String(event.key).toLowerCase();
    if ((key === "c" && !this.chosen) || clipboardShortcut(this, event)) {
      return;
    }
    if (this.picked && event.key === "Escape") {
      this.letGo();
      return;
    }
    this.undoShortcut(event);
  }

  undoShortcut(event) {
    if (this.editor || this.conflict) {
      return;
    }
    if (isUndoKey(event, "undo")) {
      event.preventDefault();
      this.handleUndo();
    } else if (isUndoKey(event, "redo")) {
      event.preventDefault();
      this.handleRedo();
    }
  }

  /**
   * The line after a tool, while Undo would still take that step back, and not while a
   * "keep theirs or use yours" question about it is open (it may not happen as it says).
   */
  get toolNoticeText() {
    // Read so the line follows Undo and Redo (History itself isn't watched).
    const version = this.historyVersion;
    const notice = this.toolNotice;
    return version >= 0 &&
      notice &&
      !this.conflict &&
      this.history.lastId === notice.stepId
      ? notice.text
      : null;
  }

  get toolUndoLabel() {
    return this.toolNotice ? `Undo ${this.toolNotice.label}` : "Undo";
  }

  handleToolUndo() {
    this.handleUndo();
    this.focusUndoAfterRender = true;
  }

  isAwayAt(day, group, block) {
    return this.isAwaySlot({ day, group, block });
  }

  /** A tool's words for what stayed or was left out, from its result (tools.js toolRuns). */
  toolWords(tool, result) {
    return toolWords(this.editCtx, tool, result);
  }

  /** Whether a group isn't at camp in a block of a day (indexes) of some week. */
  isAwayOn(week, d, g, b) {
    return isAwayIn(this.draft, week, d, g, b);
  }

  /** "Cleared Monday", "Copied Monday to Tuesday": a tool's words for Undo and the line. */
  toolLabel(tool) {
    return toolLabel(tool);
  }

  /**
   * The placements a tool left out because they are locked, in the words of the other lists:
   * "1 stayed: Swim · Bunk 1 · Monday (locked)." for a clear (what stays in the cell), "1 left
   * out: Swim · Bunk 1 · Tuesday: locked." for a copy (what was being copied there). Null when
   * none.
   */
  lockedText(tool, week, cells) {
    return lockedText(this.editCtx, tool, week, cells);
  }

  /** Clear day and Clear week, asked first (./toolFlows). */
  @api
  runClear(asked) {
    runClear(this, asked);
  }

  handleClearAnswer(event) {
    return handleClearAnswer(this, event);
  }

  /** A tool's change made as one Undo step, with its line (./toolFlows). */
  @api
  runTool(asked, options) {
    runTool(this, asked, options);
  }

  /** A day or week tool worked out again on the saved week (./toolFlows, with Rainy day…). */
  replanTool(entry) {
    replanTool(this, entry);
  }

  // ---------- copy and paste (Greg decision 45) ----------

  /** The cells chosen together and the cell with focus are let go (another day, bunk or view). */
  letGoOfCells() {
    this.chosen = null;
    this.focusKey = null;
    // Another view, day or bunk: the same key would ring another cell.
    this.locatedKey = null;
  }

  handleCellSelect(event) {
    handleCellSelect(this, event);
  }

  /**
   * Whether there is a cell for Copy or Paste to start from, without working out the grid again
   * (the Edit menu asks on every render).
   */
  get hasCellToUse() {
    return (
      !!this.schedule &&
      !this.isActivity &&
      !!((this.chosen && this.chosen.keys.size) || this.focusKey)
    );
  }
  get cannotCopy() {
    return !this.hasCellToUse;
  }
  get cannotPaste() {
    return !this.clipboard || !this.hasCellToUse;
  }

  handleCopyClick() {
    handleCopy(this);
  }

  handlePasteClick() {
    if (!pasteOnlyShows(this, { next: "Paste again." })) {
      handlePaste(this);
    }
  }

  // ---------- the drawer ----------

  /** The drawer under the grid, in Daily and Group View with a grid to place on. */
  get showPalette() {
    return (
      this.editable &&
      !this.isActivity &&
      !!this.editGrid &&
      !this.planName &&
      !this.replacedShown
    );
  }

  /**
   * What the drawer counts: the week's measure (the counter's) in Daily View; in Group View the
   * bunk shown, measured the same way on its own (measureWeek counts the bunks the days name).
   */
  get drawerMeasure() {
    if (!this.isGroup) {
      return this.measure;
    }
    const checked = this.checked;
    const memo = this.bunkMeasureMemo;
    if (memo.checked !== checked || memo.key !== this.groupKey) {
      memo.checked = checked;
      memo.key = this.groupKey;
      const bunkDays = ((this.schedule && this.schedule.days) || []).map(
        (day) => ({
          ...day,
          groups: (day.groups || []).filter((grp) => grp.id === this.groupKey)
        })
      );
      memo.result = measureWeek(
        checked,
        withPriority(
          this.draft && this.draft.activities,
          this.draft && this.draft.activityRecords
        ),
        bunkDays
      );
    }
    return memo.result;
  }
  get tiles() {
    return drawerTiles(
      this.drawerMeasure,
      (this.draft && this.draft.activities) || [],
      this.filter,
      this.isShortOnly,
      this.tileOrder
    );
  }
  /**
   * The tiles' places, worked out when a week, day, view or bunk is opened and kept while things are
   * placed on it, so the next tile is where it was (LOCK-4.17).
   */
  get tileOrder() {
    const memo = this.tileOrderMemo;
    const key = `${this.view}|${this.dayIndex}|${this.groupKey}`;
    if (memo.key !== key && this.draft) {
      memo.key = key;
      memo.ids = drawerTiles(
        this.drawerMeasure,
        this.draft.activities || [],
        ""
      ).map((tile) => tile.id);
    }
    return memo.ids;
  }
  get shortActivities() {
    return shortCount(
      this.drawerMeasure,
      (this.draft && this.draft.activities) || []
    );
  }
  /** Filter's "Short of Goal", while any activity is. */
  get isShortOnly() {
    return this.shortOnly && this.shortActivities > 0;
  }
  /** The last one was placed: the choice is off, and doesn't come back by itself. */
  endShortOnly() {
    if (this.shortOnly && this.drawerMeasure && !this.shortActivities) {
      this.shortOnly = false;
    }
  }
  get drawerColumns() {
    const grid = this.editGrid;
    return grid ? grid.columns.length : 0;
  }
  /** Grid and drawer are as wide as each other, so each tile stays under its column. */
  get sheetStyle() {
    return this.showPalette
      ? `min-width: calc(${gridMinWidth(this.drawerColumns)} + 2 * var(--scheduler-space-pad) + 6px);`
      : null;
  }
  get paletteHeading() {
    return this.t.p("Activity");
  }
  get pickedActivityId() {
    return this.picked && this.picked.kind === "activity"
      ? this.picked.id
      : null;
  }

  /** The activity held: picked up (a click, Enter or Space on its tile) or being dragged. */
  get heldActivityId() {
    if (this.pickedActivityId) {
      return this.pickedActivityId;
    }
    return this.dragging && this.dragging.kind === "activity"
      ? this.dragging.id
      : null;
  }

  /**
   * What the grid outlines for the drawer (wiki decision 38): a held activity's cells and the
   * Open cells it fits; a tile under the pointer, only its cells.
   */
  get gridHeld() {
    const held = this.heldActivityId;
    if (held) {
      return { activityKey: `A:${held}`, fits: this.fitsFor(held) };
    }
    return this.hoverActivityId
      ? { activityKey: `A:${this.hoverActivityId}`, fits: [] }
      : null;
  }

  /**
   * The Open cells on screen where an activity fits: it can go there for its whole length (no
   * group away, nothing locked or filled in the way), and putting it there gives the week no new
   * needs-a-look mark, by the same check that draws them. Worked out once per held activity and
   * week shown.
   */
  fitsFor(id) {
    const checked = this.checked;
    const grid = this.editGrid;
    const key = `${id}|${this.view}|${this.dayIndex}|${this.groupKey}`;
    const memo = this.fitsMemo;
    if (memo.key === key && memo.checked === checked) {
      return memo.result;
    }
    const fits = [];
    const week = this.schedule.days;
    const before = new Set(checked.flags.keys());
    const length = this.activityLength(id);
    ((grid && grid.cells) || []).forEach((cell) => {
      if (
        !cell.slot ||
        !cell.open ||
        cell.away ||
        cell.locked ||
        cell.readOnly
      ) {
        return;
      }
      const slot = cell.slot;
      const day = this.dayOf(slot);
      const run = editRun(
        day,
        slot.group,
        slot.block,
        `A:${id}`,
        length,
        this.awayIn(slot),
        (block) => this.isLockedSlot({ ...slot, block }),
        this.ownPlan
      );
      if (!run || run.after.filter((x) => x !== OPEN).length < length) {
        return;
      }
      const changed = applyRun(day, slot.group, run, (item) =>
        this.itemFor(item)
      );
      const after = this.checkDays(
        week.map((d, i) => (i === slot.day ? changed : d))
      );
      if ([...after.flags.keys()].every((k) => before.has(k))) {
        fits.push(cell.key);
      }
    });
    memo.key = key;
    memo.checked = checked;
    memo.result = fits;
    return fits;
  }

  /** A tile under the pointer or with keyboard focus: its activity's cells are outlined. */
  handleTileHover(event) {
    this.hoverActivityId = (event.detail && event.detail.id) || null;
  }

  handleFilter(event) {
    this.filter = event.detail.value;
    // What is typed takes the place of "Short of Goal".
    this.shortOnly = false;
  }
  /** Chosen, every short activity shows: what was typed goes. */
  handleShortOnly(event) {
    this.shortOnly = event.detail.on;
    if (this.shortOnly) {
      this.filter = "";
    }
  }

  /** Enter, Space, or a click on a list activity picks it up; then a slot puts it down. */
  handlePickActivity(event) {
    const { id } = event.detail;
    if (this.pickedActivityId === id) {
      this.letGo();
      return;
    }
    this.picked = { kind: "activity", id };
    this.announce(`${this.activityName(id)} picked up.`);
    this.goToWeek(event);
  }

  /**
   * Picked from the keyboard, the keys go on to the week, to put it down. Picked by the mouse or a
   * finger, they stay on the tile: on a cell out of sight, the next key would change it unseen.
   */
  goToWeek(event) {
    const grid = this.template.querySelector('[data-id="edit-grid"]');
    if (grid && !event.detail.byPointer) {
      grid.focusCell();
    }
  }

  handleActivityDragStart(event) {
    const { id } = event.detail;
    this.picked = null;
    this.dragging = { kind: "activity", id, name: this.activityName(id) };
  }

  /** A drag that ended anywhere (dropped, or cancelled with Escape) is over. */
  handleDragEnd() {
    this.dragging = null;
  }

  /**
   * What is being dragged, if the drop carries it: something else dropped here (text from
   * another window, say) is not taken for an earlier, cancelled drag. The drag carries the
   * name shown, never a record Id.
   */
  draggedFor(data) {
    const dragged = this.dragging;
    this.dragging = null;
    if (!dragged || (data && data !== dragged.name)) {
      return null;
    }
    return dragged;
  }

  /** A placement dragged back onto the list is taken out of the week. */
  handleRemoveDrop(event) {
    const dragged = this.draggedFor(event.detail && event.detail.data);
    if (dragged && dragged.kind === "cell") {
      this.removeAt(dragged.slot);
    }
  }

  activityName(id) {
    const activity = this.activityFor(`A:${id}`);
    return activity ? activity.name : "";
  }

  activityLength(id) {
    const activity = this.activityFor(`A:${id}`);
    return activity ? activity.length : 1;
  }

  // ---------- dragging, picking up, putting down ----------

  handleCellDragStart(event) {
    this.picked = null;
    const cell = this.cellByKey(event.detail.key);
    if (cell && cell.movable) {
      this.dragging = {
        kind: "cell",
        slot: cell.slot,
        key: cell.key,
        name: cell.text
      };
      return;
    }
    this.dragging = null;
  }

  handleCellDrop(event) {
    const dragged = this.draggedFor(event.detail.data);
    this.putDown(dragged, this.cellByKey(event.detail.key), event.detail.at);
  }

  /** Space: puts down what is picked up, or picks up the placement in the slot. */
  handleCellSpace(event) {
    const cell = this.cellByKey(event.detail.key);
    if (!cell) {
      return;
    }
    if (this.picked) {
      const picked = this.picked;
      this.picked = null;
      this.putDown(picked, cell);
      return;
    }
    if (!cell.movable) {
      if (cell.locked) {
        this.refuseLocked(cell.slot);
      }
      return;
    }
    this.picked = { kind: "cell", slot: cell.slot, key: cell.key };
    this.announce(
      `${this.placedName(cell.slot)} picked up from ${this.slotName(cell.slot)}.`
    );
  }

  handleCellClick(event) {
    if (this.picked) {
      this.handleCellSpace(event);
      return;
    }
    this.chosen = null;
    const cell = this.cellByKey(event.detail.key);
    if (cell && cell.locked) {
      this.requestUnlock(cell);
    }
  }

  /**
   * A click on a placement's bottom handle picks up its end (a way that needs no dragging,
   * WCAG 2.5.7); a click on another cell of the same bunk and day then makes it end there.
   */
  handleHandleClick(event) {
    // With something picked up, a click anywhere on a cell puts it down there.
    if (this.picked) {
      this.handleCellSpace(event);
      return;
    }
    const cell = this.cellByKey(event.detail.key);
    if (!cell || !cell.movable) {
      if (cell && cell.locked) {
        this.refuseLocked(cell.slot);
      }
      return;
    }
    this.picked = { kind: "resize", slot: cell.slot, key: cell.key };
    this.announce(`${cell.text}: choose where it ends.`);
  }

  handleCellKey(event) {
    if (this.onlyShows(event.detail)) {
      event.preventDefault();
    }
  }

  /**
   * A key is about to change a cell: it is brought wholly into view. True when none of it could be
   * seen (someone scrolled away), so this press only shows it, held down or not, and the next one
   * changes it (LOCK-4.15). next: what is said to do then; a letter needs nothing more.
   */
  onlyShows({ key, repeat, typed = false, next = "Press again." }) {
    if (!repeat || !this.onlyShowed) {
      const grid = this.template.querySelector('[data-id="edit-grid"]');
      const zone = this.template.querySelector(".below");
      const cell = this.cellByKey(key);
      this.onlyShowed =
        !!grid &&
        !!zone &&
        !!cell &&
        grid.bring(key, zone.getBoundingClientRect());
      if (this.onlyShowed) {
        // "Bunk 1 · Monday · Period 2: Swim. Press again."
        const { slot, title, text } = cell;
        const name = title || text;
        const said = slot ? `${this.slotName(slot)}: ${name}` : name;
        this.announce(typed ? said : `${said}. ${next}`);
      }
    }
    return this.onlyShowed;
  }

  handleCellEscape() {
    if (this.picked) {
      this.letGo();
    } else if (this.chosen) {
      this.chosen = null;
    }
  }

  letGo() {
    this.picked = null;
    this.announce("Put back.");
  }

  /** Shift with Up or Down: one block shorter or longer. */
  handleCellResize(event) {
    const cell = this.cellByKey(event.detail.key);
    if (!cell || !cell.movable) {
      if (cell && cell.locked) {
        this.refuseLocked(cell.slot);
      }
      return;
    }
    const at = placement(
      this.dayOf(cell.slot),
      cell.slot.group,
      cell.slot.block
    );
    this.resizeTo(
      cell.slot,
      cell.key,
      at.first + at.length - 1 + event.detail.delta
    );
  }

  /**
   * The bottom handle stretched with the pointer and let go (the grid showed the length live):
   * it now runs that many blocks. One that went above its start, or was stopped by a slot before
   * it grew at all, says why on the quiet line instead of changing nothing in silence.
   */
  handleCellStretch(event) {
    const { key, length, stopped } = event.detail;
    const cell = this.cellByKey(key);
    if (!cell || !cell.movable || !cell.slot) {
      return;
    }
    const at = placement(
      this.dayOf(cell.slot),
      cell.slot.group,
      cell.slot.block
    );
    if (length < 1) {
      // "Swim can't end before it starts."
      this.resizeTo(cell.slot, key, at.first - 1);
    } else if (length !== at.length) {
      this.resizeTo(cell.slot, key, at.first + length - 1);
    } else if (stopped) {
      // The next block can't take it: the refusal says why ("Swim doesn't fit there.").
      this.resizeTo(cell.slot, key, at.first + at.length);
    }
  }

  /** What was dragged or picked up, put down on a cell. */
  putDown(what, cell, at = 0) {
    if (!what || !cell || !cell.slot) {
      return;
    }
    if (what.kind === "event") {
      placeEvent(this, what.id, cell);
      return;
    }
    if (what.kind === "elective") {
      placeElective(this, what.id, cell);
      return;
    }
    if (what.kind === "activity") {
      this.change(
        cell.slot,
        cell.key,
        `A:${what.id}`,
        this.activityLength(what.id)
      );
    } else if (what.kind === "cell") {
      this.moveTo(what.slot, cell);
    } else if (
      what.kind === "resize" &&
      (what.slot.day !== cell.slot.day || what.slot.group !== cell.slot.group)
    ) {
      // A length ends in the placement's own bunk and day.
      this.say(
        `${this.placedName(what.slot)} can only change length within ${this.dayGroupName(what.slot)}.`
      );
    } else if (what.kind === "resize") {
      // How far down a multi-block cell the handle landed picks the block within it.
      const length = cell.length || 1;
      const block =
        cell.slot.block + Math.min(length - 1, Math.floor(at * length));
      this.resizeTo(what.slot, what.key, block);
    }
  }

  moveTo(from, cell) {
    const step = moveStep(this.editCtx, from, cell.slot);
    if (!step) {
      // Put down where it already is.
      this.announce("Put back.");
      return;
    }
    if (step.refused) {
      this.refuse(step.refused);
      return;
    }
    this.commit(step.runs, step.label, cell.key);
  }

  removeAt(slot) {
    const step = takeOutStep(this.editCtx, slot);
    if (step && step.refused) {
      this.refuse(step.refused);
    } else if (step) {
      this.commit(step.runs, step.label, null);
    }
  }

  /** The name of what is placed in a slot. */
  placedName(slot) {
    const day = this.dayOf(slot);
    return this.nameOf(placement(day, slot.group, slot.block).slot, day);
  }

  /** "Bunk 1 · Monday" */
  dayGroupName(slot) {
    const day = this.dayOf(slot);
    return `${this.editCtx.groupNameOf(day.groups[slot.group])} · ${this.dayNameOf(day.dateValue)}`;
  }

  resizeTo(slot, key, lastBlock) {
    const result = resizeStep(this.editCtx, slot, lastBlock);
    if (!result) {
      return;
    }
    if (result.refused) {
      this.refuse(result.refused);
      return;
    }
    this.commit(result.runs, result.label, key);
  }

  refuse(text) {
    this.say(text);
  }

  // ---------- someone else changed it ----------

  /** The grid cell a run starts in, in the view on screen, or null. */
  keyForRun(run) {
    const wanted = this.slotKeyOf(null, run);
    const grid = this.editGrid;
    const cell =
      wanted && grid
        ? grid.cells.find((c) => c.slot && slotKey(c.slot) === wanted)
        : null;
    return cell ? cell.key : null;
  }

  focusAfterQuestion(entry, run) {
    const key = entry.key || (run ? this.keyForRun(run) : null);
    const grid = this.template.querySelector('[data-id="edit-grid"]');
    if (grid && key) {
      grid.focusCell(key);
    }
  }

  /** Escape keeps theirs; Tab stays on the dialog's two buttons. */
  handleConflictKeyDown(event) {
    if (event.key === "Escape") {
      this.handleKeepTheirs();
    } else if (event.key === "Tab") {
      event.preventDefault();
      const keep = this.template.querySelector('[data-id="keep-theirs"]');
      const use = this.template.querySelector('[data-id="use-yours"]');
      (this.template.activeElement === keep ? use : keep).focus();
    }
  }

  renderedCallback() {
    this.writeAnnouncement();
    this.fitBar();
    this.tellOut();
    this.endShortOnly();
    if (!this.template.querySelector('[data-id="bar-tiles"]')) {
      // The bar has gone (Activity View, a day a special day replaces): opened again, it is sorted.
      this.tileOrderMemo.key = null;
    }
    // A list whose counter went to zero is closed, so it doesn't open again by itself later.
    if (this.focusUndoAfterRender) {
      // The line's Undo is gone with the line: focus goes to the Edit menu, where Undo and Redo
      // are.
      this.focusUndoAfterRender = false;
      this.focusEditMenu();
    }
    if (this.focusEditMenuAfterRender) {
      this.focusEditMenuAfterRender = false;
      this.focusEditMenu();
    }
    if (this.focusToolUndoAfterRender) {
      this.focusToolUndoAfterRender = false;
      const toolUndo = this.template.querySelector('[data-id="tool-undo"]');
      if (toolUndo) {
        toolUndo.focus();
      }
    }
    if (this.focusAfterRender) {
      const { cellKey } = this.focusAfterRender;
      this.focusAfterRender = null;
      const grid = this.template.querySelector('[data-id="edit-grid"]');
      if (grid) {
        grid.focusCell(cellKey);
      }
    }
    if (this.focusAfterSetUp) {
      const { key } = this.focusAfterSetUp;
      this.focusAfterSetUp = null;
      const open = this.template.querySelector('[data-id="open-special"]');
      const grid = this.template.querySelector('[data-id="edit-grid"]');
      if (open) {
        open.focus();
      } else if (grid) {
        grid.focusCell(key);
      }
    }
    if (this.focusPillAfterRender) {
      const { index } = this.focusPillAfterRender;
      this.focusPillAfterRender = null;
      const pill = this.template.querySelector(
        `[data-id="day-pills"] button[data-index="${index}"]`
      );
      if (pill) {
        pill.focus();
      }
    }
    if (this.focusCellWhenDrawn) {
      const grid = this.template.querySelector('[data-id="edit-grid"]');
      if (grid) {
        const { key } = this.focusCellWhenDrawn;
        this.focusCellWhenDrawn = null;
        const page = document.activeElement;
        if (!page || page === document.body) {
          grid.focusCell(key);
        }
      }
    }
    if (this.conflict && !this.conflictFocused) {
      const button = this.template.querySelector('[data-id="keep-theirs"]');
      if (button) {
        button.focus();
        this.conflictFocused = true;
      }
    } else if (!this.conflict) {
      this.conflictFocused = false;
    }
  }

  // ---------- helpers ----------

  /**
   * Why something couldn't be done, on the quiet line until the director's next change, and said
   * by screen readers: now, and again with the next save, whose words would talk over it.
   */
  @api
  say(text) {
    if (this.leaving) {
      // The quiet line goes with the schedule: told where it can still be read.
      this.reportError(text);
      return;
    }
    this.sayOnce(text);
    this.unrepeated = text;
  }

  /** A short note on the quiet line, said by screen readers once. */
  sayOnce(text) {
    this.notice = text;
    this.unrepeated = null;
    this.announce(text);
  }

  /** Said by screen readers; the same words twice in a row are still said again. */
  @api
  announce(text) {
    const line = this.template.querySelector('[data-id="announce"]');
    if (line) {
      line.textContent = "";
    }
    this.announcement = text;
    // Of two said at once, only the last is written, once.
    Promise.resolve().then(() => this.writeAnnouncement());
  }

  /** The live region's words, written only when they change. It is there while a week is. */
  writeAnnouncement() {
    const line = this.template.querySelector('[data-id="announce"]');
    if (line && line.textContent !== this.announcement) {
      line.textContent = this.announcement;
    }
  }
}
