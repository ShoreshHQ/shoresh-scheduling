/**
 * The places an elective set's times double-book (Apex ElectivePlaceClashes, ELECT-5.15), which Finalize
 * refuses. What each group does then is gathered here; the core says which place holds too many.
 */
import type { ElectiveTime } from "../../../screens/seats/reading.ts";
import type { CampInTab } from "./shared/camp.ts";
import { answerOf, closedIn, electiveTimes } from "./elective-core.ts";
import type { RunNow } from "./elective-run.ts";
import type { Built } from "./shared/here.ts";
import { heldBy, othersAt, otherProgramsUse } from "./other-programs.ts";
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
      const held = heldBy(day, g);
      return day.blocks.flatMap((block, b): Doing[] => {
        const item = held[b] ?? null;
        return item === null ||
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

/**
 * Other programs' groups at the places this run's groups use at its times are taken too (ELECT-5.13).
 * Answers ", in use by Teen Swim" by time and place. A day a special day replaces counts only its own
 * schedule: every program's regular day is replaced there, so no other program is counted (ELECT-5.13).
 */
async function addOthers(
  camp: Pick<CampInTab, "askCoreRaw">,
  { setup, run, program, days, live, specials }: RunNow,
  schedules: readonly Built[],
  taken: (At & { readonly place: string | null })[]
): Promise<Map<string, string>> {
  const said = new Map<string, string>();
  if (setup.programs.length < 2) {
    return said;
  }
  const uses = await otherProgramsUse(camp, setup, schedules, {
    season: run.season,
    program,
    week: run.week
  });
  const slots = new Map(
    live.times.map(({ day, blockId }) => [
      slotOf(day, blockId),
      { day, block: blockId }
    ])
  );
  for (const [slot, { day, block }] of slots) {
    if (specials.some(({ date }) => date === day)) {
      continue;
    }
    const at = days
      .find(({ date }) => date === day)
      ?.blocks.find(({ id }) => id === block);
    const places = new Set(
      taken.flatMap((one) =>
        one.place !== null && slotOf(one.day, one.block) === slot
          ? [one.place]
          : []
      )
    );
    if (at === undefined || places.size === 0) {
      continue;
    }
    const others = await othersAt(camp, uses, {
      date: day,
      block: { start: at.startTime, end: at.endTime },
      places
    });
    for (const { place, groups, inUseBy } of others) {
      taken.push(
        ...Array.from({ length: groups }, () => ({ day, block, place }))
      );
      if (inUseBy.length > 0) {
        said.set(`${slot}|${place}`, `, in use by ${inUseBy.join(", ")}`);
      }
    }
  }
  return said;
}

/** "Pool, Tuesday, Period 3": each place over what fits, in the order of the week. */
export async function clashesOf(
  camp: Pick<CampInTab, "askCoreRaw">,
  now: RunNow,
  schedules: readonly Built[]
): Promise<string[]> {
  const { setup, live, run } = now;
  const doing = doingThen(now);
  const placeOf = new Map(
    [
      ...setup.activities,
      ...setup.fixedActivities,
      ...setup.recurringActivities
    ].map(({ id, location }) => [id, location])
  );
  // A closed elective takes no room at its place (ELECT-4.13).
  const closed = new Set(closedIn(setup, run.week));
  const offered = (set: string): SeasonOffering[] =>
    setup.offerings.filter(
      (one) =>
        one.electiveSet === set && !one.proposed && !closed.has(one.activity)
    );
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
  const inUseBy = await addOthers(camp, now, schedules, taken);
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
      : [
          `${place.name}, ${timeWords(setup, at)}${inUseBy.get(`${slotOf(one.day, one.block)}|${place.id}`) ?? ""}`
        ];
  });
}

type SeasonOffering = RunNow["offerings"][number];
