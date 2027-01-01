/**
 * A camp's own Shoresh as a place the AI connector works in (connect/place.js): where() and
 * ask({ api, method, fields }), answered over the camp as connect/place-salesforce.js answers over
 * Salesforce. An address not in the table is refused, never answered with something made up.
 */
import { NOT_HERE_YET } from "../door/shared/calls.ts";
import { answer, type Answered, type Change, type Read } from "./answer.ts";
import { clearCells, editCells } from "./cells.ts";
import type { Latest } from "./in-memory.ts";
import { lockCells, unlockCells } from "./locks.ts";
import type { Body } from "./opened.ts";
import { listSeasons } from "./seasons.ts";
import { undoLastChange } from "./undo.ts";
import { readWeek, WEEK_FIELDS, weekAsked } from "./week.ts";

/** The week as its screen has it; `never`: what one not built yet has none of. */
const weekRead = (never: string): Read => ({
  fields: WEEK_FIELDS,
  read: async (on, body) => readWeek(on, await weekAsked(on, body, never))
});

/** Every address answered, by its method and the name the connector asks it by. */
export const ADDRESSES: Readonly<Record<string, Read | Change>> = {
  "GET seasons": { fields: [], read: listSeasons },
  "GET week_checks": weekRead("checks"),
  "GET read_week_draft": weekRead("draft"),
  "POST schedule_cell": editCells,
  "POST move_cell": editCells,
  "POST lock_cells": lockCells,
  "POST unlock_cells": unlockCells,
  "POST clear_cells": clearCells,
  "POST undo_last_change": undoLastChange
};

export interface Asked {
  readonly api: string;
  readonly method: "GET" | "POST";
  readonly fields?: Body;
}

/** What is asked and answered crosses as JSON, as it would over the network: neither side holds the other's. */
const crossing = (value: object): Body =>
  JSON.parse(JSON.stringify(value)) as Body;

const answered = ({ status, body }: Answered) => ({
  kind: "answered" as const,
  status,
  body: JSON.stringify(body)
});

/** As connect/place-salesforce.js says it of Salesforce; `readSaid`: of a read, which changed nothing. */
const NO_ANSWER = {
  kind: "no-answer" as const,
  said: "The camp's Shoresh didn't answer just now, so Shoresh can't tell whether this was done. Try again in a moment; if it was a change, read first to see whether it went through.",
  readSaid:
    "The camp's Shoresh didn't answer just now. Nothing was changed. Try again in a moment."
};

export function placeOver(latest: Latest) {
  return {
    /** No version: this copy can't be older than the camp it is in. No camp named for the Yes yet. */
    where: () =>
      Promise.resolve({
        kind: "answered" as const,
        version: null,
        prefix: "",
        camp: () => Promise.resolve(null)
      }),
    ask: async ({ api, method, fields = {} }: Asked) => {
      const action = ADDRESSES[`${method} ${api}`];
      if (action === undefined) {
        return answered({ status: 400, body: { message: NOT_HERE_YET } });
      }
      const got = await answer(latest, api, action, crossing(fields));
      return got === null ? NO_ANSWER : answered(got);
    }
  };
}
