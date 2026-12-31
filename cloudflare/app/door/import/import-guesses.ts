/**
 * What an import guessed rather than read (Apex SetupGuesses.rememberFromPlan): one field of one row it
 * made, kept with the value it saved, so the setup screens mark it until a person looks (MEMO-8.1).
 */
import { record, typed } from "../../../../screens/records/shape.ts";
import type { CampInTab, KeptRow } from "../shared/camp.ts";
import type { Saving } from "./import-writer.ts";
import type { SetupPlan } from "./import-setup-plan.ts";
import {
  answerRow,
  bookOf,
  keptAnswer,
  nextId,
  stampOf
} from "../learned/learned-book.ts";
import { answered, part, type Ask } from "../shared/learned-core.ts";
import { questionOf, recordOf } from "../learned/learned-guesses.ts";
import type { FullSetup } from "../shared/setup-rows.ts";

interface Guess {
  readonly guess: string;
  readonly question: string;
  readonly answer: string;
}

async function valueOf(
  ask: Ask,
  call: string,
  fields: object
): Promise<string> {
  const said = await answered(ask, call, fields, record({ value: typed }));
  if ("says" in said) {
    throw new Error(`the core refused ${call}: ${said.says}`);
  }
  return said.answer.value;
}

/** An activity's who: each division and group by program and name, as the core keeps them. */
async function whoOf(
  ask: Ask,
  setup: FullSetup,
  activity: string
): Promise<string> {
  const programOf = (division: string | undefined): string =>
    setup.programs.find(
      ({ id }) => id === setup.divisions.find((d) => d.id === division)?.program
    )?.name ?? "";
  const targets = await Promise.all(
    setup.eligibilities
      .filter((one) => one.activity === activity)
      .map((one) => {
        const group = setup.groups.find(({ id }) => id === one.group);
        const division = setup.divisions.find(({ id }) => id === one.division);
        return valueOf(ask, "guessTarget", {
          program: programOf(group?.division ?? one.division ?? undefined),
          name: (group ?? division)?.name ?? ""
        });
      })
  );
  return valueOf(ask, "guessWho", { targets });
}

/** What the field guessed holds, as Shoresh remembers it; none for a field no import guesses. */
async function heldIn(
  ask: Ask,
  setup: FullSetup,
  id: string,
  field: string
): Promise<string | undefined> {
  const activity = setup.activities.find((one) => one.id === id);
  if (activity !== undefined) {
    return field === "often"
      ? valueOf(ask, "guessOften", {
          min: activity.timesPerWeekMin,
          max: activity.timesPerWeekMax,
          noMax: activity.noWeeklyMax
        })
      : field === "who"
        ? whoOf(ask, setup, id)
        : undefined;
  }
  const linked = setup.linkedChoices.find((one) => one.id === id);
  if (linked !== undefined) {
    return field === "periods"
      ? valueOf(ask, "guessPeriods", {
          times: linked.periods.map(({ weekday, timeBlock }) => ({
            weekday,
            block: setup.timeBlocks.find((one) => one.id === timeBlock)?.name
          }))
        })
      : undefined;
  }
  const location = setup.locations.find((one) => one.id === id);
  if (location !== undefined) {
    return field === "fits" ? String(location.groupsThatFit ?? "") : undefined;
  }
  const group = setup.groups.find((one) => one.id === id);
  const division = setup.divisions.find((one) => one.id === group?.division);
  // A holding record is no division: the group is in none (DIV-1.1).
  return field === "division"
    ? division === undefined || division.noDivision
      ? ""
      : division.name
    : undefined;
}

/** Each guess of a field its kind can have guessed, of a row this import made. */
export async function guessesOf(
  ask: Ask,
  { draft, keys, writer }: Saving,
  guessed: SetupPlan["guessed"]
): Promise<Guess[]> {
  const made = new Set(writer.made.map(({ id }) => id));
  const setup = draft.asSetup();
  const guesses: Guess[] = [];
  for (const { key, fields } of guessed) {
    const id = keys.of(key, "Activity", "Location", "Group", "LinkedChoice");
    const about = id === null ? undefined : recordOf(setup, id);
    if (about === undefined || !made.has(about.id)) {
      continue;
    }
    for (const field of new Set(fields)) {
      const answer = await heldIn(ask, setup, about.id, field);
      if (answer !== undefined) {
        guesses.push({
          guess: `${about.id}|${field}`,
          question: await questionOf(setup.season.id, about, field, (value) =>
            part(ask, value)
          ),
          answer
        });
      }
    }
  }
  return guesses;
}

/** Their rows, after the answers kept in the same step. */
export function guessRows(
  camp: CampInTab,
  guesses: readonly Guess[],
  answers: readonly KeptRow[],
  clock: () => Date
): KeptRow[] {
  const stamp = stampOf(clock());
  const before = [...bookOf(camp).answers(), ...answers];
  return guesses.reduce<KeptRow[]>(
    (rows, one) => [
      ...rows,
      keptAnswer(
        answerRow({
          id: nextId("learned-", [...before, ...rows]),
          ...one,
          ...stamp
        })
      )
    ],
    []
  );
}
