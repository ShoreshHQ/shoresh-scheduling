/** The setup tables, their details and hover words, at a desk's width and the narrowest, and whether they fit (fit-walk.ts). */
import { it } from "node:test";
import { fitWalk, shot, to, toNamed } from "./fit-walk.ts";

fitWalk("setup", ({ w, at, walk }) => {
  it(`setup tables and details, ${w}`, () =>
    walk(async (page) => {
      await to(page, "programs");
      const chips = page
        .locator(".chip-box:not(:checked) + .chip-face")
        .first();
      await chips.waitFor();
      await page.waitForTimeout(600);
      await shot(page, at("setup-programs"), [{ has: ".chip-face:visible" }]);
      await to(page, "activities");
      await page
        .locator('[data-screen="activities"] lightning-input input')
        .first()
        .waitFor();
      await page.waitForTimeout(600);
      await shot(page, at("setup-activities"), [
        { has: '[data-screen="activities"]:visible lightning-input input' }
      ]);
      await page
        .locator('[data-screen="activities"]:visible [data-id="details"]')
        .first()
        .click();
      await page.waitForTimeout(700);
      await shot(page, at("setup-activity-details"), [
        "items",
        { has: 'c-activity-details [data-id="close"]:visible' }
      ]);
      await toNamed(page, "Electives");
      await page.waitForTimeout(700);
      await shot(page, at("setup-electives"), [
        { has: '[data-id="details"]:visible' }
      ]);
      await page.locator('[data-id="details"]:visible').first().click();
      await page.waitForTimeout(700);
      await shot(page, at("setup-elective-details"), [
        "items",
        { has: 'c-elective-details [data-id="close"]:visible' }
      ]);
      const pick = page.locator('[data-id="name-input"]:visible').first();
      await pick.click();
      await pick.press("ArrowDown");
      await pick.press("ArrowDown");
      await page
        .locator('[data-id="name-options"] .option_on')
        .first()
        .waitFor();
      await shot(page, at("setup-name-pick"), ["items", "choice"]);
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
      await shot(page, at("dot-words"), [
        { has: '[data-id="same-name"] [data-id="dot"]:visible' }
      ]);
    }));
});
