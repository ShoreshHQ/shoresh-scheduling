/**
 * What saving setup costs in the real Worker and Durable Object in workerd, against Cloudflare's free
 * 10 ms (docs/conversion/cloudflare.md, "What it costs"): a save that can't make two fixed or
 * recurring activities clash, and ones where the core is asked whether it does (`setTimeClash`).
 * Processor time, for the benchmark's small, medium and large camps with a summer of set times.
 * Synthetic only. `npm run measure` prints it.
 */
import { generateRequest } from "../../screens/records/generate.ts";
import type {
  OpenedSetup,
  RowChange,
  SetupChange
} from "../../screens/records/setup.ts";
import {
  add,
  changeOf,
  gone,
  NO_MARK,
  open,
  put
} from "../../screens/records/test/setup-cases.ts";
import { WEEKDAYS } from "../../screens/setup/weekdays.ts";
import { localCamp } from "../local/camp.ts";
import { benchCamp } from "../local/made-up.ts";
import { firstRequest, meanCpuMs } from "../local/processes.ts";
import { deleteFolder, temporaryFolder } from "../local/program.ts";
import { startLocal } from "../local/server.ts";

const WEEKS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A summer of ten weeks: something for everyone in the first, middle and last time block, and in each
 * of the others a recurring activity each day the camp runs, for a few groups, off in one week. None
 * clash, so the core looks at all of it.
 */
function summer(setup: OpenedSetup): RowChange[] {
  const { season, programs, weeks, timeBlocks, groups } = setup;
  const [program] = programs;
  const [first] = weeks;
  if (program === undefined || first === undefined) {
    throw new Error("the made-up camp has no program or week");
  }
  const later = (date: string, days: number): string =>
    new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
  const blocks = timeBlocks
    .toSorted((a, b) => (a.startTime < b.startTime ? -1 : 1))
    .map(({ id }) => id);
  const everyone = new Set([
    0,
    Math.floor(blocks.length / 2),
    blocks.length - 1
  ]);
  const item = (id: string, timeBlock: string) => ({
    id,
    name: `Made up ${id}`,
    program: program.id,
    timeBlock,
    lastTimeBlock: null,
    length: 1,
    location: null,
    sortOrder: null
  });
  const days = WEEKDAYS.filter((day) => program.days.includes(day));
  return [
    ...setup.fixedActivities.map(({ id }) => gone("fixedActivities", id)),
    put("seasons", {
      ...season,
      endDate: later(first.endDate, 7 * (WEEKS - 1))
    }),
    ...Array.from({ length: WEEKS - 1 }, (_, i) =>
      add("weeks", {
        id: `more-${String(i)}`,
        name: `More ${String(i)}`,
        startDate: later(first.startDate, 7 * (i + 1)),
        endDate: later(first.endDate, 7 * (i + 1)),
        sortOrder: null
      })
    ),
    ...blocks.flatMap((block, b): RowChange[] =>
      everyone.has(b)
        ? [
            add("fixedActivities", {
              ...item(`fixed-${String(b)}`, block),
              earlyBlocks: null,
              earlyDay: null
            })
          ]
        : days.flatMap((day, d) => {
            const id = `recurring-${String(b)}-${String(d)}`;
            return [
              add("recurringActivities", { ...item(id, block), days: [day] }),
              ...groups
                .filter((_, g) => g % days.length === d)
                .map((group, g) =>
                  add("whoRows", {
                    id: `${id}-for-${String(g)}`,
                    recurringActivity: id,
                    electiveSet: null,
                    division: null,
                    group: group.id
                  })
                ),
              add("weekExceptions", {
                ...NO_MARK,
                id: `${id}-off`,
                week: `more-${String(d)}`,
                recurringActivity: id
              })
            ];
          })
    )
  ];
}

console.log(
  "\n| Camp | Fixed and recurring | An activity renamed, ms | A fixed activity renamed, ms | A group added and taken away, ms |"
);
console.log("|---|---|---|---|---|");
for (const size of ["small", "medium", "large"] as const) {
  const recordsIn = temporaryFolder("camp-records");
  const server = await startLocal({
    minutes: 10,
    recordsIn,
    settings: { LOCAL_PEOPLE: undefined }
  });
  try {
    const local = localCamp(server, "camp");
    const camp = benchCamp(size);
    await local.put(camp);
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
    const save = async (change: SetupChange): Promise<string> => {
      const reply = await local.setup.save(change);
      if (!("answer" in reply) || reply.answer.seen === null) {
        throw new Error(JSON.stringify(reply));
      }
      return reply.answer.seen;
    };
    const before = await open(local.setup, camp.season.id);
    await save(changeOf(before, ...summer(before)));
    const setup = await open(local.setup, camp.season.id);
    let { seen } = setup;
    let turn = 0;
    const each = (rows: (turn: number) => RowChange): Promise<number> =>
      meanCpuMs(pid, async () => {
        seen = await save(changeOf({ ...setup, seen }, rows(turn++)));
      });
    const [activity] = setup.activities;
    const [fixed] = setup.fixedActivities;
    const [group] = setup.groups;
    if (!activity || !fixed || !group) {
      throw new Error("the made-up camp lacks one");
    }
    const plain = await each((i) =>
      put("activities", { ...activity, name: `Named ${String(i)}` })
    );
    const asked = await each((i) =>
      put("fixedActivities", { ...fixed, name: `Named ${String(i)}` })
    );
    turn = 0;
    const groups = await each((i) =>
      i % 2 === 0
        ? add("groups", { ...group, id: "one-more", name: "One more" })
        : gone("groups", "one-more")
    );
    console.log(
      `| ${size} | ${String(setup.fixedActivities.length + setup.recurringActivities.length)} | ${[plain, asked, groups].map((ms) => ms.toFixed(1)).join(" | ")} |`
    );
  } finally {
    await server.stop();
    deleteFolder(recordsIn);
  }
}
