/**
 * How long Generate takes a person, in a real browser through the real Worker: from the press to the
 * week on the screen and saved, for the benchmark's small, medium and large camps, at full speed and
 * on a processor a quarter as fast, and the longest the page went without drawing meanwhile.
 * Synthetic only.
 *
 * Chrome's own slowing reaches a page but not its workers, and Generate runs in a worker. So the whole
 * process is stopped for 30 of every 40 ms instead; the same loop is timed
 * both ways and printed, to show how much slower that made it. `npm run measure` runs it. It fails if the page ever stops for half a
 * second at full speed, which doesn't depend on how fast the core is.
 */
import { setTimeout as wait } from "node:timers/promises";
import { type Browser, startBrowser } from "../local/browser.ts";
import { benchCamp } from "../local/made-up.ts";
import { startPlace, weekOf } from "../test/place.ts";

const GOES = 5;
const GENERATE = '[data-action="generate"]';

function middle(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? NaN;
}

/** Keeps the pages' processes stopped three quarters of the time, until told to end. */
async function slow(browser: Browser): Promise<() => Promise<void>> {
  const pids = await browser.renderers();
  const all = (signal: "SIGSTOP" | "SIGCONT"): void => {
    for (const pid of pids) {
      try {
        process.kill(pid, signal);
      } catch {
        // That page has closed.
      }
    }
  };
  const stop = new AbortController();
  const going = (async (): Promise<void> => {
    while (!stop.signal.aborted) {
      all("SIGSTOP");
      await wait(30);
      all("SIGCONT");
      await wait(10);
    }
  })();
  return async () => {
    stop.abort();
    await going;
  };
}

/** The same work each time, in the process a page and its workers share, in ms. */
const WORK = `(() => {
  const start = performance.now();
  let x = 0;
  for (let i = 0; i < 3e8; i++) x = (x * 31 + i) | 0;
  return [performance.now() - start, x][0];
})()`;

const place = await startPlace();
const browser = await startBrowser();
try {
  const { access, url } = place.server();
  for (const isSlow of [false, true]) {
    let work = NaN;
    for (const size of ["small", "medium", "large"] as const) {
      const took: number[] = [];
      const gaps: number[] = [];
      for (let go = 0; go < GOES; go++) {
        const camp = benchCamp(size);
        const name = `${size}-${String(isSlow)}-${String(go)}`;
        await place.campNamed(name).put(camp);
        const page = await browser.page();
        await page.headers({
          "x-local-camp": name,
          "cf-access-jwt-assertion": access.signIn("owner@camp.example")
        });
        const { season, program, week } = weekOf(camp);
        await page.goto(
          `${url}/?${String(new URLSearchParams({ season, program, week }))}`
        );
        await page.until(`document.querySelector('${GENERATE}') !== null`);
        const end = isSlow ? await slow(browser) : undefined;
        if (Number.isNaN(work)) {
          work = Number(await page.run(WORK));
        }
        const [ms, gap] = (await page.run(`new Promise((done) => {
          const start = performance.now();
          let last = start;
          let gap = 0;
          const tick = () => {
            const now = performance.now();
            gap = Math.max(gap, now - last);
            last = now;
            if (document.querySelector(".notice") !== null) done([now - start, gap]);
            else requestAnimationFrame(tick);
          };
          document.querySelector('${GENERATE}').click();
          requestAnimationFrame(tick);
        })`)) as [number, number];
        await end?.();
        took.push(ms);
        gaps.push(gap);
        await page.close();
      }
      const gap = Math.max(...gaps);
      console.log(
        `${isSlow ? "slowed" : "full speed"}, ${size}: ${middle(took).toFixed(0)} ms (${Math.min(...took).toFixed(0)} to ${Math.max(...took).toFixed(0)}), longest without drawing ${gap.toFixed(0)} ms`
      );
      if (!isSlow && gap >= 500) {
        process.exitCode = 1;
        console.error("The page stopped for half a second or more.");
      }
    }
    console.log(`  the same loop, alone: ${work.toFixed(0)} ms`);
  }
} finally {
  try {
    await browser.stop();
  } finally {
    await place.stop();
  }
}
