/**
 * What opening and saving a week costs, in the real Worker and Durable Object in workerd, against
 * Cloudflare's free limits (docs/conversion/cloudflare.md, "What it costs"): rows read and written,
 * bytes, and processor time, for the benchmark's small, medium and large camps. Synthetic only.
 *
 * `npm run measure` prints it. Fails when a save's rows pass what is written down there: that
 * doesn't depend on the machine, as time does.
 */
import { performance } from "node:perf_hooks";
import { generateRequest, whyOfKept } from "../../screens/records/generate.ts";
import type {
  CampWeek,
  Change,
  OpenedWeek,
  Run
} from "../../screens/records/records.ts";
import { asSent } from "../../screens/records/sent.ts";
import { locksIn, slotsIn } from "../../screens/records/slots.ts";
import { localCamp } from "../local/camp.ts";
import { benchCamp } from "../local/made-up.ts";
import { firstRequest, meanCpuMs } from "../local/processes.ts";
import { deleteFolder, temporaryFolder } from "../local/program.ts";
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

/** The same week in a season with a second program, which has one swim at a place of this one's. */
function besideAnother(camp: CampWeek): CampWeek {
  const [day] = camp.schedule.days;
  const [block] = day?.blocks ?? [];
  const [place] = camp.locations;
  if (day === undefined || block === undefined || place === undefined) {
    throw new Error("the camp has no day, time block or place to share");
  }
  const { startTime, endTime } = block;
  return {
    ...camp,
    otherPrograms: [
      {
        date: day.date,
        startTime,
        endTime,
        locationId: place.id,
        activityId: null,
        groups: 1,
        names: ["Teen Swim"]
      }
    ]
  };
}

/** One cell changed in every group's first day, as an elective set does, and its Undo: the most of it. */
function byHandAndBack(opened: OpenedWeek): Change[] {
  const { season, program, week, seen, activities, schedule } = opened;
  const [day] = schedule.days;
  if (day === undefined) {
    throw new Error("the week has no days");
  }
  const there = day.groups.flatMap(({ id: group }, g): Run[] => {
    const slots = slotsIn(day, g);
    const locks = locksIn(day, g);
    const b = slots.findIndex(
      (slot, at) =>
        !slot.startsWith("^") &&
        slots[at + 1]?.startsWith("^") !== true &&
        locks[at] === false
    );
    const [was, block] = [slots[b], day.blocks[b]];
    const other = activities.find(({ id }) => `A:${id}` !== was);
    return was === undefined || block === undefined || other === undefined
      ? []
      : [
          {
            date: day.date,
            group,
            timeBlocks: [block.id],
            before: [was],
            after: [`A:${other.id}`],
            locked: ["" as const],
            leaves: null
          }
        ];
  });
  const back = there.map((run) => ({
    ...run,
    before: run.after,
    after: run.before,
    locked: ["2" as const],
    leaves: ["" as const]
  }));
  return [there, back].map((runs) => ({
    what: "handEdit",
    season: season.id,
    program: program.id,
    week: week.id,
    seen,
    runs,
    items: activities.map(({ id, name }) => ({ kind: "A", id, name }))
  }));
}

/** One group locked in all its days, and unlocked. */
function lockedAndBack({
  season,
  program,
  week,
  seen,
  groups
}: OpenedWeek): Change[] {
  return [true, false].map((lock) => ({
    what: "locks",
    season: season.id,
    program: program.id,
    week: week.id,
    seen,
    lock,
    date: null,
    group: groups[0]?.id ?? "",
    timeBlock: null
  }));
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
const beside: string[] = [];
let most = 0;
for (const size of ["small", "medium", "large"] as const) {
  for (const locked of [false, true]) {
    const camp = locked ? halfLocked(benchCamp(size)) : benchCamp(size);
    const recordsIn = temporaryFolder("camp-records");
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
      const holding = async (
        name: string,
        holds: CampWeek
      ): Promise<ReturnType<typeof localCamp>> => {
        const made = localCamp({ url: server.url, headers: asScheduler }, name);
        await made.put(holds);
        await made.run(
          ...Array.from({ length: LISTED }, (_, i) => ({
            query: `INSERT INTO "person" VALUES (?, 'scheduler')`,
            values: [i === 0 ? SCHEDULER : `person-${String(i)}@camp.example`]
          }))
        );
        return made;
      };
      const local = await holding("camp", camp);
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
      let changes: Change[] = [1, 2].map((option) => generated(opened, option));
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
        if (!("answer" in reply)) {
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
        send: () => Promise<void>,
        what = action === "read" ? "Open" : "Save"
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
        const name = `${what}${locked ? ", half locked" : ""}`;
        console.log(
          `| ${size} | ${String(cells)} | ${name} | ${String(cost.rowsRead)} | ${String(cost.rowsWritten)} | ${kb(body.what === "week" ? body : asSent(body))} | ${kb(cost.reply)} | ${each.toFixed(1)} | ${starting.toFixed(1)} |`
        );
        if (what === "Save" && !locked) {
          const now = await read();
          checks.push(
            `| ${size} | ${inNodeMs(whyOfKept(now))} | ${inNodeMs(generateRequest(now, 1))} | ${(cost.bytesKept / 1024).toFixed(0)} |`
          );
        }
      };
      if (!locked) {
        await line("read", async () => {
          await read();
        });
        const two = await holding("two-programs", besideAnother(camp));
        const openTwo = async (): Promise<void> => {
          const reply = await two.records.read(week);
          if ("failure" in reply || reply.answer.otherPrograms.length !== 1) {
            throw new Error(JSON.stringify(reply));
          }
        };
        await openTwo();
        const { rowsRead } = await two.count("read", week);
        // Turn about, so a machine that speeds up or slows down does it to both.
        const times: [number, number][] = [];
        for (let i = 0; i < 3; i += 1) {
          times.push([
            await meanCpuMs(pid, async () => {
              await read();
            }),
            await meanCpuMs(pid, openTwo)
          ]);
        }
        const middle = (at: 0 | 1): string =>
          (times.map((one) => one[at]).sort((a, b) => a - b)[1] ?? NaN).toFixed(
            1
          );
        beside.push(
          `| ${size} | ${String(rowsRead)} | ${middle(0)} | ${middle(1)} |`
        );
      }
      await line("save", save);
      for (const [what, both] of [
        ["Change by hand", byHandAndBack],
        ["Lock or Unlock", lockedAndBack]
      ] as const) {
        const now = await read();
        ({ seen } = now);
        changes = both(now);
        turn = 0;
        await line("save", save, what);
        if (turn % 2 === 1) {
          await save(); // Put back.
        }
      }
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
  `\nOpened in a season of one program, and of two that share a place:\n\n| Camp | Rows read with two | One, ms | Two, ms |\n|---|---|---|---|\n${beside.join("\n")}`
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
