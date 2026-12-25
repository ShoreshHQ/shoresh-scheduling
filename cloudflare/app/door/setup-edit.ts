/** Changes to setup as its store takes them, made from what a screen sends (setup-saves.ts and the rest). */
import {
  MOST_NOTES,
  rowKinds,
  type Kind,
  type RowChange,
  type SeasonSetup
} from "../../../screens/records/setup.ts";
import { named, TOO_LONG } from "../../../screens/setup/names.ts";
import { MONDAY_TO_FRIDAY } from "../../../screens/setup/weekdays.ts";
import {
  notFound,
  type About,
  type CampInTab,
  type KeptRow,
  type KeptWeek,
  type Picked,
  type SetupEdit
} from "./camp.ts";
import { refusalFromServer, type FromServer } from "./errors.ts";
import { listOf, TERMS, type Row, type Term } from "./fields.ts";
import {
  fullSetup,
  knownToCamp,
  goneHolderRow,
  moreRow,
  typeRow,
  type FullSetup,
  type LocationType,
  type More
} from "./setup-rows.ts";
import { setupWordsOf, type Words } from "./words.ts";

/** A row of setup with all that is known of it. */
export type Whole = Row & { readonly id: string };

export const newId = (): string => crypto.randomUUID();

export { notFound };
export const cantSave = (): FromServer =>
  refusalFromServer("These screens can't save that.");

/** Every id sent once, and none that is blank. */
export const idsIn = (sent: unknown): string[] => [
  ...new Set(
    (Array.isArray(sent) ? (sent as unknown[]) : []).filter(
      (id): id is string => typeof id === "string" && id !== ""
    )
  )
];

export const rowsOf = (now: FullSetup, term: Term): readonly Whole[] => {
  const list = listOf(term);
  return list === "seasons" ? [now.season] : now[list as "groups"];
};

/** The row with this id, whatever kind it is: an id says so to Salesforce, and is only itself here. */
export function found(
  now: FullSetup,
  id: unknown
): { readonly term: Term; readonly row: Whole } | null {
  for (const term of TERMS) {
    const row = rowsOf(now, term).find((one) => one.id === id);
    if (row !== undefined) {
      return { term, row };
    }
  }
  return null;
}

/** What a new row has before a screen says anything of it, as Salesforce starts one. */
const NEW: Readonly<Record<string, Row>> = {
  Week: { name: "", startDate: "", endDate: "", sortOrder: null },
  Program: { name: "", days: MONDAY_TO_FRIDAY, sortOrder: null },
  Division: { name: "", program: "", noDivision: false, sortOrder: null },
  Group: { name: "", division: "", availability: "AllDay", sortOrder: null },
  TimeBlock: {
    name: "",
    program: "",
    startTime: "",
    endTime: "",
    partOfDay: null,
    sortOrder: null
  },
  LocationType: { name: "", season: "", sortOrder: null },
  Location: {
    name: "",
    locationType: null,
    groupsThatFit: 1,
    area: null,
    notes: null,
    sortOrder: null
  },
  StaffMember: { name: "", notes: null, sortOrder: null },
  Activity: {
    name: "",
    location: null,
    length: 1,
    timesPerWeekMin: 1,
    timesPerWeekMax: 1,
    noWeeklyMax: false,
    groupsAtOnce: 1,
    noGroupLimit: false,
    sameDivisionOnly: false,
    priority: "Low",
    earlyWeekCount: null,
    earlyWeekByDay: null,
    outdoor: false,
    rainPlan: null,
    notes: null,
    sortOrder: null
  },
  FixedActivity: {
    name: "",
    program: "",
    timeBlock: null,
    lastTimeBlock: null,
    length: 1,
    earlyDay: null,
    earlyBlocks: null,
    location: null,
    sortOrder: null
  },
  RecurringActivity: {
    name: "",
    program: "",
    timeBlock: null,
    lastTimeBlock: null,
    length: 1,
    days: [],
    location: null,
    sortOrder: null
  },
  ElectiveSet: { name: "", timeBlock: null, lastTimeBlock: null, days: [] },
  Offering: {
    electiveSet: "",
    activity: "",
    seats: null,
    noSeatLimit: false,
    minimumToRun: null,
    proposed: false
  },
  SpecialDay: { name: "", notes: null, plan: null, sortOrder: null },
  SpecialEvent: {
    name: "",
    location: null,
    notes: null,
    plan: null,
    sortOrder: null
  }
};
export function blankRow(term: Term): Whole {
  const row = NEW[term];
  if (row === undefined) {
    throw cantSave();
  }
  return { ...row, id: newId() };
}

/** Every row one call changes: the store's, and the setup family's own beside them. */
export class Edit implements SetupEdit {
  readonly rows: RowChange[] = [];
  readonly beside: KeptRow[] = [];
  readonly picked: Picked[] = [];

  /** Adds the row, or changes the one with its id; the others: as an Undo does (setup.ts). */
  put(
    how: "add" | "change" | "putBack" | "bringBack",
    term: Term,
    row: Whole
  ): void {
    if (term === "LocationType") {
      const { id, season, name, sortOrder } = row as unknown as LocationType;
      this.beside.push(typeRow(id, { id, season, name, sortOrder }));
      return;
    }
    if (term === "LinkedChoice") {
      this.beside.push({ kind: "linkedChoices", id: row.id, row });
      return;
    }
    const kind = listOf(term) as Kind;
    const { fields } = rowKinds[kind];
    this.rows.push({
      do: how,
      kind,
      row: Object.fromEntries(
        Object.entries(row).filter(([field]) => fields.includes(field))
      )
    } as unknown as RowChange);
    // The store has no place for these notes; a special day's and an event's it keeps itself.
    if ("notes" in row && !fields.includes("notes")) {
      const { id, notes } = row as unknown as More;
      if (notes !== null && notes.length > MOST_NOTES) {
        throw refusalFromServer(named(String(row["name"]), TOO_LONG));
      }
      const locationType = (row["locationType"] ?? null) as string | null;
      this.beside.push(moreRow(id, { id, locationType, notes }));
    }
  }

  /** A field a person picked, even to the value it had: what was guessed about it is forgotten. */
  pick(id: string, field: string): void {
    this.picked.push({ id, field });
  }

  /** Remembers a holder the store takes away, so that an undo can name it. */
  letGo(holder: string): void {
    this.beside.push(goneHolderRow(holder));
  }

  delete(term: Term, id: string): void {
    if (term === "LocationType") {
      this.beside.push(typeRow(id, null));
      return;
    }
    if (term === "LinkedChoice") {
      this.beside.push({ kind: "linkedChoices", id, row: null });
      return;
    }
    this.rows.push({ do: "delete", kind: listOf(term) as Kind, id });
    if (term === "Location" || term === "Activity" || term === "StaffMember") {
      this.beside.push(moreRow(id, null));
    }
  }

  /**
   * Makes the rows of one kind that belong to something be `wanted`, each as `said` tells them apart.
   * One that is already there stays as it is, so nothing says it changed.
   */
  replace(term: Term, there: readonly Whole[], wanted: readonly Row[]): void {
    const said = (row: Row): string =>
      JSON.stringify(
        Object.entries(row)
          .filter(([field]) => field !== "id")
          .sort(([a], [b]) => (a < b ? -1 : 1))
      );
    const left = new Set(wanted.map(said));
    for (const row of there) {
      if (!left.delete(said(row))) {
        this.delete(term, row.id);
      }
    }
    for (const row of wanted) {
      if (left.delete(said(row))) {
        this.put("add", term, { ...row, id: newId() });
      }
    }
  }
}

/** Setup as it is when a change's turn comes, and what to say of it. */
export interface Now {
  readonly now: FullSetup;
  /** Every week that is built or changed by hand. */
  readonly built: readonly KeptWeek[];
  readonly words: Words;
  readonly edit: Edit;
}

/**
 * One change to a season's setup, made whole in its turn. `plan` puts what it changes in `edit`; what it throws is
 * told to the person, and nothing is saved. What it answers comes back with what the weeks did.
 */
export async function changing<T>(
  camp: CampInTab,
  about: About,
  plan: (now: Now) => T | Promise<T>
): Promise<{
  readonly answer: T;
  readonly weeksFollowed: Awaited<ReturnType<CampInTab["changeSetup"]>>;
}> {
  let made: { readonly answer: T } | undefined;
  const weeksFollowed = await camp.changeSetup(
    async (setup: SeasonSetup, built) => {
      const edit = new Edit();
      const now = fullSetup(setup, camp);
      made = {
        answer: await plan({
          now,
          built,
          words: setupWordsOf(setup.campWords),
          edit
        })
      };
      return edit;
    },
    { ...about, of: knownToCamp(camp, about.of) }
  );
  if (made === undefined) {
    throw new Error("the change was never planned");
  }
  return { answer: made.answer, weeksFollowed };
}

/** The divisions and groups named, as a row that points at one or the other; `only` refuses any else. */
export function whoIn(
  now: FullSetup,
  ids: readonly string[],
  only: () => FromServer
): { readonly division: string | null; readonly group: string | null }[] {
  return ids.map((id) => {
    if (now.divisions.some((one) => one.id === id)) {
      return { division: id, group: null };
    }
    if (now.groups.some((one) => one.id === id)) {
      return { division: null, group: id };
    }
    throw found(now, id) === null ? notFound() : only();
  });
}

const whoOf = (
  rows: readonly {
    readonly division: string | null;
    readonly group: string | null;
  }[]
): string[] => rows.flatMap(({ division, group }) => division ?? group ?? []);
/** Who can do an activity, or who a recurring activity or an elective set is for, by id. */
export const whoNow = (
  now: FullSetup,
  { term, row }: { readonly term: Term; readonly row: Whole }
): string[] =>
  term === "Activity"
    ? whoOf(now.eligibilities.filter(({ activity }) => activity === row.id))
    : whoOf(whoRowsOf(now, row.id));
export const whoRowsOf = (now: FullSetup, id: string): FullSetup["whoRows"] =>
  now.whoRows.filter(
    ({ recurringActivity, electiveSet }) =>
      recurringActivity === id || electiveSet === id
  );

export const sameIds = (
  one: readonly string[],
  other: readonly string[]
): boolean => {
  const all = new Set(one);
  return other.every((id) => all.has(id)) && all.size === new Set(other).size;
};
