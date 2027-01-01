/** The camp as one request works on it: what the page's own screens read and save it by. */
import type { CampInTab, KeptRow } from "../door/camp.ts";
import type { Sent } from "../door/calls.ts";
import { doorOver } from "../door/door.ts";
import { hereIn, type Here, type Row } from "../door/here.ts";
import { Refused } from "./refused.ts";

export interface Opened {
  readonly here: Here;
  /** One of the screens' own calls, answered as a screen is answered. */
  readonly call: (name: string, sent: Sent) => Promise<Row>;
  /** Told the season this request is about, so its answer says which (API-1.108). */
  readonly uses: (season: string) => void;
}

export function opened(
  camp: CampInTab,
  uses: Opened["uses"] = () => undefined
): Opened {
  const door = doorOver(camp);
  return {
    here: hereIn(camp),
    uses,
    call: async (name, sent) => {
      const answer = door[name];
      if (answer === undefined) {
        throw new Error(`The door has no ${name}.`);
      }
      return (await answer(sent)) as Row;
    }
  };
}

/**
 * The same, where whatever one call next keeps, `rows` keeps with it: both, or neither. `rows` is asked at
 * that moment, and throws instead when they no longer hold.
 */
export const keepingToo = (
  { here: { camp } }: Opened,
  rows: () => readonly KeptRow[]
): Opened =>
  opened({
    ...camp,
    // What goes along with a save of setup stays the camp's own.
    alongSetup: () => undefined,
    keep: (its) => {
      camp.keep([...rows(), ...its]);
    }
  });

export type Body = Readonly<Record<string, unknown>>;

/** A field as text, "" when left out; a value that isn't text is refused (AgentFields.text). */
export function textIn(body: Body, field: string): string {
  const value = body[field] ?? "";
  if (typeof value !== "string") {
    throw new Refused(`The ${field} is text, like "${field}": "Week 2".`);
  }
  return value.trim().replace(/\s+/g, " ");
}
