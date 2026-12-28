/**
 * Rosters: one page per offering that runs this week (decision 53.4, rosters-a), its whole week. Its name,
 * and for each elective time it is offered, "12 of 12" and who is there, sorted by bunk with the bunk beside
 * each name. A time it was dropped at says so, with nobody under it. The same pages are the Rosters file,
 * a sheet each, and what is printed, a page each.
 */
import {
  guarded,
  type FileSays,
  type FilesRead,
  type KeptSeat,
  type Sheet
} from "./files.ts";

export interface RosterPerson {
  readonly key: string;
  readonly name: string;
  readonly bunk: string;
}
export interface RosterColumn {
  readonly key: string;
  readonly label: string;
  /** "12 of 12", or "Dropped, had 2 of 4". */
  readonly count: string;
  readonly people: readonly RosterPerson[];
}
export interface RosterPage {
  readonly key: string;
  readonly title: string;
  readonly columns: readonly RosterColumn[];
}

export function rosterPages(read: FilesRead): readonly RosterPage[] {
  return read.board.offeringRows.flatMap((row) => {
    const columns = row.cells
      .filter(({ offered }) => offered)
      .map((cell) => ({
        key: cell.key,
        label: cell.column.label,
        count:
          cell.dropped === null
            ? cell.seats === null
              ? String(cell.count)
              : `${String(cell.count)} of ${String(cell.seats)}`
            : `Dropped, had ${String(cell.dropped.had)} of ${String(cell.dropped.needed)}`,
        people: cell.roster
          .toSorted((a, b) => read.byBunkThenName(a.camper, b.camper))
          .map(({ seat, camper }) => ({
            key: seat.id,
            name: camper.name,
            bunk: read.bunkOf(camper, seat)
          }))
      }));
    if (columns.length === 0) {
      return [];
    }
    const named = row.cells
      .flatMap(({ roster }) => roster)
      .find(({ seat }) => Boolean((seat as KeptSeat).activityName));
    return [
      {
        key: row.offering.id,
        title:
          (named?.seat as KeptSeat | undefined)?.activityName ??
          row.offering.name,
        columns
      }
    ];
  });
}

/** Excel's sheet names are 31 characters and unique, capitals aside. */
function uniqueName(
  title: string,
  used: Set<string>,
  { sheetName }: FileSays
): string {
  // Told apart once Excel's refused characters are gone: "Arts/Crafts" and "Arts Crafts" are one name to it.
  const base = sheetName(sheetName(title).slice(0, 28));
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n += 1) {
    name = `${base} ${String(n)}`;
  }
  used.add(name.toLowerCase());
  return name;
}

/** A sheet an offering, laid out as its printed page. */
export function rosterSheets(read: FilesRead): readonly Sheet[] {
  const used = new Set<string>();
  return rosterPages(read).map((page) => {
    const longest = Math.max(0, ...page.columns.map((c) => c.people.length));
    return {
      name: uniqueName(page.title, used, read.says),
      rows: guarded(
        [
          [page.title],
          [read.header],
          [],
          page.columns.flatMap(({ label, count }) => [label, count]),
          ...Array.from({ length: longest }, (_, i) =>
            page.columns.flatMap(({ people }) => {
              const person = people[i];
              return person ? [person.name, person.bunk] : ["", ""];
            })
          )
        ],
        read.says
      ),
      widths: page.columns.flatMap(() => [24, 14])
    };
  });
}

/** What goes on paper: a page an offering, each with where it stands in the whole. */
export interface Paper {
  readonly header: string;
  readonly file: string;
  readonly pages: readonly (RosterPage & { readonly foot: string })[];
}
export const paperOf = (read: FilesRead, file: string): Paper => {
  const pages = rosterPages(read);
  return {
    header: read.header,
    file,
    pages: pages.map((page, i) => ({
      ...page,
      foot: `${file} · page ${String(i + 1)} of ${String(pages.length)}`
    }))
  };
};
