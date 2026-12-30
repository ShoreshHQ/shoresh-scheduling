/** Today's elective files (lwc/electiveSeats/downloads.js) and the typed ones, each made of one run, for a test to compare. */
import path from "node:path";
import type { Download } from "../../screens/seats/files.ts";
import type { DayNaming } from "./todays-seats.ts";
import { CORES_CHOICES, LWC, ON_THE_PAGE, todaysCode } from "./todays.ts";

const REPO = path.resolve(import.meta.dirname, "../..");

/** What a press on each of the menu's rows, and on Print Rosters, makes of a run. */
export interface MadeFiles {
  readonly rosters: Made;
  readonly schedules: Made;
  readonly report: Made;
  /** Or why there is none, in words. */
  readonly campers: Made | string;
  readonly paper: {
    readonly header: string;
    readonly file: string;
    readonly pages: readonly {
      readonly key: string;
      readonly title: string;
      readonly foot: string;
      readonly columns: readonly unknown[];
    }[];
  };
}
export interface Made {
  readonly sheets: readonly {
    readonly name: string;
    readonly rows: readonly (readonly unknown[])[];
    readonly widths: readonly number[];
  }[];
  /** The file's name, as it is saved. */
  readonly file: string;
}
export interface FilesOf {
  readonly filesOf: (
    download: object,
    terms: readonly object[],
    naming: DayNaming | null,
    activityNames: ReadonlyMap<string, string>
  ) => MadeFiles;
  readonly downloadOfSeed: (seed: number) => {
    readonly words: readonly object[];
    readonly naming: DayNaming | null;
    readonly download: Download;
  };
}

const KINDS = `
const KINDS = [["rosters", "rosters"], ["schedules", "camper schedules"], ["report", "full report"]];`;

/** Today's: the screen's own `downloads.js`, over its board (`instead`: which of its files give way). */
const old = (instead: Readonly<Record<string, string>>): string => {
  const at = (file: string): string =>
    JSON.stringify(
      instead[file] === undefined
        ? `${LWC}/electiveSeats/${file}.js`
        : `${REPO}/${instead[file]}`
    );
  return `
import { setDayNaming } from "c/dayNames";
import { buildTerms } from "c/terms";
import { fileNameOf } from "c/download";
import RosterPrint from "${LWC}/rosterPrint/rosterPrint.js";
import * as made from ${at("downloads")};
${KINDS}
export const filesOf = (download, terms, naming, activityNames) => {
  setDayNaming(naming);
  try {
    const t = buildTerms(terms);
    const d = made.readDownload(download, t);
    const file = (what) => fileNameOf(made.downloadTitle(d, what));
    const sheetsOf = {
      rosters: () => made.rosterSheets(d),
      schedules: () => made.camperScheduleSheets(d),
      report: () => made.fullReportSheets(d)
    };
    const out = Object.fromEntries(KINDS.map(([kind, what]) => [kind, { sheets: sheetsOf[kind](), file: file(what) }]));
    try {
      out.campers = { sheets: made.campersSheets(d, activityNames), file: file(t.pIn("Camper")) };
    } catch (error) {
      out.campers = error.message;
    }
    const printed = new RosterPrint();
    Object.assign(printed, { pages: made.rosterPages(d), header: d.header, file: made.downloadTitle(d, "rosters") });
    out.paper = { header: printed.header, file: printed.file, pages: printed.shown };
    return structuredClone(out);
  } finally {
    setDayNaming(null);
  }
};
`;
};

const now = `
import { setDayNaming } from "c/dayNames";
import { buildTerms } from "c/terms";
import { fileNameOf } from "c/download";
import { filesRead } from "${REPO}/cloudflare/app/seats/files-read.ts";
import { fileOf } from "${REPO}/screens/seats/file-kinds.ts";
import { paperOf } from "${REPO}/screens/seats/rosters.ts";
import { titleOf } from "${REPO}/screens/seats/files.ts";
export { downloadOfSeed } from "${REPO}/rulebook/differential/fileCamps.js";
export const filesOf = (download, terms, naming, activityNames) => {
  setDayNaming(naming);
  try {
    const t = buildTerms(terms);
    const read = filesRead(download, t);
    const out = {};
    for (const kind of ["rosters", "schedules", "report", "campers"]) {
      const made = fileOf(kind, read, activityNames);
      out[kind] = "refused" in made ? made.refused : { sheets: made.sheets, file: fileNameOf(titleOf(read, made.what)) };
    }
    out.paper = paperOf(read, titleOf(read, "rosters"));
    return structuredClone(out);
  } finally {
    setDayNaming(null);
  }
};
`;

/** Today's whole: its own board, which reads the choices itself. */
export const filesAsToday = (): Promise<FilesOf> =>
  todaysCode(old({})) as Promise<FilesOf>;
/** Today's files over today's board, given the core's reading of the choices (the page before its board was typed). */
export const filesBeforeTyped = (): Promise<FilesOf> =>
  todaysCode(old(CORES_CHOICES), CORES_CHOICES) as Promise<FilesOf>;
/** Today's files over the typed board, as the page had them before these were typed. */
export const filesOverTypedBoard = (): Promise<FilesOf> =>
  todaysCode(old(ON_THE_PAGE), ON_THE_PAGE) as Promise<FilesOf>;
/** The typed files. */
export const filesNow = (): Promise<FilesOf> =>
  todaysCode(now, ON_THE_PAGE) as Promise<FilesOf>;
