/**
 * Where the page's records are, and which week it opens. This is the real page's: the camp's own
 * Worker, and the week the address names. The open trial builds another file in its place
 * (`trial/where.ts`, build/trial.ts), so nothing here can be reached from it.
 */
import type { CampRecords, WhatToRead } from "../../screens/records/records.ts";
import { recordsOnTheWeb } from "../../screens/records/web.ts";

export interface Opening {
  /** The camp's records. The ones kept in a browser ask the page's own core what is locked. */
  readonly records: (
    askCore: (request: string) => Promise<string>
  ) => CampRecords;
  readonly what: WhatToRead;
  /** Where the page's own files are, from the page: its core, and the worker that runs it. */
  readonly files: string;
}

/** Whether a file sent elsewhere means the camp's sign-in ended. The open trial has none. */
export const HAS_SIGN_IN = true;

export function opening(): Opening {
  const asked = new URLSearchParams(location.search);
  return {
    // The page is at the base path, with a / at its end (src/page/page.ts).
    records: () =>
      recordsOnTheWeb(new URL(".", location.href).href.slice(0, -1)),
    files: "",
    what: {
      what: "week",
      season: asked.get("season") ?? "",
      program: asked.get("program") ?? "",
      week: asked.get("week") ?? ""
    }
  };
}
