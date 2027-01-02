/** What the walks of something seen to be happening share (loading, saving and seats-coming). */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Page, Route } from "playwright-core";
import { OWNER, startLocal, type LocalServer } from "../../local/server.ts";
import { NARROWEST, type Served, type Size } from "./chrome.ts";

export const DESK: Size = { width: 1440, height: 900 };
export const MIDDLE: Size = { width: 1024, height: 768 };
export const WIDTHS = [DESK, MIDDLE, NARROWEST] as const;

/** Held until it is let go, so that what shows meanwhile can be looked at. */
export function held() {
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

/** The browser's own slowing of its line, in bytes a second. */
export async function slowedTo(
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

export let server: LocalServer;

/** The Worker on this computer as a camp's own site. */
export async function ownCamp(): Promise<Served> {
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

export const signedIn = async (page: Page): Promise<void> => {
  await page.setExtraHTTPHeaders({
    "cf-access-jwt-assertion": server.access.signIn(OWNER)
  });
};

export const wouldAsk = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const leaving = new Event("beforeunload", { cancelable: true });
    dispatchEvent(leaving);
    return leaving.defaultPrevented;
  });

/** A camp named, with its first season, by whichever walk came first. */
export async function begun(page: Page): Promise<void> {
  const name = page.locator('[data-id="camp-name"] input');
  // After an import Roots also has cards out of sight: any one in sight will do.
  await page
    .locator('[data-id="camp-name"] input, c-roots [data-card="weeks"]')
    .locator("visible=true")
    .first()
    .waitFor();
  if (await name.isVisible()) {
    await name.fill("Maple Grove");
    await page.getByRole("button", { name: /^Create camp/i }).click();
    await season(page);
  }
}

export async function season(page: Page): Promise<void> {
  await page.locator('[data-field="name"] input').fill("Summer 2026");
  await page.locator('[data-field="start"] input').fill("2026-06-22");
  await page.locator('[data-field="end"] input').fill("2026-07-03");
  await page.getByRole("button", { name: /^Create/ }).click();
  await page.locator('c-roots [data-card="weeks"]').waitFor();
}

export const opening = (page: Page) => page.locator("#opening");
export const outline = (page: Page) =>
  opening(page).locator('[data-part="outline"]');
type Box = readonly [x: number, y: number, width: number, height: number];
interface First {
  readonly front: readonly Box[];
  readonly behind: readonly Box[];
  readonly menu: readonly Box[];
  readonly main: readonly Box[];
  readonly tool: readonly Box[];
}

/** Notes where the real page puts things at the first frame that has Roots' cards, before it moves. */
export async function notesTheFirstPaint(page: Page): Promise<void> {
  await page.addInitScript(() => {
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
}

/** The outline stands, within a few px, where the page that takes its place first puts the same. */
export async function outlineIsThePage(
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
  // In the app's own font from its first frame: a computer's stand-in can be wider, as GitHub's is, and
  // then a button, and all above it, is elsewhere until the font comes.
  const faces = await page.evaluate(async () => {
    // The app asks for its list of fonts itself, once it runs: here, just before.
    const app = document.querySelector<HTMLLinkElement>(
      'link[href$="/app.css"]'
    );
    const list = document.createElement("link");
    list.rel = "stylesheet";
    list.href = new URL("fonts/fonts.css", app?.href).href;
    await new Promise((resolve, reject) => {
      list.addEventListener("load", resolve);
      list.addEventListener("error", reject);
      document.head.append(list);
    });
    const loaded = await Promise.all(
      ["400", "500", "600"].map((weight) =>
        document.fonts.load(`${weight} 13px Inter`)
      )
    );
    return loaded.map(({ length }) => length > 0);
  });
  assert.deepEqual(faces, [true, true, true], "the app's font is there");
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
    check(() => {
      near(`card ${String(at)} x`, x, is?.[0], 4);
    });
    check(() => {
      near(`card ${String(at)} y`, y, is?.[1], 4);
    });
    check(() => {
      near(`card ${String(at)} width`, width, is?.[2], 4);
    });
    check(() => {
      near(`card ${String(at)} height`, height, is?.[3], 4);
    });
  });
  // The farthest card behind is the highest of them all.
  const highest = (all: readonly (readonly number[])[]): number =>
    Math.min(...all.map(([, y = 0]) => y));
  check(() => {
    near("the cards behind", highest(drawn.behind), highest(real.behind), 6);
  });
  for (const [part, sides] of [
    ["menu", [0, 1, 2]],
    ["main", [0, 1, 2, 3]],
    ["tool", [0, 1, 2, 3]]
  ] as const) {
    for (const side of sides) {
      check(() => {
        near(
          `${part} side ${String(side)}`,
          drawn[part][0]?.[side] ?? NaN,
          real[part][0]?.[side],
          4
        );
      });
    }
  }
  assert.deepEqual(off, []);
}
