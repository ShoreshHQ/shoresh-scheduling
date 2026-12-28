import { LightningElement, api } from "lwc";
import previewApply from "@salesforce/apex/WeekApplyController.previewApply";
import applyToWeek from "@salesforce/apex/WeekApplyController.applyToWeek";
import { failed, saveRefusedBecause } from "c/errors";
import { savingNow } from "c/savingNow";

/** "1 cell changes", "12 cells change"; once done, "changed". */
/** "12 cells change, 2 changed by hand", the second named under it; and once they have. */
function cellWords({ cellsChanging: count, handEditsReplaced }, done) {
  const cells = count === 1 ? "1 cell" : `${count} cells`;
  const byHand = (handEditsReplaced || []).length;
  if (done) {
    return `${cells} changed${byHand ? `, ${byHand} had been changed by hand` : ""}`;
  }
  return `${cells} ${count === 1 ? "changes" : "change"}${byHand ? `, ${byHand} changed by hand` : ""}`;
}

/**
 * Lines for a list: each once, with how many times it came ("… ×2") when it repeats, keyed by
 * place (prefix: one list's keys apart from another's in the same row).
 */
function listed(lines, prefix) {
  const counts = new Map();
  for (const line of lines) {
    counts.set(line, (counts.get(line) || 0) + 1);
  }
  return [...counts].map(([text, count], i) => ({
    key: `${prefix}${i}`,
    text: count > 1 ? `${text} ×${count}` : text
  }));
}

/**
 * Apply to other weeks (WEEK-6.2, ADR 0025 choice 5), on Manual Build and Generated Schedule: asks
 * first, as c-ask does, showing what would change week by week, then applies to the weeks
 * left ticked. A request holds one week (ADR 0025), so it reads, then applies, one week at a time,
 * saying which it is on; a week that fails is said on its row and the others go on, each week
 * whole. Nothing changes until Apply is pressed.
 *
 * With sources, it is Generated Schedule's Copy from another week (WEEK-6.20, Greg 2026-12-05):
 * the same preview and apply the other way round. weeks is then the week on screen alone, and the
 * source is chosen from sources ({ value, label }); choosing another reads its preview again, and
 * nothing changes until Copy is pressed.
 *
 * sourceId: the draft on screen (or, with sources, the one chosen to start with, if any).
 * seenRevisions: that week as the screen shows it. weeks: the others ({ value, label }).
 * heading: with sources, the dialog's title (the words of the button that opened it).
 * Fires: close { sourceChanged } (the week on screen was saved by someone since it was read), or
 * with sources close { changed } (the week on screen was copied onto, or may have been: a copy
 * tried that was refused or got no answer, so the screen reads the week again).
 */
export default class ApplyWeeks extends LightningElement {
  @api sourceId;
  @api sourceName;
  @api seenRevisions;
  @api weeks = [];
  @api terms;
  @api sources;
  @api heading;

  states = [];
  // The source the previews and the apply are for (with sources: the one chosen).
  chosenId = null;
  // Counts each round of previews: one for a source no longer chosen is dropped.
  round = 0;
  sourceChanged = false;
  // "preview", "ready", "applying", "finished".
  phase = "preview";
  // The row a read or apply is on, by its place, for the words at the foot.
  at = 0;
  closed = false;
  focused = false;
  focusClose = false;

  connectedCallback() {
    this.chosenId = this.sourceId || null;
    this.resetStates();
    if (this.chosenId) {
      this.previewAll();
    } else {
      this.phase = "choose";
    }
  }

  resetStates() {
    this.states = this.weeks.map((week) => ({
      weekId: week.value,
      name: week.label,
      checked: false
    }));
  }

  /** Copy from another week: another source chosen, its preview read (nothing changes). */
  handleSource(event) {
    this.chosenId = event.target.value || null;
    this.round += 1;
    this.resetStates();
    if (this.chosenId) {
      this.phase = "preview";
      this.previewAll();
    } else {
      this.phase = "choose";
    }
  }

  get pulling() {
    return Array.isArray(this.sources);
  }

  get sourceOptions() {
    const options = (this.sources || []).map((source) => ({
      value: source.value,
      label: source.label,
      selected: source.value === this.chosenId
    }));
    return this.chosenId
      ? options
      : [{ value: "", label: "", selected: true }, ...options];
  }

  get sourceLocked() {
    return this.phase === "applying" || this.phase === "finished";
  }

  disconnectedCallback() {
    this.closed = true;
  }

  renderedCallback() {
    if (!this.focused) {
      this.focused = true;
      // Copy from another week with nothing chosen yet: the choice is the first thing to make.
      const first = this.template.querySelector(
        this.chosenId ? '[data-id="no"]' : '[data-id="from"]'
      );
      if (first) {
        first.focus();
      }
    }
    if (this.focusClose) {
      this.focusClose = false;
      const close = this.template.querySelector('[data-id="close"]');
      if (close) {
        close.focus();
      }
    }
  }

  update(weekId, change) {
    this.states = this.states.map((state) => {
      return state.weekId === weekId ? { ...state, ...change } : state;
    });
  }

  /** One week per request, in order: the next is asked only once this one has answered. */
  async previewAll(i = 0, round = this.round) {
    if (this.closed || round !== this.round) {
      return;
    }
    if (i === this.states.length) {
      this.phase = "ready";
      return;
    }
    this.at = i + 1;
    if (await this.previewWeek(this.states[i].weekId, round)) {
      await this.previewAll(i + 1, round);
    }
  }

  /**
   * One week's preview; false when the week on screen is older than the server's, or another
   * source was chosen meanwhile. Copy from another week sends no revisions: the source isn't on
   * screen, and the apply holds to both weeks as this preview read them.
   */
  async previewWeek(weekId, round) {
    try {
      const outcome = await previewApply({
        scheduleId: this.chosenId,
        weekId,
        seenRevisions: this.pulling ? null : this.seenRevisions
      });
      if (round !== this.round) {
        return false;
      }
      if (outcome.changedSince) {
        this.sourceChanged = true;
        this.phase = "finished";
        this.focusClose = true;
        return false;
      }
      this.update(weekId, {
        outcome,
        checked: outcome.cellsChanging > 0 && !outcome.problem
      });
    } catch (e) {
      if (round !== this.round) {
        return false;
      }
      this.update(weekId, { refused: failed("", e).trim() });
    }
    return true;
  }

  async handleApply() {
    this.phase = "applying";
    const chosen = this.states.filter((state) => state.checked);
    await savingNow(this, this.applyAll(chosen, 0), {
      work: chosen.map(({ weekId }) => `apply ${this.chosenId} ${weekId}`),
      done: () => `Applied to ${chosen.map(({ name }) => name).join(", ")}.`,
      failed: (e) => failed("Not applied.", e),
      refused: () => this.notAllApplied()
    });
    this.phase = "finished";
    this.focusClose = true;
  }

  /** Each week tried and how it went, once one of them wasn't changed; null when all were. */
  notAllApplied() {
    const tried = this.states.filter((state) => state.tried);
    const isLeft = ({ refused, changedSince, outcome }) =>
      refused || changedSince || (outcome && outcome.problem);
    return tried.some(isLeft)
      ? tried
          .map((state) => {
            const said = this.saidOf(state, state.outcome || {}, true);
            return `${state.name}: ${said.replace(/\.$/, "")}.`;
          })
          .join(" ")
      : null;
  }

  async applyAll(chosen, i) {
    if (i < chosen.length) {
      this.at = i + 1;
      await this.applyWeek(chosen[i]);
      await this.applyAll(chosen, i + 1);
    }
  }

  async applyWeek(state) {
    try {
      const outcome = await applyToWeek({
        scheduleId: this.chosenId,
        weekId: state.weekId,
        seen: state.outcome.seen
      });
      this.update(
        state.weekId,
        outcome.changedSince
          ? { changedSince: true, tried: true }
          : { outcome, applied: outcome.applied, tried: true }
      );
    } catch (e) {
      // CORE-6.25: with no answer it may have changed the week.
      this.update(state.weekId, {
        tried: true,
        refused: saveRefusedBecause("", e, {
          whether: `${state.name} was changed`,
          look: `Open ${state.name} to see whether it went through before applying again.`
        }).trim()
      });
    }
  }

  handleCheck(event) {
    this.update(event.target.dataset.week, { checked: event.target.checked });
  }

  handleClose() {
    this.closed = true;
    this.dispatchEvent(
      new CustomEvent("close", {
        detail: this.pulling
          ? { changed: this.states.some((state) => state.tried) }
          : { sourceChanged: this.sourceChanged }
      })
    );
  }

  handleKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!this.applyingNow) {
        this.handleClose();
      }
      return;
    }
    if (event.key === "Tab") {
      const stops = [
        ...this.template.querySelectorAll(
          '[data-id="lines"], select:not([disabled]), input:not([disabled]), button:not([disabled])'
        )
      ];
      const at = stops.indexOf(this.template.activeElement);
      const next = event.shiftKey
        ? (at - 1 + stops.length) % stops.length
        : (at + 1) % stops.length;
      event.preventDefault();
      stops[next].focus();
    }
  }

  get weekWord() {
    return this.terms.sIn("Week");
  }

  get dialogTitle() {
    return this.pulling
      ? this.heading
      : `Apply ${this.sourceName} to Other ${this.terms.pFirst("Week")}`;
  }

  get sourceChangedText() {
    return `Someone else changed this ${this.weekWord} since you opened it, so nothing was changed.`;
  }

  get publishedWords() {
    return `· ${this.terms.sFirst("PublishedSchedule")} stays as it is`;
  }

  get rows() {
    const finished = this.phase === "finished";
    return this.states.map((state) => {
      const outcome = state.outcome || {};
      const byHand = listed(outcome.handEditsReplaced || [], "h");
      const kept = listed(outcome.keptLocked || [], "k");
      const cantGo = listed(
        [...(outcome.leftOut || []), ...(outcome.notPlaced || [])],
        "c"
      );
      return {
        weekId: state.weekId,
        name: state.name,
        checked: state.checked,
        fixed:
          this.phase !== "ready" ||
          !outcome.cellsChanging ||
          !!outcome.problem ||
          !!state.refused,
        published: !!outcome.published,
        // One week only when copying onto the week on screen: nothing to tick.
        showCheck: !this.pulling,
        said: this.saidOf(state, outcome, finished),
        byHand,
        kept,
        cantGo,
        hasLines: byHand.length + kept.length + cantGo.length > 0
      };
    });
  }

  /** What a row says: what would change, what did, or why it won't. */
  saidOf(state, outcome, finished) {
    if (state.refused) {
      return state.refused;
    }
    if (state.changedSince) {
      // Copying, either week may be the one changed.
      return this.pulling
        ? `Someone else changed one of these ${this.terms.pIn("Week")}; nothing was changed.`
        : `Someone else changed this ${this.weekWord}; nothing was changed.`;
    }
    if (outcome.problem) {
      return outcome.problem;
    }
    if (!state.outcome) {
      return "";
    }
    if (!outcome.cellsChanging) {
      return "No change";
    }
    if (state.applied) {
      return cellWords(outcome, true);
    }
    return finished ? "Not changed" : cellWords(outcome, false);
  }

  get applyingNow() {
    return this.phase === "applying";
  }

  get finished() {
    return this.phase === "finished";
  }

  get chosenCount() {
    return this.states.filter((state) => state.checked).length;
  }

  get applyDisabled() {
    return this.phase !== "ready" || this.chosenCount === 0;
  }

  get applyWords() {
    if (this.pulling) {
      return `Copy to ${this.weeks.length ? this.weeks[0].label : ""}`;
    }
    const count = this.chosenCount;
    return `Apply to ${count} ${count === 1 ? this.weekWord : this.terms.pIn("Week")}`;
  }

  /** Where it has got to while it works; before Apply, where what each week has now goes. */
  get footWords() {
    if (this.pulling) {
      return this.copyFootWords;
    }
    if (this.phase === "preview") {
      return `${this.at} of ${this.states.length}`;
    }
    if (this.phase === "applying") {
      return `${this.at} of ${this.chosenCount}`;
    }
    return this.phase === "ready"
      ? `What each has now goes to ${this.terms.pFirst("Version")} first`
      : "";
  }

  /** Copying onto the week on screen: once shown, where what it has now goes (if it has any). */
  get copyFootWords() {
    const outcome = (this.states[0] && this.states[0].outcome) || {};
    return this.phase === "ready" && !outcome.startsDraft
      ? `What it has now goes to ${this.terms.pFirst("Version")} first`
      : "";
  }
}
