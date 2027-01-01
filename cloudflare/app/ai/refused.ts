/** A no in Shoresh's words, as an AI hears it: why, and whether someone else's change is why (409). */
import { CHANGED_SINCE, type FromServer } from "../door/shared/errors.ts";

export class Refused extends Error {
  readonly status: 400 | 409;
  constructor(message: string, status: 400 | 409 = 400) {
    super(message);
    this.status = status;
  }
}

/** Someone saved it since the AI read it: nothing was done. */
export const changedSince = (said: string = CHANGED_SINCE): Refused =>
  new Refused(said, 409);

/** What a screen is told to do next; an AI has no page, and takes advice as an order (AgentRefusal). */
const ADVICE =
  / (?:(?:If you just did, r|R)eload the page\b[^.]*|Bring it back first)\./g;

/** A screen's refusal, as an AI hears it. */
export const refusedAs = (said: string): Refused =>
  new Refused(said.replace(ADVICE, ""));

const isFromServer = (error: unknown): error is FromServer =>
  typeof error === "object" && error !== null && "kind" in error;

/**
 * Why a request came to nothing, by its kind alone (API-1.177): a refusal, in its words; that no reply came,
 * so nobody can tell whether it was done; or what Shoresh can't explain, whose words are ours and never said.
 */
export function whyNot(error: unknown): Refused | "noAnswer" | "unexplained" {
  if (error instanceof Refused) {
    return error;
  }
  if (!isFromServer(error)) {
    return "unexplained";
  }
  switch (error.kind) {
    case "refused":
      return refusedAs(error.body.message);
    case "changedSince":
      return changedSince(error.body.message.replace(ADVICE, ""));
    case "noAnswer":
    case "unexplained":
      return error.kind;
  }
}
