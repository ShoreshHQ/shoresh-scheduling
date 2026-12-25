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
  await gen.locator('[data-id="publish-menu"] [data-id="button"]').first().click(); await gen.locator('[data-id="publish"]').click(); await page.waitForTimeout(900);
  const yes = page.locator('[data-id="publish-ask"] [data-id="yes"]'); if (await yes.isVisible()) await yes.click(); await page.waitForTimeout(900);
  await go(page, "schedules"); await page.waitForTimeout(1500); await shot("saved");
  await page.locator("c-schedules .frame-scroll:visible").first().evaluate((e: any) => { e.scrollLeft = 700; }); await page.waitForTimeout(300); await shot("saved-scrolled");
}, { at: "try/medium/" });
await chrome.stop();
