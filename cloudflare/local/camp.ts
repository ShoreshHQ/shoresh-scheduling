/** One made-up camp in a Worker on this computer: its records as a browser reaches them, and its tables. */
import type {
  CampRecords,
  CampWeek,
  Change,
  WhatToRead
} from "../../screens/records/records.ts";
import { asSent } from "../../screens/records/sent.ts";
import type { CampSetup } from "../../screens/records/setup.ts";
import {
  recordsOnTheWeb,
  setupOnTheWeb,
  type Send
} from "../../screens/records/web.ts";
import type { LocalServer } from "./server.ts";
import { statementsFor, type Statement, type Value } from "./tables.ts";

export interface Ran {
  readonly rows: Record<string, Value>[];
  readonly rowsRead: number;
  readonly rowsWritten: number;
}

export interface Cost {
  readonly rowsRead: number;
  readonly rowsWritten: number;
  /** The whole camp's size on disk after it. */
  readonly bytesKept: number;
  readonly reply: { readonly answer?: { readonly seen: string } };
}

export interface LocalCamp {
  readonly records: CampRecords;
  readonly setup: CampSetup;
  /** Asks the Worker about this camp. */
  readonly send: Send;
  /** Runs statements on its tables, all or none; throws with why when they are refused. */
  readonly run: (...statements: Statement[]) => Promise<Ran[]>;
  readonly put: (camp: CampWeek) => Promise<void>;
  /**
   * Does a read or a save, and says what it cost in rows. `keep` is a whole camp's save, its body as
   * sent (screens/records/kept-camp.ts).
   */
  readonly count: (
    action: "read" | "save" | "keep",
    body: WhatToRead | Change | object
  ) => Promise<Cost>;
  readonly startAt: (step: number) => Promise<void>;
  readonly restart: () => Promise<void>;
}

/**
 * Asked as the made-up owner, unless a request says otherwise. The server is read each time: a test
 * may start it again. `basePath` is where the Worker lives, when not at `/`.
 */
export function localCamp(
  server: Pick<LocalServer, "url" | "headers">,
  name: string,
  basePath = ""
): LocalCamp {
  const { url } = server;
  const send: Send = (address, init) => {
    const headers = new Headers({
      ...server.headers,
      ...Object.fromEntries(new Headers(init.headers))
    });
    headers.set("x-local-camp", name);
    return fetch(address, { ...init, headers });
  };
  const local = async (action: string, body: string): Promise<string> => {
    const response = await send(`${url}/local/${action}`, {
      method: "POST",
      body
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(text);
    }
    return text;
  };
  const run = async (...statements: Statement[]): Promise<Ran[]> =>
    JSON.parse(await local("run", JSON.stringify(statements))) as Ran[];
  return {
    records: recordsOnTheWeb(url + basePath, send),
    setup: setupOnTheWeb(url + basePath, send),
    send,
    run,
    put: async (camp) => {
      await run(...statementsFor(camp));
    },
    count: async (action, body) =>
      JSON.parse(
        await local(
          `count-${action}`,
          JSON.stringify(action === "save" ? asSent(body as Change) : body)
        )
      ) as Cost,
    startAt: async (step) => {
      await local("start-at", String(step));
    },
    restart: async () => {
      await local("restart", "");
    }
  };
}
