/**
 * Something is always seen to be happening while a camp opens or saves, walked in a real Chrome: the
 * page's outline and its bar, a slow line, a file that failed, a save on its way (on the Worker on this
 * computer, as a camp's own site), leaving meanwhile, and seats that are still coming.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { Page, Route } from "playwright-core";
import { summer, wholeSave } from "../../bench/big-camp.ts";
import { atTheSet } from "../../bench/lines.ts";
import { localCamp } from "../../local/camp.ts";
import { OWNER, startLocal, type LocalServer } from "../../local/server.ts";
import {
  focused,
  NARROWEST,
  picture,
  resize,
  useChrome,
  type Served,
  type Size
} from "./chrome.ts";
import { menuGo } from "./menu-go.ts";
import { NOT_OPENED, SLOW } from "../page/opening-words.ts";

const DESK: Size = { width: 1440, height: 900 };
const MIDDLE: Size = { width: 1024, height: 768 };
const WIDTHS = [DESK, MIDDLE, NARROWEST] as const;

/** Held until it is let go, so that what shows meanwhile can be looked at. */
function held() {
  let letGo = (): void => undefined;
  const gate = new Promise<void>((open) => {
    letGo = open;
  });
  return {
    letGo: (): void => {
      letGo();
    },
    route: async (route: Route): Promise<void> => {
      await gate;
      await route.continue();
    }
  };
}

const opening = (page: Page) => page.locator("#opening");
const heading = (page: Page) => opening(page).locator('[data-part="title"]');
const how = (page: Page) => opening(page).locator('[data-part="how"]');
const outline = (page: Page) => opening(page).locator('[data-part="outline"]');

type Box = readonly [x: number, y: number, width: number, height: number];
interface First {
  readonly front: readonly Box[];
  readonly behind: readonly Box[];
  readonly menu: readonly Box[];
  readonly main: readonly Box[];
  readonly tool: readonly Box[];
}

/** Notes where the real page puts things at the first frame that has Roots' cards, before it moves. */
const notesTheFirstPaint = (page: Page): Promise<void> =>
  page.addInitScript(() => {
    const within = (root: Document | ShadowRoot, said: string): Element[] =>
      [...root.querySelectorAll("*")].flatMap((one) => [
        ...(one.matches(said) ? [one] : []),
        ...(one.shadowRoot ? within(one.shadowRoot, said) : [])
      ]);
    const boxes = (said: string) =>
      within(document, said).flatMap((one) => {
        const { x, y, width, height } = one.getBoundingClientRect();
        return height > 0 ? [[x, y, width, height]] : [];
      });
    const take = (): void => {
      const front = boxes(".card[data-front]");
      if (front.length < 3) {
        requestAnimationFrame(take);
        return;
      }
      Object.assign(window, {
        first: {
          front,
          behind: boxes(".card:not([data-front]):not([data-gone])"),
          menu: boxes("c-menu"),
          main: boxes(".roots"),
          tool: boxes(".tools button")
        }
      });
    };
    requestAnimationFrame(take);
  });

/** The outline stands, within a few px, where the page that takes its place first puts the same. */
async function outlineIsThePage(
  page: Page,
  release: () => void
): Promise<void> {
  await outline(page).waitFor({ state: "attached" });
  const drawn = await page.evaluate(() => {
    const of = (part: string) =>
      [...document.querySelectorAll(`#opening [data-part="${part}"]`)].map(
        (one) => {
          const { x, y, width, height } = one.getBoundingClientRect();
          return [x, y, width, height];
        }
      );
    return {
      front: of("front"),
      behind: of("behind"),
      menu: of("menu"),
      main: of("main"),
      tool: of("tool")
    };
  });
  assert.deepEqual([drawn.front.length, drawn.behind.length], [3, 6]);
  release();
  const real = (await (
    await page.waitForFunction(() => (window as { first?: unknown }).first)
  ).jsonValue()) as First;
  const near = (
    part: string,
    one: number,
    other: number | undefined,
    within: number
  ): void => {
    assert.ok(
      other !== undefined && Math.abs(one - other) <= within,
      `${part}: drawn at ${String(Math.round(one))}, really at ${String(other && Math.round(other))}`
    );
  };
  const off: string[] = [];
  const check = (work: () => void): void => {
    try {
      work();
    } catch (error) {
      off.push((error as Error).message);
    }
  };
  drawn.front.forEach(([x = 0, y = 0, width = 0, height = 0], at) => {
    const is = real.front[at];
    check(() => near(`card ${String(at)} x`, x, is?.[0], 4));
    check(() => near(`card ${String(at)} y`, y, is?.[1], 4));
    check(() => near(`card ${String(at)} width`, width, is?.[2], 4));
    check(() => near(`card ${String(at)} height`, height, is?.[3], 4));
  });
  // The farthest card behind is the highest of them all.
  const highest = (all: readonly (readonly number[])[]): number =>
    Math.min(...all.map(([, y = 0]) => y));
  check(() =>
    near("the cards behind", highest(drawn.behind), highest(real.behind), 6)
  );
  for (const [part, sides] of [
    ["menu", [0, 1, 2]],
    ["main", [0, 1, 2, 3]],
    ["tool", [0, 1, 2, 3]]
  ] as const) {
    for (const side of sides) {
      check(() =>
        near(
          `${part} side ${String(side)}`,
          drawn[part][0]?.[side] ?? NaN,
          real[part][0]?.[side],
          4
        )
      );
    }
  }
  assert.deepEqual(off, []);
}

/** The browser's own slowing of its line, in bytes a second. */
async function slowedTo(
  page: Page,
  { down, up }: { readonly down: number; readonly up: number }
): Promise<void> {
  const chrome = await page.context().newCDPSession(page);
  await chrome.send("Network.enable");
  await chrome.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 100,
    downloadThroughput: down,
    uploadThroughput: up
  });
}

/** What the bar has said it holds, each time it said something new. */
const notesTheBar = (page: Page): Promise<void> =>
  page.addInitScript(() => {
    const said: number[] = [];
    Object.assign(window, { barSaid: said });
    const look = (): void => {
      const width = Number.parseFloat(
        document
          .querySelector('#opening-bar [data-part="filled"]')
          ?.getAttribute("width") ?? ""
      );
      if (Number.isFinite(width) && width !== said.at(-1)) {
        said.push(width);
      }
      requestAnimationFrame(look);
    };
    look();
  });

describe("a camp opening, walked", () => {
  const chrome = useChrome();

  for (const size of WIDTHS) {
    const width = String(size.width);
    it(`shows the page in outline and fills its bar as its files arrive: ${width}`, () => {
      const camp = held();
      return chrome.walked(
        size,
        async (page) => {
          await heading(page).getByText("Opening Medium Camp").waitFor();
          // The styles and the app have come, two of three, and the camp's file hasn't.
          await page
            .locator('#opening-bar [data-part="filled"][width="67%"]')
            .waitFor({ state: "attached" });
          await outline(page).waitFor();
          const filled = await page
            .locator('#opening-bar [data-part="filled"]')
            .boundingBox();
          assert.equal(filled?.x, 0);
          assert.ok(Math.abs((filled?.width ?? 0) - size.width * 0.67) < 2);
          await page.waitForTimeout(600);
          await picture(page, `loading-opening-halfway-${width}`);
          camp.letGo();
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          assert.equal(await opening(page).count(), 0);
          // The keyboard is on the screen's heading, not lost with the outline.
          await page.waitForFunction(
            () => document.activeElement !== document.body
          );
          assert.match(await focused(page), /Roots/);
          await picture(page, `loading-after-outline-${width}`);
        },
        { start: (page) => page.route("**/camps/medium.json", camp.route) }
      );
    });

    it(`draws the outline where the preview's page first puts things: ${width}`, () => {
      const app = held();
      return chrome.walked(
        size,
        async (page) => {
          await outlineIsThePage(page, app.letGo);
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          assert.equal(
            await page.locator('#opening-bar [data-part="filled"]').count(),
            0
          );
        },
        {
          start: async (page) => {
            await notesTheFirstPaint(page);
            await page.route("**/app.js", app.route);
          }
        }
      );
    });

    it(`says a quiet line is slow, and still tries: ${width}`, () => {
      const app = held();
      return chrome.walked(
        size,
        async (page) => {
          await how(page).getByText(SLOW).waitFor({ timeout: 25_000 });
          await opening(page).getByRole("link", { name: "Reload" }).waitFor();
          await heading(page).getByText("Opening Medium Camp").waitFor();
          await picture(page, `loading-slow-connection-${width}`);
          app.letGo();
          await page.locator('c-roots [data-card="weeks"]').waitFor();
        },
        { start: (page) => page.route("**/app.js", app.route) }
      );
    });

    it(`says it didn't open once a file has failed, with no outline left: ${width}`, () =>
      chrome.walked(
        size,
        async (page) => {
          await heading(page).getByText(NOT_OPENED).waitFor();
          await opening(page).getByRole("link", { name: "Reload" }).waitFor();
          await outline(page).waitFor({ state: "hidden" });
          await picture(page, `loading-did-not-open-${width}`);
        },
        {
          allowed: [/Failed to load resource/],
          start: (page) => page.route("**/app.js", (route) => route.abort())
        }
      ));
  }

  it("on a slowed line, fills its bar only forward as the files really arrive", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor({
          timeout: 60_000
        });
        const said = await page.evaluate(
          () => (window as unknown as { barSaid: number[] }).barSaid
        );
        assert.ok(
          said.filter((one) => one > 0 && one < 100).length > 0,
          String(said)
        );
        assert.deepEqual(
          said,
          [...said].sort((a, b) => a - b)
        );
      },
      {
        start: async (page) => {
          await notesTheBar(page);
          await slowedTo(page, { down: 400_000, up: 400_000 });
        }
      }
    ));

  it("says JavaScript is needed where it is in sight, when it is off", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const bare = await page
          .context()
          .browser()
          ?.newContext({ viewport: DESK, javaScriptEnabled: false });
        assert.ok(bare);
        try {
          const off = await bare.newPage();
          await off.goto(page.url());
          const said = await off.locator("noscript").boundingBox();
          assert.ok(
            said && said.y + said.height <= DESK.height,
            JSON.stringify(said)
          );
        } finally {
          await bare.close();
        }
        await page.locator('c-roots [data-card="weeks"]').waitFor();
      },
      {}
    ));

  it("shows nothing of the outline at first, so a quick opening doesn't flash", () => {
    const app = held();
    return chrome.walked(
      DESK,
      async (page) => {
        const seen = (): Promise<string> =>
          outline(page).evaluate((one) => getComputedStyle(one).opacity);
        await outline(page).waitFor({ state: "attached" });
        assert.equal(await seen(), "0");
        await page.waitForTimeout(800);
        assert.equal(await seen(), "1");
        app.letGo();
        await page.locator('c-roots [data-card="weeks"]').waitFor();
      },
      { start: (page) => page.route("**/app.js", app.route) }
    );
  });

  it("keeps still for someone who asked for less motion, claiming no amount", () => {
    const app = held();
    return chrome.walked(
      DESK,
      async (page) => {
        await opening(page).waitFor();
        await page.waitForTimeout(500);
        assert.equal(
          await page.evaluate(() => document.getAnimations().length),
          0
        );
        app.letGo();
        await page.locator('c-roots [data-card="weeks"]').waitFor();
      },
      {
        start: async (page) => {
          await page.emulateMedia({ reducedMotion: "reduce" });
          await page.route("**/app.js", app.route);
        }
      }
    );
  });
});

let server: LocalServer;

/** The Worker on this computer as a camp's own site. */
async function ownCamp(): Promise<Served> {
  const recordsIn = mkdtempSync(path.join(tmpdir(), "loading-"));
  server = await startLocal({
    minutes: 5,
    recordsIn,
    settings: { LOCAL_PEOPLE: undefined }
  });
  return {
    url: `${server.url}/`,
    stop: async () => {
      await server.stop();
      rmSync(recordsIn, { recursive: true, force: true });
    }
  };
}

const signedIn = async (page: Page): Promise<void> => {
  await page.setExtraHTTPHeaders({
    "cf-access-jwt-assertion": server.access.signIn(OWNER)
  });
};

const wouldAsk = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const leaving = new Event("beforeunload", { cancelable: true });
    dispatchEvent(leaving);
    return leaving.defaultPrevented;
  });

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
          // Names that hardly pack, so that sending them takes a while.
          buffer: Buffer.from(
            [
              "Program,Days",
              ...Array.from(
                { length: 900 },
                () => `Program ${randomUUID()},Monday`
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
          assert.equal(how, "part", last);
          shares.push(Number(share));
        }
        assert.ok((shares.at(-1) ?? 1) < 1, String(shares));
        assert.deepEqual(
          shares,
          [...shares].sort((a, b) => a - b)
        );
        await picture(page, "loading-import-sending-1440");
        await slowedTo(page, { down: -1, up: -1 });
        await panel.locator('[data-id="saved"]').waitFor({ timeout: 90_000 });
        assert.equal(await page.locator("[data-saying]").count(), 0);
      },
      { at: "", start: signedIn }
    ));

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
});

/** A camp named, with its first season, by whichever walk came first. */
async function begun(page: Page): Promise<void> {
  const name = page.locator('[data-id="camp-name"] input');
  await page
    .locator('[data-id="camp-name"] input, c-roots [data-card="weeks"]')
    .first()
    .waitFor();
  if (await name.isVisible()) {
    await name.fill("Maple Grove");
    await page.getByRole("button", { name: /^Create camp/i }).click();
    await season(page);
  }
}

async function season(page: Page): Promise<void> {
  await page.locator('[data-field="name"] input').fill("Summer 2026");
  await page.locator('[data-field="start"] input').fill("2026-06-22");
  await page.locator('[data-field="end"] input').fill("2026-07-03");
  await page.getByRole("button", { name: /^Create/ }).click();
  await page.locator('c-roots [data-card="weeks"]').waitFor();
}

/** A made-up summer with seats assigned, saved to the camp before the page opens. */
async function withSeats(): Promise<void> {
  const one = atTheSet(summer(1));
  const camp = { id: "camp", name: "Maple Grove" };
  const named = {
    format: 1,
    kind: "campNamed",
    id: "camp",
    bundle: null,
    row: camp
  };
  const reply = await localCamp(server, "camp").send(
    `${server.url}/camp/save`,
    {
      method: "POST",
      body: JSON.stringify(
        wholeSave(0, {
          ...one,
          finalized: [...one.finalized, named as (typeof one.finalized)[number]]
        })
      )
    }
  );
  const said = await reply.text();
  assert.match(said, /"revision"/);
}

const isOfARun = (route: Route): boolean =>
  (route.request().postData() ?? "").includes('"run"');

describe("seats still coming, walked", () => {
  const chrome = useChrome(ownCamp);
  let isFilled = false;
  /** Once for this camp, by whichever walk comes first. */
  const filled = async (): Promise<void> => {
    if (!isFilled) {
      isFilled = true;
      await withSeats();
    }
  };

  it("are grey where they will be, say so when they can't be read, and come on Try Again", () => {
    let mode: "hold" | "fail" | "go" = "go";
    const first = held();
    return chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        mode = "hold";
        await menuGo(page, "electiveSeats");
        const grey = page.locator('[data-id="board"] [data-id="waiting"]');
        await grey.waitFor();
        // The menu keeps working while it waits.
        await menuGo(page, "roots");
        await menuGo(page, "electiveSeats");
        await grey.waitFor();
        for (const size of WIDTHS) {
          await resize(page, size);
          await page.waitForTimeout(300);
          await picture(page, `loading-seats-waiting-${String(size.width)}`);
        }
        await resize(page, DESK);
        mode = "fail";
        first.letGo();
        const again = page.locator('[data-id="board"] [data-id="try-again"]');
        await again.waitFor();
        await picture(page, "loading-seats-not-read-1440");
        // Clear reads them too: the same words where its table would be, and the same way on.
        await page
          .locator('[data-id="build-menu"] > [data-id="button"]:visible')
          .first()
          .click();
        await page.locator('[data-id="clear-open"]').click();
        const clearAgain = page.locator(
          '[data-id="clear"] [data-id="try-again"]'
        );
        await clearAgain.waitFor();
        mode = "go";
        await clearAgain.click();
        await page.locator('[data-id="clear-table"]').waitFor();
        await page.keyboard.press("Escape");
        await again.click();
        await page.locator('[data-id="by-offering"]').waitFor();
        assert.equal(await grey.count(), 0);
        assert.notEqual(await focused(page), "");
      },
      {
        at: "",
        // The reads refused on purpose: one for each opening that waited on the run, then Clear's.
        allowed: Array.from({ length: 8 }, () => /status of 503/),
        start: async (page) => {
          await filled();
          await signedIn(page);
          await page.route("**/camp/read", async (route) => {
            if (!isOfARun(route) || mode === "go") {
              await route.continue();
              return;
            }
            if (mode === "hold") {
              await first.route(route);
              return;
            }
            await route.fulfill({ status: 503, body: "gone" });
          });
        }
      }
    );
  });

  for (const size of WIDTHS) {
    it(`draws the outline where a camp's own page first puts things: ${String(size.width)}`, () => {
      const app = held();
      return chrome.walked(
        size,
        async (page) => {
          await outlineIsThePage(page, app.letGo);
        },
        {
          at: "",
          start: async (page) => {
            await filled();
            await signedIn(page);
            await notesTheFirstPaint(page);
            await page.route("**/app.js", app.route);
          }
        }
      );
    });
  }

  for (const size of WIDTHS) {
    it(`keep their room, so nothing moves when they come: ${String(size.width)}`, () => {
      const first = held();
      return chrome.walked(
        size,
        async (page) => {
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          await menuGo(page, "electiveSeats");
          const board = page.locator('[data-id="board"]');
          await board.locator('[data-id="waiting"]').waitFor();
          // The grey shows a moment after it is there.
          await page.waitForTimeout(600);
          const kept = [
            '[data-id="work"]',
            '[data-id="week"] button',
            '[data-view="camper"], [data-id="view-picker"] button',
            '[data-id="build-menu"] button'
          ];
          const boxes = async () =>
            Promise.all(
              kept.map(async (one) => {
                const seen = page.locator(one).locator("visible=true");
                return (await seen.count()) > 0
                  ? seen.first().boundingBox()
                  : null;
              })
            );
          const before = await boxes();
          first.letGo();
          await page.locator('[data-id="by-offering"]').waitFor();
          await page.waitForTimeout(600);
          const after = await boxes();
          kept.forEach((one, at) => {
            const [was, is] = [before[at], after[at]];
            assert.ok(was && is, `${one} is there before and after`);
            for (const side of ["x", "y", "width", "height"] as const) {
              assert.ok(
                Math.abs(was[side] - is[side]) <= 3,
                `${one} ${side}: ${String(was[side])} then ${String(is[side])}`
              );
            }
          });
        },
        {
          at: "",
          start: async (page) => {
            await filled();
            await signedIn(page);
            await page.route("**/camp/read", async (route) => {
              if (isOfARun(route)) {
                await first.route(route);
                return;
              }
              await route.continue();
            });
          }
        }
      );
    });
  }

  it("leave Roots' elective picture grey until they come", () => {
    const first = held();
    return chrome.walked(
      DESK,
      async (page) => {
        const art = page
          .locator('c-roots [data-card="electiveSeats"] svg')
          .first();
        await page.waitForFunction(
          () => document.body.dataset["seats"] === "coming"
        );
        const seen = (): Promise<string> =>
          art.evaluate((one) => getComputedStyle(one).opacity);
        assert.equal(await seen(), "0.25");
        first.letGo();
        await page.waitForFunction(
          () => document.body.dataset["seats"] === undefined
        );
        assert.equal(await seen(), "1");
      },
      {
        at: "",
        start: async (page) => {
          await filled();
          await signedIn(page);
          await page.route("**/camp/read", async (route) => {
            if (isOfARun(route)) {
              await first.route(route);
              return;
            }
            await route.continue();
          });
        }
      }
    );
  });
});
