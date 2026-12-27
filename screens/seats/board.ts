/**
 * The board of a run: each elective at each time with who is there, each camper with where they are,
 * how many are placed, and everything that needs a look (`counter.ts` says it in a list). It arranges
 * and says what it is given: which time is whose, how many may sit where, how a camper ranked what and
 * what became of a linked choice are the core's answers.
 */
import { listOf, type Section } from "./counter.ts";
import {
  bunkName,
  slotOf,
  type Camper,
  type ElectiveTime,
  type Offering,
  type Run,
  type Seat
} from "./reading.ts";
import {
  rankWords,
  timeLabel,
  timeWords,
  type Ranked,
  type SaysDay,
  type SeatWords
} from "./words.ts";

/** What was said of the run, by the core and in the words every place shares. */
export interface Told {
  /** False when the core gave no answer: how anyone ranked their seat isn't known. */
  readonly known: boolean;
  readonly rankAt: (
    camperId: string,
    timeKey: string,
    activityId: string
  ) => Ranked | null;
  readonly isUnreadable: (camperId: string) => boolean;
  /** Choices whose day and time block didn't match, each in words. */
  readonly unmatched: readonly {
    readonly camperId: string;
    readonly text: string;
  }[];
  /** Who asked for a linked choice that isn't for them. */
  readonly uncovered: readonly {
    readonly camperId: string;
    readonly linkedChoiceId: string;
  }[];
  /** Linked choices not given in full, each in words; `ids`: those it is about. */
  readonly linked: readonly LinkedProblem[];
  /** Who can't have theirs whole (ELECT-6.9). */
  readonly split: readonly Split[];
  /** The core couldn't say what became of the linked choices. */
  readonly unchecked: boolean;
  /** Locks that no longer apply. */
  readonly stray: readonly Seat[];
  /** "Choices couldn't be read" */
  readonly unread: string;
}
export interface LinkedProblem {
  readonly key: string;
  readonly ids: readonly string[];
  readonly name: string;
  readonly text: string;
}
export interface Split {
  readonly camperId: string;
  readonly linkedChoiceId: string;
  readonly name: string;
  readonly reason: "shared" | "absent" | "locked";
  /** The one kept as a set in its place, and the time they share. */
  readonly keptName?: string;
  readonly timeKey?: string;
}

export interface Column {
  readonly key: string;
  readonly time: ElectiveTime;
  /** "Tue 12:30", or "Tue 12:30 · Juniors" where others have a time of their own then. */
  readonly label: string;
  /** The same in full, to be read out. */
  readonly words: string;
  /** For groups in no division: their names, and the time to put them under. */
  readonly groups: string;
  readonly heading: string | null;
}
/** A seat at the time its camper takes. */
export interface Placed {
  readonly seat: Seat;
  readonly camper: Camper;
  readonly time: ElectiveTime;
  readonly offering: Offering | undefined;
  readonly ranked: Ranked | null;
}
/** What an elective that didn't run had, and needed. */
interface Dropped {
  readonly had: number;
  readonly needed: number;
}
/** One elective at one time. */
export interface Cell {
  readonly key: string;
  readonly column: Column;
  readonly offering: Offering;
  readonly offered: boolean;
  readonly roster: readonly Placed[];
  readonly count: number;
  /** How many may sit there; null for no limit. */
  readonly seats: number | null;
  readonly dropped: Dropped | null;
  readonly over: boolean;
  /** Kept, with fewer than it needs. */
  readonly below: boolean;
}
export interface OfferingRow {
  readonly key: string;
  readonly offering: Offering;
  readonly name: string;
  /** "12 seats", "at least 6" */
  readonly subs: readonly string[];
  readonly cells: readonly Cell[];
}
/** A camper on one day in one time block; `name`: the elective they are in. */
interface CamperCell {
  readonly key: string;
  readonly attends: boolean;
  readonly unplaced: boolean;
  readonly name: string;
  readonly words: string;
  readonly locked: boolean;
}
interface CamperRow {
  readonly key: string;
  readonly camper: Camper;
  readonly cells: readonly CamperCell[];
}
export interface CamperSection {
  readonly key: string;
  readonly name: string;
  readonly noBunk: boolean;
  readonly count: number;
  readonly rows: readonly CamperRow[];
}

export interface Problems {
  readonly unplaced: readonly {
    readonly camper: Camper;
    readonly column: Column;
  }[];
  readonly dropped: readonly (Dropped & At)[];
  readonly belowMinimum: readonly (At & {
    readonly count: number;
    readonly minimum: number | null;
  })[];
  readonly overSeats: readonly (At & {
    readonly count: number;
    readonly seats: number | null;
  })[];
  readonly stray: readonly { readonly camper: Camper; readonly seat: Seat }[];
  /** Their seats aren't chosen yet, so nobody was turned away (ELECT-4.1). */
  readonly noSeats: readonly Offering[];
  readonly noOfferings: readonly Column[];
  readonly linked: readonly LinkedProblem[];
  /** `text`: why, in words. */
  readonly split: readonly (Split & {
    readonly camper: Camper;
    readonly text: string;
  })[];
  readonly uncovered: readonly {
    readonly camper: Camper;
    readonly linkedChoiceId: string;
    readonly text: string;
  }[];
  readonly unreadable: readonly Camper[];
  readonly unmatched: Told["unmatched"];
}
interface At {
  readonly offering: Offering;
  readonly column: Column;
}

export interface Board {
  readonly columns: readonly Column[];
  /** By camper, a day and time block is one column, whichever division's time a camper takes. */
  readonly camperTimes: readonly {
    readonly key: string;
    readonly label: string;
  }[];
  readonly offeringRows: readonly OfferingRow[];
  readonly camperSections: readonly CamperSection[];
  /** Campers with a seat at each of their times, of those with any time. */
  readonly counter: { readonly placed: number; readonly total: number };
  /** By `seatKey`. */
  readonly seatAt: ReadonlyMap<string, Placed>;
  readonly problems: Problems;
  /** The counter's list. */
  readonly sections: readonly Section[];
  /** Whether anything in it needs a look. */
  readonly needsLook: boolean;
}

export const seatKey = (camperId: string, timeKey: string): string =>
  `${camperId}|${timeKey}`;
const cellKey = (timeKey: string, offeringId: string): string =>
  `${timeKey}|${offeringId}`;

/** The times across the board. One that shares its day and time block says whose it is. */
function columnsOf(run: Run, dayName: SaysDay): Column[] {
  const inSlot = Map.groupBy(run.times, ({ day, blockId }) =>
    slotOf(day, blockId)
  );
  const divisions = new Map(
    [...run.groups.values()].map((one) => [one.divisionId, one.divisionName])
  );
  return run.times.map((time) => {
    const isShared =
      (inSlot.get(slotOf(time.day, time.blockId)) ?? []).length > 1;
    const division = isShared ? (divisions.get(time.divisionId) ?? "") : "";
    const groups =
      isShared && division === ""
        ? time.groupIds
            .flatMap((id) => run.groups.get(id)?.name ?? [])
            .join(", ")
        : "";
    const who = division || groups;
    const label = timeLabel(time, dayName);
    const words = timeWords(time, dayName);
    return {
      key: time.key,
      time,
      label: who === "" ? label : `${label} · ${who}`,
      words: who === "" ? words : `${words}, ${who}`,
      groups,
      heading: groups === "" ? null : label
    };
  });
}

/**
 * Every seat at the time its camper takes. A lock that no longer applies seats nobody, and a seat in
 * something closed counts for nothing until Assign (ELECT-4.13).
 */
function placedIn(run: Run, { rankAt, stray }: Told): Placed[] {
  const isStray = new Set(stray.map(({ id }) => id));
  return run.view.seats.flatMap((seat) => {
    const camper = run.camperById.get(seat.camperId);
    const time = camper && run.timeOf(camper, seat.day, seat.blockId);
    if (
      !camper ||
      !time ||
      isStray.has(seat.id) ||
      run.closedOfferings.has(seat.offeringId)
    ) {
      return [];
    }
    const offering = run.offeringById.get(seat.offeringId);
    const ranked =
      offering === undefined
        ? null
        : rankAt(camper.id, time.key, offering.activityId);
    return [{ seat, camper, time, offering, ranked }];
  });
}

/** What didn't run when seats were last assigned, by time and activity. */
function droppedIn({ view }: Run): Map<string, Dropped> {
  const dropped = JSON.parse(view.dropped ?? "[]") as readonly {
    readonly t: string;
    readonly a: string;
    readonly h: number;
    readonly m: number;
  }[];
  return new Map(
    dropped.map(({ t, a, h, m }) => [cellKey(t, a), { had: h, needed: m }])
  );
}

const hasNoSeatsYet = ({ limit, noLimit }: Offering): boolean =>
  limit === null && !noLimit;

function subsOf(offering: Offering, words: SeatWords): string[] {
  const { limit, minimum } = offering;
  const seats =
    limit !== null
      ? `${String(limit)} ${limit === 1 ? words.sIn("Seats") : words.pIn("Seats")}`
      : hasNoSeatsYet(offering)
        ? `Choose ${words.pIn("Seats")}`
        : "No limit";
  return minimum === null ? [seats] : [seats, `at least ${String(minimum)}`];
}

function offeringRowsOf(
  run: Run,
  columns: readonly Column[],
  placed: readonly Placed[],
  words: SeatWords
): OfferingRow[] {
  const rosters = Map.groupBy(placed, ({ time, seat }) =>
    cellKey(time.key, seat.offeringId)
  );
  const dropped = droppedIn(run);
  const cellOf = (offering: Offering, column: Column): Cell => {
    const key = cellKey(column.key, offering.id);
    const roster = rosters.get(key) ?? [];
    const count = roster.length;
    const { limit: seats, minimum } = offering;
    const offered = column.time.offeringIds.includes(offering.id);
    const isRunning = offered && count > 0;
    return {
      key,
      column,
      offering,
      offered,
      roster,
      count,
      seats,
      dropped:
        offered && count === 0
          ? (dropped.get(cellKey(column.key, offering.activityId)) ?? null)
          : null,
      over: isRunning && seats !== null && count > seats,
      below: isRunning && minimum !== null && count < minimum
    };
  };
  // One only proposed isn't offered yet.
  return run.offerings
    .filter(({ proposed }) => !proposed)
    .map((offering) => ({
      key: offering.id,
      offering,
      name: offering.name,
      subs: subsOf(offering, words),
      cells: columns.map((column) => cellOf(offering, column))
    }));
}

/** By camper: a section for each group with campers, in setup's order, then those in none. */
function camperSectionsOf(
  run: Run,
  camperTimes: Board["camperTimes"],
  seatAt: Board["seatAt"],
  known: boolean,
  words: SeatWords
): CamperSection[] {
  const rowOf = (camper: Camper): CamperRow => {
    const times = new Map(
      run
        .timesOf(camper)
        .map((time) => [slotOf(time.day, time.blockId), time.key])
    );
    return {
      key: camper.id,
      camper,
      cells: camperTimes.map(({ key }) => {
        const time = times.get(key);
        const placed = seatAt.get(seatKey(camper.id, time ?? ""));
        return {
          key,
          attends: time !== undefined,
          unplaced: time !== undefined && placed === undefined,
          name: placed?.offering?.name ?? "",
          // Not known how they ranked it is never said as "Not chosen" (CORE-6.1).
          words: placed && known ? rankWords(placed.ranked) : "",
          locked: placed?.seat.locked ?? false
        };
      })
    };
  };
  const compare = (a: string, b: string): number =>
    a < b ? -1 : a > b ? 1 : 0;
  const campersIn = Map.groupBy(run.campers, ({ groupId }) => groupId);
  const sectionOf = (
    groupId: string | null,
    key: string,
    name: string
  ): CamperSection[] => {
    const campers = campersIn.get(groupId) ?? [];
    const rows = campers
      .toSorted(
        (a, b) =>
          compare(a.name.toLowerCase(), b.name.toLowerCase()) ||
          compare(a.id, b.id)
      )
      .map(rowOf);
    return rows.length === 0
      ? []
      : [{ key, name, noBunk: groupId === null, count: rows.length, rows }];
  };
  return [
    ...[...run.groups.values()].flatMap(({ id, name }) =>
      sectionOf(id, id, bunkName(run, name, id))
    ),
    ...sectionOf(null, "none", `No ${words.sIn("Group")}`)
  ];
}

/** Why a camper is given their linked choice one time block at a time. */
function splitWords(
  { name, reason, keptName, timeKey }: Split,
  columnByKey: ReadonlyMap<string, Column>,
  words: SeatWords
): string {
  const asked = `Asked for "${name}"`;
  switch (reason) {
    case "absent":
      return `${asked} but doesn't attend every ${words.sIn("TimeBlock")} it covers`;
    case "locked":
      return `${asked} but has a locked ${words.sIn("Seats")} in one of its ${words.pIn("TimeBlock")}`;
    case "shared": {
      const when =
        columnByKey.get(timeKey ?? "")?.label ?? words.aIn("TimeBlock");
      return `${asked}, which shares ${when} with "${keptName ?? ""}", kept as a set`;
    }
  }
}

/** Why a linked choice counts only as its activity for a camper it isn't for. */
function uncoveredWords(
  run: Run,
  { group }: Camper,
  linkedChoiceId: string
): string {
  const linked = run.view.linkedChoices.find(({ id }) => id === linkedChoiceId);
  const activity = run.offeringById.get(linked?.offeringId ?? "")?.name ?? "";
  return `"${linked?.name ?? ""}" doesn't cover ${group?.divisionName ?? "them"}, so it counts as ${activity}`;
}

export function boardOf(
  run: Run,
  told: Told,
  words: SeatWords,
  dayName: SaysDay
): Board {
  const columns = columnsOf(run, dayName);
  const columnByKey = new Map(columns.map((column) => [column.key, column]));
  const placed = placedIn(run, told);
  const seatAt = new Map(
    placed.map((one) => [seatKey(one.camper.id, one.time.key), one])
  );
  const offeringRows = offeringRowsOf(run, columns, placed, words);
  const camperTimes = [
    ...new Map(
      run.times.map((time) => [
        slotOf(time.day, time.blockId),
        timeLabel(time, dayName)
      ])
    )
  ].map(([key, label]) => ({ key, label }));
  const attending = run.campers
    .map((camper) => ({ camper, times: run.timesOf(camper) }))
    .filter(({ times }) => times.length > 0);
  const unplaced = attending.flatMap(({ camper, times }) =>
    times.flatMap(({ key }) => {
      const column = columnByKey.get(key);
      return column && !seatAt.has(seatKey(camper.id, key))
        ? [{ camper, column }]
        : [];
    })
  );
  const cells = offeringRows.flatMap((row) => row.cells);
  /** Each of these with its camper; none about a camper who isn't in the run. */
  const withCamper = <T extends { readonly camperId: string }>(
    rows: readonly T[]
  ): (T & { readonly camper: Camper })[] =>
    rows.flatMap((row) => {
      const camper = run.camperById.get(row.camperId);
      return camper ? [{ ...row, camper }] : [];
    });
  const problems: Problems = {
    unplaced,
    dropped: cells.flatMap(({ dropped, offering, column }) =>
      dropped ? [{ ...dropped, offering, column }] : []
    ),
    belowMinimum: cells
      .filter(({ below }) => below)
      .map(({ offering, column, count }) => ({
        offering,
        column,
        count,
        minimum: offering.minimum
      })),
    overSeats: cells.filter(({ over }) => over),
    stray: told.stray.flatMap((seat) => {
      const camper = run.camperById.get(seat.camperId);
      return camper ? [{ camper, seat }] : [];
    }),
    noSeats: offeringRows.map(({ offering }) => offering).filter(hasNoSeatsYet),
    noOfferings: columns.filter(({ time }) => time.offeringIds.length === 0),
    linked: told.linked,
    split: withCamper(told.split).map((one) => ({
      ...one,
      text: splitWords(one, columnByKey, words)
    })),
    uncovered: withCamper(told.uncovered).map((one) => ({
      ...one,
      text: uncoveredWords(run, one.camper, one.linkedChoiceId)
    })),
    unreadable: run.campers.filter(({ id }) => told.isUnreadable(id)),
    unmatched: told.unmatched
  };
  const sections = listOf(problems, words, {
    // How each seat was ranked, where that is known.
    ranked: told.known ? [...seatAt.values()].map((one) => one.ranked) : [],
    noGroup: run.campers.filter(({ groupId }) => groupId === null).length,
    notOnSchedule: run.campers.length - attending.length,
    unchecked: told.unchecked,
    unread: told.unread
  });
  return {
    columns,
    camperTimes,
    offeringRows,
    camperSections: camperSectionsOf(
      run,
      camperTimes,
      seatAt,
      told.known,
      words
    ),
    counter: {
      placed:
        attending.length - new Set(unplaced.map(({ camper }) => camper)).size,
      total: attending.length
    },
    seatAt,
    problems,
    sections,
    needsLook: sections.some(({ key }) => key !== "ranks")
  };
}
