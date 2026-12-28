/**
 * End-of-season Clear on Elective Seats (decision 59, clear-b): its panel, and the Clear itself. In a file
 * of its own, as saves.js is, so that a page that clears another way can put its own here
 * (cloudflare/app/seats/clear.ts).
 */
import clearElectives from "@salesforce/apex/ElectiveSeatsController.clearElectives";
import clearPicture from "@salesforce/apex/ElectiveSeatsController.clearPicture";
import { doneButUnshown, failed, saveFailed } from "c/errors";
import { gridMinWidth } from "c/scheduleViews";
import { countOf } from "c/terms";
import {
  campersGoing,
  clearBoard,
  clearCell,
  saysAnything,
  workingWords
} from "./clear";
import { PRIMARY } from "./saves";

const HEADING = '[data-id="clear-heading"]';
const count = (n) => Number(n || 0).toLocaleString("en-US");

export const Clearing = (Base) =>
  class extends Base {
    /** Clear takes over the screen: the summer is read and drawn, the whole season picked. */
    async openClear(from) {
      if (this.busy) return;
      this.clearFrom = from;
      // What it is about, until it closes: setup may change meanwhile.
      this.clearSeason = this._setup.season;
      this.clearWeek = this.weeks.find((w) => w.Id === this.weekId);
      this.clearWeekId = null;
      this.clearError = null;
      this.clearData = null;
      this.clearing = true;
      this.focusAfter = HEADING;
      await this.readClear();
    }

    async readClear() {
      // Opened again since, its own picture is the one shown.
      const asked = {};
      this.clearAsked = asked;
      try {
        const picture = await clearPicture({
          seasonId: this.clearSeason.Id
        });
        if (this.clearAsked !== asked) return;
        this.clearData = picture;
        if (picture.save && picture.save.problem) {
          this.clearError = this.clearStopped(picture);
        }
      } catch (e) {
        if (this.clearAsked !== asked) return;
        // What a Clear that failed said stays: drawing the season again can't take its place.
        this.clearError =
          this.clearError || failed("Couldn't draw the season.", e);
      }
    }

    clearStopped(picture) {
      return this.stoppedWords("Clearing", picture.save);
    }

    /**
     * A large season's Clear goes on in the background (repo ADR 0018 choice 59): the season is read
     * again until it is done or stopped, the Clear button saying how far it got. Returns the picture
     * as it ended, or null when Clear was left before it was seen to end.
     */
    async followClear(picture) {
      const now = await this.follow(
        picture,
        () => this.clearing,
        () => clearPicture({ seasonId: this.clearSeason.Id })
      );
      this.saveProgress = null;
      return now;
    }

    get clearLabel() {
      return this.saveProgress
        ? `Clearing ${count(this.saveProgress.done)} of ${count(this.saveProgress.total)}`
        : "Clear";
    }

    /** What of it the bar shows, for how much room it needs. */
    get clearWords() {
      return this.clearing
        ? [this.clearLabel, ...this.clearScopes.map(({ label }) => label)]
        : [];
    }
    get trashIcon() {
      return "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5";
    }
    get clearTitle() {
      return `Clear ${this.clearSeason.Name}`;
    }
    /**
     * "Whole Season · 7 weeks · 52 campers", or the week on screen: every camper it deletes, counted
     * once, those with no seats in any week too.
     */
    get clearScopes() {
      const weeks = this.clearData ? this.clearData.weeks.length : 0;
      const week = this.clearWeek;
      const scopes = [
        [
          "season",
          "Whole Season",
          `${weeks} ${weeks === 1 ? this.t.sIn("Week") : this.t.pIn("Week")}`
        ]
      ];
      if (week) scopes.push([week.Id, week.Name]);
      return scopes.map(([key, name, length]) => {
        const goes = campersGoing(
          this.clearData,
          key === "season" ? null : key
        );
        const what = [length, goes ? countOf(this.t, goes, "Camper") : null]
          .filter(Boolean)
          .join(" · ");
        const on = key === this.clearScope;
        return {
          key,
          name,
          what,
          label: what ? `${name} · ${what}` : name,
          pressed: String(on),
          className: on
            ? "scheduler-item view-button scheduler-raised"
            : "scheduler-item view-button"
        };
      });
    }
    get clearScope() {
      return this.clearWeekId || "season";
    }
    /** The same on a narrow bar, as a menu; how many campers go is said under the bar. */
    get clearScopeOptions() {
      return this.clearScopes.map(({ key, name }) => ({
        value: key,
        label: name
      }));
    }
    get clearWhat() {
      return this.clearScopes.find(({ key }) => key === this.clearScope).what;
    }
    get clearView() {
      return this.clearData
        ? clearBoard(this.clearData, this.clearWeekId, this.t)
        : null;
    }
    get clearWeeks() {
      return Math.max(this.clearView.columns.length, 1);
    }
    /**
     * The schedule grid's own columns and rows: the labels', then one a week, all of one width; the
     * weeks' names, what goes, the line and what stays.
     */
    get clearGridStyle() {
      const weeks = this.clearWeeks;
      const row = "minmax(var(--scheduler-tile-h), auto)";
      const heights = [
        "var(--scheduler-control-h)",
        ...this.clearRows.map(() => row),
        ...(this.clearHasLine ? ["auto"] : []),
        ...this.clearView.stays.map(() => row)
      ];
      return `grid-template-columns: minmax(var(--scheduler-head-w), max-content) repeat(${weeks}, minmax(0, 1fr)); grid-template-rows: ${heights.join(" ")}; min-width: calc(${gridMinWidth(weeks)} + 2 * var(--scheduler-space-pad) + 6px);`;
    }
    /** The line between what goes and what stays, as between the schedule grid and its tray. */
    get clearHasLine() {
      return this.clearRows.length > 0 && this.clearView.stays.length > 0;
    }
    /** The four rows that go, a cell per week. */
    get clearRows() {
      const view = this.clearView;
      if (!view) return [];
      return [
        ["campers", this.t.p("Camper")],
        ["choices", "Choices"],
        ["seats", this.t.p("Seats")],
        ["runs", "Draft / Final"]
      ]
        .filter(([key]) => saysAnything(key, view.columns))
        .map(([key, label]) => ({
          key,
          label,
          cells: view.columns.map((column) => clearCell(key, column))
        }));
    }
    get clearDisabled() {
      return (
        this.busy ||
        !this.clearView ||
        this.clearView.nothing ||
        !!this.clearWorking
      );
    }
    /**
     * Seats still being worked on where Clear would go: Clear would be refused for them, so it is
     * said before it is pressed, in Clear's own words, and Clear can't be pressed (API-1.181).
     */
    get clearWorking() {
      return workingWords(this.clearView);
    }

    handleClearScope(event) {
      this.pickClearScope(event.currentTarget.dataset.scope);
    }
    handleClearPicked(event) {
      this.pickClearScope(event.detail.value);
    }
    pickClearScope(key) {
      this.clearWeekId = key === "season" ? null : key;
      this.clearError = null;
    }

    handleClearKey(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        this.handleClearCancel();
      }
    }

    handleClearCancel() {
      this.clearAsked = null;
      this.clearing = false;
      this.clearData = null;
      this.clearError = null;
      // The heading, while both are held: the Clear is still being sent.
      this.focusAfter = [this.clearFrom, PRIMARY, "[data-heading]"].filter(
        Boolean
      );
    }

    /**
     * Clear: exactly what the picture shows (its stamp goes with it). Refused, the reason is said
     * and the season drawn again as it now is; done, the screen is read again and says what went.
     * Left meanwhile (Cancel, or another week opened: ELECT-5.12), the seats screen says how it
     * ended, and the cursor stays where it is, or goes to the heading when that went with the seats.
     */
    async handleClearGo() {
      if (this.clearDisabled) return;
      const { clearSeason: season, clearWeekId: weekId } = this;
      const { Name: name } = weekId ? this.clearWeek : season;
      // Setup may be taken away meanwhile.
      const isOpen = () =>
        this._setup?.season?.Id === season.Id &&
        (!weekId || weekId === this.weekId);
      const named = (said) => (isOpen() ? said : `${name}: ${said}`);
      // On the seats screen, never over what another week's says.
      const sayLeft = (said) => {
        if (isOpen() || !this.error) this.error = named(said);
      };
      this.busy = true;
      this.clearError = null;
      const cleared = `these ${this.t.pIn("Seats")} were cleared`;
      const again = ['[data-id="clear-go"]', '[data-id="clear-cancel"]'];
      let focusAfter;
      let accepted = false;
      let done = false;
      // The seats cleared go from the screen, and what is left is read; another week's stay on it.
      const readLeft = async () => {
        const wasClearing = this.clearing;
        const cursor = this.template.activeElement;
        this.clearing = false;
        this.clearData = null;
        if (isOpen()) this.closeRun();
        this.downloadHeld = null;
        if (this._setup) await this.loadSituation();
        const isLost = cursor && !this.template.activeElement;
        focusAfter = wasClearing || isLost ? "[data-heading]" : this.focusAfter;
      };
      try {
        const result = await this.telling(
          clearElectives({
            request: JSON.stringify({
              seasonId: season.Id,
              weekId,
              stamp: this.clearData.stamp
            })
          }),
          {
            work: `clear seats ${season.Id} ${weekId}`,
            done: `Cleared these ${this.t.pIn("Seats")}.`,
            notDone: "Nothing was cleared.",
            options: { whether: cleared }
          }
        );
        accepted = true;
        done = !(result.picture && result.picture.save);
        if (result.picture && result.picture.save) {
          const ended = await this.followClear(result.picture);
          if (!ended) {
            // Left while it cleared: the screen is read again (the seats on it are going).
            await readLeft();
            return;
          }
          if (ended.save && ended.save.problem) {
            const stopped = this.clearStopped(ended);
            if (this.clearing) {
              this.clearData = ended;
              this.clearError = stopped;
              focusAfter = again;
            } else {
              // Part of it may be gone: what is left is read.
              await readLeft();
              sayLeft(stopped);
            }
            return;
          }
          done = true;
        }
        // Named, never "runs" (Greg's pick, 2026-11-12): these seats, and the campers that went.
        const campers = result.campers
          ? ` and ${result.campers} ${result.campers === 1 ? this.t.sIn("Camper") : this.t.pIn("Camper")}`
          : "";
        this.status = named(`Cleared these ${this.t.pIn("Seats")}${campers}.`);
        await readLeft();
      } catch (e) {
        const said = done
          ? doneButUnshown(e)
          : saveFailed("Nothing was cleared.", e, {
              accepted,
              whether: cleared
            });
        if (this.clearing) {
          this.clearError = said;
          focusAfter = again;
          await this.readClear();
        } else {
          focusAfter = this.focusAfter;
          sayLeft(said);
        }
      } finally {
        // Set once the buttons are free again, so the cursor can land on them.
        this.busy = false;
        this.focusAfter = focusAfter;
      }
    }
  };
