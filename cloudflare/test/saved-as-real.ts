/**
 * A save to a test's stand-in for camp records, answered by the real records code (`weekRecords`,
 * screens/records/in-browser.ts) over the week the stand-in keeps, so the stand-in can't answer one
 * differently (stand-ins-answer-as-real.test.ts holds every stand-in to it).
 */
import { isDeepStrictEqual } from "node:util";
import type { Answer } from "../../screens/records/failure.ts";
import { weekRecords, type AskCore } from "../../screens/records/in-browser.ts";
import { oneAtATime } from "../../screens/records/one-at-a-time.ts";
import type { CampWeek, Change, Saved } from "../../screens/records/records.ts";
import { replyTo } from "./engine.ts";

/** The week a stand-in keeps: its camp, its setup's and week's numbers, and where a save goes. */
export interface KeptWeek {
  readonly week: () => CampWeek;
  readonly setup: () => number;
  readonly revision: () => number;
  readonly keep: (week: CampWeek) => void;
}

const atOnce: AskCore = (request) => Promise.resolve(replyTo(request));

/**
 * The real code looks at the week, may ask the core, then keeps what it made. The week kept is the
 * stand-in's as it is then, so a setup changed meanwhile stays; a schedule changed meanwhile would be
 * written over, and the save fails saying so (the real code's catch would call it no answer).
 */
export function savedAsReal(
  kept: KeptWeek,
  askCore: AskCore = atOnce
): (change: Change) => Promise<Answer<Saved>> {
  let overwrote: Error | null = null;
  const records = weekRecords(
    () =>
      Promise.resolve(() => {
        const from = kept.week();
        const { option, notes, days } = from.schedule;
        return {
          answer: {
            from,
            setup: String(kept.setup()),
            now: { rev: kept.revision(), option, notes, days },
            keep: (next) => {
              const now = kept.week();
              if (!isDeepStrictEqual(now.schedule, from.schedule)) {
                overwrote = new Error(
                  "the week changed while the core was asked: this save would write over it"
                );
                throw overwrote;
              }
              kept.keep({
                ...now,
                schedule: {
                  option: next.option,
                  notes: next.notes,
                  days: [...next.days]
                }
              });
            }
          }
        };
      }),
    askCore,
    oneAtATime()
  );
  return async (change) => {
    const reply = await records.save(change);
    if (overwrote !== null) {
      const found = overwrote;
      overwrote = null;
      throw found;
    }
    return reply;
  };
}
