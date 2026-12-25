/**
 * What an import guessed rather than read (Apex SetupGuesses.rememberFromPlan): one field of one row it
 * made, kept with the value it saved, so the setup screens mark it until a person looks (MEMO-8.1).
 */
import type { CampInTab, KeptRow } from "./camp.ts";
import type { Saving } from "./import-writer.ts";
import type { SetupPlan } from "./import-setup-plan.ts";
import {
  answerRow,
  bookOf,
  keptAnswer,
  nextId,
  stampOf
} from "./learned-book.ts";
import type { Ask } from "./learned-core.ts";
import { questionOf, recordsNow } from "./learned-guesses.ts";

interface Guess {
  readonly guess: string;
  readonly question: string;
  readonly answer: string;
}

/** Each guess of a field its kind can have guessed, of a row this import made. */
export async function guessesOf(
  ask: Ask,
  { draft, keys, writer }: Saving,
  guessed: SetupPlan["guessed"]
): Promise<Guess[]> {
  const made = new Set(writer.made.map(({ id }) => id));
  const fieldsOf = new Map(
    guessed.flatMap(({ key, fields }) => {
      const id = keys.of(key, "Activity", "Location", "Group");
      return id !== null && made.has(id) ? [[id, fields] as const] : [];
    })
  );
  const records = await recordsNow(
    ask,
    draft.asSetup(),
    new Set(fieldsOf.keys())
  );
  const guesses: Guess[] = [];
  for (const [id, record] of records) {
    for (const field of new Set(fieldsOf.get(id))) {
      const answer = record.values[field];
      if (answer !== undefined) {
        guesses.push({
          guess: `${id}|${field}`,
          question: await questionOf(ask, draft.now.season.id, record, field),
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
