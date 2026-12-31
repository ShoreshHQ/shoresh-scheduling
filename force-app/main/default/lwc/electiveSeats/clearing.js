/**
 * End-of-season Clear on Elective Seats (decision 59, clear-b): its panel, and the Clear itself. In a file
 * of its own, as saves.js is, so that a page that clears another way can put its own here
 * (cloudflare/app/seats/clear.ts).
 */
import clearElectives from "@salesforce/apex/ElectiveSeatsController.clearElectives";
import clearPicture from "@salesforce/apex/ElectiveSeatsController.clearPicture";
import { doneButUnshown, failed, saveFailed } from "c/errors";
import { gridMinWidth } from "c/scheduleViews";
import {
  campersGoing,
  clearBoard,
  clearCell,
  clearSave,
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
      this.clearLookFailed = false;
      this.clearWent = null;
      this.clearing = true;
      this.focusAfter = HEADING;
      await this.readClear();
    }

    /**
     * Reads the season for the panel. What to say when that failed, "" once it is drawn, and null
     * when another look was asked for meanwhile: this one then changes nothing.
     */
    async readClear() {
      // Opened again since, its own picture is the one shown.
      const asked = {};
      this.clearAsked = asked;
      try {
        const picture = await clearPicture({
          seasonId: this.clearSeason.Id
        });
        if (this.clearAsked !== asked) return null;
        this.clearData = picture;
      } catch (e) {
        if (this.clearAsked !== asked) return null;
        const undrawn = failed("Couldn't draw the season.", e);
        // What a Clear that failed said stays: drawing the season again can't take its place.
        this.clearError = this.clearError || undrawn;
        return undrawn;
      }
      return "";
    }

    /**
     * The season looked at again after a Clear that took only part: the screen isn't held for it.
     * Clear waits for the picture, and looks again when the look failed. Gives what readClear does.
     */
    async lookAgain() {
      this.clearLookFailed = false;
      this.clearData = null;
      const undrawn = await this.readClear();
      if (undrawn !== null) this.clearLookFailed = Boolean(undrawn);
      return undrawn;
    }

    /**
     * The season read again. With none drawn, a look at it is owed, so this is that look: should it
     * fail, Clear is left to look again, never held until Cancel.
     */
    async clearReadAgain() {
      await (this.clearData ? this.readClear() : this.lookAgain());
    }

    /** What a Clear left stopped in this scope says; it names its week only when one week has it. */
    clearStopped(picture, weekId) {
      const own = clearSave(picture, weekId);
      if (!own || !own.save.problem) return null;
      const said = this.stoppedWords("Clearing", own.save);
      return own.name && !weekId ? `${own.name}: ${said}` : said;
    }

    /**
     * What a Clear left stopped says beside what else is said, never in its place: a read of the
     * season draws it, so a newer answer (a refusal, a Clear that can't be told) is not covered by it.
     */
    get clearLeft() {
      const left = this.clearStopped(this.clearData, this.clearWeekId);
      return left && left !== this.clearError ? left : null;
    }

    /**
     * A Clear left while it goes on in the background, of the seats now on screen: every save of them
     * would be refused, so they wait for it (electiveSeats.js busy). Another week's don't.
     */
    get clearsHere() {
      const { clearGoing: going, view } = this;
      return Boolean(
        going &&
        view &&
        view.save &&
        (!going.weekId || going.weekId === view.run.weekId)
      );
    }

    get clearLabel() {
      const { clearGoing: going } = this;
      return going && this.busy
        ? `Clearing ${count(going.save.done)} of ${count(going.save.total)}`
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
    /** "1,500 campers": grouped, as every count Clear says is. */
    campersSaid(n) {
      return `${count(n)} ${n === 1 ? this.t.sIn("Camper") : this.t.pIn("Camper")}`;
    }
    get clearTitle() {
      return `Clear ${this.clearSeason.Name}`;
    }
    /**
     * "Whole Season · 7 weeks · 52 campers", or the week on screen: every camper it deletes, counted
     * once, those with no seats in any week too.
     */
    get clearScopes() {
      const weeks = this.clearData?.weeks.length;
      const week = this.clearWeek;
      const scopes = [
        [
          "season",
          "Whole Season",
          this.clearData &&
            `${weeks} ${weeks === 1 ? this.t.sIn("Week") : this.t.pIn("Week")}`
        ]
      ];
      if (week) scopes.push([week.Id, week.Name]);
      return scopes.map(([key, name, length]) => {
        const goes = campersGoing(
          this.clearData,
          key === "season" ? null : key
        );
        const what = [length, goes ? this.campersSaid(goes) : null]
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
      // Pressed with no picture after a failed look, it only looks (handleClearGo).
      if (this.clearLookFailed) return this.busy;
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
      // What a Clear that took only part said belongs to the scope it was said of: beside another,
      // following it would clear more than was meant.
      this.clearWent = null;
    }

    handleClearKey(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        this.handleClearCancel();
      }
    }

    handleClearCancel() {
      if (this.leaveClear) this.leaveClear();
      this.clearAsked = null;
      this.clearLookFailed = false;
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
     *
     * A large season's goes on in the background (repo ADR 0018 choice 63): the season is read again
     * until it is done or stopped, the Clear button saying how far it got. Left, it is still read, and
     * holds only the seats it is clearing.
     */
    async handleClearGo() {
      if (this.clearDisabled) return;
      if (this.clearLookFailed) {
        // The cursor leaves Clear, held while the season is looked at; and what went is said alone
        // meanwhile, so failing again changes what is said and a screen reader hears it.
        this.clearError = this.clearWent;
        this.focusAfter = '[data-id="clear-cancel"]';
        const undrawn = await this.lookAgain();
        if (undrawn) {
          this.clearError = [this.clearWent, undrawn].filter(Boolean).join(" ");
        }
        return;
      }
      const { clearSeason: season, clearWeekId: weekId } = this;
      const { Name: name } = weekId ? this.clearWeek : season;
      // Setup may be taken away meanwhile.
      const isOpen = () =>
        this._setup?.season?.Id === season.Id &&
        (!weekId || weekId === this.weekId);
      const named = (said) => (isOpen() ? said : `${name}: ${said}`);
      // This panel was left: one open since is another's.
      let isLeft = false;
      const left = new Promise((resolve) => {
        this.leaveClear = () => {
          isLeft = true;
          resolve();
        };
      });
      const sayLeft = (said) => {
        if (this.clearing) this.clearError = named(said);
        else if (isOpen()) this.error = said;
        else this.sayAlso(named(said));
      };
      this.busy = true;
      this.clearError = null;
      const cleared = `these ${this.t.pIn("Seats")} were cleared`;
      const again = ['[data-id="clear-go"]', '[data-id="clear-cancel"]'];
      let accepted = false;
      let done = false;
      // Each of these gives where the cursor goes.
      // The seats cleared go from the screen, and what is left is read; another week's stay on it.
      const readLeft = async () => {
        const wasLeft = isLeft;
        const cursor = this.template.activeElement;
        if (!wasLeft) {
          this.clearing = false;
          this.clearData = null;
        }
        if (isOpen()) this.closeRun();
        this.downloadHeld = null;
        if (this._setup) await this.loadSituation();
        const isLost = cursor && !this.template.activeElement;
        return !wasLeft || isLost ? "[data-heading]" : this.focusAfter;
      };
      const failedAs = async (e) => {
        const said = done
          ? doneButUnshown(e)
          : saveFailed("Nothing was cleared.", e, {
              accepted,
              whether: cleared
            });
        if (isLeft) {
          sayLeft(said);
          return this.focusAfter;
        }
        this.clearError = said;
        await this.clearReadAgain();
        return again;
      };
      // Named, never "runs" (Greg's pick, 2026-11-12): these seats, and the campers that went.
      const sayDone = (gone) => {
        done = true;
        const campers = gone ? ` and ${this.campersSaid(gone)}` : "";
        this.status = named(`Cleared these ${this.t.pIn("Seats")}${campers}.`);
      };

      // The picture as this Clear sees it: its scope's own progress, never another week's left
      // stopped (ELECT-5.17).
      const own = (picture) => {
        const mine = clearSave(picture, weekId);
        return picture && { ...picture, save: mine && mine.save };
      };

      /** In the background: followed until it ends, which is said once, or the screen is closed. */
      const followed = async (picture) => {
        let going = null;
        const shows = (save) => {
          going = { weekId, save };
          this.clearGoing = going;
        };
        try {
          const ended = await this.follow(
            picture,
            () => true,
            async () => own(await clearPicture({ seasonId: season.Id })),
            shows
          );
          if (!ended || !this.connected) return null;
          const { save } = ended;
          // What really went: a job whose runs were deleted meanwhile ends with campers still there.
          if (!save) sayDone(Math.max(picture.campers - ended.campers, 0));
          else if (!isLeft) {
            this.clearData = ended;
            this.clearError = this.clearStopped(ended, weekId);
            return again;
          }
          // Stopped, part of it may be gone. Another week's seats, worked on meanwhile, stay as they are.
          let goes = this.focusAfter;
          if (!isLeft || isOpen()) goes = await readLeft();
          else if (!save && this._setup) await this.readRunsAgain();
          if (save) sayLeft(this.clearStopped(ended, weekId));
          return goes;
        } catch (e) {
          return await failedAs(e);
        } finally {
          if (this.clearGoing === going) this.clearGoing = null;
        }
      };
      const goesOn = async (ending) => {
        const goes = await ending;
        if (!this.connected) return;
        this.focusAfter = goes;
        // Nothing may be left to draw by now.
        this.placeCursor();
        // A Clear opened since drew the season as it was.
        if (this.clearing) await this.clearReadAgain();
      };

      // Too many campers for one request, and no run to carry a Clear in the background: these
      // went, and Clear is pressed again for the rest.
      const partly = ({ campers: gone, campersLeft }) =>
        `Cleared ${count(gone)} of ${count(gone + campersLeft)} ${this.t.pIn("Camper")}. Press Clear again for the rest.`;

      let focusAfter;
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
            done: (answer) => {
              if (answer?.campersLeft) return partly(answer);
              return `Cleared these ${this.t.pIn("Seats")}.`;
            },
            notDone: "Nothing was cleared.",
            options: { whether: cleared }
          }
        );
        accepted = true;
        const mine = own(result.picture);
        if (mine && mine.save) {
          const ending = followed(mine);
          focusAfter = await Promise.race([ending, left]);
          if (isLeft) {
            goesOn(ending);
            // The seats on screen are going: they are read again, and wait for it.
            focusAfter = isOpen() ? await readLeft() : this.focusAfter;
          }
          return;
        }
        if (result.campersLeft) {
          const more = partly(result);
          if (isLeft) {
            sayLeft(more);
            focusAfter = await readLeft();
            return;
          }
          // Said at once, and the season looked at again behind it for what is left.
          this.clearWent = more;
          this.clearError = more;
          let isLooking = true;
          this.lookAgain().then(() => {
            isLooking = false;
          });
          // Left before the look is back, the seats screen says what went.
          left.then(() => isLooking && sayLeft(more));
          focusAfter = again;
          return;
        }
        sayDone(result.campers);
        focusAfter = await readLeft();
      } catch (e) {
        focusAfter = await failedAs(e);
      } finally {
        // Set once the buttons are free again, so the cursor can land on them.
        this.busy = false;
        this.focusAfter = focusAfter;
      }
    }
  };
