/**
 * What the campers chose in a run, in the place of `lwc/electiveSeats/chosen.js` (app/build.ts): read by
 * the Rust core with the same reading it seats them by. Its answer came with the run (`linked-given.ts`);
 * what it is asked (`asked`) is the choices as they were saved, for it to read.
 */
import { numberedDay } from "c/dayNames";
import type { RunGiven } from "./given.ts";

interface Time {
  readonly key: string;
  readonly day: string;
  readonly blockId: string;
  readonly blockName: string;
  readonly startTime: string | null;
  readonly divisionId: string | null;
}
interface Offering {
  readonly id: string;
  readonly activityId: string;
  readonly proposed: boolean;
}
interface LinkedChoice {
  readonly id: string;
  readonly offeringId: string;
}
interface Camper {
  readonly id: string;
  readonly choices: string | null;
}
/** A run as the screen reads it (reading.js readRun), in as much as is read here. */
export interface Run {
  readonly view: Partial<RunGiven> & {
    readonly linkedChoices?: readonly LinkedChoice[] | null;
  };
  readonly times: readonly Time[];
  readonly campers: readonly Camper[];
  readonly camperById: ReadonlyMap<string, Camper>;
  readonly offerings: readonly Offering[];
  readonly offeringById: ReadonlyMap<string, Offering>;
  readonly timesOf: (camper: Camper) => readonly Time[];
}

/** How a camper ranked an activity. */
interface Ranked {
  readonly rank: number;
  readonly kind: string | null;
}
/** What the core read of the choices: ids and reasons (core/engine/src/seats/saved.rs). */
export interface ChoicesGiven {
  readonly campers: readonly {
    readonly id: string;
    readonly read: "none" | "some" | "unreadable";
    readonly choices: readonly {
      readonly choice: object;
      readonly timeId: string | null;
      readonly away?: "halfSaid" | "notOnSchedule";
    }[];
    readonly ranks: readonly (Ranked & {
      readonly activityId: string;
      readonly timeIds: readonly string[];
    })[];
  }[];
  readonly uncovered: readonly {
    readonly camperId: string;
    readonly linkedChoiceId: string;
  }[];
  readonly linked: readonly {
    readonly id: string;
    readonly timeIds: readonly string[];
  }[];
  readonly gaps: readonly {
    readonly id: string;
    readonly divisionId: string | null;
    readonly weekday: string;
    readonly blockId: string;
    readonly why: "missing" | "closed";
  }[];
}

/** The run's choices and linked choices as they were saved. */
const savedIn = (run: Run): object => ({
  times: run.times.map((time) => ({
    id: time.key,
    day: time.day,
    dayNumber: numberedDay(time.day),
    blockId: time.blockId,
    blockName: time.blockName,
    startTime: time.startTime,
    divisionId: time.divisionId
  })),
  campers: run.campers.map((camper) => ({
    id: camper.id,
    choices: camper.choices,
    times: run.timesOf(camper).map(({ key }) => key)
  })),
  // Only a confirmed offering's linked choice is used.
  offerings: run.offerings
    .filter(({ proposed }) => !proposed)
    .map(({ id, activityId }) => ({ id, activityId })),
  linkedChoices: run.view.linkedChoices ?? []
});

/** As the door writes a camper's choices when there are none (door/elective-run.ts). */
const NONE = new Set([undefined, "", "[]"]);

/** The core gave no answer: whoever chose something can't be read, and nothing is said of the rest. */
const notRead = (run: Run) => ({
  known: false,
  of: (camperId: string) => ({
    outcome: NONE.has(run.camperById.get(camperId)?.choices?.trim())
      ? "none"
      : "unreadable",
    choices: []
  }),
  rankAt: () => null,
  uncovered: [],
  linked: new Map(),
  gaps: []
});

function read(run: Run, given: ChoicesGiven) {
  const campers = new Map(given.campers.map((one) => [one.id, one]));
  const at = (...ids: readonly string[]): string => ids.join("\0");
  const ranks = new Map(
    given.campers.flatMap(({ id, ranks: rows }) =>
      rows.flatMap(({ activityId, rank, kind, timeIds }) =>
        timeIds.map((time) => [at(id, time, activityId), { rank, kind }])
      )
    ) as [string, Ranked][]
  );
  const choices = new Map(
    (run.view.linkedChoices ?? []).map((one) => [one.id, one])
  );
  return {
    known: true,
    of: (camperId: string) => {
      const camper = campers.get(camperId);
      return {
        // Left out of the answer: not known, never "No choices" (CORE-6.1).
        outcome: camper?.read ?? "unreadable",
        choices: (camper?.choices ?? []).map(({ choice, timeId, away }) => ({
          choice,
          timeKey: timeId,
          away
        }))
      };
    },
    rankAt: (camperId: string, timeKey: string, activityId: string) =>
      ranks.get(at(camperId, timeKey, activityId)) ?? null,
    uncovered: given.uncovered,
    linked: new Map(
      given.linked.map(({ id, timeIds }) => {
        const choice = choices.get(id);
        const offering = run.offeringById.get(choice?.offeringId ?? "");
        return [id, { choice, offering, timeKeys: new Set(timeIds) }];
      })
    ),
    gaps: given.gaps
  };
}

export const chosenOf = (run: Run) => ({
  ...(run.view.linkedGiven ? read(run, run.view.linkedGiven) : notRead(run)),
  get asked() {
    return { saved: savedIn(run) };
  }
});
