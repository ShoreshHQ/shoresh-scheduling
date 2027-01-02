/**
 * A save on its way, walked on a camp's own site (the Worker on this computer): what the pressed button
 * says and shows, and the browser's question on leaving meanwhile.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { picture, useChrome } from "./chrome.ts";
import { menuGo } from "./menu-go.ts";
import {
  DESK,
  WIDTHS,
  held,
  slowedTo,
  ownCamp,
  signedIn,
  wouldAsk,
  begun,
  season
} from "./loading-steps.ts";
import { typeACamp } from "./typed-camp.ts";
import { go, twoOf, weekOn } from "./week-screens.ts";

describe("a save on a camp's own site, walked", () => {
  const chrome = useChrome(ownCamp);

  it("shows on the button pressed, asks before leaving, and takes no second press", () => {
    const save = held();
    let sent = 0;
    return chrome.walked(
      DESK,
      async (page) => {
        await page.locator('[data-id="camp-name"] input').fill("Maple Grove");
        assert.equal(await wouldAsk(page), false);
        const create = page.getByRole("button", { name: /^Creat/ });
        await create.click();
        // Nothing new for a save that may yet be quick.
        assert.equal(await page.locator("[data-saying]").count(), 0);
        const saying = page.locator('[data-saying="Creating"]');
        await saying.waitFor();
        assert.equal(await wouldAsk(page), true);
        await saying.click({ force: true });
        // Even where a screen leaves its button on, the press reaches nothing.
        assert.equal(
          await saying.evaluate((button: HTMLButtonElement) => {
            let presses = 0;
            button.addEventListener("click", () => presses++);
            const was = button.disabled;
            button.disabled = false;
            button.click();
            button.disabled = was;
            return presses;
          }),
          0
        );
        await page.waitForTimeout(200);
        await picture(page, "loading-save-first-1440");
        save.letGo();
        await saying.waitFor({ state: "detached" });
        await page.locator('[data-field="name"] input').waitFor();
        assert.equal(await wouldAsk(page), false);
        assert.equal(sent, 1);
        await season(page);
      },
      {
        at: "",
        start: async (page) => {
          await signedIn(page);
          await page.route("**/camp/save", async (route) => {
            sent += 1;
            await save.route(route);
          });
        }
      }
    );
  });

  it("shows on no button a save that no button started", () => {
    const save = held();
    let isHolding = false;
    return chrome.walked(
      DESK,
      async (page) => {
        await begun(page);
        await menuGo(page, "programs");
        const name = page
          .locator('[data-screen="programs"]:visible')
          .last()
          .locator("tr[data-row]")
          .last()
          .locator("input")
          .first();
        await name.waitFor();
        // Pressed a moment before, stays where it is, and saves nothing.
        await page.getByText("Download This List").first().click();
        await page.waitForTimeout(700);
        isHolding = true;
        await name.fill("Day Camp");
        await name.press("Enter");
        await page.locator(".saving-bar").waitFor({ state: "attached" });
        assert.equal(await page.locator("[data-saying]").count(), 0);
        save.letGo();
        await page.locator(".saving-bar").waitFor({ state: "detached" });
      },
      {
        at: "",
        start: async (page) => {
          await signedIn(page);
          await page.route("**/camp/save", async (route) => {
            if (isHolding) {
              await save.route(route);
            } else {
              await route.continue();
            }
          });
        }
      }
    );
  });

  for (const size of WIDTHS) {
    const width = String(size.width);
    it(`says it is importing while an Import is sent: ${width}`, () => {
      const save = held();
      let isHolding = false;
      return chrome.walked(
        size,
        async (page) => {
          await begun(page);
          await menuGo(page, "programs");
          await page
            .locator('[data-id="programs-list-import"] [data-id="open"]')
            .click();
          const panel = page.locator('[data-id="list-import"]:visible');
          await panel.locator('[data-id="file"]').setInputFiles({
            name: "list.csv",
            mimeType: "text/csv",
            buffer: Buffer.from(
              [
                "Program,Days",
                ...Array.from(
                  { length: 40 },
                  (_, n) => `Program ${width} ${String(n)},Monday`
                )
              ].join("\r\n")
            )
          });
          const press = panel.locator('[data-id="save"]');
          await press.waitFor();
          isHolding = true;
          await press.click();
          await page.locator("[data-saying]").waitFor();
          await page.waitForTimeout(300);
          if (size !== DESK) {
            await picture(page, `loading-import-sending-${width}`);
          }
          save.letGo();
          await panel.locator('[data-id="saved"]').waitFor();
          assert.equal(await page.locator("[data-saying]").count(), 0);
        },
        {
          at: "",
          start: async (page) => {
            await signedIn(page);
            await page.route("**/camp/save", async (route) => {
              if (isHolding) {
                await save.route(route);
              } else {
                await route.continue();
              }
            });
          }
        }
      );
    });
  }

  // Ends with the save still on its way: that the button lets go once answered is walked above, and
  // drawing this many programs, which no camp has, takes a slow computer minutes.
  it("on a slowed line, fills the Import button only as far as has really been sent", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await begun(page);
        await menuGo(page, "programs");
        await page
          .locator('[data-id="programs-list-import"] [data-id="open"]')
          .click();
        const panel = page.locator('[data-id="list-import"]:visible');
        await panel.locator('[data-id="file"]').setInputFiles({
          name: "list.csv",
          mimeType: "text/csv",
          // Names that hardly pack, so that sending them takes a while: longer ones, not more of them,
          // since GitHub's computers take minutes to draw 900 programs.
          buffer: Buffer.from(
            [
              "Program,Days",
              ...Array.from(
                { length: 650 },
                () => `${randomUUID()}${randomUUID()},Monday`
              )
            ].join("\r\n")
          )
        });
        const press = panel.locator('[data-id="save"]');
        await press.waitFor({ timeout: 60_000 });
        await slowedTo(page, { down: 400_000, up: 15_000 });
        await press.click();
        const button = page.locator("[data-saying]");
        const sent = (): Promise<string> =>
          button.evaluate((one) => {
            const { style } = one as HTMLElement;
            return `${one.getAttribute("data-sent") ?? ""} ${style.getPropertyValue("--sent")}`;
          });
        await button.waitFor({ timeout: 60_000 });
        let last = "";
        const shares: number[] = [];
        while (shares.every((one) => one < 0.4)) {
          await page.waitForTimeout(200);
          last = await sent();
          const [how, share] = last.split(" ");
          // Until the browser says how much has gone, no amount is claimed.
          if (how === "some" && shares.length === 0) {
            assert.equal(share, "0", last);
            continue;
          }
          assert.equal(how, "part", last);
          shares.push(Number(share));
        }
        assert.ok((shares.at(-1) ?? 1) < 1, String(shares));
        assert.deepEqual(
          shares,
          [...shares].sort((a, b) => a - b)
        );
        await picture(page, "loading-import-sending-1440");
      },
      { at: "", start: signedIn }
    ));
});

describe("a save a drag started, walked", () => {
  // A camp of its own: the typed one starts from nothing.
  const chrome = useChrome(ownCamp);

  it("shows on no button a save that a drag started", () => {
    const save = held();
    let isHolding = false;
    return chrome.walked(
      DESK,
      async (page) => {
        await typeACamp(page);
        await go(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        const week = weekOn(page, "generated-schedule");
        await week.cells.first().waitFor();
        await page.waitForTimeout(1200);
        const { one, other } = twoOf(await week.all());
        // A menu opened and shut again: the last press, and it saves nothing.
        const edit = week.within
          .locator('[data-id="edit-menu"] [data-id="button"]')
          .first();
        await edit.click();
        await edit.click();
        isHolding = true;
        await week.drag(week.at(one), week.at(other));
        const bar = page.locator(".saving-bar");
        await bar.waitFor({ state: "attached" });
        assert.equal(await page.locator("[data-saying]").count(), 0);
        // In the highlight's own colour, outside the app as it is.
        assert.equal(
          await bar.evaluate((one) => getComputedStyle(one, "::before").color),
          "rgb(31, 102, 81)"
        );
        save.letGo();
        await bar.waitFor({ state: "detached" });
      },
      {
        at: "",
        start: async (page) => {
          await signedIn(page);
          await page.route("**/camp/save", async (route) => {
            if (isHolding) {
              await save.route(route);
            } else {
              await route.continue();
            }
          });
        }
      }
    );
  });
});
