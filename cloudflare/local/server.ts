/**
 * Starts the Worker on this computer: wrangler's local mode, which runs it in workerd, the
 * program Cloudflare itself runs Workers in. Needs no account and no sign-in.
 */
import { once } from "node:events";
import { createServer, type Server } from "node:net";
import path from "node:path";
import { buildCarried } from "../build/carried.ts";
import { buildTrial } from "../build/trial.ts";
import { startAccess, type LocalAccess } from "./access.ts";
import { startProgram } from "./program.ts";

const FOLDER = path.resolve(import.meta.dirname, "..");
export const WRANGLER = path.join(
  FOLDER,
  "node_modules/wrangler/bin/wrangler.js"
);

/**
 * This computer's settings, less any Cloudflare sign-in: nothing here needs an account. Out go
 * Cloudflare's own settings, and the login `wrangler login` saves: wrangler looks for that in the
 * home folder, so it is given an empty one.
 */
const EMPTY_HOME = path.join(FOLDER, ".wrangler/home");
const NO_SIGN_IN = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !/^(CLOUDFLARE|CF)_/.test(name)
    )
  ),
  HOME: EMPTY_HOME,
  USERPROFILE: EMPTY_HOME,
  XDG_CONFIG_HOME: EMPTY_HOME
};

/** Wrangler's own settings: it reports nothing, and asks the internet for nothing. */
export const QUIET_ENV: NodeJS.ProcessEnv = {
  ...NO_SIGN_IN,
  WRANGLER_SEND_METRICS: "false",
  WRANGLER_SEND_ERROR_REPORTS: "false",
  WRANGLER_HIDE_BANNER: "true",
  WRANGLER_LOG_PATH: path.join(FOLDER, ".wrangler/logs"),
  CLOUDFLARE_CF_FETCH_ENABLED: "false",
  CI: "true"
};

export interface LocalServer {
  readonly url: string;
  /** Where workerd's inspector listens (bench/measure.ts reads the memory in use there). */
  readonly inspectorPort: number;
  readonly pid: number;
  /** The stand-in for Cloudflare Access in front of it. */
  readonly access: LocalAccess;
  /** What Shoresh's own page sends with a request, signed in as the made-up owner. */
  readonly headers: Readonly<Record<string, string>>;
  /** Everything the Worker and wrangler have logged so far. */
  readonly log: () => string;
  readonly stop: () => Promise<void>;
}

export interface Options {
  /** Stops by itself after this long, so a forgotten one never stays running. */
  readonly minutes: number;
  readonly port?: number;
  /** False starts it as wrangler alone would, without saying it runs on this computer. */
  readonly saysWhereItRuns?: boolean;
  /** Where on its site it lives; wrangler.jsonc's own when left out. */
  readonly basePath?: string;
  /**
   * The folder its records are kept in, to start it again on them. Left out, `npm run dev`'s own
   * (.wrangler/state); a test gives a new one.
   */
  readonly recordsIn?: string;
  /** The Worker as it would be uploaded (src/worker.ts), without this folder's stand-ins. */
  readonly asUploaded?: boolean;
  /** Signs the made-up owner in on every request that isn't signed in, as Access would. */
  readonly signsOwnerIn?: boolean;
  /**
   * Settings to give it instead of these; undefined leaves one out. Without LOCAL_PEOPLE, the list
   * of people is the one the camp keeps, as online.
   */
  readonly settings?: Readonly<Record<string, string | undefined>>;
}

/**
 * Everyone here is made up. `helper` has a role Shoresh doesn't know. The owner is listed as less
 * than an admin, and `look` has more kept than Shoresh's list shows.
 */
export const OWNER = "owner@camp.example";
export const SCHEDULER = "scheduler@camp.example";
const PEOPLE = [
  { email: "Owner@Camp.Example", role: "scheduler" },
  { email: "admin@camp.example", role: "admin" },
  { email: SCHEDULER, role: "scheduler" },
  { email: "look@camp.example", role: "scheduler", note: "made up" },
  { email: "helper@camp.example", role: "helper" },
  { email: "twice@camp.example", role: "scheduler" },
  { email: "Twice@camp.example", role: "admin" }
];

/** How often it is started before giving up, when other programs keep taking its ports. */
export const TRIES = 5;

/** How long the last of what it said is waited for once it has ended, in ms. */
const LAST_WORDS = 2000;

/** Holds a port that was free. */
async function holdPort(): Promise<{ port: number; server: Server }> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("no free port");
  }
  return { port: address.port, server };
}

/** Two ports free just now, both held until both are picked, so they are never the same. */
async function freePorts(): Promise<[number, number]> {
  const first = await holdPort();
  const second = await holdPort();
  for (const { server } of [first, second]) {
    await new Promise((done) => server.close(done));
  }
  return [first.port, second.port];
}

/**
 * `wrangler dev` with these arguments, once it says it is ready; it stops by itself after `minutes`.
 * `beforeStop` runs when it stops after it was ready, whichever way; one that never got ready leaves
 * that to the caller, who may start it again. Only local/server.ts gets past
 * only-local.ts (STARTED_BY).
 */
async function wrangler(
  args: readonly string[],
  minutes: number,
  beforeStop: () => void
): Promise<{
  child: ReturnType<typeof startProgram>["child"];
  stop: () => Promise<void>;
  log: () => string;
}> {
  const program = startProgram(
    process.execPath,
    [WRANGLER, "dev", ...args],
    {
      cwd: FOLDER,
      // only-local.ts lets this one build go on.
      env: { ...QUIET_ENV, STARTED_BY: "local/server.ts" },
      stdio: ["ignore", "pipe", "pipe"]
    },
    "SIGTERM"
  );
  const { child } = program;
  const stop = async (): Promise<void> => {
    clearTimeout(limit);
    beforeStop();
    await program.stop();
  };
  const limit = setTimeout(() => void stop(), minutes * 60_000);

  let said = "";
  let running = true;
  await new Promise<void>((resolve, reject) => {
    const hear = (text: string): void => {
      said += text;
      if (running && said.includes("Ready on")) {
        resolve();
      }
    };
    child.stdout?.setEncoding("utf8").on("data", hear);
    child.stderr?.setEncoding("utf8").on("data", hear);
    child.once("error", reject);
    child.once("exit", () => {
      running = false;
      clearTimeout(limit);
      // What it said last may still be on its way; one it started could keep that from ending.
      const failed = (): void => {
        reject(new Error(`The Worker did not start:\n${said}`));
      };
      child.once("close", failed);
      setTimeout(failed, LAST_WORDS).unref();
    });
  }).catch(async (error: unknown) => {
    clearTimeout(limit);
    await program.stop();
    throw error;
  });
  child.once("exit", beforeStop);
  return { child, stop, log: () => said };
}

export async function startLocal(options: Options): Promise<LocalServer> {
  await buildCarried();
  // Before any port is picked, so that it can't be given one of them.
  const access = await startAccess();
  // Wrangler listens on a port only after it is let go here, so another program may take it first.
  for (let tries = 1; ; tries++) {
    try {
      const [first, second] = await freePorts();
      const port = options.port ?? first;
      const inspectorPort = second === port ? first : second;
      return await startOn(port, inspectorPort, access, options);
    } catch (error) {
      if (
        options.port !== undefined ||
        tries === TRIES ||
        !String(error).includes("Address already in use")
      ) {
        access.stop();
        throw error;
      }
    }
  }
}

async function startOn(
  port: number,
  inspectorPort: number,
  access: LocalAccess,
  options: Options
): Promise<LocalServer> {
  const settings: Record<string, string | undefined> = {
    RUNS_ON: options.saysWhereItRuns === false ? undefined : "this computer",
    BASE_PATH: options.basePath,
    ACCESS_TEAM_DOMAIN: access.team,
    ACCESS_AUD: access.audience,
    OWNER_EMAIL: OWNER,
    LOCAL_KEYS: access.url,
    LOCAL_PEOPLE: JSON.stringify(PEOPLE),
    LOCAL_SIGN_IN:
      options.signsOwnerIn === true
        ? access.signIn(OWNER, options.minutes * 60)
        : undefined,
    ...options.settings
  };
  const vars = Object.entries(settings).flatMap(([name, value]) =>
    value === undefined ? [] : ["--var", `${name}:${value}`]
  );
  const records =
    options.recordsIn === undefined ? [] : ["--persist-to", options.recordsIn];
  const { child, stop, log } = await wrangler(
    [
      options.asUploaded === true ? "src/worker.ts" : "local/worker.ts",
      "--local",
      ...["--ip", "127.0.0.1", "--port", String(port)],
      ...["--inspector-ip", "127.0.0.1"],
      ...["--inspector-port", String(inspectorPort)],
      "--show-interactive-dev-session=false",
      ...vars,
      ...records
    ],
    options.minutes,
    access.stop
  );
  if (child.pid === undefined) {
    throw new Error("The Worker did not start");
  }
  const url = `http://127.0.0.1:${String(port)}`;
  return {
    url,
    access,
    headers: {
      "cf-access-jwt-assertion": access.signIn(OWNER, options.minutes * 60),
      origin: url,
      "content-type": "application/json"
    },
    inspectorPort,
    pid: child.pid,
    log,
    stop
  };
}

export interface TrialServer {
  readonly url: string;
  readonly inspectorPort: number;
  /** Everything wrangler has logged so far. */
  readonly log: () => string;
  readonly stop: () => Promise<void>;
}

export const TRIAL_SETTINGS = "trial/wrangler.jsonc";

/**
 * The open trial's files (build/trial.ts) given out as Cloudflare gives out static files, with no
 * Worker of ours: the same program, wrangler's local mode, and its own `_headers` and addresses.
 * `base` is where on its site it lives.
 */
export async function startTrial(options: {
  readonly minutes: number;
  readonly base?: string;
  readonly port?: number;
}): Promise<TrialServer> {
  await buildTrial(options.base);
  // As for the Worker: wrangler listens only after the ports are let go, so another program may
  // take one first.
  for (let tries = 1; ; tries++) {
    try {
      const [first, second] = await freePorts();
      const port = options.port ?? first;
      const inspectorPort = second === port ? first : second;
      const { stop, log } = await wrangler(
        [
          ...["-c", TRIAL_SETTINGS, "--local"],
          ...["--ip", "127.0.0.1", "--port", String(port)],
          ...["--inspector-ip", "127.0.0.1"],
          ...["--inspector-port", String(inspectorPort)],
          "--show-interactive-dev-session=false"
        ],
        options.minutes,
        () => undefined
      );
      return {
        url: `http://127.0.0.1:${String(port)}`,
        inspectorPort,
        log,
        stop
      };
    } catch (error) {
      if (
        options.port !== undefined ||
        tries === TRIES ||
        !String(error).includes("Address already in use")
      ) {
        throw error;
      }
    }
  }
}
