import { LightningElement, api } from "lwc";
import saveSetup from "@salesforce/apex/ImportController.saveSetup";
import getAnswers from "@salesforce/apex/ImportController.getAnswers";
import undoImport from "@salesforce/apex/ImportController.undoImport";
import getImported from "@salesforce/apex/ImportController.getImported";
import getOpenFiles from "@salesforce/apex/ImportController.getOpenFiles";
import getLastYearToReview from "@salesforce/apex/ImportController.getLastYearToReview";
import {
  BRING_BACK,
  LAYOUTS,
  LEAVE_OUT,
  foundLists,
  importNotes,
  FILE_TYPES,
  isReadable,
  questionCards,
  readAsGroups,
  undoImportQuestion,
  undoMessage,
  unplacedLines,
  droppedFiles,
  readImportFile,
  refusedFile,
  nextKeyOf
} from "c/importEngine";
import {
  changedSinceOpened,
  closeRefusal,
  failed,
  floatRefusal,
  refuseFile,
  saidWithCode,
  saveFailed
} from "c/errors";
import { ANSWERS_UNREAD, rememberedFor } from "c/remembered";
import { suggestionsFor } from "c/patterns";
import {
  comingIn,
  countTiles,
  miniCells,
  total,
  withoutHolders
} from "./summary";
import {
  foundNothing,
  layoutWords,
  leaveable,
  proposalWith,
  reviewChanged,
  reviewSavePlan,
  saveLabel,
  reviewStarted
} from "./flow";
import { loadSheetJs } from "c/download";
import { FIELD } from "c/schema";
import { savingNow } from "c/savingNow";

/**
 * Import last year (slice 4b; ADR 0006), drawn as Greg's approved mock-ups
 * (design-research/screens-r1 import-pick, import-review-a, import-done; wiki decision 56): drop
 * the files; then one page, what needs an answer first ("Needs a look"), what comes in as
 * quiet counts, last year's schedule, and what is not set up yet; the main button says what
 * happens ("Add 61"); then the same page says what was added, with Undo. The files are read
 * here, in the browser; nothing is saved until Add.
 *
 * setup: the season setup (SeasonSetupController.getSeasonSetup); terms: the camp's words.
 * Fires: imported (after a save, so the page reloads the season), close,
 * saving (c/savingNow).
 */
export default class ImportScreen extends LightningElement {
  /**
   * The season setup: the page's, except while files are read and reviewed, when it is the setup
   * the review read with its stamp (CORE-6.33), so the review is never worked out from a setup
   * older than the stamp its save carries.
   */
  @api
  get setup() {
    const reviewing = ["reading", "review", "saving"].includes(this.stage);
    return reviewing && this.reviewSetup ? this.reviewSetup : this.setupNow;
  }
  set setup(value) {
    this.setupNow = value;
    if (this.stage === "reading") {
      // A read under way is of the setup before: the review starts from the one read after it.
      this.reviewRead++;
    } else if (this.stage === "review" && this.reviewSetup) {
      // The page read the season again (or another one): the review is read again with it, so
      // it shows what Add would save over (CORE-6.33).
      this.reviewedAgain().catch((e) => {
        if (!e.overtaken) {
          this.error = e.shown;
        }
      });
    }
  }
  setupNow;
  // The setup the review read, with its stamp (seen), sent back with the save.
  reviewSetup = null;
  // Each read of what the review is worked out from is numbered; only the latest is used.
  reviewRead = 0;
  // Reads of it under way: Add waits for them (CORE-6.33).
  rereads = 0;
  // Each start of a review is numbered: a later one (other files, or Resume) answers instead.
  reviewStarts = 0;
  // What a failed read said, taken away once a read succeeds; the refusal it followed, if any.
  unreadSaid = null;
  refusedSaid = null;
  // The last read of it failed: Add waits for one that doesn't.
  setupUnread = false;
  @api terms;

  stage = "pick"; // pick | reading | review | saving | done
  files = [];
  // The review as it stands (./flow.js): the proposal, answers, plan and why there is none.
  review = null;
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
  result;
  undone;
  undoing = false;
  remembered = {};
  rememberedNotes = {};
  // The camp's remembered answers as read before this import's answers: the patterns' source.
  savedRows = [];
  // What screen readers hear about auto-applied answers (WCAG 4.1.3).
  autoSaid = "";
  dragging = false;
  // The Comes in tile opened into its names (its kind), or null.
  openKind = null;
  // The "Read as" group opened into its lines (its key), or null.
  openReadAs = null;
  // Items an earlier import brought in, untouched since (INGEST-5.7, 5.8).
  imported = [];
  // Why any of them is still in use: kept, never offered for removal (INGEST-5.8).
  inUse = {};
  // Their cells in imports' own weeks, which this import may supersede (INGEST-5.8).
  versionUses = {};
  // The questions left open when Add was pressed, for the page after it (INGEST-5.5).
  savedOpen = [];
  // The plan last saved: its records that hold a group in no division are not counted as added.
  savedPlan = null;
  // Where the cursor goes at the next render: { key } (that choice, if it is still there, else
  // the next question still open after { after }), { question }, { bringBack } or { selector }.
  focusNext = null;

  /** The screen's heading takes the cursor (the page calls this when the screen opens). */
  @api
  focusHeading() {
    const heading = this.template.querySelector("[data-heading]");
    if (heading) {
      heading.focus();
    }
  }

  /** The screen was left (CampSetup): its floating refusal was about that visit, so it goes. */
  @api
  leave() {
    this.error = null;
  }

  /** The floating refusal is put away (the next change takes it away too; word walk W4). */
  handleCloseError() {
    // Put away: a later read never brings a refusal back (CORE-6.33).
    this.refusedSaid = null;
    closeRefusal(
      this,
      () =>
        this.template.querySelector('[data-id="choose"]') ||
        this.template.querySelector("[data-heading]")
    );
  }

  renderedCallback() {
    if (!this.focusNext) {
      return;
    }
    const next = this.focusNext;
    this.focusNext = null;
    const target = this.focusTarget(next);
    if (target && typeof target.focus === "function") {
      target.focus();
    }
  }

  /** The element the cursor goes to after a render (WCAG 2.4.3). */
  focusTarget(next) {
    const find = (selector, test) =>
      [...this.template.querySelectorAll(selector)].find(test) || null;
    if (next.selector) {
      return this.template.querySelector(next.selector);
    }
    if (next.bringBack !== undefined) {
      return next.bringBack
        ? find(
            "[data-deleted] button",
            (el) => el.dataset.key === next.bringBack
          )
        : this.mainButton();
    }
    if (next.key) {
      // The choice clicked stays where it was, pressed now; it keeps the cursor.
      const same = find(
        "button[data-key]",
        (el) => el.dataset.key === next.key
      );
      if (same) {
        return same;
      }
    }
    let id = next.question;
    if (next.after !== undefined) {
      const cards = this.cards;
      const at = cards.findIndex((c) => c.id === next.after);
      const open = [...cards.slice(at + 1), ...cards.slice(0, at + 1)].find(
        (c) => !c.answered
      );
      id = open ? open.id : null;
    }
    if (!id) {
      return this.mainButton();
    }
    const row = find("[data-card]", (el) => el.dataset.card === id);
    return row
      ? row.querySelector("button, lightning-combobox")
      : this.mainButton();
  }

  /** Add while it can be pressed, else the heading. */
  mainButton() {
    const add = this.template.querySelector('[data-id="save"]');
    return add && !add.disabled
      ? add
      : this.template.querySelector("[data-heading]");
  }

  /** The files the picker offers: the ones this import reads (INGEST-1.5). */
  get fileTypes() {
    return FILE_TYPES.schedule.join(",");
  }

  /** What is happening, for the status line screen readers hear. */
  get statusText() {
    if (this.stage === "reading") {
      return "Reading the files";
    }
    if (this.stage === "saving") {
      return "Saving";
    }
    if (this.stage === "done") {
      return this.undone || `Imported from ${this.fileNames}.`;
    }
    return this.stage === "review" ? this.autoSaid : "";
  }

  // ---------- reading the files ----------

  readOne(file) {
    return readImportFile(file, () => loadSheetJs(this));
  }

  async readFiles(list) {
    const chosen = [...(list || [])];
    if (chosen.length === 0) {
      return;
    }
    const unreadable = chosen
      .filter((f) => !isReadable(f.name, FILE_TYPES.schedule))
      .map((f) => f.name);
    if (unreadable.length) {
      refuseFile(
        this,
        `${unreadable.join(", ")}: Shoresh reads Excel (.xlsx, .xls), CSV and TSV files. Nothing was imported.`
      );
      return;
    }
    this.error = null;
    // Each choice of files is worked out afresh: a failure on the last one isn't this one's.
    this.review = null;
    this.stage = "reading";
    try {
      this.files = await Promise.all(chosen.map((f) => this.readOne(f)));
      if (!(await this.startReview())) {
        return;
      }
      this.stage = this.foundNothing ? "pick" : "review";
      if (this.foundNothing) {
        this.files = [];
        this.focusNext = { selector: '[data-id="choose"]' };
        refuseFile(
          this,
          `${chosen.map((f) => f.name).join(", ")}: no schedule Shoresh could read was found. Nothing was imported.`
        );
      } else {
        // The page changed under the cursor: to its first question, else Add.
        const open = this.cards.find((c) => !c.answered);
        this.focusNext = open ? { question: open.id } : { after: null };
      }
    } catch (e) {
      this.stage = "pick";
      this.files = [];
      // The button went away while the files were read (WCAG 2.4.3).
      this.focusNext = { selector: '[data-id="choose"]' };
      refuseFile(
        this,
        e.said || refusedFile(e) || failed("That file could not be read.", e)
      );
    }
  }

  /**
   * The setup as it is now, with Import last year's stamp. A setup that can't be read is said as
   * that, never as the files.
   */
  async setupToReview() {
    const season = this.setupNow && this.setupNow.season;
    try {
      return season
        ? await getLastYearToReview({
            seasonId: season.Id,
            campId: season[FIELD.Season.Camp]
          })
        : null;
    } catch (e) {
      throw this.setupUnreadError(e);
    }
  }

  /** A setup that couldn't be read, said as that (CORE-6.33, as Import a list says it). */
  setupUnreadError(e) {
    const unread = new Error("setup unread");
    unread.said = failed(
      `This ${this.terms.sIn("Season")}'s setup couldn't be read.`,
      e
    );
    return unread;
  }

  /**
   * Everything the review is worked out from, read in one go (CORE-6.33): the setup with its
   * stamp first, so a change made between the reads is refused needlessly, never missed; then
   * what the caller reads (between), the camp's remembered answers and what earlier imports
   * brought in. Null when a newer read began meanwhile: only the latest is used.
   */
  async reviewInputs(between) {
    const ticket = ++this.reviewRead;
    try {
      const setup = await this.setupToReview();
      if (between) {
        await between();
      }
      const from = setup || this.setupNow;
      const memory = await rememberedFor(from, ({ campId }) =>
        getAnswers({ campId })
      );
      const before = await this.importedBefore(from && from.season);
      return ticket === this.reviewRead ? { setup, memory, before } : null;
    } catch (e) {
      // Whatever failed, a read a newer one overtook is not said: that one is (CORE-6.33).
      e.overtaken = ticket !== this.reviewRead;
      throw e;
    }
  }

  /** What one read gave, taken in together: the setup, its stamp, answers and earlier imports. */
  takeInputs({ setup, memory, before }) {
    this.reviewSetup = setup;
    this.setupUnread = false;
    if (this.unreadSaid && this.error === this.unreadSaid) {
      // Read now: a refusal is said as it was (CORE-6.33), anything else goes.
      this.error = this.refusedSaid;
    }
    this.unreadSaid = null;
    this.refusedSaid = null;
    if (memory.unread) {
      // Said, never carried on with in silence: every question is asked again (CORE-6.1).
      this.error = saidWithCode(ANSWERS_UNREAD, memory.unread);
    }
    this.remembered = { ...memory.answers };
    this.rememberedNotes = memory.notes;
    this.savedRows = memory.rows;
    this.imported = before.untouched || [];
    this.inUse = before.inUse || {};
    this.versionUses = before.versionUses || {};
    if (before.unread) {
      // Without it, everything the camp has is asked about and nothing is listed: never changed.
      this.error = failed(
        "What earlier imports brought in couldn't be read.",
        before.unread
      );
    }
  }

  /**
   * The review read again and worked out from what it read, with every answer kept (CORE-6.33).
   * Add waits meanwhile; a read that fails keeps it waiting, and is thrown.
   */
  async reviewedAgain() {
    this.rereads++;
    try {
      const read = await this.reviewInputs();
      if (read && this.review) {
        this.takeInputs(read);
        this.review = {
          ...this.review,
          memory: { savedRows: this.savedRows, remembered: this.remembered }
        };
        this.change({});
      }
    } catch (e) {
      if (!e.overtaken) {
        // Not read, or not worked out from what was read: Add waits for a read that is, and
        // what is said (worked out once, one support code) goes when one is (CORE-6.33).
        this.setupUnread = true;
        e.shown = e.said || failed("This file can't be added yet.", e);
        this.unreadSaid = e.shown;
      }
      throw e;
    } finally {
      this.rereads--;
    }
  }

  /**
   * The files read: what the review is worked out from (read again if the page handed over
   * another setup meanwhile), then the page. between: what the caller reads after the stamp.
   */
  async startReview(between, start = ++this.reviewStarts) {
    let read;
    try {
      read = await this.reviewInputs(between);
    } catch (e) {
      if (start !== this.reviewStarts) {
        // Other files, Resume or Start again meanwhile: that start answers, its failures too.
        return false;
      }
      if (e.overtaken) {
        // The page handed over another setup while this one was read: read again from that one.
        return this.startReview(between, start);
      }
      throw e;
    }
    if (start !== this.reviewStarts) {
      // Other files were chosen, or Resume pressed, meanwhile: that start answers instead.
      return false;
    }
    if (!read) {
      // The page handed over another setup meanwhile: the review starts from that one.
      return this.startReview(between, start);
    }
    this.takeInputs(read);
    this.openKind = null;
    this.openReadAs = null;
    this.autoSaid = "";
    // MEMO-5.1: a steady pattern that a name is a fixed activity fills in its kind question,
    // listed under "Auto-applied" with Undo. Same answers, same file, same result.
    this.review = reviewStarted(
      { ...this.flowInput, layouts: {} },
      { savedRows: this.savedRows, remembered: this.remembered }
    );
    const n = this.autoCount;
    if (n) {
      this.autoSaid = `${n} ${n === 1 ? "answer" : "answers"} auto-applied from earlier answers.`;
    }
    return true;
  }

  /** The review with the setup and the camp's words as the screen has them now. */
  get currentReview() {
    return { ...this.review, input: this.flowInput };
  }

  /** The review after a change (./flow.js reviewChanged): layouts, askAgain, answers or marks. */
  change(change) {
    this.review = reviewChanged(this.currentReview, change);
  }

  /** The person's own answers: theirs from then on, not filled in on their own. */
  answer(answers) {
    this.change({ answers });
  }

  /** The answers filled in on its own and still standing, as rows for "Auto-applied". */
  get autoRows() {
    if (!this.proposal) {
      return [];
    }
    const byId = new Map(
      questionCards(this.proposal, this.terms, this.answers).map((c) => [
        c.id,
        c
      ])
    );
    return Object.keys(this.autoApplied)
      .filter(
        (id) => byId.has(id) && this.answers[id] === this.autoApplied[id].value
      )
      .sort()
      .map((id) => {
        const card = byId.get(id);
        const option = card.options.find((o) => o.value === this.answers[id]);
        return {
          id,
          title: card.title,
          name: card.subject || card.title,
          undoLabel: `Undo ${card.subject || card.title}`,
          answer: option ? option.label : this.answers[id],
          text: this.autoApplied[id].text
        };
      });
  }
  get hasAuto() {
    return this.autoRows.length > 0;
  }
  get autoCount() {
    return this.autoRows.length;
  }

  /** Undo for this import (MEMO-5.1): the question is asked again; nothing is forgotten. */
  undoAuto(ids) {
    const names = this.autoRows
      .filter((r) => ids.includes(r.id))
      .map((r) => r.name);
    this.change({ askAgain: ids });
    if (names.length) {
      this.autoSaid = `Undone: ${names.join(", ")}. Asked again.`;
    }
  }

  /** The names whose kind was auto-applied and still stands, for the marks where they show. */
  get autoNames() {
    return new Set(this.autoRows.map((r) => r.name));
  }
  handleUndoAuto(event) {
    const id = event.currentTarget.dataset.id;
    this.undoAuto([id]);
    this.focusNext = { question: id };
  }
  handleUndoAllAuto() {
    const ids = this.autoRows.map((r) => r.id);
    this.undoAuto(ids);
    this.focusNext = ids.length ? { question: ids[0] } : null;
  }

  /**
   * The questions an earlier import left open, answered now (INGEST-5.5): its files as it read
   * them, with every answer the camp gave, so only those questions are left; Add saves what
   * their answers bring in, as a second import of the same files (INGEST-5.7).
   */
  @api
  async resume(importId) {
    this.handleStartAgain();
    this.stage = "reading";
    try {
      // The import's files are read after the stamp, as the rest of the review is.
      const started = await this.startReview(async () => {
        this.files = JSON.parse(await getOpenFiles({ importId }));
      });
      if (!started) {
        return;
      }
      this.stage = "review";
      const open = this.cards.find((c) => !c.answered);
      this.focusNext = open ? { question: open.id } : { after: null };
    } catch (e) {
      this.stage = "pick";
      this.files = [];
      this.error = e.said || failed("Those questions could not be opened.", e);
    }
  }

  /**
   * What earlier imports brought in and no one changed since; none if it cannot be read, and the
   * screen says so (nothing is then listed as not in these files).
   */
  async importedBefore(season) {
    if (!season) {
      return {};
    }
    try {
      return (await getImported({ seasonId: season.Id })) || {};
    } catch (e) {
      // Said by the read that is used (takeInputs), never by one a newer read overtook.
      return { unread: e };
    }
  }

  handleFileInput(event) {
    this.readFiles(event.target.files);
  }

  handleChoose() {
    this.template.querySelector('input[data-id="files"]').click();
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
    this.readFiles(droppedFiles(event));
  }

  // ---------- the proposal ----------

  /** What the review is worked out from (./flow.js): the files, setup, words and choices. */
  get flowInput() {
    return {
      files: this.files,
      setup: this.setup,
      terms: this.terms,
      layouts: this.layouts,
      imported: this.imported,
      inUse: this.inUse,
      versionUses: this.versionUses
    };
  }

  proposalWith(answers) {
    return proposalWith(this.flowInput, answers);
  }

  // The review's parts, as the page shows them; none before files are read.
  get proposal() {
    return this.review ? this.review.proposal : null;
  }
  get answers() {
    return this.review ? this.review.answers : {};
  }
  get layouts() {
    return this.review ? this.review.input.layouts : {};
  }
  // What Shoresh filled in on its own in this import (MEMO-5.1), by question id.
  get autoApplied() {
    return this.review ? this.review.autoApplied : {};
  }
  // The plan as it stands (what Add would save), for the counts; null until it can be made.
  get plan() {
    return this.review ? this.review.plan : null;
  }
  /**
   * Why the plan Add would save couldn't be worked out: the review says so where the counts
   * would be, with a support code, for as long as Add is off for it: never a greyed Add with no
   * reason.
   */
  get planError() {
    return this.review ? this.review.planError : null;
  }
  // The proposal as Add saves it, the questions that can wait left out (INGEST-5.5).
  get kept() {
    return this.review ? this.review.kept : null;
  }

  get foundNothing() {
    return foundNothing(this.proposal, this.answers);
  }

  /** Every question, in the engine's order (the file's names first, then held ones, the rest). */
  get cards() {
    if (!this.proposal) {
      return [];
    }
    const cards = questionCards(this.proposal, this.terms, this.answers);
    const suggestions = this.suggestionsOf(cards);
    return cards.map((card) => this.cardView(card, suggestions[card.id]));
  }

  /**
   * What a pattern in the camp's answers suggests for each question (MEMO-6.5): pre-selected,
   * still asked. From the answers as read before this import, so it stays while answering.
   */
  suggestionsOf(cards) {
    return suggestionsFor(cards, this.savedRows, this.remembered);
  }

  /** What a card filled in on its own says (MEMO-5.1), or "". */
  autoNote(card) {
    const auto = this.autoApplied[card.id];
    return auto && card.answer === auto.value ? auto.text : "";
  }

  cardView(card, suggestion) {
    const chosen = card.options.find((o) => o.value === card.answer);
    const suggested = !chosen && suggestion ? suggestion.value : null;
    return {
      ...card,
      answered: !!chosen,
      open: !chosen,
      className: chosen
        ? "row scheduler-raised"
        : "row row_look scheduler-raised",
      fromMemory: !!chosen && this.remembered[card.id] === card.answer,
      memoryNote: this.rememberedNotes[card.id] || "Answered as before",
      autoText: this.autoNote(card),
      suggested: !!suggested,
      suggestedText: suggested ? suggestion.text : "",
      // A program or a division: a dropdown in the row.
      value: chosen ? card.answer : null,
      comboOptions: card.options.map((o) => ({
        label: o.label,
        value: o.value
      })),
      placeholder: card.placeholder || "Choose",
      options: card.options.map((o) => {
        const pressed = o.value === card.answer;
        let className = pressed
          ? "scheduler-item choice scheduler-raised"
          : "scheduler-item choice";
        if (o.value === suggested) {
          className += " choice_suggested";
        }
        return {
          ...o,
          key: `${card.id}::${o.value}`,
          pressed: pressed ? "true" : "false",
          className
        };
      })
    };
  }

  get labels() {
    const t = this.terms;
    return {
      programs: `${t.pFirst("Program")} for These ${t.pFirst("Group")}`,
      electives: t.p("ElectiveSet"),
      units: `${t.s("Division")} for Each New ${t.s("Group")}`,
      locations: t.pFirst("Location")
    };
  }

  /**
   * Needs a look: every question, one raised row each, marked until it is answered. A
   * program or division Shoresh could choose itself (preselected) is not a question: it is
   * listed under its own heading below, where it can still be changed.
   */
  get questionRows() {
    return this.cards.filter((c) => !(c.select && c.preselected) && !c.flag);
  }
  /**
   * Electives read from the file (slice E9): each set as read, with its one escape, "Not
   * electives" (desktop: a flag, never a question). Listed with the choices Shoresh made itself.
   */
  get electiveRows() {
    return this.cards.filter((c) => c.flag);
  }
  get hasElectiveRows() {
    return this.electiveRows.length > 0;
  }
  get programChoices() {
    return this.cards.filter((c) => c.select === "program" && c.preselected);
  }
  get hasProgramChoices() {
    return this.programChoices.length > 0;
  }
  get unitChoices() {
    // A division of one is listed under "Read as" instead (review.md INGEST-5.3).
    const ownDivision = new Set(
      (this.proposal ? this.proposal.notes : [])
        .filter((n) => n.type === "ownDivision")
        .map((n) => n.id)
    );
    return this.cards.filter(
      (c) => c.select === "division" && c.preselected && !ownDivision.has(c.id)
    );
  }

  // ---------- read as (review.md, INGEST-5) ----------

  /** What Shoresh read without asking, grouped, as counts that open into their lines. */
  get readAsTiles() {
    if (!this.proposal) {
      return [];
    }
    return readAsGroups(this.proposal, this.terms, this.cards).map((g) => {
      const open = g.key === this.openReadAs;
      // Under the tile's number, the words without it, as Comes in's tiles ("9", "Activities"),
      // never "9", "9 activities" (UX pass 2026-11-10).
      const words = g.label.replace(/^\d+\s+/, "");
      return {
        ...g,
        spoken: g.label,
        words: words.charAt(0).toUpperCase() + words.slice(1),
        expanded: open ? "true" : "false",
        className: open
          ? "tile tile_button scheduler-raised tile_open"
          : "tile tile_button scheduler-raised",
        lines: g.lines.map((line) => ({
          ...line,
          auto:
            !!this.autoApplied[line.id] &&
            this.autoApplied[line.id].value === line.answer,
          comboOptions: line.options.map((o) => ({
            label: o.label,
            value: o.value
          })),
          options: line.options.map((o) => {
            const pressed = o.value === line.answer;
            return {
              ...o,
              key: `${line.id}::${o.value}`,
              pressed: pressed ? "true" : "false",
              className: pressed
                ? "scheduler-item choice scheduler-raised"
                : "scheduler-item choice"
            };
          })
        }))
      };
    });
  }
  get hasReadAs() {
    return this.readAsTiles.length > 0;
  }
  get openReadAsGroup() {
    return this.readAsTiles.find((g) => g.key === this.openReadAs) || null;
  }

  handleReadAsTile(event) {
    const key = event.currentTarget.dataset.readAs;
    this.openReadAs = this.openReadAs === key ? null : key;
  }

  /** A one-click change: the line may move to another group, which opens with the cursor kept. */
  handleReadAs(event) {
    const key = event.currentTarget.dataset.key;
    const [id, value] = key.split("::");
    this.answer({ [id]: value });
    const moved = this.readAsTiles.find((g) =>
      g.lines.some((line) => line.id === id)
    );
    if (moved) {
      this.openReadAs = moved.key;
    }
    this.focusNext = { key };
  }
  get hasUnitChoices() {
    return this.unitChoices.length > 0;
  }
  get hasQuestions() {
    return this.questionRows.length > 0;
  }
  /**
   * Needs a look's count: the questions still open, so it drops as answers come in, and no
   * zero once all are answered (CORE-6.12).
   */
  get questionCount() {
    const left = this.questionRows.filter((c) => c.open).length;
    return left ? String(left) : "";
  }
  get openCount() {
    return this.cards.filter((c) => !c.answered).length;
  }
  /** Open questions Add cannot keep for later (no "Leave it out for now"): Add waits for them. */
  get mustAnswerCount() {
    return this.cards.filter((c) => !c.answered && !leaveable(c)).length;
  }

  handleAnswer(event) {
    const key = event.currentTarget.dataset.key;
    const [id, value] = key.split("::");
    this.answer({ [id]: value });
    if (this.foundNothing) {
      // INGEST-4.14: the only file left out: back to choosing a file, nothing imported.
      const names = this.files.map((f) => f.name).join(", ");
      this.handleStartAgain();
      this.error = `${names}: left out, so nothing was imported.`;
      return;
    }
    // The choice stays, pressed; if the answer took its row away, on to the next open question.
    this.focusNext = { key, after: id };
  }

  handleChoice(event) {
    this.answer({ [event.target.dataset.id]: event.detail.value });
  }

  // ---------- what comes in ----------

  get comingInTiles() {
    const autoNames = this.autoNames;
    return comingIn(this.plan, this.terms, this.setup).map((tile) => {
      const auto = tile.names.filter((name) => autoNames.has(name)).length;
      return {
        ...tile,
        autoLabel: auto ? `${auto} auto-applied` : "",
        spoken: auto ? `${tile.spoken}, ${auto} auto-applied` : tile.spoken,
        expanded: tile.key === this.openKind ? "true" : "false",
        className:
          tile.key === this.openKind
            ? "tile tile_button scheduler-raised tile_open"
            : "tile tile_button scheduler-raised"
      };
    });
  }
  get hasComingIn() {
    return this.comingInTiles.length > 0;
  }
  get addCount() {
    return total(this.comingInTiles);
  }

  /** A tile opens into its names, and closes again (one open at a time). */
  handleTile(event) {
    const kind = event.currentTarget.dataset.tile;
    this.openKind = this.openKind === kind ? null : kind;
  }

  get openTile() {
    const tile = this.comingInTiles.find((x) => x.key === this.openKind);
    return tile
      ? {
          ...tile,
          nameItems: tile.names.map((name, i) => ({
            key: `${i}|${name}`,
            name,
            auto: this.autoNames.has(name)
          }))
        }
      : null;
  }

  // ---------- the files ----------

  get hasFiles() {
    return this.files.length > 0 && !this.isPick;
  }
  get firstFileName() {
    return this.files.length ? this.files[0].name : "";
  }
  get moreFiles() {
    return this.files.length > 1 ? this.files.length - 1 : 0;
  }

  get fileRows() {
    const words = layoutWords(this.terms);
    const byFile = new Map();
    for (const page of this.proposal ? this.proposal.reading.pages : []) {
      if (!byFile.has(page.file)) {
        byFile.set(page.file, []);
      }
      byFile.get(page.file).push(page);
    }
    return [...byFile].map(([file, pages]) => {
      const layouts = new Set(pages.map((p) => p.layout));
      const layout = layouts.size === 1 ? pages[0].layout : "";
      // Unclear until the director picks a layout for it.
      const unsure =
        pages.some((p) => !p.confident) &&
        !pages.some((p) => this.layouts[p.key]);
      return {
        file,
        layout,
        unsure,
        className: unsure
          ? "row row_look scheduler-raised"
          : "row scheduler-raised",
        layoutLabel: `Layout of ${file}`,
        pageCount: pages.length === 1 ? "1 page" : `${pages.length} pages`,
        options: LAYOUTS.map((value) => ({ label: words[value], value }))
      };
    });
  }

  handleLayout(event) {
    this.change({
      layouts: { [event.target.dataset.file]: event.detail.value }
    });
  }

  // ---------- places, deleted, noted, notes ----------

  get places() {
    return this.proposal
      ? this.proposal.offeredPlaces.map((p) => ({
          ...p,
          usedByText: p.usedBy.join(", "),
          fromMemory: p.ticked && this.remembered[p.id] === "add",
          memoryNote: this.rememberedNotes[p.id] || "Answered as before"
        }))
      : [];
  }
  get hasPlaces() {
    return this.places.length > 0;
  }

  handlePlace(event) {
    // INGEST-2.33: a place ticked before (remembered) stays out once unticked.
    this.change({
      marks: {
        [event.target.dataset.id]: event.target.checked ? "add" : "leave"
      }
    });
  }

  /**
   * What the camp deleted before and this import leaves out (Greg, decision 45), each with
   * Bring back. A place brought back is ticked, as the director means to add it.
   */
  get deletedItems() {
    const t = this.terms;
    return ((this.proposal && this.proposal.deleted) || []).map((item) => {
      const detail = `${t.sIn(item.kind)}${item.program ? ` · ${item.program}` : ""}`;
      return {
        ...item,
        detail,
        place: item.kind === "Location" ? `place|${item.name}` : "",
        bringBackLabel: `Bring Back ${item.name}, ${detail}`
      };
    });
  }
  get hasDeleted() {
    return this.deletedItems.length > 0;
  }

  handleBringBack(event) {
    const { key, placeAnswer } = event.currentTarget.dataset;
    const keysBefore = this.deletedItems.map((item) => item.key);
    const openBefore = new Set(this.openIds());
    const answers = { [key]: BRING_BACK };
    if (placeAnswer) {
      answers[placeAnswer] = "add";
    }
    this.change({ marks: answers });
    // The clicked button is gone with the item (WCAG 2.4.3): to the question it opened (its
    // division, its program, its kind), else the next Bring back, else Add.
    const opened = this.openIds().find((id) => !openBefore.has(id));
    this.focusNext = opened
      ? { question: opened }
      : {
          bringBack: nextKeyOf(
            keysBefore,
            key,
            this.deletedItems.map((item) => item.key)
          )
        };
  }

  /** The questions still open, in the order shown. */
  openIds() {
    return this.cards.filter((c) => !c.answered).map((c) => c.id);
  }

  get notedList() {
    const list = this.proposal
      ? foundLists(this.proposal, this.terms).find((l) => l.key === "noted")
      : null;
    return list ? list.items : [];
  }
  get hasNoted() {
    return this.notedList.length > 0;
  }
  get notSetUpCount() {
    return this.notedList.length + this.deletedItems.length;
  }
  get hasNotSetUp() {
    return this.notSetUpCount > 0;
  }

  get notes() {
    // As Add saves it (INGEST-5.5): never a week or version the save won't add.
    const kept = this.kept || this.proposal;
    return kept ? importNotes(kept, this.terms) : [];
  }
  get hasNotes() {
    return this.notes.length > 0;
  }

  // ---------- last year's schedule ----------

  get versionRows() {
    const kept = this.kept || this.proposal;
    return (kept ? kept.versions : []).map((v) => {
      const mini = miniCells(v);
      const program = v.programName ? ` (${v.programName})` : "";
      return {
        key: v.key,
        name: v.name,
        weekName: `${v.weekName}${program}`,
        reviewLine: `Kept as a version, ${v.name}`,
        doneLine: `${v.weekName}${program}`,
        mini: mini.cells,
        miniStyle: `grid-template-columns: repeat(${Math.max(1, mini.columns)}, 1fr);`
      };
    });
  }
  get hasVersions() {
    return this.versionRows.length > 0;
  }

  // ---------- moving between steps ----------

  get isPick() {
    return this.stage === "pick" || this.stage === "reading";
  }
  get isReading() {
    return this.stage === "reading";
  }
  get isReview() {
    return this.stage === "review" || this.stage === "saving";
  }
  get isSaving() {
    return this.stage === "saving";
  }
  get isDone() {
    return this.stage === "done";
  }
  get dropClass() {
    return this.dragging ? "drop drop_over" : "drop";
  }
  get fileNames() {
    return this.files.map((f) => f.name).join(", ");
  }

  /** The main button says what happens (flow.js saveLabel). */
  get saveLabel() {
    return saveLabel(this.openCount, this.mustAnswerCount, this.addCount);
  }
  get saveDisabled() {
    return (
      this.isSaving ||
      this.mustAnswerCount > 0 ||
      !this.plan ||
      this.rereads > 0 ||
      this.setupUnread
    );
  }

  handleStartAgain() {
    this.stage = "pick";
    this.focusNext = { selector: "[data-heading]" };
    this.undone = null;
    this.files = [];
    this.review = null;
    this.openKind = null;
    this.openReadAs = null;
    this.imported = [];
    this.inUse = {};
    this.versionUses = {};
    this.reviewSetup = null;
    this.reviewRead++;
    this.reviewStarts++;
    this.setupUnread = false;
    this.unreadSaid = null;
    this.refusedSaid = null;
    this.savedOpen = [];
    this.savedPlan = null;
    this.autoSaid = "";
    this.error = null;
  }

  handleClose() {
    if (this.isDone) {
      // The next visit starts from the files again.
      this.handleStartAgain();
    }
    this.dispatchEvent(new CustomEvent("close"));
  }

  async handleSave() {
    this.stage = "saving";
    this.error = null;
    let sent = false;
    const notSaved = (e) =>
      saveFailed("Nothing was saved.", e, {
        sent,
        whether: "the import was saved",
        look: "Look at Roots before adding these files again."
      });
    try {
      // The files as read go with open questions, so they can be answered later.
      const plan = reviewSavePlan(this.currentReview);
      if (!plan) {
        throw new Error("The plan could not be made.");
      }
      sent = true;
      this.result = await savingNow(
        this,
        saveSetup({
          plan: JSON.stringify({
            ...plan,
            seen: (this.reviewSetup && this.reviewSetup.seen) || null
          })
        }),
        {
          work: `import ${this.setup.season.Id} ${this.fileNames}`,
          done: () => "Imported.",
          failed: notSaved
        }
      );
      this.savedPlan = plan;
      this.savedOpen = plan.open;
      this.stage = "done";
      // To what was added; an import that added nothing has no such heading.
      this.focusNext = {
        selector: this.hasAdded ? '[data-id="done"]' : "[data-heading]"
      };
      this.dispatchEvent(new CustomEvent("imported"));
    } catch (e) {
      this.stage = "review";
      if (changedSinceOpened(e)) {
        // The review is worked out again from the setup as it is now (CORE-6.33), and the page
        // reads the season again, as after a save. Not read: said as that, never as shown.
        const unread = await this.reviewedAgain().then(
          () => null,
          (reason) => reason
        );
        this.dispatchEvent(new CustomEvent("imported"));
        // The refusal's own words, said now or once a later read shows the setup as it is.
        this.refusedSaid = notSaved(e);
        // This read failed, or a newer one did and Add waits for it: not shown as it is now, so
        // never said as shown; what couldn't be done instead.
        const notRead =
          unread && !unread.overtaken
            ? unread.shown
            : this.setupUnread && this.unreadSaid;
        if (notRead) {
          this.error = `Nothing was saved. ${notRead.replace(/^Nothing was saved\. /, "")}`;
          this.unreadSaid = this.error;
          return;
        }
        this.error = this.refusedSaid;
        if (!this.rereads) {
          // Said now and shown as it is: nothing left for a later read to bring back.
          this.refusedSaid = null;
        }
        return;
      }
      this.error = notSaved(e);
    }
  }

  // ---------- after saving ----------

  /** INGEST-5.15: last year's schedule, kept as a version, opens on Saved versions. */
  handleToVersions() {
    // Leaving the done page: the next visit starts from the files, as Close does.
    this.handleStartAgain();
    this.dispatchEvent(
      new CustomEvent("navigate", { detail: { screen: "schedules" } })
    );
  }

  get addedTiles() {
    return countTiles(
      withoutHolders(this.result && this.result.added, this.savedPlan),
      this.terms
    );
  }
  get hasAdded() {
    return this.addedTiles.length > 0;
  }
  get changedTiles() {
    return countTiles(this.result && this.result.changed, this.terms);
  }
  /** WEEK-2.7: how the weeks followed a program's new days, or why they couldn't. */
  get weeksFollowed() {
    return (this.result && this.result.weeksFollowed) || null;
  }
  get changedTotal() {
    return total(this.changedTiles);
  }
  get hasChanged() {
    return this.changedTiles.length > 0;
  }
  get unplaced() {
    return this.proposal ? unplacedLines(this.proposal, this.terms) : [];
  }
  get unplacedTitle() {
    const n = this.unplaced.reduce((sum, line) => sum + line.count, 0);
    return `${n} ${n === 1 ? "placement is" : "placements are"} not in last year's version`;
  }
  get hasUnplaced() {
    return this.unplaced.length > 0;
  }
  get leftOutLines() {
    return this.cards
      .filter((c) => c.answer === LEAVE_OUT)
      .map((c) => ({ key: c.id, text: c.subject }));
  }
  get hasLeftOut() {
    return this.leftOutLines.length > 0;
  }
  /** Updates the server left out: changed by hand since the files were read (INGEST-5.7). */
  get leftAsIsLines() {
    return ((this.result && this.result.leftAsIs) || []).map((name) => ({
      key: name,
      text: `${name} was changed since you opened the files; it was left as it is.`
    }));
  }
  get hasLeftAsIs() {
    return this.leftAsIsLines.length > 0;
  }
  /** Open questions that did not fit with the import (INGEST-5.5). */
  get notKeptLine() {
    const n = (this.result && this.result.openNotKept) || 0;
    if (!n) {
      return null;
    }
    return `${n} more ${n === 1 ? "question" : "questions"} will be asked next time you import these files.`;
  }

  /** The questions kept for later: they wait on Roots (INGEST-5.5). */
  get laterLines() {
    return this.savedOpen.map((q) => ({ key: q.key, text: q.title }));
  }
  get hasLater() {
    return this.laterLines.length > 0;
  }
  get hasLaterSection() {
    return this.hasLater || !!this.notKeptLine;
  }
  get laterTitle() {
    const n = this.laterLines.length;
    return `${n} import ${n === 1 ? "question" : "questions"} left`;
  }
  get removedTiles() {
    return countTiles(this.result && this.result.removed, this.terms);
  }
  get hasRemoved() {
    return this.removedTiles.length > 0;
  }

  // ---------- not in the new file (review.md INGEST-5.8) ----------

  /** What an earlier import brought in and these files lack: each Keep (pressed) or Remove. */
  get missingRows() {
    const t = this.terms;
    return ((this.proposal && this.proposal.missing) || []).map((m) => ({
      ...m,
      // Still used by something else: kept, with why, and no Remove.
      detail: m.inUse
        ? `${m.inUse}, so it stays`
        : `${t.sIn(m.kind)}${m.program ? ` · ${m.program}` : ""}${
            m.alsoOut.length
              ? ` · also taken out of ${m.alsoOut.join(", ")}`
              : ""
          }`,
      options: (m.inUse
        ? []
        : [
            { value: "keep", label: "Keep" },
            { value: "remove", label: "Remove" }
          ]
      ).map((o) => {
        const pressed = o.value === m.answer;
        return {
          ...o,
          spoken: `${o.label} ${m.name}`,
          key: `${m.key}::${o.value}`,
          pressed: pressed ? "true" : "false",
          className: pressed
            ? "scheduler-item choice scheduler-raised"
            : "scheduler-item choice"
        };
      })
    }));
  }
  get hasMissing() {
    return this.missingRows.length > 0;
  }

  handleMissing(event) {
    const key = event.currentTarget.dataset.key;
    const [id, value] = key.split("::");
    this.change({ marks: { [id]: value } });
    this.focusNext = { key };
  }
  get canUndo() {
    return (
      !!(this.result && this.result.importId) && !this.undone && !this.undoing
    );
  }

  async handleUndo() {
    const files =
      this.files.length > 1 ? `${this.files.length} files` : this.fileNames;
    const ok = await this.askFirst(undoImportQuestion(files));
    if (!ok || this.undoing) {
      return;
    }
    this.undoing = true;
    const notUndone = (e) =>
      saveFailed("That import could not be undone.", e, {
        whether: "the import was undone"
      });
    const undone = (result) =>
      undoMessage(
        result,
        this.addedTiles.map((tile) => tile.spoken)
      );
    try {
      this.undone = undone(
        await savingNow(this, undoImport({ importId: this.result.importId }), {
          work: `undo import ${this.result.importId}`,
          done: undone,
          failed: notUndone
        })
      );
      // Undo is gone from the rail: the cursor goes to Done.
      this.focusNext = { selector: '[data-id="continue"]' };
      this.dispatchEvent(new CustomEvent("imported"));
    } catch (e) {
      this.error = notUndone(e);
    } finally {
      this.undoing = false;
    }
  }

  // The question open (c-ask): { heading, lines, confirmLabel, tone }, or null.
  ask = null;
  askFocus = null;
  answerAsk = null;

  /**
   * Shows a question (c-ask) and waits for the answer: true for yes. Focus goes back to
   * where it was when it closes (WCAG 2.4.3).
   */
  askFirst(question) {
    this.askFocus = this.template.activeElement;
    this.ask = question;
    return new Promise((resolve) => {
      this.answerAsk = resolve;
    });
  }

  handleAskAnswer(event) {
    const resolve = this.answerAsk;
    const back = this.askFocus;
    this.ask = null;
    this.answerAsk = null;
    this.askFocus = null;
    if (back && typeof back.focus === "function") {
      back.focus();
    }
    if (resolve) {
      resolve(event.detail.yes);
    }
  }
}
