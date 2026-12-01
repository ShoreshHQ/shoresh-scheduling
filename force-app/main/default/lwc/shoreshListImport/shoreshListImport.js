import { LightningElement, api } from "lwc";
import saveList from "@salesforce/apex/ImportController.saveList";
import saveWorkbook from "@salesforce/apex/ImportController.saveWorkbook";
import getSetupToReview from "@salesforce/apex/ImportController.getSetupToReview";
import { FIELD } from "c/shoreshSchema";
import getAnswers from "@salesforce/apex/ImportController.getAnswers";
import undoImport from "@salesforce/apex/ImportController.undoImport";
import {
  BRING_BACK,
  LEAVE_OUT,
  campFirstDay,
  clockText,
  FILE_TYPES,
  isReadable,
  undoImportQuestion,
  undoMessage,
  programDays,
  WEEKDAYS,
  readImportFile,
  pastedCells,
  PASTED,
  refusedFile,
  nextKeyOf
} from "c/shoreshImportEngine";
import {
  CHANGE,
  KEEP,
  UNUSED,
  changeAllCounts,
  changeAllLabel,
  listPlan,
  listProposal,
  questionCards,
  rainAddKey,
  saveCounts,
  saveListLabel,
  waitingFor,
  listRows,
  workbookCards,
  workbookPlan,
  workbookProposal,
  workbookWaiting,
  seededLines
} from "c/shoreshLists";
import { screenLabels } from "c/shoreshScreens";
import { readChoices } from "c/shoreshChoicesReader";
import {
  closeRefusal,
  failed,
  floatRefusal,
  reasonOf,
  saidWithCode,
  saveFailed
} from "c/shoreshErrors";
import { ANSWERS_UNREAD, rememberedFor } from "c/shoreshRemembered";
import { suggestionsFor, withLearning } from "c/shoreshPatterns";
import { downloadWorkbook, fileNameOf, loadSheetJs } from "c/shoreshDownload";
import { ShowToastEvent } from "lightning/platformShowToastEvent";
import { importTable } from "./table";

// What a camp workbook saves that has no camp word of its own (part D), in the camp's words.
const OWN_WORDS = {
  CampLabel: () => ["camp word", "camp words"],
  WeekException: (t) => [`${t.sIn("Week")} off`, `${t.pIn("Week")} off`]
};

/**
 * "Import a list" on a setup screen (slice 4c): choose an Excel or CSV file, see which column is
 * which, answer the questions, Keep or Change each difference, then save it all at once. Nothing
 * is saved before "Save". Every answer runs the list again (c/shoreshLists), so what is shown is
 * always what will be saved.
 *
 * Opened on a setup screen's rail, it takes the rail's place ("Import a list", the file, Cancel
 * and the button that says what saving does) and, while the file is reviewed, the table's: the
 * file's rows laid into the screen's own table (./table.js; Greg's decision 56). It tells the
 * page with listopen { open, review }, so the page puts its own rail and table away.
 *
 * With workbook (Roots, slice 4c part D) it imports the camp workbook instead: every sheet, in
 * one review, one save, and one Undo, each sheet's list shown as its own section.
 *
 * screenKey: which list (activities, locations, electives, ...); setup: the season setup;
 * terms: the camp's words. Fires: imported (after a save or an Undo, so the page reloads the
 * season); bringinchoices (on the Electives list, after a file of camper choices: the director
 * chose to go to Bring in choices, where the set, week and schedule are chosen before the file).
 */
/**
 * Whether a file is camper choices (one or more campers with choices read from it), which the
 * Electives list doesn't read: that file is brought in on Bring in choices (plan §6.2; desktop
 * ElectiveSetDetail.jsx runImport, "That file is camper preferences, not offerings."). A file
 * the reader can't make sense of is not, so the list reads it as usual.
 */
function isChoicesFile(file, setup) {
  try {
    // ELECT-2.11: "Day 3" from this camp's first day, whatever season was read before.
    const reading = readChoices(file, { firstDay: campFirstDay(setup) });
    return reading.campers.length > 0 || reading.cantTellApart.length > 0;
  } catch {
    return false;
  }
}

/** The save was refused because someone else changed the setup since the review (CORE-6.29). */
function changedSince(error) {
  const body = error && error.body;
  return /^Changed by someone else since you opened/.test(
    (body && body.message) || ""
  );
}

export default class ShoreshListImport extends LightningElement {
  @api screenKey;
  /**
   * The season setup: the page's, except while a file is read and reviewed, when it is the setup
   * the review read with its stamp as it started (CORE-6.29), so the review is never worked out
   * from a setup older than the stamp its save carries.
   */
  @api
  get setup() {
    const reviewing = ["reading", "review", "saving"].includes(this.stage);
    return reviewing && this.reviewSetup ? this.reviewSetup : this.setupNow;
  }
  set setup(value) {
    this.setupNow = value;
  }
  setupNow;
  // The setup the review read, with its stamp (seen), sent back with the save.
  reviewSetup = null;
  reviewSeen = null;

  /** The setup as it is now, with its stamp: read as a review starts, and after a change since. */
  async readSetupToReview() {
    const season = this.setupNow.season;
    this.reviewSetup = await getSetupToReview({
      seasonId: season.Id,
      campId: season[FIELD.Season.Camp]
    });
  }
  @api terms;
  @api workbook = false;
  /**
   * "rail": closed, it is two quiet items on a setup screen's rail; open, it takes the rail's
   * whole width under them (the host is marked list-open, which the page's rail wraps).
   */
  @api variant;
  /**
   * An archived season (WEEK-1.10): the list is downloaded but nothing is imported, so only
   * "Download this list" is offered.
   */
  @api readOnly = false;

  open = false;
  downloading = false;
  stage = "pick"; // pick | reading | review | saving | done
  file;
  sheet;
  answers = {};
  remembered = {};
  rememberedNotes = {};
  // The camp's remembered answers as read before this import's answers: the patterns' source.
  savedRows = [];
  proposal;
  // The floating refusal at the window's foot: one at a time on the page, and Close puts the
  // cursor back where it was (shoreshErrors floatRefusal).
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
  // Where the cursor goes at the next render: { card } (that card), { after } (the next question
  // still open after that one), or { selector }.
  focusNext = null;
  // The file being read, named in the status line.
  readingName = null;
  // On the Electives list, the name of a file chosen that is camper choices, else null.
  choicesFile = null;
  // Columns opened or closed by the director, per list; otherwise open only when one needs a look.
  columnsToggled = {};
  // What the page was last told (listopen), so it is told once per change.
  told = "closed";

  /** The screen was left (CampSetup): its floating refusal was about that visit, so it goes. */
  @api
  leave() {
    this.error = null;
  }

  /** The floating refusal is put away (the next change takes it away too; word walk W4). */
  handleCloseError() {
    closeRefusal(this, () =>
      this.template.querySelector('[data-heading], [data-id="open"]')
    );
  }

  renderedCallback() {
    this.tellPage();
    if (!this.focusNext) {
      return;
    }
    const next = this.focusNext;
    this.focusNext = null;
    let target = null;
    if (next.selector) {
      target = this.template.querySelector(next.selector);
    } else if (next.leaveOut) {
      target = [...this.template.querySelectorAll("button[data-leave]")].find(
        (el) => el.dataset.leave === next.leaveOut
      );
    } else if (next.bringBack !== undefined) {
      target = next.bringBack
        ? [...this.template.querySelectorAll("[data-deleted] button")].find(
            (el) => el.dataset.key === next.bringBack
          )
        : this.template.querySelector('[data-id="save"]');
    } else {
      const cards = this.cards;
      let id = next.card;
      if (next.after) {
        const at = cards.findIndex((c) => c.id === next.after);
        const open = [...cards.slice(at + 1), ...cards.slice(0, at + 1)].find(
          (c) => !c.answered
        );
        id = open ? open.id : null;
      }
      const card = id
        ? [...this.template.querySelectorAll("[data-card]")].find(
            (el) => el.dataset.card === id
          )
        : null;
      // The card's first choice; with every question answered, Save.
      target = card
        ? card.querySelector(
            "lightning-button, lightning-checkbox-group, lightning-input"
          )
        : this.template.querySelector('[data-id="save"]');
    }
    if (target && typeof target.focus === "function") {
      target.focus();
    }
  }

  /**
   * The page puts its rail away while this is open, and its table while a file is reviewed
   * (listopen { open, review }); told once per change.
   */
  tellPage() {
    const now = !this.open ? "closed" : this.isReview ? "review" : "open";
    if (now === this.told) {
      return;
    }
    this.told = now;
    this.dispatchEvent(
      new CustomEvent("listopen", {
        detail: { open: now !== "closed", review: now === "review" }
      })
    );
  }

  /** The files the picker offers: the ones this import reads (INGEST-1.5). */
  get fileTypes() {
    return FILE_TYPES.list.join(",");
  }

  /** What is happening, for the status line screen readers hear. */
  get statusText() {
    if (this.stage === "reading") {
      return `Reading ${this.readingName || "the file"}`;
    }
    if (this.stage === "saving") {
      return "Saving";
    }
    if (this.stage === "done") {
      return this.undone || "Saved";
    }
    return "";
  }

  // ---------- opening and reading ----------

  get screenName() {
    return screenLabels(this.terms)[this.screenKey];
  }
  get title() {
    return this.workbook ? "Import worksheet" : `Import ${this.screenName}`;
  }
  /** Roots has its own "Download worksheet". */
  get showDownload() {
    return !this.workbook;
  }
  get importable() {
    return !this.readOnly;
  }
  get openLabel() {
    return this.workbook ? "Import worksheet" : "Import a list";
  }

  get isRail() {
    return this.variant === "rail";
  }
  /** On a rail it lines up with the rail it replaces; elsewhere it is its own piece. */
  get panelClass() {
    return this.isRail ? "list-import list-import_rail" : "list-import";
  }

  /** Opened: the cursor goes to its heading; closed: back to the button that opened it. */
  handleOpen() {
    this.open = true;
    this.classList.add("list-open");
    this.reset();
    this.focusNext = { selector: "[data-heading]" };
  }

  /** The screen's list, in the layout "Import a list" reads (an empty list is the template). */
  async handleDownload() {
    if (this.downloading) {
      return;
    }
    this.downloading = true;
    try {
      await downloadWorkbook(
        this,
        [
          {
            name: this.screenName,
            rows: listRows(this.screenKey, this.setup, this.terms)
          }
        ],
        fileNameOf(`${this.screenName} - ${this.setup.season.Name}`)
      );
    } catch (e) {
      this.dispatchEvent(
        new ShowToastEvent({
          title: "The list could not be downloaded",
          message: reasonOf(e),
          variant: "error"
        })
      );
    } finally {
      this.downloading = false;
    }
  }

  get choicesFileText() {
    return `${this.choicesFile}: ${this.choicesFile === PASTED ? "those are" : "that file is"} camper choices, not ${this.terms.pIn("Elective")}.`;
  }

  /**
   * On to Bring in choices (plan §6.2), which asks for the set, week and schedule before the
   * file: the director chooses the file there.
   */
  handleBringInChoices() {
    this.handleClose();
    // The page puts the cursor on Bring in choices' heading, not back on Import a list.
    this.focusNext = null;
    this.dispatchEvent(new CustomEvent("bringinchoices"));
  }

  handleClose() {
    this.open = false;
    this.classList.remove("list-open");
    this.reset();
    this.focusNext = { selector: '[data-id="open"]' };
  }

  reset() {
    this.stage = "pick";
    this.columnsToggled = {};
    this.choicesFile = null;
    this.file = null;
    this.sheet = null;
    this.proposal = null;
    this.error = null;
    this.result = null;
    this.undone = null;
    // A new program's typed days belong to the file they answered, never the next one.
    this.drafts = {};
  }

  handleChoose() {
    this.template.querySelector('input[data-id="file"]').click();
  }

  handleFileInput(event) {
    this.readFile(event.target.files && event.target.files[0]);
    // The same file can be chosen again after a change to it.
    event.target.value = null;
  }

  async readFile(chosen) {
    if (!chosen) {
      return;
    }
    if (!isReadable(chosen.name)) {
      this.error = `${chosen.name}: Shoresh reads Excel (.xlsx, .xls) and CSV files.`;
      return;
    }
    await this.read(chosen.name, () =>
      readImportFile(chosen, () => loadSheetJs(this))
    );
  }

  /**
   * Cells copied from a spreadsheet (INGEST-1.6), pasted while Import a list waits for a file
   * (⌘V or Ctrl+V anywhere in it): read as a file is, into the same review.
   */
  handlePaste(event) {
    if (this.stage !== "pick") {
      return;
    }
    const text = event.clipboardData && event.clipboardData.getData("text");
    event.preventDefault();
    this.readPasted(text);
  }

  /** Paste cells: what was copied, read from the clipboard when the browser lets it. */
  async handlePasteButton() {
    let text;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      this.error =
        "Shoresh couldn't read what was copied. Paste with ⌘V or Ctrl+V.";
      return;
    }
    this.readPasted(text);
  }

  readPasted(text) {
    return this.read(
      "the pasted cells",
      async () => pastedCells(text || ""),
      "Those cells could not be read."
    );
  }

  async read(name, readIt, unread = "That file could not be read.") {
    this.error = null;
    this.choicesFile = null;
    this.reviewSetup = null;
    // Days and times typed for the last file's new rows are not this file's answers.
    this.drafts = {};
    this.readingName = name;
    this.stage = "reading";
    try {
      this.file = await readIt();
      if (
        this.screenKey === "electives" &&
        isChoicesFile(this.file, this.setup)
      ) {
        // Not read as offerings, and nothing saved: the director chooses where it goes.
        this.choicesFile = this.file.name;
        this.file = null;
        this.stage = "pick";
        this.focusNext = { selector: '[data-id="bring-in-choices"]' };
        return;
      }
      try {
        await this.readSetupToReview();
      } catch (e) {
        // A read, not the file: said as what couldn't be read.
        this.stage = "pick";
        this.error = failed(
          `This ${this.terms.sIn("Season")}'s setup couldn't be read.`,
          e
        );
        return;
      }
      this.answers = await this.rememberedAnswers();
      this.sheet = null;
      this.recompute();
      this.stage = "review";
    } catch (e) {
      this.stage = "pick";
      this.error = refusedFile(e) || failed(unread, e);
    }
  }

  /** Column choices and answers this camp gave before (Greg: remembered per camp and screen). */
  async rememberedAnswers() {
    const { answers, notes, rows, unread } = await rememberedFor(
      this.setup,
      ({ campId }) => getAnswers({ campId })
    );
    if (unread) {
      // Said, never carried on with in silence: every question is asked again (CORE-6.1).
      this.error = saidWithCode(ANSWERS_UNREAD, unread);
    }
    this.remembered = { ...answers };
    this.rememberedNotes = notes;
    this.savedRows = rows;
    return answers;
  }

  recompute() {
    this.reviewSeen = (this.setup && this.setup.seen) || null;
    if (this.workbook) {
      this.proposal = workbookProposal({
        file: this.file,
        setup: this.setup,
        terms: this.terms,
        labels: (this.setup && this.setup.labels) || [],
        answers: this.answers
      });
      return;
    }
    this.proposal = listProposal({
      screenKey: this.screenKey,
      file: this.file,
      sheet: this.sheet,
      setup: this.setup,
      terms: this.terms,
      answers: this.answers
    });
  }

  answer(id, value) {
    this.answers = { ...this.answers, [id]: value };
    this.recompute();
  }

  // ---------- the review ----------

  get isPick() {
    return this.stage === "pick" || this.stage === "reading";
  }
  get isReading() {
    return this.stage === "reading";
  }
  get isReview() {
    return this.stage === "review" || this.stage === "saving";
  }
  get isDone() {
    return this.stage === "done";
  }
  get fileName() {
    return this.file ? this.file.name : "";
  }

  get sheetOptions() {
    return ((this.proposal && this.proposal.sheets) || []).map((name) => ({
      label: name,
      value: name
    }));
  }
  get showSheetChoice() {
    return !this.workbook && this.sheetOptions.length > 1;
  }
  /** The sheet read: the one Shoresh picked, or the one the director chose. */
  get currentSheet() {
    return this.proposal ? this.proposal.sheet : null;
  }

  handleSheet(event) {
    this.sheet = event.detail.value;
    this.recompute();
  }

  /**
   * The review, part by part: one section for a screen's list; for a workbook, one per sheet
   * read (its name shown), and the sheets nothing reads.
   */
  get sections() {
    if (!this.proposal) {
      return [];
    }
    if (!this.workbook) {
      return [this.sectionOf(this.screenKey, "", this.proposal)];
    }
    const sections = this.proposal.sections.map((s) => {
      const section = this.sectionOf(
        s.key,
        s.label,
        s.extra ? { rows: s.rows } : s.proposal
      );
      // A workbook from another season: its weeks paired with this season's, by order.
      section.lists = (s.lists || [])
        .filter((list) => list.lines.length)
        .map((list) => ({
          key: `${s.key}-${list.key}`,
          heading: `${list.heading} (${list.lines.length})`,
          lines: list.lines.map((line, i) => ({
            key: `${list.key}-${i}`,
            text: line.pairing
          }))
        }));
      return section;
    });
    if (this.proposal.unused.length) {
      sections.push({
        ...this.sectionOf("unused", "Not read", { rows: [] }),
        unusedRows: this.proposal.unused.map(({ name, why }) => ({
          key: `unused-${name}`,
          text: why ? `“${name}” · ${why}` : `“${name}”`
        })),
        hasUnused: true,
        unusedHeading: `Sheets not read (${this.proposal.unused.length})`,
        hasTable: false
      });
    }
    return sections;
  }

  /** The lists' proposals (a workbook's extra sheets are rows only). */
  get proposals() {
    if (!this.proposal) {
      return [];
    }
    return this.workbook
      ? this.proposal.sections.map((s) => {
          return s.extra ? { rows: s.rows, term: s.term } : s.proposal;
        })
      : [this.proposal];
  }

  sectionOf(key, label, p) {
    const alsoAdd = this.alsoAddOf(p);
    const deletedRows = this.deletedRowsOf(p);
    const table = importTable(p, {
      setup: this.setup,
      // A camp workbook holds the whole camp: what it leaves as it is is counted, not drawn.
      showSame: !this.workbook,
      // A camp workbook's sheets lean on each other (an activity's new location is a row of
      // Locations), so a row left out of one would come back through the next: no Leave out.
      leaveOut: !this.workbook
    });
    const headings = p.mapping ? this.headingsOf(p) : [];
    // The columns open by themselves only when one needs a look (or one is missing).
    const needsLook =
      headings.some((h) => h.attention) ||
      !!(p.mapping && (p.mapping.missing.length || p.mapping.doubled.length));
    const toggled = this.columnsToggled[key];
    const columnsOpen = toggled === undefined ? needsLook : toggled;
    return {
      key: `section-${key}`,
      listKey: key,
      label,
      showLabel: !!label,
      // Under a workbook's sheet title (h4), a sheet's own headings are one level down.
      level: label ? "5" : "4",
      hasMapping: !!p.mapping,
      headings,
      columnOptions: p.mapping ? this.columnOptionsOf(p) : [],
      columnsOpen,
      columnsExpanded: String(columnsOpen),
      columnsMark: needsLook,
      alsoAdd,
      hasAlsoAdd: alsoAdd.length > 0,
      table,
      hasTable: table.sections.length > 0,
      sameText: table.same ? `${table.same} the same as here` : "",
      unusedRows: [],
      hasUnused: false,
      deletedRows,
      hasDeleted: deletedRows.length > 0,
      lists: []
    };
  }

  /** The file's columns, shown or put away (a needs-a-look heading opens them by itself). */
  handleColumnsToggle(event) {
    const key = event.currentTarget.dataset.list;
    const section = this.sections.find((s) => s.listKey === key);
    this.columnsToggled = {
      ...this.columnsToggled,
      [key]: !(section && section.columnsOpen)
    };
  }

  /** A new row's Leave out: pressed, it is left out of this import; again, it comes back. */
  handleLeaveOut(event) {
    const key = event.currentTarget.dataset.leave;
    const answers = { ...this.answers };
    if (answers[key] === LEAVE_OUT) {
      delete answers[key];
    } else {
      answers[key] = LEAVE_OUT;
    }
    this.answers = answers;
    this.recompute();
    // The same button, now pressed or not (WCAG 2.4.3).
    this.focusNext = { leaveOut: key };
  }

  columnOptionsOf(p) {
    return [
      { label: "Not used", value: UNUSED },
      ...p.screen.columns.map((c) => ({
        label: c.heading,
        value: c.key
      }))
    ];
  }

  /** Each heading in the file and the column it fills. */
  headingsOf(p) {
    return p.mapping.headings.map((h) => {
      const remembered =
        h.how === "chosen" && this.remembered[h.key] === this.answers[h.key];
      let note = "";
      if (h.how === "unknown") {
        note = "Not used";
      } else if (h.how === "notRead") {
        note = h.note;
      } else if (h.how === "clash") {
        note = "Not sure";
      } else if (remembered) {
        note = this.rememberedNotes[h.key] || "Answered as before";
      }
      const attention =
        h.how === "unknown" || h.how === "clash" || h.how === "notRead";
      return {
        key: h.key,
        text: h.text,
        attention,
        tagClass: attention ? "list-tag list-tag_attention" : "list-tag",
        value: h.column || UNUSED,
        note,
        className: attention
          ? "list-heading list-heading_attention"
          : "list-heading"
      };
    });
  }

  handleColumn(event) {
    this.answer(event.target.dataset.id, event.detail.value);
  }

  get cards() {
    if (!this.proposal) {
      return [];
    }
    const cards = this.workbook
      ? workbookCards(this.proposal, this.answers)
      : questionCards(this.proposal, this.terms, this.answers);
    const suggestions = this.suggestionsOf(cards);
    return cards.map((card) => {
      let chosen = card.options.find((o) => o.value === card.answer);
      if (!chosen && card.answer && card.daysQuestion) {
        chosen = { label: card.answer.split(",").join(", ") };
      } else if (!chosen && card.answer && card.timesQuestion) {
        const [start, end] = card.answer.split("-").map((hm) => {
          const [h, m] = hm.split(":").map(Number);
          return clockText(h * 60 + m);
        });
        chosen = { label: `${start}–${end}` };
      }
      return {
        ...card,
        answered: !!chosen,
        answerLabel: chosen ? chosen.label : "",
        fromMemory: !!chosen && this.remembered[card.id] === card.answer,
        memoryNote: this.rememberedNotes[card.id] || "Answered as before",
        suggestedText: suggestions[card.id] ? suggestions[card.id].text : "",
        // PROG-1.3: a new program starts on the days the camp's programs run, as Camp Setup's
        // new row does (Monday to Friday for the first).
        draftDays: this.draftDays(card.id),
        draftProblem: (this.drafts[card.id] || {}).problem || "",
        options: card.options.map((o) => ({
          ...o,
          key: `${card.id}::${o.value}`,
          // A pattern's suggestion (MEMO-6.5): marked, not chosen; the question is still open.
          variant:
            suggestions[card.id] && suggestions[card.id].value === o.value
              ? "brand-outline"
              : "neutral"
        })),
        className: chosen ? "list-card list-card_done" : "list-card"
      };
    });
  }
  /**
   * What a pattern in the camp's answers suggests for each question (MEMO-6.5): pre-selected,
   * still asked. From the answers as read before this import, so it stays while answering.
   */
  suggestionsOf(cards) {
    // A workbook's sheets are not marked (its save does not say which answers were suggested).
    return this.workbook
      ? {}
      : suggestionsFor(cards, this.savedRows, this.remembered);
  }

  /** Questions still to answer (the heading never shows an attention zero: answered cards fold). */
  get openCount() {
    return this.cards.filter((c) => !c.answered).length;
  }
  get hasCards() {
    return this.cards.length > 0;
  }
  handleCardAnswer(event) {
    const [id, value] = event.currentTarget.dataset.key.split("::");
    this.answer(id, value);
    // The clicked button is gone with the answer: on to the next open question (WCAG 2.4.3).
    this.focusNext = { after: id };
  }
  handleCardChange(event) {
    const id = event.currentTarget.dataset.id;
    const answers = { ...this.answers };
    delete answers[id];
    this.answers = answers;
    this.recompute();
    // The card opens again: the cursor goes to its first choice.
    this.focusNext = { card: id };
  }

  /**
   * What is added with the list because rows name it: ticked, and can't be unticked (Greg, #4).
   */
  alsoAddOf(p) {
    const t = this.terms;
    const add = p.alsoAdd || {};
    const words = { location: "Location", locationType: "LocationType" };
    const lines = [];
    ["locationType", "location"].forEach((ref) => {
      (add[ref] || []).forEach((name) => {
        lines.push({
          key: `${ref}:${name}`,
          label: `${name} · ${t.sIn(words[ref])}`,
          checked: true,
          canUntick: false
        });
      });
    });
    (add.program || []).forEach((item) => {
      lines.push({
        key: `program:${item.name}`,
        label: `${item.name} · ${t.sIn("Program")} · ${item.days.join(", ")}`,
        checked: true,
        canUntick: false
      });
    });
    (add.programDays || []).forEach((item) => {
      lines.push({
        key: `days:${item.programId}`,
        label: `${item.days.join(", ")} → ${this.programName(item.programId)}`,
        checked: true,
        canUntick: false
      });
    });
    (add.division || []).forEach((item) => {
      lines.push({
        key: `division:${item.programId}:${item.name}`,
        label: `${item.name} · ${t.sIn("Division")} · ${this.programName(item.programId)}`,
        checked: true,
        canUntick: false
      });
    });
    (add.timeBlock || []).forEach((item) => {
      lines.push({
        key: `block:${item.programId}:${item.name}`,
        label: `${item.name} · ${t.sIn("TimeBlock")} · ${clockText(item.start)}–${clockText(item.end)}`,
        checked: true,
        canUntick: false
      });
    });
    (add.who || []).forEach((item) => {
      lines.push({
        key: item.key,
        label: `${item.name} · ${t.sIn(item.kind)}`,
        checked: true,
        canUntick: false
      });
    });
    // The Electives list: sets and activities its new offerings are in and name.
    (add.electiveSet || []).forEach((item) => {
      lines.push({
        key: `electiveSet:${item.name}`,
        label: `${item.name} · ${t.sIn("ElectiveSet")}`,
        checked: true,
        canUntick: false
      });
    });
    (add.offeredActivity || []).forEach((name) => {
      lines.push({
        key: `offeredActivity:${name}`,
        label: `${name} · ${t.sIn("Activity")}`,
        checked: true,
        canUntick: false
      });
    });
    (add.activity || []).forEach((item) => {
      lines.push({
        key: `activity:${item.name}`,
        label: `${item.name} · ${t.sIn("Activity")}`,
        rainPlan: item.name,
        checked: !item.skipped,
        canUntick: true
      });
    });
    return lines;
  }

  programName(programId) {
    const entry = ((this.setup && this.setup.programs) || []).find(
      (e) => e.program.Id === programId
    );
    return entry
      ? entry.program.Name
      : String(programId).replace(/^Program:/, "");
  }

  // ---------- questions that need more than a button: days, and times ----------

  drafts = {};

  get dayOptions() {
    return WEEKDAYS.map((d) => ({ label: d, value: d }));
  }

  draftDays(id) {
    const days = (this.drafts[id] || {}).days;
    return days === undefined ? [...programDays(this.setup)] : days;
  }

  handleDraft(event) {
    const { id, part } = event.target.dataset;
    const value = event.detail.value;
    this.drafts = {
      ...this.drafts,
      [id]: { ...(this.drafts[id] || {}), [part]: value, problem: "" }
    };
  }

  /** Days: "Monday,Wednesday"; times: "09:00-10:00" (the time inputs give "09:00:00.000"). */
  handleDraftDone(event) {
    const { id, kind } = event.currentTarget.dataset;
    const draft = this.drafts[id] || {};
    const days = this.draftDays(id);
    if (kind === "days" && days.length) {
      this.answer(id, days.join(","));
      this.focusNext = { after: id };
    } else if (
      kind === "times" &&
      draft.start &&
      draft.end &&
      draft.end > draft.start
    ) {
      this.answer(id, `${draft.start.slice(0, 5)}-${draft.end.slice(0, 5)}`);
      this.focusNext = { after: id };
    } else {
      // Said on the card, never a click that does nothing.
      this.drafts = {
        ...this.drafts,
        [id]: {
          ...draft,
          problem:
            kind === "days" ? "No days" : "End is before Start, or missing"
        }
      };
    }
  }

  /**
   * A rain plan's tick (Greg, 2026-10-17): taken off, the rows naming it are saved without it.
   * The other ticks can't be taken off: the rows need what they name.
   */
  handleAlsoAdd(event) {
    const name = event.target.dataset.rainPlan;
    const answers = { ...this.answers };
    if (event.detail.checked) {
      delete answers[rainAddKey(name)];
    } else {
      answers[rainAddKey(name)] = "skip";
    }
    this.answers = answers;
    this.recompute();
  }

  /**
   * Rows saved without the rain plan the file gave them, or without a place (or kind of place)
   * the camp deleted before, for the summary.
   */
  get droppedPlans() {
    const saved = this.proposals
      .flatMap((p) => p.rows || [])
      .filter((r) => ["new", "changed", "unchanged"].includes(r.status));
    const line = (r, what, kind) => ({
      key: `dropped-${what}-${r.rowNumber}`,
      text: `${r.name} · ${r.status === "new" ? "no" : "unchanged"} ${this.terms.sIn(kind)}`
    });
    return [
      ...saved
        .filter((r) => r.droppedPlan)
        .map((r) => line(r, "plan", "RainPlan")),
      ...saved
        .filter((r) => r.droppedPlace)
        .map((r) => line(r, "place", r.droppedPlace.kind))
    ];
  }

  /**
   * What the camp deleted before and this list leaves out (Greg, decision 45), each with Bring
   * back: rows of the list, and places or kinds of place its rows name.
   */
  deletedRowsOf(p) {
    const t = this.terms;
    return (p.deleted || []).map((item) => {
      const detail = `${t.sIn(item.kind)}${item.program ? ` · ${item.program}` : ""}`;
      return {
        key: item.key,
        name: item.name,
        detail,
        bringBackLabel: `Bring back ${item.name}, ${detail}`
      };
    });
  }

  handleBringBack(event) {
    const key = event.currentTarget.dataset.key;
    const keysBefore = this.deletedKeys();
    const openBefore = new Set(this.openIds());
    this.answer(key, BRING_BACK);
    // The clicked button is gone with the row (WCAG 2.4.3): to the question it opened (a new
    // program's days, a time block's times), else the next Bring back, else Save.
    const opened = this.openIds().find((id) => !openBefore.has(id));
    this.focusNext = opened
      ? { card: opened }
      : { bringBack: nextKeyOf(keysBefore, key, this.deletedKeys()) };
  }

  /** Every Bring back listed, section by section, in the order shown. */
  deletedKeys() {
    return this.sections.flatMap((section) =>
      (section.deletedRows || []).map((row) => row.key)
    );
  }

  openIds() {
    return this.cards.filter((c) => !c.answered).map((c) => c.id);
  }

  /** Every difference not yet answered, across the whole file. */
  get changeAll() {
    return this.proposals
      .map((p) => changeAllCounts(p))
      .reduce(
        (sum, c) => ({
          changes: sum.changes + c.changes,
          clears: sum.clears + c.clears,
          answered: sum.answered + c.answered,
          ids: [...sum.ids, ...c.ids]
        }),
        { changes: 0, clears: 0, answered: 0, ids: [] }
      );
  }
  /** Only differences not answered yet; clearing a value never hides inside it (it says how many). */
  get hasUnanswered() {
    return this.changeAll.changes > 0;
  }
  get changeAllLabel() {
    return changeAllLabel(this.changeAll);
  }

  handleKeep(event) {
    this.answer(event.currentTarget.dataset.id, KEEP);
  }
  handleChange(event) {
    this.answer(event.currentTarget.dataset.id, CHANGE);
  }
  handleChangeAll() {
    const answers = { ...this.answers };
    this.changeAll.ids.forEach((id) => {
      answers[id] = CHANGE;
    });
    this.answers = answers;
    this.recompute();
  }

  get waiting() {
    if (!this.proposal) {
      return [];
    }
    return this.workbook
      ? workbookWaiting(this.proposal, this.answers)
      : waitingFor(this.proposal, this.terms, this.answers);
  }
  get waitingLines() {
    return this.waiting.map((text, i) => ({ key: `w${i}`, text }));
  }
  get hasWaiting() {
    return this.waiting.length > 0;
  }
  /** The exit says what it does, each count with its kind: "Add 2 Edot and 1 Track, change 2 Bunks". */
  get saveLabel() {
    if (this.hasWaiting || !this.proposal || !this.proposals.length) {
      return "Save";
    }
    // Everything saving adds, the ticked extras with it. Weeks an added item runs are counted
    // with the item.
    const { added, changed } = saveCounts(this.proposals);
    return saveListLabel(added, changed, this.terms);
  }

  get saveDisabled() {
    return this.hasWaiting || this.stage === "saving";
  }

  // ---------- saving and undo ----------

  async handleSave() {
    this.stage = "saving";
    this.error = null;
    let sent = false;
    try {
      if (this.workbook) {
        const plan = workbookPlan(
          this.proposal,
          this.answers,
          this.setup.season.Id
        );
        sent = true;
        this.result = await saveWorkbook({
          plan: JSON.stringify({ ...plan, seen: this.reviewSeen })
        });
      } else {
        const plan = listPlan(
          this.proposal,
          this.answers,
          this.setup.season.Id,
          `${this.file.name} (${this.screenName})`
        );
        const cards = questionCards(this.proposal, this.terms, this.answers);
        plan.remember = withLearning(
          plan.remember,
          cards,
          this.suggestionsOf(cards)
        );
        sent = true;
        this.result = await saveList({
          plan: JSON.stringify({ ...plan, seen: this.reviewSeen })
        });
      }
      this.stage = "done";
      this.focusNext = { selector: '[data-id="saved"]' };
      this.dispatchEvent(new CustomEvent("imported"));
    } catch (e) {
      this.stage = "review";
      if (changedSince(e)) {
        // The review is worked out again from the setup as it is now (CORE-6.29), and the page
        // reads the season again, as after a save.
        await this.readSetupToReview()
          .then(() => this.recompute())
          .catch(() => null);
        this.dispatchEvent(new CustomEvent("imported"));
      }
      this.error = saveFailed("Nothing was saved.", e, {
        sent,
        whether: `${this.workbook ? "the worksheet" : "the list"} was saved`,
        look: `Look at ${this.workbook ? "Roots" : this.screenName} before saving it again.`
      });
    }
  }

  get summaryLines() {
    const t = this.terms;
    const lines = [];
    const add = (counts, verb) => {
      Object.keys(counts || {})
        .sort()
        .forEach((term) => {
          lines.push({
            key: `${verb}-${term}`,
            text: `${verb} ${this.counted(counts[term], term)}`
          });
        });
    };
    add(this.result && this.result.added, "Added");
    add(this.result && this.result.changed, "Changed");
    // WEEK-2.7: a program's new days moved the weeks with them (or why they couldn't).
    if (this.result && this.result.weeksFollowed) {
      lines.push({ key: "weeks-followed", text: this.result.weeksFollowed });
    }
    // SPECIAL-2.6: what the special days added left out of the regular day, as a special day
    // added in its blank row says it.
    const seed = this.result && this.result.seeded;
    if (seed && seed.program) {
      seededLines(seed, "", t).forEach((text, i) =>
        lines.push({ key: `seeded-${i}`, text })
      );
    }
    // A row that needed a look and couldn't be read isn't saved: said, never dropped without a
    // word (word walk W6: Evening track, "whenever"). The worksheet shows its own Not imported.
    const unread = (this.workbook ? [] : this.proposals)
      .flatMap((p) => p.rows || [])
      .filter((row) => row.status === "unreadable")
      .map((row) => row.name || `Row ${row.rowNumber}`);
    if (unread.length) {
      lines.push({ key: "unread", text: `Not imported: ${unread.join(", ")}` });
    }
    return lines;
  }

  async handleUndo() {
    const ok = await this.askFirst(
      undoImportQuestion(this.fileName, [this.undoCounts])
    );
    if (!ok || this.undoing) {
      return;
    }
    this.undoing = true;
    try {
      const added = (this.result && this.result.added) || {};
      this.undone = undoMessage(
        await undoImport({ importId: this.result.importId }),
        Object.keys(added)
          .sort()
          .filter((term) => added[term])
          .map((term) => this.counted(added[term], term))
      );
      // Undo is gone from the rail: the cursor goes to Close, beside where it was.
      this.focusNext = { selector: '[data-id="done"]' };
      this.dispatchEvent(new CustomEvent("imported"));
    } catch (e) {
      this.error = saveFailed("That import could not be undone.", e, {
        whether: "the import was undone"
      });
    } finally {
      this.undoing = false;
    }
  }

  /** "1 special day", "2 activities": a count in the camp's words. */
  counted(n, term) {
    const t = this.terms;
    const own = OWN_WORDS[term] && OWN_WORDS[term](t);
    const word = own
      ? own[n === 1 ? 0 : 1]
      : n === 1
        ? t.sIn(term)
        : t.pIn(term);
    return `${n} ${word}`;
  }

  /** "Remove 1 special day and 1 special event · put back 2 activities": what Undo does. */
  get undoCounts() {
    const said = (counts) =>
      Object.keys(counts || {})
        .sort()
        .filter((term) => counts[term])
        .map((term) => this.counted(counts[term], term))
        .join(" and ");
    const parts = [];
    const added = said(this.result && this.result.added);
    const changed = said(this.result && this.result.changed);
    if (added) {
      parts.push(`Remove ${added}`);
    }
    if (changed) {
      parts.push(`${parts.length ? "put back" : "Put back"} ${changed}`);
    }
    return parts.join(" · ");
  }

  get questionsHeading() {
    // One phrase for what needs a look, its count what is left (CORE-6.12).
    return this.openCount ? `Needs a look (${this.openCount})` : "Needs a look";
  }

  /** Cancel while choosing or reviewing (nothing is saved); Close once saved. */
  get closeLabel() {
    return this.isDone ? "Close" : "Cancel";
  }
  get closeId() {
    return this.isDone ? "done" : "close";
  }

  get canUndo() {
    return !!(this.result && this.result.importId) && !this.undone;
  }

  // The question open (c-shoresh-ask): { heading, lines, confirmLabel, tone }, or null.
  ask = null;
  askFocus = null;
  answerAsk = null;

  /**
   * Shows a question (c-shoresh-ask) and waits for the answer: true for yes. Focus goes back to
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
