/** The setup tables, their details and hover words, a week with no days and a camp still to set up, at a desk's width and a phone's, and whether they fit (fit-walk.ts). */
import assert from "node:assert/strict";
import { it } from "node:test";
import { fitWalk, found, opened, shot, to, toNamed } from "./fit-walk.ts";

fitWalk("setup", ({ w, at, walk, chrome, size }) => {
  // A week that is only a Saturday and a Sunday has none of the days a program runs.
  it(`a week with no days, ${w}`, () =>
    walk(async (page) => {
      await to(page, "weeks");
      const weeks = page.locator('[data-screen="weeks"]');
      const field = (name: string) =>
        weeks.locator(`[data-field^="${name}"] input`).first();
      await field("StartDate").waitFor();
      const first = new Date(await field("StartDate").inputValue());
      first.setUTCDate(first.getUTCDate() + ((6 - first.getUTCDay() + 7) % 7));
      const next = new Date(first);
      next.setUTCDate(next.getUTCDate() + 1);
      await field("EndDate").fill(next.toISOString().slice(0, 10));
      await field("StartDate").fill(first.toISOString().slice(0, 10));
      await field("Name").press("Enter");
      await page.waitForTimeout(800);
      await to(page, "generatedSchedule");
      await page
        .getByText(/has no days/)
        .first()
        .waitFor();
      await shot(page, at("gs-no-days"));
    }));

  it(`a camp with its setup still needed, ${w}`, () =>
    chrome().walked(
      size,
      async (page) => {
        await page.getByRole("link", { name: "Start From Blank" }).click();
        const name = page.locator('[data-id="camp-name"] input');
        await name.waitFor();
        await name.fill("Maple Grove");
        await page.getByRole("button", { name: "Create camp" }).click();
        await page.locator('[data-field="name"] input').waitFor();
        await page.locator('[data-field="name"] input').fill("Summer 2031");
        await page.locator('[data-field="start"] input').fill("2031-06-23");
        await page.locator('[data-field="end"] input').fill("2031-07-04");
        await page.getByRole("button", { name: /^Create/ }).click();
        await opened(page);
        found.length = 0;
        await to(page, "weeks");
        const weeks = page.locator('[data-screen="weeks"]:visible');
        const field = (name: string) =>
          weeks.locator(`[data-field^="${name}"] input`).last();
        await field("Name").waitFor();
        await field("StartDate").fill("2031-06-23");
        await field("EndDate").fill("2031-06-27");
        await field("Name").fill("Week 1");
        await field("Name").press("Enter");
        await page
          .getByRole("button", { name: "Delete Week 1" })
          .waitFor({ state: "attached" });
        await to(page, "programs");
        const program = page
          .locator('[data-screen="programs"]:visible tr[data-row] input')
          .first();
        await program.fill("Day Camp");
        await program.press("Enter");
        await page
          .getByRole("button", { name: "Delete Day Camp" })
          .waitFor({ state: "attached" });
        await to(page, "generatedSchedule");
        await page
          .locator('[data-id="still-needed-box"]')
          .waitFor({ state: "attached" });
        await shot(page, at("gs-still-needed"));
        assert.deepEqual(found, []);
      },
      { at: "try/" }
    ));

  it(`setup tables and details, ${w}`, () =>
    walk(async (page) => {
      await to(page, "programs");
      const chips = page
        .locator(".chip-box:not(:checked) + .chip-face")
        .first();
      await chips.waitFor();
      await page.waitForTimeout(600);
      await shot(page, at("setup-programs"));
      await to(page, "activities");
      await page
        .locator('[data-screen="activities"] lightning-input input')
        .first()
        .waitFor();
      await page.waitForTimeout(600);
      await shot(page, at("setup-activities"));
      await page
        .locator('[data-screen="activities"]:visible [data-id="details"]')
        .first()
        .click();
      await page.waitForTimeout(700);
      await shot(page, at("setup-activity-details"));
      await toNamed(page, "Electives");
      await page.waitForTimeout(700);
      await shot(page, at("setup-electives"));
      await page.locator('[data-id="details"]:visible').first().click();
      await page.waitForTimeout(700);
      await shot(page, at("setup-elective-details"));
    }));

  it(`a hover word on a dot, ${w}`, () =>
    walk(async (page) => {
      await to(page, "activities");
      const table = page.locator('[data-screen="activities"]:visible');
      const last = table
        .locator("tr[data-row]")
        .last()
        .locator("input")
        .first();
      await last.waitFor();
      const name = await table
        .locator("tr[data-row]")
        .first()
        .locator("input")
        .first()
        .inputValue();
      await last.fill(name);
      await last.press("Enter");
      const dot = table
        .locator('[data-id="same-name"] [data-id="dot"]')
        .first();
      await dot.waitFor();
      await (w === "390" ? dot.click() : dot.hover());
      await page.waitForTimeout(500);
      await shot(page, at("dot-words"));
    }));
});
