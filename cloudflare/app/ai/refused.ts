/** A no in Shoresh's words, as an AI hears it: why, and whether someone else's change is why (409). */
import { CHANGED_SINCE, type FromServer } from "../door/errors.ts";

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
const ADVICE = / (?:Reload the page\b[^.]*|Bring it back first)\./g;

/** The door's own no as an AI's; null for anything that isn't one (no reply came, or a mistake of ours). */
export function refusalIn(error: unknown): Refused | null {
  if (error instanceof Refused) {
    return error;
  }
  const { ok, status, body } = error as Partial<FromServer>;
  if (ok !== false || status === 0 || body === undefined) {
    return null;
  }
  return body.message === CHANGED_SINCE
    ? changedSince()
    : new Refused(body.message.replace(ADVICE, ""));
}
