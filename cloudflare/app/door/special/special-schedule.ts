/**
 * The schedule inside a special day or special event, opened from its details and changed by hand: its
 * cells, its time blocks and an event's stations, and an activity typed into a cell (Apex
 * SpecialSchedule, SpecialScheduleEdits, SpecialScheduleFrame, SpecialActivities).
 */
import type { Plan } from "../../../../screens/records/plan.ts";
import type { Item } from "../../../../screens/records/records.ts";
import { carriesOn, OPEN } from "../../../../screens/records/slots.ts";
import {
  END_NOT_AFTER_START,
  rangeLabel
} from "../../../../screens/setup/time-blocks.ts";
import { activityNamed, checkedName, tidy } from "../week/added-activities.ts";
import type { Sent } from "../shared/calls.ts";
import type { CampInTab } from "../shared/camp.ts";
import {
  changedFromServer,
  refusalFromServer,
  refuseTheRest,
  UNREADABLE,
  shownAfter
} from "../shared/errors.ts";
import type { DoneUnshown } from "../../../../screens/records/failure.ts";
import { rowsSent, textOr, type Here, type Row } from "../shared/here.ts";
import { activityOptions } from "../week/manual-draft.ts";
import { notThere } from "./special-placing.ts";
import {
  addBlock,
  called,
  hasEntries,
  makeRun,
  moved,
  nextId,
  planOf,
  shapeOf,
  type Run,
  type Shape
} from "./special-plan.ts";
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import { specialDayStart } from "./special-start.ts";
import { planView } from "../shared/special-views.ts";
import { changing, type Now, type Whole } from "../shared/setup-edit.ts";
import { goneFrom } from "../shared/translate.ts";
import { planNamedNow } from "../shared/week-specials.ts";

/** The plan's one day, as the week editor keys its cells. Never shown (SpecialSchedule.PLAN_DAY). */
const PLAN_DAY = "2000-01-03";

export interface Owner {
  readonly term: "SpecialDay" | "SpecialEvent";
  readonly row: Whole & {
    readonly name: string;
    readonly notes: string | null;
    readonly plan: Plan | null;
  };
}
/** Some of a season's setup, as the store gives it or with all this copy knows of each row. */
type Some<K extends keyof SeasonSetup> = {
  readonly [Kind in K]: SeasonSetup[Kind] extends readonly (infer One)[]
    ? readonly One[]
    : never;
};
type Setup = Some<"specialDays" | "specialEvents">;
export function ownerIn(now: Setup, itemId: unknown): Owner {
  const day = now.specialDays.find(({ id }) => id === itemId);
  if (day !== undefined) {
    return { term: "SpecialDay", row: { ...day } };
  }
  const event = now.specialEvents.find(({ id }) => id === itemId);
  if (event === undefined) {
    throw notThere();
  }
  return { term: "SpecialEvent", row: { ...event } };
}

/** What one starts from before anything is saved: a special day has a row for every group in camp. */
export const planOrEmpty = (
  { term, row }: Owner,
  { groups }: Some<"groups">
): Omit<Plan, "revision"> => {
  const its = term === "SpecialDay" ? groups : [];
  return (
    row.plan ?? {
      blocks: [],
      groups: its.map(({ id, name }) => ({ id, name })),
      items: [],
      rows: its.map(() => "")
    }
  );
};

/** SpecialSchedule.PlanView, but the activities. */
export async function reread({ setup }: Here, itemId: unknown): Promise<Row> {
  const now = await setup(itemId, notThere());
  const owner = ownerIn(now, itemId);
  const { term, row } = owner;
  const isEvent = term === "SpecialEvent";
  return {
    itemId,
    kind: term,
    name: row.name,
    notes: row.notes,
    revision: row.plan?.revision ?? null,
    problem: null,
    hasEntries: hasEntries(row.plan),
    schedule: {
      schedule: {
        id: itemId,
        name: row.name,
        origin: null,
        reason: null,
        savedAt: null,
        publishedAt: null,
        namedByPublish: null
      },
      status: null,
      days: [
        planView(
          planNamedNow({ revision: 1, ...planOrEmpty(owner, now) }, now),
          { date: PLAN_DAY, isEvent },
          goneFrom(now)
        )
      ],
      revisions: null,
      specials: null
    },
    activities: null
  };
}

export async function openPlan(here: Here, { itemId }: Sent): Promise<Row> {
  const now = await here.setup(itemId, notThere());
  const { term } = ownerIn(now, itemId);
  return {
    ...(await reread(here, itemId)),
    activities: activityOptions(
      term === "SpecialDay" ? now : { ...now, groups: [] }
    )
  };
}

export const changedByOther = ({ words }: Now, { term }: Owner) =>
  changedFromServer(
    `Someone else changed this ${words.sIn(term)} since you opened it. Open it again to see their changes, then make yours.`
  );

export const keepPlan = (
  { edit }: Now,
  { term, row }: Owner,
  plan: Omit<Plan, "revision">
): void => {
  edit.put("change", term, {
    ...row,
    plan: { ...plan, revision: (row.plan?.revision ?? 0) + 1 }
  });
};

const listIn = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? (value as unknown[]) : [];
const slotsSent = (value: unknown): string[] =>
  listIn(value).map((slot) => textOr(slot, OPEN));

function runSent(run: Row): Run {
  const blocks = listIn(run["blockIds"]).map((id) => textOr(id, ""));
  if (blocks.length === 0) {
    throw refusalFromServer(UNREADABLE);
  }
  return {
    group: textOr(run["groupId"], ""),
    blocks,
    before: slotsSent(run["before"]),
    after: slotsSent(run["after"])
  };
}

const deleted = ({ words }: Now, term: string) =>
  refusalFromServer(
    `That ${words.sIn(term)} was not found. It may have been deleted.`
  );

/** An item a cell is given that the plan doesn't list: the season's own of it, or refused. */
async function itemToPlace(
  camp: CampInTab,
  at: Now,
  owner: Owner,
  slot: string
): Promise<Item> {
  const { now, words } = at;
  const [kind, id] = [slot.slice(0, 1), slot.slice(2)];
  const isIt = (one: { readonly id: string }): boolean => one.id === id;
  if (kind === "F" || kind === "R") {
    const found = (
      kind === "F" ? now.fixedActivities : now.recurringActivities
    ).find(isIt);
    if (found === undefined) {
      throw deleted(at, kind === "F" ? "FixedActivity" : "RecurringActivity");
    }
    // Only by Undo: one it started with (SpecialSetTimes).
    const kinds = `${words.pIn("FixedActivity")} and ${words.pIn("RecurringActivity")}`;
    if (owner.term === "SpecialEvent") {
      throw refusalFromServer(
        `${found.name} can't be put in ${owner.row.name}: ${kinds} have their own times and aren't placed in it.`
      );
    }
    const { plan } = await specialDayStart(camp, now);
    if (plan?.items.some((item) => called(item) === slot) !== true) {
      throw refusalFromServer(
        `${found.name} can't be put in ${owner.row.name}. Only the ${kinds} it started with can be put back.`
      );
    }
    return { kind, id, name: found.name };
  }
  if (kind === "E") {
    if (owner.term === "SpecialEvent") {
      throw refusalFromServer(
        `${owner.row.name}'s columns are ${words.pIn("Station")}, not ${words.pIn("Group")}, so it can't hold ${words.pIn("ElectiveSet")}. Put them in ${words.pIn("SpecialDay")}, where the columns are ${words.pIn("Group")}.`
      );
    }
    const set = now.electiveSets.find(isIt);
    if (set === undefined) {
      throw deleted(at, "ElectiveSet");
    }
    return { kind, id, name: set.name };
  }
  const activity = kind === "A" ? now.activities.find(isIt) : undefined;
  if (activity === undefined) {
    throw deleted(at, "Activity");
  }
  return { kind: "A", id, name: activity.name };
}

/** One edit's runs, together or not at all; null when someone changed its cells since. */
function editMade(shape: Shape, runs: readonly Run[]): Shape | null {
  const next = { ...shape, slots: shape.slots.map((row) => [...row]) };
  for (const run of runs) {
    const made = makeRun(next, run);
    if (made === "conflict") {
      return null;
    }
    if (made !== "made") {
      throw refusalFromServer(
        made === "cuts"
          ? "That change would cut into the cell next to it. Reload the page and try again."
          : UNREADABLE
      );
    }
  }
  return next;
}

/** Cell edits, each made only if its cells still hold what the person saw. */
export async function saveCells(
  here: Here,
  sent: Sent
): Promise<Row | DoneUnshown> {
  const { itemId } = sent;
  const edits = rowsSent(sent["edits"]).map((edit) => {
    refuseTheRest(edit, ["runs"]);
    if (!Array.isArray(edit["runs"])) {
      throw refusalFromServer(UNREADABLE);
    }
    return rowsSent(edit["runs"]).map(runSent);
  });
  const { answer: conflicts } = await changing(
    here.camp,
    { of: itemId, gone: notThere() },
    async (at) => {
      const owner = ownerIn(at.now, itemId);
      const { plan } = owner.row;
      if (plan === null) {
        throw refusalFromServer(
          "This schedule has no time blocks yet. Reload the page."
        );
      }
      let shape = shapeOf(plan);
      const listed = new Set(shape.items.map(called));
      const placed = edits
        .flat()
        .flatMap(({ after }) => after)
        .filter((slot) => slot !== OPEN && !carriesOn(slot));
      for (const slot of new Set(placed)) {
        if (!listed.has(slot)) {
          shape.items.push(await itemToPlace(here.camp, at, owner, slot));
        }
      }
      const notMade: number[] = [];
      for (const [i, runs] of edits.entries()) {
        const made = editMade(shape, runs);
        if (made === null) {
          notMade.push(i);
        } else {
          shape = made;
        }
      }
      if (notMade.length < edits.length) {
        keepPlan(at, owner, planOf(shape));
      }
      return notMade;
    }
  );
  const show = async (done: { readonly conflicts: number[] }): Promise<Row> => {
    const { schedule, revision } = await reread(here, itemId);
    return { ...done, schedule, revision: String(revision) };
  };
  // Nothing made: nothing was kept, so a failed read is not said as done.
  return conflicts.length === edits.length
    ? show({ conflicts })
    : shownAfter(undefined, () => show({ conflicts }));
}

/** "9:05", "09:05" or a time field's "09:05:00.000" as "09:05"; null when it isn't a time. */
export function clockOf(value: unknown): string | null {
  const text = textOr(value, "").trim();
  const short = text.length >= 8 && text[5] === ":" ? text.slice(0, 5) : text;
  const clock = /^\d:/.test(short) ? `0${short}` : short;
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock) ? clock : null;
}

/** A time block with this change's name and times; with no name it is called by its times. */
function timed(id: string, change: Row): Shape["blocks"][number] {
  const [startTime, endTime] = [
    clockOf(change["startTime"]),
    clockOf(change["endTime"])
  ];
  if (startTime === null || endTime === null) {
    throw refusalFromServer("Give it a start and an end time.");
  }
  if (endTime <= startTime) {
    throw refusalFromServer(END_NOT_AFTER_START);
  }
  const name = tidy(change["name"]);
  return {
    id,
    name: name === "" ? rangeLabel(startTime, endTime) : checkedName(name),
    startTime,
    endTime
  };
}

const unreadable = () => refusalFromServer("That change could not be read.");
const placeOf = (
  rows: readonly { readonly id: string }[],
  { targetId }: Row
): number => {
  const at = rows.findIndex(({ id }) => id === targetId);
  if (at === -1) {
    throw changedFromServer(
      "That was changed by someone else since. Reload the page."
    );
  }
  return at;
};
function stepOf({ direction }: Row): number {
  if (direction !== 1 && direction !== -1) {
    throw unreadable();
  }
  return direction;
}
const without = <T>(rows: readonly T[], at: number): T[] =>
  rows.filter((_, i) => i !== at);

function changeBlocks({ words }: Now, shape: Shape, change: Row): void {
  if (change["action"] === "addBlock") {
    addBlock(shape, timed(nextId(shape, "b"), change));
    return;
  }
  const at = placeOf(shape.blocks, change);
  const eachRow = (to: (row: string[]) => string[]): void => {
    shape.slots = shape.slots.map(to);
  };
  switch (change["action"]) {
    case "changeBlock":
      shape.blocks = shape.blocks.map((block, b) =>
        b === at ? timed(block.id, change) : block
      );
      return;
    case "moveBlock": {
      const step = stepOf(change);
      shape.blocks = moved(shape.blocks, at, step);
      eachRow((row) => moved(row, at, step));
      return;
    }
    case "removeBlock":
      if (shape.blocks.length === 1 && shape.groups.length > 0) {
        throw refusalFromServer(
          `This schedule needs at least one ${words.sIn("TimeBlock")}. Add another first.`
        );
      }
      shape.blocks = without(shape.blocks, at);
      eachRow((row) => without(row, at));
      return;
    default:
      throw unreadable();
  }
}

/** An event's columns. A special day's are the camp's groups, changed in setup. */
function changeStations(
  { words }: Now,
  { term }: Owner,
  shape: Shape,
  change: Row
): void {
  if (term !== "SpecialEvent") {
    throw refusalFromServer(
      `A ${words.sIn("SpecialDay")} has a column for every ${words.sIn("Group")} in camp.`
    );
  }
  if (change["action"] === "addStation") {
    shape.groups.push({
      id: nextId(shape, "s"),
      name: checkedName(change["name"])
    });
    shape.slots.push(shape.blocks.map(() => OPEN));
    return;
  }
  const at = placeOf(shape.groups, change);
  switch (change["action"]) {
    case "renameStation": {
      const name = checkedName(change["name"]);
      shape.groups = shape.groups.map((one, g) =>
        g === at ? { ...one, name } : one
      );
      return;
    }
    case "moveStation": {
      const step = stepOf(change);
      shape.groups = moved(shape.groups, at, step);
      shape.slots = moved(shape.slots, at, step);
      return;
    }
    case "removeStation":
      shape.groups = without(shape.groups, at);
      shape.slots = without(shape.slots, at);
      return;
    default:
      throw unreadable();
  }
}

/** A time block or station added, changed, moved or taken out, or every cell cleared. */
export async function changeFrame(
  here: Here,
  sent: Sent
): Promise<Row | DoneUnshown> {
  const { itemId, revision } = sent;
  const change = (sent["change"] ?? {}) as Row;
  const action = textOr(change["action"], "");
  await changing(here.camp, { of: itemId, gone: notThere() }, (at) => {
    const owner = ownerIn(at.now, itemId);
    if ((owner.row.plan?.revision ?? null) !== (revision ?? null)) {
      throw changedByOther(at, owner);
    }
    const shape = shapeOf(planOrEmpty(owner, at.now));
    if (action.endsWith("Block")) {
      changeBlocks(at, shape, change);
    } else if (action.endsWith("Station")) {
      changeStations(at, owner, shape, change);
    } else if (action === "clear") {
      shape.slots = shape.slots.map((row) => row.map(() => OPEN));
    } else {
      throw unreadable();
    }
    keepPlan(at, owner, planOf(shape));
  });
  return shownAfter(undefined, () => reread(here, itemId));
}

type Activity = Parameters<typeof activityOptions>[0]["activities"][number];

/** "Add <name>" from a cell: the season's activity of that name, or a new one. */
export async function addToPlan(
  here: Here,
  sent: Sent
): Promise<Row | DoneUnshown> {
  const { itemId } = sent;
  const wanted = checkedName(sent["name"]);
  const about = { of: itemId, gone: notThere() };
  const { answer: row } = await changing(here.camp, about, (at) => {
    ownerIn(at.now, itemId);
    return activityNamed(at, wanted).row;
  });
  // No group is left out of a special schedule's activity, so the row says all of its option.
  const [option = {}] = activityOptions({
    activities: [row as unknown as Activity],
    eligibilities: [],
    divisions: [],
    groups: []
  });
  return shownAfter(option, async () => {
    const now = await here.setup(itemId);
    return (
      activityOptions({ ...now, groups: [] }).find(({ id }) => id === row.id) ??
      {}
    );
  });
}
