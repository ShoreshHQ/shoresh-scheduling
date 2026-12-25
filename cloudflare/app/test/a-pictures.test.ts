import { appendFileSync, mkdirSync } from "node:fs";
import { startChrome } from "./chrome.ts";
import { go } from "./week-screens.ts";
const P = process.env["PICTURES"]!; mkdirSync(P, { recursive: true });
const say = console.log; console.log = (...a: unknown[]) => { say(...a); appendFileSync(`${P}/log.txt`, a.map(String).join(" ") + "\n"); };
import { BUILT } from "../build.ts";
const chrome = await startChrome(BUILT);
const step = async (n: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { console.log("FAILED", n, String((e as Error).message).slice(0, 700)); } };
async function openNew(page: any, table: string, name: string): Promise<void> {
  await go(page, "specialEvents");
  const input = page
    .locator(`[data-id="${table}"] tr[data-row]`)
    .last()
    .locator("input")
    .first();
  await input.fill(name);
  await input.press("Enter");
  await page
    .getByRole("button", { name: `Delete ${name}` })
    .waitFor({ state: "attached" });
  await openAgain(page, name);
}
async function openAgain(page: any, name: string): Promise<void> {
  await page
    .getByRole("button", {
      name: new RegExp(`${name}.*details|Details.*${name}`, "i")
    })
    .first()
    .click();
  await page.locator('[data-id="open-schedule"]').click();
  await page.locator('[data-id="plan-name"]').getByText(name).waitFor();
}
await step("all", () => chrome.walked({ width: 1440, height: 900 }, async (page: any) => {
  page.setDefaultTimeout(6000); page.on("pageerror", (e: Error) => console.log("ERR", e.stack?.slice(0, 500)));
  await page.locator('c-roots [data-card="weeks"]').waitFor(); await page.waitForTimeout(1200);
  await go(page, "generatedSchedule"); await page.locator('[data-id="generate"] button:visible').click(); await page.locator("c-schedule-grid [data-cell]:visible").first().waitFor(); await page.waitForTimeout(900);
  const shot = (n: string) => page.screenshot({ path: `${P}/${n}.png` });
  const gen = page.locator('[data-id="generated-schedule"]:visible'); const rail = gen.locator('[data-id="rail"]');
  const size = async (n: string) => console.log(n, JSON.stringify(await rail.evaluate((r: any) => ({ h: r.getBoundingClientRect().height, parts: [...r.children].map((c: any) => { const b = c.getBoundingClientRect(); return [c.className, Math.round(b.x), Math.round(b.y), Math.round(b.width)]; }) }))));
  const rows = async (n: string) => { for (const h of [900, 700]) { await page.setViewportSize({ width: 1440, height: h }); await page.waitForTimeout(200); console.log("rows seen whole,", n, h, await gen.locator("c-schedule-grid [data-cell]").evaluateAll((all: any[], h: number) => new Set(all.filter((c) => { const b = c.getBoundingClientRect(); return b.bottom <= h && b.height; }).map((c) => Math.round(c.getBoundingClientRect().top))).size, h)); } await page.setViewportSize({ width: 1440, height: 900 }); };
  console.log("fonts", await page.evaluate(() => JSON.stringify([...(document as any).fonts].map((f: any) => [f.family, f.weight, f.status]))), await rail.evaluate((r: any) => getComputedStyle(r).fontFamily));
  await size("daily"); await rows("daily"); await shot("1-bar");
  await step("week list", async () => { await gen.locator('[data-id="week"] [data-id="button"]').click(); await page.waitForTimeout(300); await shot("1-week-open"); await page.keyboard.press("Escape"); });
  const build = gen.locator('[data-id="build-menu"] > [data-id="button"], [data-id="build-menu"] [data-id="button"]').first();
  await step("build", async () => { await build.click(); await page.waitForTimeout(300); await shot("2-build"); });
  await step("edit", async () => { await page.keyboard.press("Escape"); await gen.locator('[data-id="edit-menu"] [data-id="button"]').click(); await page.waitForTimeout(300); await shot("4-edit"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); });
  const publish = gen.locator('[data-id="publish-menu"] [data-id="button"]').first();
  await step("print", async () => { await publish.click(); await page.waitForTimeout(200); await shot("5-publish"); await gen.locator('c-rail-sub[data-id="print"] [data-id="button"]').click(); await page.waitForTimeout(300); await shot("5-publish-print"); await page.keyboard.press("Escape"); });
  await step("versions", async () => { await gen.locator('c-rail-sub[data-id="versions-row"] [data-id="button"]').first().click(); await page.waitForTimeout(300); await shot("6-publish-versions"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); });
  await step("open cells", async () => { for (const n of [12, 25, 38]) { const c = gen.locator("c-schedule-grid [data-cell]").nth(n); await c.click(); await page.keyboard.press("Delete"); await page.waitForTimeout(500); } await page.waitForTimeout(700); await shot("3a-marked"); await build.click(); await page.waitForTimeout(200); await shot("3b-build-marked"); await gen.locator('c-rail-sub[data-id="why"] [data-id="button"]').click(); await page.waitForTimeout(300); await shot("3-build-why"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); });
  await step("views", async () => { for (const v of ["group", "activity", "day"]) { await gen.locator(`[data-view="${v}"]`).click(); await page.waitForTimeout(300); await size(v); await shot(`7-${v}`); } });
  await step("movement", async () => { for (let w = 2; w <= 6; w++) { await gen.locator('[data-id="week"] [data-id="button"]').click(); await gen.locator('[data-id="week"] [role="menuitemradio"]').nth(w - 1).click(); await page.locator('[data-id="generate"] button:visible').click(); await page.locator("c-schedule-grid [data-cell]:visible").first().waitFor(); await page.waitForTimeout(700); await build.click(); const m = gen.locator('c-rail-sub[data-id="movement"] [data-id="button"]'); const has = await m.count(); console.log("week", w, "movement", has); if (has) { await m.click(); await page.waitForTimeout(300); await shot("8-movement"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); break; } await page.keyboard.press("Escape"); } });
  await step("published", async () => { await publish.click(); await gen.locator('[data-id="publish"]').click(); const yes = page.locator('[data-id="publish-ask"] [data-id="yes"]'); await page.waitForTimeout(700); if (await yes.isVisible()) await yes.click(); await page.waitForTimeout(700); await size("published"); await publish.click(); await page.waitForTimeout(200); await shot("9-published"); await page.keyboard.press("Escape"); });
  await step("published with changes", async () => { const c = gen.locator("c-schedule-grid [data-cell]").nth(12); await c.click(); await page.keyboard.press("Delete"); await page.waitForTimeout(900); await size("published, changed"); await publish.click(); await page.waitForTimeout(200); await shot("14-published-changed"); await page.keyboard.press("Escape"); });
  await step("plain", async () => { await page.waitForTimeout(500); if (await gen.locator('[data-id="messages"] c-bar-note').count()) { await go(page, "manualBuild"); await page.waitForTimeout(500); await go(page, "generatedSchedule"); await page.waitForTimeout(1200); }
    for (const w of [1920, 1440, 1100, 900, 390]) { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(400); await page.evaluate(() => { scrollTo(0, 0); (document.activeElement as any)?.blur?.(); }); console.log("plain", w, JSON.stringify(await gen.locator('[data-id="messages"]').innerText())); await shot(`plain-${w}`); } });
  // Every width asked for, five days and with and without a message; what moves with view, week, message.
  const parts = () => rail.evaluate((r: any) => ({ fold: r.dataset.fold, h: r.getBoundingClientRect().height, over: Math.round([...r.children].at(-1).getBoundingClientRect().right - r.getBoundingClientRect().right), parts: [...r.children].map((c: any) => { const g = [...c.querySelectorAll("button")].filter((b: any) => b.offsetParent && getComputedStyle(b).visibility !== "hidden"); const b = c.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.right)]; }) }));
  for (const w of [1920, 1440, 1100, 900, 800, 390, 360]) await step("width " + w, async () => {
    await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(400); await page.evaluate(() => scrollTo(0, 0));
    await gen.locator('[data-id="edit-menu"]').scrollIntoViewIfNeeded();
    const was = JSON.stringify(await parts()); console.log("W", w, was); await shot(`w${w}`);
    const cell = gen.locator("c-schedule-grid [data-cell]").filter({ hasText: "Kickball" }).first(); await cell.focus(); await page.keyboard.press("ControlOrMeta+c"); await page.waitForTimeout(500);
    const words = await gen.locator('[data-id="messages"]').innerText(); const now = JSON.stringify(await parts()); console.log("  message", JSON.stringify(words), now === was ? "nothing moved" : now); await page.evaluate(() => scrollTo(0, 0)); await shot(`w${w}-message`);
    for (const v of ["group", "activity", "day"]) { const b = gen.locator(`[data-view="${v}"]`); if (await b.isVisible()) await b.click(); else { await gen.locator('[data-id="view-picker"] [data-id="button"]').click(); await gen.locator(`[data-id="view-picker"] [role="menuitemradio"]`).nth(["day", "group", "activity"].indexOf(v)).click(); } await page.waitForTimeout(250); const n = JSON.stringify(await parts()); console.log("  view", v, n === was ? "nothing moved" : n); }
  });
  await step("lengths", async () => { await page.setViewportSize({ width: 900, height: 900 }); await page.waitForTimeout(300); console.log("MSG place at 900", await gen.locator('[data-id="messages"]').evaluate((m: any) => m.clientWidth - 2 * parseFloat(getComputedStyle(m).paddingLeft)));
    const all: [string, string][] = [["Published Week 2.", ""], ["Unpublished Week 2.", ""], ["Copied Swim.", ""], ["Copied Monday to Tuesday ·", "Undo"], ["Cleared Monday ·", "Undo"], ["Pasted 4 cells · Bunk 3 · Monday ·", "Undo"], ["Rebuilt Week 2 ·", "Undo"], ["Started Week 2 over ·", "Undo"], ["Stopped. Week 2 wasn't changed.", ""], ["Bunk 3 · Monday · Period 2 is locked.", ""], ["Swim stays where it is set up.", ""], ["Bunk 3 isn't at camp then.", ""], ["Longer activities don't swap.", ""], ["Swim doesn't fit there.", ""], ["Can’t swap with an elective or an event. Move it to an empty cell instead.", ""], ["Nothing to clear on Monday.", ""], ["Nothing to paste: Tuesday already matches.", ""], ["All other days already match Monday.", ""], ["Rainy Monday: 12 switched to rain plans, 3 full ·", "Undo"], ["One moment: the week is being saved or restored.", ""], ["Can't undo Moved Swim to Bunk 3 · Monday · Period 2: the week has changed.", ""], ["Your change wasn't saved: Moved Swim to Bunk 3 · Monday · Period 2. The week kept changing while it was saved. Try again.", ""], ["Carnival in a file: Special event ·", "Set it up"], ["Someone else saved Week 2 first. Nothing of yours was saved.", "Reload"], ["Generating…", "Cancel"], ["This week can't be compared with setup.", ""]];
    for (const [t, b] of all) console.log("MSG", await page.evaluate(([t, b]: string[]) => { const c = document.createElement("canvas").getContext("2d")!; c.font = "13px Inter"; return Math.round(c.measureText(t!).width + (b ? c.measureText(b).width + 22 : 0)); }, [t, b]), t, b ? `[${b}]` : ""); });
  await step("long message", async () => { await page.setViewportSize({ width: 900, height: 900 }); await page.waitForTimeout(300); const c = gen.locator("c-schedule-grid [data-cell]").filter({ has: page.locator(".cell-lock") }).first(); const cell = (await c.count()) ? c : gen.locator("c-schedule-grid [data-cell]").nth(12); await cell.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(400); console.log("locked says", await gen.locator('[data-id="messages"]').innerText()); await shot("w900-typing"); await page.keyboard.press("Escape"); });
  await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(300);
  await step("weeks", async () => { for (const n of [0, 2, 3]) { await gen.locator('[data-id="week"] [data-id="button"]').click(); await gen.locator('[data-id="week"] [role="menuitemradio"]').nth(n).click(); await page.waitForTimeout(900); const g = page.locator('[data-id="generate"] button:visible'); if (await g.count()) { await g.click(); await page.waitForTimeout(1800); } console.log("week", n + 1, JSON.stringify(await parts())); } });
  await step("phone menus", async () => { await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400); await gen.locator('[data-id="day-picker"] [data-id="button"]').click(); await page.waitForTimeout(300); await shot("phone-days"); await page.keyboard.press("Escape"); await page.setViewportSize({ width: 1440, height: 900 }); });
  await step("manual", async () => { await go(page, "manualBuild"); const man = page.locator('[data-id="manual-build"]:visible').first(); await man.locator('[data-id="start-week"] button').click(); await page.waitForTimeout(1500); await shot("10-manual"); await man.locator('[data-id="build-menu"] [data-id="button"]').first().click(); await page.waitForTimeout(200); await shot("11-manual-build"); await page.keyboard.press("Escape"); await man.locator('[data-id="edit-menu"] [data-id="button"]').click(); await page.waitForTimeout(300); await shot("11-manual-edit"); });
  const barOf = async (n: string, r: any) => console.log(n, JSON.stringify(await r.evaluate((e: any) => ({ h: e.getBoundingClientRect().height, parts: [...e.children].map((c: any) => { const b = c.getBoundingClientRect(); return [c.className, Math.round(b.x), Math.round(b.y), Math.round(b.width)]; }) }))));
  await step("saved versions", async () => { await go(page, "schedules"); const bar = page.locator('c-schedules [data-id="rail"]:visible'); await bar.waitFor(); await bar.locator('[data-id="week"] [data-id="button"]').click(); await bar.locator('[data-id="week"] [role="menuitemradio"]').nth(1).click(); await page.waitForTimeout(900); await barOf("saved day", bar); await shot("15-saved-versions"); for (const v of ["group", "activity"]) { await bar.locator(`[data-view="${v}"]`).click(); await page.waitForTimeout(300); await barOf("saved " + v, bar); await shot(`16-saved-${v}`); } });
  await step("special day", async () => { await openNew(page, "special-days", "Color War"); const plan = page.locator('[data-id="special-schedule"]:visible'); const bar = plan.locator('[data-id="rail"]'); await bar.waitFor(); await page.waitForTimeout(900); await barOf("special", bar); await bar.locator('[data-id="edit-menu"] [data-id="button"]').click(); await page.waitForTimeout(300); await shot("17-special-day"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); });
  await step("phone roots", async () => { await go(page, "generatedSchedule"); await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500); await page.getByText("Menu", { exact: true }).first().click(); await page.waitForTimeout(400); await shot("18-phone-menu"); await page.locator('c-menu').getByText("Roots", { exact: true }).first().click(); await page.locator('c-roots [data-card="weeks"]').waitFor(); console.log("phone: Roots reached from Menu"); });
}, { at: "try/medium/" }));
await step("seven days", () => chrome.walked({ width: 1440, height: 900 }, async (page: any) => {
  page.setDefaultTimeout(6000); await page.locator('c-roots [data-card="weeks"]').waitFor(); await page.waitForTimeout(1200); await go(page, "generatedSchedule"); await page.locator('[data-id="generate"] button:visible').click(); await page.locator("c-schedule-grid [data-cell]:visible").first().waitFor(); await page.waitForTimeout(900);
  const rail = page.locator('[data-id="generated-schedule"]:visible [data-id="rail"]');
  for (const w of [1920, 1440, 1280, 1100, 1000, 900, 390, 360]) { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(300); console.log("seven days", w, await rail.evaluate((r: any) => r.dataset.fold), JSON.stringify(await rail.evaluate((r: any) => ({ h: r.getBoundingClientRect().height, right: r.getBoundingClientRect().right, parts: [...r.children].map((c: any) => { const b = c.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.right), c.querySelectorAll("button").length]; }) })))); if (w === 1440 || w === 390) await page.screenshot({ path: `${P}/19-seven-${w}.png` }); }
}, { at: "try/small/" }));
await step("copied day", () => chrome.walked({ width: 900, height: 900 }, async (page: any) => {
  page.setDefaultTimeout(6000); await page.locator('c-roots [data-card="weeks"]').waitFor(); await page.waitForTimeout(1200); await go(page, "manualBuild"); const man = page.locator('[data-id="manual-build"]:visible').first(); await man.locator('[data-id="start-week"] button').click(); await page.waitForTimeout(1500);
  await man.locator('[data-id="edit-menu"] [data-id="button"]').first().click(); await page.keyboard.press("Escape"); const c = man.locator("c-schedule-grid [data-cell]"); await c.nth(25).focus(); await page.keyboard.press("Enter"); await man.locator('[data-id="slot-input"]').fill("Dance"); await page.keyboard.press("Enter"); await page.waitForTimeout(700); await man.locator('[data-id="edit-menu"] [data-id="button"]').first().click(); await man.getByRole("menuitem", { name: "Clear Day" }).click(); await page.waitForTimeout(900); const yes = page.locator('[data-id="yes"]:visible'); if (await yes.count()) await yes.first().click(); await page.waitForTimeout(700); await page.screenshot({ path: `${P}/20-undo-900.png` });
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400); await page.screenshot({ path: `${P}/20-undo-390.png` });
}, { at: "try/medium/" }));
await chrome.stop();
