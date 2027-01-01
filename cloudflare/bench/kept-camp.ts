/**
 * What a large camp costs (bench/big-camp.ts, every other name Hebrew), measured on this computer's
 * Worker: saving and opening one summer and several, the rows each elective action writes, how much
 * memory workerd takes, and the largest row its tables take.
 *
 *   node bench/kept-camp.ts        five summers
 *   node bench/kept-camp.ts 8
 *
 * The times are this computer's, and workerd here holds to neither Cloudflare's 128 MB nor its CPU time:
 * only a camp put online can say those.
 */
import type { KeptCampRow } from "../../screens/records/kept-camp.ts";
import type { Send } from "../../screens/records/web.ts";
import { localCamp, type LocalCamp } from "../local/camp.ts";
import { memoryOf, workerdsOf } from "../local/processes.ts";
import { deleteFolder, temporaryFolder } from "../local/program.ts";
import { startLocal } from "../local/server.ts";
// First of the app's: it says where the app's `c/` names are.
import "../test/app-doors.ts";
import { summer, wholeSave, type Summer } from "./big-camp.ts";

const { openWebShelf } = await import("../app/door/web-shelf.ts");

const SUMMERS = Number(process.argv[2] ?? 5);
const mb = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const seconds = (since: number): string =>
  `${((performance.now() - since) / 1000).toFixed(2)} s`;

const recordsIn = temporaryFolder("camp-measure");
const server = await startLocal({
  minutes: 10,
  recordsIn,
  settings: { LOCAL_PEOPLE: undefined }
});

/** Runs `work`, with the most memory workerd held while it ran. */
async function watched<T>(work: () => Promise<T>): Promise<[T, number]> {
  const pids = workerdsOf(server.pid);
  let most = memoryOf(pids);
  const look = setInterval(() => {
    most = Math.max(most, memoryOf(pids));
  }, 20);
  try {
    return [await work(), most];
  } finally {
    clearInterval(look);
  }
}

async function save(local: LocalCamp, body: string): Promise<number> {
  const response = await local.send(`${server.url}/camp/save`, {
    method: "POST",
    body
  });
  const reply = (await response.json()) as { answer?: { revision: number } };
  if (reply.answer === undefined) {
    throw new Error(`not saved: ${JSON.stringify(reply)}`);
  }
  return reply.answer.revision;
}

async function opened(local: LocalCamp): Promise<string> {
  const sizes: number[] = [];
  const send: Send = async (address, init) => {
    const response = await local.send(address, init);
    sizes.push((await response.clone().arrayBuffer()).byteLength);
    return response;
  };
  const since = performance.now();
  const [shelf, memory] = await watched(() => openWebShelf(server.url, send));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  return (
    `opened in ${seconds(since)}: ${String(shelf.had?.rows.length ?? 0)} rows, ` +
    `${mb(total)} in ${String(sizes.length)} replies, the largest ${mb(Math.max(...sizes))}; ` +
    `workerd held at most ${mb(memory)}`
  );
}

/** The rows each action writes, as Cloudflare counts them: the first summer's first week. */
async function actions(one: Summer): Promise<void> {
  const local = localCamp(server, "actions");
  let from = 0;
  let saves = 0;
  const week = (rows: readonly KeptCampRow[]): KeptCampRow[] =>
    rows.filter(({ bundle, id }) =>
      `${bundle ?? ""} ${id}`.includes("week-1-s1")
    );
  for (const [name, rows] of [
    ["Import (the summer's campers and choices)", one.imported],
    ["Assign (one week)", week(one.assigned)],
    ["Finalize (one week)", week(one.finalized)],
    ["Clear (one week)", week(one.cleared)]
  ] as const) {
    const body = { from, saveId: `save-${String(++saves)}`, camp: null, rows };
    const done = await local.count("keep", body);
    if (done.reply.answer === undefined) {
      throw new Error(`${name}: ${JSON.stringify(done.reply)}`);
    }
    from = (done.reply.answer as { revision: number }).revision;
    console.log(
      `${name}: ${mb(Buffer.byteLength(JSON.stringify(body)))} sent, ` +
        `${String(done.rowsWritten)} rows written, ${String(done.rowsRead)} read`
    );
  }
}

/** Whether a row of this size is stored here. */
async function takes(local: LocalCamp, bytes: number): Promise<string> {
  try {
    await local.run(
      { query: `CREATE TABLE IF NOT EXISTS "big" ("text" TEXT)`, values: [] },
      {
        query: `INSERT INTO "big" VALUES (printf('%.*c', ?, 'x'))`,
        values: [bytes]
      }
    );
    return "stored";
  } catch (error) {
    return /too big|TOOBIG/i.test(String(error))
      ? "refused as too big"
      : String(error);
  }
}

try {
  const local = localCamp(server, "measured");
  console.log(`workerd at rest holds ${mb(memoryOf(workerdsOf(server.pid)))}`);
  let from = 0;
  for (let n = 1; n <= SUMMERS; n++) {
    const body = JSON.stringify(wholeSave(from, summer(n, true)));
    const since = performance.now();
    const [revision, memory] = await watched(() => save(local, body));
    from = revision;
    console.log(
      `summer ${String(n)}: saved whole, ${mb(Buffer.byteLength(body))}, in ${seconds(since)}; ` +
        `workerd held at most ${mb(memory)}`
    );
    if (n === 1 || n === SUMMERS) {
      console.log(`${String(n)} summer(s): ${await opened(local)}`);
    }
  }
  await actions(summer(1, true));
  const probe = localCamp(server, "probe");
  for (const size of [1.9, 2.5, 7.9, 8.5]) {
    console.log(
      `a ${String(size)} MB row here: ${await takes(probe, size * 1024 * 1024)}`
    );
  }
} finally {
  await server.stop();
  deleteFolder(recordsIn);
}
