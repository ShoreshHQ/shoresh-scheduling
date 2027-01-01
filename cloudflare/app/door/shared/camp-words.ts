/**
 * Saving the camp's words (SeasonSetupController.saveCampLabels, CampLabelSaves): all the words sent
 * or none, each only while it is as it was seen. What may be saved, and what each word becomes, is
 * the core's (`campWordsSave`); this keeps what it says, in the camp's setup with every other rule of
 * saving it, and says a refusal in Salesforce's sentence.
 */
import type {
  RowChange,
  SeasonSetup
} from "../../../../screens/records/setup.ts";
import type { DoneUnshown } from "../../../../screens/records/failure.ts";
import { OPEN_SEASON, type CampInTab } from "./camp.ts";
import {
  changedFromServer,
  refusalFromServer,
  shownAfter,
  thrown
} from "./errors.ts";
import { askerOf, type Ask } from "./learned-core.ts";
import { labelsOf, TERMS } from "./words.ts";

/** CampWordsSeen: nothing sent can be saved. */
const CANT_SAVE = "These screens can't save that.";

type Failure = Extract<
  Awaited<ReturnType<Ask>>,
  { failure: unknown }
>["failure"];

export interface Word {
  readonly term: string;
  readonly singular: string;
  readonly plural: string;
}
export interface Saves {
  readonly added: readonly Word[];
  readonly changed: readonly Word[];
  readonly removed: readonly Word[];
}
interface Moved {
  readonly term: string;
  readonly now: string;
  readonly standardWords: boolean;
}

/** CampWordsSeen.nowSaid, each joined: what a word changed by someone else is now. */
function changedSentence(moved: readonly Moved[]): string {
  const said = moved.map(({ term, now, standardWords }) => {
    const model = TERMS.find(([one]) => one === term)?.[1] ?? term;
    return `"${model}" is now ${standardWords ? "Shoresh's own, " : ""}"${now}"`;
  });
  return `Changed by someone else since you opened it: ${said.join("; ")}.`;
}

/** Why the core refused to save these words, in the screen's sentence. */
function refusal(failure: Failure): never {
  const { problem } = failure;
  if (failure.kind === "changedSince" && Array.isArray(problem?.["words"])) {
    throw changedFromServer(changedSentence(problem["words"] as Moved[]));
  }
  if (problem?.says === "bothWords") {
    const term = String(problem["term"]);
    const model = TERMS.find(([one]) => one === term)?.[1] ?? term;
    throw refusalFromServer(
      `Give "${model}" both a singular and a plural word, or clear both.`
    );
  }
  if (problem?.says === "cantSaveThat") {
    throw refusalFromServer(CANT_SAVE);
  }
  throw thrown({ kind: "unexplained" });
}

export const wordRows = ({ added, changed, removed }: Saves): RowChange[] => [
  ...added.map((row): RowChange => ({ do: "add", kind: "campWords", row })),
  ...changed.map((row): RowChange => ({
    do: "change",
    kind: "campWords",
    row
  })),
  ...removed.map(({ term }): RowChange => ({
    do: "delete",
    kind: "campWords",
    id: term
  }))
];

const isSame = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

/** What saving these words adds, changes and takes away, or the refusal thrown. */
export async function wordsSaved(
  ask: Ask,
  campWords: SeasonSetup["campWords"],
  rows: readonly Readonly<
    Partial<Record<"term" | "singular" | "plural" | "seen", unknown>>
  >[]
): Promise<Saves> {
  const reply = await ask("campWordsSave", {
    words: campWords,
    sent: rows.map(({ term, singular, plural, seen }) => ({
      term,
      singular,
      plural,
      seen
    }))
  });
  if ("failure" in reply) {
    refusal(reply.failure);
  }
  return reply.answer as Saves;
}

export async function saveCampLabels(
  camp: CampInTab,
  ask: Ask,
  sent: unknown
): Promise<ReturnType<typeof labelsOf> | DoneUnshown> {
  const rows = Array.isArray(sent) ? (sent as Record<string, unknown>[]) : [];
  const campWords = await camp.campWords();
  const saves = await wordsSaved(ask, campWords, rows);
  // Camp-wide: the words are the camp's, so the season the screens open on carries the change.
  await camp.changeSetup(
    (now) => {
      if (!isSame(now.campWords, campWords)) {
        // Changed since it was read for this save: nothing is saved over it.
        throw thrown({
          kind: "changedSince",
          problem: { says: "changedSince" }
        });
      }
      return { rows: wordRows(saves) };
    },
    { of: OPEN_SEASON, ofCamp: true }
  );
  return shownAfter(undefined, async () =>
    labelsOf({ campWords: await camp.campWords() })
  );
}

/** The camp's words as a screen asks to save them: one at a time, in turn. */
export function savingWords(
  camp: CampInTab
): (sent: unknown) => Promise<unknown> {
  const ask = askerOf(camp);
  let last: Promise<unknown> = Promise.resolve();
  return (sent) => {
    const mine = last.then(() => saveCampLabels(camp, ask, sent));
    last = mine.catch(() => undefined);
    return mine;
  };
}
