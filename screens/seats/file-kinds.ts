/** The four files, which a run's menu offers once it is final, and the one a press makes. */
import { campersSheets, leftOut } from "./campers-file.ts";
import { camperScheduleSheets } from "./camper-schedules.ts";
import type { FileWords, FilesRead, Sheet } from "./files.ts";
import { fullReportSheets } from "./full-report.ts";
import { rosterSheets } from "./rosters.ts";

export const FILE_KINDS = [
  "rosters",
  "schedules",
  "report",
  "campers"
] as const;
export type FileKind = (typeof FILE_KINDS)[number];

/** The Download menu's rows. */
export interface MenuRow {
  readonly value: FileKind;
  readonly label: string;
  readonly aside: string;
  readonly dataId: string;
  /** As it is read out. */
  readonly name: string;
}
export function menuOf(words: FileWords): readonly MenuRow[] {
  return (
    [
      ["rosters", "Rosters", ""],
      ["schedules", `${words.s("Camper")} Schedules`, ""],
      ["report", "Full Report", ""],
      ["campers", words.p("Camper"), "to edit and import again"]
    ] as const
  ).map(([value, label, aside]) => ({
    value,
    label,
    aside,
    dataId: `download-${value}`,
    name: aside ? `${label}, ${aside}` : label
  }));
}

/** A file made, or why it can't be. */
export type Made =
  | {
      readonly sheets: readonly Sheet[];
      /** What it is, in its name. */
      readonly what: string;
      /** Said after it, when there is something to know about it. */
      readonly note?: string;
    }
  | { readonly refused: string };

/** The file of a kind. `activityNames`: the season's activities by id, for choices of those the set doesn't offer. */
export function fileOf(
  kind: FileKind,
  read: FilesRead,
  activityNames: ReadonlyMap<string, string>
): Made {
  switch (kind) {
    case "rosters":
      return { sheets: rosterSheets(read), what: "rosters" };
    case "schedules":
      return {
        sheets: camperScheduleSheets(read),
        what: "camper schedules"
      };
    case "report":
      return { sheets: fullReportSheets(read), what: "full report" };
    case "campers": {
      const sheets = campersSheets(read, activityNames);
      return "refused" in sheets
        ? sheets
        : { sheets, what: read.words.pIn("Camper"), note: leftOut(read) };
    }
  }
}
