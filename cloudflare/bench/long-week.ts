/**
 * What a save costs as a week gets bigger, in the real Worker and Durable Object in workerd: how much is
 * sent, and the processor time, of which Cloudflare's free plan allows 10 ms a request
 * (docs/conversion/cloudflare.md, "What it costs"). Synthetic only. `npm run measure` prints it.
 */
import { asSent } from "../../screens/records/sent.ts";
import type { Change, OpenedWeek } from "../../screens/records/records.ts";
import { localCamp } from "../local/camp.ts";
import {
  campOfSize,
  everyCellChanged,
  filled,
  LONGEST,
  undone
} from "../local/long-week.ts";
import { firstRequest, meanCpuMs } from "../local/processes.ts";
import { deleteFolder, temporaryFolder } from "../local/program.ts";
import { startLocal } from "../local/server.ts";

const never = (): never => {
  throw new Error("two changes were given");
};
const kb = (value: object): string =>
  (JSON.stringify(value).length / 1024).toFixed(0);

console.log(
  "\n| Groups | Time blocks | Days | A save of | Sent KB | Each, ms | Of that, the Worker in front of the camp's records, ms |\n|---|---|---|---|---|---|---|"
);
for (const size of [
  { groups: 22, timeBlocks: 8, days: 5 },
  { groups: 60, timeBlocks: 10, days: 5 },
  { groups: 60, timeBlocks: 10, days: 14 },
  { groups: 22, timeBlocks: 8, days: 56 },
  LONGEST
]) {
  const recordsIn = temporaryFolder("camp-records");
  const server = await startLocal({ minutes: 10, recordsIn });
  try {
    const camp = campOfSize(size);
    const local = localCamp(server, "camp");
    await local.put(camp);
    const read = async (): Promise<OpenedWeek> => {
      const reply = await local.records.read({
        what: "week",
        season: camp.season.id,
        program: camp.program.id,
        week: camp.week.id
      });
      if ("failure" in reply) {
        throw new Error(JSON.stringify(reply));
      }
      return reply.answer;
    };
    const saved = async (change: Change): Promise<void> => {
      const reply = await local.records.save(change);
      if ("failure" in reply) {
        throw new Error(JSON.stringify(reply));
      }
    };
    const first = await read();
    // The Worker's own workerd is the one that works at this.
    const { pid } = await firstRequest(server, async () => {
      for (let n = 1; n <= 20; n += 1) {
        await saved({ ...filled(first, n), seen: (await read()).seen });
      }
    });
    /** Two changes in turn, each putting back what the other did. */
    const row = async (what: string, both: Change[]): Promise<void> => {
      let { seen } = await read();
      let turn = 0;
      const ms = await meanCpuMs(pid, async () => {
        for (const change of both.slice(turn, turn + 1)) {
          const reply = await local.records.save({ ...change, seen });
          if (!("answer" in reply)) {
            throw new Error(JSON.stringify(reply));
          }
          ({ seen } = reply.answer);
        }
        turn = 1 - turn;
      });
      if (turn === 1) {
        await saved({ ...(both[1] ?? both[0] ?? never()), seen });
      }
      // As much text, which the camp's records refuse at its first letter: all but their own work.
      const sent = "x".padEnd(
        JSON.stringify(asSent(both[0] ?? never())).length
      );
      const inFront = await meanCpuMs(pid, async () => {
        const reply = await local.send(`${server.url}/records/save`, {
          method: "POST",
          body: sent
        });
        if (reply.status !== 400) {
          throw new Error(await reply.text());
        }
        await reply.arrayBuffer();
      });
      console.log(
        `| ${String(size.groups)} | ${String(size.timeBlocks)} | ${String(size.days)} | ${what} | ${kb(asSent(both[0] ?? never()))} | ${ms.toFixed(1)} | ${inFront.toFixed(1)} |`
      );
    };
    await row("the whole week, built", [filled(first, 30), filled(first, 31)]);
    const edit = everyCellChanged(await read());
    await row("every cell by hand, or its Undo", [edit, undone(edit)]);
  } finally {
    await server.stop();
    deleteFolder(recordsIn);
  }
}
