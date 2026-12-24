/**
 * The Worker as it runs on a developer's computer: src/worker.ts, plus a door straight to a camp's
 * tables (`/local/...`), which puts the made-up camp in and lets the tests break things. Never
 * uploaded: wrangler.jsonc names src/worker.ts, which has none of this in it.
 *
 * `x-local-camp` names which made-up camp a request is about, so each test has its own.
 */
import type { Change, WhatToRead } from "../../screens/records/records.ts";
import { CampWeeks } from "../src/camp-week.ts";
import { Camp } from "../src/camp.ts";
import { core } from "../src/engine.ts";
import { migrate } from "../src/migrations.ts";
import worker, { type Env } from "../src/worker.ts";
import type { Statement } from "./tables.ts";

class LocalCamp extends Camp {
  /** Runs these in order, all or none, and gives back each one's rows and what it cost. */
  run(statements: string): string {
    const { sql } = this.ctx.storage;
    return this.ctx.storage.transactionSync(() => {
      sql.exec("PRAGMA defer_foreign_keys = ON");
      return JSON.stringify(
        (JSON.parse(statements) as Statement[]).map(({ query, values }) => {
          const cursor = sql.exec(query, ...values);
          const rows = cursor.toArray();
          return {
            rows,
            rowsRead: cursor.rowsRead,
            rowsWritten: cursor.rowsWritten
          };
        })
      );
    });
  }

  /** The rows a request reads and writes, as Cloudflare counts them, doing it as Camp does. */
  count(action: string, request: string): string {
    const { storage } = this.ctx;
    const cursors: { rowsRead: number; rowsWritten: number }[] = [];
    const counted = {
      sql: {
        exec: (query: string, ...values: unknown[]) => {
          const cursor = storage.sql.exec(query, ...values);
          cursors.push(cursor);
          return cursor;
        }
      },
      transactionSync: <T>(work: () => T) => storage.transactionSync(work)
    } as unknown as DurableObjectStorage;
    const weeks = new CampWeeks(counted, core);
    const asked: unknown = JSON.parse(request);
    const reply =
      action === "read"
        ? weeks.read(asked as WhatToRead)
        : weeks.save(asked as Change, {
            email: "scheduler@example.com",
            role: "scheduler"
          });
    return JSON.stringify({
      reply,
      rowsRead: cursors.reduce((sum, { rowsRead }) => sum + rowsRead, 0),
      rowsWritten: cursors.reduce(
        (sum, { rowsWritten }) => sum + rowsWritten,
        0
      ),
      bytesKept: storage.sql.databaseSize
    });
  }

  /** Empties the camp, its tables as they were at this step (src/migrations.ts). */
  async startAt(step: number): Promise<void> {
    await this.ctx.storage.deleteAll();
    migrate(this.ctx.storage, step);
  }

  /** Stops the camp as a restart would: its next request starts it again. */
  restart(): void {
    this.ctx.abort("restarted by a test");
  }
}

interface LocalEnv extends Env {
  readonly CAMP: DurableObjectNamespace<LocalCamp>;
}

async function local(
  action: string,
  request: Request,
  camp: DurableObjectStub<LocalCamp>
): Promise<Response> {
  switch (action) {
    case "run":
      return new Response(await camp.run(await request.text()));
    case "count-read":
    case "count-save":
      return new Response(
        await camp.count(action.slice("count-".length), await request.text())
      );
    case "start-at":
      await camp.startAt(Number(await request.text()));
      return new Response("done");
    case "restart":
      // The call that stops it never hears back.
      await Promise.resolve(camp.restart()).catch(() => undefined);
      return new Response("done");
    default:
      return new Response("no such local action", { status: 404 });
  }
}

export { LocalCamp as Camp };

export default {
  async fetch(request, env) {
    const camp = env.CAMP.getByName(
      request.headers.get("x-local-camp") ?? "camp"
    );
    const { pathname } = new URL(request.url);
    if (env.RUNS_ON === "this computer" && pathname.startsWith("/local/")) {
      try {
        return await local(pathname.slice("/local/".length), request, camp);
      } catch (error) {
        return new Response(String(error), { status: 500 });
      }
    }
    return worker.fetch(request, {
      ...env,
      CAMP: { getByName: () => camp } as unknown as Env["CAMP"]
    });
  }
} satisfies ExportedHandler<LocalEnv>;
