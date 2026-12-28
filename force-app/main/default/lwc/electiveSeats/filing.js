/**
 * The elective downloads and the rosters on paper, on Elective Seats (electives slice E10; repo ADR
 * 0018 choices 51 to 54): the Download menu's rows, what a final run is read as, the file made of
 * it and the pages printed. In a file of its own, as clearing.js is, so that a page that makes
 * them another way can put its own here (cloudflare/app/seats/filing.ts). What is made of a run is
 * in downloads.js.
 */
import runDownload from "@salesforce/apex/ElectiveSeatsController.runDownload";
import { loadStyle } from "lightning/platformResourceLoader";
import PRINT_STYLE from "@salesforce/resourceUrl/Print";
import { downloadWorkbook, fileNameOf } from "c/download";
import { failed } from "c/errors";
import {
  camperScheduleSheets,
  campersSheets,
  leftOut,
  downloadTitle,
  fullReportSheets,
  readDownload,
  rosterPages,
  rosterSheets
} from "./downloads";
import { PRIMARY } from "./saves";

const DOWNLOAD_MENU = PRIMARY;
const UNDER_WAY = new Set(["Making the file…", "Preparing the rosters…"]);

export const Filing = (Base) =>
  class extends Base {
    /** The mock-up's menu (downloads.png), and the rosters on paper (decision 53.4). */
    get downloadRows() {
      return [
        ["rosters", "Rosters", ""],
        ["schedules", `${this.t.s("Camper")} Schedules`, ""],
        ["report", "Full Report", ""],
        ["campers", this.t.p("Camper"), "to edit and import again"]
      ].map(([value, label, aside]) => ({
        value,
        label,
        aside,
        dataId: `download-${value}`,
        name: aside ? `${label}, ${aside}` : label
      }));
    }

    /** The final run as the downloads read it: read once per run and revision. */
    async downloadData() {
      const view = this.view;
      const held = this.downloadHeld;
      if (
        held &&
        held.runId === view.run.id &&
        held.revision === view.revision &&
        held.terms === this.terms
      ) {
        return held.reading;
      }
      const data = await runDownload({ runId: view.run.id });
      const reading = readDownload(data, this.t);
      // One read while the engine gave no answer isn't kept: trying again reads it again.
      this.downloadHeld = reading.board.chosen.known
        ? {
            runId: view.run.id,
            revision: view.revision,
            terms: this.terms,
            reading
          }
        : null;
      return reading;
    }

    /** The season's activities by Id: names for choices of activities the set doesn't offer. */
    get activityNames() {
      const list = (this._setup && this._setup.activities) || [];
      return new Map(list.map((a) => [a.Id, a.Name]));
    }

    /**
     * ELECT-5.12: asked of a run that has gone from the screen by the time it is answered, a file is
     * still made, and said naming its seats, over nothing that is said already; no cursor moves there.
     */
    async download(kind) {
      if (this.busy || !this.isFinal) return;
      const [ticket, run] = [this.loadTicket, this.view.run];
      this.busy = true;
      this.error = null;
      // A screen reader hears the file is being made.
      this.status = "Making the file…";
      try {
        const d = await this.downloadData();
        const made = {
          rosters: () => [rosterSheets(d), "rosters"],
          schedules: () => [camperScheduleSheets(d), "camper schedules"],
          report: () => [fullReportSheets(d), "full report"],
          campers: () => [
            campersSheets(d, this.activityNames),
            this.t.pIn("Camper")
          ]
        }[kind];
        if (!made) return;
        const [sheets, what] = made();
        const file = fileNameOf(downloadTitle(d, what));
        await downloadWorkbook(this, sheets, file);
        const note = kind === "campers" ? leftOut(d) : "";
        const said = `Downloaded ${file}.${note ? ` ${note}` : ""}`;
        this.status = this.isHere(ticket, run.id)
          ? said
          : `${run.name}: ${said}`;
      } catch (e) {
        this.saidOfFile(ticket, run, failed("Nothing was downloaded.", e));
      } finally {
        if (this.isHere(ticket, run.id)) this.focusAfter = DOWNLOAD_MENU;
        // What says it is under way doesn't stay once it is over (it is nowhere else said).
        if (UNDER_WAY.has(this.status)) this.status = "";
        this.busy = false;
      }
    }

    saidOfFile(ticket, run, message) {
      if (this.isHere(ticket, run.id)) this.error = message;
      else this.sayElsewhere(run.name, message);
    }

    /** The rosters on paper: a page per offering, put on the page, printed, then taken off. */
    async printRosters() {
      if (this.busy || !this.isFinal) return;
      const [ticket, run] = [this.loadTicket, this.view.run];
      this.busy = true;
      this.error = null;
      this.status = "Preparing the rosters…";
      try {
        const d = await this.downloadData();
        if (!this.printStyleLoaded) {
          try {
            await loadStyle(this, PRINT_STYLE);
            this.printStyleLoaded = true;
          } catch {
            // Without it the paper also shows the page around the rosters; they still print.
          }
        }
        this.printout = {
          pages: rosterPages(d),
          header: d.header,
          file: downloadTitle(d, "rosters")
        };
        this.printPending = true;
      } catch (e) {
        this.saidOfFile(ticket, run, failed("The rosters weren't printed.", e));
      } finally {
        if (this.isHere(ticket, run.id)) this.focusAfter = DOWNLOAD_MENU;
        // What says it is under way doesn't stay once it is over (it is nowhere else said).
        if (UNDER_WAY.has(this.status)) this.status = "";
        this.busy = false;
      }
    }

    startPrint() {
      this.printPending = false;
      this.afterPrint = () => this.endPrint();
      window.addEventListener("afterprint", this.afterPrint);
      window.print();
    }
    endPrint() {
      if (this.afterPrint) {
        window.removeEventListener("afterprint", this.afterPrint);
        this.afterPrint = null;
      }
      this.printout = null;
    }
  };
