/**
 * Assign Seats, Finalize and starting a new version, and following one that goes on in the background. In
 * a file of its own, as which run is open is (whichRun.js), so that a page that saves another way can put
 * its own here (cloudflare/app/seats/saves.ts).
 */
import assignSeats from "@salesforce/apex/ElectiveSeatsController.assignSeats";
import finalizeRun from "@salesforce/apex/ElectiveSeatsController.finalizeRun";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import startNewVersion from "@salesforce/apex/ElectiveSeatsController.startNewVersion";
import { doneButUnshown, saveFailed } from "c/errors";
import { assignRequest, engineInput, movedOf } from "./asking";
import { buildBoard } from "./board";
import { placeSeats } from "./place";
import { readRun } from "./reading";
import { COMMITTED } from "./whichRun";

/** The bar's main button. */
export const PRIMARY = '[data-id="primary"]';

export const Saves = (Base) =>
  class extends Base {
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
     * A save too big for one request goes on in the background (repo ADR 0018 choice 59): the run
     * is read again until it is done or stopped, the main button saying how far it got. Returns the
     * run as it ended (null when the screen moved on to another run or was left).
     */
    async followSave(view) {
      const runId = view.run.id;
      const now = await this.follow(
        view,
        () => this.runId === runId,
        () => openRun({ runId })
      );
      this.saveProgress = null;
      // Another run may have been opened while it was read this last time.
      if (!now || this.runId !== runId) return null;
      this.showAnswer(now);
      return now;
    }

    /** Why a save in the background stopped, said as a refusal is, with Assign again beside it. */
    sayStopped(view) {
      this.error = this.stoppedWords("Saving", view.save);
      this.errorAction = view.run.status === COMMITTED ? "assign" : null;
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
      this.errorAction = null;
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
      this.errorAction = null;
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
  };
