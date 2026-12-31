import { minutesOf } from "c/campClock";
import { SHORT_DAYS } from "c/terms";
import { LightningElement, api } from "lwc";
import { looseKey } from "c/importEngine";
import { numberedWeekday, spokenWeekday } from "c/dayNames";
import { FIELD, OBJECT } from "c/schema";
import { orderField } from "c/setupKinds";
import {
  fieldsOf,
  fromInput,
  isBlank,
  isText,
  readWords,
  refusals,
  sentForms,
  timeText,
  typedValue,
  typedValues,
  valueWords,
  waitsForAdd,
  widthOf
} from "./columnKinds";

export { timeText };

// Each object's fields, by the object's name as the package has it (a week's name gives
// the week fields).
const FIELDS_OF = Object.fromEntries(
  Object.keys(OBJECT).map((kind) => [OBJECT[kind], FIELD[kind]])
);
// Who an item is for: who can do an activity, who a recurring activity covers, or who an elective
// set's time is for (ELECT-7.4).
const WHO_FIELDS = {
  [OBJECT.Activity]: FIELD.ActivityEligibility,
  [OBJECT.RecurringActivity]: FIELD.Coverage,
  [OBJECT.ElectiveSet]: FIELD.Coverage
};
const OFF = FIELD.WeekException;
const WEEK = FIELD.Week;
const TIME = FIELD.TimeBlock;
/**
 * Whether focus went to something of the same row (key; the row, or its who picker or details),
 * through any component's own inside: a picklist's options sit inside the picklist, where
 * closest() can't see the row (word walk W6: choosing a Spot in the blank row added the activity
 * before the Spot was taken).
 */
function insideOf(key, node) {
  let at = node;
  while (at) {
    if (at.dataset && at.dataset.row === key) {
      return true;
    }
    at = at.parentNode || at.host || null;
  }
  return false;
}

// The blank last row's key.
const ADD = "add";
// The weeks in words, as the mock-up writes them (docs/design/setup/groups.html).
const WEEK_WORDS = {
  every: "Every week",
  none: "No weeks",
  off: "Off",
  one: "Week",
  many: "Weeks"
};
// A shared column's least room (rem), unless the column says (minWidth).
const SHARED_MIN = 12;

/** A name as Salesforce keeps it, compared without case: two names the same are one row. */
function sameName(name) {
  // As Salesforce keeps it: spaces inside made one (normalizeSpace), and any case.
  return `${name || ""}`.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * A table of records edited in place, saved as you go, like the desktop's setup tables (ADR
 * 0011; desktop DESIGN_STANDARD §6a "InlineAddRow"). The last row is always blank: typing there
 * and pressing Enter, the add button, or leaving the row adds it. A saved row's changes are saved
 * when the director presses Enter in it or leaves it; Escape puts it back as saved. One row is
 * saved at a time, in the order the director left them. A row someone else changed since it was
 * shown asks "Keep theirs" or "Use yours" (as Manual Build does, ADR 0008 §4).
 *
 * columns: [{ fieldName, label, type: 'text'|'number'|'date'|'time'|'checkbox'|'picklist', options,
 *   required, min, excludeSelf }]  (min: smallest number allowed, for number columns;
 *   excludeSelf: a picklist of records leaves out the row's own record; optionsFor(saved): the
 *   choices one row offers, from its saved record ({} for the blank row), where they differ by
 *   row (an outdoor rain plan only where it is held); options still names every value;
 *   savedOnly: the blank row shows the value as text, not a field to change;
 *   optionsForValues(values): the choices one row offers from what it holds now, edits included,
 *   for a picklist or a who column, where they follow another field)
 * When the screen reloads after something else was saved, anything typed here and not yet
 * saved stays on screen.
 *
 * filterField / filterValue: show only rows whose filterField equals filterValue ("" means rows
 * where it is empty; no filterValue shows every row). The blank row always shows.
 *
 * weeks / weekExceptions / weeksHeading: with weeks and a heading (such as "Runs in"), each row
 * gets a tick per week, ticked unless a week exception names the row in that week. The blank
 * row starts with every week ticked. Each tick is read as "Bunk 1 · Week 6" (Greg's pick,
 * 2026-11-12: no "runs in", and "open" is the empty cell's word).
 *
 * A "who" column (type "who", fieldName: the child rows' relationship, such as Coverages__r,
 * options: the divisions and groups to choose from, everyone: what an empty choice means,
 * shows who each row covers, with a Change button that opens a list of ticks under the row, as
 * activities' "Who can do it" and the desktop's (FixedEventsScreen.jsx "Age Divisions" ticks).
 * An empty choice means everyone.
 *
 * flagSameNames: a row whose name matches another row's, ignoring capitals and spacing (the
 *   import's looseKey, so it is what would make an import ask "Which ...?"), gets a small
 *   "Same name as another" dot (c/dot: its words on hover, focus, or tap, and to
 *   screen readers). Every row counts, hidden or blank-row typing. A heads-up only.
 * overlapLabel: a row whose StartDate__c to EndDate__c overlaps another row's gets the same dot
 *   with these words ("Overlaps another week", in the camp's words). A heads-up only.
 *   sameNameScope / sameNamesElsewhere: when rows can move to another scope (a group's
 *   division), a row is compared within the scope its values now name, and against
 *   sameNamesElsewhere[scope] (names in other scopes' tables, and names moving in from them).
 *
 * rowNotes / notesHeading: a read-only note per saved row (record Id -> text), in a last column.
 * draftNote / draftNoteHeading: a note worked out from a saved row's unsaved values,
 *   draftNote(values, original) -> text or null, shown in that column while it applies (instead
 *   of the row's saved note). Without notesHeading the column shows only while one applies.
 * rowActions: fixes offered in a saved row's note; each is a change to that row, saved at once.
 *
 * The shared table pattern (ADR 0015 choice 11; docs/design/setup/): rows sit raised, one under
 * another, their fields reading as words until the pointer or the cursor is on the row; a
 * section's heading names it with its count (heading), never a repeated column; the weeks are
 * the exception in words with a strip of ticks in their place on hover or edit; the blank row is
 * dashed; the row's end holds its delete and the chevron that opens its details.
 *
 * heading: the section's name ("Juniors"), shown with how many rows it shows. Without it the
 *   table's title is only read out. showColumns: the column names show above the rows (the
 *   first section of a screen); otherwise they are read out only.
 * A column with more: true is one of the row's details, not a column: it shows, with its label,
 *   under the row when its chevron opens them, and is saved with the row. type "readonly": words
 *   worked out from the saved row (textFor(saved)), never edited or sent.
 * weekWords: { every, none, off, one, many } - the weeks in words ("Every week", "No weeks",
 *   "Off Week 3", "Off Weeks 6–7"); a place says "Closed".
 * Step 3b (ADR 0015 choice 12) adds three kinds of column. type "often" (fieldName: at least,
 *   maxField: at most, noMaxField, minLabel, maxLabel, scale): bars at rest, scaled to scale (the
 *   camp's highest weekly count), the two numbers in their place on hover or edit. type "days"
 *   (days: [{ fieldName, label }], every, none): "Every day" quiet, "Mon Wed Fri" or "Off Fri" a
 *   value, a tick per day on hover or edit, saved with the row; with strip: true the ticks
 *   always show, in place of the words (Programs). A readonly column's
 *   exceptionFor(saved) makes its words a value rather than quiet, and its problemFor(saved)
 *   (words, or null) puts the needs-a-look corner on the cell, its words on hover or focus. rowFilter / whoRule /
 *   newRowWho: sections a field can't name (a recurring activity's division, from who it covers).
 *   With detailsLabel, the row's end holds a chevron that asks the page to open its details
 *   beside the table; the row whose details are open carries the 2 px selection line.
 *
 * Fires:
 *   pendingnames { moved: { scope: [names] } } - with sameNameScope, whenever the saved rows
 *          switched to another scope (and not saved yet) change, so the screen can show those
 *          names to the other scopes' tables
 *   save   { record, seen, extras: { weeksOff, weeksBackOn, who }, seenWho, onSaved, onDoneUnshown, onFailure,
 *          onUnknown, onRead, onDone } - one row: a new one with all its values, or a saved one with Id and changed
 *          fields only, and seen: those fields as the director saw them. weeksOff
 *          [{ target, week }, or { row: 0, week } for a new row], weeksBackOn [week exception
 *          Ids], who [{ target, targets }, or { row: 0, targets }]; seenWho: who it covered as
 *          seen, when who changed. The screen calls onSaved(result) with SetupTablesController
 *          .saveRow's answer, or onFailure() if it did not go through, or onUnknown() if no
 *          answer came (CORE-6.25: a new row is then never handed back to send) and onRead() once
 *          the list is read again after it; then, once it has reloaded, onDone(), and the next
 *          row is sent.
 *   delete { recordId, name, onDeleted } - the screen calls onDeleted() once the row is deleted
 *          and the season read again; the table then says "Deleted <name>" and moves the
 *          cursor to the next row (else the one above, else the blank row)
 *   merge  { recordIds } - with mergeLabel: the saved row asked about first, then the saved rows
 *          whose names match it (capitals and spacing aside)
 *   confirmguess { recordId, field, onDone } - Looks right on a guess's mark (guesses); the
 *          screen forgets the guess, reads the season again and calls onDone(): the cursor goes
 *          to the cell's field (else the row's first) and it is said
 *
 * guesses: what an import guessed and no one has looked at since (ADR 0006 §21), record Id ->
 *   { [column fieldName]: { field, words, name } }: that cell carries the needs-a-look corner
 *   (c/guessMark), which opens its words and Looks right. With wordsOnly: true the corner
 *   only says its words (a problem to fix in the cell, such as seats not filled in yet).
 *
 * Electives setup (repo ADR 0018, slice E4) adds:
 *   type "seats" (fieldName: the number, noLimitField: the tick, noLimitLabel): words at rest,
 *     "No limit", the number (0 too: not closed, it needs a look), or nothing while it is blank; the number and the
 *     tick in their place on hover or edit. The number waits while No limit is ticked.
 *   placeholder on a number column: what a blank reads as, quietly ("No minimum").
 *   nameFor(values): a row's name for its buttons and what is said, for records whose own Name
 *     means nothing to a camp (an offering's is a number; its activity names it). The blank row's
 *     first field says what it adds even when it is a choice, not a text field.
 *   rowClasses: record Id -> extra row classes ("row_proposed": a dashed edge, not confirmed).
 *   endActions: record Id -> [{ key, label, changes }]: a change offered at the row's end, in
 *     words, saved at once (a proposed offering's Confirm), shown like the tools: under the
 *     pointer or with the keyboard in the row, never hidden from Tab. Given at all, the row's end is wider
 *     in every section alike, so the columns of a screen's sections line up.
 *   headingCount: the number beside the heading, when it is not how many rows show (a set's
 *     count is its confirmed, open offerings only, decision 53).
 */
export default class EditableTable extends LightningElement {
  @api title;
  @api objectApiName;
  /** The add button's name, and the blank row's name placeholder ("Add Bunk"). */
  @api addLabel = "Add";
  // The section count's unit, [one, many] ("bunk", "bunks"): "3 bunks", never a bare 3 (word walk W1).
  @api countWords;
  @api emptyMessage = "Nothing here yet.";
  @api busy = false;
  @api weeksHeading;

  @api notesHeading;
  @api rowNotes = {};
  // The row's note as the bronze needs-a-look dot beside its name, its words on hover and read
  // out, rather than a column that comes and goes (word walk W6: Recurring's columns shifted
  // and its blank row was cut to "Add Repeat peu…").
  @api notesAsDot = false;
  @api flagSameNames = false;
  // Weeks: the tag for a row whose dates overlap another row's (StartDate__c to EndDate__c).
  @api overlapLabel;
  @api sameNameScope;
  @api sameNamesElsewhere = {};
  @api draftNote;
  @api draftNoteHeading;
  /** Fixes offered on saved rows: record Id -> [{ key, label, changes }]. */
  @api rowActions = {};
  /**
   * With flagSameNames: a button with this label ("Same location?") beside the tag of a saved
   * row whose saved name another saved row has; it asks the screen to merge them.
   */
  @api mergeLabel;
  /**
   * Optional: asked before a week is unticked on a saved row, ({ recordId, name, weekId,
   * weekName }) -> Promise<boolean>; false leaves the week ticked. The place for the desktop's
   * "Turn off … for Week 3?" when the week already has placements (PR #48).
   */
  @api beforeWeekOff;
  /**
   * Optional: a button with this label ("Details") on each saved row that asks the screen to
   * open the row's details (the desktop's row Edit, ActivitiesScreen.jsx). detailsOpenFor: the
   * record whose details are open, so its button says so (aria-expanded).
   */
  @api detailsLabel;
  @api detailsOpenFor;
  /** The section this table is: its name, shown with its count. */
  @api heading;
  /** The column names show above the rows (else they are read out only). */
  @api showColumns = false;
  /**
   * Optional: which saved rows this section shows, (record, who) -> boolean, for sections a
   * field can't name (a recurring activity's division, from who it covers). Every row is still
   * handed over, so names and order are compared across the sections.
   */
  @api rowFilter;
  /**
   * Optional, with a who column: the choice that is this section's rule, read quietly
   * ({ ids, words }: a division's section, [division], "Every bunk"); anything else is a value.
   */
  @api whoRule;
  // Saved row Id -> names of those its rule covers that aren't there: "Every Bunk but Bunk 1".
  @api whoMissing = {};
  /**
   * The weeks column's widest (rem): a long season's strip wraps rather than squeeze the other
   * columns. Narrower where a panel shares the screen (Activities' details).
   */
  @api weeksMax = 20;
  /** What an import guessed, marked in its cell (see above). */
  @api guesses = {};
  /** A row's name from its values (see above); without it, the record's Name. */
  @api nameFor;
  /** Extra classes for saved rows: record Id -> "row_proposed" (see above). */
  @api rowClasses = {};
  /** The heading's number, when it isn't the rows shown (see above). */
  @api headingCount;
  /** Changes offered at a row's end: record Id -> [{ key, label, changes }] (see above). */
  @api endActions;
  /**
   * The rows to read, not change (an archived season, WEEK-1.10): every cell shows its value as
   * words, with no blank row, no boxes, ticks, Delete, merge, fixes or guesses to confirm. A row's
   * details still open.
   */
  @api readOnly = false;

  drafts = [];
  addRow = this.blankRow();
  // Row keys waiting to be saved, in order; and the one being saved.
  queue = [];
  sending = null;
  // Someone else changed a row being saved: the question shown.
  conflict = null;
  // A new row sent with no answer, until the screen reads whether it was made (unsureRead).
  unsureAdd = null;
  // Said once in the console when the screen names an object this table doesn't know.
  reportedUnknown = false;
  focusAddRow = false;
  // Where the cursor goes once it is on the page (takeFocus): { key, field }.
  focusTaken = null;
  // The row whose action button (a note's fix, Confirm at its end) was pressed: its button may
  // be gone once the save reloads the screen, and the cursor then stays in the row.
  focusAfterAction = null;
  _rows = [];
  _columns = [];
  _weeks = [];
  _weekExceptions = [];
  _defaults = {};
  _weekWords = WEEK_WORDS;

  /** The weeks in words: { every, none, off, one, many }. */
  @api
  get weekWords() {
    return this._weekWords;
  }
  set weekWords(value) {
    this._weekWords = { ...WEEK_WORDS, ...(value || {}) };
  }

  /** Values the blank row starts with, such as the parent record and default numbers. */
  @api
  get newRowDefaults() {
    return this._defaults;
  }
  set newRowDefaults(value) {
    this._defaults = value && typeof value === "object" ? value : {};
    if (!this.addRow.dirty && !this.addRow.adding) {
      this.addRow = this.blankRow();
    }
  }

  /** Who the blank row starts covering (a division's section: that division). */
  @api
  get newRowWho() {
    return this._newRowWho || [];
  }
  set newRowWho(value) {
    this._newRowWho = Array.isArray(value) ? value : [];
    if (!this.addRow.dirty && !this.addRow.adding) {
      this.addRow = this.blankRow();
    }
  }

  /** The field the Show filter looks at (a location's type). */
  @api
  get filterField() {
    return this._filterField;
  }
  set filterField(value) {
    this._filterField = value;
  }

  /** Show only rows whose saved filterField is this ("" for none); the blank row starts with it. */
  @api
  get filterValue() {
    return this._filterValue;
  }
  set filterValue(value) {
    this._filterValue = value;
    if (!this.addRow.dirty && !this.addRow.adding) {
      this.addRow = this.blankRow();
    }
  }

  @api
  get weeks() {
    return this._weeks;
  }
  set weeks(value) {
    this._weeks = value || [];
  }

  /** The season's week exceptions; only those naming this table's rows matter. */
  @api
  get weekExceptions() {
    return this._weekExceptions;
  }
  set weekExceptions(value) {
    this._weekExceptions = value || [];
    this.drafts = this.keepTyping(this._rows);
  }

  @api
  get columns() {
    return this._columns;
  }
  set columns(value) {
    this._columns = value || [];
    // The screen may hand over the columns again whenever it redraws; keep what was typed.
    this.drafts = this.keepTyping(this._rows);
    if (!this.addRow.dirty && !this.addRow.adding) {
      this.addRow = this.blankRow();
    }
  }

  @api
  get rows() {
    return this._rows;
  }
  set rows(value) {
    this._rows = value || [];
    this.drafts = this.keepTyping(this._rows);
  }

  /**
   * A new row with no answer, once the screen has read what is there (told only after a read that
   * worked). Made after all, it shows as a row; not there, the words typed for it come back in the
   * blank row, and are said to, unless something has been typed there since (CORE-6.25). Only rows that weren't there when it was sent count, by name as Salesforce keeps
   * it (trimmed, any case).
   */
  unsureRead() {
    const unsure = this.unsureAdd;
    if (!unsure) {
      return;
    }
    this.unsureAdd = null;
    const name = sameName(this.nameOf(unsure.row.values));
    const made = this._rows.some(
      (record) =>
        !unsure.ids.has(record.Id) && sameName(this.nameOf(record)) === name
    );
    if (!made && !this.addRow.dirty) {
      this.addRow = { ...unsure.row, adding: false };
      this.announce(
        `${this.nameOf(unsure.row.values).trim()} isn't in the list: what you typed is back.`
      );
    }
  }

  // ---------- rows ----------

  /**
   * Rows for these records, carrying over any unsaved changes. A change is kept only where it
   * still differs from what is saved, so a row's own save clears it and later typing stays.
   */
  keepTyping(records) {
    const previous = new Map(this.drafts.map((d) => [d.key, d]));
    const offWeeks = this.offWeeks;
    return records.map((record) => {
      const draft = this.draftFor(record);
      const old = previous.get(draft.key);
      if (!old) {
        return draft;
      }
      const saved = this.savedOff(draft, offWeeks);
      old.weekTicks.forEach((ticked, week) => {
        if (ticked === saved.has(week)) {
          draft.weekTicks.set(week, ticked);
        }
      });
      // Only a choice made here and not saved yet is kept; a section that never changed the
      // row takes who the reload says (another section's table may have changed it).
      if (
        !sameIds(old.who, old.savedWho) &&
        !sameIds(old.who, draft.savedWho)
      ) {
        draft.who = old.who;
        draft.seenWho = old.seenWho;
      }
      draft.whoOpen = old.whoOpen;
      draft.moreOpen = old.moreOpen;
      // A question about this row is still open (its strip stays shown for focus to return).
      draft.asking = old.asking;
      draft.inFlight = old.inFlight;
      draft.refused = old.refused;
      old.changed.forEach((field) => {
        if (!sameValue(old.values[field], draft.original[field])) {
          draft.values[field] = old.values[field];
          draft.changed.add(field);
          draft.seen[field] = old.seen[field];
        }
      });
      return draft;
    });
  }

  draftFor(record) {
    const shown = this.shownValues(record);
    return {
      key: `row-${record.Id}`,
      original: shown,
      values: { ...shown },
      changed: new Set(),
      // What each changed field held when the director changed it.
      seen: {},
      // Unsaved week ticks: week Id -> ticked. Only differences from what is saved count.
      weekTicks: new Map(),
      // Who the row covers (division and group Ids), as saved and as chosen on screen.
      savedWho: this.whoOf(record),
      who: this.whoOf(record),
      seenWho: null,
      whoOpen: false,
      moreOpen: false,
      // The changes being saved right now (field -> value), while they are.
      inFlight: null,
      isNew: false
    };
  }

  /** The blank last row, with the screen's starting values. */
  blankRow() {
    const filtered =
      this._filterField && this._filterValue
        ? { [this._filterField]: this._filterValue }
        : {};
    return {
      key: ADD,
      original: {},
      values: this.shownValues({ ...(this._defaults || {}), ...filtered }),
      changed: new Set(),
      seen: {},
      weekTicks: new Map(),
      savedWho: [],
      who: [...(this._newRowWho || [])],
      seenWho: null,
      whoOpen: false,
      isNew: true,
      dirty: false,
      adding: false,
      // Date and time fields typed in but not yet handed over (WEEK-6.10).
      typed: new Set()
    };
  }

  /** A record's values as the inputs show them (times as "09:00:00.000"). */
  shownValues(record) {
    return typedValues(this._columns, record);
  }

  rowFor(key) {
    return key === ADD ? this.addRow : this.drafts.find((d) => d.key === key);
  }

  /** A row's name, as the camp reads it: nameFor(values), else its Name. */
  nameOf(values) {
    if (typeof this.nameFor === "function") {
      return this.nameFor(values || {}) || "";
    }
    return (values && values.Name) || "";
  }

  /** Redraws after a row's values changed in place. */
  touch(draft) {
    if (draft.key === ADD) {
      this.addRow = { ...draft };
    } else {
      this.drafts = [...this.drafts];
    }
  }

  get whoColumn() {
    return this.columns.find((col) => col.type === "who");
  }

  /**
   * Every field a row edits, as a column of its own: "how often" is two numbers (at least, at
   * most) and "days" one tick per day, each named as the director reads it.
   */
  get fieldColumns() {
    return this.columns.flatMap(fieldsOf);
  }

  fieldColumn(field) {
    return this.fieldColumns.find((col) => col.fieldName === field);
  }

  whoOf(record) {
    const column = this.whoColumn;
    if (!column) {
      return [];
    }
    const who = WHO_FIELDS[this.objectApiName];
    if (!who) {
      return [];
    }
    return (record[column.fieldName] || []).map(
      (row) => row[who.Division] || row[who.Group]
    );
  }

  whoChanged(draft) {
    return !sameIds(draft.who, draft.savedWho);
  }

  /** Whether a saved row has anything to save. */
  hasChanges(draft, offWeeks = this.offWeeks) {
    return (
      draft.changed.size > 0 ||
      this.whoChanged(draft) ||
      this.weekChanges(draft, offWeeks).size > 0
    );
  }

  get hasRows() {
    return this.drafts.length > 0;
  }

  get hasWeeks() {
    return !!this.weeksHeading && this._weeks.length > 0;
  }

  /** The columns shown in the row; the rest (more) open under it. */
  get mainColumns() {
    return this.columns.filter((col) => !col.more);
  }

  get moreColumns() {
    return this.columns.filter((col) => col.more);
  }

  /** A section after the first stands a step apart from the one above. */
  get sectionClass() {
    return this.heading && !this.showColumns
      ? "section section_apart"
      : "section";
  }

  /** The heading's count: how many rows the section shows, unless headingCount says. */
  get shownCount() {
    const given = this.headingCount;
    const count =
      given === undefined || given === null || given === ""
        ? this.visibleDrafts.length
        : given;
    // An empty section shows no count: its "No … yet" says it (CORE-6.13, word walk W3).
    if (count === 0 || count === "0") {
      return "";
    }
    const words = this.countWords;
    return words && words.length === 2 && typeof count === "number"
      ? `${count} ${count === 1 ? words[0] : words[1]}`
      : count;
  }

  /** Each column's width in rem, or null for the name and words columns (they share the rest). */
  get widths() {
    const widths = this.mainColumns.map((col) => ({
      key: `col-${col.fieldName}`,
      rem: widthOf(col),
      least: col.minWidth || SHARED_MIN
    }));
    if (this.hasWeeks) {
      // Room for the strip: one fine tick per week, or the words. At most 20rem: a long
      // season's strip wraps rather than squeeze the name.
      widths.push({
        key: "col-weeks",
        rem: Math.min(
          Number(this.weeksMax) || 20,
          Math.max(9, this._weeks.length * 1.625 + 1)
        )
      });
    }
    if (this.hasNotes) {
      widths.push({ key: "col-notes", rem: 14 });
    }
    // Room for an action in words ("Confirm") beside the tools, when the screen offers any.
    widths.push({ key: "col-end", rem: this.endActions ? 10 : 5.5 });
    return widths;
  }

  get cols() {
    return this.widths.map(({ key, rem }) => ({ key, style: widthStyle(rem) }));
  }

  /**
   * Never narrower than its fixed columns plus room for a name (12rem each shared column): a
   * table with more columns than its screen has room for scrolls inside itself, never squeezes
   * a name to nothing.
   */
  get tableStyle() {
    const rem = this.widths.reduce(
      (sum, w) => sum + (w.rem || w.least || SHARED_MIN),
      0
    );
    return `min-width: ${rem}rem`;
  }

  /** The column names, read out with every cell (shown only with showColumns). */
  get headers() {
    const headers = this.mainColumns.map((col) => ({
      key: `head-${col.fieldName}`,
      label: col.label,
      className: `th th_${col.type || "text"}`
    }));
    if (this.hasWeeks) {
      headers.push({
        key: "head-weeks",
        label: this.weeksHeading,
        className: "th th_weeks",
        dataId: "weeks-heading"
      });
    }
    if (this.hasNotes) {
      headers.push({
        key: "head-notes",
        label: this.notesTitle,
        className: "th"
      });
    }
    headers.push({
      key: "head-end",
      label: "Actions",
      className: "th th_end"
    });
    return headers;
  }

  get hasNotes() {
    if (this.notesAsDot) {
      return false;
    }
    return (
      !!this.notesHeading ||
      this.visibleDrafts.some((d) => !!this.draftNotes.get(d.key))
    );
  }

  /** Each saved row's draft note, worked out once per change (row key -> text). */
  get draftNotes() {
    if (this._notesFor !== this.drafts || this._notesFrom !== this.draftNote) {
      this._notesFor = this.drafts;
      this._notesFrom = this.draftNote;
      this._draftNotes = new Map(
        this.drafts.map((d) => [d.key, this.noteFromDraft(d)])
      );
    }
    return this._draftNotes;
  }

  get notesTitle() {
    return this.notesHeading || this.draftNoteHeading;
  }

  noteFromDraft(draft) {
    return typeof this.draftNote === "function"
      ? this.draftNote(draft.values, draft.original)
      : null;
  }

  /** Every column, for a row that spans the table (who picker, empty state). */
  get fullSpan() {
    return (
      this.mainColumns.length +
      (this.hasWeeks ? 1 : 0) +
      (this.hasNotes ? 1 : 0) +
      1
    );
  }

  /** Row Id -> (week Id -> the week exception Ids saying the row does not run that week). */
  get offWeeks() {
    const result = new Map();
    this._weekExceptions.forEach((mark) => {
      const target =
        mark[OFF.Group] ||
        mark[OFF.Activity] ||
        mark[OFF.Location] ||
        mark[OFF.FixedActivity] ||
        mark[OFF.RecurringActivity];
      const weeks = result.get(target) || new Map();
      const week = mark[OFF.Week];
      weeks.set(week, [...(weeks.get(week) || []), mark.Id]);
      result.set(target, weeks);
    });
    return result;
  }

  savedOff(draft, offWeeks) {
    return (!draft.isNew && offWeeks.get(draft.original.Id)) || new Map();
  }

  /** Week ticks that differ from what is saved, for weeks still on screen: week Id -> ticked. */
  weekChanges(draft, offWeeks) {
    if (!this.hasWeeks) {
      return new Map();
    }
    const saved = this.savedOff(draft, offWeeks);
    const changes = new Map();
    this._weeks.forEach((week) => {
      if (
        draft.weekTicks.has(week.Id) &&
        draft.weekTicks.get(week.Id) === saved.has(week.Id)
      ) {
        changes.set(week.Id, draft.weekTicks.get(week.Id));
      }
    });
    return changes;
  }

  get visibleDrafts() {
    const byField =
      !!this.filterField &&
      this.filterValue !== undefined &&
      this.filterValue !== null;
    const byRule = typeof this.rowFilter === "function";
    if (!byField && !byRule) {
      return this.drafts;
    }
    // A row being changed stays until it is saved: changing its type mustn't hide it unsaved.
    const offWeeks = this.offWeeks;
    return this.drafts.filter(
      (draft) =>
        ((!byField ||
          (draft.original[this.filterField] || "") === this.filterValue) &&
          (!byRule || this.rowFilter(draft.original, draft.savedWho))) ||
        this.hasChanges(draft, offWeeks) ||
        draft.key === this.sending
    );
  }

  /**
   * The screen named an object this table doesn't know (none, not one of Shoresh's, or written
   * without the package's prefix): shown as an error, never edited or saved half-right.
   */
  get unknownObject() {
    return !FIELDS_OF[this.objectApiName];
  }

  renderedCallback() {
    if (this.unknownObject && !this.reportedUnknown) {
      this.reportedUnknown = true;
      console.error(
        `editableTable: unknown object "${this.objectApiName}". Pass a name from c/schema (OBJECT).`
      );
    }
    if (this.focusAddRow) {
      this.focusAddRow = false;
      this.focusRow(ADD);
    }
    if (this.focusAfterRefusal && !this.addRow.adding) {
      const from = this.focusAfterRefusal;
      this.focusAfterRefusal = null;
      const target = this.template.querySelector(
        from === "add"
          ? '[data-id="add"]'
          : `[data-row-key="${ADD}"][data-field="${from}"]`
      );
      if (target) {
        target.focus();
      }
    }
    if (this.focusAfterDelete && !this.rowFor(this.focusAfterDelete.key)) {
      const { index } = this.focusAfterDelete;
      this.focusAfterDelete = null;
      const visible = this.visibleDrafts;
      const next = visible[index] || visible[index - 1];
      this.focusRow(next ? next.key : ADD);
    }
    if (this.focusAfterQuestion && !this.conflict) {
      // Back where the director was when the question came up.
      this.focusRow(this.focusAfterQuestion);
      this.focusAfterQuestion = null;
    }
    if (this.conflict && !this.conflictFocused) {
      this.conflictFocused = true;
      const keep = this.template.querySelector('[data-id="keep-theirs"]');
      if (keep) {
        keep.focus();
      }
    }
    this.keepFocusAfterAction();
    this.applyTakenFocus();
    this.reportMoves();
    this.announceDraftNotes();
  }

  /**
   * A note worked out from typing ("Moves to Seniors: …") is read out once, in the table's one
   * live region, when it appears or changes. Each row's note cell is not its own live region, so
   * a reload never reads every note at once.
   */
  announceDraftNotes() {
    const notes = this.draftNotes;
    if (notes === this.notesHeard) {
      return;
    }
    const before = this.notesHeard;
    this.notesHeard = notes;
    if (!before) {
      return;
    }
    const fresh = [...notes].find(
      ([key, note]) => note && before.get(key) !== note
    );
    if (fresh) {
      this.announce(fresh[1]);
    }
  }

  /**
   * After a row's action button is pressed, when the cursor has fallen to the page: once the
   * button is gone (Confirm, once confirmed) it goes to the row's first field, or the blank row's
   * if the row is gone (WCAG 2.4.3); while the button is still drawn, back on it. Waits while the
   * cursor is still on the button; lets go once the director has moved it elsewhere.
   */
  keepFocusAfterAction() {
    const pending = this.focusAfterAction;
    if (!pending) {
      return;
    }
    const active = this.template.activeElement;
    if (active) {
      if (!(active.dataset && active.dataset.id === pending.id)) {
        this.focusAfterAction = null;
      }
      return;
    }
    const page = document.activeElement;
    if (page && page !== document.body && page !== document.documentElement) {
      // Somewhere else on the page: not lost, so left there.
      this.focusAfterAction = null;
      return;
    }
    const button = this.template.querySelector(
      `[data-id="${pending.id}"][data-row-key="${pending.key}"]`
    );
    if (button) {
      // Still drawn: back on it once it can be pressed again (a browser drops the cursor from a
      // button disabled while the save is sent), still watching in case the reload removes it.
      if (!button.disabled) {
        button.focus();
      }
      return;
    }
    this.focusAfterAction = null;
    this.focusRow(this.rowFor(pending.key) ? pending.key : ADD);
  }

  focusRow(key) {
    const first = this.template.querySelector(
      `[data-row-key="${key}"][data-field]`
    );
    if (first) {
      first.focus();
    }
  }

  reportMoves() {
    if (!this.sameNameScope) {
      return;
    }
    const field = this.sameNameScope;
    const moved = {};
    this.drafts.forEach((draft) => {
      const to = draft.values[field];
      if (to && to !== draft.original[field] && draft.values.Name) {
        moved[to] = [...(moved[to] || []), draft.values.Name];
      }
    });
    const signature = JSON.stringify(moved);
    if (signature !== this._movedSignature) {
      this._movedSignature = signature;
      this.dispatchEvent(
        new CustomEvent("pendingnames", { detail: { moved } })
      );
    }
  }

  /** Every row the flags look at: the saved rows and the blank row's typing. */
  get flaggedRows() {
    return this.addRow.dirty && !this.addRow.adding
      ? [...this.drafts, this.addRow]
      : this.drafts;
  }

  /** Keys of the rows whose name another row also has, in the same scope. */
  get sameNameKeys() {
    const same = new Set();
    if (!this.flagSameNames) {
      return same;
    }
    const scopeOf = (draft) => {
      return this.sameNameScope ? draft.values[this.sameNameScope] || "" : "";
    };
    const elsewhere = this.sameNamesElsewhere || {};
    const byName = new Map();
    this.flaggedRows.forEach((draft) => {
      const name = looseKey(draft.values.Name);
      if (!name) {
        return;
      }
      const scope = scopeOf(draft);
      const key = `${scope}|${name}`;
      byName.set(key, [...(byName.get(key) || []), draft.key]);
      if ((elsewhere[scope] || []).some((other) => looseKey(other) === name)) {
        same.add(draft.key);
      }
    });
    byName.forEach((keys) => {
      if (keys.length > 1) {
        keys.forEach((key) => same.add(key));
      }
    });
    return same;
  }

  /** Saved rows by their saved name (capitals and spacing aside), where two or more share it. */
  get savedNameMatches() {
    const byName = new Map();
    if (!this.mergeLabel) {
      return byName;
    }
    this.drafts.forEach((draft) => {
      const name = looseKey(draft.original.Name);
      if (name) {
        byName.set(name, [...(byName.get(name) || []), draft.original.Id]);
      }
    });
    byName.forEach((ids, name) => {
      if (ids.length < 2) {
        byName.delete(name);
      }
    });
    return byName;
  }

  /**
   * After "Same location?" closes: back to that row's button, or its first field once merged
   * (the blank row's if the row is gone).
   */
  @api
  focusRowOf(recordId) {
    const key = `row-${recordId}`;
    const button = this.template.querySelector(
      `[data-id="merge"][data-row-key="${key}"]`
    );
    if (button) {
      button.focus();
    } else {
      this.focusRow(this.rowFor(key) ? key : ADD);
    }
  }

  /** Whether this table shows the record's row (a section shows only its own). */
  @api
  showsRow(recordId) {
    return this.visibleDrafts.some((d) => d.original.Id === recordId);
  }

  /**
   * Where the cursor is, when it is in one of this table's saved rows: { recordId, field,
   * inDetails }. The screen asks as a row is saved, so the cursor can follow a row that the
   * save moves to another section (a place whose type changed; WCAG 2.4.3).
   */
  @api
  focusedRow() {
    const active = this.template.activeElement;
    const tr =
      active && typeof active.closest === "function"
        ? active.closest("[data-row]")
        : null;
    const draft = tr ? this.rowFor(tr.dataset.row) : null;
    if (!draft || draft.isNew) {
      return null;
    }
    return {
      recordId: draft.original.Id,
      field: active.dataset.field,
      inDetails: !!active.closest("[data-more-row]")
    };
  }

  /**
   * A row moved here from another section while it held the cursor: the cursor goes to the same
   * field in it (its details open again if that is where the cursor was), else to the row's
   * first field, else, when this table doesn't show the row, to the blank row. Said aloud.
   */
  @api
  takeFocus(recordId, field, inDetails, words) {
    const draft = this.rowFor(`row-${recordId}`);
    const visible = !!draft && this.visibleDrafts.includes(draft);
    this.focusTaken = visible ? { key: draft.key, field } : { key: ADD };
    if (words) {
      this.announce(words);
    }
    if (visible && inDetails && this.moreColumns.length && !draft.moreOpen) {
      // Once its details are drawn.
      draft.moreOpen = true;
      this.touch(draft);
    } else {
      this.applyTakenFocus();
    }
  }

  /** The cursor goes where takeFocus said, once that field is on the page. */
  applyTakenFocus() {
    if (!this.focusTaken) {
      return;
    }
    const { key, field } = this.focusTaken;
    const target =
      (field &&
        this.template.querySelector(
          `[data-row-key="${key}"][data-field="${field}"]`
        )) ||
      this.template.querySelector(`[data-row-key="${key}"][data-field]`);
    if (target) {
      this.focusTaken = null;
      target.focus();
    }
  }

  /** After the row's details close: back to its Details button. */
  @api
  focusDetailsOf(recordId) {
    const button = this.template.querySelector(
      `[data-id="details"][data-row-key="row-${recordId}"]`
    );
    if (button) {
      button.focus();
    }
  }

  handleDetails(event) {
    const draft = this.rowFor(event.currentTarget.dataset.rowKey);
    if (draft && !draft.isNew) {
      this.dispatchEvent(
        new CustomEvent("details", { detail: { recordId: draft.original.Id } })
      );
    }
  }

  handleMerge(event) {
    const draft = this.rowFor(event.currentTarget.dataset.rowKey);
    const others = (
      this.savedNameMatches.get(looseKey(draft.original.Name)) || []
    ).filter((id) => id !== draft.original.Id);
    this.dispatchEvent(
      new CustomEvent("merge", {
        detail: { recordIds: [draft.original.Id, ...others] }
      })
    );
  }

  /** Keys of the rows whose dates overlap another row's, saved or being typed. */
  get overlapKeys() {
    const keys = new Set();
    if (!this.overlapLabel) {
      return keys;
    }
    // Weeks by their dates (a shared day overlaps); time blocks by their times, one ending as
    // the next starts not overlapping (word walk W6: Lunch 12:00–12:45 and 12:30–1:15 weren't
    // marked).
    const timed = this.flaggedRows.some(
      (d) => minutesOf(d.values[TIME.StartTime]) !== null
    );
    const startField = timed ? TIME.StartTime : WEEK.StartDate;
    const endField = timed ? TIME.EndTime : WEEK.EndDate;
    const read = timed ? minutesOf : (value) => value;
    const start = (d) => read(d.values[startField]);
    const end = (d) => read(d.values[endField]);
    const meets = (a, b) => {
      if (timed) {
        return start(a) < end(b) && start(b) < end(a);
      }
      return start(a) <= end(b) && start(b) <= end(a);
    };
    const dated = this.flaggedRows.filter(
      (d) => start(d) !== null && start(d) !== undefined && end(d)
    );
    dated.forEach((a) => {
      if (dated.some((b) => b !== a && meets(a, b))) {
        keys.add(a.key);
      }
    });
    return keys;
  }

  /**
   * What the table body shows: the saved rows (or, when there are none, the empty state), then
   * the blank row.
   */
  get bodyRows() {
    // Worked out once for every row drawn.
    const shared = {
      offWeeks: this.offWeeks,
      sameNames: this.sameNameKeys,
      overlaps: this.overlapKeys,
      matches: this.savedNameMatches
    };
    const rows = this.visibleDrafts.map((draft) =>
      this.tableRow(draft, shared)
    );
    // A section a rule picks (rowFilter) with none of its own shows just its blank row; only the
    // first says the list is empty, once, when nothing is set up at all.
    const quiet =
      typeof this.rowFilter === "function" &&
      (this.hasRows || !this.showColumns);
    if (rows.length === 0 && !quiet) {
      rows.push({
        key: "empty",
        isEmptyState: true,
        message: this.hasRows
          ? "Nothing to show with this choice."
          : this.emptyMessage
      });
    }
    return this.readOnly ? rows : [...rows, this.tableRow(this.addRow, shared)];
  }

  /** The desktop's words while the blank row is being added. */
  get addText() {
    return this.addRow.adding ? "Adding…" : "Add";
  }

  /** Its spoken name: "Add Bunk", and "Adding Bunk…" while it is being added. */
  get addName() {
    return this.addRow.adding
      ? `${this.addLabel.replace(/^Add\b/, "Adding")}…`
      : this.addLabel;
  }

  get addDisabled() {
    return (
      this.busy ||
      this.addRow.adding ||
      !this.complete(this.addRow, true) ||
      this.noDayTicked(this.addRow)
    );
  }

  /**
   * A days column that needs a day (col.needsADay) with none ticked: the blank row's Add waits
   * for one, rather than refusing with "Tick at least one day." (word walk W4).
   */
  noDayTicked(draft) {
    return this.columns.some((col) => waitsForAdd(col, draft.values));
  }

  tableRow(draft, { offWeeks, sameNames, overlaps, matches }) {
    const whoColumn = this.whoColumn;
    const notes = this.rowNotes || {};
    const mergeable =
      !draft.isNew &&
      sameNames.has(draft.key) &&
      matches.has(looseKey(draft.original.Name));
    // The blank row says what it adds in its first text field, else its first field.
    const firstText = (
      this.columns.find((c) => isText(c)) ||
      this.mainColumns[0] ||
      {}
    ).fieldName;
    // A refused change still on screen, until it is saved or put back.
    const notSaved =
      !draft.isNew && !!draft.refused && this.hasChanges(draft, offWeeks);
    const hasMore = !draft.isNew && this.moreColumns.length > 0;
    const moreOpen = hasMore && !!draft.moreOpen;
    const name = this.nameOf(draft.values);
    // A field's name for screen readers: what the blank row adds, or that a refused row's
    // change isn't saved, read as the director tabs through.
    const named = (label) => {
      if (draft.isNew) {
        return `${this.addLabel}: ${label}`;
      }
      return notSaved ? `${label}, not saved` : label;
    };
    const cell = (col) => {
      const value = draft.values[col.fieldName];
      const className = `cell cell_${col.type || "text"} herecomesthe-cell${
        col.fieldName === "Name" ? " herecomesthe-name" : ""
      }`;
      if (col.type === "readonly") {
        const saved = draft.isNew ? {} : draft.original || {};
        // The rule reads quietly; an exception (exceptionFor) is a value.
        const exception = !!col.exceptionFor && !!col.exceptionFor(saved);
        // A problem the row has (problemFor): the needs-a-look corner on this cell.
        const problem =
          !draft.isNew && col.problemFor ? col.problemFor(saved) || null : null;
        return {
          key: `${draft.key}-${col.fieldName}`,
          fieldName: col.fieldName,
          className: problem ? `${className} has-guess` : className,
          isReadonly: true,
          fixedClass: exception ? "fixed exception" : "fixed",
          fixedText: col.textFor ? col.textFor(saved) || "" : "",
          problem
        };
      }
      if (col.type === "often") {
        return this.oftenCell(col, draft, className, named);
      }
      if (col.type === "days") {
        return this.daysCell(col, draft, className, named);
      }
      if (col.type === "seats") {
        return this.seatsCell(col, draft, className, named);
      }
      if (col.savedOnly && draft.isNew) {
        const shown = (col.options || []).find((o) => o.value === value);
        return {
          key: `${draft.key}-${col.fieldName}`,
          fieldName: col.fieldName,
          className,
          isFixed: true,
          fixedText: shown ? shown.label : ""
        };
      }
      return {
        key: `${draft.key}-${col.fieldName}`,
        fieldName: col.fieldName,
        className: col.more
          ? `more-field more-field_${col.type || "text"}`
          : className,
        // The blank row's fields say what they add ("Add Bunk: Name"); a refused row's
        // fields say they aren't saved, read as the director tabs through them.
        label: named(col.label),
        // The blank row says what it is for in its first field; a number column may say what
        // its blank means ("No minimum").
        placeholder:
          draft.isNew && col.fieldName === firstText
            ? this.addLabel
            : col.placeholder || "",
        isAddName: draft.isNew && col.fieldName === firstText,
        // The blank row never shows "Complete this field": its + stays greyed out instead.
        required: !!col.required && !draft.isNew,
        disabled: draft.isNew && !!draft.adding,
        options: this.rowOptions(col, draft),
        // A choice not made reads as the column's name, quietly, never "Select an Option"; the
        // blank row's first choice says what it adds ("Add to Chugim").
        pickPlaceholder:
          draft.isNew && col.fieldName === firstText
            ? this.addLabel
            : col.label,
        isText: isText(col),
        sameName: col.fieldName === "Name" && sameNames.has(draft.key),
        canMerge: col.fieldName === "Name" && mergeable,
        mergeLabel: this.mergeLabel,
        // Named for its row, so a screen reader can tell the buttons apart.
        mergeName: `${this.mergeLabel} ${this.nameOf(draft.original)}`.trim(),
        overlaps: col.fieldName === "Name" && overlaps.has(draft.key),
        lookNote:
          this.notesAsDot && col.fieldName === "Name" && !draft.isNew
            ? this.draftNotes.get(draft.key) ||
              (this.rowNotes || {})[draft.original.Id] ||
              ""
            : "",
        overlapLabel: this.overlapLabel,
        isNumber: col.type === "number",
        // A number's unit beside it (col.unitFor(value)): "1 time block" (word walk W1).
        unit: col.unitFor ? col.unitFor(draft.values[col.fieldName]) : "",
        min: col.min,
        ...refusals(col),
        isDate: col.type === "date",
        isTime: col.type === "time",
        isCheckbox: col.type === "checkbox",
        // A picklist a new name can be added to (col.addName: c/namePick).
        isNamePick: col.type === "picklist" && !!col.addName,
        addTo: col.addName ? col.addName.to : undefined,
        taken: col.addName ? col.options.map((o) => o.label) : undefined,
        isPicklist: col.type === "picklist" && !col.addName,
        isWho: col.type === "who",
        whoSummary:
          col.type === "who" ? this.whoSummary(col, draft) : undefined,
        whoClass:
          col.type === "who" && !this.whoIsRule(draft)
            ? "who exception"
            : "who",
        whoButton: draft.whoOpen ? "Done" : "Edit",
        // Named for its row, so a screen reader can tell the buttons apart.
        whoName: `${draft.whoOpen ? "Done" : "Edit"}: ${col.label}, ${
          name || this.addLabel
        }`,
        value: this.shownChoice(col, draft, value),
        checked: col.type === "checkbox" ? !!value : undefined
      };
    };
    const weekCells = this.weekCells(draft, offWeeks);
    const weeks = this.weeksInWords(weekCells);
    const selected = !draft.isNew && draft.original.Id === this.detailsOpenFor;
    return {
      key: draft.key,
      isRow: true,
      whoKey: `${draft.key}-who`,
      whoOpen: !!whoColumn && draft.whoOpen,
      who: draft.who,
      whoOptions: this.whoOptionsOf(whoColumn, draft),
      // The ticks' label: whose they are, and "everyone" while none is ticked.
      whoLabel: whoColumn
        ? `${whoColumn.label}: ${name}${
            draft.who.length === 0 ? ` (${this.whoNames(whoColumn, [])})` : ""
          }`
        : "",
      hasDetails: !!this.detailsLabel && !draft.isNew,
      detailsName: `${name} Details`.trim(),
      detailsOpen: selected ? "true" : "false",
      detailsGlyphClass: selected
        ? "scheduler-glyph turned"
        : "scheduler-glyph",
      // The row's own details (its more columns), opened from its chevron.
      hasMore,
      moreOpen,
      moreOpenText: moreOpen ? "true" : "false",
      moreKey: `${draft.key}-more`,
      moreName: `${name} Details`.trim(),
      moreGlyphClass: moreOpen ? "scheduler-glyph turned" : "scheduler-glyph",
      moreCells: moreOpen
        ? this.moreColumns.map((col) => this.shownAs(cell(col), col, draft))
        : [],
      note: draft.isNew
        ? ""
        : this.draftNotes.get(draft.key) || notes[draft.original.Id] || "",
      actions:
        draft.isNew || this.readOnly
          ? []
          : ((this.rowActions || {})[draft.original.Id] || []).map(
              (action) => ({
                ...action,
                key: `${draft.key}-${action.key}`,
                name: action.key
              })
            ),
      endActions:
        draft.isNew || this.readOnly
          ? []
          : ((this.endActions || {})[draft.original.Id] || []).map(
              (action) => ({
                key: `${draft.key}-end-${action.key}`,
                name: action.key,
                label: action.label,
                // Named for its row, so a screen reader can tell the buttons apart; or the screen's.
                title: action.title || `${action.label} ${name}`.trim()
              })
            ),
      isNew: draft.isNew,
      rowClass: [
        "row herecomesthe-row",
        draft.isNew
          ? "add-row"
          : (this.rowClasses || {})[draft.original.Id] || "",
        notSaved ? "not-saved" : "",
        moreOpen ? "row_open" : "",
        // Its details are open beside the table: the 2 px selection line (activities.html).
        selected ? "row_selected" : "",
        draft.asking ? "row_asking" : "",
        this.readOnly ? "row_read" : ""
      ]
        .filter((c) => c)
        .join(" "),
      notSaved,
      // The blank row is locked while it is being added, so nothing typed is lost or added twice.
      locked: draft.isNew && !!draft.adding,
      deleteLabel: `Delete ${name}`.trim(),
      cells: this.mainColumns.map((col) => this.shownAs(cell(col), col, draft)),
      editable: !this.readOnly,
      weekCells,
      weeksText: weeks.text,
      weeksTextClass: weeks.exception ? "weeks-text exception" : "weeks-text",
      weeksName: `${name || this.addLabel}: ${this.weeksHeading || ""}`.trim()
    };
  }

  /** A cell as the table shows it: with its guess, or, read only, as words. */
  shownAs(built, col, draft) {
    return this.readOnly
      ? readOnlyCell(built, col, draft)
      : this.withGuess(built, col, draft);
  }

  /** A saved row's cell whose value an import guessed: it carries the corner mark. */
  withGuess(built, col, draft) {
    const guess =
      !draft.isNew &&
      ((this.guesses || {})[draft.original.Id] || {})[col.fieldName];
    if (!guess) {
      return built;
    }
    return {
      ...built,
      className: `${built.className} has-guess`,
      guess: guess.words,
      guessName: guess.name,
      guessField: guess.field,
      guessWordsOnly: !!guess.wordsOnly
    };
  }

  /** Looks right on a guess: the screen forgets it; then the cursor stays in that cell. */
  handleConfirmGuess(event) {
    const { guessRow, guessField, guessColumn } = event.currentTarget.dataset;
    const draft = this.rowFor(guessRow);
    if (!draft || draft.isNew) {
      return;
    }
    const name = this.nameOf(draft.values);
    // The cursor goes to the cell's field now, while the row still holds it (a field shown only
    // while the row is edited, such as how often's numbers, can't take it once the mark is gone).
    this.focusTaken = { key: guessRow, field: guessColumn };
    this.applyTakenFocus();
    this.dispatchEvent(
      new CustomEvent("confirmguess", {
        detail: {
          recordId: draft.original.Id,
          field: guessField,
          onDone: () => {
            this.announce(`${name}: looks right`.trim());
            this.focusTaken = { key: guessRow, field: guessColumn };
            this.applyTakenFocus();
          }
        }
      })
    );
  }

  weekCells(draft, offWeeks) {
    if (!this.hasWeeks) {
      return [];
    }
    const saved = this.savedOff(draft, offWeeks);
    const name = this.nameOf(draft.values) || this.addLabel;
    return this._weeks.map((week, index) => ({
      key: `${draft.key}-week-${week.Id}`,
      weekId: week.Id,
      number: index + 1,
      checked: draft.weekTicks.has(week.Id)
        ? draft.weekTicks.get(week.Id)
        : !saved.has(week.Id),
      label: `${name} · ${week.Name}`
    }));
  }

  /**
   * The weeks as the exception, in words: "Every week" (the rule, quiet), "Off Week 3" or
   * "Off Weeks 1, 6–7" (the weeks it is off, by their place in the season), "No weeks".
   */
  weeksInWords(cells) {
    const words = this._weekWords;
    const off = cells.filter((c) => !c.checked).map((c) => c.number);
    if (off.length === 0) {
      return { text: words.every, exception: false };
    }
    if (off.length === cells.length) {
      return { text: words.none, exception: true };
    }
    return {
      text: `${words.off} ${off.length > 1 ? words.many : words.one} ${ranges(off)}`,
      exception: true
    };
  }

  /**
   * The section's rule in its words ("Every bunk", "Every bunk but Bunk 1" when one isn't there
   * then), "Everyone", or the names chosen.
   */
  whoSummary(column, draft) {
    const rule = this.whoRule;
    if (rule && sameIds(draft.who, rule.ids || [])) {
      const id = draft.original && draft.original.Id;
      const missing = (id && (this.whoMissing || {})[id]) || [];
      return missing.length
        ? `${rule.words} but ${missing.join(", ")}`
        : rule.words;
    }
    return this.whoNames(column, draft.who);
  }

  /** Whether the row covers who it would by default: everyone, or its section's rule. */
  whoIsRule(draft) {
    const rule = this.whoRule;
    return rule ? sameIds(draft.who, rule.ids || []) : draft.who.length === 0;
  }

  /**
   * "How often": bars at rest, scaled to the camp's highest weekly count (column scale), never
   * capped at five (decision 42); the two numbers in their place under the pointer or while the
   * row is edited. At least is filled, up to at most is a tint, the rest empty slots.
   */
  oftenCell(col, draft, className, named) {
    const min = draft.values[col.fieldName];
    const max = draft.values[col.maxField];
    const noMax = !!col.noMaxField && !!draft.values[col.noMaxField];
    const least = Number(min) || 0;
    const most = noMax ? least : Math.max(Number(max) || 0, least);
    const scale = Math.max(Number(col.scale) || 1, least, most);
    const bars = [];
    for (let i = 1; i <= scale; i += 1) {
      const kind =
        i <= least ? " bar_min" : noMax || i <= most ? " bar_max" : "";
      bars.push({ key: `${draft.key}-bar-${i}`, className: `bar${kind}` });
    }
    let words = isBlank(min) ? "" : `${least}`;
    if (!isBlank(min) && noMax) {
      words = `${least} or more`;
    } else if (!isBlank(min) && most > least) {
      words = `${least}–${most}`;
    }
    // A count carries its unit (word walk W1): "2–3 a week".
    if (words && col.unit) {
      words = `${words} ${col.unit}`;
    }
    return {
      key: `${draft.key}-${col.fieldName}`,
      fieldName: col.fieldName,
      className,
      isOften: true,
      // The blank row is typed in, so it shows its numbers, not bars.
      showBars: !draft.isNew,
      oftenClass: draft.isNew ? "often often_open" : "often",
      bars,
      oftenName: `${col.label}: ${words}`.trim(),
      oftenText: words,
      value: min,
      maxValue: max,
      maxField: col.maxField,
      minLabel: named(col.minLabel || col.label),
      maxLabel: named(col.maxLabel || col.label),
      min: col.min,
      required: !!col.required && !draft.isNew,
      disabled: draft.isNew && !!draft.adding
    };
  }

  /**
   * The days, as the weeks: every day is the rule, read quietly ("Every day"); otherwise the
   * days it runs ("Mon Wed Fri"), or the one it skips ("Off Fri"). Under the pointer or while the
   * row is edited, one tick per day in their place, saved with the row.
   */
  daysCell(col, draft, className, named) {
    const days = col.days || [];
    // A strip chooses the days the camp runs, the days numbers count from: always weekdays.
    const said = (day) => (col.strip ? day.label : spokenWeekday(day.label));
    const short = (day) =>
      (!col.strip && numberedWeekday(day.label)) ||
      day.short ||
      SHORT_DAYS[day.label] ||
      day.label;
    const on = days.filter((day) => !!draft.values[day.fieldName]);
    const off = days.filter((day) => !draft.values[day.fieldName]);
    let text;
    if (off.length === 0) {
      text = col.every || "Every day";
    } else if (on.length === 0) {
      text = col.none || "No days";
    } else if (off.length === 1 && on.length > 1) {
      text = `Off ${short(off[0])}`;
    } else {
      text = on.map(short).join(" ");
    }
    const name = this.nameOf(draft.values) || this.addLabel;
    return {
      key: `${draft.key}-${col.fieldName}`,
      fieldName: col.fieldName,
      // strip: the ticks always show, never the words (Programs' "Runs on", programs.png).
      className: col.strip ? `${className} days_strip` : className,
      isDays: true,
      daysText: text,
      // The blank row's days are still to choose: quiet, not an exception.
      daysTextClass:
        off.length === 0 || draft.isNew
          ? "rest days-text"
          : "rest days-text exception",
      daysName: `${name}: ${col.label}`,
      dayCells: days.map((day) => ({
        key: `${draft.key}-${day.fieldName}`,
        fieldName: day.fieldName,
        short: short(day),
        label: named(said(day)),
        checked: !!draft.values[day.fieldName],
        disabled: draft.isNew && !!draft.adding
      }))
    };
  }

  /**
   * Seats (repo ADR 0018; desktop D3: "No limit" is unmistakable): words at rest, "No limit" when
   * ticked, the number, or nothing while it is blank. 0 is a number, not closed (Greg,
   * 2026-10-26); blank and 0 carry the cell's needs-a-look corner; the number and the No limit tick in their place under the
   * pointer or while the row is edited. The number waits while No limit is ticked.
   */
  seatsCell(col, draft, className, named) {
    const seats = draft.values[col.fieldName];
    const noLimit = !!draft.values[col.noLimitField];
    let words = "";
    if (noLimit) {
      words = col.noLimitLabel || "No limit";
    } else if (!isBlank(seats)) {
      words = String(seats);
    }
    const locked = draft.isNew && !!draft.adding;
    return {
      key: `${draft.key}-${col.fieldName}`,
      fieldName: col.fieldName,
      className,
      isSeats: true,
      // The blank row is typed in, so it shows its fields, not words.
      seatsClass: draft.isNew ? "seats seats_open" : "seats",
      seatsText: words,
      // "No limit" is what the director chose: a value, never quiet.
      seatsTextClass: "rest seats-text",
      value: noLimit ? null : seats,
      label: named(col.label),
      min: col.min,
      disabled: locked || noLimit,
      noLimitField: col.noLimitField,
      noLimitLabel: named(col.noLimitLabel || "No limit"),
      noLimitText: col.noLimitLabel || "No limit",
      noLimit,
      noLimitDisabled: locked
    };
  }

  /** A field's value as shown: a blank choice is its "None" option, when it has one. */
  shownChoice(col, draft, value) {
    if (col.type === "checkbox" || col.type === "who") {
      return undefined;
    }
    if (
      col.type === "picklist" &&
      isBlank(value) &&
      (this.rowOptions(col, draft) || []).some((o) => o.value === "")
    ) {
      return "";
    }
    return value;
  }

  /** A picklist's choices in one row: its own (optionsFor), less the row's own record. */
  rowOptions(col, draft) {
    const saved = draft.isNew ? {} : draft.original || {};
    let options = col.optionsFor ? col.optionsFor(saved) : col.options;
    if (col.optionsForValues) {
      options = col.optionsForValues(draft.values || {});
    }
    return col.excludeSelf
      ? (options || []).filter(
          (option) => !option.value || option.value !== saved.Id
        )
      : options;
  }

  /**
   * The who ticks one row offers: its own (optionsForValues, from what it holds now), or all. A
   * division or group the row names, saved or ticked, stays offered among its own, so it can be
   * unticked (ELECT-7.4: a set's block moved to another program).
   */
  whoOptionsOf(column, draft) {
    if (!column) {
      return [];
    }
    if (!column.optionsForValues) {
      return column.options;
    }
    const own = column.optionsForValues(draft.values || {});
    const offered = new Set(own.map((option) => option.value));
    const named = new Set([...(draft.savedWho || []), ...(draft.who || [])]);
    const kept = (column.options || []).filter(
      (option) => named.has(option.value) && !offered.has(option.value)
    );
    return [...own, ...kept];
  }

  /**
   * Names for these choices, never a record Id (CORE-6.6): one this column doesn't offer (another
   * program's, say) is counted, "and 1 other"; with `known`, only those on screen.
   */
  whoNames(column, ids, known) {
    if (ids.length === 0) {
      return column.everyone || "Everyone";
    }
    const names = new Map(
      (column.options || []).map((option) => [option.value, option.label])
    );
    const shown = ids.map((id) => names.get(id)).filter((name) => name);
    const others = ids.length - shown.length;
    if (known || others === 0) {
      return shown.join(", ");
    }
    const counted = `${others} ${others === 1 ? "other" : "others"}`;
    return shown.length ? `${shown.join(", ")} and ${counted}` : counted;
  }

  // ---------- typing ----------

  handleWhoToggle(event) {
    const draft = this.rowFor(event.currentTarget.dataset.rowKey);
    draft.whoOpen = !draft.whoOpen;
    this.touch(draft);
    if (!draft.whoOpen) {
      // Done: the choice is made.
      this.commit(draft.key, false);
    }
  }

  /** The row's chevron: its details open under it, or close. Nothing is saved by it. */
  handleMoreToggle(event) {
    const draft = this.rowFor(event.currentTarget.dataset.rowKey);
    draft.moreOpen = !draft.moreOpen;
    this.touch(draft);
  }

  handleWhoChange(event) {
    const draft = this.rowFor(event.target.dataset.rowKey);
    if (!draft.isNew && draft.seenWho === null) {
      draft.seenWho = [...draft.savedWho];
    }
    draft.who = [...event.detail.value];
    draft.dirty = true;
    this.touch(draft);
  }

  /** A fix from the row's note, or an action at its end: a change to that row, saved at once. */
  handleRowAction(event) {
    const { rowKey, action, end } = event.currentTarget.dataset;
    const draft = this.rowFor(rowKey);
    const offered = end ? this.endActions || {} : this.rowActions || {};
    const chosen = (offered[draft.original.Id] || []).find(
      (a) => a.key === action
    );
    Object.keys(chosen.changes).forEach((field) => {
      this.setValue(draft, field, chosen.changes[field]);
    });
    this.focusAfterAction = {
      key: draft.key,
      id: event.currentTarget.dataset.id
    };
    this.touch(draft);
    this.commit(draft.key, false);
  }

  async handleTick(event) {
    const { rowKey, week } = event.target.dataset;
    const box = event.target;
    const ticked = box.checked;
    let draft = this.rowFor(rowKey);
    if (!draft.isNew && !ticked && typeof this.beforeWeekOff === "function") {
      // A question first (the desktop's "Turn off … for Week 3?" when it has placements).
      const weekName = (this._weeks.find((w) => w.Id === week) || {}).Name;
      // The question takes focus and covers the row, so the row keeps its strip shown until it
      // is answered: then the tick is still there for focus to come back to (WCAG 2.4.3).
      draft.asking = true;
      this.touch(draft);
      let go;
      try {
        go = await this.beforeWeekOff({
          recordId: draft.original.Id,
          name: this.nameOf(draft.values),
          weekId: week,
          weekName
        });
      } finally {
        // Back on the tick (WCAG 2.4.3), while the row still shows its strip: the page can't
        // reach inside this table to put it there itself.
        if (box.isConnected && typeof box.focus === "function") {
          box.focus();
        }
        // The page may have redrawn meanwhile (it is busy while it looks), making a new row.
        draft = this.rowFor(rowKey) || draft;
        draft.asking = false;
        this.touch(draft);
      }
      if (!go) {
        box.checked = true;
        this.touch(draft);
        return;
      }
    }
    draft.weekTicks = new Map(draft.weekTicks).set(week, ticked);
    draft.dirty = true;
    this.touch(draft);
    if (!draft.isNew) {
      // As on the desktop, a week tick on a saved row is saved the moment it is clicked.
      this.commit(draft.key, false);
    }
  }

  handleChange(event) {
    const { rowKey, field } = event.target.dataset;
    const draft = this.rowFor(rowKey);
    const column = this.fieldColumn(field);
    let value =
      event.target.type === "checkbox" || event.target.type === "toggle"
        ? event.target.checked
        : event.detail.value;
    if (column) {
      value = fromInput(column, value);
    }
    // Handed over (WEEK-6.10): from now on the value itself says whether Add is ready.
    if (draft.typed && draft.typed.has(field)) {
      draft.typed = new Set(draft.typed);
      draft.typed.delete(field);
    }
    this.setValue(draft, field, value);
    draft.dirty = true;
    this.touch(draft);
  }

  /**
   * 'Add "Drama" to activities' in a picklist that takes new names: the column makes it
   * (col.addName.make(name), giving its record Id) and the row takes it as if picked.
   */
  async handleAddName(event) {
    const { rowKey, field } = event.target.dataset;
    const column = this.fieldColumn(field);
    if (!column || !column.addName) return;
    const id = await column.addName.make(event.detail.name);
    const draft = this.rowFor(rowKey);
    if (!id || !draft) return;
    this.setValue(draft, field, id);
    draft.dirty = true;
    this.touch(draft);
    // A saved row is saved now, as a week's tick is: the row may have been left while the
    // activity was being made, and its own save would then have gone without it.
    if (!draft.isNew) {
      this.commit(draft.key, false);
    }
  }

  setValue(draft, field, value) {
    draft.values = { ...draft.values, [field]: value };
    if (draft.isNew) {
      return;
    }
    // While a change is being saved, it is what typing is compared with.
    const before =
      draft.inFlight && field in draft.inFlight
        ? draft.inFlight[field]
        : draft.original[field];
    if (!draft.changed.has(field)) {
      draft.seen[field] = before;
    }
    if (sameValue(value, before)) {
      draft.changed.delete(field);
      delete draft.seen[field];
    } else {
      draft.changed.add(field);
    }
    if (!this.hasChanges(draft)) {
      // Typed back to what is saved: nothing is left unsaved.
      draft.refused = false;
    }
  }

  /**
   * WEEK-6.10: typing in a date or time field. Salesforce's date and time fields hand over what
   * was typed only when they are left (or a day is picked), so the blank row notes it: its Add
   * is ready, and Enter or Add hands it over first.
   */
  handleTyping(event) {
    const { rowKey, field } = event.currentTarget.dataset;
    const draft = this.rowFor(rowKey);
    if (!draft || !draft.isNew) {
      return;
    }
    // The words in the box itself, where the browser shows them; typed all away, Add waits again.
    const box = event.composedPath ? event.composedPath()[0] : null;
    const empty = !!box && typeof box.value === "string" && !box.value.trim();
    if (empty === !draft.typed.has(field)) {
      return;
    }
    draft.typed = new Set(draft.typed);
    if (empty) {
      draft.typed.delete(field);
    } else {
      draft.typed.add(field);
    }
    this.touch(draft);
  }

  /**
   * The date or time field the cursor is in, in this row, hands over what was typed in it (its
   * own blur, as leaving it does; it stays the row's, so the row isn't saved as left). Returns
   * that field, to put the cursor back in, or null.
   */
  handOverTyping(key) {
    const field = this.template.activeElement;
    if (
      !field ||
      !field.dataset ||
      field.dataset.rowKey !== key ||
      !["date", "time"].includes(field.type)
    ) {
      return null;
    }
    this.handingOver = true;
    try {
      field.blur();
    } finally {
      this.handingOver = false;
    }
    return field;
  }

  /** Enter saves the row; Escape puts a saved row back as it was. */
  handleRowKeyDown(event) {
    const key = event.currentTarget.dataset.row;
    const from = event.target.tagName;
    if (event.key === "Enter" && from === "LIGHTNING-INPUT") {
      event.preventDefault();
      // WEEK-6.10: a date or time typed and not yet handed over counts, as on the desktop.
      const typedIn = this.handOverTyping(key);
      this.commit(key, true, event.target.dataset.field);
      if (typedIn) {
        typedIn.focus();
      }
    } else if (
      event.key === "Escape" &&
      key !== ADD &&
      (["LIGHTNING-INPUT", "LIGHTNING-COMBOBOX"].includes(from) ||
        // A who picker, found by its data-id: its tag carries the namespace once installed.
        event.target.dataset.id === "name-pick") &&
      !event.defaultPrevented &&
      // Escape in a date or time field closes its picker; it doesn't undo the row.
      !["date", "time"].includes(event.target.type)
    ) {
      this.revert(key);
    }
  }

  /** Leaving a row (for anywhere outside it and its who picker) saves it. */
  handleRowLeave(event) {
    const key = event.currentTarget.dataset.row;
    if (this.handingOver || insideOf(key, event.relatedTarget)) {
      return;
    }
    this.commit(key, false);
  }

  handleAdd() {
    this.commit(ADD, true, "add");
  }

  revert(key) {
    const draft = this.rowFor(key);
    if (!draft || draft.isNew) {
      return;
    }
    draft.values = { ...draft.original };
    draft.changed = new Set();
    draft.seen = {};
    draft.weekTicks = new Map();
    draft.who = [...draft.savedWho];
    draft.seenWho = null;
    draft.refused = false;
    this.touch(draft);
  }

  handleDelete(event) {
    const key = event.currentTarget.dataset.rowKey;
    const draft = this.rowFor(key);
    const name = this.nameOf(draft.original);
    const index = this.visibleDrafts.findIndex((d) => d.key === key);
    this.dispatchEvent(
      new CustomEvent("delete", {
        detail: {
          recordId: draft.original.Id,
          name,
          onDeleted: () => this.deleted(key, index, name)
        }
      })
    );
  }

  /**
   * The screen deleted the row and read the season again: it is said, and the cursor moves to
   * the row that took its place, else the row above, else the blank row, once the row is gone.
   */
  deleted(key, index, name) {
    this.announce(`Deleted ${name || ""}`.trim());
    this.focusAfterDelete = { key, index };
  }

  // ---------- saving, one row at a time ----------

  /**
   * Every required value filled in. withTyped: a date or time typed but not yet handed over
   * counts (the blank row's Add is ready for it; pressing it hands it over, WEEK-6.10).
   */
  complete(draft, withTyped = false) {
    return this.columns.every(
      (col) =>
        !col.required ||
        (col.savedOnly && draft.isNew) ||
        !isBlank(draft.values[col.fieldName]) ||
        (withTyped && !!draft.typed && draft.typed.has(col.fieldName))
    );
  }

  /** The row's inputs pass their own checks; shown under each field when `show`. */
  valid(key, show) {
    const inputs = [
      ...this.template.querySelectorAll(
        `lightning-input[data-row-key="${key}"], lightning-combobox[data-row-key="${key}"]`
      )
    ];
    return inputs.reduce((ok, input) => {
      const check = show ? input.reportValidity : input.checkValidity;
      return (typeof check === "function" ? check.call(input) : true) && ok;
    }, true);
  }

  /**
   * Queues the row for saving if it has something to save and can be saved. The blank row is
   * added only once it is filled in; leaving it half-typed keeps the typing, quietly (desktop).
   */
  commit(key, pressed, from) {
    const draft = this.rowFor(key);
    if (!draft || this.unknownObject) {
      return;
    }
    if (draft.isNew) {
      // Not filled in yet: nothing happens, and the + stays greyed out (desktop InlineAddRow).
      if (!draft.dirty || draft.adding || !this.complete(draft)) {
        // A date typed that turned out not to be one, pressed for: its field says why
        // (WEEK-6.10), never nothing at all.
        if (pressed && draft.dirty && !draft.adding) {
          this.valid(key, true);
        }
        return;
      }
      if (!this.valid(key, pressed)) {
        return;
      }
      draft.adding = true;
      draft.pressed = pressed;
      // Where the cursor was, to put it back if the add is refused (not after leaving the row).
      draft.from = pressed ? from : null;
      this.touch(draft);
    } else if (key === this.sending) {
      // Being saved: whether anything is left to save is known once the screen has reloaded.
    } else if (!this.hasChanges(draft) || !this.valid(key, true)) {
      return;
    }
    if (!this.queue.includes(key)) {
      this.queue = [...this.queue, key];
    }
    this.sendNext();
  }

  sendNext() {
    if (this.sending || this.conflict) {
      return;
    }
    while (this.queue.length) {
      const [key, ...rest] = this.queue;
      this.queue = rest;
      const draft = this.rowFor(key);
      if (draft && (draft.isNew ? draft.adding : this.hasChanges(draft))) {
        this.send(draft);
        return;
      }
    }
  }

  send(draft) {
    const sendAs = sentForms(this.columns);
    const offWeeks = this.offWeeks;
    const extras = { weeksOff: [], weeksBackOn: [] };
    let record;
    let seen = null;
    let seenWho = null;
    const who = [];
    if (draft.isNew) {
      // Kinds with no order of their own (an offering) are sent without one.
      const order = this.sortField
        ? { [this.sortField]: this.nextSortOrder }
        : {};
      record = toRecord(
        this.objectApiName,
        { ...order, ...draft.values },
        sendAs
      );
      if (draft.who.length > 0) {
        who.push({ row: 0, targets: [...draft.who] });
      }
    } else {
      const changes = { Id: draft.original.Id };
      const before = {};
      draft.changed.forEach((field) => {
        changes[field] = draft.values[field];
        before[field] = draft.seen[field];
      });
      record = toRecord(this.objectApiName, changes, sendAs);
      seen = toRecord(this.objectApiName, before, sendAs);
      if (this.whoChanged(draft)) {
        who.push({ target: draft.original.Id, targets: [...draft.who] });
        seenWho = [...(draft.seenWho || draft.savedWho)];
      }
    }
    const saved = this.savedOff(draft, offWeeks);
    this.weekChanges(draft, offWeeks).forEach((ticked, week) => {
      if (ticked) {
        extras.weeksBackOn.push(...saved.get(week));
      } else if (draft.isNew) {
        extras.weeksOff.push({ row: 0, week });
      } else {
        extras.weeksOff.push({ target: draft.original.Id, week });
      }
    });
    if (this.whoColumn) {
      extras.who = who;
    }
    const sent = {
      changes: Object.fromEntries(
        [...draft.changed].map((field) => [field, draft.values[field]])
      ),
      who: seenWho ? [...draft.who] : null
    };
    this.sending = draft.key;
    draft.inFlight = draft.isNew ? null : sent.changes;
    this.dispatchEvent(
      new CustomEvent("save", {
        detail: {
          record,
          name: this.nameOf(draft.values),
          // What the page called the blank row's last send, if that was refused.
          sentBefore: draft.sentBefore || null,
          seen,
          extras,
          seenWho,
          onSaved: (result) => this.saved(draft.key, sent, result),
          onDoneUnshown: () => this.doneUnshown(draft.key, sent),
          onFailure: (work) => this.failed(draft.key, work),
          onUnknown: () => this.unknown(draft.key),
          // After onUnknown, once the screen has tried to read what is there.
          onRead: () => Promise.resolve().then(() => this.unsureRead()),
          onDone: () => this.done()
        }
      })
    );
  }

  /** The field its kind's table orders rows by (c/setupKinds); none for an offering. */
  get sortField() {
    return orderField(this.objectApiName);
  }

  /** After the last row: one more than the highest saved, so rows keep their order. */
  get nextSortOrder() {
    if (!this.sortField) {
      return null;
    }
    const orders = this.drafts
      .map((d) => d.original[this.sortField])
      .filter((n) => typeof n === "number");
    return orders.length ? Math.max(...orders) + 1 : this.drafts.length + 1;
  }

  saved(key, sent, result) {
    const answer = result || {};
    const draft = this.rowFor(key);
    if (answer.changed && answer.changed.length) {
      this.askAbout(key, answer);
      return;
    }
    if (answer.theirWho) {
      this.askAbout(key, answer);
      return;
    }
    if (key === ADD) {
      // The new row shows at once, as saved, until the screen reloads it.
      const values = { ...draft.values, Id: answer.id };
      const added = this.draftFor(values);
      added.original = { ...values };
      added.values = { ...values };
      // Who it covers, as sent, so its section keeps showing it until the reload says so.
      added.savedWho = [...draft.who];
      added.who = [...draft.who];
      // Read again before this answer came (a kept save, CORE-6.44): it is listed already.
      if (!this.drafts.some((row) => row.values.Id === answer.id)) {
        this.drafts = [...this.drafts, added];
      }
      this.announce(`${this.nameOf(draft.values)} added`.trim());
      // Its fields were locked while it was added, so nothing typed since is lost.
      this.addRow = this.blankRow();
      this.focusAddRow = !!draft.pressed;
      return;
    }
    if (draft) {
      draft.refused = false;
      // What was sent is saved now: typing since is compared with that, not with the old values.
      Object.keys(sent.changes).forEach((field) => {
        if (draft.changed.has(field)) {
          draft.seen[field] = sent.changes[field];
        }
      });
      if (sent.who) {
        draft.seenWho = sent.who;
      }
    }
    this.announce(`${draft ? this.nameOf(draft.values) : ""} saved`.trim());
  }

  /** Read to a screen reader every time, the same words again included (c/said, CORE-6.42). */
  announce(text) {
    this.refs.said?.say(text);
  }

  /**
   * Done, but the screen couldn't read it back (CORE-6.44): it was made or saved, so nothing is
   * left to send. A new row has no Id to show it by, so no row is added for it (one edited would be
   * sent as another new one): the blank row is emptied, and the screen's read shows the row.
   */
  doneUnshown(key, sent) {
    if (key !== ADD) {
      this.saved(key, sent, {});
      return;
    }
    const draft = this.rowFor(key);
    this.announce(`${this.nameOf(draft.values)} added`.trim());
    this.focusAddRow = !!draft.pressed;
    this.addRow = this.blankRow();
  }

  failed(key, work) {
    if (key === ADD) {
      // Refused: open again, with the cursor back where it was (the field, or the Add button).
      this.focusAfterRefusal = this.addRow.from;
      this.addRow = {
        ...this.addRow,
        adding: false,
        // Not sent after all (a question answered no): the refusal before still stands.
        sentBefore: work || this.addRow.sentBefore
      };
      return;
    }
    // Refused: marked as not saved until it is saved or put back.
    const draft = this.rowFor(key);
    if (draft) {
      draft.refused = true;
      this.touch(draft);
    }
  }

  /**
   * No answer came, so it may have been saved (CORE-6.25). A new row is never offered to send
   * again, which could make it twice: the blank row is emptied until the screen has read what is
   * there, and its words come back only if the row isn't. A change to a row may be sent again as it was (it says what it saw), so it is refused.
   */
  unknown(key) {
    if (key === ADD) {
      const pressed = !!this.addRow.pressed;
      // Kept aside until the screen has read what is there (unsureRead), with the rows there now.
      this.unsureAdd = {
        row: this.addRow,
        ids: new Set(this._rows.map((record) => record.Id))
      };
      this.addRow = this.blankRow();
      this.focusAddRow = pressed;
      return;
    }
    this.failed(key);
  }

  done() {
    const draft = this.rowFor(this.sending);
    if (draft) {
      draft.inFlight = null;
    }
    const was = this.sending;
    this.sending = null;
    // Only the blank row's own add unlocks it: one waiting its turn stays locked and goes next.
    if (was === ADD && this.addRow.adding) {
      this.addRow = { ...this.addRow, adding: false };
    }
    this.sendNext();
  }

  // ---------- someone else changed the row ----------

  askAbout(key, answer) {
    const draft = this.rowFor(key);
    const theirs = answer.theirs || {};
    const name = this.nameOf(draft.values) || this.nameOf(draft.original);
    const rows = (answer.changed || []).map((field) => {
      const column = this.fieldColumn(field) || {
        fieldName: field,
        label: field
      };
      return {
        key: field,
        field,
        where: `${name} · ${column.label}`,
        theirsValue: theirs[field],
        yoursValue: draft.values[field],
        value: typedValue(column, theirs[field])
      };
    });
    if (answer.theirWho) {
      const column = this.whoColumn;
      rows.push({
        key: "who",
        where: `${name} · ${column.label}`,
        yours: this.whoNames(column, draft.who),
        theirWho: answer.theirWho
      });
    }
    this.conflictFocused = false;
    this.conflict = { key, rows };
  }

  /**
   * The question's rows. Who someone else chose is named from the choices on screen, which the
   * reload after the save brings up to date (a bunk they just added is named once it has).
   */
  get conflictRows() {
    const whoColumn = this.whoColumn;
    return this.conflict.rows.map((row) => {
      if (row.theirWho) {
        return { ...row, theirs: this.whoNames(whoColumn, row.theirWho, true) };
      }
      const column = this.fieldColumn(row.field) || {};
      return {
        ...row,
        theirs: valueWords(column, row.theirsValue),
        yours: valueWords(column, row.yoursValue)
      };
    });
  }

  /** Theirs stays; the director's other changes to the row are still saved. */
  handleKeepTheirs() {
    const { key, rows } = this.conflict;
    const draft = this.rowFor(key);
    if (draft) {
      rows.forEach((row) => {
        if (row.theirWho) {
          draft.who = [...row.theirWho];
          draft.seenWho = null;
        } else {
          draft.values = { ...draft.values, [row.field]: row.value };
          draft.changed.delete(row.field);
          delete draft.seen[row.field];
        }
      });
      this.touch(draft);
    }
    this.closeConflict(key);
  }

  /** The same change again, naming what is there now. */
  handleUseYours() {
    const { key, rows } = this.conflict;
    const draft = this.rowFor(key);
    if (draft) {
      rows.forEach((row) => {
        if (row.theirWho) {
          draft.seenWho = [...row.theirWho];
        } else {
          draft.seen[row.field] = row.value;
          draft.changed.add(row.field);
        }
      });
      this.touch(draft);
    }
    this.closeConflict(key);
  }

  /** As Manual Build's question: Escape keeps theirs, and Tab stays on its two buttons. */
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

  closeConflict(key) {
    this.conflict = null;
    this.focusAfterQuestion = key;
    if (!this.queue.includes(key)) {
      this.queue = [key, ...this.queue];
    }
    this.sendNext();
  }
}

/** A column's width as a style, or none (the name shares what is left). */
function widthStyle(rem) {
  return rem ? `width: ${rem}rem` : "";
}

/** [1, 2, 3, 6] -> "1–3, 6". */
function ranges(numbers) {
  const out = [];
  let start = numbers[0];
  let last = numbers[0];
  numbers.slice(1).forEach((n) => {
    if (n === last + 1) {
      last = n;
      return;
    }
    out.push(start === last ? `${start}` : `${start}–${last}`);
    start = n;
    last = n;
  });
  out.push(start === last ? `${start}` : `${start}–${last}`);
  return out.join(", ");
}

/**
 * A cell read, not changed (readOnly): its value in words, as a worked-out column shows its own
 * (isReadonly). A blank is left blank; a checkbox says Yes or No.
 */
function readOnlyCell(built, col, draft) {
  if (built.isReadonly || built.isFixed) {
    return built;
  }
  const value = draft.values[col.fieldName];
  let text;
  if (built.isOften) {
    text = built.oftenText;
  } else if (built.isDays) {
    text = built.daysText;
  } else if (built.isSeats) {
    text = built.seatsText;
  } else if (built.isWho) {
    text = built.whoSummary;
  } else {
    text = readWords(col, value);
    if (text && built.unit) {
      text = `${text} ${built.unit}`;
    }
  }
  return {
    key: built.key,
    fieldName: built.fieldName,
    className: built.className,
    label: col.label,
    isReadonly: true,
    fixedClass: "fixed",
    fixedText: text || "",
    problem: null
  };
}

function sameValue(a, b) {
  return (isBlank(a) && isBlank(b)) || a === b;
}

function sameIds(a, b) {
  const set = new Set(b);
  return a.length === set.size && a.every((id) => set.has(id));
}

/**
 * Shapes a row for Apex: names the object, and sends each field in the form Apex takes (sendAs:
 * columnKinds' sentForms, giving times the zone marker Apex expects).
 */
function toRecord(objectApiName, values, sendAs) {
  const record = { sobjectType: objectApiName };
  Object.keys(values).forEach((field) => {
    let value = values[field];
    if (sendAs.has(field)) {
      value = sendAs.get(field)(value);
    }
    record[field] = value === "" || value === undefined ? null : value;
  });
  return record;
}
