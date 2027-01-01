/**
 * The preview's first page, the choice of camp, in a real browser with the headers it is given online
 * (app/serve.ts): keyboard focus, high contrast, the narrowest screen, Back and Forward, the dot field
 * and a slow font. What it offers, and that each choice opens its camp: app/test/choice-walk.test.ts.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { buildApp } from "../app/build.ts";
import { serveApp } from "../app/serve.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { startBrowser, type Browser, type Page } from "../local/browser.ts";
import { PROBLEMS } from "./looks.ts";

const FIRST = trialCamps()[0]?.key ?? "";

const folder = mkdtempSync(path.join(tmpdir(), "choice-page-"));
let server: Awaited<ReturnType<typeof serveApp>>;
let browser: Browser;
before(async () => {
  await buildApp(folder);
  server = await serveApp(0, folder);
  browser = await startBrowser();
});
after(async () => {
  // The server stops even if the browser won't.
  try {
    await browser.stop();
  } finally {
    await server.stop();
    rmSync(folder, { recursive: true, force: true });
  }
});

const address = (...more: string[]): string =>
  `${server.url}try/${more.join("/")}`;

/** A new tab, as a visitor's, on the choice: nothing kept from any other. */
async function visit(): Promise<Page> {
  const page = await browser.page();
  await page.goto(address());
  // Not at the load, which comes before the cards are shown: a key before that has nothing to reach.
  await cardsCanBePressed(page);
  return page;
}

/** On this address, and loaded: a click before its styles come lands on what moves. */
const arrived = (page: Page, where: string): Promise<void> =>
  page.until(
    `location.pathname === ${JSON.stringify(where)} && document.readyState === "complete"`
  );

/** The camp has opened and is drawn: a tab shut while it still loads can fail to shut. */
const campShown = (page: Page): Promise<void> =>
  page.until(
    `(() => {
      const inside = (root) => root.querySelector('[data-card="weeks"]') !== null ||
        [...root.querySelectorAll("*")].some((one) => one.shadowRoot !== null && inside(one.shadowRoot));
      return document.readyState === "complete" && inside(document);
    })()`,
    10
  );

/**
 * The cards can be pressed: the page holds them back until its font is in (or 3 seconds are up),
 * and a card that is hidden can't take a key or a press. On a slow machine that is after the load.
 */
const cardsCanBePressed = (page: Page): Promise<void> =>
  page.until(
    `(() => { const card = document.querySelector("a.choice"); return card !== null && card.checkVisibility({ visibilityProperty: true }); })()`,
    10
  );

/** A frame has been drawn since now (and another after it), so the page has acted on what came before. */
const afterFrames = (page: Page): Promise<unknown> =>
  page.run(
    "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))"
  );

/** The dots are on the canvas: the first frame has been drawn. */
const dotsDrawn = (page: Page): Promise<void> =>
  page.until(
    `(() => {
      const canvas = document.querySelector("canvas.dots");
      if (canvas === null || canvas.width === 0) return false;
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true;
      return false;
    })()`,
    10
  );

describe("the choice", () => {
  it("is where the browser's Back and Forward go", async () => {
    const page = await visit();
    await page.click(`a[href='${FIRST}/']`);
    await arrived(page, `/try/${FIRST}/`);
    await campShown(page);
    await page.run("history.back()");
    await arrived(page, "/try/");
    await page.until("document.querySelector('.choice') !== null");
    await page.run("history.forward()");
    await arrived(page, `/try/${FIRST}/`);
    await campShown(page);
    await page.close();
  });

  it("at the narrowest screen: nothing cut off, big enough to press, dark enough to read, and named", async () => {
    const page = await visit();
    await page.size(768, 1024);
    assert.deepEqual(await page.run(PROBLEMS), []);
    // Big to press: the choices are tall and wide.
    const [tall, wide] = (await page.run(`(() => {
      const { height, width } = document.querySelector(".choice").getBoundingClientRect();
      return [height, width];
    })()`)) as [number, number];
    assert.ok(
      tall >= 44 && wide >= 768 / 4,
      `${String(tall)} by ${String(wide)}`
    );
    await page.close();
  });

  it("by keyboard, the card in focus has the design system's focus ring, and the others don't", async () => {
    const page = await visit();
    await page.press("Tab");
    // Its lift is a transition: the ring is read when that is over.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const [ring, on, off] = (await page.run(`(() => {
      const probe = document.createElement("div");
      probe.style.boxShadow = "var(--scheduler-focus-ring)";
      document.body.append(probe);
      const ring = getComputedStyle(probe).boxShadow;
      probe.remove();
      const [first, second] = document.querySelectorAll("a.choice");
      return [ring, getComputedStyle(first).boxShadow, getComputedStyle(second).boxShadow];
    })()`)) as string[];
    assert.ok(ring && ring !== "none");
    assert.ok(on?.includes(ring), `focused: ${String(on)}`);
    assert.ok(!off?.includes(ring), `not focused: ${String(off)}`);
    await page.close();
  });

  it("in high contrast, focus is seen on the choices", async () => {
    const page = await visit();
    await page.prefers("forced-colors", "active");
    await page.press("Tab");
    assert.equal(
      await page.run(`(() => {
        const { outlineStyle, outlineWidth } = getComputedStyle(document.activeElement);
        return outlineStyle !== "none" && parseFloat(outlineWidth) >= 2;
      })()`),
      true
    );
    await page.close();
  });
});

/** Counts every drawing of the dot field, and the strongest a dot has been drawn since, from the first. */
const COUNT_DRAWINGS = `window.drawn = 0;
  window.peak = 0;
  const clear = CanvasRenderingContext2D.prototype.clearRect;
  const fill = CanvasRenderingContext2D.prototype.fill;
  CanvasRenderingContext2D.prototype.clearRect = function (...all) {
    if (this.canvas.className === "dots") window.drawn += 1;
    return clear.apply(this, all);
  };
  CanvasRenderingContext2D.prototype.fill = function (...all) {
    if (this.canvas.className === "dots") {
      const alpha = Number(String(this.fillStyle).split(",").at(-1)?.replace(")", ""));
      window.peak = Math.max(window.peak, alpha);
    }
    return fill.apply(this, all);
  };`;

describe("the dot field", () => {
  /** The strongest a dot is drawn anywhere on the field: warm ones are stronger than the rest. */
  const strongest = (page: Page): Promise<number> =>
    page
      .run(
        `(() => {
      const canvas = document.querySelector("canvas.dots");
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      let most = 0;
      for (let i = 3; i < data.length; i += 4) most = Math.max(most, data[i]);
      return most;
    })()`
      )
      .then(Number);

  /** How many times the field has been drawn. A field at rest is drawn when it changes, never again. */
  const drawn = (page: Page): Promise<number> =>
    page.run("window.drawn").then(Number);

  /** A page that counts every drawing of the field, from its first. */
  async function counting(start: Browser = browser): Promise<Page> {
    const page = await start.page();
    await page.first(COUNT_DRAWINGS);
    await page.goto(address());
    await page.size(1280, 800);
    await dotsDrawn(page);
    await afterFrames(page);
    return page;
  }

  const moves = [
    [200, 200],
    [215, 210],
    [230, 220],
    [245, 230]
  ] as const;
  const wiggle = async (page: Page): Promise<void> => {
    for (const [x, y] of moves) {
      await page.mouseTo(x, y);
    }
    await afterFrames(page);
    await afterFrames(page);
  };

  it("warms near a mouse, and at once stops, at rest, when reduced motion is turned on", async () => {
    const page = await counting();
    const rest = await strongest(page);
    assert.ok(rest > 0, "there are dots");
    const resting = Number(await page.run("window.peak"));
    await wiggle(page);
    // Drawn warm, in some frame: what the tests below hold still.
    assert.ok(Number(await page.run("window.peak")) > resting, "a dot is warm");
    await page.prefers("prefers-reduced-motion", "reduce");
    await afterFrames(page);
    assert.equal(await strongest(page), rest, "at rest at once");
    const at = await drawn(page);
    for (const [x, y] of moves) {
      await page.mouseTo(x + 100, y + 100);
    }
    await afterFrames(page);
    await afterFrames(page);
    assert.equal(await strongest(page), rest, "and stay so");
    assert.equal(await drawn(page), at, "and nothing is drawn again");
    await page.close();
  });

  it("is hidden from screen readers", async () => {
    const page = await visit();
    await page.until("document.querySelector('canvas.dots') !== null");
    assert.deepEqual(
      await page.run(
        `[...document.querySelectorAll("canvas")].map((one) => [one.getAttribute("aria-hidden"), one.getAttribute("aria-label"), one.getAttribute("role"), one.textContent])`
      ),
      [["true", null, null, ""]]
    );
    await page.close();
  });

  it("is still drawn, and never drawn again, when reduced motion is on from the start", async () => {
    const page = await browser.page();
    await page.prefers("prefers-reduced-motion", "reduce");
    await page.first(COUNT_DRAWINGS);
    await page.goto(address());
    await page.size(1280, 800);
    await dotsDrawn(page);
    await afterFrames(page);
    const rest = await strongest(page);
    assert.ok(rest > 0, "the dots are there");
    const at = await drawn(page);
    assert.ok(at > 0, "and were drawn");
    await wiggle(page);
    assert.equal(await strongest(page), rest);
    assert.equal(await drawn(page), at, "and nothing is drawn again");
    await page.close();
  });

  it("is still, and never drawn again, for a finger or a pen on a computer that has a mouse", async () => {
    const page = await counting();
    const rest = await strongest(page);
    const at = await drawn(page);
    await page.otherPointerAcross("touch", [200, 200], [245, 230]);
    await page.otherPointerAcross("pen", [245, 230], [300, 260]);
    await afterFrames(page);
    await afterFrames(page);
    assert.equal(await strongest(page), rest);
    assert.equal(await drawn(page), at, "and nothing is drawn again");
    await page.close();
  });

  it("is still, and never drawn again, on a touch screen, whatever moves over it", async () => {
    const touch = await startBrowser("touch");
    try {
      const page = await counting(touch);
      const rest = await strongest(page);
      const at = await drawn(page);
      await wiggle(page);
      assert.equal(await strongest(page), rest);
      assert.equal(await drawn(page), at, "and nothing is drawn again");
      await page.close();
    } finally {
      await touch.stop();
    }
  });
});

describe("a slow font", () => {
  for (const slowScript of [false, true]) {
    it(`a font that arrives after the wait is over moves nothing, and the page has the system's by then${slowScript ? ", though the page's script came late" : ""}`, async () => {
      const page = await browser.page();
      await page.size(768, 1024);
      await page.first(`window.boxes = [];
      setInterval(() => {
        const one = document.querySelector("a.choice");
        const styled = [...document.querySelectorAll("link[rel=stylesheet]")].every((link) => link.sheet !== null);
        if (!styled || !one?.checkVisibility() || getComputedStyle(one).visibility !== "visible") return;
        const { left, width } = one.getBoundingClientRect();
        const place = (e) => (e ? e.offsetTop + place(e.offsetParent) : 0);
        const box = [place(one), left, width].join("|");
        if (box !== boxes.at(-1)) boxes.push(box);
      }, 5);`);
      // Longer than the 3 seconds it is waited for.
      await page.late(".woff2", 4500);
      if (slowScript) {
        // One clock for both: the cards come 3 seconds after the styles, and so does the system's font.
        await page.late("choice.js", 2500);
      }
      await page.run(`location.href = ${JSON.stringify(address())}`);
      await page.until("boxes.length > 0", 10);
      await page.until(
        "[...document.fonts].some((font) => font.status === 'loaded')",
        10
      );
      await new Promise((resolve) => setTimeout(resolve, 600));
      assert.equal(
        ((await page.run("boxes")) as string[]).length,
        1,
        String(await page.run("JSON.stringify(boxes)"))
      );
      assert.equal(
        await page.run(
          "getComputedStyle(document.documentElement).getPropertyValue('--scheduler-font-sans').includes('Inter')"
        ),
        false
      );
      await page.close();
    });
  }

  // Nothing pressable is shown before the page's font is in, or three seconds are up, so nothing moves
  // under a finger.
  for (const [when, trouble] of [
    ["comes late", "comes late"],
    ["never comes", "waits for ever"],
    ["fails outright", "never gets there"]
  ] as const) {
    it(`nothing to press moves under a finger when the page's font ${when}, at the narrowest screen`, async () => {
      const page = await browser.page();
      await page.size(768, 1024);
      // A stand-in so wide (half as big again) that a heading wraps in it, and not in the page's own.
      await page.first(`window.tops = [];
        addEventListener("DOMContentLoaded", () => {
          const wide = new CSSStyleSheet();
          wide.replaceSync("@font-face { font-family: wide-stand-in; src: local('Courier New'), local('Liberation Mono'), local('DejaVu Sans Mono'); size-adjust: 150% } body, button, a { font-family: Inter, 'Courier New', monospace } .empty-title { font-family: Inter, wide-stand-in !important; font-size: 16px !important }");
          document.adoptedStyleSheets = [wide];
        });
        // Not by frames: a tab that Chrome takes for hidden draws none.
        setInterval(() => {
          const one = document.querySelector("a.choice");
          // Where it is laid out, not where a fade-lift's transform has it for 220 ms.
          const place = (e) => (e ? e.offsetTop + place(e.offsetParent) : 0);
          // Nothing is painted before the styles are in, so nothing before is a place to press.
          const styled = [...document.querySelectorAll("link[rel=stylesheet]")].every((link) => link.sheet !== null);
          const top = styled && one?.checkVisibility() && getComputedStyle(one).visibility === "visible" ? place(one) : undefined;
          if (top !== undefined && top !== tops.at(-1)) tops.push(top);
        }, 5);`);
      for (let i = 0; i < 3; i++) {
        await page.trouble(".woff2", trouble);
      }
      await page.run(`location.href = ${JSON.stringify(address())}`);
      await page.until("tops.length > 0", 10);
      await new Promise((resolve) => setTimeout(resolve, 600));
      assert.equal(
        ((await page.run("tops")) as number[]).length,
        1,
        `it moved after it was shown: ${JSON.stringify(await page.run("tops"))}`
      );
      await page.close();
    });
  }
});
