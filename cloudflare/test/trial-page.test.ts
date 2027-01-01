/**
 * The open trial in a real browser, served as Cloudflare serves static files (local/server.ts,
 * `startTrial`): the choice of camp, each camp at its own address, a built week kept through a
 * reload and a trip to the choice and back, keyboard alone, a browser that keeps nothing, the
 * narrowest screen, high contrast, and that nothing asks for anything outside its own path. With `TRIAL_PICTURES`
 * set to a folder it also saves pictures of the screens there.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { trialCamps } from "../build/trial-camps.ts";
import { startBrowser, type Browser, type Page } from "../local/browser.ts";
import { startTrial, type TrialServer } from "../local/server.ts";
import { HEADERS, POLICY } from "../src/page/policy.ts";
import { PROBLEMS } from "./looks.ts";

const GENERATE = "[data-action=generate]";
/** Whatever camps are in trial/camps, smallest first. */
const CAMPS = trialCamps();
const FIRST = CAMPS[0]?.key ?? "";
const LAST = CAMPS.at(-1)?.key ?? "";
const LAST_NAME = CAMPS.at(-1)?.name ?? "";

let server: TrialServer;
let browser: Browser;
before(async () => {
  server = await startTrial({ minutes: 15 });
  browser = await startBrowser();
});
after(async () => {
  // The server stops even if the browser won't.
  try {
    await browser.stop();
  } finally {
    await server.stop();
  }
});

const address = (...more: string[]): string =>
  `${server.url}/try/${more.join("/")}`;

/** A new tab, as a visitor's: nothing kept from any other. */
async function visit(where = ""): Promise<Page> {
  const page = await browser.page();
  await page.goto(address(where));
  if (where === "") {
    // Not at the load, which comes before the cards are shown: a key before that has nothing to reach.
    await cardsCanBePressed(page);
  }
  return page;
}

/** On this address, and loaded: a click before its styles come lands on what moves. */
const arrived = (page: Page, where: string): Promise<void> =>
  page.until(
    `location.pathname === ${JSON.stringify(where)} && document.readyState === "complete"`
  );

const isBuilt = (page: Page): Promise<unknown> =>
  page.run(`document.querySelector(".cell") !== null`);
const waitForGenerate = (page: Page): Promise<void> =>
  page.until(
    `document.querySelector("${GENERATE}")?.checkVisibility() === true`
  );
const waitForWeek = (page: Page): Promise<void> =>
  page.until(`document.querySelector(".cell") !== null`);

async function generate(page: Page): Promise<void> {
  await waitForGenerate(page);
  await page.click(GENERATE);
  await page.until("document.querySelector('.notice') !== null");
  await waitForWeek(page);
}

/** What the focused thing is called. */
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

const focused = (page: Page): Promise<unknown> =>
  page.run(
    "document.activeElement.getAttribute('aria-label') ?? document.activeElement.innerText"
  );

/**
 * The one note every trial page has, at its bottom: those words and no more, in the page's flow so
 * that it covers nothing, below everything else, and read out like any text.
 */
async function isPreview(page: Page): Promise<void> {
  assert.deepEqual(
    await page.run(`(() => {
      const notes = [...document.querySelectorAll("footer")];
      const [note] = notes;
      const { bottom, top } = note?.getBoundingClientRect() ?? {};
      const others = [...document.querySelectorAll("body > :not(footer):not(script):not(noscript)")]
        .map((one) => one.getBoundingClientRect().bottom);
      return [
        notes.length,
        note?.textContent,
        note ? getComputedStyle(note).position : "",
        note?.checkVisibility(),
        note?.closest("[aria-hidden]") === null,
        others.every((one) => one <= top),
        Math.round(bottom) >= document.documentElement.scrollHeight - 1
      ];
    })()`),
    [1, "This is a preview", "static", true, true, true, true]
  );
}

const path_ = (page: Page): Promise<unknown> => page.run("location.pathname");

describe("the choice", () => {
  it("is at /try, with and without the slash, and offers the camps there are and nothing else", async () => {
    for (const where of ["", "/"]) {
      const page = await browser.page();
      await page.goto(`${server.url}/try${where}`);
      assert.equal(await path_(page), "/try/");
      assert.deepEqual(
        await page.run(
          `[...document.querySelectorAll("a")].map((a) => [a.querySelector(".choice-name").textContent, a.getAttribute("href")])`
        ),
        CAMPS.map(({ name, key }) => [name, `${key}/`])
      );
      // As few words as possible: a heading and each camp's size.
      assert.equal(
        await page.text("main"),
        [
          "Choose a Camp",
          ...CAMPS.map(
            ({ name, camp }) =>
              `${name}\n${String(camp.groups.length)} Groups · ${String(camp.activities.length)} Activities`
          )
        ].join("\n")
      );
      await isPreview(page);
      await page.close();
    }
  });

  it("is chosen from by keyboard alone, and the way back is by keyboard too", async () => {
    const page = await visit();
    await page.press("Tab");
    assert.match(
      String(await focused(page)),
      new RegExp(`^${CAMPS[0]?.name ?? ""}`)
    );
    await page.press("Tab");
    assert.match(String(await focused(page)), new RegExp(`^${LAST_NAME}`));
    await page.press("Tab", true);
    await page.press("Enter");
    await arrived(page, `/try/${FIRST}/`);
    await waitForGenerate(page);
    // Back to the choice: the link is the first thing reached.
    await page.press("Tab");
    assert.equal(await focused(page), "All Camps");
    await page.press("Enter");
    await arrived(page, "/try/");
    await page.close();
  });

  it("is where the browser's Back and Forward go", async () => {
    const page = await visit();
    await page.click(`a[href='${LAST}/']`);
    await arrived(page, `/try/${LAST}/`);
    await waitForGenerate(page);
    await page.run("history.back()");
    await arrived(page, "/try/");
    await page.until("document.querySelector('.choice') !== null");
    await page.run("history.forward()");
    await arrived(page, `/try/${LAST}/`);
    await waitForGenerate(page);
    await page.close();
  });
});

for (const { key, name } of CAMPS) {
  describe(name, () => {
    it("opens at its own address, ready to generate, with the note at its bottom", async () => {
      for (const where of [`${key}/`, key]) {
        const page = await visit(where);
        assert.equal(await path_(page), `/try/${key}/`);
        await waitForGenerate(page);
        assert.equal(await isBuilt(page), false);
        assert.match(await page.text("h1"), new RegExp(`^${name}`));
        assert.match(
          String(await page.run("document.title")),
          new RegExp(name)
        );
        assert.equal(await page.text(".trial-bar"), "All Camps");
        await isPreview(page);
        assert.deepEqual(page.complaints, []);
        await page.close();
      }
    });

    it("keeps a built week through a reload, a trip to the choice and the browser's Back, and not into another tab", async () => {
      const page = await visit(`${key}/`);
      await generate(page);
      await page.reload();
      await waitForWeek(page);
      assert.equal(
        await page.run(
          `document.querySelector("${GENERATE}")?.checkVisibility() ?? false`
        ),
        false
      );
      // To the choice by its link, and back in by the choice.
      await page.click(".trial-bar a");
      await arrived(page, "/try/");
      await page.click(`a[href='${key}/']`);
      await arrived(page, `/try/${key}/`);
      await waitForWeek(page);
      // And out and in by the browser's Back and Forward.
      await page.run("history.back()");
      await arrived(page, "/try/");
      await page.run("history.forward()");
      await arrived(page, `/try/${key}/`);
      await waitForWeek(page);
      // Another tab starts with nothing, even in the same browser: the week is kept by the tab.
      const other = await browser.page(page);
      await other.goto(address(`${key}/`));
      await waitForGenerate(other);
      assert.equal(await isBuilt(other), false);
      await other.close();
      await page.close();
    });

    it("asks for nothing outside /try, and the page has no script of its own", async () => {
      const page = await visit();
      await page.click(`a[href='${key}/']`);
      await generate(page);
      await page.reload();
      await waitForWeek(page);
      assert.deepEqual(page.complaints, []);
      const asked = page.requests.filter((one) => !one.startsWith("data:"));
      assert.ok(asked.length > 5, "it asked for its own files");
      assert.deepEqual(
        asked.filter((one) => !one.startsWith(address())),
        []
      );
      // Nothing it holds or draws leads out of it either.
      assert.deepEqual(
        await page.run(
          `[...document.querySelectorAll("[href], [src], [action]")].map((one) => new URL(one.getAttribute("href") ?? one.getAttribute("src") ?? one.getAttribute("action"), location.href).href).filter((one) => !one.startsWith(location.origin + "/try/") && !one.startsWith("data:"))`
        ),
        []
      );
      assert.equal(
        await page.run(`document.querySelectorAll("script:not([src])").length`),
        0
      );
      await page.close();
    });
  });
}

describe("a browser that keeps nothing", () => {
  const refuses = {
    "refuses it": `Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("no", "SecurityError"); } });`,
    "is full": `Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };`
  };
  for (const [what, script] of Object.entries(refuses)) {
    it(`still builds a week when it ${what}, and forgets it on a reload`, async () => {
      const page = await browser.page();
      await page.first(script);
      await page.goto(address(`${FIRST}/`));
      await generate(page);
      assert.equal(await isBuilt(page), true);
      await page.reload();
      await waitForGenerate(page);
      assert.equal(await isBuilt(page), false);
      assert.deepEqual(page.complaints, []);
      await page.close();
    });
  }
});

describe("at the narrowest screen, and in high contrast", () => {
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
      tall >= 44 && wide >= 768 / 2,
      `${String(tall)} by ${String(wide)}`
    );
    await page.click(`a[href='${LAST}/']`);
    await generate(page);
    assert.deepEqual(await page.run(PROBLEMS), []);
    await isPreview(page);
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

  it("in high contrast, focus is seen on the choices and the way back", async () => {
    const page = await visit();
    await page.prefers("forced-colors", "active");
    const ring = (): Promise<unknown> =>
      page.run(`(() => {
        const { outlineStyle, outlineWidth } = getComputedStyle(document.activeElement);
        return outlineStyle !== "none" && parseFloat(outlineWidth) >= 2;
      })()`);
    await page.press("Tab");
    assert.equal(await ring(), true);
    await page.press("Enter");
    await arrived(page, `/try/${FIRST}/`);
    await page.prefers("forced-colors", "active");
    await waitForGenerate(page);
    await page.press("Tab");
    assert.equal(await focused(page), "All Camps");
    assert.equal(await ring(), true);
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
  async function counting(
    where: string,
    start: Browser = browser
  ): Promise<Page> {
    const page = await start.page();
    await page.first(COUNT_DRAWINGS);
    await page.goto(address(where));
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
    const page = await counting("");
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

  it("is hidden from screen readers, on the choice and on a camp's blank state", async () => {
    for (const where of ["", "small/"]) {
      const page = await visit(where);
      await page.until("document.querySelector('canvas.dots') !== null");
      assert.deepEqual(
        await page.run(
          `[...document.querySelectorAll("canvas")].map((one) => [one.getAttribute("aria-hidden"), one.getAttribute("aria-label"), one.getAttribute("role"), one.textContent])`
        ),
        [["true", null, null, ""]],
        where
      );
      await page.close();
    }
  });

  it("is still drawn, and never drawn again, when reduced motion is on from the start", async () => {
    const page = await browser.page();
    await page.prefers("prefers-reduced-motion", "reduce");
    await page.first(COUNT_DRAWINGS);
    await page.goto(address(""));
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
    const page = await counting("");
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
      const page = await counting("", touch);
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

describe("a cell of several groups, at the narrowest screen", () => {
  for (const { name, key } of CAMPS) {
    it(`${name}: its words are whole in view at some scroll, and never half out of view where they fit`, async () => {
      const page = await visit(`${key}/`);
      await page.size(768, 1024);
      await generate(page);
      let wide = 0;
      const days = (await page.run(
        `[...document.querySelectorAll("[data-day]")].map((one) => one.dataset.day)`
      )) as string[];
      for (const day of days) {
        await page.click(`[data-day='${day}']`);
        const found = (await page.run(
          `document.querySelectorAll(".cell_wide").length`
        )) as number;
        for (let at = 0; at < found; at += 1) {
          let fitted = false;
          let words = "";
          for (const share of [
            0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1
          ]) {
            // What a visitor sees: the part of the cell to the right of the times, which stay in view.
            // Where that part is wide enough for the words, they are in it (they stay beside the
            // times while the cell scrolls); where it is not, the cell is going out of view, and the
            // part of it that is left behind the times is covered by them.
            const seen = (await page.run(`(() => {
              const scroller = document.querySelector(".frame-scroll");
              scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) * ${String(share)};
              const cell = document.querySelectorAll(".cell_wide")[${String(at)}];
              const edge = scroller.getBoundingClientRect();
              const times = document.querySelector(".block-time").getBoundingClientRect().right;
              const box = cell.getBoundingClientRect();
              const words = cell.querySelector(".cell-words").getBoundingClientRect();
              const shownFrom = Math.max(box.left, times);
              const shownTo = Math.min(box.right, edge.right);
              const room = shownTo - shownFrom;
              // Where the cell is left of the times' edge, the topmost thing there is the times.
              const covered = box.right > edge.left + 1 && box.left < times
                ? document.elementFromPoint(
                    (Math.max(box.left, edge.left) + Math.min(box.right, times)) / 2,
                    box.top + box.height / 2
                  )?.closest(".block-time, .head") !== null
                : true;
              return {
                fits: room >= words.width,
                inside: words.left >= shownFrom - 1 && words.right <= shownTo + 1,
                covered,
                text: cell.textContent.trim()
              };
            })()`)) as {
              fits: boolean;
              inside: boolean;
              covered: boolean;
              text: string;
            };
            const where = `${day}, "${seen.text}", scrolled ${String(share)}`;
            assert.equal(
              seen.covered,
              true,
              `${where}: the part left of the times is covered by them`
            );
            if (seen.fits) {
              assert.equal(seen.inside, true, where);
              fitted = true;
            }
            words = seen.text;
          }
          // A cell whose words are never whole in view at any scroll would pass the checks above.
          assert.ok(
            fitted,
            `${day}, "${words}": the words fit nowhere in the scroll`
          );
          wide += 1;
        }
      }
      assert.ok(wide > 0, "this camp has a cell of several groups");
      await page.close();
    });
  }
});

describe("the headers, as really served", () => {
  const pages = ["/try/", ...CAMPS.map(({ key }) => `/try/${key}/`)];
  const others = [
    "/try/page.js",
    "/try/choice.js",
    "/try/core-worker.js",
    "/try/page.css",
    "/try/engine.wasm",
    `/try/camps/${FIRST}.json`
  ];

  for (const where of [...pages, ...others]) {
    it(`${where}: the strict policy, the real page's headers, and nothing more`, async () => {
      const reply = await fetch(`${server.url}${where}`);
      assert.equal(reply.status, 200, where);
      await reply.arrayBuffer();
      const { headers } = reply;
      assert.equal(headers.get("content-security-policy"), POLICY);
      assert.equal(headers.get("x-frame-options"), "DENY");
      for (const [name, value] of Object.entries(HEADERS)) {
        assert.equal(headers.get(name), value, name);
      }
      for (const never of [
        "set-cookie",
        "report-to",
        "nel",
        "strict-transport-security"
      ]) {
        assert.equal(headers.get(never), null, never);
      }
      // Cloudflare adds no script to a page, and may still compress anything that isn't one.
      assert.equal(
        headers.get("cache-control")?.includes("no-transform") ?? false,
        pages.includes(where),
        `${where}: ${String(headers.get("cache-control"))}`
      );
    });
  }
});

/** Waits of half a minute and more take a second here. */
const HURRIED = `(() => {
  const wait = window.setTimeout;
  const soon = (ms) => (ms >= 10000 ? ms / 50 : ms);
  window.setTimeout = (then, ms, ...rest) => wait(then, soon(ms), ...rest);
  AbortSignal.timeout = (ms) => {
    const control = new AbortController();
    wait(() => control.abort(), soon(ms));
    return control.signal;
  };
})()`;

describe("a file that doesn't come", () => {
  it("the camp's file never arrives: it says so, and Reload opens it once it does", async () => {
    const page = await browser.page();
    await page.first(HURRIED);
    await page.trouble(`camps/${FIRST}.json`, "waits for ever");
    await page.goto(address(`${FIRST}/`));
    await page.until("document.querySelector('[role=alert]') !== null", 10);
    assert.match(
      await page.text("[role=alert]"),
      /^Shoresh didn't answer, so the week couldn't be opened\./
    );
    await page.click("[data-action=reload]");
    await waitForGenerate(page);
  });

  it("the core is sent elsewhere: it says it didn't answer, and never asks for a sign-in", async () => {
    const page = await browser.page();
    await page.redirect("/engine.wasm");
    await page.goto(address(`${FIRST}/`));
    await page.until("document.querySelector('[role=alert]') !== null", 10);
    const said = await page.text("[role=alert]");
    assert.match(
      said,
      /^Shoresh didn't answer, so the week couldn't be opened\./
    );
    assert.doesNotMatch(said, /sign/i);
  });
});

describe("a slow font", () => {
  for (const [name, at, pressable] of [
    ["the choice", "", "a.choice"],
    ...CAMPS.map(({ name, key }) => [name, `${key}/`, GENERATE] as const)
  ]) {
    for (const slowScript of pressable === "a.choice"
      ? [false, true]
      : [false]) {
      it(`${name}: a font that arrives after the wait is over moves nothing, and the page has the system's by then${slowScript ? ", though the page's script came late" : ""}`, async () => {
        const page = await browser.page();
        await page.size(768, 1024);
        await page.first(`window.boxes = [];
        setInterval(() => {
          const one = document.querySelector("${pressable}");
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
        await page.run(`location.href = ${JSON.stringify(address(at))}`);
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
  }

  // As the real page's own tests have it (page.test.ts): nothing pressable is shown before the
  // page's font is in, or three seconds are up, so nothing moves under a finger.
  for (const [name, at, pressable] of [
    ["the choice", "", "a.choice"],
    ...CAMPS.map(({ name, key }) => [name, `${key}/`, GENERATE] as const)
  ]) {
    for (const [when, trouble] of [
      ["comes late", "comes late"],
      ["never comes", "waits for ever"],
      ["fails outright", "never gets there"]
    ] as const) {
      it(`${name}: nothing to press moves under a finger when the page's font ${when}, at the narrowest screen`, async () => {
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
            const one = document.querySelector("${pressable}");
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
        await page.run(`location.href = ${JSON.stringify(address(at))}`);
        await page.until("tops.length > 0", 10);
        await new Promise((resolve) => setTimeout(resolve, 600));
        assert.equal(
          ((await page.run("tops")) as number[]).length,
          1,
          `it moved after it was shown: ${JSON.stringify(await page.run("tops"))}`
        );
        if (pressable === GENERATE) {
          const isTwoLines = await page.run(
            "document.querySelector('.blank .empty-title').getBoundingClientRect().height > 30"
          );
          assert.equal(isTwoLines, trouble !== "comes late");
        }
        await page.close();
      });
    }
  }
});

describe(
  "pictures",
  { skip: process.env["TRIAL_PICTURES"] === undefined },
  () => {
    it("of the choice, a camp ready, building, built and another chosen", async () => {
      const folder = process.env["TRIAL_PICTURES"] ?? "";
      mkdirSync(folder, { recursive: true });
      for (const [size, width, height] of [
        ["desktop", 1280, 800],
        ["narrowest", 768, 1024]
      ] as const) {
        const page = await visit();
        await page.size(width, height);
        const shot = async (what: string): Promise<void> => {
          // After the blank state's own fade in has ended.
          await new Promise((resolve) => setTimeout(resolve, 400));
          writeFileSync(
            path.join(folder, `${size}-${what}.png`),
            await page.picture()
          );
        };
        await page.until("document.querySelector('.choice') !== null");
        // With the pointer over a card, which lifts, shows forest, and warms the dots near it.
        await page.point(`a[href='${FIRST}/']`);
        await new Promise((resolve) => setTimeout(resolve, 600));
        await shot("1-choice");
        await page.click(`a[href='${FIRST}/']`);
        await waitForGenerate(page);
        await shot("2-first-ready");
        await generate(page);
        await shot("3-first-built");
        await page.click(".trial-bar a");
        await arrived(page, "/try/");
        await page.click(`a[href='${LAST}/']`);
        await waitForGenerate(page);
        await shot("4-another-camp-chosen");
        // What is asked of the background worker is held, so what is on screen is the building, not a
        // finished week (a Generate here takes under 100 ms).
        await page.run(`(() => {
          const real = Worker.prototype.postMessage;
          window.held = [];
          window.hold = true;
          Worker.prototype.postMessage = function (...all) {
            if (window.hold) window.held.push([this, all]);
            else real.apply(this, all);
          };
          window.release = () => {
            window.hold = false;
            window.held.forEach(([worker, all]) => real.apply(worker, all));
          };
        })()`);
        await page.click(GENERATE);
        await page.until(
          "document.querySelector('.busy')?.checkVisibility() === true"
        );
        assert.equal(
          await isBuilt(page),
          false,
          "not finished when it is shown"
        );
        await shot("5-building");
        assert.equal(
          await isBuilt(page),
          false,
          "still building after the picture"
        );
        // Let it through.
        await page.run("window.release()");
        await page.until("document.querySelector('.notice') !== null");
        await waitForWeek(page);
        // The day the elective set is on.
        await page.click("[data-day]:nth-of-type(3)");
        await shot("6-built-with-electives");
        await page.close();
      }
    });
  }
);
