import { LightningElement, api, wire } from "lwc";
import getLearned from "@salesforce/apex/LearnedController.getLearned";
import getLearnedHistory from "@salesforce/apex/LearnedController.getLearnedHistory";
import changeLearned from "@salesforce/apex/LearnedController.changeLearned";
import changeLearnedIn from "@salesforce/apex/LearnedController.changeLearnedIn";
import forgetLearned from "@salesforce/apex/LearnedController.forgetLearned";
import restoreLearned from "@salesforce/apex/LearnedController.restoreLearned";
import undoChangeLearned from "@salesforce/apex/LearnedController.undoChangeLearned";
import forgetLearnedPattern from "@salesforce/apex/LearnedController.forgetLearnedPattern";
import installedVersion from "@salesforce/apex/AppVersion.installedVersion";
import { failed, outcomeKnown, saveFailed, SUPPORT_EMAIL } from "c/errors";
import { pressed } from "c/pressed";
import { savingNow } from "c/savingNow";
import { buildTerms } from "c/terms";
import { builtInRows } from "./builtIn";
import { historyLines } from "./history";
import { isAnswer, matches, speller } from "./view";

const PAGE = 25;
// LearnedEvents.forCamp reads the newest 5000: a full read means older ones were left out.
const HISTORY_LIMIT = 5000;
const SEARCH_AT = 15;
export const KNEW = "Shoresh already knew this";
const UNDO_WORDS = { changed: "Undo changing", forgotten: "Undo forgetting" };
export const NOT_LOADED = "Couldn't load what Shoresh has learned.";
const NOT_SAVED = "Couldn't save that.";
export const STALE = "Someone else changed this just now. Showing the latest.";
// CORE-6.25: a write with no answer may have been made.
const LOOK_AT_LIST =
  "The list shows what Shoresh knows now: look at it before trying again.";
const HEADING = "[data-heading]";

/**
 * What Shoresh has learned, under Settings (repo ADR 0023, after ADR 0021; Greg 2026-10-28):
 * one row per answer, newest first (word walk 2026-11-12: no history log). Each row says what is
 * learned in camp words, when, and its state ("Answered as before", "Asks first", "Guessed in an
 * import", a pattern's band). The row of an answer remembered now has Change and Forget; a
 * pattern's row has its progress (MEMO-6.7) and Forget pattern (MEMO-4.5). What Shoresh already
 * knew comes last (MEMO-6.8). Forget and Change leave the row with Undo, until the screen is next
 * opened (MEMO-6.4). Past 15 rows a search shows in the rail.
 *
 * campId: the camp shown. terms: the camp's words (c/terms). setup: the open season's
 * setup, if any (names a key keeps in lower case show as the camp writes them). active: shown;
 * it reads the history each time it is.
 * @api focusHeading(): the cursor to the screen's heading.
 */
export default class Learned extends LightningElement {
  supportEmail = SUPPORT_EMAIL;
  supportHref = `mailto:${SUPPORT_EMAIL}`;
  // CORE-6.16: the installed version beside support's address ("Version 1.4"); none outside a
  // package.
  @wire(installedVersion) installed;

  get version() {
    const data = this.installed && this.installed.data;
    return data ? `Version ${data}` : null;
  }

  @api campId;
  @api terms;
  // The open season's setup (the page's own), for names as the camp writes them now.
  @api setup;
  // The season whose setup that is: the names a similar pair is checked against on the server.
  @api seasonId;

  status = "loading";
  loadError = "";
  // What is remembered now (answers, and forgotten patterns' markers).
  answers = [];
  lines = [];
  // The history read was cut at its limit (MEMO-7.7).
  capped = false;
  // Per line key: { mode: "editing", choice, pending, error, retry } (retry: the write to send again).
  states = {};
  // What this visit's Forget and Change can undo, by "<kind>:<answer Id>" of the line they added.
  undos = {};
  limit = PAGE;
  query = "";
  announcement = "";
  notice = "";
  // Where the cursor goes on the next draw, after what isn't a write (a write's goes by pressed()).
  focusAfter = null;
  reads = 0;
  // The latest read (load()), and whether the load error's Try again is reading.
  latest = null;
  retryingLoad = false;
  _active = false;

  @api
  get active() {
    return this._active;
  }
  set active(value) {
    const showing = !!value && !this._active;
    this._active = !!value;
    if (showing) {
      this.states = {};
      this.undos = {};
      this.notice = "";
      this.limit = PAGE;
      this.load();
    }
  }

  @api
  focusHeading() {
    const heading = this.template.querySelector("[data-heading]");
    if (heading) {
      heading.focus();
    }
  }

  get t() {
    return this.terms && typeof this.terms.s === "function"
      ? this.terms
      : buildTerms([]);
  }

  /**
   * Reads what is learned. `again`: the list stays shown while it reads. `withLines`: what changes
   * with the new lines, in the same drawing, so a button the cursor is on stays until the list it
   * acts on is shown. An earlier read overtaken by a later one resolves when the latest does.
   */
  load(again, withLines) {
    if (!this.campId) {
      return Promise.resolve();
    }
    if (!again) {
      this.status = "loading";
    }
    // Only the latest read shows: an earlier one answering late is dropped.
    this.reads += 1;
    this.latest = this.read(this.reads, withLines);
    return this.latest;
  }

  async read(read, withLines) {
    const overtaken = async () => {
      await this.latest;
      if (withLines) {
        withLines();
      }
    };
    try {
      const [answers, events] = await Promise.all([
        getLearned({ campId: this.campId }),
        getLearnedHistory({ campId: this.campId })
      ]);
      if (read !== this.reads) {
        await overtaken();
        return;
      }
      this.answers = answers || [];
      this.capped = (events || []).length >= HISTORY_LIMIT;
      this.lines = historyLines(
        events || [],
        this.answers,
        this.t,
        speller(this.setup)
      );
      this.status = "ready";
      this.retryingLoad = false;
      if (withLines) {
        withLines();
      }
    } catch (error) {
      if (read !== this.reads) {
        await overtaken();
        return;
      }
      this.loadError = failed(NOT_LOADED, error);
      this.status = "error";
      this.retryingLoad = false;
      if (withLines) {
        withLines();
      }
    }
  }

  renderedCallback() {
    if (!this.focusAfter) {
      return;
    }
    // A line paged or searched out of sight: the cursor goes to the heading, never lost.
    const target =
      this.template.querySelector(this.focusAfter) ||
      this.template.querySelector("[data-heading]");
    this.focusAfter = null;
    if (target) {
      target.focus();
    }
  }

  /** Says a result in the live region, even the same words twice in a row. */
  say(text) {
    this.announcement = "";
    Promise.resolve().then(() => {
      this.announcement = text;
    });
  }

  // ---------- what is shown ----------

  get isLoading() {
    return this.status === "loading";
  }

  get isError() {
    return this.status === "error";
  }

  get isReady() {
    return this.status === "ready";
  }

  get isEmpty() {
    return this.isReady && this.lines.length === 0;
  }

  get count() {
    return this.answers.filter(isAnswer).length;
  }

  // "11 learned" (Greg's pick, 2026-11-12): Shoresh's own guesses are no answers.
  get countWord() {
    return "learned";
  }

  get hasCount() {
    return this.isReady && this.lines.length > 0;
  }

  get searching() {
    return this.lines.length > SEARCH_AT;
  }

  get q() {
    return this.searching ? this.query.trim() : "";
  }

  get found() {
    return this.lines.filter((line) => matches(line, this.q));
  }

  get shown() {
    const limit = this.q ? this.found.length : this.limit;
    return this.found.slice(0, limit).map((line) => this.lineView(line));
  }

  get more() {
    return !this.q && this.found.length > this.limit;
  }

  get moreLabel() {
    return `Show ${PAGE} More`;
  }

  /** What Shoresh already knew: last (after every line shown), and not searched. */
  get knew() {
    return this.q || this.more
      ? []
      : builtInRows(this.t).map((r) => ({ ...r, how: KNEW }));
  }

  /** Said at the end of the list, never left out silently (MEMO-7.7). */
  get showsCapped() {
    return this.capped && !this.q && !this.more;
  }

  get noMatches() {
    return !!this.q && this.found.length === 0;
  }

  get noMatchesText() {
    return `Nothing matches “${this.q}”.`;
  }

  stateOf(key) {
    return this.states[key] || {};
  }

  /** What this visit can undo on a line: only the newest line its Forget or Change added. */
  undoOf(line) {
    if (!line.answerId) {
      return null;
    }
    const undo = this.undos[`${line.kind}:${line.answerId}`];
    if (!undo) {
      return null;
    }
    const newest = this.lines.find(
      (l) => l.kind === line.kind && l.answerId === line.answerId
    );
    return newest === line ? undo : null;
  }

  lineView(line) {
    const state = this.stateOf(line.key);
    const editing = state.mode === "editing";
    const undo = this.undoOf(line);
    const answer = line.current ? line.answer : null;
    const pattern = line.current ? line.patternNow : null;
    const choice = state.choice ?? (answer ? answer.answer : null);
    const busy = !!state.pending;
    return {
      ...line,
      editing,
      // Change and Forget on the answer remembered now; Undo on what this visit just did.
      canUndo: !!undo,
      undoLabel: `${UNDO_WORDS[line.kind] || "Undo"} ${line.title}`,
      undoText: state.pending === "undo" ? "Undoing..." : "Undo",
      canChange: !!answer && !editing && answer.choices.length > 1,
      changeLabel: `Change ${line.title}`,
      canForget: !!(answer || pattern) && !editing,
      forgetLabel: pattern
        ? `Forget Pattern ${line.title}`
        : `Forget ${line.title}`,
      forgetText:
        state.pending === "forget"
          ? "Forgetting..."
          : pattern
            ? "Forget pattern"
            : "Forget",
      hasActions: !!undo || !!answer || !!pattern,
      isPattern: !!pattern,
      progress: pattern ? pattern.progress : "",
      patternFlag: pattern ? pattern.flag : "",
      dots: pattern
        ? [0, 1, 2].map((i) => ({
            key: `${line.key}:${i}`,
            className: i < pattern.meter ? "dot dot_on" : "dot"
          }))
        : [],
      choiceViews: answer
        ? answer.choices.map((c) => ({
            ...c,
            pressed: c.value === choice ? "true" : "false",
            className:
              c.value === choice
                ? "scheduler-item scheduler-raised"
                : "scheduler-item"
          }))
        : [],
      canSave: !!answer && choice !== answer.answer,
      saveText: state.pending === "change" ? "Saving..." : "Save",
      // Busy words only on Try again's own write (Forget or Save pressed instead keeps its word).
      retryText:
        state.pending && state.pending === state.retry
          ? "Trying Again..."
          : "Try Again",
      busy,
      // Every button of a busy line says so, and sends nothing (CORE-6.43).
      busyMark: busy ? "true" : "false",
      error: state.error || "",
      // Shown while Try again works too, its words cleared until the answer.
      showsRefusal: !!(state.error || state.retry)
    };
  }

  // ---------- the rail ----------

  handleSearch(event) {
    this.query = event.target.value || "";
  }

  handleClear() {
    this.query = "";
    this.focusAfter = '[data-id="search"]';
  }

  /** The load error's Try again stays, busy, while it reads (CORE-6.43). */
  handleRetryLoad(event) {
    this.retryingLoad = true;
    // Its words go until the answer: the same refusal again is new to the alert and read again.
    this.loadError = "";
    pressed(this, event, {
      work: () => this.load(true),
      cursor: () => (this.isError ? '[data-id="retry-load"]' : null),
      otherwise: HEADING
    });
  }

  get retryLoadText() {
    return this.retryingLoad ? "Trying Again..." : "Try Again";
  }

  handleMore() {
    this.limit += PAGE;
  }

  // ---------- a line ----------

  lineOf(event) {
    const key = event.currentTarget.dataset.line;
    return this.lines.find((l) => l.key === key);
  }

  setState(key, state) {
    this.states = { ...this.states, [key]: state };
  }

  /** The line pressed, unless a write on it is running: then its buttons send nothing. */
  idleLineOf(event) {
    const line = this.lineOf(event);
    return line && !this.stateOf(line.key).pending ? line : null;
  }

  handleChange(event) {
    const line = this.idleLineOf(event);
    if (!line) {
      return;
    }
    this.setState(line.key, { mode: "editing", choice: line.answer.answer });
    this.focusAfter = `[data-choice-of="${line.key}"][aria-pressed="true"]`;
  }

  handleChoice(event) {
    const line = this.idleLineOf(event);
    if (!line) {
      return;
    }
    this.setState(line.key, {
      ...this.stateOf(line.key),
      choice: event.currentTarget.dataset.value
    });
  }

  handleCancel(event) {
    this.closeEditor(this.idleLineOf(event));
  }

  handleEditorKey(event) {
    if (event.key === "Escape") {
      this.closeEditor(this.idleLineOf(event));
    }
  }

  closeEditor(line) {
    if (!line) {
      return;
    }
    this.setState(line.key, {});
    this.focusAfter = `[data-id="change"][data-line="${line.key}"]`;
  }

  /** Change: the row shows the new answer, with Undo. */
  handleSave(event) {
    this.press(event, "change");
  }

  /** Forget: the row says "Asks first", with Undo (Forget pattern too: its answers stay). */
  handleForget(event) {
    this.press(event, "forget");
  }

  /**
   * Undo: the answer (or pattern) back as it was, with who answered it and when. Never over a newer answer (MEMO-4.3): the latest shows instead.
   */
  handleUndo(event) {
    this.press(event, "undo");
  }

  /** Try again: the same write as the one refused. */
  handleRetry(event) {
    const line = this.lineOf(event);
    if (line && this.stateOf(line.key).retry) {
      this.press(event, this.stateOf(line.key).retry);
    }
  }

  /**
   * A line's write, pressed (CORE-6.43): the cursor goes where the write says (its Undo, the line
   * now acting on it, its Try again), else to the heading.
   */
  press(event, kind) {
    // One write at a time on a line: its buttons stay pressable (they keep the cursor) but busy.
    const line = this.idleLineOf(event);
    if (!line) {
      return;
    }
    const writes = {
      change: () => this.change(line),
      forget: () => {
        return line.patternNow ? this.forgetPattern(line) : this.forget(line);
      },
      undo: () => this.undo(line)
    };
    pressed(this, event, {
      work: writes[kind],
      cursor: (place) => place,
      otherwise: HEADING
    });
  }

  /** Resolves where the cursor goes. */
  async change(line) {
    const answer = this.stateOf(line.key).choice;
    const newId = await this.write(line, "change", () => {
      if (this.seasonId) {
        return changeLearnedIn({
          seasonId: this.seasonId,
          answerId: line.answerId,
          answer
        });
      }
      return changeLearned({
        campId: this.campId,
        answerId: line.answerId,
        answer
      });
    });
    if (!newId) {
      return this.afterRefused(line);
    }
    this.say("Updated.");
    await this.load(true, () => {
      this.setState(line.key, {});
      this.undos = {
        ...this.undos,
        [`changed:${newId}`]: { kind: "change", newId, oldId: line.answerId }
      };
    });
    return this.undoPlace("changed", newId);
  }

  async forget(line) {
    const found = await this.write(line, "forget", () =>
      forgetLearned({ campId: this.campId, answerId: line.answerId })
    );
    if (!found) {
      return this.afterRefused(line);
    }
    this.say(`Forgotten. ${line.answer.forgotten}`);
    await this.load(true, () => {
      this.setState(line.key, {});
      this.undos = {
        ...this.undos,
        [`forgotten:${line.answerId}`]: {
          kind: "forget",
          answerId: line.answerId
        }
      };
    });
    return this.undoPlace("forgotten", line.answerId);
  }

  async forgetPattern(line) {
    const { template, antecedent } = line;
    const forgotten = line.patternNow.forgotten;
    const ids = await this.write(line, "forget", () =>
      forgetLearnedPattern({ campId: this.campId, template, antecedent })
    );
    if (!ids || !ids.length) {
      return this.afterRefused(line);
    }
    this.say(`Forgotten. ${forgotten}`);
    await this.load(true, () => {
      this.setState(line.key, {});
      this.undos = {
        ...this.undos,
        [`forgotten:${ids[0]}`]: { kind: "pattern", ids }
      };
    });
    return this.undoPlace("forgotten", ids[0]);
  }

  /** The Undo on the line a Forget or Change added; none (paged or searched away): the heading. */
  undoPlace(kind, answerId) {
    const line = this.lines.find(
      (l) => l.kind === kind && l.answerId === answerId
    );
    return line ? `[data-id="undo"][data-line="${line.key}"]` : null;
  }

  async undo(line) {
    const undo = this.undoOf(line);
    // Not expected: Undo shows only when undoOf() has something, and its Try again comes from a
    // refusal that left the list and this visit's undos as they were. A write on another line
    // rereads the list, though, so someone else's change could retire it: then the cursor goes
    // to the heading and the list shows the latest.
    if (!undo) {
      return null;
    }
    const campId = this.campId;
    let call;
    if (undo.kind === "change") {
      call = () =>
        undoChangeLearned({ campId, newId: undo.newId, oldId: undo.oldId });
    } else if (undo.kind === "forget") {
      call = () => restoreLearned({ campId, answerId: undo.answerId });
    } else {
      const [newId, oldId] = undo.ids;
      call = () => {
        return oldId
          ? undoChangeLearned({ campId, newId, oldId })
          : forgetLearned({ campId, answerId: newId });
      };
    }
    const done = await this.write(line, "undo", call);
    if (!done) {
      return this.afterRefused(line);
    }
    this.say(undo.kind === "change" ? "Changed back." : "Remembered again.");
    await this.load(true, () => {
      this.setState(line.key, {});
      const undos = { ...this.undos };
      delete undos[`${line.kind}:${line.answerId}`];
      this.undos = undos;
    });
    return this.newestPlace(line);
  }

  /**
   * The line that acts on what was undone (its Change, else its Forget), else the heading: the
   * answer's line, or the pattern's newest step.
   */
  newestPlace(undone) {
    const line = this.lines.find(
      (l) =>
        l.current &&
        (undone.pattern
          ? l.pattern === undone.pattern
          : l.question === undone.question)
    );
    return line
      ? `[data-line="${line.key}"] [data-id="change"], [data-line="${line.key}"] [data-id="forget"]`
      : null;
  }

  /** A write that didn't go: its Try again when it has one, else (the latest shown) the heading. */
  afterRefused(line) {
    return this.stateOf(line.key).retry
      ? `[data-id="retry"][data-line="${line.key}"]`
      : null;
  }

  /**
   * One write for a line, its button saying what it is doing; a refusal stays on the line with
   * Try again. Resolves the answer when done, false when it was already gone or changed elsewhere
   * (the latest is read and shown), undefined when it failed. With no answer it may have been
   * made (CORE-6.25): sending it again would be taken as someone else's change, so there is no
   * Try again; it says Shoresh can't tell, and the latest is read and shown.
   */
  async write(line, pending, call) {
    const before = this.stateOf(line.key);
    // Trying again: the refusal's Try again stays, busy, so the cursor stays on it, and its words
    // go until the answer, so the same refusal again is new to the alert and read again.
    this.setState(line.key, { ...before, pending, error: "" });
    const maySaid = { whether: "your change was saved" };
    try {
      const found = await savingNow(this, call(), {
        work: `learned ${pending} ${line.key}`,
        done: () => (pending === "forget" ? "Forgotten." : "Updated."),
        failed: (e) => saveFailed(NOT_SAVED, e, maySaid),
        refused: (answer) =>
          !answer && `${NOT_SAVED} Someone else changed it just now.`
      });
      // Done: `pending` stays until the caller shows the latest with the line's new state.
      if (!found) {
        this.notice = STALE;
        this.say(STALE);
        await this.load(true, () => this.setState(line.key, {}));
      }
      return found;
    } catch (error) {
      if (!outcomeKnown(error)) {
        const said = saveFailed(NOT_SAVED, error, {
          ...maySaid,
          look: LOOK_AT_LIST
        });
        this.notice = said;
        this.say(said);
        await this.load(true, () => this.setState(line.key, {}));
        return undefined;
      }
      this.setState(line.key, {
        ...before,
        pending: null,
        error: failed(NOT_SAVED, error),
        retry: pending
      });
      return undefined;
    }
  }
}
