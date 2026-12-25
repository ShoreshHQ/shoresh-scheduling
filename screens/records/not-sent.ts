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
export async function whyNotSent(
  response: Response,
  hasSignIn = true
): Promise<Failure> {
  // Where there is no sign-in (the open trial), a redirect is only a reply that isn't ours.
  if (hasSignIn && isSentToSignIn(response)) {
    return refused("signInNeeded").failure;
  }
  const reply: unknown = await response.json().catch(() => null);
  return (isFields(reply) ? failureIn(reply) : null) ?? NO_ANSWER.failure;
}
