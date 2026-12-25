/** What a failed Apex call rejects with, in the shapes c/errors tells apart. */
import type { Failure } from "../../../screens/records/failure.ts";

export interface FromServer {
  readonly ok: false;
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
export const refusalFromServer = (message: string, where = ""): FromServer => ({
  ok: false,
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

/** No reply came: it may or may not have been done, so there is no exception to name. */
const NO_REPLY: FromServer = {
  ok: false,
  status: 0,
  statusText: "",
  headers: {},
  body: { message: "Disconnected or Canceled" }
};

/** A failure of the camp's records as Apex would have thrown it. */
export function thrown(failure: Failure): FromServer {
  switch (failure.kind) {
    case "refused":
      return refusalFromServer(
        `This copy's records refused that (${failure.problem.says}${failure.problem.field === undefined ? "" : `, ${failure.problem.field}`}).`
      );
    case "changedSince":
      return refusalFromServer("Changed by someone else since you opened it.");
    case "unexplained":
      return refusalFromServer("Shoresh couldn't tell why. Try again.");
    case "noAnswer":
      return NO_REPLY;
  }
}
