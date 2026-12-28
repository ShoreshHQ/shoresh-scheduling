import { LightningElement, api } from "lwc";
import choicesSetup from "@salesforce/apex/ChoicesImportController.choicesSetup";
import checkChoices from "@salesforce/apex/ChoicesImportController.checkChoices";
import bringInChoices from "@salesforce/apex/ChoicesImportController.bringInChoices";
import {
  campFirstDay,
  foldName,
  FILE_TYPES,
  isReadable,
  droppedFiles,
  readImportFile,
  refusedFile
} from "c/importEngine";
import { readChoices } from "c/choicesReader";
import { scheduleOptions } from "c/electiveEngine";
import {
  closeRefusal,
  failed,
  floatRefusal,
  refuseFile,
  saveFailed
} from "c/errors";
import { buildTerms, electiveSeatsTitle } from "c/terms";
import {
  allSettled,
  buildRequest,
  linkedByFold,
  cantTellApartRows,
  noScheduleLine,
  countLines,
  groupsOfProgram,
  importedSaid,
  keptCommentRows,
  notReadRows,
  proposalFor,
  readBacks,
  shapeOf,
  sheetPreview,
  startingAnswers,
  toCheckRows,
  withApart,
  whichRows
} from "./review";
import { loadSheetJs } from "c/download";
import { savingNow, wholeRequest } from "c/savingNow";

const STEPS = 3;

/**
 * Bring in choices (electives slice E6; ADR 0017): a camp's own choices sheet, read in the browser
 * (c/choicesReader), reviewed on three cards, and saved as the director confirms it: the
 * campers, a Committed run for the elective set, week and schedule, and each camper's choices.
 *
 * 1 of 3: the sheet drawn with Shoresh's reading over its columns, and one or two campers read back
 *    in words. "That's right".
 * 2 of 3: only what needs a person: names Shoresh doesn't know (Same as, Add as an activity, Leave
 *    out; once per name), campers it can't tell apart, what it didn't read, what to check, and the
 *    comments kept with each camper.
 * 3 of 3: the count, what bringing in again keeps, and Bring in. Two rows with one name and no
 *    camper number refuse the sheet until the director says they are different campers (card 2;
 *    ELECT-2.7, Greg 2026-11-21, beyond the desktop's refusal); a row whose name more than one
 *    camper in the season has asks which camper it is (or a new one). A final run refuses.
 *
 * The flow and words follow Shoresh desktop's choices-sheet import (AssignmentPanel.jsx,
 * ParseSummary.jsx); the look is Greg's approved mock-ups (design-research/electives-r1).
 */
export default class ChoicesImport extends LightningElement {
  @api terms;

  /** The files the picker offers: the ones this import reads (INGEST-1.5). */
  get fileTypes() {
    return FILE_TYPES.choices.join(",");
  }

  /**
   * Where to start when Elective seats opened this screen: its set, week and schedule
   * ({ setId, weekId, scheduleId }), kept when the season has them; else the first of each.
   */
  @api
  get opening() {
    return this._opening;
  }
  set opening(value) {
    this._opening = value;
    if (value) {
      this.setId = value.setId || this.setId;
      this.weekId = value.weekId || this.weekId;
      this.scheduleId = value.scheduleId || this.scheduleId;
    }
  }
  _opening = null;

  _setup;
  @api
  get setup() {
    return this._setup;
  }
  set setup(value) {
    const seasonBefore =
      this._setup && this._setup.season && this._setup.season.Id;
    this._setup = value;
    const season = value && value.season && value.season.Id;
    if (season && season !== seasonBefore) {
      this.startOver();
      // The last season's sets, weeks and schedules go until this one's are read: nothing can
      // be chosen or dropped on them (CORE-6.39).
      this.situation = null;
      this.loadSituation();
    } else if (season && this.phase === "pick" && this.isLoaded) {
      // The season read again after a schedule was started or published on another screen
      // (WEEK-6.7): the week's schedule is offered at once; a file under way keeps its own.
      this.pickSchedule();
    }
  }

  // pick | reading | card | checking | saving | done
  phase = "pick";
  step = 1;
  // The floating refusal at the window's foot: one at a time on the page, and Close puts the
  // cursor back where it was (errors floatRefusal).
  floatingError = null;
  get error() {
    return this.floatingError;
  }
  set error(message) {
    floatRefusal(this, message, this.floatingError);
    this.floatingError = message || null;
  }
  status = "";
  dragging = false;
  situation = null;
  setId = null;
  weekId = null;
  scheduleId = null;
  fileName = null;
  fingerprint = null;
  file = null;
  reading = null;
  // The set's linked choices by name when the file was read (slice E8): a sheet may name one.
  linked = new Map();
  answers = {};
  // ELECT-2.7: "Different campers" by cantTellApartRows key, and "which camper?" by camper key.
  apart = {};
  which = {};
  // Counts asked again after an answer (handleWhich): the latest one's number, and while it runs.
  recounts = 0;
  recounting = false;
  // The latest recount failed: the count shown would be from before the answer.
  countFailed = false;
  countError = null;
  check = null;
  done = null;
  // A selector that takes the cursor at the next render.
  focusAfter = null;

  /** The screen's heading takes the cursor when it opens (the page asks). */
  @api
  focusHeading() {
    const heading = this.template.querySelector("[data-heading]");
    if (heading) heading.focus();
  }

  /** The screen was left (CampSetup): its floating refusal was about that visit, so it goes. */
  @api
  leave() {
    this.error = null;
  }

  /** The floating refusal is put away (the next change takes it away too; word walk W4). */
  handleCloseError() {
    closeRefusal(
      this,
      () =>
        this.template.querySelector('[data-id="choose"]') ||
        this.template.querySelector("[data-heading]")
    );
  }

  renderedCallback() {
    if (!this.focusAfter) return;
    const target = this.template.querySelector(this.focusAfter);
    this.focusAfter = null;
    if (target && typeof target.focus === "function") target.focus();
  }

  /** The camp's words; the model's own until the page passes them. */
  get t() {
    return this.terms || buildTerms([]);
  }

  // ---------- the start: which set, week and schedule ----------

  /** notRead: what a read that fails says (after an import: it was done, CORE-6.25). */
  async loadSituation(notRead = "Couldn't open Import choices.") {
    const seasonId = this._setup && this._setup.season && this._setup.season.Id;
    if (!seasonId) return;
    // Only the latest read is shown, its answer or its failure (CORE-6.39).
    const ticket = ++this.situationTicket;
    try {
      const situation = await choicesSetup({ seasonId });
      if (ticket !== this.situationTicket) return;
      if (!this._setup || this._setup.season.Id !== seasonId) return;
      this.situation = situation;
      const sets = situation.sets || [];
      if (!sets.some((s) => s.id === this.setId)) {
        this.setId = sets.length ? sets[0].id : null;
      }
      const weeks = this.weekOptions;
      if (!weeks.some((w) => w.value === this.weekId)) {
        this.weekId = weeks.length ? weeks[0].value : null;
      }
      this.pickSchedule();
    } catch (e) {
      if (ticket === this.situationTicket) this.error = failed(notRead, e);
    }
  }
  situationTicket = 0;

  get isLoaded() {
    return !!this.situation;
  }
  get sets() {
    return (this.situation && this.situation.sets) || [];
  }
  get set() {
    return this.sets.find((s) => s.id === this.setId) || null;
  }
  get showsPickers() {
    return this.isLoaded && this.sets.length > 0;
  }
  get hasNoSets() {
    return this.isLoaded && this.sets.length === 0;
  }
  get setOptions() {
    return this.sets.map((s) => ({ label: s.name, value: s.id }));
  }
  get weekOptions() {
    return ((this._setup && this._setup.weeks) || []).map((w) => ({
      label: w.Name,
      value: w.Id
    }));
  }
  /** The week's working schedules (not saved versions), each named by its program and kind. */
  get scheduleOptions() {
    return scheduleOptions(this._setup, this.weekId);
  }
  /** "Schedule:" is asked only when the week has more than one (desktop D2.7). */
  get asksSchedule() {
    return this.scheduleOptions.length > 1;
  }
  get hasNoSchedule() {
    return this.isLoaded && !!this.setId && this.scheduleOptions.length === 0;
  }
  get canChooseFile() {
    return this.isLoaded && !!this.setId && !!this.scheduleId;
  }
  get showsDrop() {
    return this.phase === "pick" && this.canChooseFile;
  }
  pickSchedule() {
    const options = this.scheduleOptions;
    if (!options.some((o) => o.value === this.scheduleId)) {
      this.scheduleId = options.length ? options[0].value : null;
    }
  }
  get programId() {
    const option = this.scheduleOptions.find(
      (o) => o.value === this.scheduleId
    );
    return option ? option.programId : null;
  }
  handleSet(event) {
    this.setId = event.detail.value;
  }
  handleWeek(event) {
    this.weekId = event.detail.value;
    this.pickSchedule();
  }
  handleSchedule(event) {
    this.scheduleId = event.detail.value;
  }

  // ---------- reading the file ----------

  handleChoose() {
    this.template.querySelector('input[data-id="file"]').click();
  }
  handleFileInput(event) {
    const chosen = event.target.files && event.target.files[0];
    event.target.value = null;
    this.readFile(chosen);
  }
  handleDragOver(event) {
    event.preventDefault();
    this.dragging = true;
  }
  handleDragLeave() {
    this.dragging = false;
  }
  handleDrop(event) {
    this.dragging = false;
    this.readFile(droppedFiles(event)[0]);
  }
  get dropClass() {
    return this.dragging ? "drop drop_over" : "drop";
  }

  /** SHA-256 of the file, so a run says which file it came from; none if the browser can't. */
  async fingerprintOf(bytes) {
    try {
      const subtle = window.crypto && window.crypto.subtle;
      if (!subtle) return null;
      const digest = await subtle.digest("SHA-256", bytes);
      return [...new Uint8Array(digest)]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch {
      return null;
    }
  }

  async readFile(chosen) {
    if (!chosen || !this.canChooseFile) return;
    if (!isReadable(chosen.name, FILE_TYPES.choices)) {
      refuseFile(
        this,
        `${chosen.name}: Shoresh reads Excel (.xlsx, .xls), CSV, TSV and text (.txt) files. Nothing was imported.`
      );
      return;
    }
    this.error = null;
    this.phase = "reading";
    this.status = "Reading the file";
    // A file read for a season since left goes nowhere (startOver moves this on).
    const mine = ++this.flowTicket;
    try {
      const file = await readImportFile(chosen, () => loadSheetJs(this));
      if (mine !== this.flowTicket) return;
      const activities = this.activities;
      // A linked choice's name is what a sheet says to choose it (desktop ADR 2026-09-29 D6),
      // so it is a name Shoresh knows, never one to settle.
      const linked = linkedByFold(this._setup, this.setId);
      const reading = readChoices(file, {
        activities: [
          ...activities.map((a) => a.Name),
          ...[...linked.values()].map((l) => l.name)
        ],
        // ELECT-2.11: "Day 3" from this camp's first day, whatever season was read before.
        firstDay: campFirstDay(this._setup)
      });
      if (reading.campers.length === 0 && reading.cantTellApart.length === 0) {
        this.phase = "pick";
        this.status = "";
        this.focusAfter = '[data-id="choose"]';
        refuseFile(
          this,
          `${chosen.name}: no campers with choices found. Nothing was imported.`
        );
        return;
      }
      const fingerprint = await this.fingerprintOf(
        new Uint8Array(await chosen.arrayBuffer())
      );
      if (mine !== this.flowTicket) return;
      this.fingerprint = fingerprint;
      this.linked = linked;
      this.file = file;
      this.fileName = chosen.name;
      this.reading = reading;
      this.apart = {};
      this.which = {};
      // Every name gets an answer to start from (startingAnswers). One click changes it; only
      // a click is remembered.
      this.answers = startingAnswers(
        reading.newNames,
        this.situation.answers,
        activities
      );
      this.check = null;
      this.done = null;
      this.goTo(1);
    } catch (e) {
      if (mine !== this.flowTicket) return;
      this.phase = "pick";
      this.status = "";
      this.focusAfter = '[data-id="choose"]';
      refuseFile(
        this,
        refusedFile(e, "Nothing was imported.") ||
          failed("That file could not be read.", e)
      );
    }
  }

  get activities() {
    return (this._setup && this._setup.activities) || [];
  }

  // ---------- the cards ----------

  get isPick() {
    return this.phase === "pick" || this.phase === "reading";
  }
  get isReading() {
    return this.phase === "reading";
  }
  get isCards() {
    return (
      this.phase === "card" ||
      this.phase === "checking" ||
      this.phase === "saving"
    );
  }
  get isDone() {
    return this.phase === "done";
  }
  get isBusy() {
    return this.phase === "checking" || this.phase === "saving";
  }
  get isStep1() {
    return this.isCards && this.step === 1;
  }
  get isStep2() {
    return this.isCards && this.step === 2;
  }
  get isStep3() {
    return this.isCards && this.step === 3;
  }
  get stepText() {
    return `${this.step} of ${STEPS}`;
  }
  get noBack() {
    return this.isBusy || this.step === 1;
  }
  get noForward() {
    return this.isBusy || this.step === STEPS || !this.canGoOn;
  }

  /** Card 1 */
  get shape() {
    return this.reading ? shapeOf(this.reading, this.t) : "";
  }
  get preview() {
    return this.reading ? sheetPreview(this.file, this.reading, this.t) : null;
  }
  get readBackRows() {
    return this.reading ? readBacks(this.reading) : [];
  }

  /** Card 2 */
  get groups() {
    return groupsOfProgram(this._setup, this.programId);
  }
  get settleRows() {
    if (!this.reading) return [];
    const options = this.activities.map((a) => ({
      label: a.Name,
      value: a.Id
    }));
    const camperWord = (n) => {
      return n === 1 ? this.t.sIn("Camper") : this.t.pIn("Camper");
    };
    return this.reading.newNames.map((item) => {
      const key = foldName(item.name);
      const answer = this.answers[key] || null;
      const proposal = proposalFor(item.name, this.activities);
      const sameId =
        answer && answer.kind === "same" ? answer.activityId : null;
      const pressed = (kind, id) =>
        String(
          !!answer && answer.kind === kind && (!id || answer.activityId === id)
        );
      return {
        key,
        name: item.name,
        count: `${item.campers} ${camperWord(item.campers)}`,
        // An answer Shoresh started it at keeps the corner until the director picks one.
        className:
          answer && !answer.started
            ? "row scheduler-raised"
            : "row row_look scheduler-raised",
        unsettled: !answer || !!answer.started,
        remembered: !!(answer && answer.remembered),
        rememberedNote: (answer && answer.note) || "Answered as before",
        proposal,
        proposalLabel: proposal ? `Same As ${proposal.name}` : null,
        proposalPressed: proposal ? pressed("same", proposal.id) : "false",
        proposalClass:
          proposal && pressed("same", proposal.id) === "true"
            ? "scheduler-item choice scheduler-raised"
            : "scheduler-item choice",
        sameValue:
          sameId && (!proposal || sameId !== proposal.id) ? sameId : null,
        sameLabel: `Same as, for ${item.name}`,
        options,
        hasOptions: options.length > 0,
        addPressed: pressed("add"),
        addClass:
          pressed("add") === "true"
            ? "scheduler-item choice scheduler-raised"
            : "scheduler-item choice",
        // The words on the button first, as they stand there: said aloud, they press it (WCAG 2.5.3).
        addLabel: `Add As an Activity: ${item.name}`,
        leavePressed: pressed("leave"),
        leaveClass:
          pressed("leave") === "true"
            ? "scheduler-item choice scheduler-raised"
            : "scheduler-item choice",
        leaveLabel: `Leave Out ${item.name}`
      };
    });
  }
  get hasSettle() {
    return this.settleRows.length > 0;
  }
  /** Needs a look's count: the names still to settle, so it drops as they are (CORE-6.12). */
  get settleCount() {
    const left = this.settleRows.filter((row) => row.unsettled).length;
    return left ? String(left) : "";
  }
  get apartRows() {
    return this.reading
      ? cantTellApartRows(this.read).map((row) => ({
          ...row,
          differentPressed: String(row.different),
          differentClass: row.different
            ? "scheduler-item choice scheduler-raised"
            : "scheduler-item choice",
          differentLabel: `${row.name}, ${row.where}: ${this.differentWords}`,
          waiting: !row.different,
          className: row.different
            ? "row scheduler-raised"
            : "row row_look scheduler-raised"
        }))
      : [];
  }
  get hasApart() {
    return this.apartRows.length > 0;
  }
  get notReadList() {
    return this.reading ? notReadRows(this.reading, this.groups, this.t) : [];
  }
  get hasNotRead() {
    return this.notReadList.length > 0;
  }
  /**
   * How a few things were read (a list in one cell, a rank given twice): information, with nothing
   * to answer, so it is not Needs a look and carries no count (CORE-6.12).
   */
  get checkList() {
    return this.reading ? toCheckRows(this.reading, this.t) : [];
  }
  get notReadCount() {
    return this.notReadList.length;
  }
  get keptCount() {
    return this.keptList.length;
  }
  get hasCheck() {
    return this.checkList.length > 0;
  }
  get keptList() {
    return this.reading ? keptCommentRows(this.read, this.groups) : [];
  }
  get hasKept() {
    return this.keptList.length > 0;
  }
  get nothingOnCard2() {
    return !(
      this.hasSettle ||
      this.hasApart ||
      this.hasNotRead ||
      this.hasCheck ||
      this.hasKept
    );
  }

  answer(key, value) {
    this.answers = { ...this.answers, [key]: value };
    this.dropCounts();
    this.check = null;
  }
  handleProposal(event) {
    const { key, activity } = event.currentTarget.dataset;
    this.answer(key, { kind: "same", activityId: activity });
  }
  handleSameAs(event) {
    const key = event.currentTarget.dataset.key;
    this.answer(key, { kind: "same", activityId: event.detail.value });
  }
  handleAdd(event) {
    this.answer(event.currentTarget.dataset.key, { kind: "add" });
  }
  handleLeave(event) {
    this.answer(event.currentTarget.dataset.key, { kind: "leave" });
  }

  /** Card 3 */
  get refused() {
    return this.apartRows.some((row) => !row.different);
  }
  get apartCount() {
    const left = this.apartRows.filter((row) => !row.different).length;
    return left ? String(left) : "";
  }
  get refusalLines() {
    return this.apartRows
      .filter((row) => !row.different)
      .map((row) => ({
        key: row.key,
        text: `${row.name}: ${row.where}. ${row.why}`
      }));
  }
  /** The reading with the rows the director called different campers, each its own camper. */
  get read() {
    return withApart(this.reading, this.apart);
  }
  get isFinal() {
    return !!(this.check && this.check.isFinal);
  }
  get request() {
    if (!this.reading) return null;
    return buildRequest({
      which: this.which,
      reading: this.read,
      activities: this.activities,
      linked: this.linked,
      answers: this.answers,
      groups: this.groups,
      place: {
        seasonId: this._setup.season.Id,
        setId: this.setId,
        weekId: this.weekId,
        scheduleId: this.scheduleId
      },
      fileName: this.fileName,
      fingerprint: this.fingerprint,
      runRevision: this.check ? this.check.runRevision : null
    });
  }
  get lines() {
    if (!this.check || !this.reading || this.countFailed) return [];
    const request = this.request;
    if (!request) return [];
    return countLines({
      request,
      check: this.check,
      set: this.set,
      t: this.t,
      activities: this.activities
    }).map((line) => ({
      ...line,
      className: line.look ? "line line_look" : "line"
    }));
  }
  /** Card 3's "which camper?" questions (ELECT-2.7), answered on the card. */
  get whichList() {
    const request = this.request;
    if (!this.check || !request) return [];
    return whichRows({
      check: this.check,
      request,
      which: this.which,
      t: this.t
    }).map((row) => ({
      ...row,
      label: `Which ${this.t.sIn("Camper")} is ${row.where}?`
    }));
  }
  /** "Different campers" and "Which camper?", in the camp's words. */
  get differentWords() {
    return `Different ${this.t.pIn("Camper")}`;
  }
  get whichHead() {
    return `Which ${this.t.sIn("Camper")}?`;
  }
  get hasWhich() {
    return this.whichList.length > 0;
  }
  get whichLeft() {
    return this.whichList.some((row) => !row.value);
  }
  get whichCount() {
    const left = this.whichList.filter((row) => !row.value).length;
    return left ? String(left) : "";
  }
  /**
   * What is being counted again is out of date: another answer, another count or another file
   * replaces it, and it never shows (CORE-6.39). Gives the next count's number.
   */
  dropCounts() {
    this.recounting = false;
    this.recounts += 1;
    return this.recounts;
  }

  /**
   * An answer counts again with it (hand changes kept, who is on the sheet), in place. Only the
   * latest count is kept, and Import waits for it. A count that fails takes the old count and
   * Import away (the questions stay, so changing an answer counts again), so Import never brings
   * in something other than what the card says.
   */
  async handleWhich(event) {
    const key = event.currentTarget.dataset.key;
    this.which = { ...this.which, [key]: event.detail.value };
    const mine = this.dropCounts();
    this.recounting = true;
    try {
      const check = await checkChoices({
        request: JSON.stringify(this.request)
      });
      if (mine === this.recounts) {
        this.check = check;
        // The failed recount's message goes with it; any other stays.
        if (this.countFailed && this.error === this.countError) {
          this.error = null;
        }
        this.countFailed = false;
      }
    } catch (e) {
      if (mine === this.recounts) {
        this.countFailed = true;
        this.countError = failed("Couldn't count what this sheet imports.", e);
        this.error = this.countError;
      }
    } finally {
      if (mine === this.recounts) this.recounting = false;
    }
  }
  handleDifferent(event) {
    const key = event.currentTarget.dataset.key;
    this.apart = { ...this.apart, [key]: !this.apart[key] };
    this.dropCounts();
    this.check = null;
  }

  get canGoOn() {
    if (this.step === 2) {
      return this.reading && allSettled(this.reading.newNames, this.answers);
    }
    return true;
  }

  // ---------- the rail's buttons ----------

  get primaryLabel() {
    if (this.step === 1) return "That's right";
    if (this.step === 2) return "Next";
    return "Import";
  }
  get showsPrimary() {
    if (!this.isCards) return false;
    if (this.step < STEPS) return true;
    return (
      !!this.check &&
      !this.countFailed &&
      !this.refused &&
      !this.isFinal &&
      !this.whichLeft
    );
  }
  get primaryDisabled() {
    return this.isBusy || this.recounting || !this.canGoOn;
  }

  handlePrimary() {
    if (this.step < STEPS) {
      this.goTo(this.step + 1);
    } else {
      this.save();
    }
  }
  handleBack() {
    if (this.step > 1) this.goTo(this.step - 1);
  }
  handleForward() {
    if (this.step < STEPS && this.canGoOn) this.goTo(this.step + 1);
  }
  handleCancel() {
    this.startOver();
    this.status = "Nothing was imported.";
    this.focusAfter = '[data-id="choose"]';
  }
  handleAnother() {
    this.startOver();
    this.focusAfter = '[data-id="choose"]';
  }

  flowTicket = 0;
  startOver() {
    this.flowTicket += 1;
    this.dropCounts();
    this.phase = "pick";
    this.step = 1;
    this.file = null;
    this.reading = null;
    this.answers = {};
    this.apart = {};
    this.which = {};
    this.check = null;
    this.done = null;
    this.fileName = null;
    this.fingerprint = null;
    this.error = null;
  }

  goTo(step) {
    this.step = step;
    this.phase = "card";
    this.error = null;
    this.status = `${step} of ${STEPS}`;
    this.focusAfter = `[data-card="${step}"]`;
    if (step === STEPS) {
      this.runCheck();
    }
  }

  /** What bringing the sheet in would do (the count, hand changes kept), asked of the server. */
  async runCheck() {
    if (this.refused) return;
    const request = this.request;
    if (!request) return;
    this.phase = "checking";
    this.countFailed = false;
    this.dropCounts();
    const mine = this.flowTicket;
    try {
      const check = await checkChoices({ request: JSON.stringify(request) });
      if (mine !== this.flowTicket) return;
      this.check = check;
      this.phase = "card";
      this.status = this.check.isFinal
        ? `These ${this.t.pIn("Seats")} are final.`
        : "Ready to import.";
    } catch (e) {
      if (mine !== this.flowTicket) return;
      this.phase = "card";
      // Never a count from before: what is shown is what Import would do, or nothing.
      this.check = null;
      this.error = failed("Couldn't count what this sheet imports.", e);
    }
  }

  async save() {
    const request = this.request;
    if (
      !request ||
      this.refused ||
      this.isFinal ||
      this.whichLeft ||
      this.recounting ||
      this.countFailed
    )
      return;
    // What the try before was told: never beside "Imported".
    this.error = null;
    this.phase = "saving";
    this.status = "Importing";
    let sent = false;
    const { t } = this;
    const notImported = (e) =>
      saveFailed("Nothing was imported.", e, {
        sent,
        whether: "the choices were imported",
        look: `Look at ${electiveSeatsTitle(t)} before importing them again.`
      });
    // Another season opened here meanwhile (startOver moves this on) has its own file and
    // summary: this one's are not put over them.
    const mine = this.flowTicket;
    try {
      sent = true;
      const done = await savingNow(
        this,
        bringInChoices({ request: JSON.stringify(request) }),
        {
          work: wholeRequest("import choices", request, this.setup.season.Id),
          done: (result) => importedSaid(result, t).text,
          failed: notImported
        }
      );
      if (mine !== this.flowTicket) {
        this.dispatchEvent(new CustomEvent("seasonchanged"));
        return;
      }
      this.done = done;
      this.phase = "done";
      this.status = this.doneText;
      this.focusAfter = '[data-id="done"]';
      // An activity added here is in the season now: Camp Setup reads it again, so the
      // Activities screen, the "Same as" lists and the next sheet all know it.
      this.dispatchEvent(new CustomEvent("seasonchanged"));
      await this.loadSituation(
        "Done, but the screen couldn't show it yet. Reload the page."
      );
    } catch (e) {
      if (mine === this.flowTicket) {
        this.phase = "card";
        this.status = "";
        // Import couldn't be pressed while it saved, so the cursor had left it (WCAG 2.4.3).
        this.focusAfter = '[data-id="primary"]';
      }
      this.error = notImported(e);
    }
  }

  /** Imported: the next step is the seats, "Elective seats →" (the guide's arrow means next). */
  get toSeatsLabel() {
    return `${electiveSeatsTitle(this.t)} →`;
  }
  handleToSeats() {
    this.dispatchEvent(
      new CustomEvent("navigate", {
        detail: {
          screen: "electiveSeats",
          weekId: this.weekId,
          setId: this.setId,
          scheduleId: this.scheduleId,
          runId: this.done ? this.done.runId : null
        }
      })
    );
  }

  /** What Import brought in (review.js importedSaid), as the AI hears it too. */
  get doneText() {
    return this.done ? importedSaid(this.done, this.t).text : "";
  }
  get doneLines() {
    return this.done ? importedSaid(this.done, this.t).lines : [];
  }

  get setWord() {
    return this.t.sFirst("ElectiveSet");
  }
  get weekWord() {
    return this.t.sFirst("Week");
  }
  get noSetsText() {
    return `No ${this.t.pIn("ElectiveSet")} yet`;
  }
  get noScheduleText() {
    return noScheduleLine(
      this._setup,
      this.weekId,
      this.t,
      this._opening && this._opening.scheduleId
    );
  }
  get statusText() {
    return this.status;
  }
}
