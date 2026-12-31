/** Made-up camps in the real Worker and Durable Object, each test with its own. */
import type {
  CampWeek,
  Day,
  WhatToRead
} from "../../screens/records/records.ts";
import { saysByHand } from "../../screens/records/slots.ts";
import type { CampUnderTest } from "../../screens/records/test/cases.ts";
import { recordsOnTheWeb } from "../../screens/records/web.ts";
import { localCamp, type LocalCamp } from "../local/camp.ts";
import { benchCamp } from "../local/made-up.ts";
import { deleteFolder, temporaryFolder } from "../local/program.ts";
import { startLocal, type LocalServer } from "../local/server.ts";
import { generated } from "./engine.ts";

export interface Place {
  readonly server: () => LocalServer;
  readonly camp: () => LocalCamp;
  readonly campNamed: (name: string) => LocalCamp;
  /** Kills workerd outright, as a crash does, and starts it again on the same records. */
  readonly crash: (kill: () => void) => Promise<void>;
  readonly stop: () => Promise<void>;
}

/** The Worker, keeping its records in a folder of its own that goes when it stops. */
export async function startPlace(
  basePath?: string,
  settings: Readonly<Record<string, string>> = {}
): Promise<Place> {
  const recordsIn = temporaryFolder("camp-records");
  const start = (port?: number): Promise<LocalServer> =>
    startLocal({
      minutes: 15,
      recordsIn,
      settings: { LOCAL_PEOPLE: undefined, ...settings },
      ...(basePath !== undefined && { basePath }),
      ...(port !== undefined && { port })
    });
  let server = await start();
  let made = 0;
  const now = {
    get url() {
      return server.url;
    },
    get headers() {
      return server.headers;
    }
  };
  return {
    server: () => server,
    camp: () => localCamp(now, `camp-${String(++made)}`, basePath),
    campNamed: (name) => localCamp(now, name, basePath),
    crash: async (kill) => {
      const port = Number(new URL(server.url).port);
      kill();
      await server.stop();
      server = await start(port);
    },
    stop: async () => {
      await server.stop();
      deleteFolder(recordsIn);
    }
  };
}

/** What to read for the one week a made-up camp has. */
export function weekOf(camp: CampWeek): WhatToRead {
  return {
    what: "week",
    season: camp.season.id,
    program: camp.program.id,
    week: camp.week.id
  };
}

function firstDayOf(camp: CampWeek): Day {
  const [day] = camp.schedule.days;
  if (day === undefined) {
    throw new Error("the made-up camp has no days");
  }
  return day;
}

/** Locks one cell of the week's first group on its first day, by where it is in the day. */
export function lockCell(camp: CampWeek, block: number): CampWeek {
  const day = firstDayOf(camp);
  const locks = day.groups.map((_, g) =>
    day.blocks.map((_block, b) => (g === 0 && b === block ? "1" : "")).join(",")
  );
  return {
    ...camp,
    schedule: {
      ...camp.schedule,
      days: [{ ...day, locks }, ...camp.schedule.days.slice(1)]
    }
  };
}

/** The small made-up camp, as the shared cases want one (screens/records/test/cases.ts). */
export async function campUnderTest(place: Place): Promise<CampUnderTest> {
  const local = place.camp();
  const camp = benchCamp("small");
  await local.put(camp);
  const { url } = place.server();
  return {
    week: weekOf(camp),
    records: local.records,
    repliesLost: recordsOnTheWeb(url, async (address, init) => {
      await (await local.send(address, init)).arrayBuffer();
      throw new TypeError("the line dropped");
    }),
    unreachable: recordsOnTheWeb("http://127.0.0.1:1"),
    built: generated,
    mark: async (d, group, marks) => {
      const day = camp.schedule.days[d];
      await local.run({
        query: `UPDATE "scheduleDay" SET "locks" = ?, "format" = ? WHERE "date" = ?`,
        values: [
          JSON.stringify(
            day?.groups.map((_, g) =>
              day.blocks
                .map((_block, b) => (g === group ? (marks[b] ?? "") : ""))
                .join(",")
            )
          ),
          marks.some((mark) => saysByHand(mark)) ? 2 : 1,
          day?.date ?? ""
        ]
      });
    },
    setLunch: async (periods = 1) => {
      const day = firstDayOf(camp);
      await local.run({
        query: `UPDATE "scheduleDay" SET "items" = ?, "rows" = ? WHERE "date" = ?`,
        values: [
          JSON.stringify([{ kind: "F", id: "lunch", name: "Lunch" }]),
          JSON.stringify(
            day.groups.map((_, g) =>
              day.blocks
                .map((_block, b) =>
                  g === 0 && b === 1
                    ? "1"
                    : g === 0 && b > 1 && b < 1 + periods
                      ? "^"
                      : ""
                )
                .join(",")
            )
          ),
          day.date
        ]
      });
    },
    changeSetup: async () => {
      await local.run(
        {
          query: `UPDATE "activity" SET "name" = "name" || ' <b>&amp;"' WHERE "season" = ?`,
          values: [camp.season.id]
        },
        {
          query: `UPDATE "season" SET "revision" = "revision" || '!' WHERE "id" = ?`,
          values: [camp.season.id]
        }
      );
    }
  };
}
