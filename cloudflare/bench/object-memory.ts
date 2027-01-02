/**
 * Whether the camp's object does its work on a large camp in Cloudflare's 128 MB: its own code
 * (src/storage/kept-camp.ts) over Node's SQLite, run with the heap held to that. It saves five summers,
 * one save each, then one save as large as the address takes, and reads all in pieces; running out of memory ends it. An estimate: workerd counts
 * its memory its own way.
 *
 *   node --max-old-space-size=96 --max-semi-space-size=8 bench/object-memory.ts
 */
import { DatabaseSync } from "node:sqlite";
import { getHeapStatistics } from "node:v8";
import { gzipSync } from "node:zlib";
import { campSave, type CampToRead } from "../../screens/records/kept-camp.ts";
import { readAs } from "../../screens/records/shape.ts";
import { printOf } from "../../screens/records/setup-store.ts";
import { MOST_SAVE_BYTES } from "../../screens/records/kept-camp.ts";
import { WholeCampRows } from "../src/storage/kept-camp.ts";
import { textSent } from "../src/storage/sent.ts";
import { migrate } from "../src/storage/migrations.ts";
import { summer, wholeRows, wholeSave } from "./big-camp.ts";

const SUMMERS = 5;

const db = new DatabaseSync(":memory:");
/** As much of an object's storage as the camp's rows use. */
const storage = {
  sql: {
    exec: (query: string, ...values: (string | number)[]) => {
      let rows: Iterable<unknown> = [];
      if (/^\s*SELECT/.test(query)) {
        rows = db.prepare(query).iterate(...values);
      } else if (values.length === 0) {
        db.exec(query);
      } else {
        db.prepare(query).run(...values);
      }
      return {
        [Symbol.iterator]: () => rows[Symbol.iterator](),
        toArray: () => [...rows]
      };
    }
  },
  kv: { get: () => undefined },
  transactionSync: <T>(work: () => T): T => {
    db.exec("BEGIN");
    try {
      const done = work();
      db.exec("COMMIT");
      return done;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
} as unknown as DurableObjectStorage;

migrate(storage);
const camp = new WholeCampRows(storage);

/** A summer whole, and as much of the next one's rows as the save's address still takes. */
function fullest(from: number): Buffer {
  const body = wholeSave(from, summer(SUMMERS + 1, true)) as {
    rows: object[];
  };
  let left = MOST_SAVE_BYTES - Buffer.byteLength(JSON.stringify(body));
  for (const row of wholeRows(summer(SUMMERS + 2, true))) {
    left -= Buffer.byteLength(JSON.stringify(row)) + 1;
    if (left < 0) {
      break;
    }
    body.rows.push(row);
  }
  return Buffer.from(JSON.stringify(body));
}

let from = 0;
let largest = 0;
for (let n = 1; n <= SUMMERS + 1; n++) {
  // Made into bytes first, so what made it is gone before the object's work begins.
  const sent =
    n > SUMMERS
      ? fullest(from)
      : Buffer.from(JSON.stringify(wholeSave(from, summer(n, true))));
  largest = Math.max(largest, sent.length);
  // Packed as a page sends it, and unpacked as the object does.
  const packed = new Uint8Array(gzipSync(sent));
  const request = await textSent(packed);
  if (request === null) {
    throw new Error("too big once unpacked");
  }
  const print = await printOf(request);
  const asked = readAs(campSave, JSON.parse(request));
  if ("failure" in asked) {
    throw new Error(JSON.stringify(asked));
  }
  const saved = camp.save(asked.answer, print, {
    email: "scheduler@camp.example",
    role: "scheduler"
  });
  if ("failure" in saved) {
    throw new Error(JSON.stringify(saved));
  }
  from = saved.answer.revision;
}

let next: CampToRead["next"] = null;
let pieces = 0;
let rows = 0;
do {
  const read = camp.read({
    held: null,
    next,
    apart: false,
    counted: false,
    run: null
  });
  if ("failure" in read || "same" in read.answer) {
    throw new Error(JSON.stringify(read));
  }
  JSON.stringify(read);
  rows += read.answer.rows.length;
  pieces += 1;
  next = read.answer.next ?? null;
} while (next !== null);

console.log(
  `the object's code saved ${String(SUMMERS)} summers and one save of ${(largest / 1024 / 1024).toFixed(1)} MB, ` +
    `and read ${String(rows)} rows in ${String(pieces)} pieces ` +
    `with its heap held to ${String(Math.round(getHeapStatistics().heap_size_limit / 1024 / 1024))} MB`
);
