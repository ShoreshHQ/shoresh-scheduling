import { mkdirSync } from "node:fs";
import { BUILT } from "../build.ts";
import { startChrome } from "./chrome.ts";
import { go } from "./week-screens.ts";
const P = process.env["PICTURES"]!; mkdirSync(P, { recursive: true });
const chrome = await startChrome(BUILT);
await chrome.walked({ width: 1920, height: 900 }, async (page: any) => {
  await page.locator('c-roots [data-card="weeks"]').waitFor(); await page.waitForTimeout(1200);
  await go(page, "generatedSchedule"); await page.locator('[data-id="generate"] button:visible').click(); await page.locator("c-schedule-grid [data-cell]:visible").first().waitFor(); await page.waitForTimeout(900);
  const shot = (n: string) => page.screenshot({ path: `${P}/real-${n}.png` });
  await shot("1920"); await page.setViewportSize({ width: 900, height: 900 }); await page.waitForTimeout(300); await shot("900"); await page.setViewportSize({ width: 1440, height: 900 });
  const gen = page.locator('[data-id="generated-schedule"]:visible');
  const { appendFileSync } = await import("node:fs");
  const say = (...w: unknown[]) => { console.log(...w); appendFileSync(`${P}/names-log.txt`, w.map(String).join(" ") + "\n"); };
  for (const w of [1440, 1920]) for (const sides of ["today", "8px at most"]) {
    await page.setViewportSize({ width: w, height: 900 });
    const cut: Record<string, number> = {}; let all = 0;
    for (const d of [0, 1, 2, 3, 4]) {
      await gen.locator('.bar-choice [data-day]:visible, .bar-choice button[aria-pressed]:visible').nth(d).click(); await page.waitForTimeout(500);
      const got = await gen.locator("c-schedule-grid .cell-inner").evaluateAll((cells: any[], sides: string) => cells.map((c) => { c.style.paddingInline = sides === "today" ? "var(--scheduler-s2)" : ""; const n = c.querySelector(".cell-name:not(.slds-assistive-text)"); return n ? [n.textContent, n.scrollWidth > n.clientWidth] : null; }).filter(Boolean), sides);
      all += got.length; for (const [n, c] of got) if (c) cut[n] = (cut[n] ?? 0) + 1;
    }
    say("CUT", w, sides, "of", all, JSON.stringify(cut));
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await gen.locator('[data-id="publish-menu"] [data-id="button"]').first().click(); await gen.locator('[data-id="publish"]').click(); await page.waitForTimeout(900);
  const yes = page.locator('[data-id="publish-ask"] [data-id="yes"]'); if (await yes.isVisible()) await yes.click(); await page.waitForTimeout(900);
  await go(page, "schedules"); await page.waitForTimeout(1500); await shot("saved");
  await page.locator("c-schedules .frame-scroll:visible").first().evaluate((e: any) => { e.scrollLeft = 700; }); await page.waitForTimeout(300); await shot("saved-scrolled");
}, { at: "try/medium/" });
await chrome.stop();
