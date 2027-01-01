/**
 * Copy season (Apex SeasonCopier and the copiers it calls): a new season with everything set up in
 * another, every date as many days later as its first day is. No schedule comes along (WEEK-1.13).
 */
import { LINKS } from "../../../../screens/records/setup-links.ts";
import {
  LIST_KINDS,
  type ListKind,
  type RowChange,
  type SeasonSetup
} from "../../../../screens/records/setup.ts";
import { sayDay } from "../../../../screens/setup/day-words.ts";
import {
  nameTaken,
  seasonNameTaken
} from "../../../../screens/setup/season.ts";
import { addDays } from "../../../../screens/setup/weekdays.ts";
import type { Sent } from "../shared/calls.ts";
import type { CampInTab, KeptRow, NewSeason } from "../shared/camp.ts";
import { refusalFromServer, refuseTheRest } from "../shared/errors.ts";
import type { Row } from "../shared/fields.ts";
import { UNDO_ORDER } from "../import/import-kinds.ts";
import { keptImport, recordOf } from "../import/import-log.ts";
import { leftBy } from "../import/import-standing.ts";
import { Draft } from "../shared/setup-draft.ts";
import { newId, notFound, type Whole } from "../shared/setup-edit.ts";
import {
  copiedFromRow,
  fullSetup,
  LOCATION_TYPES,
  MORE,
  moreRow,
  typeRow,
  type FullSetup
} from "../shared/setup-rows.ts";
import { setupWordsOf, type Words } from "../shared/words.ts";

const DAY = 86_400_000;

/** A date as many days later as the new season's first day is, in days; refused until that is chosen. */
function shiftFrom(
  { season }: SeasonSetup,
  newStart: unknown,
  words: Words
): number {
  if (typeof newStart !== "string" || newStart === "") {
    throw refusalFromServer(
      `Choose a start date for the new ${words.sIn("Season")}.`
    );
  }
  return Math.round(
    (Date.parse(newStart) - Date.parse(season.startDate)) / DAY
  );
}

export async function previewCopy(camp: CampInTab, sent: Sent): Promise<Row> {
  refuseTheRest(sent, ["seasonId", "newStartDate"]);
  const setup = await camp.setup(sent["seasonId"]);
  const days = shiftFrom(
    setup,
    sent["newStartDate"],
    setupWordsOf(setup.campWords)
  );
  const { startDate, endDate } = setup.season;
  const newStart = addDays(startDate, days);
  return {
    startDate: newStart,
    endDate: addDays(endDate, days),
    oldWeekday: sayDay(setup, startDate),
    newWeekday: sayDay(setup, newStart),
    weekdaysChange: days % 7 !== 0,
    weeks: setup.weeks.map((week) => ({
      name: week.name,
      oldStartDate: week.startDate,
      oldEndDate: week.endDate,
      startDate: addDays(week.startDate, days),
      endDate: addDays(week.endDate, days)
    }))
  };
}

/** Items stay in their season, with their schedules and their days (ADR 0014 choice 2). */
const STAYS = new Set<ListKind>([
  "campWords",
  "specialDays",
  "specialEvents",
  "specialDates"
]);

/** Every row of the season that is copied again, each with an id of its own and pointing at the copies. */
function copyOf(
  source: SeasonSetup,
  camp: CampInTab,
  name: string,
  days: number
): NewSeason {
  const copies = new Map<unknown, string>();
  const copied = (id: string): string => {
    const copy = copies.get(id) ?? newId();
    copies.set(id, copy);
    return copy;
  };
  const season = copied(source.season.id);
  const moved = <T extends { startDate: string; endDate: string }>(
    row: T
  ): T => ({
    ...row,
    startDate: addDays(row.startDate, days),
    endDate: addDays(row.endDate, days)
  });
  const rows: RowChange[] = [
    {
      do: "add",
      kind: "seasons",
      row: { ...moved(source.season), id: season, name }
    }
  ];
  for (const kind of LIST_KINDS.filter((one) => !STAYS.has(one))) {
    const links = LINKS.filter(({ from }) => from === kind);
    for (const row of kind === "weeks"
      ? source.weeks.map(moved)
      : (source[kind] as readonly Whole[])) {
      const copy: Record<string, unknown> = { ...row, id: copied(row.id) };
      for (const { field } of links) {
        const to = copy[field];
        copy[field] = typeof to === "string" ? copied(to) : to;
      }
      const how = kind === "activities" ? "copy" : "add";
      rows.push({ do: how, kind, row: copy } as unknown as RowChange);
    }
  }
  // What the camp's store has no place for.
  const full = fullSetup(source, camp);
  const beside: KeptRow[] = [
    ...full.locationTypes.map((one) => {
      const id = copied(one.id);
      return typeRow(id, { ...one, id, season });
    }),
    ...full.linkedChoices.map((one) => {
      const id = copied(one.id);
      const row = {
        ...one,
        id,
        electiveSet: copied(one.electiveSet),
        offering: copied(one.offering),
        divisions: one.divisions.map(copied),
        periods: one.periods.map(({ weekday, timeBlock }) => ({
          weekday,
          timeBlock: copied(timeBlock)
        }))
      };
      return { kind: "linkedChoices" as const, id, row };
    }),
    ...[...full.locations, ...full.activities, ...full.staffMembers].map(
      ({ id: was, locationType, notes }) => {
        const id = copied(was);
        return moreRow(id, {
          id,
          locationType: locationType === null ? null : copied(locationType),
          notes
        });
      }
    )
  ];
  beside.push(copiedFromRow(season, source.season.id));
  return { season, rows, beside };
}

/** The copy as the setup screens will read it. */
function asSetup(
  { rows, beside = [] }: NewSeason,
  source: SeasonSetup
): FullSetup {
  const more = new Map(
    beside.flatMap(({ kind, id, row }) => (kind === MORE ? [[id, row]] : []))
  );
  const of = (list: string): object[] =>
    rows.flatMap((one) =>
      one.do !== "delete" && one.kind === list
        ? [{ ...("id" in one.row && more.get(one.row.id)), ...one.row }]
        : []
    );
  return {
    ...source,
    ...Object.fromEntries(LIST_KINDS.map((kind) => [kind, of(kind)])),
    season: of("seasons")[0],
    campWords: source.campWords,
    locationTypes: beside.flatMap(({ kind, row }) =>
      kind === LOCATION_TYPES && row !== null ? [row] : []
    ),
    linkedChoices: beside.flatMap(({ kind, row }) =>
      kind === "linkedChoices" && row !== null ? [row] : []
    ),
    goneHolders: new Set()
  } as unknown as FullSetup;
}

/**
 * A copy is the new season's import: all it made is kept, so Undo last import takes it away again
 * (SeasonCopier, INGEST-5.10).
 */
function asImport(
  camp: CampInTab,
  copy: NewSeason,
  source: SeasonSetup,
  words: Words
): KeptRow {
  const draft = new Draft(asSetup(copy, source));
  const made = UNDO_ORDER.flatMap((term) =>
    draft.rows(term).map(({ id, ...row }) => {
      // The store works out where one ends from where it starts and its length.
      const { lastTimeBlock, ...wrote } = row as Row;
      const isWorkedOut =
        term === "FixedActivity" || term === "RecurringActivity";
      return {
        term,
        id,
        wrote:
          isWorkedOut || lastTimeBlock === undefined
            ? wrote
            : { ...wrote, lastTimeBlock }
      };
    })
  );
  const season = words.sIn("Season");
  return keptImport(
    recordOf(
      camp,
      {
        season: copy.season,
        files: `the copy of "${source.season.name}"`,
        createdAt: new Date().toISOString(),
        made,
        changed: [],
        versions: [],
        left: leftBy(draft, made, new Set()),
        open: []
      },
      `This ${season} has too much in it to copy and still undo later, so nothing was copied. Add the new ${season} in Camp Setup and import its lists there instead.`
    )
  );
}

/** Makes the copy, and answers its id. */
export async function copySeason(camp: CampInTab, sent: Sent): Promise<string> {
  refuseTheRest(sent, ["seasonId", "newName", "newStartDate"]);
  const typed = sent["newName"];
  const name = typeof typed === "string" ? typed.trim() : "";
  let made = "";
  await camp.addSeason((seasons) => {
    const source = seasons.find(({ season }) => season.id === sent["seasonId"]);
    if (source === undefined) {
      throw notFound();
    }
    const words = setupWordsOf(source.campWords);
    const days = shiftFrom(source, sent["newStartDate"], words);
    if (name === "") {
      throw refusalFromServer(`Give the new ${words.sIn("Season")} a name.`);
    }
    if (
      nameTaken(
        name,
        seasons.map(({ season }) => season.name)
      )
    ) {
      throw refusalFromServer(seasonNameTaken(name, words));
    }
    const copy = copyOf(source, camp, name, days);
    made = copy.season;
    return {
      ...copy,
      beside: [...(copy.beside ?? []), asImport(camp, copy, source, words)]
    };
  });
  return made;
}
