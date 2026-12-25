/**
 * The places an elective set's times double-book (Apex ElectivePlaceClashes, ELECT-5.15), which Finalize
 * refuses. What each group does then is gathered here; the core says which place holds too many.
 */
import type { CampInTab } from "./camp.ts";
import { answerOf, electiveTimes, type ElectiveTime } from "./elective-core.ts";
import type { RunNow } from "./elective-run.ts";
import { timeWords } from "./seat-checks.ts";

interface At {
  readonly day: string;
  readonly block: string;
}
/** What one group does at one of the set's times. */
interface Doing extends At {
  readonly group: string;
  readonly kind: string;
  readonly id: string;
}

const slotOf = (day: string, block: string): string => `${day}|${block}`;

/** What every group does at each of the set's times, a carried-on cell as the one it carries on. */
function doingThen({ days, live }: RunNow): Doing[] {
  const slots = new Set(live.times.map((at) => slotOf(at.day, at.blockId)));
  return days.flatMap((day) =>
    day.groups.flatMap((group, g) => {
      const cells = (day.rows[g] ?? "").split(",");
      return day.blocks.flatMap((block, b): Doing[] => {
        let from = b;
        while (from > 0 && cells[from] === "^") {
          from -= 1;
        }
        const item = day.items[Number(cells[from]) - 1];
        return item === undefined ||
          item.id === null ||
          !slots.has(slotOf(day.date, block.id))
          ? []
          : [
              {
                day: day.date,
                block: block.id,
                group: group.id,
                kind: item.kind,
                id: item.id
              }
            ];
      });
    })
  );
}

/** "Pool, Tuesday, Period 3": each place over what fits, in the order of the week. */
export async function clashesOf(
  camp: Pick<CampInTab, "askCore">,
  now: RunNow
): Promise<string[]> {
  const { setup, live } = now;
  const doing = doingThen(now);
  const placeOf = new Map(
    [
      ...setup.activities,
      ...setup.fixedActivities,
      ...setup.recurringActivities
    ].map(({ id, location }) => [id, location])
  );
  const offered = (set: string): SeasonOffering[] =>
    setup.offerings.filter((one) => one.electiveSet === set && !one.proposed);
  const inSetup = new Set(setup.groups.map(({ id }) => id));
  const taken: (At & { readonly place: string | null })[] = [];
  for (const { day, block, group, kind, id } of doing) {
    if (kind !== "E") {
      taken.push({ day, block, place: placeOf.get(id) ?? null });
    } else if (!inSetup.has(group)) {
      // Deleted since: nobody to share an elective time with, so it is alone at each elective.
      for (const { activity } of offered(id)) {
        taken.push({ day, block, place: placeOf.get(activity) ?? null });
      }
    }
  }
  // An elective is one group at its place for each time that offers it, however many take it together.
  const slots = new Set(live.times.map((at) => slotOf(at.day, at.blockId)));
  const onGrid = new Set(
    now.days.flatMap(({ groups }) => groups.map(({ id }) => id))
  );
  const groups = setup.groups.filter(
    ({ id }) => onGrid.has(id) || now.groups.some((one) => one.id === id)
  );
  const sets = new Set(
    doing.filter(({ kind }) => kind === "E").map(({ id }) => id)
  );
  for (const electiveSet of sets) {
    const offerings = offered(electiveSet);
    const { times } = await electiveTimes(camp, setup, {
      electiveSet,
      days: now.days,
      groups,
      offerings
    });
    const activityOf = new Map(
      offerings.map(({ id, activity }) => [id, activity])
    );
    for (const { day, blockId, offeringIds } of times) {
      if (slots.has(slotOf(day, blockId))) {
        for (const offering of offeringIds) {
          const place = placeOf.get(activityOf.get(offering) ?? "") ?? null;
          taken.push({ day, block: blockId, place });
        }
      }
    }
  }
  const { over } = await answerOf<{
    readonly over: readonly (At & { readonly place: string })[];
  }>(camp, {
    call: "placeClashes",
    groups: taken,
    places: setup.locations.map(({ id, name, groupsThatFit }) => ({
      id,
      name,
      fit: groupsThatFit
    })),
    periods: live.times.map(({ day, blockId }) => ({ day, block: blockId }))
  });
  const timeAt = ({ day, block }: At): ElectiveTime | undefined =>
    live.times.find((at) => at.day === day && at.blockId === block);
  return over.flatMap((one) => {
    const at = timeAt(one);
    const place = setup.locations.find(({ id }) => id === one.place);
    return at === undefined || place === undefined
      ? []
      : [`${place.name}, ${timeWords(setup, at)}`];
  });
}

type SeasonOffering = RunNow["offerings"][number];
