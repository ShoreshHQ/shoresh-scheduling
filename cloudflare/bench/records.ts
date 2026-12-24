/**
 * What opening and saving a week costs, in the real Worker and Durable Object in workerd, against
 * Cloudflare's free limits (docs/conversion/cloudflare.md, "What it costs"): rows read and written,
 * bytes, and processor time, for the benchmark's small, medium and large camps. Synthetic only.
 *
 * `npm run measure` prints it. Fails when a save's rows pass what is written down there: that
 * doesn't depend on the machine, as time does.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { generateRequest, whyOfKept } from "../../screens/records/generate.ts";
import type {
  CampWeek,
  Change,
  OpenedWeek
} from "../../screens/records/records.ts";
import { localCamp } from "../local/camp.ts";
import { benchCamp } from "../local/made-up.ts";
import { firstRequest, meanCpuMs } from "../local/processes.ts";
import { deleteFolder } from "../local/program.ts";
import { SCHEDULER, startLocal } from "../local/server.ts";
import { answerTo, generated } from "../test/engine.ts";

/** A save writes the week's own row and one for each of its days. */
const MOST_WRITTEN = 1 + 5;

const kb = (value: object): string =>
  (JSON.stringify(value).length / 1024).toFixed(1);

/** Who asks: the last of a list this long, read again for each request. */
const LISTED = 20;

/** Every other cell locked, so a save asks the core's lock gate about every row. */
function halfLocked(camp: CampWeek): CampWeek {
  return {
    ...camp,
    schedule: {
      ...camp.schedule,
      days: camp.schedule.days.map((day) => ({
        ...day,
        locks: day.groups.map(() =>
          day.blocks.map((_, b) => (b % 2 === 0 ? "1" : "")).join(",")
        )
      }))
    }
  };
}

/** The middle time of a few goes, in ms, in this Node: a guide to size, not the Worker's own time. */
function inNodeMs(ask: string): string {
  answerTo(ask);
  const times = Array.from({ length: 5 }, () => {
    const from = performance.now();
    answerTo(ask);
    return performance.now() - from;
  }).sort((a, b) => a - b);
  return (times[2] ?? NaN).toFixed(1);
}

console.log(
  "\n| Camp | Cells | Request | Rows read | Rows written | Sent KB | Answered KB | Each, ms | When the camp was asleep, ms |"
);
console.log("|---|---|---|---|---|---|---|---|---|");
const checks: string[] = [];
const nothing: string[] = [];
let most = 0;
for (const size of ["small", "medium", "large"] as const) {
  for (const locked of [false, true]) {
    const camp = locked ? halfLocked(benchCamp(size)) : benchCamp(size);
    const recordsIn = mkdtempSync(path.join(tmpdir(), "camp-records-"));
    const server = await startLocal({
      minutes: 10,
      recordsIn,
      settings: { LOCAL_PEOPLE: undefined }
    });
    const asScheduler = {
      ...server.headers,
      "cf-access-jwt-assertion": server.access.signIn(SCHEDULER)
    };
    try {
      const local = localCamp(
        { url: server.url, headers: asScheduler },
        "camp"
      );
      await local.put(camp);
      await local.run(
        ...Array.from({ length: LISTED }, (_, i) => ({
          query: `INSERT INTO "person" VALUES (?, 'scheduler')`,
          values: [i === 0 ? SCHEDULER : `person-${String(i)}@camp.example`]
        }))
      );
      // A week built there, only to tell which workerd is the Worker's own: the rest is too quick.
      const { pid } = await firstRequest(server, async () => {
        await (
          await fetch(`${server.url}/week`, {
            method: "POST",
            headers: server.headers,
            body: generateRequest(benchCamp("large"), 1)
          })
        ).arrayBuffer();
      });
      const week = {
        what: "week",
        season: camp.season.id,
        program: camp.program.id,
        week: camp.week.id
      } as const;
      const read = async (): Promise<OpenedWeek> => {
        const reply = await local.records.read(week);
        if ("failure" in reply) {
          throw new Error(JSON.stringify(reply));
        }
        return reply.answer;
      };
      const opened = await read();
      const changes = [1, 2].map((option) => generated(opened, option));
      let { seen } = opened;
      let turn = 0;
      const next = (): Change => {
        const change = changes[turn++ % 2];
        if (change === undefined) {
          throw new Error("no week to save");
        }
        return { ...change, seen };
      };
      const save = async (): Promise<void> => {
        const reply = await local.records.save(next());
        if ("failure" in reply) {
          throw new Error(JSON.stringify(reply));
        }
        ({ seen } = reply.answer);
      };
      if (!locked) {
        for (const [who, headers] of [
          ["signed out", {}],
          ["the owner, whom no list is read for", server.headers],
          [`one of a list of ${String(LISTED)}`, asScheduler]
        ] as const) {
          const ms = await meanCpuMs(pid, async () => {
            await (
              await fetch(`${server.url}/nowhere`, { headers })
            ).arrayBuffer();
          });
          nothing.push(`| ${size} | ${who} | ${ms.toFixed(1)} |`);
        }
      }
      const cells = camp.schedule.days.reduce(
        (sum, { blocks, groups }) => sum + blocks.length * groups.length,
        0
      );
      const line = async (
        action: "read" | "save",
        send: () => Promise<void>
      ): Promise<void> => {
        const each = await meanCpuMs(pid, send);
        const starting = await meanCpuMs(pid, async () => {
          await local.restart();
          await send();
        });
        const body = action === "read" ? week : next();
        const cost = await local.count(action, body);
        seen = cost.reply.answer?.seen ?? seen;
        most = Math.max(most, cost.rowsWritten);
        const name = `${action === "read" ? "Open" : "Save"}${locked ? ", half locked" : ""}`;
        console.log(
          `| ${size} | ${String(cells)} | ${name} | ${String(cost.rowsRead)} | ${String(cost.rowsWritten)} | ${kb(body)} | ${kb(cost.reply)} | ${each.toFixed(1)} | ${starting.toFixed(1)} |`
        );
        if (action === "save" && !locked) {
          const now = await read();
          checks.push(
            `| ${size} | ${inNodeMs(whyOfKept(now) ?? "")} | ${inNodeMs(generateRequest(now, 1))} | ${(cost.bytesKept / 1024).toFixed(0)} |`
          );
        }
      };
      if (!locked) {
        await line("read", async () => {
          await read();
        });
      }
      await line("save", save);
    } finally {
      await server.stop();
      deleteFolder(recordsIn);
    }
  }
}
console.log(
  `\nEach is asked by one of a list of ${String(LISTED)}, whose rows are read too and not counted above. "Asleep" counts two: one puts it to sleep.\n\nOf each, a request that asks for nothing:\n\n| Camp | Asked by | Each, ms |\n|---|---|---|\n${nothing.join("\n")}`
);
console.log(
  "\nThe core's own work on a week as saved, in Node on this machine, and the camp's size kept:\n"
);
console.log("| Camp | Every rule checked, ms | Built again, ms | Kept, KB |");
console.log("|---|---|---|---|");
console.log(checks.join("\n"));

if (most > MOST_WRITTEN) {
  console.error(
    `\nA save wrote ${String(most)} rows, over the ${String(MOST_WRITTEN)} it should`
  );
  process.exitCode = 1;
}
