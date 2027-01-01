/** The camp as one request works on it: what the page's own screens read and save it by. */
import { isDoneUnshown } from "../../../screens/records/failure.ts";
import type { Sent } from "../door/shared/calls.ts";
import { doorOver } from "../door/door.ts";
import { hereIn, type Here, type Row } from "../door/shared/here.ts";
import type { Camps } from "./in-memory.ts";
import { Refused } from "./refused.ts";

export interface Opened {
  readonly here: Here;
  /** `Shelf.putBack`: what an AI saw is held to it (week.ts). */
  readonly putBack: string | null;
  /** One of the screens' own calls, answered as a screen is answered. */
  readonly call: (name: string, sent: Sent) => Promise<Row>;
  /** Told the season this request is about, so its answer says which (API-1.108). */
  readonly uses: (season: string) => void;
}

export function opened(
  { camp, putBack }: Pick<Camps, "camp" | "putBack">,
  uses: Opened["uses"] = () => undefined
): Opened {
  const door = doorOver(camp);
  return {
    here: hereIn(camp),
    putBack,
    uses,
    call: async (name, sent) => {
      const answer = door[name];
      if (answer === undefined) {
        throw new Error(`The door has no ${name}.`);
      }
      const got = await answer(sent);
      // It was kept on the copy alone, which is now let go: "not done" is true.
      if (isDoneUnshown(got)) {
        throw new Error("The copy's save couldn't be read back.", {
          cause: got.cause
        });
      }
      return got as Row;
    }
  };
}

export type Body = Readonly<Record<string, unknown>>;

/** A field as text, "" when left out; a value that isn't text is refused (AgentFields.text). */
export function textIn(body: Body, field: string): string {
  const value = body[field] ?? "";
  if (typeof value !== "string") {
    throw new Refused(`The ${field} is text, like "${field}": "Week 2".`);
  }
  return value.trim().replace(/\s+/g, " ");
}
