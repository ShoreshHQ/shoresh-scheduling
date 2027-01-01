/**
 * Telling a reply that isn't Shoresh's own from one that is: shared by what asks the camp's records
 * (`web.ts`) and what asks for Shoresh's own files (the page's background worker). It reaches no
 * records itself, so a page that keeps its records elsewhere can use it.
 */
import { refused, type Failure, type Problem } from "./failure.ts";

/** No reply came, so whether anything was done can't be known. */
export const NO_ANSWER: { readonly failure: Failure } = {
  failure: { kind: "noAnswer" }
};

export function isFields(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isProblem(value: unknown): value is Problem {
  return (
    isFields(value) &&
    typeof value["says"] === "string" &&
    Object.values(value).every((about) => typeof about === "string")
  );
}

/** Whether this is Cloudflare's own page once the free account's requests for the day are used up. */
export const isOutOfRequests = (said: string): boolean =>
  /^\s*error code: 1027\b/.test(said);

/**
 * What a page says once a day's limit of the free account is reached: it ends at midnight UTC, said in
 * the person's own time. `isOnlyRead`: nothing was to be changed, so nothing is said of that.
 */
export function dayLimitSays(now: number, isOnlyRead = false): string {
  const day = 86_400_000;
  const again = new Date((Math.floor(now / day) + 1) * day);
  const at = again.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit"
  });
  const unchanged = isOnlyRead ? "" : ", so nothing was changed";
  return `Your camp has reached today's limit on Cloudflare's free account${unchanged}. It works again at ${at}.`;
}

/** A reply's failure, or null when what came isn't one of Shoresh's: a gateway's own page. */
export function failureIn(reply: Record<string, unknown>): Failure | null {
  const failure = reply["failure"];
  if (!isFields(failure)) {
    return null;
  }
  const { kind, problem, code } = failure;
  if ((kind === "refused" || kind === "changedSince") && isProblem(problem)) {
    return { kind, problem };
  }
  if (kind === "unexplained") {
    return typeof code === "string" ? { kind, code } : { kind };
  }
  return null;
}

/** Nothing of Shoresh's sends a page elsewhere: the camp's sign-in does, once it has ended. */
export function isSentToSignIn({ status, type }: Response): boolean {
  return type === "opaqueredirect" || (status >= 300 && status < 400);
}

/** Why one of Shoresh's own files didn't come, from the reply that came instead of it. */
export async function whyNotSent(response: Response): Promise<Failure> {
  if (isSentToSignIn(response)) {
    return refused("signInNeeded").failure;
  }
  const reply: unknown = await response.json().catch(() => null);
  return (isFields(reply) ? failureIn(reply) : null) ?? NO_ANSWER.failure;
}
