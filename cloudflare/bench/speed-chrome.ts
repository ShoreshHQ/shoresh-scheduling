/**
 * How long a real Chrome takes to open a large camp (bench/big-camp.ts) on a slowed line: from the address
 * to the first screen ready to use, and to its last part, the elective seats on Roots. A stand-in for
 * Cloudflare's edge compresses the replies on their way, as its page on compression says it does.
 *
 *   node bench/speed-chrome.ts           one summer and five
 *   EDGE=0 node bench/speed-chrome.ts    nothing compressed on its way
 */
import { once } from "node:events";
import { createServer, request as ask } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { createGzip } from "node:zlib";
import type { AddressInfo } from "node:net";
import { localCamp } from "../local/camp.ts";
import { deleteFolder, temporaryFolder } from "../local/program.ts";
import { startLocal } from "../local/server.ts";
import { summer, wholeSave } from "./big-camp.ts";
import { atTheSet, LINES, middle, type Line } from "./lines.ts";

const { chromium } = createRequire(
  path.resolve(import.meta.dirname, "../../package.json")
)("playwright-core") as typeof import("playwright-core");

const RUNS = Number(process.env["RUNS"] ?? 5);
const IS_COMPRESSED = process.env["EDGE"] !== "0";
const ROOTS = 'c-roots [data-card="weeks"]';

const recordsIn = temporaryFolder("camp-speed-chrome");
const server = await startLocal({
  minutes: 30,
  recordsIn,
  signsOwnerIn: true,
  settings: { LOCAL_PEOPLE: undefined }
});
const inside = new URL(server.url);
const edge = createServer((incoming, outgoing) => {
  const through = ask(
    {
      host: inside.hostname,
      port: inside.port,
      path: incoming.url,
      method: incoming.method,
      headers: {
        ...incoming.headers,
        host: inside.host,
        "accept-encoding": "identity",
        ...(incoming.headers.origin !== undefined && { origin: inside.origin })
      }
    },
    (reply) => {
      const headers = { ...reply.headers };
      if (IS_COMPRESSED && reply.statusCode === 200) {
        delete headers["content-length"];
        outgoing.writeHead(200, { ...headers, "content-encoding": "gzip" });
        reply.pipe(createGzip()).pipe(outgoing);
      } else {
        outgoing.writeHead(reply.statusCode ?? 502, headers);
        reply.pipe(outgoing);
      }
    }
  );
  through.on("error", () => outgoing.destroy());
  incoming.pipe(through);
});
edge.listen(0, "127.0.0.1");
await once(edge, "listening");
const address = `http://127.0.0.1:${String((edge.address() as AddressInfo).port)}/`;

interface Opened {
  readonly usable: number;
  /** When the last of its words changed. */
  readonly settled: number;
  /** When the camp's last piece had come. */
  readonly came: number;
  readonly bytes: number;
}

async function opened(camp: string, line: Line): Promise<Opened[]> {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      extraHTTPHeaders: { "x-local-camp": camp }
    });
    const found: Opened[] = [];
    // The first visit brings the app's own files, which are the same whatever the camp: said first.
    for (let n = 0; n <= RUNS; n++) {
      const page = await context.newPage();
      page.setDefaultTimeout(60_000);
      const client = await context.newCDPSession(page);
      await client.send("Network.enable");
      if (line.down !== null && line.up !== null) {
        await client.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: line.ms,
          downloadThroughput: (line.down * 1_000_000) / 8,
          uploadThroughput: (line.up * 1_000_000) / 8
        });
      }
      let bytes = 0;
      client.on("Network.loadingFinished", (one) => {
        bytes += one.encodedDataLength;
      });
      const since = Date.now();
      await page.goto(address, { waitUntil: "commit" });
      await page
        .locator(ROOTS)
        .first()
        .waitFor()
        .catch(async (error: unknown) => {
          const shown = await page.evaluate(() => document.body.innerText);
          throw new Error(`${String(error)}\n${shown.slice(0, 500)}`);
        });
      const usable = Date.now() - since;
      // Its last part is there once what it says stays as it is.
      const settled = await page.evaluate(async () => {
        let [said, at] = ["", performance.now()];
        while (performance.now() - at < 2500) {
          const now = document.body.innerText;
          if (now !== said) {
            [said, at] = [now, performance.now()];
          }
          await new Promise((done) => setTimeout(done, 25));
        }
        return at;
      });
      const came = await page.evaluate(() =>
        Math.max(
          ...performance
            .getEntriesByType("resource")
            .filter(({ name }) => name.endsWith("camp/read"))
            .map((one) => (one as PerformanceResourceTiming).responseEnd)
        )
      );
      found.push({ usable, settled, came, bytes });
      await page.close();
    }
    return found;
  } finally {
    await browser.close();
  }
}

/** With the camp's name, which the app would otherwise ask for before it shows anything. */
const named = (save: object): object => ({
  ...save,
  rows: [
    ...(save as { rows: object[] }).rows,
    {
      format: 1,
      kind: "campNamed",
      id: "camp",
      bundle: null,
      row: { id: "camp", name: "Maple Grove" }
    }
  ]
});

const s = (ms: number): string => `${(ms / 1000).toFixed(2)} s`;
const said = (all: readonly Opened[]): string => {
  const usable = all.map((one) => one.usable);
  return (
    `ready in ${s(middle(usable))} (${s(Math.min(...usable))} to ${s(Math.max(...usable))}), ` +
    `its last words in ${s(middle(all.map((one) => one.settled)))}, the camp had come by ${s(middle(all.map((one) => one.came)))}; ` +
    `${(middle(all.map((one) => one.bytes)) / 1024).toFixed(0)} KB`
  );
};

try {
  for (const summers of [1, 5]) {
    const camp = `chrome-${String(summers)}`;
    const local = localCamp(server, camp);
    let from = 0;
    for (let n = 1; n <= summers; n++) {
      const response = await local.send(`${server.url}/camp/save`, {
        method: "POST",
        body: JSON.stringify(named(wholeSave(from, atTheSet(summer(n, true)))))
      });
      from = ((await response.json()) as { answer: { revision: number } })
        .answer.revision;
    }
    for (const line of LINES) {
      const [first, ...again] = await opened(camp, line);
      console.log(
        `${String(summers)} summer(s), ${line.name}: first visit ${said(first === undefined ? [] : [first])}`
      );
      console.log(`    coming back, ${String(RUNS)} times: ${said(again)}`);
    }
  }
} finally {
  edge.closeAllConnections();
  edge.close();
  await server.stop();
  deleteFolder(recordsIn);
}
