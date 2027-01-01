/**
 * How long a person waits for a large camp (bench/big-camp.ts): opening it, and each press that saves,
 * from the press to its answer, split into the page's own work, the line, and the camp's Worker. The line
 * is made slower here by the bytes it carries; a real Chrome's opening is bench/speed-chrome.ts's.
 *
 *   node bench/speed.ts            one summer and five, five runs each, the middle one said
 *   EDGE=0 node bench/speed.ts     as if Cloudflare didn't compress what the camp answers
 *
 * Replies are counted compressed, as Cloudflare's own edge says it sends JSON; what a page sends is
 * counted as it is sent, since nothing but the page could make it smaller.
 */
import { gzipSync } from "node:zlib";
import type { KeptCampRow } from "../../screens/records/kept-camp.ts";
import type { Send } from "../../screens/records/web.ts";
import { localCamp, type LocalCamp } from "../local/camp.ts";
import { deleteFolder, temporaryFolder } from "../local/program.ts";
import { startLocal } from "../local/server.ts";
// First of the app's: it says where the app's `c/` names are.
import {
  answerWith,
  ask,
  doorOver,
  hereIn,
  OPEN_SEASON,
  ownCampOver,
  rootsSeats
} from "../test/app-doors.ts";
import { atTheSet, LINES, middle, type Line } from "./lines.ts";
import { summer, wholeSave, type Summer } from "./big-camp.ts";

const { openWebShelf } = await import("../app/door/web-shelf.ts");

const RUNS = Number(process.env["RUNS"] ?? 5);
const IS_COMPRESSED = process.env["EDGE"] !== "0";

interface Took {
  readonly all: number;
  /** Sending and receiving, and there and back. */
  readonly line: number;
  /** The Worker and the camp's storage. */
  readonly camp: number;
  readonly sent: number;
  readonly came: number;
  readonly asks: number;
}

/** A line that carries so much a second each way, as a `Send`, and what was waited for on it. */
function over(line: Line, local: LocalCamp) {
  let [linePart, campPart, counting, sent, came, asks] = [0, 0, 0, 0, 0, 0];
  let isFree = { up: 0, down: 0 };
  /** One thing at a time each way, so two at once share it. */
  const carry = async (way: "up" | "down", bytes: number): Promise<void> => {
    const now = performance.now();
    const ms = line[way] === null ? 0 : (bytes * 8) / (line[way] * 1000);
    const until = Math.max(now, isFree[way]) + ms;
    isFree = { ...isFree, [way]: until };
    const wait = until - now + line.ms / 2;
    if (wait > 0.5) {
      await new Promise((done) => setTimeout(done, wait));
    }
    linePart += performance.now() - now;
  };
  const send: Send = async (address, init) => {
    const body = init.body as string | Uint8Array<ArrayBuffer>;
    const bytes = Buffer.byteLength(body);
    asks += 1;
    sent += bytes;
    await carry("up", bytes);
    const since = performance.now();
    const response = await local.send(address, init);
    const reply = Buffer.from(await response.arrayBuffer());
    campPart += performance.now() - since;
    // Cloudflare's own work, done beside the camp's: not waited for here.
    const packing = performance.now();
    const size = IS_COMPRESSED ? gzipSync(reply).length : reply.length;
    counting += performance.now() - packing;
    came += size;
    await carry("down", size);
    return new Response(reply, {
      status: response.status,
      headers: response.headers
    });
  };
  return {
    send,
    timed: async <T>(work: () => Promise<T>): Promise<[T, Took]> => {
      [linePart, campPart, counting, sent, came, asks] = [0, 0, 0, 0, 0, 0];
      const since = performance.now();
      const done = await work();
      const all = performance.now() - since - counting;
      return [done, { all, line: linePart, camp: campPart, sent, came, asks }];
    }
  };
}

const recordsIn = temporaryFolder("camp-speed");
const server = await startLocal({
  minutes: 60,
  recordsIn,
  settings: { LOCAL_PEOPLE: undefined }
});

async function seeded(name: string, summers: number): Promise<LocalCamp> {
  const local = localCamp(server, name);
  let from = 0;
  for (let n = 1; n <= summers; n++) {
    const response = await local.send(`${server.url}/camp/save`, {
      method: "POST",
      body: JSON.stringify(wholeSave(from, atTheSet(summer(n, true))))
    });
    const reply = (await response.json()) as { answer?: { revision: number } };
    if (reply.answer === undefined) {
      throw new Error(`not saved: ${JSON.stringify(reply)}`);
    }
    from = reply.answer.revision;
  }
  return local;
}

type Times = Map<string, Took[]>;

/** One person's page, from opening it to the last of its saves, in the summer's week `n`. */
async function visit(
  local: LocalCamp,
  line: Line,
  one: Summer,
  n: number,
  times: Times
): Promise<void> {
  const wire = over(line, local);
  const noted = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
    const [done, took] = await wire.timed(work);
    times.set(name, [...(times.get(name) ?? []), took]);
    return done;
  };
  const camp = await noted("Open the camp", async () => {
    const opened = ownCampOver(await openWebShelf(server.url, wire.send));
    await opened.seasons();
    return opened;
  });
  answerWith(doorOver(camp));
  await noted("  then Roots' elective seats", async () => {
    const here = hereIn(camp);
    await camp.whole(async () =>
      rootsSeats(here, await here.setup(OPEN_SEASON))
    );
  });
  const week = `week-${String(n)}`;
  const run = `run-${week}-s1`;
  const locked = (await ask("GeneratedScheduleController.getInputs", {
    programId: "program",
    weekId: week
  })) as { revision: string };
  const group = one.weeks[0]?.days[0]?.groups[0]?.id;
  const [day] = one.weeks.find((its) => its.week === week)?.days ?? [];
  await noted("Lock a cell", () =>
    ask("GeneratedScheduleController.setLocks", {
      scheduleId: `generated-program-${week}`,
      changes: [
        {
          action: "Lock",
          dateValue: day?.date,
          groupId: group,
          blockId: day?.blocks[0]?.id
        }
      ],
      revision: locked.revision
    })
  );
  await noted("Open a week's seats", () =>
    ask("ElectiveSeatsController.openRun", { runId: run })
  );
  const draft = (await noted("Change Seats", () =>
    ask("ElectiveSeatsController.startNewVersion", { runId: run })
  )) as { run: { id: string }; revision: number };
  const seats = one.assigned.flatMap(({ bundle, row }) => {
    const its = row as Record<string, string | null>;
    return bundle === run && its["group"] !== null
      ? [
          {
            camperId: its["camper"],
            day: its["date"],
            blockId: its["timeBlock"],
            offeringId: its["offering"],
            linkedChoiceId: null
          }
        ]
      : [];
  });
  const assigned = (await noted("Assign a week", () =>
    ask("ElectiveSeatsController.assignSeats", {
      request: JSON.stringify({
        runId: draft.run.id,
        revision: draft.revision,
        seats,
        dropped: [],
        closedOfferingIds: []
      })
    })
  )) as { revision: number; seats: object[] };
  if (assigned.seats.length !== seats.length || seats.length < 1000) {
    throw new Error(`seated ${String(assigned.seats.length)}`);
  }
  await noted("Finalize a week", () =>
    ask("ElectiveSeatsController.finalizeRun", {
      runId: draft.run.id,
      revision: assigned.revision
    })
  );
  // What an Import of a summer's choices keeps, without its sheet: reading that is the page's alone.
  const rows = summer(50 + n, true).imported.map(
    ({ kind, id, row }: KeptCampRow) => ({ kind, id, row })
  );
  await noted("Save an Import of a summer", () =>
    camp.whole(() => {
      camp.keep(rows);
      return Promise.resolve();
    })
  );
}

const s = (ms: number): string => (ms / 1000).toFixed(2).padStart(6);
const kb = (bytes: number): string =>
  `${(bytes / 1024).toFixed(0).padStart(6)} KB`;

try {
  const one = atTheSet(summer(1, true));
  for (const summers of [1, 5]) {
    for (const line of LINES) {
      const times: Times = new Map();
      for (let n = 1; n <= RUNS; n++) {
        // A camp of its own each time: an Import adds to it.
        const name = `${line.name}-${String(summers)}-${String(n)}`;
        const local = await seeded(name.replace(/\W+/g, "-"), summers);
        await visit(local, line, one, n, times);
      }
      console.log(
        `\n${String(summers)} summer(s), ${line.name}, ${String(RUNS)} runs, the middle one` +
          `\n${"".padEnd(30)}  all s (from  to)    page   line   camp       sent       came  asks`
      );
      for (const [name, took] of times) {
        const of = (part: (one: Took) => number): number =>
          middle(took.map(part));
        const all = took.map((each) => each.all);
        console.log(
          `${name.padEnd(30)} ${s(of((each) => each.all))} (${s(Math.min(...all)).trim()} ${s(Math.max(...all)).trim()})` +
            ` ${s(of((each) => each.all - each.line - each.camp))} ${s(of((each) => each.line))} ${s(of((each) => each.camp))}` +
            `  ${kb(of((each) => each.sent))}  ${kb(of((each) => each.came))}  ${String(of((each) => each.asks))}`
        );
      }
    }
  }
} finally {
  await server.stop();
  deleteFolder(recordsIn);
}
