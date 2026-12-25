/**
 * Why an activity is refused: Salesforce's validation rules on `Activity__c`, said with the
 * activity's name (`"Art": Must be 1 or more.`). Camp Setup's table has no checks of its own for
 * these numbers; it sends the row and shows what the server says. None of today's JavaScript
 * holds them, so they are held to the recorded cases (`test/cases/activity-rules.json`).
 */
import { named } from "./names.ts";
import type { Activity } from "./setup.ts";

export interface ActivityRefusal {
  readonly field:
    | "length"
    | "timesPerWeekMin"
    | "timesPerWeekMax"
    | "groupsAtOnce"
    | "earlyWeekCount";
  readonly says: string;
}

type Checked = Pick<
  Activity,
  | "name"
  | "length"
  | "timesPerWeekMin"
  | "timesPerWeekMax"
  | "noWeeklyMax"
  | "groupsAtOnce"
  | "noGroupLimit"
  | "earlyWeekCount"
  | "earlyWeekByDay"
>;

const blank = (value: number | null): value is null => value === null;

/**
 * Every rule an activity breaks, in the order of its fields. (Salesforce gives only the first it
 * meets, in no order a camp can rely on; the tests plant one at a time.)
 */
export function activityRefusals(activity: Checked): ActivityRefusal[] {
  const found: ActivityRefusal[] = [];
  const add = (field: ActivityRefusal["field"], says: string): void => {
    found.push({ field, says: named(activity.name, says) });
  };
  const { length, timesPerWeekMin: least, timesPerWeekMax: most } = activity;
  // LengthAtLeastOne: a placement takes at least one block.
  if (blank(length) || length < 1) {
    add("length", "Must be 1 or more.");
  }
  // MinNotNegative.
  if (blank(least) || least < 0) {
    add("timesPerWeekMin", "Must be 0 or more.");
  }
  // MaxAtLeastMin: unless there is no maximum.
  if (!activity.noWeeklyMax && (blank(most) || blank(least) || most < least)) {
    add(
      "timesPerWeekMax",
      "Must be at least the minimum, or tick No weekly maximum."
    );
  }
  // GroupsAtOnceAtLeastOne: unless there is no limit.
  if (
    !activity.noGroupLimit &&
    (blank(activity.groupsAtOnce) || activity.groupsAtOnce < 1)
  ) {
    add("groupsAtOnce", "Must be 1 or more, or tick No limit.");
  }
  // EarlyWeekComplete and EarlyWeekCountAtLeastOne.
  const count = activity.earlyWeekCount;
  if (blank(count) !== (activity.earlyWeekByDay === null)) {
    add(
      "earlyWeekCount",
      "Give both how many times and by which day, or leave both empty."
    );
  } else if (!blank(count) && count < 1) {
    add("earlyWeekCount", "Must be 1 or more.");
  }
  return found;
}
