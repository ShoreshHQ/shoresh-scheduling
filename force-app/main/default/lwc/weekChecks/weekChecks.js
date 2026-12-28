import { LightningElement, api } from "lwc";
import readAccepted from "@salesforce/apex/WeekAccepts.accepted";
import keepAccepted from "@salesforce/apex/WeekAccepts.accept";
import {
  checkLines,
  keptLine,
  priorityRowsOf,
  readKept,
  saidOf,
  SETUP_CHANGED_WORDS,
  spreadOf
} from "./lines";
import { reasonOf, saveFailed } from "c/errors";
import { moveWithin } from "c/railPop";

/** The Build list's line for a changed setup: not a line of the week's checks. */
/** How many of these Open lines are cells to fill, not ones the person cleared. */
const toFill = (lines) => lines.filter((line) => !line.kept).length;
const SETUP_ROW = {
  key: "setup-changed",
  text: SETUP_CHANGED_WORDS,
  acceptable: false
};

// The counter's lines, for Publish's question (c/publish), in the same words.
export { checkLines } from "./lines";

/**
 * The week's counter on the rail (wiki decisions 38 and 41; ADR 0008 part 7), shared by Manual
 * Build and Generated Schedule: one item, "29 of 35 placed", with the needs-a-look corner when
 * anything is off target. It opens a dropdown in the Edit menu's look: a slim bar of what is
 * placed, how many cells are still needed, the activities under their weekly goal and those over
 * their weekly limit ("placed of goal"), and what else needs a look. It replaces the desktop's
 * counter cards (Filled, Overlapping, Still needed, Spread across the week).
 *
 * It is the week's Why list (wiki engine care plan Q18; desktop FindingsRail "Still to place",
 * a list under the counter): nothing from the engine or the rule checks is on the grid, so every
 * explanation is a row here, in groups: Open (each Open cell and why, when the page knows), under,
 * over, to look at (overlapping cells, early-week goals, rules bent, hand-edit reminders, setup
 * changed, rain plan full), then notes with no cell (a blank setting taken as 1, the imported week).
 * A row naming a cell takes the director there without changing it.
 *
 * measure: c/engine measureWeek's answer for the week shown. scheduleId: the week's draft,
 * where accepts are kept (none yet: they last this visit only). resetKey: change it when a week is
 * shown fresh or rebuilt; the dropdown closes and the week's accepts are read again.
 *
 * Accept (wiki decisions 16 and 43; desktop FindingsRail "Accept"): hovering or focusing an
 * under or over row, or a line to look at, shows Accept, which tucks that line away and keeps it
 * with the week (Apex WeekAccepts, Greg 2026-10-30), so it stays away for anyone who opens the week
 * later; it comes back when it gets worse (an under or over row further off, an early-week goal
 * missing more: CORE-6.8) and stays away when it is the same or better. A Generated build clears
 * the week's accepts (the desktop's Rebuild). A line with no size (an Open cell, a note, a rule
 * bent) stays away until the line itself changes. A cell that breaks a
 * rule shared with other cells has nothing to accept (the desktop's OVERLAP), as on the desktop:
 * it goes when the clash is moved. Accept reaches the keyboard as the row after its line (Down),
 * says what it hid, and moves focus to the next line. The numbers stay the week's (the drawer
 * shows the same); the corner goes once every line is accepted, because each was looked at.
 *
 * Fires showactivity { activityId } when an under or over row is chosen (the page shows that
 * activity), locate (detail: the line, { key, kind, text, groupId, and for a cell dateValue
 * and blockId }) when a line to look at is (the page takes the director there), and accept
 * (detail: the row or line) when one is accepted.
 */
export default class WeekChecks extends LightningElement {
  @api measure;
  // A week built by hand is Open and short until it is done: those are counted, not marked.
  @api byHand = false;
  /**
   * Setup changed since the week was built: the list's first line to look at says so, in the
   * menu foot's words, and opens the same Update to match setup (event matchsetup). No mark.
   */
  @api setupChanged = false;
  // The camp's words, for an under or over row's unit ("2 bunks short").
  @api terms;
  _resetKey;
  _scheduleId;
  // Lines accepted, as kept with the week: { key, same, size }. A line is the same one when its
  // same matches, and stays away while its size is no bigger than the size accepted (CORE-6.8).
  accepted = [];
  // Which read of the week's accepts is the latest (an older answer is dropped).
  readTicket = 0;
  // Accepts still on their way to the server ({ scheduleId, line }): a read meanwhile keeps them.
  saving = [];
  // An Accept that couldn't be kept with the week, shown at the top of the dropdown (red text,
  // as a field error) until the next Accept or the week is read again.
  acceptProblem = "";
  // Why the week's accepts couldn't be read (WEEK-6.12): said until they are.
  unreadProblem = "";
  // After Accept: focus goes to the line now at this place in the list ({ index }).
  focusAfterRender = null;
  // What lookchange last said: nothing yet, so a new list says even that it has nothing.
  told = null;

  @api
  get resetKey() {
    return this._resetKey;
  }
  set resetKey(value) {
    if (value !== this._resetKey && this._resetKey !== undefined) {
      this.readAgain();
    }
    this._resetKey = value;
  }

  @api
  get scheduleId() {
    return this._scheduleId;
  }
  set scheduleId(value) {
    if (value !== this._scheduleId) {
      // The week's first save made its draft: what was accepted before is kept with it now.
      const before = this._scheduleId ? [] : this.accepted;
      this._scheduleId = value;
      this.readAgain(before);
      before.forEach((a) => this.keep(a, a.said));
    }
  }

  /** The week's accepts as kept with it: none shown from another week meanwhile. */
  async readAgain(carried = []) {
    const ticket = ++this.readTicket;
    this.unreadProblem = "";
    this.acceptProblem = "";
    const scheduleId = this._scheduleId;
    this.accepted = [
      ...carried,
      ...this.saving
        .filter((s) => s.scheduleId === scheduleId)
        .map((s) => s.line)
    ];
    if (!scheduleId) {
      return;
    }
    let kept;
    try {
      kept = readKept(await readAccepted({ scheduleId }));
    } catch (e) {
      // Not read: every line shows, as nothing was accepted (nothing is hidden by mistake), and
      // the dropdown says so (WEEK-6.12).
      if (ticket === this.readTicket) {
        this.unreadProblem = `Couldn't read what you accepted for this week. ${reasonOf(e)}`;
        this.acceptProblem = this.unreadProblem;
        this.say(this.unreadProblem);
      }
      return;
    }
    if (ticket !== this.readTicket) {
      return;
    }
    // Accepts made while it was read stay.
    this.accepted = [...kept, ...this.accepted];
  }

  get m() {
    return (
      this.measure || {
        placed: 0,
        total: 0,
        stillNeeded: 0,
        hasGoals: false,
        hasLimits: false,
        under: { count: 0, rows: [] },
        over: { count: 0, rows: [] },
        look: [],
        open: [],
        notes: [],
        offTarget: false
      }
    );
  }

  get placed() {
    return this.m.placed;
  }
  get placedWords() {
    return `of ${this.m.total} placed`;
  }
  get offTarget() {
    return this.m.offTarget;
  }
  /**
   * How many cells are Open: every one not placed, listed with a reason or not, but for those
   * accepted. One cleared by hand is not to fill, so it is counted apart.
   */
  get openCount() {
    const accepted = toFill(this.m.open || []) - toFill(this.openRows);
    return this.m.total - this.m.placed - accepted;
  }
  get clearedCount() {
    return this.openRows.length - toFill(this.openRows);
  }
  /** What there is to look at, in the list's own words: "3 Open · 2 short"; empty for nothing. */
  get rowWords() {
    const words = [
      this.openCount > 0 && `${this.openCount} Open`,
      this.underRows.length && `${this.underCount} short`,
      this.overRows.length && `${this.overCount} over`,
      this.lookRows.length && `${this.lookRows.length} to look at`,
      this.noteRows.length && "Notes",
      this.clearedCount && `${this.clearedCount} cleared by hand`
    ].filter(Boolean);
    // An Accept that wasn't kept is said in the list, even when nothing else is left there.
    if (!words.length && this.acceptProblem) {
      return "Needs a look";
    }
    return words.join(" · ");
  }
  get hasRows() {
    return this.rowWords !== "";
  }
  /**
   * Whether it brings the needs-a-look mark: anything does but cells the person cleared, and by hand
   * only a real problem.
   */
  get marked() {
    if (!this.byHand && (this.openCount > 0 || this.underRows.length > 0)) {
      return true;
    }
    return (
      this.overRows.length + this.lookRows.length + this.noteRows.length > 0 ||
      !!this.acceptProblem
    );
  }
  handleKeydown(event) {
    moveWithin(event, this.rows());
  }
  rows() {
    return [...this.template.querySelectorAll("[data-row]")];
  }
  /** The menu's keys reached these rows: the first, or from below the last. */
  @api
  focusRow(last) {
    this.rows()
      .at(last ? -1 : 0)
      ?.focus();
  }
  get barStyle() {
    const share = this.m.total ? (100 * this.m.placed) / this.m.total : 0;
    return `width: ${share}%;`;
  }
  get stillNeeded() {
    return this.m.stillNeeded;
  }
  /** No "0 still needed" line: a zero that asks for attention (design guide, wording rules). */
  get showStillNeeded() {
    return this.m.stillNeeded > 0;
  }
  /** Priorities met (CORE-6.4): "High priority 9 of 10 minimums met", then Low. Counts only. */
  get priorityRows() {
    return priorityRowsOf(
      this.m,
      this.terms ? this.terms.sIn("Activity") : undefined
    );
  }
  /** Spread across the week (CORE-6.4): sessions on a day of their own, of repeated sessions. */
  get spread() {
    return spreadOf(this.m);
  }

  /** Short, only while something is: no "0 short" (CORE-6.13; the desktop's grey 0 is gone). */
  get showUnder() {
    return this.m.under.count > 0;
  }
  get underCount() {
    return this.m.under.count;
  }
  /** The counter's lines still shown (c/weekChecks lines.js). */
  get lines() {
    const t = this.terms;
    return checkLines(
      this.m,
      this.accepted,
      t ? { one: t.sIn("Group"), many: t.pIn("Group") } : undefined
    );
  }
  get underRows() {
    return this.lines.under;
  }
  /** Over, only while something is: no "0 over" (CORE-6.13). */
  get showOver() {
    return this.m.over.count > 0;
  }
  get overCount() {
    return this.m.over.count;
  }
  get overRows() {
    return this.lines.over;
  }
  /** Open cells and why (Generated: the engine's words). An Open cell can be accepted. */
  get openRows() {
    return this.lines.open;
  }
  /** Lines with no cell to go to. */
  get noteRows() {
    return this.lines.notes;
  }
  get lookRows() {
    return this.setupChanged
      ? [SETUP_ROW, ...this.lines.look]
      : this.lines.look;
  }

  /**
   * Accept: the line goes for this visit, it is said, and focus moves to the line now in its
   * place (the next one), else the one before, else the counter. The dropdown stays open.
   */
  handleAccept(event) {
    // The dropdown's own click handling would close it: Accept keeps it open.
    event.stopPropagation();
    const key = event.currentTarget.dataset.key;
    const all = [
      ...this.openRows,
      ...this.underRows,
      ...this.overRows,
      ...this.lookRows,
      ...this.noteRows
    ];
    const index = all.findIndex((line) => line.key === key);
    if (index < 0) {
      return;
    }
    const line = all[index];
    const said = saidOf(line);
    const accepted = { key, same: line.same, size: line.size, said };
    this.accepted = [...this.accepted, accepted];
    // Said through the week editor's one live region (the `said` event), never one of this
    // component's own: the dropdown is a menu (c/railSub), and a menu holds only its rows (axe
    // aria-required-children, found in the org 2026-12-26).
    this.say(`Accepted: ${said}.`);
    // The week's accepts still unread stay said (WEEK-6.12).
    this.acceptProblem = this.unreadProblem;
    if (this.acceptProblem) {
      this.say(this.acceptProblem);
    }
    this.focusAfterRender = { index };
    this.dispatchEvent(new CustomEvent("accept", { detail: line }));
    this.keep(accepted, said);
  }

  /**
   * A space between a row's name and its numbers: separate pieces of text are read as one word by
   * the check that the spoken name holds what is seen (WCAG 2.5.3, axe label-content-name).
   */
  get space() {
    return " ";
  }

  /** Words for screen readers: the week editor says them in its own live region (event `said`). */
  say(text) {
    this.dispatchEvent(new CustomEvent("said", { detail: { text } }));
  }

  /** Keeps the accept with the week; if it can't be, says it lasts only until the week is left. */
  async keep(line, said) {
    const scheduleId = this._scheduleId;
    if (!scheduleId) {
      return;
    }
    const entry = { scheduleId, line };
    this.saving = [...this.saving, entry];
    try {
      await keepAccepted({
        scheduleId,
        line: keptLine(line)
      });
    } catch (e) {
      // Shown in the dropdown and said once through the editor.
      // CORE-6.25: with no answer it may have been kept.
      this.acceptProblem = saveFailed(
        `Couldn't keep this Accept with the week: ${said}.`,
        e,
        {
          whether: `the Accept on ${said} was kept with the week`,
          look: "Open this week again to see whether it stayed."
        }
      );
      this.say(this.acceptProblem);
    } finally {
      this.saving = this.saving.filter((e) => e !== entry);
    }
  }

  renderedCallback() {
    const look = { words: this.rowWords, marked: this.marked };
    if (this.told?.words !== look.words || this.told?.marked !== look.marked) {
      this.told = look;
      this.dispatchEvent(new CustomEvent("lookchange", { detail: look }));
    }
    const focus = this.focusAfterRender;
    if (!focus) {
      return;
    }
    this.focusAfterRender = null;
    const lines = [...this.template.querySelectorAll("[data-line]")];
    const target = lines[Math.min(focus.index, lines.length - 1)];
    if (target) {
      target.focus();
      return;
    }
    // Nothing left to look at, so its row is gone: the page puts focus on the menu's word.
    this.dispatchEvent(new CustomEvent("looked"));
  }

  handleActivity(event) {
    this.dispatchEvent(
      new CustomEvent("showactivity", {
        detail: { activityId: event.currentTarget.dataset.activity }
      })
    );
  }

  handleLocate(event) {
    if (event.currentTarget.dataset.key === SETUP_ROW.key) {
      this.dispatchEvent(new CustomEvent("matchsetup"));
      return;
    }
    const line = [...this.m.look, ...(this.m.open || [])].find(
      (l) => l.key === event.currentTarget.dataset.key
    );
    if (line) {
      this.dispatchEvent(new CustomEvent("locate", { detail: line }));
    }
  }
}
