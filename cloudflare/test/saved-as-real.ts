/**
 * A save to a test's stand-in for camp records, answered by the real records code (`weekRecords`,
 * screens/records/in-browser.ts) over the week the stand-in keeps, so the stand-in can't answer one
 * differently (stand-ins-answer-as-real.test.ts holds every stand-in to it).
 */
import type { Answer } from "../../screens/records/failure.ts";
import { weekRecords } from "../../screens/records/in-browser.ts";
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

export function savedAsReal(
  kept: KeptWeek
): (change: Change) => Promise<Answer<Saved>> {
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
              kept.keep({
                ...from,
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
    (request) => Promise.resolve(replyTo(request)),
    oneAtATime()
  );
  return (change) => records.save(change);
}
