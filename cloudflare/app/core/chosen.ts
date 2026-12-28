/**
 * What the campers chose in a run, in the place of `lwc/electiveSeats/chosen.js` (app/build.ts): read by
 * the Rust core with the same reading it seats them by. Its answer came with the run (`linked-given.ts`);
 * what it is asked (`asked`) is the choices as they were saved, for it to read.
 */
import { numberedDay } from "c/dayNames";
import type {
  LinkedChoice,
  Offering,
  Run,
  RunView
} from "../../../screens/seats/reading.ts";
import type { IsStillLinked } from "../../../screens/seats/by-hand.ts";
import type { Ranked } from "../../../screens/seats/words.ts";
import type { RunGiven } from "./given.ts";

/** A run's view as the door here answers it, with what the core read (`linked-given.ts`). */
export type AnsweredView = RunView & RunGiven;
type AnsweredRun = Run<AnsweredView>;

/** A choice as it was saved, in as much as the page says of it: the day and time block it names. */
interface Choice {
  readonly d?: string | null;
  readonly p?: string | null;
}
/** Why a choice for a day and time block counts for the whole week (ELECT-2.13). */
type Away = "halfSaid" | "notOnSchedule";
interface CamperRead {
  readonly outcome: "none" | "some" | "unreadable";
  readonly choices: readonly {
    readonly choice: Choice;
    /** Null: the whole week. */
    readonly timeKey: string | null;
    readonly away?: Away | undefined;
  }[];
}
/** The linked choices that can be used, by id. */
type Linked = ReadonlyMap<
  string,
  {
    readonly choice: LinkedChoice;
    readonly offering: Offering;
    readonly timeKeys: ReadonlySet<string>;
  }
>;
/** What the core read of the choices: ids and reasons (core/engine/src/seats/saved.rs). */
export interface ChoicesGiven {
  readonly campers: readonly {
    readonly id: string;
    readonly read: "none" | "some" | "unreadable";
    readonly choices: readonly {
      readonly choice: Choice;
      readonly timeId: string | null;
      readonly away?: Away;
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
const savedIn = (run: AnsweredRun): object => ({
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
  linkedChoices: run.view.linkedChoices
});

/** As the door writes a camper's choices when there are none (door/elective-run.ts). */
const NONE = new Set([undefined, "", "[]"]);

/** What the campers chose, as `chosen.js` answers it. */
export interface Chosen {
  /** False when the core gave no answer. */
  readonly known: boolean;
  readonly of: (camperId: string) => CamperRead;
  readonly rankAt: (
    camperId: string,
    timeKey: string,
    activityId: string
  ) => Ranked | null;
  readonly uncovered: ChoicesGiven["uncovered"];
  readonly linked: Linked;
  readonly gaps: ChoicesGiven["gaps"];
}

/** The core gave no answer: whoever chose something can't be read, and nothing is said of the rest. */
const notRead = (run: AnsweredRun): Chosen => ({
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

function read(run: AnsweredRun, given: ChoicesGiven): Chosen {
  const campers = new Map(given.campers.map((one) => [one.id, one]));
  const at = (...ids: readonly string[]): string => ids.join("\0");
  const ranks = new Map(
    given.campers.flatMap(({ id, ranks: rows }) =>
      rows.flatMap(({ activityId, rank, kind, timeIds }) =>
        timeIds.map((time) => [at(id, time, activityId), { rank, kind }])
      )
    ) as [string, Ranked][]
  );
  const choices = new Map(run.view.linkedChoices.map((one) => [one.id, one]));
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
      given.linked.flatMap(({ id, timeIds }) => {
        const choice = choices.get(id);
        const offering = run.offeringById.get(choice?.offeringId ?? "");
        return choice && offering
          ? [[id, { choice, offering, timeKeys: new Set(timeIds) }]]
          : [];
      })
    ),
    gaps: given.gaps
  };
}

export const chosenOf = (run: AnsweredRun) => ({
  ...(run.view.linkedGiven ? read(run, run.view.linkedGiven) : notRead(run)),
  get asked() {
    return { saved: savedIn(run) };
  }
});

/** Whether a seat can still be this linked choice's then. Not known here, it may: the save checks it, and says so. */
export function isStillLinked(
  run: AnsweredRun,
  { linkedChoiceId, offeringId, timeKey }: Parameters<IsStillLinked>[0]
): boolean {
  const { known, linked } = chosenOf(run);
  const use = linked.get(linkedChoiceId);
  return (
    !known || (use?.offering.id === offeringId && use.timeKeys.has(timeKey))
  );
}
