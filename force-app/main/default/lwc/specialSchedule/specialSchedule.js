import { LightningElement, api } from "lwc";
import openPlan from "@salesforce/apex/SpecialScheduleController.openPlan";
import saveCells from "@salesforce/apex/SpecialScheduleController.saveCells";
import changeFrame from "@salesforce/apex/SpecialScheduleController.changeFrame";
import addActivity from "@salesforce/apex/SpecialScheduleController.addActivity";
import importPlan from "@salesforce/apex/SpecialScheduleController.importPlan";
import { STILL_SAVING } from "c/savingNow";
import { doneButUnshown, failed, saveFailed } from "c/errors";
import { mayHaveMade, sendSave } from "c/saveSender";
import { savedRuns } from "c/buildWeek";
import { article } from "c/terms";
import { downloadWorkbook, fileNameOf, loadSheetJs } from "c/download";
import { offeringNames } from "c/electiveDetails";
import { scheduleSheets } from "c/scheduleExport";
import { shortClock } from "c/scheduleViews";
import {
  FILE_TYPES,
  isReadable,
  readImportFile,
  refusedFile
} from "c/importEngine";
import { readRow } from "c/savedRow";
import { pagesOf, planFromPage } from "./fromFile";

// For focusAfter: the editor's Edit menu, which Import is in.
const EDIT_MENU = "edit menu";

// A special schedule has no checks of its own (desktop: special days have no engine): no dots.
const NO_CHECKS = Object.freeze({ flags: new Map(), placements: [] });

function notImported(fileName) {
  return `${fileName} wasn't imported: its schedule was left first.`;
}

function listed(names) {
  return names.join(", ");
}

/**
 * Whether a day holds something the director put there. What a special day started with (a
 * fixed or recurring activity brought in) is not that: an import replaces it, as the desktop's
 * seed never stops an import (its ADR 2026-08-22-event-schedule-import §6; SpecialScheduleImport).
 */
function hasTyped(day) {
  return (day.rows || []).some((row) =>
    readRow(row, day.items).some(
      (cell) =>
        cell &&
        !cell.carriesOn &&
        cell.item.kind !== "F" &&
        cell.item.kind !== "R"
    )
  );
}

/** How many cells of a day hold something, in a time block (blockIndex) or a row (groupIndex). */
function filledIn(day, { blockIndex = null, groupIndex = null }) {
  let count = 0;
  (day.rows || []).forEach((row, g) => {
    if (groupIndex !== null && g !== groupIndex) {
      return;
    }
    readRow(row, day.items).forEach((cell, b) => {
      if (cell && (blockIndex === null || b === blockIndex)) {
        count += 1;
      }
    });
  });
  return count;
}

/**
 * The schedule inside a special day or special event (ADR 0014 choices 14 to 17; decision 47.5;
 * design-research special-r1 special-day.html), opened from its details' "Open schedule": a
 * special day's groups across, an event's stations across, its own time blocks down, filled by
 * typing in a cell as on Manual Build. The grid is c-week-editor with planName (one day,
 * no views or drawer): Undo, Redo, Copy and Paste, "keep theirs or use yours", and the padlock
 * on a fixed or recurring activity brought in work as on every schedule. This screen adds the
 * rail's way back and name, Saved, Import and Download, the time blocks and stations under the
 * grid, Clear schedule in Edit, and the item's notes.
 *
 * Fires: close { itemId } (back to Special events), changed (something was saved: the list's
 * counts are read again), leftproblem { message } (work on it failed once it was being left).
 */
export default class SpecialSchedule extends LightningElement {
  @api terms;
  @api setup;
  /**
   * An archived season (WEEK-1.10): the schedule is looked at and downloaded; nothing imported,
   * placed, added or changed.
   */
  @api readOnly = false;

  // The one asked for, and the one on screen (or being read): they differ only while work on the
  // one on screen is still on its way (openWanted, CORE-6.40).
  _itemId;
  openId;
  waiting = false;
  loadTicket = 0;
  // A save failed while this one was being left: read again if it is asked back.
  rereadMissed = false;
  // SpecialScheduleController.openPlan's PlanView, kept up to date with each save.
  view = null;
  // The editor's draft (its activities include any added from a cell), as it last said.
  editorDraft = null;
  loading = true;
  error = null;
  // What an import did, line by line.
  /** The short part of what a file's import said, for the bar's message place. */
  importHeadline = "";
  /** The rest, whole, for under the grid. */
  importLines = [];
  /** How many things the import left out, counted as the lines under the grid list them. */
  importLeftOut = 0;
  // Saving a change to the frame (time blocks, stations, Clear) or importing.
  busy = false;
  editorBusy = false;
  // Work in the editor is on its way or asked about (its held).
  editorHeld = false;
  // The form open under the grid: { kind: "block" | "station", targetId, name, start, end }.
  form = null;
  blocksOpen = false;
  stationsOpen = false;
  // A question before something that empties cells or replaces the frame:
  // { action, targetId, heading, lines, label, said, back }, and an import's pending file.
  ask = null;
  announcement = "";
  focusHeadingNext = false;
  // Each opening of the time block or station form: a save closes only the one it was sent from.
  formOpenings = 0;
  focusAfter = null;
  // The editor's own tools (Clear day, Copy day to…) are a week's: this screen has Clear schedule.
  toolsOff = false;

  /** The files the picker offers: the ones this import reads (INGEST-1.5). */
  get fileTypes() {
    return FILE_TYPES.list.join(",");
  }

  /**
   * The special day or event shown; setting it opens it, once what was made on the one before has
   * been answered.
   */
  @api
  get itemId() {
    return this._itemId;
  }
  set itemId(value) {
    this._itemId = value;
    this.openWanted();
  }

  /**
   * Opens the schedule asked for, now or when work on this one ends (called again then): an edit
   * is never answered over another schedule, and what fails is said naming the one it was made on.
   */
  openWanted() {
    if (!this._itemId) {
      return;
    }
    const settled = !this.busy && !this.editorHeld;
    if (this._itemId === this.openId) {
      if (this.waiting) {
        // Asked back to the one it never left.
        this.waiting = false;
        this.editor.stay();
      }
      if (this.rereadMissed && settled) {
        this.rereadMissed = false;
        this.load(false, false, true);
      }
      return;
    }
    if (settled) {
      this.closeAsk();
      this.waiting = false;
      this.rereadMissed = false;
      this.openId = this._itemId;
      this.load(true);
    } else if (!this.waiting) {
      this.waiting = true;
      this.closeAsk();
      this.announce("Opening…");
      // Closes what is being typed and any question; it may be let go at once, and opened above.
      this.editor.leave();
    }
  }

  /** What was being saved here is answered: the schedule asked for meanwhile opens. */
  letGo() {
    this.busy = false;
    if (this.isConnected) {
      this.openWanted();
    }
  }

  /** A question about this schedule goes with it; a file it kept waiting is said. */
  closeAsk() {
    const { ask } = this;
    this.ask = null;
    if (ask && ask.action === "import") {
      this.sayLeft(notImported(ask.pending.fileName));
    }
  }

  /** Something here went wrong: on the bar, or as left while this one is (or is off the page). */
  sayWrong(text) {
    if (this.waiting || !this.isConnected) {
      this.sayLeft(text);
    } else {
      this.error = text;
    }
  }

  passOnLeftProblem(event) {
    this.dispatchEvent(
      new CustomEvent("leftproblem", { detail: event.detail })
    );
  }

  /** As the editor says its own (c/weekEditor leftproblem): the page keeps each until closed. */
  sayLeft(text) {
    this.dispatchEvent(
      new CustomEvent("leftproblem", {
        detail: { message: this.name ? `In ${this.name}: ${text}` : text }
      })
    );
  }

  /** "Opening…" while another is waited for or read; else what a file's import said. */
  get barLine() {
    if (this.waiting || (this.loading && !this.view)) {
      return "Opening…";
    }
    return this.importHeadline ? this.importNote : "";
  }

  get t() {
    return this.terms;
  }

  get editor() {
    return this.template.querySelector('[data-id="week-editor"]');
  }

  renderedCallback() {
    if (this.focusHeadingNext) {
      const heading = this.template.querySelector("[data-heading]");
      if (heading) {
        this.focusHeadingNext = false;
        heading.focus();
      }
    }
    if (this.focusAfter) {
      // One selector, or a list tried in order (the first one on screen and enabled gets focus).
      const target = []
        .concat(this.focusAfter)
        .reduce(
          (found, selector) =>
            found ||
            (selector === EDIT_MENU
              ? this.editor
              : this.template.querySelector(selector)),
          null
        );
      // A button still held (the save that closed its form is finishing) is waited for: it is
      // tried again on the next render, once it can take the cursor.
      if (target && !target.disabled) {
        this.focusAfter = null;
        if (target === this.editor) {
          target.focusEditMenu();
        } else {
          target.focus();
        }
      }
    }
  }

  // ---------- reading ----------

  /**
   * Reads the open schedule; only the latest read is shown, its answer or its failure.
   * afterSave: read again after a save that was done, so a read that fails says so (CORE-6.25).
   * keepError: read again because a save failed, and what it said stays.
   */
  async load(fresh, afterSave = false, keepError = false) {
    this.loadTicket += 1;
    const ticket = this.loadTicket;
    this.loading = true;
    if (!keepError) {
      this.error = null;
    }
    if (fresh) {
      this.takeOff();
      this.announce("Opening…");
    }
    try {
      const view = await openPlan({ itemId: this.openId });
      if (ticket !== this.loadTicket) {
        return false;
      }
      this.view = view;
      this.editorDraft = null;
      this.showInEditor(true);
      if (fresh) {
        this.focusHeadingNext = true;
      }
      return true;
    } catch (e) {
      if (ticket === this.loadTicket && !(keepError && this.error)) {
        this.error = afterSave
          ? doneButUnshown(e)
          : failed("This schedule couldn't be opened.", e);
      }
    } finally {
      if (ticket === this.loadTicket) {
        this.loading = false;
      }
    }
    return false;
  }

  /**
   * Another schedule is being read: the one before and all that was open on it comes off now, and
   * stays off if the read fails, so nothing is done to the wrong one. The cursor goes to the
   * heading.
   */
  takeOff() {
    this.view = null;
    this.editorDraft = null;
    if (this.editor) {
      this.editor.clear();
    }
    this.form = null;
    this.blocksOpen = false;
    this.stationsOpen = false;
    this.importHeadline = "";
    this.importLines = [];
    this.importLeftOut = 0;
    this.focusAfter = null;
    this.focusHeadingNext = true;
    const mark = this.template.querySelector('[data-id="saved"]');
    if (mark) {
      mark.clear();
    }
  }

  /** Something newer than a read on its way was made here: that read is not shown over it. */
  forgetReads() {
    this.loadTicket += 1;
    this.loading = false;
  }

  /** The day the screen shows now: the editor's (with edits on their way), else the server's. */
  get day() {
    const draft = this.editorDraft;
    const schedule =
      (draft && draft.schedule) || (this.view && this.view.schedule);
    return schedule && schedule.days.length ? schedule.days[0] : null;
  }

  get activities() {
    return (
      (this.editorDraft && this.editorDraft.activities) ||
      (this.view && this.view.activities) ||
      []
    );
  }

  /** Something to fill: a time block and a column. */
  get canFill() {
    const day = this.view && this.view.schedule.days[0];
    return (
      !!day && !day.problem && day.blocks.length > 0 && day.groups.length > 0
    );
  }

  /** The editor's draft for the plan, or null when there is nothing to fill yet. */
  draftOf() {
    return this.canFill
      ? { schedule: this.view.schedule, activities: this.activities }
      : null;
  }

  /** Hands the plan to the editor. fresh: Undo starts over (a new visit, or a frame change). */
  showInEditor(fresh) {
    const editor = this.editor;
    if (!editor) {
      // Drawn after this render: shown from renderedCallback's next pass.
      Promise.resolve().then(() => this.editor && this.showInEditor(fresh));
      return;
    }
    const draft = this.draftOf();
    if (fresh || !editor.savedWeek) {
      editor.clear();
      editor.show(draft, true);
    } else {
      editor.restored(draft);
    }
  }

  // ---------- what the screen says ----------

  get name() {
    return (this.view && this.view.name) || "";
  }
  get isEvent() {
    return !!this.view && this.view.kind === "SpecialEvent";
  }

  /** A special day's cells take the season's elective sets (SPECIAL-1.3); an event's don't. */
  get takesElectives() {
    return !!this.view && !this.isEvent;
  }
  get notes() {
    return (this.view && this.view.notes) || "";
  }
  get hasNotes() {
    return !!this.notes;
  }
  get backLabel() {
    return this.t ? this.t.p("SpecialEvent") : "Special Events";
  }
  get problem() {
    const day = this.view && this.view.schedule.days[0];
    return day && day.problem
      ? `${this.name} can't be shown: ${day.problem}. Nothing on it was changed.`
      : null;
  }
  /** What a day saved with a group twice had no room for, until it is saved again. */
  get notPlaced() {
    const lines = (this.view && this.view.schedule.notPlaced) || [];
    return lines.length ? lines.map((text, key) => ({ key, text })) : null;
  }
  get hasEntries() {
    const day = this.day;
    return !!day && filledIn(day, {}) > 0;
  }
  /** Something the director put there: an import is refused then. */
  get hasTypedEntries() {
    const day = this.day;
    return !!day && hasTyped(day);
  }
  get blockWord() {
    return this.t ? this.t.s("TimeBlock") : "Time Block";
  }
  get blocksWord() {
    return this.t ? this.t.p("TimeBlock") : "Time Blocks";
  }
  get addBlockLabel() {
    return `+ ${this.blockWord}`;
  }
  /**
   * What the grid still lacks, as state where the grid goes: "No periods or stations yet" (word
   * walk W4: an empty state that names, never instructs; + Period and Import are beside it).
   */
  get emptyMessage() {
    if (!this.view || this.canFill || this.problem) {
      return null;
    }
    const day = this.view.schedule.days[0];
    const lacks = [];
    if (!day.blocks.length) {
      lacks.push(this.t.pIn("TimeBlock"));
    }
    if (!day.groups.length) {
      lacks.push(this.t.pIn("Station"));
    }
    return `No ${lacks.join(" or ")} yet`;
  }
  get editable() {
    return !this.readOnly;
  }
  get controlsDisabled() {
    return this.busy || this.editorBusy || !this.view || !!this.problem;
  }
  /**
   * Import and Clear stay open on a plan that can't be read: each asks first, saying so, and
   * replaces it only on the director's yes (SPECIAL-6.4).
   */
  get importDisabled() {
    return this.busy || this.editorBusy || !this.view;
  }
  /** Why the plan can't be read, or null. */
  get unreadable() {
    const day = this.view && this.view.schedule.days[0];
    return day && day.problem ? day.problem : null;
  }

  announce(text) {
    this.announcement = "";
    Promise.resolve().then(() => {
      this.announcement = text;
    });
  }

  markSaved() {
    const mark = this.template.querySelector('[data-id="saved"]');
    if (mark) {
      mark.saved();
    }
  }

  // ---------- the editor ----------

  noChecks = () => NO_CHECKS;

  /**
   * The editor saves through here, with a refusal turned into an answer, as on the build screens
   * (c/buildWeek savedRuns).
   */
  saveRuns = (edits) =>
    savedRuns(async () => {
      const itemId = this.openId;
      const result = await saveCells({ itemId, edits });
      if (itemId === this.openId && this.view) {
        this.view = {
          ...this.view,
          schedule: result.schedule,
          revision: Number(result.revision),
          hasEntries: hasTyped(result.schedule.days[0])
        };
      }
      return result;
    });

  /** "Add <name>" from a cell: the season's activity of that name, or a new one. */
  addActivityWith = ({ name }) => addActivity({ itemId: this.openId, name });

  handleEditorState(event) {
    this.editorDraft = event.detail.draft;
    this.editorBusy = !!event.detail.busy;
    this.editorHeld = !!event.detail.held;
    if (this.isConnected) {
      this.openWanted();
    }
  }

  handleSaved() {
    this.markSaved();
    this.dispatchEvent(new CustomEvent("changed"));
  }

  handleEditorError(event) {
    const { message, was } = event.detail;
    if (!was || was === this.error) {
      this.error = message;
    }
  }

  /** A save failed: the plan is read again (unless another is about to open). */
  handleEditorReload() {
    if (this.waiting) {
      this.rereadMissed = true;
    } else if (this.isConnected) {
      this.load(false, false, true);
    }
  }

  get editItems() {
    return [
      {
        value: "clear",
        label: "Clear Schedule",
        dataId: "clear-schedule",
        disabled: this.controlsDisabled || !this.hasEntries
      },
      {
        value: "import",
        label: "Import",
        dataId: "import",
        disabled: this.importDisabled
      }
    ];
  }

  handleEditSelect(event) {
    if (event.detail.value === "import") {
      this.handleImport();
    } else if (event.detail.value === "clear") {
      this.ask = {
        action: "clear",
        heading: `Clear ${this.name}?`,
        lines: [
          `Every cell is emptied, ${this.t.pIn("FixedActivity")} too. Its ${this.t.pIn("TimeBlock")} stay.`,
          "This can't be undone."
        ],
        label: "Clear",
        said: `${this.name} cleared`,
        back: '[data-id="add-block"]'
      };
    }
  }

  /**
   * Clear beside a schedule that can't be read (the grid can't be shown, so its Edit menu isn't
   * either): asks first, saying so, and clears only on yes (SPECIAL-6.4).
   */
  handleClearUnreadable() {
    this.ask = {
      action: "clear",
      unreadableSeen: this.unreadable,
      heading: `Clear ${this.name}?`,
      lines: [
        `Its schedule can't be read: ${this.unreadable}.`,
        "Clearing removes it and starts it over empty.",
        "This can't be undone."
      ],
      label: "Clear",
      said: `${this.name} cleared`,
      // Back to Clear schedule when it is still there (a no); after a yes, to Import.
      back: ['[data-id="clear-unreadable"]', EDIT_MENU]
    };
  }

  // ---------- the rail ----------

  handleBack() {
    this.dispatchEvent(
      new CustomEvent("close", { detail: { itemId: this._itemId } })
    );
  }

  async handleDownload() {
    const day = this.day;
    if (!day || day.problem) {
      return;
    }
    // Tried again: what stopped it last time goes (any other error stays).
    if (this.downloadError && this.error === this.downloadError) {
      this.error = null;
    }
    this.downloadError = null;
    // Named as it was when asked, whichever is open when it ends.
    const { name } = this;
    try {
      const [sheet] = scheduleSheets(
        { days: [day] },
        [],
        this.t,
        offeringNames(this.setup)
      );
      await downloadWorkbook(this, [{ ...sheet, name }], fileNameOf(name));
    } catch (e) {
      this.downloadError = failed(`${name} wasn't downloaded.`, e);
      this.error = this.downloadError;
    }
  }

  handleImport() {
    if (this.hasTypedEntries) {
      // Desktop: an import never fills over what was typed; what the day started with it replaces.
      this.error = `${this.name} already has entries. Clear it first if you want to replace it with an import, or add to it by hand.`;
      return;
    }
    const input = this.template.querySelector('[data-id="import-file"]');
    if (input) {
      input.click();
    }
  }

  async handleFile(event) {
    const input = event.target;
    const file = input.files && input.files[0];
    input.value = "";
    if (!file) {
      return;
    }
    this.error = null;
    this.importHeadline = "";
    this.importLines = [];
    this.importLeftOut = 0;
    if (!isReadable(file.name)) {
      this.error = `${file.name} wasn't imported: Shoresh reads Excel (.xlsx, .xls) and comma-separated (.csv) files.`;
      return;
    }
    this.busy = true;
    // CORE-6.25: a file that couldn't be read never reached Salesforce.
    let sent = false;
    try {
      const { pages, unclear, skipped } = pagesOf(await this.readFile(file));
      if (this.waiting) {
        // Left while the file was read: any question about it could not be answered.
        this.sayWrong(notImported(file.name));
        return;
      }
      // Desktop eventGridPopulate.js: a file whose times side can't be told is not guessed at.
      const noSide = `Couldn't tell which side of ${file.name} is the schedule's times. Check that the file has a clear time column or time row, and try again.`;
      if (unclear) {
        this.sayWrong(noSide);
        return;
      }
      if (!pages.length) {
        this.sayWrong(
          `No schedule could be read out of ${file.name}. Check it has times down the side or across the top.`
        );
        return;
      }
      const { imported, noTimes, places } = planFromPage(pages[0]);
      if (!imported.blocks.length) {
        this.sayWrong(noSide);
        return;
      }
      sent = true;
      await this.sendImport(
        {
          fileName: file.name,
          imported,
          noTimes,
          places,
          skipped,
          pageCount: pages.length,
          revision: this.view.revision
        },
        false
      );
    } catch (e) {
      this.sayWrong(
        refusedFile(e) ||
          saveFailed(`${file.name} wasn't imported.`, e, { sent })
      );
    } finally {
      this.letGo();
    }
  }

  /**
   * Saves a file read into a plan. Time blocks or stations the director changed are not replaced
   * unasked: the server answers asks (nothing saved) with what the file changes, and the question
   * goes to the director; yes sends it again with replaceEdited.
   */
  async sendImport(pending, replaceEdited, unreadableSeen = null) {
    let outcome = null;
    const notDone = `${pending.fileName} wasn't imported.`;
    await this.sendPlanSave(
      () =>
        importPlan({
          itemId: this.openId,
          revision: pending.revision,
          imported: {
            ...pending.imported,
            replaceEdited,
            ...(unreadableSeen ? { unreadableSeen } : {})
          }
        }),
      {
        saved: (answer) => {
          outcome = answer;
        },
        notDone: (error) => refusedFile(error) || saveFailed(notDone, error),
        notDoneWords: notDone,
        onceShown: {
          say: () => this.announce(`${pending.fileName} imported`),
          focus: () => {
            this.focusAfter = EDIT_MENU;
          }
        },
        cantTellWords: (error) => saveFailed(notDone, error)
      }
    );
    if (!outcome) {
      return;
    }
    const left = this.waiting || !this.isConnected;
    if (left && (outcome.unreadable || outcome.asks)) {
      this.sayWrong(notImported(pending.fileName));
      return;
    }
    if (outcome.unreadable) {
      // SPECIAL-6.4: the plan there can't be read; the file replaces it only on a yes.
      this.ask = {
        action: "import",
        unreadableSeen: outcome.unreadable,
        pending,
        heading: `Replace ${this.name}'s schedule?`,
        lines: [
          `It can't be read: ${outcome.unreadable}.`,
          "Importing replaces it with the file's.",
          "This can't be undone."
        ],
        label: "Import",
        back: ['[data-id="import-unreadable"]', EDIT_MENU]
      };
      return;
    }
    if (outcome.asks) {
      this.ask = {
        action: "import",
        pending,
        heading: `Replace ${this.frameWords} in ${this.name}?`,
        lines: [...this.frameSaid(outcome.frame, ""), "This can't be undone."],
        label: "Import",
        back: EDIT_MENU
      };
      return;
    }
    if (left) {
      this.importedWhileLeft(pending, outcome);
      return;
    }
    // Read again, so activities the import added join the ones to type in.
    await this.load(false, true);
    const { lines: said, leftOut } = this.importSaid(
      pending.fileName,
      outcome,
      pending.noTimes,
      pending.places,
      pending.pageCount,
      pending.skipped
    );
    this.importHeadline = `Imported: ${outcome.placed} ${outcome.placed === 1 ? "cell" : "cells"} placed`;
    this.importLeftOut = leftOut;
    // The bar's note is short; what came from which file, and what it added or left out, is here.
    this.importLines = [`From ${pending.fileName}.`, ...said.slice(1)];
    this.announce([`${this.importNote}.`, ...this.importLines].join(" "));
    this.markSaved();
    this.dispatchEvent(new CustomEvent("changed"));
  }

  /** Imported into the schedule being left: its lists are not shown, so what it left out is said. */
  importedWhileLeft(pending, outcome) {
    const { lines, leftOut } = this.importSaid(
      pending.fileName,
      outcome,
      pending.noTimes,
      pending.places,
      pending.pageCount,
      pending.skipped
    );
    if (leftOut || pending.places) {
      this.sayWrong(lines.join(" "));
    }
    this.dispatchEvent(new CustomEvent("changed"));
  }

  /** "the time blocks", or for an event "the time blocks and stations", in the camp's words. */
  get frameWords() {
    const blocks = `the ${this.t.pIn("TimeBlock")}`;
    return this.isEvent ? `${blocks} and ${this.t.pIn("Station")}` : blocks;
  }

  /** An event's columns, in the camp's word (word walk W1): "Stations". */
  get stationsWord() {
    return this.t ? this.t.p("Station") : "Stations";
  }
  get addStationLabel() {
    return `+ ${this.t ? this.t.s("Station") : "Station"}`;
  }

  /** Each change an import makes to the frame, a line each; by: " by the file" once made. */
  frameSaid(frame, by) {
    if (!frame) {
      return [];
    }
    const blocks = this.blocksWord;
    const lines = [];
    const add = (what, verb, names) => {
      if (names && names.length) {
        lines.push(`${what} ${verb}${by}: ${listed(names)}.`);
      }
    };
    add(
      blocks,
      "renamed",
      (frame.renamed || []).map((r) => `${r.was} to ${r.now}`)
    );
    add(blocks, "removed", frame.removed);
    add(blocks, "added", frame.added);
    add("Stations", "removed", frame.stationsRemoved);
    add("Stations", "added", frame.stationsAdded);
    return lines;
  }

  /**
   * A save of the open schedule through the one sender (CORE-6.44); its answer is the schedule as
   * saved. saved(answer) shows it. Done but not shown is done: the schedule is read again once and
   * the screen hears it changed; a read that fails keeps the Done line. No answer, or a refusal, is
   * said (notDone(error); cantTellWords(error) for no answer, when it differs), and with no answer
   * the schedule is read again too, what was said staying.
   */
  sendPlanSave(
    save,
    {
      saved,
      notDone,
      notDoneWords,
      cantTellWords = notDone,
      afterCantTell,
      onceShown
    }
  ) {
    return sendSave(
      {
        save,
        answerShows: true,
        onceShown,
        // Not once another schedule is asked for, or the screen has gone: what is read next is
        // that one's (CORE-6.40).
        readAgain: () => {
          if (this.waiting || !this.isConnected) {
            return null;
          }
          return this.load(false, true, true).then((read) => {
            if (!read) {
              throw new Error("The schedule couldn't be read again.");
            }
          });
        },
        fallback: {
          notDone: notDoneWords,
          show: (words) => this.sayWrong(words)
        }
      },
      {
        saved,
        doneUnshown: async ({ read }) => {
          this.forgetReads();
          this.error = null;
          await read;
          this.markSaved();
          this.dispatchEvent(new CustomEvent("changed"));
        },
        cantTell: async ({ error, read }) => {
          this.sayWrong(cantTellWords(error));
          const after = await read;
          if (afterCantTell) {
            afterCantTell(after.ok);
          }
        },
        refused: ({ error }) => this.sayWrong(notDone(error))
      }
    );
  }

  /** The director's answer to replacing what they changed: yes imports, no leaves it. */
  async answerImport(ask, yes) {
    this.focusAfter = ask.back;
    if (!yes) {
      this.announce(`${ask.pending.fileName} not imported`);
      return;
    }
    this.busy = true;
    try {
      await (ask.unreadableSeen
        ? this.sendImport(ask.pending, false, ask.unreadableSeen)
        : this.sendImport(ask.pending, true));
    } catch (e) {
      this.sayWrong(saveFailed(`${ask.pending.fileName} wasn't imported.`, e));
    } finally {
      this.letGo();
    }
  }

  readFile(file) {
    return readImportFile(file, () => loadSheetJs(this));
  }

  /** What an import did and left out, line by line, in the camp's words. */
  importSaid(fileName, outcome, noTimes, places, pageCount, skipped = []) {
    const t = this.t;
    let leftOut = 0;
    const lines = [
      `Imported ${fileName}: ${outcome.placed} ${outcome.placed === 1 ? "cell" : "cells"} placed.`
    ];
    if (outcome.replaced && outcome.replaced.length) {
      lines.push(`Replaced by the file: ${listed(outcome.replaced)}.`);
    }
    lines.push(...this.frameSaid(outcome.frame, " by the file"));
    if (outcome.added.length) {
      lines.push(`Added to ${t.pIn("Activity")}: ${listed(outcome.added)}.`);
    }
    if (outcome.notGroups.length) {
      leftOut += outcome.notGroups.length;
      lines.push(
        `Left out, not ${article(t.sIn("Group"))} here: ${listed(outcome.notGroups)}.`
      );
    }
    if (noTimes.length) {
      leftOut += noTimes.length;
      lines.push(`Left out, no times: ${listed(noTimes)}.`);
    }
    // INGEST-2.7: a line read as no schedule's ("DRAFT v3") is said, never dropped quietly.
    if (skipped.length) {
      leftOut += skipped.length;
      lines.push(`Left out: ${listed(skipped.map((line) => `“${line}”`))}.`);
    }
    if (places) {
      lines.push(
        `Places written in ${places} ${places === 1 ? "cell were" : "cells were"} not kept.`
      );
    }
    // Word walk W4: said as what was left out, never "Only the first schedule … was read."
    if (pageCount > 1) {
      leftOut += pageCount - 1;
      lines.push(
        `Left out: the file's other ${pageCount - 1 === 1 ? "page" : `${pageCount - 1} pages`}.`
      );
    }
    return { lines, leftOut };
  }

  get hasImportLines() {
    return this.importLines.length > 0;
  }

  /** What a file's import said first, short enough to stand whole in the bar's message place. */
  get importNote() {
    // Whatever is left out or not placed is said here too, from what the lists under the grid hold.
    const notPlaced = this.notPlaced ? this.notPlaced.length : 0;
    return [
      this.importHeadline,
      this.importLeftOut ? `${this.importLeftOut} left out` : "",
      notPlaced ? `${notPlaced} not placed` : ""
    ]
      .filter(Boolean)
      .join(" · ");
  }

  // ---------- time blocks and stations ----------

  get blocks() {
    const day = this.day;
    if (!day) {
      return [];
    }
    const off = this.controlsDisabled;
    // Word walk W6: an overlap or a second name is marked, never accepted without a word.
    const minutes = (time) => {
      const m = /^(\d{1,2}):(\d{2})/.exec(time || "");
      return m ? Number(m[1]) * 60 + Number(m[2]) : null;
    };
    const overlaps = (a) =>
      day.blocks.some(
        (b) =>
          b !== a &&
          minutes(a.startTime) !== null &&
          minutes(b.startTime) !== null &&
          minutes(a.startTime) < minutes(b.endTime) &&
          minutes(b.startTime) < minutes(a.endTime)
      );
    const overlapLabel = `Overlaps another ${this.t ? this.t.sIn("TimeBlock") : "time block"}`;
    return day.blocks.map((block, index) => ({
      key: block.id,
      id: block.id,
      name: block.name,
      overlaps: overlaps(block),
      overlapLabel,
      when: `${shortClock(block.startTime)}–${shortClock(block.endTime)}`,
      changeLabel: `Change ${block.name}`,
      earlierLabel: `Move ${block.name} Earlier`,
      laterLabel: `Move ${block.name} Later`,
      removeLabel: `Remove ${block.name}`,
      earlierOff: off || index === 0,
      laterOff: off || index === day.blocks.length - 1
    }));
  }

  get stations() {
    const day = this.day;
    if (!day || !this.isEvent) {
      return [];
    }
    const off = this.controlsDisabled;
    const fold = (name) => (name || "").trim().toLowerCase();
    const sameName = (grp) =>
      day.groups.some(
        (other) => other !== grp && fold(other.name) === fold(grp.name)
      );
    return day.groups.map((grp, index) => ({
      key: grp.id,
      id: grp.id,
      name: grp.name,
      sameName: sameName(grp),
      renameLabel: `Rename ${grp.name}`,
      leftLabel: `Move ${grp.name} Left`,
      rightLabel: `Move ${grp.name} Right`,
      removeLabel: `Remove ${grp.name}`,
      leftOff: off || index === 0,
      rightOff: off || index === day.groups.length - 1
    }));
  }

  get hasBlocks() {
    return this.blocks.length > 0;
  }
  get hasStations() {
    return this.stations.length > 0;
  }
  get blocksExpanded() {
    return String(this.blocksOpen);
  }
  get stationsExpanded() {
    return String(this.stationsOpen);
  }
  handleToggleBlocks() {
    this.blocksOpen = !this.blocksOpen;
  }
  handleToggleStations() {
    this.stationsOpen = !this.stationsOpen;
  }

  get isBlockForm() {
    return !!this.form && this.form.kind === "block";
  }
  get formTitle() {
    if (!this.form) {
      return "";
    }
    if (this.form.kind === "station") {
      return this.form.targetId
        ? `Rename ${this.form.was}`
        : `New ${this.t.sIn("Station")}`;
    }
    return this.form.targetId
      ? `Change ${this.form.was}`
      : `New ${this.t.sIn("TimeBlock")}`;
  }
  get formSaveLabel() {
    return this.form && this.form.targetId ? "Save" : "Add";
  }

  handleAddBlock() {
    this.form = {
      kind: "block",
      targetId: null,
      name: "",
      start: "",
      end: "",
      opening: ++this.formOpenings
    };
    this.focusAfter = '[data-id="form-name"]';
  }
  handleAddStation() {
    this.form = {
      kind: "station",
      targetId: null,
      name: "",
      opening: ++this.formOpenings
    };
    this.focusAfter = '[data-id="form-name"]';
  }
  handleChangeBlock(event) {
    const id = event.currentTarget.dataset.target;
    const block = this.day.blocks.find((b) => b.id === id);
    this.form = {
      kind: "block",
      targetId: id,
      was: block.name,
      name: block.name,
      start: block.startTime,
      end: block.endTime,
      back: `[data-id="change-block"][data-target="${id}"]`,
      opening: ++this.formOpenings
    };
    this.focusAfter = '[data-id="form-name"]';
  }
  handleRenameStation(event) {
    const id = event.currentTarget.dataset.target;
    const station = this.day.groups.find((g) => g.id === id);
    this.form = {
      kind: "station",
      targetId: id,
      was: station.name,
      name: station.name,
      back: `[data-id="rename-station"][data-target="${id}"]`,
      opening: ++this.formOpenings
    };
    this.focusAfter = '[data-id="form-name"]';
  }
  handleFormInput(event) {
    this.form = {
      ...this.form,
      [event.target.dataset.field]: event.target.value
    };
  }
  handleFormKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      this.handleFormCancel();
    } else if (
      event.key === "Enter" &&
      !this.busy &&
      event.target.tagName !== "LIGHTNING-BUTTON"
    ) {
      event.preventDefault();
      this.handleFormSave();
    }
  }
  handleFormCancel() {
    const back = this.formBack();
    this.form = null;
    this.focusAfter = back;
  }
  formBack() {
    if (this.form && this.form.back) {
      return this.form.back;
    }
    return this.form && this.form.kind === "station"
      ? '[data-id="add-station"]'
      : '[data-id="add-block"]';
  }
  async handleFormSave() {
    const form = this.form;
    if (!form) {
      return;
    }
    const back = this.formBack();
    const itemId = this.openId;
    const block = form.kind === "block";
    let action;
    if (block) {
      action = form.targetId ? "changeBlock" : "addBlock";
    } else {
      action = form.targetId ? "renameStation" : "addStation";
    }
    const name = (form.name || "").trim();
    const listOf = () => {
      const day = this.view ? this.day : null;
      return (day && (block ? day.blocks : day.groups)) || [];
    };
    // What was there before: only one new since can be the one sent.
    const before = new Set(listOf().map((item) => item.id));
    // As the server keeps a name: spaces inside made one, and any case.
    const keptAs = (text) =>
      `${text || ""}`.trim().replace(/\s+/g, " ").toLowerCase();
    // Only the form this was sent from closes: one cancelled and opened again meanwhile stays.
    const closeSent = () => {
      if (this.form && this.form.opening === form.opening) {
        this.form = null;
        this.focusAfter = back;
      }
    };
    const outcome = await this.frame(
      {
        action,
        targetId: form.targetId,
        name,
        startTime: block ? form.start : null,
        endTime: block ? form.end : null
      },
      form.targetId
        ? `${name || form.was} saved`
        : `${name || (block ? `New ${this.t.sIn("TimeBlock")}` : `New ${this.t.sIn("Station")}`)} added`,
      {
        // An add with no answer may have been made (CORE-6.44): its form closes, so it is never
        // sent twice. Once the schedule is read and it isn't there, the words typed come back; a
        // read that failed gives nothing back.
        afterCantTell: (read) => {
          if (form.targetId || itemId !== this.openId) {
            return;
          }
          // Cancelled meanwhile: what was typed is not wanted back.
          const stillOpen = !!this.form && this.form.opening === form.opening;
          closeSent();
          const list = listOf();
          const made = list.filter((item) => !before.has(item.id));
          const there = name
            ? made.some((item) => keptAs(item.name) === keptAs(name))
            : made.length > 0;
          if (read && stillOpen && !there && !this.form) {
            this.form = { ...form, opening: ++this.formOpenings };
            this.focusAfter = '[data-id="form-name"]';
            this.announce(
              `${name || "It"} isn't in the schedule: what you typed is back.`
            );
          }
        }
      }
    );
    // Saved, or done but not shown (an add made is never sent again, CORE-6.44): the form closes.
    if (
      itemId === this.openId &&
      (outcome === "saved" || (!form.targetId && mayHaveMade(outcome)))
    ) {
      closeSent();
    }
  }

  handleMove(event) {
    const { target, action, direction } = event.currentTarget.dataset;
    const list = action === "moveBlock" ? this.day.blocks : this.day.groups;
    const item = list.find((x) => x.id === target);
    const other = direction === "1" ? "-1" : "1";
    const rename = action === "moveBlock" ? "change-block" : "rename-station";
    const itemId = this.openId;
    this.frame(
      { action, targetId: target, direction: Number(direction) },
      `${item.name} moved`
    ).then(() => {
      if (itemId !== this.openId) {
        return;
      }
      // Back to the button pressed; once the item is first or last that one is off, so its
      // other move button, then its Change or Rename.
      this.focusAfter = [
        `[data-action="${action}"][data-target="${target}"][data-direction="${direction}"]:not([disabled])`,
        `[data-action="${action}"][data-target="${target}"][data-direction="${other}"]:not([disabled])`,
        `[data-id="${rename}"][data-target="${target}"]`
      ];
    });
  }

  handleRemove(event) {
    const { target, action } = event.currentTarget.dataset;
    const isBlock = action === "removeBlock";
    const day = this.day;
    const index = (isBlock ? day.blocks : day.groups).findIndex(
      (x) => x.id === target
    );
    const item = (isBlock ? day.blocks : day.groups)[index];
    const filled = filledIn(
      day,
      isBlock ? { blockIndex: index } : { groupIndex: index }
    );
    // Back to the list's toggle; once the last one is gone so is the toggle, so its Add button.
    const back = isBlock
      ? ['[data-id="edit-blocks"]', '[data-id="add-block"]']
      : ['[data-id="edit-stations"]', '[data-id="add-station"]'];
    if (filled > 0) {
      // Desktop: "Remove block and its 3 cells?" before anything filled goes.
      this.ask = {
        action,
        targetId: target,
        heading: `Remove ${item.name}?`,
        lines: [
          `${filled} ${filled === 1 ? "cell" : "cells"} in it ${filled === 1 ? "goes" : "go"} with it. This can't be undone.`
        ],
        label: "Remove",
        said: `${item.name} removed`,
        back
      };
      return;
    }
    const itemId = this.openId;
    this.frame({ action, targetId: target }, `${item.name} removed`).then(
      () => {
        if (itemId === this.openId) {
          this.focusAfter = back;
        }
      }
    );
  }

  async handleAnswer(event) {
    const { ask, openId } = this;
    if (!ask) {
      // It went with the schedule it was about.
      return;
    }
    this.ask = null;
    if (ask.action === "import") {
      await this.answerImport(ask, event.detail.yes);
      return;
    }
    if (event.detail.yes) {
      await this.frame(
        {
          action: ask.action,
          targetId: ask.targetId || null,
          ...(ask.unreadableSeen ? { unreadableSeen: ask.unreadableSeen } : {})
        },
        ask.said
      );
    }
    if (openId === this.openId) {
      this.focusAfter = ask.back;
    }
  }

  /**
   * One change to the frame, saved; the grid shows the plan as it now is. Resolves the sender's
   * outcome (CORE-6.44), or null when it wasn't sent.
   */
  async frame(change, said, options = {}) {
    if (this.busy || !this.view) {
      // A second click while the last change saves would send an old revision; and nothing is open
      // while another is read.
      return null;
    }
    if (this.editorBusy) {
      this.error = `${STILL_SAVING} Try again.`;
      return null;
    }
    this.busy = true;
    this.error = null;
    let view = null;
    try {
      const outcome = await this.sendPlanSave(
        () =>
          changeFrame({
            itemId: this.openId,
            revision: this.view.revision,
            change
          }),
        {
          saved: (answer) => {
            view = answer;
          },
          notDone: (error) =>
            saveFailed("That wasn't saved.", error, {
              whether: `the change to ${this.name} was saved`
            }),
          notDoneWords: "That wasn't saved.",
          // Done, read again: said as a save shown at once is; the cursor to the Edit menu, unless
          // the gesture that made it names its own place after.
          onceShown: {
            say: () => this.announce(said),
            focus: () => {
              this.focusAfter = EDIT_MENU;
            }
          },
          afterCantTell: options.afterCantTell
        }
      );
      if (!view) {
        return outcome;
      }
      // Saved: a read sent before it is older. Refused, that read is still wanted.
      this.forgetReads();
      this.view = { ...view, activities: this.activities };
      this.editorDraft = null;
      this.showInEditor(false);
      this.announce(said);
      this.markSaved();
      this.dispatchEvent(new CustomEvent("changed"));
      return outcome;
    } finally {
      this.letGo();
    }
  }
}
