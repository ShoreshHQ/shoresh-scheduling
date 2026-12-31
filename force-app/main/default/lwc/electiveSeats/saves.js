/**
 * Assign Seats, Finalize and starting a new version, following one that goes on in the background, and a
 * seat changed by hand with its Undo and Redo. In a file of its own, as which run is open is (whichRun.js), so that a page that saves another way can put
 * its own here (cloudflare/app/seats/saves.ts).
 */
import assignSeats from "@salesforce/apex/ElectiveSeatsController.assignSeats";
import changeSeat from "@salesforce/apex/ElectiveSeatsController.changeSeat";
import finalizeRun from "@salesforce/apex/ElectiveSeatsController.finalizeRun";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import startNewVersion from "@salesforce/apex/ElectiveSeatsController.startNewVersion";
import { doneButUnshown, saveFailed } from "c/errors";
import { History } from "c/undo";
import { assignRequest, engineInput, movedOf } from "./asking";
import { buildBoard } from "./board";
import { placeSeats } from "./place";
import { readRun } from "./reading";
import { NO_SEAT, seatIn, standOf, standsAsLeft, whyNotBack } from "./takeBack";
import { COMMITTED } from "./whichRun";

/** The bar's main button. */
export const PRIMARY = '[data-id="primary"]';
/** The open elective's time. */
export const TIME = '[data-id="time"]';
// A large camp's save goes on in the background (repo ADR 0018 choice 63): the screen reads it
// again this often, its button saying how far it got, until it is done or stopped.
const FOLLOW_MS = 3000;
// Reads in a row that may fail while following before it is said.
const FAILED_READS = 5;
// The one timer: eslint.config.js and code-analyzer.yml allow it in this file only.
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const count = (n) => Number(n || 0).toLocaleString("en-US");
const EDIT_MENU = '[data-id="edit-menu"]';

export const Saves = (Base) =>
  class extends Base {
    history = new History();

    /**
     * ELECT-5.12: an answer for runId is still this screen's: no run or week was opened since
     * (ticket), or its run is back on screen.
     */
    isHere(ticket, runId) {
      return ticket === this.loadTicket || this.runId === runId;
    }

    /**
     * ELECT-5.12: a save that failed after the screen moved on is said naming its seats ("Chugim ·
     * Week 1"), never over what the screen now says, and with no button: Assign again would act on
     * the run now shown.
     */
    sayElsewhere(seatsName, message) {
      if (this.error) return;
      this.error = `${seatsName}: ${message}`;
    }

    /**
     * Opened while a large save goes on (by this person or another): its buttons wait for it. A
     * Finalize that ends there tells every screen's Versions (WEEK-6.7; ELECT-5.9: not before).
     */
    async followOpened(view) {
      this.busy = true;
      try {
        const ended = await this.followSave(view);
        if (ended && ended.save && ended.save.problem) {
          this.sayStopped(ended);
        } else if (ended && !ended.save && ended.run.status === "Final") {
          this.versionsChanged(ended.run);
        }
      } finally {
        this.busy = false;
      }
    }

    /**
     * A save too big for one request goes on in the background (repo ADR 0018 choice 63): the run
     * is read again until it is done or stopped, the main button saying how far it got. Returns the
     * run as it ended (null when the screen moved on to another run or was left).
     */
    async followSave(view) {
      const runId = view.run.id;
      const now = await this.follow(
        view,
        () => this.runId === runId,
        () => openRun({ runId }),
        (save) => {
          this.saveProgress = save;
        }
      );
      this.saveProgress = null;
      // Another run may have been opened while it was read this last time.
      if (!now || this.runId !== runId) return null;
      this.showAnswer(now);
      return now;
    }

    /** "Saving stopped after 9,000 of 12,000. Why." for a save that stopped in the background. */
    stoppedWords(verb, save) {
      return `${verb} stopped after ${count(save.done)} of ${count(save.total)}. ${save.problem}`;
    }

    /**
     * Reads a save in the background again after a pause, showing its progress, until it is
     * done or stopped (returned as it ended), or the screen moved on (null).
     */
    async follow(now, stillHere, read, shows, failedReads = 0) {
      if (!now || !now.save || now.save.problem) return now;
      shows(now.save);
      await pause(FOLLOW_MS);
      if (!this.connected || !stillHere()) return null;
      const { fresh, failed } = await this.readAgain(read, now, failedReads);
      return this.follow(fresh, stillHere, read, shows, failed);
    }

    /**
     * One read while a save goes on in the background. A read that fails (the network for a moment)
     * keeps what was last read and tries again on the next turn; it says nothing about the save,
     * which goes on. Only several in a row are said, as a read that failed.
     */
    async readAgain(read, last, failedReads) {
      try {
        return { fresh: await read(), failed: 0 };
      } catch (e) {
        const failed = failedReads + 1;
        if (failed >= FAILED_READS) throw e;
        return { fresh: last, failed };
      }
    }

    /** Why a save in the background stopped, said as a refusal is, with Assign again beside it. */
    sayStopped(view) {
      this.error = this.stoppedWords("Saving", view.save);
      if (view.run.status === COMMITTED) this.errorAction = "assign";
    }

    /**
     * Assign seats: the engine places everyone it can around the locks, in the browser, and the
     * server checks and saves the seats. Nothing in a setup stops it (engine care PR 8): what the
     * engine couldn't honour is in the problems.
     * The button that started it is held while saving, so the cursor goes back to it once done
     * (WCAG 2.4.3): focusAfter, the main button unless said otherwise.
     */
    async assign(focusAfter = PRIMARY) {
      if (this.busy || !this.view) return;
      // The run this save is for: a run opened meanwhile never hears about its menu.
      const ticket = this.loadTicket;
      const runId = this.view.run.id;
      const seatsName = this.view.run.name;
      this.busy = true;
      this.error = null;
      this.status = `Assigning ${this.t.pIn("Seats")}…`;
      const notAssigned = `${this.t.p("Seats")} weren't assigned.`;
      const assignDone = `Assign ${this.t.pIn("Seats")} for ${seatsName} was done`;
      // CORE-6.25: whether it left the screen, whether the server answered it (then it goes on in
      // the background: never said as not done), and whether it is known to be done.
      let sent = false;
      let accepted = false;
      let done = false;
      try {
        const run = readRun(this.view);
        const placed = await placeSeats(engineInput(run).input);
        const request = assignRequest(run, placed);
        const moved = movedOf(run, request);
        sent = true;
        let view = await this.telling(
          assignSeats({ request: JSON.stringify(request) }),
          {
            work: `assign ${runId}`,
            seatsName,
            done: `${this.t.p("Seats")} assigned.`,
            notDone: notAssigned,
            options: { whether: assignDone }
          }
        );
        accepted = true;
        this.moved = { ...this.moved, [runId]: moved };
        done = !view.save;
        // Another run or week was opened meanwhile: its seats stay on screen, not these (ELECT-5.12).
        if (!this.isHere(ticket, runId)) {
          view = null;
        } else {
          this.showAnswer(view);
          view = await this.followSave(view);
          done = !!view && !(view.save && view.save.problem);
        }
        if (view && view.save && view.save.problem) {
          this.sayStopped(view);
          this.status = "";
        } else if (view) {
          const board = buildBoard(readRun(view), this.t);
          this.status = `${board.counter.placed} of ${board.counter.total} placed.`;
        } else {
          // The screen moved on: "Assigning…" isn't left on another run.
          this.status = "";
        }
        await this.refreshRuns(ticket);
      } catch (e) {
        const said = done
          ? doneButUnshown(e)
          : saveFailed(notAssigned, e, {
              sent,
              accepted,
              whether: assignDone
            });
        if (this.isHere(ticket, runId)) this.error = said;
        else this.sayElsewhere(seatsName, said);
        this.status = "";
      } finally {
        if (this.isHere(ticket, runId)) this.focusAfter = focusAfter;
        this.busy = false;
      }
    }

    async finalize() {
      if (this.busy || !this.view) return;
      // The run this save is for: a run opened meanwhile never hears about its menu.
      const ticket = this.loadTicket;
      const runId = this.view.run.id;
      const seatsName = this.view.run.name;
      this.busy = true;
      this.error = null;
      let accepted = false;
      let done = false;
      try {
        const view = await this.telling(
          finalizeRun({ runId, revision: this.view.revision }),
          {
            work: `finalize ${runId}`,
            seatsName,
            done: "Finalized.",
            notDone: "Not finalized.",
            options: { whether: `${seatsName} was finalized` }
          }
        );
        accepted = true;
        done = !view.save;
        // Another run or week was opened meanwhile: that one's screen is shown, not this one's end;
        // the run menu and every screen's Versions still learn of it (ELECT-5.12, WEEK-6.7).
        if (!this.isHere(ticket, runId)) {
          await this.refreshRuns(ticket);
          // Still saving in the background: Versions hears once it is done (ELECT-5.9).
          if (!view.save) this.versionsChanged(view.run);
          return;
        }
        this.showAnswer(view);
        const ended = await this.followSave(view);
        if (!ended) return;
        if (ended.save && ended.save.problem) {
          this.error = this.stoppedWords("Finalizing", ended.save);
          return;
        }
        done = true;
        this.status = `Finalized: ${this.stateLabel}.`;
        await this.refreshRuns(ticket);
        this.versionsChanged(ended.run);
      } catch (e) {
        const said = done
          ? doneButUnshown(e)
          : saveFailed("Not finalized.", e, {
              accepted,
              whether: `${seatsName} was finalized`
            });
        if (this.isHere(ticket, runId)) {
          this.error = said;
          if (/Assign Again first/.test(said)) this.errorAction = "assign";
        } else {
          this.sayElsewhere(seatsName, said);
        }
      } finally {
        // Final: the main button becomes Download, and the cursor goes to it; refused, back to
        // Finalize.
        if (this.isHere(ticket, runId)) {
          this.focusAfter = PRIMARY;
        }
        this.busy = false;
      }
    }

    async newVersion() {
      if (this.busy || !this.view) return;
      // The run this save is for: a run opened meanwhile never hears about its menu.
      const ticket = this.loadTicket;
      const runId = this.view.run.id;
      const seatsName = this.view.run.name;
      this.busy = true;
      this.error = null;
      const notReopened = `${this.t.p("Seats")} not reopened.`;
      const reopened = `a new version of ${seatsName} was started`;
      try {
        const view = await this.telling(startNewVersion({ runId }), {
          work: `reopen ${runId}`,
          seatsName,
          done: "A new draft was started.",
          notDone: notReopened,
          options: { whether: reopened }
        });
        // Another run or week was opened meanwhile: the screen stays there (ELECT-5.12).
        if (!this.isHere(ticket, runId)) {
          await this.refreshRuns(ticket);
          return;
        }
        this.showAnswer(view);
        this.runId = view.run.id;
        this.status = `A new draft of these ${this.t.pIn("Seats")}, with the choices, locks and moves made by hand.`;
        await this.refreshRuns(ticket);
      } catch (e) {
        const said = saveFailed(notReopened, e, { whether: reopened });
        if (this.isHere(ticket, runId)) this.error = said;
        else this.sayElsewhere(seatsName, said);
      } finally {
        if (this.isHere(ticket, runId)) this.focusAfter = PRIMARY;
        this.busy = false;
      }
    }

    /** The season's runs read again after a save (a run's state changed, or one was added). */
    async refreshRuns(ticket = this.loadTicket) {
      try {
        await this.readRunsAgain();
      } catch (e) {
        // The run on screen is already right; its menu isn't, and the screen says so: never over
        // a run opened since, nor over what is already said (a save that stopped says why).
        if (ticket !== this.loadTicket || this.error) return;
        this.error = doneButUnshown(e);
      }
    }

    /** One seat by hand, which Undo can then take back: label says it there. */
    async change(fields, said, label, focusAfter = TIME, from = null) {
      if (!this.canChange) return;
      if (!this.historyStands) this.history.clear();
      const before = seatIn(this.view, fields);
      const view = await this.save(fields, said, focusAfter, from);
      if (!view) return;
      const { camperId, day, blockId } = fields;
      const after = seatIn(view, fields);
      this.history.record({
        id: standOf(view),
        label,
        runs: [{ camperId, day, blockId, before, after }]
      });
      this.historyAt = standOf(view);
    }

    // ---------- Undo and Redo ----------

    get historyStands() {
      return !!this.view && this.historyAt === standOf(this.view);
    }
    get cannotUndo() {
      return !(this.canWork && this.historyStands && this.history.canUndo);
    }
    get cannotRedo() {
      return !(this.canWork && this.historyStands && this.history.canRedo);
    }
    get undoTitle() {
      return this.cannotUndo ? "Undo" : `Undo: ${this.history.undoLabel}`;
    }
    get redoTitle() {
      return this.cannotRedo ? "Redo" : `Redo: ${this.history.redoLabel}`;
    }
    handleUndo() {
      if (!this.cannotUndo) this.takeBack("undo", EDIT_MENU);
    }
    handleRedo() {
      if (!this.cannotRedo) this.takeBack("redo", EDIT_MENU);
    }
    /**
     * Undo (or Redo): the camper's seat as it was before (or after) the change, its lock with it, in
     * one save. Refused, the change stays where it was in the list, but for one setup no longer
     * allows (its elective isn't offered then): that is said, and the next press reaches the one before it. A seat
     * changed again since by one passed over like that is left as it is. from: where the cursor was.
     */
    async takeBack(which, from) {
      const { step, runs } = this.history.next(which);
      const [change] = runs;
      const changed = this.view;
      const { camperId, day, blockId, after } = change;
      const notChanged = `That ${this.t.sIn("Seats")} wasn't changed.`;
      if (!standsAsLeft(this.view, change)) {
        this.error = `${notChanged} It was changed again later, and that change can't be ${which === "undo" ? "undone" : "made again"}.`;
        this.focusAfter = [from, TIME, PRIMARY].filter(Boolean);
        return;
      }
      const view = await this.save(
        { camperId, day, blockId, putBack: after || NO_SEAT },
        `${which === "undo" ? "Undone" : "Redone"}: ${step.label}`,
        this.openCell ? TIME : from,
        from,
        async () => {
          const why = await this.goneSince(changed, change);
          if (!why) return null;
          this.history.forget(step.id);
          return `${notChanged} ${why}`;
        }
      );
      if (!view) return;
      this.history[which]();
      this.historyAt = standOf(view);
    }
    /**
     * After a refusal, the seats read again: what in setup keeps this one from going back; null for
     * any other reason (someone else's change, no answer). view: the seats it was made on, as another
     * week may be on screen by now.
     */
    async goneSince(view, change) {
      try {
        const now = await openRun({ runId: view.run.id });
        return standOf(now) === standOf(view) ? whyNotBack(now, change) : null;
      } catch {
        return null;
      }
    }

    /**
     * One seat saved; the run comes back as it now is, and what changed is said. The cursor then
     * goes to the roster, or to focusAfter when the change came from elsewhere. Refused, it goes
     * back to the control that asked (from), or the roster heading when that is gone, never to the
     * page (the controls were off while it was sent; WCAG 2.4.3). Returns the run saved, or null.
     */
    async save(fields, said, focusAfter, from, whyRefused = () => null) {
      // The run this change is for: a run or week opened meanwhile keeps its own (ELECT-5.12).
      const ticket = this.loadTicket;
      const runId = this.view.run.id;
      const seatsName = this.view.run.name;
      this.busy = true;
      this.error = null;
      let done = null;
      const notChanged = `That ${this.t.sIn("Seats")} wasn't changed.`;
      const options = { whether: `the change to ${seatsName} was saved` };
      try {
        const { camperId, day, blockId } = fields;
        const view = await this.telling(
          changeSeat({
            request: JSON.stringify({
              runId,
              revision: this.view.revision,
              ...fields
            })
          }),
          {
            work: `seat ${runId} ${camperId} ${day} ${blockId}`,
            seatsName,
            done: said,
            notDone: notChanged,
            options
          }
        );
        if (this.isHere(ticket, runId)) {
          this.showAnswer(view);
          this.status = said;
        }
        done = view;
      } catch (e) {
        const refused =
          (await whyRefused()) || saveFailed(notChanged, e, options);
        if (this.isHere(ticket, runId)) this.error = refused;
        else this.sayElsewhere(seatsName, refused);
      } finally {
        if (this.isHere(ticket, runId)) {
          this.focusAfter = done
            ? focusAfter
            : [from, TIME, PRIMARY].filter(Boolean);
        }
        this.busy = false;
      }
      return done;
    }
  };
