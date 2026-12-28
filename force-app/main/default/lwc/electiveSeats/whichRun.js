/**
 * Which run Elective Seats has open: its set, week, schedule and version, and reading it. In a file of
 * its own, as the seating is (place.js), so that a page that opens runs another way can put its own
 * here (cloudflare/app/seats/which-run.ts).
 *
 * The screen holds what is open (situation, setId, weekId, scheduleId, runId, view, loadTicket, reading): a
 * field is drawn again only when the component itself declares it.
 */
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import { scheduleOptions } from "c/electiveEngine";
import { failed } from "c/errors";
import { electiveSeatsTitle } from "c/terms";

export const COMMITTED = "Committed";

export const WhichRun = (Base) =>
  class extends Base {
    // The latest read asked for of the season's runs: an earlier one's answer is dropped.
    situationTicket = 0;
    // How many times the runs were read again after a save: a read asked for before one is older.
    refreshed = 0;
    // The run goTo asked for before the season's runs were read. Not its set and week: with no setup
    // yet those are `opening`'s, and if that names others this run isn't there, so the start is the
    // usual one.
    askedEarly = null;
    // How many save answers were shown: a read sent before one never replaces it (ELECT-5.12).
    answered = 0;

    // Never for two seasons: another one's setup comes to a new screen (campSetup.js loadSeason).
    async loadSituation() {
      const seasonId = this._setup.season.Id;
      // Its own ticket: a week picked meanwhile never drops the season's runs (ELECT-5.11).
      const ticket = ++this.situationTicket;
      const { refreshed } = this;
      try {
        const situation = await seatsSetup({ seasonId });
        if (ticket !== this.situationTicket) return;
        if (refreshed !== this.refreshed) {
          // A save here added or changed a run since: read again, with that run in it.
          await this.loadSituation();
          return;
        }
        const isFirst = !this.situation;
        this.situation = situation;
        // Campers with no runs (a Clear left partway) still offer Clear after a reload (ELECT-5.17).
        this.clearCampers = situation.hasCampers ? 1 : 0;
        this.pickStart(isFirst);
        this.runOpened(this.runId);
        await this.loadRun();
      } catch (e) {
        if (ticket !== this.situationTicket) return;
        this.sayNotOpened(
          failed(`Couldn't open ${this.screenTitle}.`, e),
          null
        );
      }
    }

    /**
     * Opens on a run (Roots' hand, repo ADR 0020 choice 10: the offerings kept below their minimum
     * are that run's): its set, week, schedule and the run itself; when that run is gone, its set
     * and week as before. Always true: nothing here waits to change week.
     */
    goTo(weekId, setId, scheduleId, runId) {
      const set = this.sets.some((s) => s.Id === setId) ? setId : this.setId;
      const week = this.weeks.some((w) => w.Id === weekId)
        ? weekId
        : this.weekId;
      const run = this.runAsked(set, week, scheduleId, runId);
      if (!this.isLoaded) this.askedEarly = { scheduleId, runId };
      if (
        set !== this.setId ||
        week !== this.weekId ||
        (run && run.id !== this.runId)
      ) {
        this.setId = set;
        this.weekId = week;
        this.scheduleId = run ? run.scheduleId : null;
        this.error = null;
        this.runId = run ? run.id : null;
        this.pickSchedule();
        this.loadRun().catch(() => {});
      }
      return true;
    }

    /** The run asked for, while it is still the season's and on that set and week; else null. */
    runAsked(setId, weekId, scheduleId, runId) {
      return (
        this.runs.find(
          (r) =>
            r.id === runId &&
            r.setId === setId &&
            r.weekId === weekId &&
            r.scheduleId === scheduleId
        ) || null
      );
    }

    /**
     * Where the screen starts: as it was, else where it was opened on (opening), else the latest
     * run's set and week, else the first. The run it was opened on is only for the first time: read
     * again, the screen stays where the person has gone since.
     */
    pickStart(isFirst) {
      const runs = this.runs;
      const latest = runs.length ? runs[runs.length - 1] : null;
      const asked = this.opening || {};
      if (!this.sets.some((s) => s.Id === this.setId)) {
        this.setId = this.sets.some((s) => s.Id === asked.setId)
          ? asked.setId
          : latest
            ? latest.setId
            : this.sets.length
              ? this.sets[0].Id
              : null;
      }
      if (!this.weeks.some((w) => w.Id === this.weekId)) {
        this.weekId = this.weeks.some((w) => w.Id === asked.weekId)
          ? asked.weekId
          : latest
            ? latest.weekId
            : this.weeks.length
              ? this.weeks[0].Id
              : null;
      }
      const { scheduleId, runId } = this.askedEarly || asked;
      this.askedEarly = null;
      const run = this.runAsked(this.setId, this.weekId, scheduleId, runId);
      if (isFirst && run && !this.runId) {
        this.scheduleId = run.scheduleId;
        this.runId = run.id;
      }
      this.pickSchedule();
    }

    pickSchedule() {
      const options = this.scheduleOptions;
      if (!options.some((o) => o.value === this.scheduleId)) {
        // The schedule of this set's latest run on the week (as Roots' hand counts it: RootsSeats).
        const latest = this.runs
          .filter(
            (r) =>
              r.setId === this.setId &&
              r.weekId === this.weekId &&
              options.some((o) => o.value === r.scheduleId)
          )
          .pop();
        this.scheduleId = latest
          ? latest.scheduleId
          : options.length
            ? options[0].value
            : null;
      }
      const mine = this.runsHere;
      if (!mine.some((r) => r.id === this.runId)) {
        const committed = mine.find((r) => r.status === COMMITTED);
        this.runId = committed ? committed.id : mine.length ? mine[0].id : null;
      }
    }

    async loadRun() {
      const runId = this.runId;
      this.openCell = null;
      this.openAsked = null;
      // Taken before "no run", so a slow read of a run already left never lands over this.
      const ticket = ++this.loadTicket;
      this.followWaiting = null;
      if (this.view && this.view.run.id !== runId) this.takeOff();
      this.reading = Boolean(runId) && !this.view;
      if (!runId) return;
      // A save's answer shown while this is read is newer than the read, and may be of the version it
      // started: the read then shows nothing, and says nothing if it fails.
      const answered = this.answered;
      try {
        const view = await openRun({ runId });
        if (ticket !== this.loadTicket) return;
        if (this.answered !== answered) return;
        this.view = view;
        this.reading = false;
        this.seatsRead();
        if (this.clearsHere) {
          // A Clear left while it goes on: followed already, and it says how it ends (clearing.js).
        } else if (view.save && view.save.problem) {
          this.sayStopped(view);
        } else if (view.save && this.busy) {
          // Another run's work still holds the buttons: this save is followed once that is done.
          this.followWaiting = view;
        } else if (view.save) {
          await this.followOpened(view);
        }
      } catch (e) {
        // A run already left says nothing over the run now shown.
        if (ticket !== this.loadTicket || this.answered !== answered) return;
        this.reading = false;
        this.sayOpenFailed(e);
      }
    }

    /** A save's answer shown: a read of the run sent before it never puts older seats back. */
    showAnswer(view) {
      this.view = view;
      this.reading = false;
      this.answered++;
      this.seatsRead();
    }

    /** The season's runs as they are after a save. */
    async readRunsAgain() {
      this.refreshed++;
      this.situation = await seatsSetup({ seasonId: this._setup.season.Id });
    }

    /** Its seats were cleared: none is open until the season is read again, whatever was asked before. */
    closeRun() {
      this.runId = null;
      this.view = null;
      this.reading = false;
      this.answered++;
    }

    get runs() {
      return (this.situation && this.situation.runs) || [];
    }
    get sets() {
      return (
        (this._setup && this._setup.electives && this._setup.electives.sets) ||
        []
      );
    }
    get weeks() {
      return (this._setup && this._setup.weeks) || [];
    }
    /** "Elective Seats", or the camp's "Chug Spots" (wiki decision 66, word walk W1). */
    get screenTitle() {
      return electiveSeatsTitle(this.t);
    }
    get setWord() {
      return this.t.s("ElectiveSet");
    }
    get weekWord() {
      return this.t.s("Week");
    }
    /**
     * What the pickers show, for how much room the bar needs; asked each time the screen is drawn,
     * so a page that draws the pickers itself does it here.
     */
    whereShown() {
      return [this.setName, this.weekId, this.scheduleId].join();
    }
    get setOptions() {
      return this.sets.map((s) => ({ label: s.Name, value: s.Id }));
    }
    /** One set is only named; with more, it is a choice. */
    get asksSet() {
      return this.sets.length > 1;
    }
    get setName() {
      const set = this.sets.find(({ Id }) => Id === this.setId);
      return set ? set.Name : "";
    }
    get weekOptions() {
      return this.weeks.map((w) => ({ label: w.Name, value: w.Id }));
    }
    /** The week's working schedules (Bring in choices' list): a run names the one it assigns against. */
    get scheduleOptions() {
      return scheduleOptions(this._setup, this.weekId);
    }
    /** The schedule picker's whole name, on hover (its choice stops at about 8em). */
    get scheduleName() {
      const shown = this.scheduleOptions.find(
        (o) => o.value === this.scheduleId
      );
      return shown ? shown.label : null;
    }
    /** "Schedule:" only when the week has more than one schedule (desktop D2.7). */
    get asksSchedule() {
      return this.scheduleOptions.length > 1;
    }
    /** This set's runs on this week's schedule, newest first. */
    get runsHere() {
      return this.runs
        .filter(
          (r) =>
            r.setId === this.setId &&
            r.weekId === this.weekId &&
            r.scheduleId === this.scheduleId
        )
        .reverse();
    }
    get isLoaded() {
      return !!this.situation;
    }
    get hasNoSets() {
      return this.isLoaded && this.sets.length === 0;
    }
    get showsPickers() {
      return this.isLoaded && this.sets.length > 0;
    }
    get hasNoRun() {
      return this.showsPickers && !this.runId;
    }
    get noSetsText() {
      return `No ${this.t.pIn("ElectiveSet")} yet. Make one on ${this.t.p("Elective")} first.`;
    }
    get noRunText() {
      const set = this.sets.find((s) => s.Id === this.setId);
      const week = this.weeks.find((w) => w.Id === this.weekId);
      // With more than one schedule, the one picked: Week 1's choices may be on the other one
      // (word walk W6: "…on Week 1's Generated Schedule yet.").
      const schedule = this.asksSchedule
        ? this.scheduleOptions.find((o) => o.value === this.scheduleId)
        : null;
      if (schedule && week) {
        return `No choices imported for ${set ? set.Name : ""} on ${week.Name}'s ${schedule.label.replace(" · Published", "")} yet.`;
      }
      return `No choices imported for ${set ? set.Name : ""} in ${week ? week.Name : ""} yet.`;
    }

    async handleSet(event) {
      this.setId = event.detail.value;
      await this.afterPick();
    }
    async handleWeek(event) {
      this.weekId = event.detail.value;
      this.scheduleId = null;
      await this.afterPick();
    }
    async handleSchedule(event) {
      this.scheduleId = event.detail.value;
      await this.afterPick();
    }
    async afterPick() {
      this.runId = null;
      this.error = null;
      this.pickSchedule();
      await this.loadRun();
    }

    /** Another version, from the run's menu; the same one again, when it couldn't be read. */
    async openVersion(runId) {
      if (runId && (runId !== this.runId || !this.view)) {
        this.runId = runId;
        this.error = null;
        await this.loadRun();
      }
    }
  };
