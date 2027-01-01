/** A made-up camp kept as the preview keeps one: in the tab (screens/records/in-browser.ts). */
import assert from "node:assert/strict";
import {
  recordsInThisBrowser,
  type AskCore,
  type Keeping
} from "../../screens/records/in-browser.ts";
import type {
  CampRecords,
  CampWeek,
  OpenedWeek
} from "../../screens/records/records.ts";
import { replyTo } from "./engine.ts";
import { weekOf } from "./place.ts";

/** The core, which a page has in a background worker. */
export const inNode: AskCore = (request) => Promise.resolve(replyTo(request));

/** What a browser's tab keeps, and what it forgets when the tab closes. */
export function tab(): Keeping & { text: string | null } {
  const kept = { text: null as string | null };
  return {
    read: () => kept.text,
    write: (text) => {
      kept.text = text;
    },
    get text() {
      return kept.text;
    }
  };
}

export async function openedIn(
  records: CampRecords,
  camp: CampWeek
): Promise<OpenedWeek> {
  const read = await records.read(weekOf(camp));
  assert.ok("answer" in read, JSON.stringify(read));
  return read.answer;
}

/** A tab of its own holding this camp, and that camp opened. */
export async function put(
  camp: CampWeek
): Promise<{ records: CampRecords; opened: OpenedWeek }> {
  const records = recordsInThisBrowser(
    () => Promise.resolve(camp),
    tab(),
    inNode
  );
  return { records, opened: await openedIn(records, camp) };
}
