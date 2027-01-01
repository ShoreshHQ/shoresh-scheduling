/** Why something wasn't answered or saved (docs/conversion/core-shape.md, section 2): data, no words. */

/** What went wrong: a fixed name, and the ids it is about. */
export interface Problem {
  readonly says: string;
  /** The part of the request that couldn't be read: a programmer's mistake, never a camp's. */
  readonly field?: string;
  readonly [about: string]: string | undefined;
}

export type Failure =
  /** Shoresh's own no. Nothing was saved. */
  | { readonly kind: "refused"; readonly problem: Problem }
  /** Someone changed it since it was read. Nothing was saved. */
  | { readonly kind: "changedSince"; readonly problem: Problem }
  /** Shoresh couldn't tell why. Nothing was saved. */
  | { readonly kind: "unexplained"; readonly code?: string }
  /**
   * No reply came, so a save may or may not have been done (API-1.126). Sending the same save
   * again is safe: done once or twice, it is the same week.
   */
  | { readonly kind: "noAnswer" };

export type Answer<T> = { readonly answer: T } | { readonly failure: Failure };

/**
 * A save the camp answered as done: its answer, or `unshown` when this page can't read it, being
 * older or newer than what it saves to. Never a failure (CORE-6.25).
 */
export type Done<T> = { readonly answer: T } | { readonly unshown: true };

/** What came of a save. */
export type Saving<T> = Done<T> | { readonly failure: Failure };

export function refused(
  says: string,
  about: Readonly<Record<string, string>> = {}
): { readonly failure: Failure } {
  return { failure: { kind: "refused", problem: { ...about, says } } };
}

export function changedSince(
  says: string,
  about: Readonly<Record<string, string>>
): { readonly failure: Failure } {
  return { failure: { kind: "changedSince", problem: { ...about, says } } };
}

/**
 * A save that was kept, whose screen then couldn't be read (CORE-6.25): the answer in place of what the
 * screen would have shown. It is done, never a failure to make it, so it has no `kind` and no words.
 */
export type DoneUnshown = Readonly<{
  doneUnshown: true;
  /** What the read threw, for the console. */
  cause: unknown;
  /** What the save itself answered (a new record's Id among it); left out when it answers nothing. */
  answer?: unknown;
}>;

export const isDoneUnshown = (answer: unknown): answer is DoneUnshown =>
  typeof answer === "object" && answer !== null && "doneUnshown" in answer;
