/**
 * The setup a file of last year's schedules proposes (Apex ImportPlan, ImportPlanCheck), read from what
 * the screen sends: lists of plain values, each new row pointing at another by key and one that is
 * there by id. Only what a setup screen would accept is read (INGEST-1.12); anything else refuses the
 * whole import before a row is looked at.
 */
import { WEEKDAYS, type Weekday } from "../../../../screens/setup/weekdays.ts";
import { refusalFromServer } from "../shared/errors.ts";
import type { Row } from "../shared/fields.ts";
import {
  parsed,
  planOf,
  rowsIn,
  textIn,
  textsIn,
  unreadable,
  type ImportPlan
} from "./import-plan.ts";

/** One row to add (no id) or change (its id), its values read as what each is. */
export class Item {
  readonly #sent: Row;
  readonly id: string | null;
  readonly key: string | null;

  constructor(sent: Row) {
    this.#sent = sent;
    this.id = textIn(sent["id"]);
    this.key = textIn(sent["key"]);
  }

  has(name: string): boolean {
    return (this.#sent[name] ?? null) !== null;
  }
  isTicked(name: string): boolean {
    return this.#sent[name] === true;
  }
  text(name: string): string | null {
    return textIn(this.#sent[name]);
  }
  /** What a new one is called, as Salesforce keeps it: no spaces at its ends, cut first to its `most`. */
  name(most = Infinity): string {
    return (this.text("name") ?? "").slice(0, most).toWellFormed().trim();
  }
  texts(name: string): readonly string[] {
    return textsIn(this.#sent[name]);
  }
  rows(name: string): readonly Row[] {
    return rowsIn(this.#sent[name]);
  }
  /** What it holds, whatever that is: only for what is checked where it is used. */
  value(name: string): unknown {
    return this.#sent[name] ?? null;
  }
  /** A whole number its field can hold. */
  whole(name: keyof typeof RANGE): number | null {
    const value = this.value(name);
    if (value === null) {
      return null;
    }
    const [least, most] = RANGE[name];
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < least ||
      value > most
    ) {
      throw unreadable();
    }
    return value;
  }
  /** The days it ticks, Monday first. */
  days(): Weekday[] {
    const sent = this.value("days");
    if (sent !== null && !Array.isArray(sent)) {
      throw unreadable();
    }
    const ticked = this.texts("days");
    const isDay = (day: string): boolean => WEEKDAYS.some((one) => one === day);
    if (!ticked.every(isDay)) {
      throw unreadable();
    }
    return WEEKDAYS.filter((day) => ticked.includes(day));
  }
}

/** A day of the week, as the screen names it. */
export function dayIn(sent: unknown): Weekday {
  const day = WEEKDAYS.find((one) => one === sent);
  if (day === undefined) {
    throw unreadable();
  }
  return day;
}

/** The whole numbers a row may carry, each from its least to the most its field holds. */
const RANGE = {
  length: [1, 99],
  min: [0, 99],
  max: [0, 99],
  groupsAtOnce: [1, 999],
  groupsThatFit: [1, 9999],
  earlyBlocks: [1, 99],
  sortOrder: [0, 9999]
} as const;

const LISTS = [
  "programs",
  "timeBlocks",
  "divisions",
  "groups",
  "locations",
  "activities",
  "fixedActivities",
  "recurringActivities",
  "electiveSets",
  "offerings",
  "linkedChoices",
  "versions",
  "specialDays"
] as const;
export type ListName = (typeof LISTS)[number];
/** Named by the activity it offers, or by the screen that reads it. */
const UNNAMED: readonly ListName[] = ["offerings", "linkedChoices"];
const WITH_DAYS: readonly ListName[] = [
  "programs",
  "recurringActivities",
  "electiveSets"
];

const isBlank = (text: string | null): boolean => (text ?? "").trim() === "";

const CLOCK = /^([01]?\d|2[0-4]):([0-5]\d)$/;
const MIDNIGHT = 24 * 60;
function minutesOf(text: string | null): number {
  const [, hour, minutes] = CLOCK.exec(text ?? "") ?? [];
  const all = Number(hour) * 60 + Number(minutes);
  if (Number.isNaN(all) || all > MIDNIGHT) {
    throw unreadable();
  }
  return all;
}

/** A time block's times run forward, and end by the last minute of the day. */
function checkTimes(block: Item): void {
  if (!block.has("start") && !block.has("end")) {
    return;
  }
  const end = minutesOf(block.text("end"));
  if (end <= minutesOf(block.text("start"))) {
    throw unreadable();
  }
}
function refuseMidnight(blocks: readonly Item[]): void {
  const late = blocks.find(
    (one) => one.has("end") && minutesOf(one.text("end")) === MIDNIGHT
  );
  if (late !== undefined) {
    const name = late.text("name");
    throw refusalFromServer(
      `${isBlank(name) ? "A time block" : `“${name ?? ""}”`} ends at midnight, and a time block ends by 11:59 PM. Nothing was imported.`
    );
  }
}

function checkList(list: ListName, items: readonly Item[]): void {
  const keys = items.flatMap(({ key }) => key ?? []);
  const ids = items.flatMap(({ id }) => id ?? []);
  if (
    new Set(keys).size !== keys.length ||
    new Set(ids).size !== ids.length ||
    (!UNNAMED.includes(list) &&
      items.some((one) => one.id === null && isBlank(one.text("name"))))
  ) {
    throw unreadable();
  }
  for (const one of items) {
    (Object.keys(RANGE) as (keyof typeof RANGE)[]).forEach((name) =>
      one.whole(name)
    );
    if (WITH_DAYS.includes(list)) {
      one.days();
    }
    if (list === "timeBlocks") {
      checkTimes(one);
    }
  }
}

/** The lists a file's new reading may change without asking, what an earlier import brought in. */
const UPDATED = [
  "activities",
  "fixedActivities",
  "recurringActivities"
] as const;

export interface SetupPlan extends ImportPlan {
  readonly lists: Readonly<Record<ListName, readonly Item[]>>;
  /** The file says its days by number: the season then does too (WEEK-2.6). */
  readonly numbersDays: boolean;
  /** What an earlier import brought in and this file lacks, taken out as the person chose. */
  readonly removals: readonly {
    readonly id: string | null;
    readonly name: string;
  }[];
  /** What was guessed rather than read, by the key of its row. */
  readonly guessed: readonly {
    readonly key: string | null;
    readonly fields: readonly string[];
  }[];
  /** The questions left for later, and the files as read, to answer them then. */
  readonly open: readonly { readonly key: string; readonly title: string }[];
  readonly fileData: string | null;
}

export function setupPlanIn(text: unknown): SetupPlan {
  const sent = parsed(text);
  const lists = Object.fromEntries(
    LISTS.map((list) => [list, rowsIn(sent[list]).map((one) => new Item(one))])
  ) as unknown as SetupPlan["lists"];
  LISTS.forEach((list) => {
    checkList(list, lists[list]);
  });
  refuseMidnight(lists.timeBlocks);
  const fileData = textIn(sent["fileData"]);
  return {
    ...planOf(sent),
    lists,
    numbersDays: textIn(sent["numberDays"]) === "true",
    removals: rowsIn(sent["removals"]).map((one) => ({
      id: textIn(one["id"]),
      name: textIn(one["name"]) ?? "An item"
    })),
    guessed: rowsIn(sent["guessed"]).map((one) => ({
      key: textIn(one["key"]),
      fields: textsIn(one["fields"])
    })),
    open: rowsIn(sent["open"]).map((one) => ({
      key: textIn(one["key"]) ?? "",
      title: textIn(one["title"]) ?? ""
    })),
    fileData: isBlank(fileData) ? null : fileData
  };
}

/**
 * The plan without the changes made unasked to what is no longer the import's, and their names
 * (INGEST-5.7): those stay as the person has them.
 */
export function withoutStale(
  plan: SetupPlan,
  untouched: ReadonlySet<string>
): { readonly plan: SetupPlan; readonly leftAsIs: readonly string[] } {
  const isStale = (one: Item): boolean =>
    one.isTicked("auto") && (one.id === null || !untouched.has(one.id));
  const lists = { ...plan.lists };
  const leftAsIs: string[] = [];
  for (const list of UPDATED) {
    leftAsIs.push(
      ...lists[list].filter(isStale).map((one) => one.text("name") ?? "")
    );
    lists[list] = lists[list].filter((one) => !isStale(one));
  }
  return { plan: { ...plan, lists }, leftAsIs };
}
