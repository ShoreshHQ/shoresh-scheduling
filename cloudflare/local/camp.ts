/** One made-up camp in a Worker on this computer: its addresses as a browser reaches them, and its tables. */
import type { Send } from "../../screens/records/web.ts";
import type { Failing } from "./history.ts";
import type { LocalServer } from "./server.ts";
import type { Statement, Value } from "./tables.ts";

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
  readonly reply: { readonly answer?: object };
}

/** Marks a camp's tables as made by a newer Shoresh, once it is started again. */
export const MADE_BY_NEWER: Statement = {
  query: `INSERT INTO "migration" ("step", "doneAt") VALUES (99, 'later')`,
  values: []
};

export interface LocalCamp {
  /** Asks the Worker about this camp. */
  readonly send: Send;
  /** Runs statements on its tables, all or none; throws with why when they are refused. */
  readonly run: (...statements: Statement[]) => Promise<Ran[]>;
  /** Saves the whole camp, its body as sent (screens/records/kept-camp.ts), and says what it cost in rows. */
  readonly count: (action: "keep", body: object) => Promise<Cost>;
  /** Makes the camp fail in this way from now on (history.ts); null: no longer. */
  readonly fail: (how: Failing | null) => Promise<void>;
  readonly startAt: (step: number) => Promise<void>;
  readonly restart: () => Promise<void>;
}

/**
 * Asked as the made-up owner, unless a request says otherwise. The server is read each time: a test
 * may start it again.
 */
export function localCamp(
  server: Pick<LocalServer, "url" | "headers">,
  name: string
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
    send,
    run,
    count: async (action, body) =>
      JSON.parse(await local(`count-${action}`, JSON.stringify(body))) as Cost,
    fail: async (how) => {
      await local("fail", how ?? "");
    },
    startAt: async (step) => {
      await local("start-at", String(step));
    },
    restart: async () => {
      await local("restart", "");
    }
  };
}
