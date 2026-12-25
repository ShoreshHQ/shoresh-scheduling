/**
 * Walks the experiment's one path in a real Chrome, by pointer and then by keyboard alone, and says
 * what it saw: `node app/walk.ts <folder for pictures> [native] [a built folder]`. It stops at the first thing that
 * isn't so, and at anything the browser complains about.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Page } from "playwright-core";
import { buildApp, type Shadow } from "./build.ts";
import { serveApp } from "./serve.ts";

const { chromium } = createRequire(
  path.resolve(import.meta.dirname, "../../package.json")
)("playwright-core") as typeof import("playwright-core");

const [, , folder = "", asked, already] = process.argv;
if (folder === "") {
  throw new Error("Give a folder for the pictures.");
}
mkdirSync(folder, { recursive: true });
const shadow: Shadow = asked === "native" ? "native" : "imitation";

const FIRST_GROUP = '[data-screen="groups"] lightning-input input';
const BUILT_CELL = "c-schedule-grid [data-cell]";

/** The words of what the cursor is on, looking inside components. */
const focused = (page: Page): Promise<string> =>
  page.evaluate(() => {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) {
      at = at.shadowRoot.activeElement;
    }
    return at === null || at === document.body
      ? ""
      : `${at.tagName} ${at.getAttribute("aria-label") ?? ""} ${at.textContent} ${at instanceof HTMLInputElement ? at.value : ""}`
          .replace(/\s+/g, " ")
          .trim();
  });

/** Tab until the cursor is on this, as a person would. */
async function tabTo(page: Page, what: RegExp, most = 80): Promise<number> {
  for (let n = 1; n <= most; n++) {
    await page.keyboard.press("Tab");
    if (what.test(await focused(page))) {
      return n;
    }
  }
  throw new Error(`${String(most)} Tabs never reached ${String(what)}`);
}

const menu = (page: Page, screen: string) =>
  page.locator(`c-menu [data-screen="${screen}"]`);

const saved = (page: Page) =>
  page.locator('[data-id="saved"]:visible', { hasText: "Saved" }).first();

async function timed(work: () => Promise<unknown>): Promise<number> {
  const from = performance.now();
  await work();
  return Math.round(performance.now() - from);
}

async function walked(
  url: string,
  size: { width: number; height: number },
  walk: (page: Page) => Promise<void>
): Promise<void> {
  const context = await browser.newContext({ viewport: size });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const complaints: string[] = [];
  page.on("console", (said) => {
    if (["error", "warning"].includes(said.type())) {
      complaints.push(said.text());
    }
  });
  page.on("pageerror", (error) => complaints.push(error.message));
  await page.goto(url);
  await page.locator('c-roots [data-card="weeks"]').waitFor();
  await walk(page);
  assert.deepEqual(complaints, [], "the browser complained");
  await context.close();
}

if (already === undefined) {
  await buildApp(shadow);
}
const server = await serveApp(0, already);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const shot = (page: Page, name: string): Promise<unknown> =>
    page.screenshot({ path: path.join(folder, `${shadow}-${name}.png`) });

  await walked(server.url, { width: 1440, height: 900 }, async (page) => {
    const drawn = await page.evaluate(() => Math.round(performance.now()));
    await page.waitForTimeout(500);
    const start = await page.evaluate(() => ({
      paint: Math.round(
        performance.getEntriesByName("first-contentful-paint")[0]?.startTime ??
          0
      ),
      size: performance
        .getEntriesByType("resource")
        .map(
          (one) =>
            `${one.name.split("/").at(-1) ?? ""} ${String(Math.round((one as PerformanceResourceTiming).transferSize / 1024))} KB`
        )
    }));
    console.log(
      "first paint",
      start.paint,
      "ms; Roots' cards by",
      drawn,
      "ms;",
      start.size.join(", ")
    );
    await page.waitForTimeout(2500);
    await shot(page, "1-roots");
    // The dot field is alive: under a moving pointer its picture changes.
    const dots = page.locator("c-dot-field canvas").first();
    const still = await dots.evaluate((el) =>
      (el as HTMLCanvasElement).toDataURL()
    );
    const box = await page.locator("c-dot-field").first().boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 330, box.y + 520);
    await page.mouse.move(box.x + 380, box.y + 540, { steps: 8 });
    await page.waitForTimeout(150);
    assert.notEqual(
      await dots.evaluate((el) => (el as HTMLCanvasElement).toDataURL()),
      still
    );

    const field = page.locator(FIRST_GROUP).first();
    console.log(
      "Groups opened in",
      await timed(async () => {
        await menu(page, "groups").click();
        await field.waitFor();
      }),
      "ms"
    );
    assert.equal(await field.inputValue(), "Acorns");
    await field.fill("Acorn Owls");
    await field.press("Enter");
    await saved(page).waitFor();
    await shot(page, "2-groups");

    console.log(
      "Generated Schedule opened in",
      await timed(async () => {
        await menu(page, "generatedSchedule").click();
        await page.locator('[data-id="generate"] button').waitFor();
      }),
      "ms"
    );
    console.log(
      "generated and saved in",
      await timed(async () => {
        await page.locator('[data-id="generate"] button').click();
        await page.locator(BUILT_CELL).first().waitFor();
        await page.waitForFunction(
          () => sessionStorage.getItem("app-week") !== null
        );
      }),
      "ms"
    );
    const cells = async (): Promise<string[]> =>
      (await page.locator(BUILT_CELL).allInnerTexts()).map((text) =>
        text.trim()
      );
    await page.waitForTimeout(1200);
    const built = await cells();
    assert.ok(built.filter((text) => text !== "").length > 30);
    await page.reload();
    await page.locator(BUILT_CELL).first().waitFor();
    await page
      .locator("c-schedule-grid")
      .getByText("Acorn Owls")
      .first()
      .waitFor();
    await page.waitForTimeout(800);
    assert.deepEqual(await cells(), built);
    await shot(page, "3-week-after-reload");
    await menu(page, "roots").click();
    await page.waitForTimeout(1500);
    await shot(page, "4-roots-built");
  });
  console.log("by pointer: done");

  await walked(server.url, { width: 1440, height: 900 }, async (page) => {
    console.log("Tabs to Bunks:", await tabTo(page, /^A Bunks/));
    await page.keyboard.press("Enter");
    await page.locator(FIRST_GROUP).first().waitFor();
    await page.waitForTimeout(900);
    console.log("the cursor is on:", (await focused(page)).slice(0, 60));
    console.log("Tabs to the name:", await tabTo(page, /^INPUT .*Acorns$/));
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Acorn Owls");
    // The next field is a choice: opened, moved in and left by key, choosing nothing.
    await page.keyboard.press("Tab");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await shot(page, "5-keyboard-choice");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await tabTo(page, /Badgers$/);
    await saved(page).waitFor();
    await page.keyboard.press("Home");
    for (
      let n = 0;
      !(await focused(page)).startsWith("A Generated Schedule");
      n++
    ) {
      assert.ok(n < 60, "Shift+Tab never came back to the menu");
      await page.keyboard.press("Shift+Tab");
    }
    await page.keyboard.press("Enter");
    await page.locator('[data-id="generate"] button').waitFor();
    await tabTo(page, /^BUTTON .*Generate a schedule/);
    await page.keyboard.press("Enter");
    await page.locator(BUILT_CELL).first().waitFor();
    await page.waitForTimeout(1500);
    console.log("after building, on:", (await focused(page)).slice(0, 60));
    await page.reload();
    await page.locator(BUILT_CELL).first().waitFor();
    await page
      .locator("c-schedule-grid")
      .getByText("Acorn Owls")
      .first()
      .waitFor();
  });
  console.log("by keyboard: done");

  for (const [name, width, height] of [
    ["1024", 1024, 768],
    ["390", 390, 844]
  ] as const) {
    await walked(server.url, { width, height }, async (page) => {
      await page.waitForTimeout(2500);
      await shot(page, `6-roots-${name}`);
      await menu(page, "groups").click();
      await page.locator(FIRST_GROUP).first().waitFor();
      await page.waitForTimeout(800);
      await shot(page, `7-groups-${name}`);
    });
  }
} finally {
  await browser.close();
  await server.stop();
}
