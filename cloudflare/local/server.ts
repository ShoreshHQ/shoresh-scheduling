/**
 * Starts the Worker on this computer: wrangler's local mode, which runs it in workerd, the
 * program Cloudflare itself runs Workers in. Needs no account and no sign-in.
 */
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";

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
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address === null || typeof address === "string") {
          reject(new Error("no free port"));
        } else {
          resolve(address.port);
        }
      });
    });
  });
}

export async function startLocal(options: Options): Promise<LocalServer> {
  const port = options.port ?? (await freePort());
  const inspectorPort = await freePort();
  const says =
    options.saysWhereItRuns === false ? [] : ["--var", "RUNS_ON:this computer"];
  const base =
    options.basePath === undefined
      ? []
      : ["--var", `BASE_PATH:${options.basePath}`];
  const records =
    options.recordsIn === undefined ? [] : ["--persist-to", options.recordsIn];
  const child = spawn(
    process.execPath,
    [
      WRANGLER,
      "dev",
      // The Worker with a door to its tables, for the made-up camp and the tests.
      "local/worker.ts",
      "--local",
      ...["--ip", "127.0.0.1", "--port", String(port)],
      ...["--inspector-ip", "127.0.0.1"],
      ...["--inspector-port", String(inspectorPort)],
      "--show-interactive-dev-session=false",
      ...says,
      ...base,
      ...records
    ],
    {
      cwd: FOLDER,
      // only-local.ts lets this one build go on.
      env: { ...QUIET_ENV, STARTED_BY: "local/server.ts" },
      stdio: ["ignore", "pipe", "pipe"]
    }
  );
  const ended = new Promise<void>((resolve) => {
    child.once("exit", () => {
      resolve();
    });
  });
  const kill = (): void => {
    child.kill("SIGTERM");
  };
  process.once("exit", kill);
  const limit = setTimeout(kill, options.minutes * 60_000);
  const stop = async (): Promise<void> => {
    clearTimeout(limit);
    process.off("exit", kill);
    kill();
    await ended;
  };

  let said = "";
  await new Promise<void>((resolve, reject) => {
    const hear = (text: string): void => {
      said += text;
      if (said.includes("Ready on")) {
        resolve();
      }
    };
    child.stdout.setEncoding("utf8").on("data", hear);
    child.stderr.setEncoding("utf8").on("data", hear);
    child.once("error", reject);
    child.once("exit", () => {
      clearTimeout(limit);
      reject(new Error(`The Worker did not start:\n${said}`));
    });
  });
  if (child.pid === undefined) {
    throw new Error("The Worker did not start");
  }
  return {
    url: `http://127.0.0.1:${String(port)}`,
    inspectorPort,
    pid: child.pid,
    log: () => said,
    stop
  };
}
