/** Made-up camps in the real Worker and Durable Object, each test with its own. */
import type {
  CampWeek,
  Day,
  WhatToRead
} from "../../screens/records/records.ts";
import { localCamp, type LocalCamp } from "../local/camp.ts";
import { deleteFolder, temporaryFolder } from "../local/program.ts";
import { startLocal, type LocalServer } from "../local/server.ts";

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
    camp: () => localCamp(now, `camp-${String(++made)}`),
    campNamed: (name) => localCamp(now, name),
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
