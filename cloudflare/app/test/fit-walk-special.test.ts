/** A special day's schedule at a desk's width and the narrowest, and whether it fits (fit-walk.ts). */
import { it } from "node:test";
import { FILE, fitWalk, openNew, shot, mustShow } from "./fit-walk.ts";

fitWalk("special", ({ w, at, walk }) => {
  it(`special schedule: form, import, refused file, ${w}`, () =>
    walk(async (page) => {
      await openNew(page, "special-events", "Sports Day");
      await shot(page, at("special-start"), [
        "items",
        { has: '[data-id="plan-name"]:visible' }
      ]);
      await page.locator('[data-id="add-block"]').click();
      await page.locator('[data-id="frame-form"]').waitFor();
      await shot(page, at("special-form"), [
        "items",
        { has: '[data-id="frame-form"]:visible' }
      ]);
      await page.locator('[data-id="form-cancel"]').click();
      await page.locator('[data-id="import-file"]').setInputFiles({
        name: "sports-day.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(FILE)
      });
      await page
        .locator('[data-id="import-note"], [data-id="import-lines"]')
        .first()
        .waitFor();
      await mustShow(
        page,
        at("special-imported"),
        '[data-id="import-note"]',
        /^Imported: 4 cells placed$/
      );
      await shot(page, at("special-imported"), [
        "bar",
        "message",
        { has: '[data-id="plan-name"]:visible' }
      ]);
      await page.locator('[data-id="import-file"]').setInputFiles({
        name: "picture.png",
        mimeType: "image/png",
        buffer: Buffer.from("not a schedule")
      });
      await page.locator('[data-id="error"]').waitFor();
      await mustShow(
        page,
        at("special-refused"),
        '[data-id="error"]',
        /wasn't imported/
      );
      await shot(page, at("special-refused"), [
        "bar",
        "message",
        { has: '[data-id="plan-name"]:visible' }
      ]);
    }));
});
