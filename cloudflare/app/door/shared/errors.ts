/** What a failed Apex call rejects with, in the shapes c/errors tells apart. */
import type {
  DoneUnshown,
  Failure
} from "../../../../screens/records/failure.ts";

export interface FromServer {
  readonly ok: false;
  /** What kind of failure it is (Apex FailureKind), for who answers anything but a screen: a screen reads the rest. */
  readonly kind: Failure["kind"];
  readonly status: number;
  readonly statusText: string;
  readonly headers: object;
  readonly body: {
    readonly message: string;
    readonly exceptionType?: string;
    readonly isUserDefinedException?: boolean;
    readonly stackTrace?: string;
  };
}

/**
 * Shoresh's own no, in its own words: the request threw, so nothing was done. `where`: for whoever
 * looks into it, never shown.
 */
export const refusalFromServer = (
  message: string,
  where = "",
  kind: FromServer["kind"] = "refused"
): FromServer => ({
  ok: false,
  kind,
  status: 500,
  statusText: "Server Error",
  headers: {},
  body: {
    message,
    exceptionType: "System.AuraHandledException",
    isUserDefinedException: false,
    stackTrace: where
  }
});

/** Salesforce's own rule on a row another names (ScreenErrors, DELETE_FAILED). */
export const stillUsed = (): FromServer =>
  refusalFromServer(
    "This can't be deleted while something else still uses it. Change that first."
  );
/** ScheduleDaySaves.CHANGED_SINCE. */
export const CHANGED_SINCE =
  "Someone else changed this schedule since you opened it. Open it again to see their changes, then make yours.";
/** Someone else's change since a person looked (Apex ChangedSinceException): nothing was done. */
export const changedFromServer = (message: string = CHANGED_SINCE) =>
  refusalFromServer(message, "", "changedSince");
/** GeneratedFrames.unreadable. */
export const UNREADABLE =
  "That change could not be read. Reload the page and try again.";

const isNothing = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  value === "" ||
  (typeof value === "object" && Object.values(value).every(isNothing));

/**
 * Refuses a save that holds anything more than what its answer keeps (`kept`), however little: saved
 * without it, it would be lost unsaid. What is there but empty is nothing.
 */
export function refuseTheRest(
  sent: Readonly<Record<string, unknown>>,
  kept: readonly string[]
): void {
  const more = Object.keys(sent).filter(
    (name) => !kept.includes(name) && !isNothing(sent[name])
  );
  if (more.length > 0) {
    console.error(`Not kept here yet: ${more.join(", ")}`);
    throw refusalFromServer(
      "Nothing was saved: this copy can't keep all of that yet.",
      more.join(", ")
    );
  }
}

/** No reply came: it may or may not have been done, so there is no exception to name. */
export const NO_REPLY: FromServer = {
  ok: false,
  kind: "noAnswer",
  status: 0,
  statusText: "",
  headers: {},
  body: { message: "Disconnected or Canceled" }
};

/** A failure of the camp's records as Apex would have thrown it. */
export function thrown(failure: Failure): FromServer {
  switch (failure.kind) {
    case "refused":
      // A rule of the camp's says why itself, in today's sentence.
      return refusalFromServer(
        failure.problem["words"] ??
          "That didn't work, and nothing was changed. Reload the page and try again.",
        [failure.problem.says, failure.problem.field ?? ""].join(" ")
      );
    case "changedSince":
      return changedFromServer(
        "Someone else changed this since you opened it. Reload the page to see it."
      );
    case "unexplained":
      return refusalFromServer(
        "That didn't work. Try again.",
        failure.code ?? "",
        "unexplained"
      );
    case "noAnswer":
      return NO_REPLY;
  }
}

/**
 * CORE-6.25, the one way every call that keeps something and then reads it back answers. `wrote` is what
 * the save itself answers, known without reading it back (undefined: it answers nothing), so there is
 * none to give before it is kept; `show` reads it back. What `show` throws is never the call's refusal:
 * the call answers done, unshown, with `wrote` as its answer. A write that then fails to be written is
 * still refused (kept.ts, `whole`).
 */
export async function shownAfter<W, S>(
  wrote: W,
  show: (wrote: W) => Promise<S>
): Promise<S | DoneUnshown> {
  try {
    return await show(wrote);
  } catch (cause) {
    return wrote === undefined
      ? { doneUnshown: true, cause }
      : { doneUnshown: true, cause, answer: wrote };
  }
}
