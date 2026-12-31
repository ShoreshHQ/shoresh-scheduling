/**
 * Campers, to edit and import again: the run's campers and their choices, one row per choice, laid out as
 * Bring in choices reads a sheet (desktop exportCamperWorkbook.js): Camper number, Camper name, Division,
 * Bunk, Day, Period, Rank, Activity. A choice for the whole week leaves Day and Period blank; one in no
 * order leaves Rank blank, so it comes back unordered, never as a rank. Edited and brought back (into a
 * new version of the run, since a final run doesn't change), no camper is added twice and none removed:
 * campers are found by number, else by name. A camper with no choices is left out, since bringing in
 * writes nothing for a row with none. The parent's comment is not here.
 */
import {
  compareText,
  guarded,
  lower,
  type Cell,
  type FileTerm,
  type FilesRead,
  type SavedChoice,
  type Sheet
} from "./files.ts";

/** A heading Bring in choices reads as `use`: the camp's word if it does, else `plain`. */
const headingFor = (
  read: FilesRead,
  word: string,
  use: string,
  plain: string
): string => (read.says.headingUse(word) === use ? word : plain);
const termHeading = (
  read: FilesRead,
  term: FileTerm,
  use: string,
  plain: string
): string => headingFor(read, read.words.sFirst(term), use, plain);

/**
 * `activityNames`: the season's activities by id, for choices of activities the set doesn't offer. Never a
 * file of campers and none of their choices, as if they had made none (CORE-6.1): refused, in words.
 */
export function campersRows(
  read: FilesRead,
  activityNames: ReadonlyMap<string, string>
): readonly (readonly Cell[])[] | { readonly refused: string } {
  const { board, run, view } = read;
  const { chosen } = board;
  if (!chosen.known) {
    return { refused: `${read.says.unread}.` };
  }
  const linkedNames = new Map(view.linkedChoices.map((l) => [l.id, l.name]));
  const numbers = new Map(view.campers.map((c) => [c.id, c.camperNumber]));
  const nameOf = (choice: SavedChoice): string => {
    // A linked choice by its name on the sheet, which is how it is read back (slice E8).
    const linked = choice.l ? linkedNames.get(choice.l) : undefined;
    if (linked !== undefined) {
      return linked;
    }
    const offering = run.offeringByActivity.get(choice.a ?? "");
    return (
      offering?.name ??
      [activityNames.get(choice.a ?? ""), choice.n].find(Boolean) ??
      ""
    );
  };
  return [
    [
      headingFor(
        read,
        `${read.words.sFirst("Camper")} number`,
        "number",
        "Camper number"
      ),
      headingFor(
        read,
        `${read.words.sFirst("Camper")} name`,
        "name",
        "Camper name"
      ),
      termHeading(read, "Division", "division", "Division"),
      termHeading(read, "Group", "bunk", "Bunk"),
      "Day",
      termHeading(read, "TimeBlock", "periodValue", "Period"),
      "Rank",
      termHeading(read, "Activity", "choiceValue", "Activity")
    ],
    ...run.campers
      .toSorted(
        (a, b) => compareText(lower(a), lower(b)) || compareText(a.id, b.id)
      )
      .flatMap((camper) =>
        chosen
          .of(camper.id)
          .choices.map(({ choice }): Cell[] => [
            numbers.get(camper.id) ?? "",
            camper.name,
            camper.group?.divisionName ?? "",
            camper.group?.name ?? "",
            choice.d ?? "",
            choice.p ?? "",
            choice.k === "unordered" ||
            choice.r === undefined ||
            choice.r === null
              ? ""
              : Number(choice.r),
            nameOf(choice)
          ])
      )
  ];
}

/**
 * What the message after the download says of who is left out: a camper whose choices can't be read has no row
 * (there is nothing to write), and the Full Report names them (ELECT-2.10). Empty when there is no one.
 */
export function leftOut(read: FilesRead): string {
  const { chosen } = read.board;
  const count = read.run.campers.filter(
    ({ id }) => chosen.of(id).outcome === "unreadable"
  ).length;
  return count === 0
    ? ""
    : `${read.says.unread} for ${String(count)} ${count === 1 ? read.words.sIn("Camper") : read.words.pIn("Camper")}; the Full Report names them.`;
}

export function campersSheets(
  read: FilesRead,
  activityNames: ReadonlyMap<string, string>
): readonly Sheet[] | { readonly refused: string } {
  const rows = campersRows(read, activityNames);
  return "refused" in rows
    ? rows
    : [
        {
          name: read.words.pFirst("Camper"),
          rows: guarded(rows, read.says),
          widths: [14, 24, 14, 12, 12, 10, 6, 22]
        }
      ];
}
