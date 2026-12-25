/**
 * The made-up camp this tab holds: the week through the trial's own records
 * (`recordsInThisBrowser`), and beside them the one thing of setup this page can change, a group's
 * name. Both stay across a reload and go when the tab closes.
 */
import { recordsInThisBrowser } from "../../../screens/records/in-browser.ts";
import {
  campWeek,
  type CampRecords,
  type CampWeek
} from "../../../screens/records/records.ts";
import { readAs } from "../../../screens/records/shape.ts";

export interface CampInTab {
  /** The camp as it is now, names and all; its week is not the built one (`records` has that). */
  readonly setup: () => Promise<CampWeek>;
  readonly records: CampRecords;
  readonly renameGroup: (id: string, name: string) => void;
}

const LONGEST_WAIT = 15_000;
const WEEK = "app-week";
const NAMES = "app-group-names";

function namesKept(tab: Storage): Map<string, string> {
  try {
    const kept: unknown = JSON.parse(tab.getItem(NAMES) ?? "[]");
    return new Map(
      (Array.isArray(kept) ? (kept as unknown[]) : []).filter(
        (pair): pair is [string, string] =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          pair.every((part) => typeof part === "string")
      )
    );
  } catch {
    return new Map();
  }
}

export function campInThisTab(file: string, tab: Storage): CampInTab {
  let there: Promise<CampWeek> | undefined;
  const names = namesKept(tab);
  const got = async (): Promise<CampWeek> => {
    // Too long is a refusal like any other: the screen says so, with its own Try again.
    const reply = await fetch(file, {
      credentials: "omit",
      signal: AbortSignal.timeout(LONGEST_WAIT)
    });
    const read = reply.ok ? readAs(campWeek, await reply.json()) : null;
    if (read === null || "failure" in read) {
      throw new Error("the camp didn't come");
    }
    return read.answer;
  };
  const setup = async (): Promise<CampWeek> => {
    there ??= got().catch((error: unknown) => {
      there = undefined;
      throw error;
    });
    const camp = await there;
    const named = <T extends { readonly id: string; readonly name: string }>(
      list: readonly T[]
    ): T[] =>
      list.map((one) => ({ ...one, name: names.get(one.id) ?? one.name }));
    return {
      ...camp,
      groups: named(camp.groups),
      schedule: {
        ...camp.schedule,
        // A week says setup's names as they are now (WEEK-6.21).
        days: camp.schedule.days.map((day) => ({
          ...day,
          groups: named(day.groups)
        }))
      }
    };
  };
  return {
    setup,
    records: recordsInThisBrowser(setup, {
      read: () => tab.getItem(WEEK),
      write: (text) => {
        tab.setItem(WEEK, text);
      }
    }),
    renameGroup(id, name) {
      const next = new Map(names).set(id, name);
      // Kept first: a tab that can't keep it refuses, and nothing has changed.
      tab.setItem(NAMES, JSON.stringify([...next]));
      names.set(id, name);
    }
  };
}
