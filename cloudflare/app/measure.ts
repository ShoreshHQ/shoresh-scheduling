/**
 * What a first visit costs: the bytes it loads and the seconds until a camp can be used, on a fast
 * line and on a slow phone line, in Chrome's own throttling (the DevTools "Slow 4G" and a phone's
 * processor, four times slower). Every visit starts with nothing kept, as a first one does.
 *
 *   node app/measure.ts            the app as built now, given out as the Worker would (app/serve.ts)
 *   node app/measure.ts 5          five visits for each, the middle one reported
 *   LOOKING=0 node app/measure.ts  ask for a week at once (default: after 5 seconds of looking)
 *
 * Needs a real Chrome, so run it only where one may be started (never beside another heavy job).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Page } from "playwright-core";
import { buildApp } from "./build.ts";
import { serveApp } from "./serve.ts";

const { chromium } = createRequire(
  path.resolve(import.meta.dirname, "../../package.json")
)("playwright-core") as typeof import("playwright-core");

interface Line {
  readonly name: string;
  /** Bytes a second, and milliseconds each way; null: as fast as this computer. */
  readonly network: { readonly bytes: number; readonly ms: number } | null;
  readonly slowdown: number;
}
const LINES: readonly Line[] = [
  { name: "fast line", network: null, slowdown: 1 },
  // DevTools' "Slow 4G": 1.6 Mbit/s down, 150 ms; and a mid-range phone's processor.
  {
    name: "slow phone line",
    network: { bytes: (1.6 * 1024 * 1024) / 8, ms: 150 },
    slowdown: 4
  }
];

/** What a person does with a camp, and where each is first usable. */
const CAMPS = ["small", "medium", "blank"] as const;
/** How long a person looks at the camp before asking for a first week (0 asks at once). */
const LOOKING_MS = Number(process.env["LOOKING"] ?? 5000);
const ROOTS = 'c-roots [data-card="weeks"]';
const NAME = '[data-id="camp-name"] input';

interface Visit {
  readonly firstSeen: number;
  readonly usable: number;
  /** The first week built, from asking: null where there is no week to build. */
  readonly built: number | null;
  readonly bytes: number;
  readonly requests: number;
  readonly files: Readonly<Record<string, number>>;
}

async function visit(
  address: string,
  line: Line,
  what: "choice" | (typeof CAMPS)[number]
): Promise<Visit> {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({
      // Wide enough for the menu to be open: the line and the processor are what make it a phone's.
      viewport: { width: 1280, height: 800 }
    });
    const page: Page = await context.newPage();
    const client = await context.newCDPSession(page);
    await client.send("Network.enable");
    await client.send("Network.setCacheDisabled", { cacheDisabled: false });
    if (line.network !== null) {
      await client.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: line.network.ms,
        downloadThroughput: line.network.bytes,
        uploadThroughput: 750 * 128
      });
    }
    await client.send("Emulation.setCPUThrottlingRate", {
      rate: line.slowdown
    });
    const said: string[] = [];
    page.on("console", (one) => said.push(`${one.type()}: ${one.text()}`));
    page.on("pageerror", (one) => said.push(`error: ${one.message}`));
    const sizes: [string, Promise<number>][] = [];
    context.on("requestfinished", (request) => {
      sizes.push([
        new URL(request.url()).pathname,
        request
          .sizes()
          .then((one) => one.responseBodySize + one.responseHeadersSize)
      ]);
    });
    const started = Date.now();
    await page.goto(address + (what === "choice" ? "try/" : `try/${what}/`), {
      waitUntil: "commit"
    });
    const seen =
      what === "choice" ? "a.choice" : what === "blank" ? NAME : ROOTS;
    await page
      .locator(seen)
      .first()
      .waitFor({ timeout: 120_000 })
      .catch((error: unknown) => {
        throw new Error(`${String(error)}\n${said.slice(0, 10).join("\n")}`);
      });
    const usable = Date.now() - started;
    let built: number | null = null;
    if (what === "small" || what === "medium") {
      // A person looks at the camp first: the time the core's file has to come in the meantime.
      await page.waitForTimeout(LOOKING_MS);
      const asked = Date.now();
      await page.locator('c-menu [data-screen="generatedSchedule"]').click();
      await page.locator('[data-id="generate"] button').click();
      await page
        .locator("c-schedule-grid [data-cell]")
        .first()
        .waitFor({ timeout: 120_000 });
      built = Date.now() - asked;
    }
    const files: Record<string, number> = {};
    let bytes = 0;
    for (const [name, size] of sizes) {
      const one = await size;
      bytes += one;
      files[name] = one;
    }
    return {
      firstSeen: usable,
      usable,
      built,
      bytes,
      requests: sizes.length,
      files
    };
  } finally {
    await browser.close();
  }
}

const middle = (numbers: readonly number[]): number =>
  [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0;
const kb = (bytes: number): string => `${String(Math.round(bytes / 1024))} KB`;
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

const times = Number(process.argv[2] ?? 3);
const folder = mkdtempSync(path.join(tmpdir(), "app-measure-"));
await buildApp(folder);
const server = await serveApp(0, folder);
try {
  for (const what of ["choice", ...CAMPS] as const) {
    for (const line of LINES) {
      const visits: Visit[] = [];
      for (let n = 0; n < times; n++) {
        visits.push(await visit(server.url, line, what));
      }
      const some = visits[0];
      const built = visits.flatMap(({ built: one }) =>
        one === null ? [] : [one]
      );
      console.log(
        `${what.padEnd(7)} ${line.name.padEnd(16)} usable ${seconds(middle(visits.map((one) => one.usable)))}` +
          (built.length === 0
            ? ""
            : `, first week built ${seconds(middle(built))} after asking`) +
          `; ${kb(middle(visits.map((one) => one.bytes)))} in ${String(some?.requests ?? 0)} requests`
      );
      if (line === LINES[0] && some !== undefined) {
        for (const [name, size] of Object.entries(some.files).sort(
          (a, b) => b[1] - a[1]
        )) {
          console.log(`    ${kb(size).padStart(8)}  ${name}`);
        }
      }
    }
  }
} finally {
  await server.stop();
  rmSync(folder, { recursive: true, force: true });
}
