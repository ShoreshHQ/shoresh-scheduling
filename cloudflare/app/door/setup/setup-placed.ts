/** What the drafts hold of a group, an activity or a location, asked before it moves or is off a week. */
import type { Sent } from "../shared/calls.ts";
import type { Row } from "../shared/fields.ts";
import type { Built, Here } from "../shared/here.ts";

type Days = Built["days"];

/** Every placement of a day: whose row it is in, and what it is. A double period is in both its cells. */
function* placements(days: Days): Generator<{
  readonly group: string;
  readonly kind: string;
  readonly id: string | null;
}> {
  for (const day of days) {
    for (const [g, row] of day.rows.entries()) {
      let item: (typeof day.items)[number] | undefined;
      for (const cell of row.split(",")) {
        item = cell === "^" ? item : day.items[Number(cell) - 1];
        if (item !== undefined) {
          yield {
            group: day.groups[g]?.id ?? "",
            kind: item.kind,
            id: item.id
          };
        }
      }
    }
  }
}

const tally = (ids: Iterable<string | null>): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const id of ids) {
    if (id !== null) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
};

/**
 * Whether a schedule of these days names a group, or an activity (Apex ScheduleUses): a group has a
 * row in it even when all of it is open.
 */
export const isNamedIn = (days: Days, id: string): boolean =>
  days.some(({ groups }) => groups.some((one) => one.id === id)) ||
  [...placements(days)].some((one) => one.kind === "A" && one.id === id);

const isDraft = ({ status }: Built): boolean => status === "Draft";

/** GroupPlacements.of: which activities a group has in its program's drafts, and how many times each. */
export async function groupPlacements(
  { setup, schedules }: Here,
  { groupId }: Sent
): Promise<Row> {
  const { groups, divisions } = await setup(groupId);
  const group = groups.find(({ id }) => id === groupId);
  const program = divisions.find(({ id }) => id === group?.division)?.program;
  const drafts = (await schedules()).filter(
    (one) => isDraft(one) && one.program === program
  );
  const placed = tally(
    drafts.flatMap(({ days }) =>
      [...placements(days)]
        .filter((one) => one.group === groupId && one.kind === "A")
        .map(({ id }) => id)
    )
  );
  return {
    placed: [...placed].map(([activity, cells]) => ({ activity, cells })),
    complete: true
  };
}

/** PlacedInWeeks.count: how many times each row is in the drafts of the week it would be off in. */
export async function placedInWeeks(
  { setup, schedules }: Here,
  { weeksOff }: Sent
): Promise<Row[]> {
  const asked = (Array.isArray(weeksOff) ? weeksOff : []) as {
    readonly target?: string;
    readonly week?: string;
  }[];
  const now = await setup(asked[0]?.week);
  const locationOf = new Map(
    [...now.activities, ...now.fixedActivities, ...now.recurringActivities].map(
      ({ id, location }) => [id, location]
    )
  );
  const drafts = (await schedules()).filter(isDraft);
  return asked.flatMap(({ target, week }) => {
    const counts = tally(
      drafts
        .filter((one) => one.week === week)
        .flatMap(({ days }) => [...placements(days)])
        .flatMap(({ group, kind, id }) =>
          ["A", "F", "R"].includes(kind)
            ? [group, id, locationOf.get(id ?? "") ?? null]
            : [group]
        )
    );
    const cells = counts.get(target ?? "") ?? 0;
    return cells > 0 ? [{ target, week, cells }] : [];
  });
}
