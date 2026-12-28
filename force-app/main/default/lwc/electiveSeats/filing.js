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
  downloadTitle,
  fullReportSheets,
  readDownload,
  rosterPages,
  rosterSheets
} from "./downloads";
import { PRIMARY } from "./saves";

const DOWNLOAD_MENU = PRIMARY;

// The menu's glyphs (the mock-ups' icons), one path each.
const ICONS = {
  rosters: "M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01",
  person:
    "M5.5 5.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M3 13.5c.6-2.6 2.6-4 5-4s4.4 1.4 5 4",
  sheet: "M2.5 2.5h11v11h-11ZM2.5 6.5h11M6.5 6.5v7",
  edit: "M10.5 3 13 5.5 6 12.5H3.5V10Z"
};

export const Filing = (Base) =>
  class extends Base {
    /** The mock-up's menu (downloads.png), and the rosters on paper (decision 53.4). */
    get downloadRows() {
      return [
        ["rosters", "Rosters", ICONS.rosters, ""],
        ["schedules", `${this.t.s("Camper")} Schedules`, ICONS.person, ""],
        ["report", "Full Report", ICONS.sheet, ""],
        ["campers", this.t.p("Camper"), ICONS.edit, "to edit and import again"]
      ].map(([value, label, icon, aside]) => ({
        value,
        label,
        icon,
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

    async download(kind) {
      if (this.busy || !this.isFinal) return;
      this.busy = true;
      this.error = null;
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
        this.status = `Downloaded ${file}.`;
      } catch (e) {
        this.error = failed("Nothing was downloaded.", e);
      } finally {
        this.focusAfter = DOWNLOAD_MENU;
        this.busy = false;
      }
    }

    /** The rosters on paper: a page per offering, put on the page, printed, then taken off. */
    async printRosters() {
      if (this.busy || !this.isFinal) return;
      this.busy = true;
      this.error = null;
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
        this.error = failed("The rosters weren't printed.", e);
      } finally {
        this.focusAfter = DOWNLOAD_MENU;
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
