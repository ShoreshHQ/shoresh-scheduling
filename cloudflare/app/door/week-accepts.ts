/**
 * The counter lines a person said are fine, kept with the week's draft (WeekAccepts, CORE-6.8): there for
 * whoever opens the week later, and gone once Generated Schedule builds it again. When a line comes back
 * because it got worse is the screen's to say; here they are only kept.
 */
import {
  id,
  list,
  orNull,
  readAs,
  record,
  text,
  whole
} from "../../../screens/records/shape.ts";
import type { CampInTab, KeptRow } from "./camp.ts";
import type { Sent } from "./calls.ts";
import { NOT_FOUND } from "./drafts.ts";
import { refusalFromServer, refuseTheRest } from "./errors.ts";
import type { Here } from "./here.ts";

const MOST_LINES = 500;
const LONGEST_LINE = 2000;
/** Schedule__c.AcceptedLines__c. */
const ROOM = 32_768;

const KIND = "acceptedLines";
/** Its key, what makes it the same line, and how far off it was. */
const line = record({
  k: text(LONGEST_LINE),
  s: orNull(text(LONGEST_LINE)),
  n: orNull(whole(0, 2_147_483_647))
});
const accepted = record({ id, lines: list(line, MOST_LINES) });
type Line = ReturnType<typeof line>;

/** The one line a screen sends, or null when it isn't one a week can keep. */
function lineSent(sent: unknown): Line | null {
  if (typeof sent !== "string" || sent.length > LONGEST_LINE) {
    return null;
  }
  try {
    const {
      k,
      s = null,
      n = null
    } = JSON.parse(sent) as Record<string, unknown>;
    const read = readAs(line, { k, s, n });
    return "answer" in read && read.answer.k.trim() !== "" ? read.answer : null;
  } catch {
    return null;
  }
}

const linesOf = (camp: CampInTab, scheduleId: unknown): readonly Line[] =>
  camp.kept(KIND, accepted).find((one) => one.id === scheduleId)?.lines ?? [];

export const acceptedLines = ({ camp }: Here, { scheduleId }: Sent): string =>
  JSON.stringify(linesOf(camp, scheduleId));

/** Keeps one more, in place of the same line; the oldest go when there are too many. Answers them all. */
export async function acceptLine(here: Here, sent: Sent): Promise<string> {
  refuseTheRest(sent, ["scheduleId", "line"]);
  const one = lineSent(sent["line"]);
  if (one === null) {
    throw refusalFromServer("That line could not be accepted.");
  }
  const draft = (await here.schedules()).find(
    ({ id, status }) => id === sent["scheduleId"] && status === "Draft"
  );
  if (draft === undefined) {
    throw refusalFromServer(NOT_FOUND);
  }
  const isSame = ({ k, s }: Line): boolean =>
    one.s === null ? k === one.k : s === one.s;
  let lines = [
    ...linesOf(here.camp, draft.id).filter((it) => !isSame(it)),
    one
  ].slice(-MOST_LINES);
  while (JSON.stringify(lines).length > ROOM) {
    lines = lines.slice(1);
  }
  here.camp.keep([{ kind: KIND, id: draft.id, row: { id: draft.id, lines } }]);
  return JSON.stringify(lines);
}

/** None accepted any more, to keep with a build (GeneratedSaves). */
export const noneAccepted = (scheduleId: string): KeptRow => ({
  kind: KIND,
  id: scheduleId,
  row: null
});
