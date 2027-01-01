/**
 * "Add <name> to activities" from a cell, and its Undo (ManualBuildActivities, SpecialActivities): the
 * season's activity by that name, made if there is none; taken off again while nothing uses it.
 */
import type { Sent } from "../shared/calls.ts";
import { draftToEdit, type Screen } from "../shared/drafts.ts";
import { refusalFromServer, shownAfter } from "../shared/errors.ts";
import type { DoneUnshown } from "../../../../screens/records/failure.ts";
import type { Here, Row, Week } from "../shared/here.ts";
import { activityOptions } from "./manual-draft.ts";
import {
  blankRow,
  changing,
  found,
  type Now,
  type Whole
} from "../shared/setup-edit.ts";
import type { FullSetup } from "../shared/setup-rows.ts";
import { activityRows } from "../shared/translate.ts";

/**
 * The activities added here, each as it was made. The Undo that takes one off is gone after a reload,
 * so these may be too.
 */
export type Added = Map<string, Whole>;

export const NAME_LIMIT = 80;

/** A name as typed, with one space where there are more. */
export const tidy = (name: unknown): string =>
  typeof name === "string" ? name.trim().replaceAll(/\s+/g, " ") : "";

export function checkedName(name: unknown): string {
  const text = tidy(name);
  if (text === "") {
    throw refusalFromServer("Type a name first.");
  }
  if (text.length > NAME_LIMIT) {
    throw refusalFromServer(
      `Keep the name to ${String(NAME_LIMIT)} characters or fewer.`
    );
  }
  return text;
}

/** SpecialActivities.looseName */
export const loose = (name: string): string =>
  name.replaceAll(/\s+/g, "").toLowerCase();

/** LOCK-4.12: it isn't asked for by any build until someone says how often it is wanted. */
const newActivity = (name: string): Whole => ({
  ...blankRow("Activity"),
  name,
  timesPerWeekMin: 0,
  timesPerWeekMax: 0
});

/** The season's activity of that name, or a new one: `created` when there was none. */
export function activityNamed(
  { now, edit }: Now,
  name: string
): {
  readonly row: Whole & { readonly name: string };
  readonly created: boolean;
} {
  const there = now.activities.find((one) => loose(one.name) === loose(name));
  if (there !== undefined) {
    return { row: { ...there }, created: false };
  }
  const row = newActivity(name);
  edit.put("add", "Activity", row);
  return { row: { ...row, name }, created: true };
}

export async function addActivity(
  here: Here,
  screen: Screen,
  { scheduleId, name }: Sent,
  added: Added
): Promise<Row | DoneUnshown> {
  const wanted = checkedName(name);
  const draft = await draftToEdit(here, scheduleId, screen);
  const about = { of: draft.week.season.id };
  const { answer } = await changing(here.camp, about, (at) => {
    const { row, created } = activityNamed(at, wanted);
    if (created) {
      added.set(row.id, row);
    }
    return { row, created };
  });
  const { row, created } = answer;
  const { id: made } = row;
  /** The option and the record of it among these activities, as the screen takes them. */
  const addedIn = (
    week: Parameters<typeof activityOptions>[0] &
      Parameters<typeof activityRows>[0]
  ): Row => ({
    ...activityOptions(week).find(({ id }) => id === made),
    record: activityRows(week).find(({ Id }) => Id === made),
    created
  });
  // As the week was read before the write, with the activity as it now is.
  const known = addedIn({
    ...draft.week,
    activities: [
      (draft.week.activities.find(({ id }) => id === made) ??
        row) as Week["activities"][number]
    ]
  });
  return shownAfter(known, async () =>
    addedIn(await here.ofSchedule(draft.id))
  );
}

/** Whether anything in setup points at the activity (ManualBuildActivities.pointedAt). */
const isPointedAt = (now: FullSetup, id: string): boolean =>
  now.activities.some(({ rainPlan }) => rainPlan === id) ||
  [
    now.eligibilities,
    now.offerings,
    now.weekExceptions,
    now.offTimes,
    now.leaders
  ].some((rows) => rows.some(({ activity }) => activity === id));

/** Whether it was taken off: only one an add made, as it was made, that nothing uses (LOCK-5.5). */
export async function removeAdded(
  here: Here,
  screen: Screen,
  { scheduleId, activityId }: Sent,
  added: Added
): Promise<boolean> {
  const draft = await draftToEdit(here, scheduleId, screen);
  const id = String(activityId);
  const made = added.get(id);
  // Any week, version or published schedule that names it keeps it.
  const isPlaced = (await here.schedules()).some(({ days }) =>
    days.some(({ items }) => items.some((item) => item.id === id))
  );
  if (made === undefined || isPlaced) {
    return false;
  }
  const about = { of: draft.week.season.id };
  const { answer } = await changing(here.camp, about, ({ now, edit }) => {
    const row = found(now, id)?.row;
    const isAsMade =
      row !== undefined &&
      Object.entries(made).every(([field, value]) => row[field] === value);
    if (!isAsMade || isPointedAt(now, id)) {
      return false;
    }
    edit.delete("Activity", id);
    return true;
  });
  return answer;
}
