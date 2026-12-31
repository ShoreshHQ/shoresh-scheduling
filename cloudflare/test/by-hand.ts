/**
 * A made-up week to change by hand, small enough to read, and a stand-in for the records that keep
 * it. The stand-in's saves are answered by the real records code (saved-as-real.ts), and a test can hold its replies back, lose them, or change the week as someone else.
 */
import type { Answer, Failure, Saving } from "../../screens/records/failure.ts";
import type {
  CampRecords,
  CampWeek,
  Change,
  Day,
  Item,
  OpenedWeek,
  Saved
} from "../../screens/records/records.ts";
import {
  markOf,
  marksIn,
  marksKept,
  saysByHand,
  saysLocked
} from "../../screens/records/slots.ts";
import type { CampUnderTest } from "../../screens/records/test/cases.ts";
import { benchCamp } from "../local/made-up.ts";
import { generated } from "./engine.ts";
import { weekOf } from "./place.ts";
import { savedAsReal } from "./saved-as-real.ts";

export const MONDAY = "2026-07-06";
export const TUESDAY = "2026-07-07";

/** As long as Salesforce makes an id: today's screens tell an elective set by that. */
export const CHUGIM = "chugim000000001";

const ITEMS: Readonly<Record<string, Item>> = {
  Swim: { kind: "A", id: "swim", name: "Swim" },
  Art: { kind: "A", id: "art", name: "Art" },
  Hike: { kind: "A", id: "hike", name: "Hike" },
  Archery: { kind: "A", id: "archery", name: "Archery" },
  Chugim: { kind: "E", id: CHUGIM, name: "Chugim" },
  Lunch: { kind: "F", id: "lunch", name: "Lunch" },
  Flag: { kind: "R", id: "flag", name: "Flag" },
  "Color War": { kind: "S", id: null, name: "Color War" }
};

const heldIn = (cell: string): string => cell.replace(/[*+]+$/, "");

/** A day from its rows as a person reads them: "Swim, , Lunch, Hike, ^"; a `*` after one locks it, a `+` says it was changed by hand. */
export function dayOf(day: Day, rows: readonly string[]): Day {
  const cells = rows.map((row) => row.split(",").map((cell) => cell.trim()));
  const names = [
    ...new Set(
      cells
        .flat()
        .map(heldIn)
        .filter((name) => name !== "" && name !== "^")
    )
  ];
  const locks = cells.map((row) =>
    row.map((cell) => markOf(cell.includes("*"), cell.includes("+")))
  );
  return {
    ...day,
    items: names.map((name) => {
      const item = ITEMS[name];
      if (item === undefined) {
        throw new Error(`the made-up camp has no ${name}`);
      }
      return item;
    }),
    rows: cells.map((row) =>
      row
        .map(heldIn)
        .map((name) =>
          name === "" || name === "^" ? name : String(names.indexOf(name) + 1)
        )
        .join(",")
    ),
    locks: marksKept(locks)
  };
}

/** The same the other way: each group's day as `dayOf` takes it. */
export function rowsOf(day: Day | undefined): string[] {
  return (day?.rows ?? []).map((row, g) => {
    const marks = day === undefined ? [] : marksIn(day, g);
    return row
      .split(",")
      .map((cell, b) => {
        const held = cell === "^" ? cell : day?.items[Number(cell) - 1]?.name;
        const mark = marks[b] ?? "";
        return `${held ?? ""}${saysLocked(mark) ? "*" : ""}${saysByHand(mark) ? "+" : ""}`;
      })
      .join(", ");
  });
}

const FULL_MONDAY = [
  "Swim, , Lunch, Hike, ^",
  "Art, , Lunch, , ",
  "Chugim, , Lunch, , ",
  "Chugim, , Lunch, , "
];

/** Four bunks, three days, five periods. Monday is given, Tuesday starts with a noted Color War. */
export function handCamp(monday: readonly string[] = FULL_MONDAY): CampWeek {
  const camp = benchCamp("small");
  const [like] = camp.activities;
  const [mon, tue, wed] = camp.schedule.days;
  if (!like || !mon || !tue || !wed) {
    throw new Error("the made-up camp has activities and three days");
  }
  const groupName = (id: string): string =>
    `Bunk ${String(Number(id.slice(1)) + 1)}`;
  const groups = mon.groups.map(({ id }) => ({ id, name: groupName(id) }));
  const activity = (
    id: string,
    name: string,
    length: number
  ): CampWeek["activities"][number] => ({
    ...like,
    id,
    name,
    length,
    location: null,
    sortOrder: null
  });
  return {
    ...camp,
    groups: camp.groups.map((one) => ({ ...one, name: groupName(one.id) })),
    activities: [
      activity("swim", "Swim", 1),
      activity("art", "Art", 1),
      activity("hike", "Hike", 2),
      activity("archery", "Archery", 1)
    ],
    // Archery is for the first bunk alone.
    eligibilities: [
      { id: "e", activity: "archery", division: null, group: "g00" }
    ],
    offTimes: [],
    leaders: [],
    fixedActivities: [
      { id: "lunch", name: "Lunch", location: null, sortOrder: null }
    ],
    recurringActivities: [
      { id: "flag", name: "Flag", location: null, sortOrder: null }
    ],
    electiveSets: [{ id: CHUGIM, name: "Chugim" }],
    offerings: ["swim", "art"].map((id) => ({
      id: `o-${id}`,
      electiveSet: CHUGIM,
      activity: id,
      proposed: false,
      noSeatLimit: true,
      seats: null
    })),
    schedule: {
      option: 1,
      notes: { v: 1, open: [], blank: [], floor: null, cut: 0 },
      days: [
        dayOf({ ...mon, groups }, monday),
        dayOf({ ...tue, groups }, [
          "Color War, , , , ",
          ", , , , ",
          ", , , , ",
          ", , , , "
        ]),
        { ...wed, groups }
      ]
    }
  };
}

export const NO_ANSWER: { readonly failure: Failure } = {
  failure: { kind: "noAnswer" }
};

export class HandRecords implements CampRecords {
  week: CampWeek;
  readonly sent: Change[] = [];
  /**
   * Given instead of saving, once each, in order. These two save all the same: "reply lost" gives no
   * answer, "unshown" one the page can't read.
   */
  readonly next: (
    { readonly failure: Failure } | "reply lost" | "unshown" | null
  )[] = [];
  unreadable = false;
  #setup = 1;
  #revision = 1;
  #held: (() => void)[] | null = null;
  readonly #saved = savedAsReal({
    week: () => this.week,
    setup: () => this.#setup,
    revision: () => this.#revision,
    keep: (week) => {
      this.week = week;
      this.#revision += 1;
    }
  });

  constructor(week: CampWeek = handCamp()) {
    this.week = week;
  }

  get seen(): string {
    return `${String(this.#setup)}.${String(this.#revision)}`;
  }

  /** From now each save waits for `letGo`. */
  hold(): void {
    this.#held ??= [];
  }

  /** Lets the oldest save held through, or all of them and those to come. */
  letGo(all = false): void {
    const held = this.#held ?? [];
    const now = held.splice(0, all ? held.length : 1);
    if (all) {
      this.#held = null;
    }
    now.forEach((go) => {
      go();
    });
  }

  /** Someone else saves the week with these days changed. */
  byAnother(changed: (days: readonly Day[]) => readonly Day[]): void {
    const { schedule } = this.week;
    this.week = {
      ...this.week,
      schedule: { ...schedule, days: [...changed(schedule.days)] }
    };
    this.#revision += 1;
  }

  changeSetup(change: Partial<CampWeek>): void {
    this.week = { ...this.week, ...change };
    this.#setup += 1;
  }

  read(): Promise<Answer<OpenedWeek>> {
    return Promise.resolve(
      this.unreadable
        ? NO_ANSWER
        : { answer: { ...structuredClone(this.week), seen: this.seen } }
    );
  }

  async save(sent: Change): Promise<Saving<Saved>> {
    this.sent.push(sent);
    if (this.#held !== null) {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      this.#held.push(() => {
        resolve(undefined);
      });
      await promise;
    }
    const wrong = this.next.shift() ?? null;
    if (wrong !== null && typeof wrong !== "string") {
      return wrong;
    }
    const reply = await this.#saved(structuredClone(sent));
    if (wrong === null) {
      return reply;
    }
    if (wrong === "reply lost") {
      return NO_ANSWER;
    }
    // A reply the page can't read is only ever a done save's: a refusal is said as it is.
    return "failure" in reply ? reply : { unshown: true };
  }
}

/** The stand-in as the shared cases take a camp. It hears nothing of locks but what is saved. */
export function standInUnderTest(records: HandRecords): CampUnderTest {
  const lost: CampRecords = {
    read: () => records.read(),
    save: (change) => {
      records.next.push("reply lost");
      return records.save(change);
    }
  };
  return {
    week: weekOf(records.week),
    records,
    repliesLost: lost,
    unreachable: {
      read: () => Promise.resolve(NO_ANSWER),
      save: () => Promise.resolve(NO_ANSWER)
    },
    built: generated,
    mark: (d, group, marks) => {
      records.byAnother((days) =>
        days.map((day, at) =>
          at === d
            ? {
                ...day,
                locks: marksKept(
                  day.groups.map((_, g) =>
                    day.blocks.map((_b, b) =>
                      g === group ? (marks[b] ?? "") : ""
                    )
                  )
                )
              }
            : day
        )
      );
      return Promise.resolve();
    },
    setLunch: () => {
      records.byAnother((days) =>
        days.map((day, d) =>
          d === 0
            ? {
                ...day,
                items: [{ kind: "F", id: "lunch", name: "Lunch" }],
                rows: day.groups.map((_, g) =>
                  day.blocks
                    .map((_block, b) => (g === 0 && b === 1 ? "1" : ""))
                    .join(",")
                )
              }
            : day
        )
      );
      return Promise.resolve();
    },
    changeSetup: () => {
      records.changeSetup({
        activities: records.week.activities.map((one) => ({
          ...one,
          name: `${one.name} <b>&amp;"`
        }))
      });
      return Promise.resolve();
    }
  };
}
