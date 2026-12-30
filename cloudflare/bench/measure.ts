/**
 * What building a week costs the Worker, in workerd, against Cloudflare's limits (README.md, "Does
 * it fit Cloudflare's limits?"): processor time and memory for the benchmark's small, medium and
 * large camps (rulebook/differential/bench.js), and processor time for every week case in the
 * shared rulebook, grouped by the camp's size. Synthetic camps only.
 *
 * `npm run measure` prints it. Fails only when memory passes Cloudflare's limit: that doesn't
 * depend on the machine, as time does.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { firstRequest, meanCpuMs } from "../local/processes.ts";
import { startLocal, type LocalServer } from "../local/server.ts";
import { Core, startEngine, type Engine } from "../src/core/core.ts";
import { weekCases, weekFiles, workCounts } from "../test/rulebook.ts";

/** Cloudflare's published limits, read 2026-12-24 (README.md has the pages). */
const FREE_CPU_MS = 10;
const MEMORY_MB = 128;

const MB = 1024 * 1024;
const WASM = path.resolve(
  import.meta.dirname,
  "../../core/target/wasm32-unknown-unknown/release/engine.wasm"
);

/** The Worker's own JavaScript memory now, in bytes, from workerd's inspector. */
async function jsBytes(server: LocalServer): Promise<number> {
  const socket = new WebSocket(
    `ws://127.0.0.1:${String(server.inspectorPort)}/ws`,
    // Wrangler answers only a page of its own; Node's WebSocket takes headers, a browser's doesn't.
    { headers: { Origin: "http://localhost" } } as unknown as string[]
  );
  try {
    return await new Promise<number>((resolve, reject) => {
      socket.onerror = () => {
        reject(new Error("workerd's inspector did not answer"));
      };
      socket.onopen = () => {
        socket.send('{"id":1,"method":"Runtime.getHeapUsage"}');
      };
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(String(data)) as {
          id?: number;
          result: Record<string, number>;
        };
        if (message.id === 1) {
          const { usedSize, embedderHeapUsedSize, backingStorageSize } =
            message.result;
          resolve(
            (usedSize ?? NaN) +
              (embedderHeapUsedSize ?? NaN) +
              (backingStorageSize ?? NaN)
          );
        }
      };
    });
  } finally {
    socket.close();
  }
}

/**
 * The core's own memory after one request, in bytes. The inspector doesn't count it, so it is read
 * here, in Node, through the same doorway: the same .wasm given the same request takes the same.
 */
function coreBytes(module: WebAssembly.Module, ask: string): number {
  let engine: Engine | undefined;
  new Core(() => (engine = startEngine(module))).ask(
    new TextEncoder().encode(ask)
  );
  return engine?.memory.buffer.byteLength ?? NaN;
}

async function build(server: LocalServer, ask: string): Promise<void> {
  const response = await fetch(`${server.url}/week`, {
    method: "POST",
    headers: server.headers,
    body: ask
  });
  await response.arrayBuffer();
  if (!response.ok) {
    throw new Error(`the Worker answered ${String(response.status)}`);
  }
}

/** How many cells a request's week has: groups times time blocks, over its days. */
function cellsOf(ask: string): number {
  const { camp } = JSON.parse(ask) as {
    camp: { days?: { groups?: unknown[]; blocks?: unknown[] }[] | null };
  };
  return (camp.days ?? []).reduce(
    (cells, day) =>
      cells + (day.groups?.length ?? 0) * (day.blocks?.length ?? 0),
    0
  );
}

function benchAsk(size: string): string {
  const file = path.join(import.meta.dirname, "camps", `${size}.json`);
  return `{"call":"generate","camp":${readFileSync(file, "utf8").trim()}}`;
}

const SIZES = ["small", "medium", "large"];
const BINS = [10, 25, 50, 100, 200, Infinity];
const module = new WebAssembly.Module(readFileSync(WASM));
let mostMb = 0;

console.log(`${process.platform} ${process.arch}, ${new Date().toISOString()}`);
console.log(
  "\n| Camp | Cells | Request KB | First build, ms | Each after, ms | Core memory, MB | With the Worker's own, MB |"
);
console.log("|---|---|---|---|---|---|---|");
for (const size of SIZES) {
  const ask = benchAsk(size);
  const server = await startLocal({ minutes: 10 });
  try {
    const { pid, first } = await firstRequest(server, () => build(server, ask));
    const after = await meanCpuMs(pid, () => build(server, ask));
    const core = coreBytes(module, ask) / MB;
    const all = core + (await jsBytes(server)) / MB;
    mostMb = Math.max(mostMb, all);
    console.log(
      `| ${size} | ${String(cellsOf(ask))} | ${(ask.length / 1024).toFixed(0)} | ${first.toFixed(0)} | ${after.toFixed(1)} | ${core.toFixed(1)} | ${all.toFixed(1)} |`
    );
  } finally {
    await server.stop();
  }
}

const server = await startLocal({ minutes: 20 });
try {
  const { pid } = await firstRequest(server, () =>
    build(server, benchAsk("medium"))
  );
  const nothing = await meanCpuMs(pid, async () => {
    await (
      await fetch(`${server.url}/`, { headers: server.headers })
    ).arrayBuffer();
  });
  const work = workCounts();
  const times: { id: string; cells: number; ms: number }[] = [];
  for (const file of weekFiles()) {
    for (const { id, ask } of weekCases(file, work)) {
      const ms = await meanCpuMs(pid, () => build(server, ask));
      times.push({ id, cells: cellsOf(ask), ms });
    }
  }
  console.log(
    `\nEvery rulebook week case, each build after the first (a request that builds nothing: ${nothing.toFixed(2)} ms):\n`
  );
  console.log(
    `| Cells | Camps | Middle, ms | 9 in 10 under, ms | Most, ms | Over ${String(FREE_CPU_MS)} ms |`
  );
  console.log("|---|---|---|---|---|---|");
  let from = 0;
  for (const to of BINS) {
    const bin = times
      .filter(({ cells }) => cells >= from && cells < to)
      .sort((a, b) => a.ms - b.ms);
    const at = (part: number): string =>
      (
        bin[Math.min(bin.length - 1, Math.floor(bin.length * part))]?.ms ?? NaN
      ).toFixed(1);
    const over = bin.filter(({ ms }) => ms > FREE_CPU_MS).length;
    const range =
      to === Infinity
        ? `${String(from)}+`
        : `${String(from)}-${String(to - 1)}`;
    console.log(
      `| ${range} | ${String(bin.length)} | ${at(0.5)} | ${at(0.9)} | ${at(1)} (${bin.at(-1)?.id ?? "none"}) | ${String(over)} |`
    );
    from = to;
  }
} finally {
  await server.stop();
}

if (!(mostMb < MEMORY_MB)) {
  console.error(
    `\nMemory: ${mostMb.toFixed(1)} MB, over Cloudflare's ${String(MEMORY_MB)} MB`
  );
  process.exitCode = 1;
}
