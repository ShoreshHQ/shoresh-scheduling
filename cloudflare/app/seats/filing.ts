/**
 * The elective files and the rosters on paper (screens/seats/filing.ts) in the place of
 * `lwc/electiveSeats/filing.js` (app/build.ts): the same members, for today's Download menu to call. The
 * paper is drawn here (paper-drawn.ts) in the place the build leaves in today's html (`CUT`), and printed
 * once it is drawn, as today's page does it in `renderedCallback`.
 */
import runDownload from "@salesforce/apex/ElectiveSeatsController.runDownload";
import PRINT_STYLE from "@salesforce/resourceUrl/Print";
import type { LightningElement } from "lwc";
import { downloadWorkbook, fileNameOf } from "c/download";
import { failed, refusal } from "c/errors";
import { loadStyle } from "lightning/platformResourceLoader";
import type { Terms } from "c/terms";
import type { FilesView } from "../../../screens/seats/files.ts";
import { seatFiling } from "../../../screens/seats/filing.ts";
import type { OpenRun } from "../../../screens/seats/open-run.ts";
import type { FileKind, MenuRow } from "../../../screens/seats/file-kinds.ts";
import type { Paper } from "../../../screens/seats/rosters.ts";
import type { RunInfo } from "../../../screens/seats/start-at.ts";
import { redraw } from "../../page/redraw.ts";
import { filesRead, SAYS } from "./files-read.ts";
import { paperParts } from "./paper-drawn.ts";
import { PRIMARY } from "./saves.ts";
import type { OpenedView } from "./which-run.ts";

const DOWNLOAD_MENU = PRIMARY;

interface Screen extends LightningElement {
  readonly open: OpenRun<RunInfo, OpenedView>;
  whereShown(): string;
}
export const Filing = (Base: new () => Screen) =>
  class extends Base {
    // The component's own.
    declare readonly t: Terms;
    declare readonly template: Pick<ParentNode, "querySelector">;
    declare readonly terms: unknown;
    declare readonly isFinal: boolean;
    declare readonly _setup:
      | {
          readonly activities?: readonly {
            readonly Id: string;
            readonly Name: string;
          }[];
        }
      | null
      | undefined;
    declare busy: boolean;
    declare error: string | null;
    declare status: string;
    declare focusAfter: string | readonly string[] | null;
    /** What is on paper while it prints; null: nothing. */
    declare printout: Paper | null;
    declare printPending: boolean;
    declare printStyleLoaded: boolean;
    declare afterPrint: (() => void) | null;

    readonly #filing = seatFiling<RunInfo, OpenedView, FilesView>(
      this.open,
      {
        read: async (runId) => {
          const download = await runDownload({ runId });
          return { ...filesRead(download, this.t), download };
        }
      },
      {
        words: () => this.t,
        wordsAre: () => this.terms,
        says: SAYS,
        activityNames: () =>
          new Map(
            (this._setup?.activities ?? []).map(({ Id, Name }) => [Id, Name])
          ),
        canFile: () => !this.busy && this.isFinal,
        fileName: fileNameOf,
        refusal,
        failed: (notDone, error) => failed(notDone, error),
        started: () => {
          this.busy = true;
          this.error = null;
        },
        saves: (sheets, file) => downloadWorkbook(this, sheets, file),
        onPaper: async (paper) => {
          if (!this.printStyleLoaded) {
            try {
              await loadStyle(this, PRINT_STYLE);
              this.printStyleLoaded = true;
            } catch {
              // Without it the paper also shows the page around the rosters; they still print.
            }
          }
          this.#paper = paper;
          this.printout = paper;
          this.printPending = true;
        },
        untell: (line) => {
          if (this.status === line) {
            this.status = "";
          }
        },
        tells: (status) => {
          this.status = status;
        },
        problem: ({ words, yields }) => {
          if (!yields || !this.error) {
            this.error = words;
          }
        },
        ended: (isHere) => {
          if (isHere) {
            this.focusAfter = DOWNLOAD_MENU;
          }
          this.busy = false;
        }
      }
    );
    #paper: Paper | null = null;

    /** The Download menu's rows. */
    get downloadRows(): readonly MenuRow[] {
      return this.#filing.menu();
    }
    async download(kind: FileKind): Promise<void> {
      await this.#filing.download(kind);
    }
    async printRosters(): Promise<void> {
      await this.#filing.print();
    }

    /** Before the cursor goes to anything on it: the paper is drawn, so it is there to print. */
    override whereShown(): string {
      const place = this.template.querySelector('[data-id="roster-print"]');
      if (place !== null && this.#paper !== null) {
        redraw(place, paperParts(this.#paper));
      }
      return super.whereShown();
    }

    startPrint(): void {
      this.printPending = false;
      this.afterPrint = () => {
        this.endPrint();
      };
      window.addEventListener("afterprint", this.afterPrint);
      window.print();
    }
    endPrint(): void {
      if (this.afterPrint) {
        window.removeEventListener("afterprint", this.afterPrint);
        this.afterPrint = null;
      }
      this.printout = null;
      this.#paper = null;
    }
  };
