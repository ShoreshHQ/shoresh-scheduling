/**
 * The open trial in a real browser, served as Cloudflare serves static files (local/server.ts,
 * `startTrial`): the choice of camp, each camp at its own address, a built week kept through a
 * reload and a trip to the choice and back, keyboard alone, a browser that keeps nothing, a phone,
 * high contrast, and that nothing asks for anything outside its own path. With `TRIAL_PICTURES`
 * set to a folder it also saves pictures of the screens there.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { trialCamps } from "../build/trial-camps.ts";
import { startBrowser, type Browser, type Page } from "../local/browser.ts";
import { startTrial, type TrialServer } from "../local/server.ts";
import { HEADERS, POLICY } from "../src/policy.ts";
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

describe("on a phone, and in high contrast", () => {
  for (const [name, width, height] of [
    ["a phone", 375, 812],
    ["a small phone, or 400% zoom", 320, 640]
  ] as const) {
    it(`on ${name}: nothing cut off, big enough to press, dark enough to read, and named`, async () => {
      const page = await visit();
      await page.size(width, height);
      assert.deepEqual(await page.run(PROBLEMS), []);
      // Big to tap: the choices are tall and as wide as the screen allows.
      const [tall, wide] = (await page.run(`(() => {
        const { height, width } = document.querySelector(".choice").getBoundingClientRect();
        return [height, width];
      })()`)) as [number, number];
      assert.ok(
        tall >= 44 && wide >= width / 2,
        `${String(tall)} by ${String(wide)}`
      );
      await page.click(`a[href='${LAST}/']`);
      await generate(page);
      assert.deepEqual(await page.run(PROBLEMS), []);
      await isPreview(page);
      await page.close();
    });
  }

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

describe("the dot field", () => {
  /** The strongest a dot is drawn anywhere on the field: warm ones are stronger than the rest. */
  const strongest = (page: Page): Promise<unknown> =>
    page.run(`(() => {
      const canvas = document.querySelector("canvas.dots");
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      let most = 0;
      for (let i = 3; i < data.length; i += 4) most = Math.max(most, data[i]);
      return most;
    })()`);

  it("warms near a mouse, and at once stops, at rest, when reduced motion is turned on", async () => {
    const page = await visit();
    await page.size(1280, 800);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const rest = Number(await strongest(page));
    assert.ok(rest > 0, "there are dots");
    for (const [x, y] of [
      [200, 200],
      [215, 210],
      [230, 220]
    ] as const) {
      await page.mouseTo(x, y);
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.ok(Number(await strongest(page)) > rest, "a dot is warm");
    await page.prefers("prefers-reduced-motion", "reduce");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(await strongest(page), rest, "at rest at once");
    await page.mouseTo(240, 230);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(await strongest(page), rest, "and stay so");
    await page.close();
  });

  it("is still for touch", async () => {
    const page = await visit();
    await page.size(375, 812);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const rest = Number(await strongest(page));
    await page.mouseTo(100, 300);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(await strongest(page), rest);
    await page.close();
  });
});

describe("a cell of several groups, on a phone", () => {
  for (const { name, key } of CAMPS) {
    it(`${name}: its words are in view at the start, the middle and the end of the scroll`, async () => {
      const page = await visit(`${key}/`);
      await page.size(320, 640);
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
          for (const share of [0, 0.5, 1]) {
            // Where the words are, against the screen's edges, when the grid is scrolled this far.
            const seen = (await page.run(`(() => {
              const scroller = document.querySelector(".frame-scroll");
              scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) * ${String(share)};
              const cell = document.querySelectorAll(".cell_wide")[${String(at)}];
              const edge = scroller.getBoundingClientRect();
              const box = cell.getBoundingClientRect();
              const words = cell.querySelector(".cell-words").getBoundingClientRect();
              return {
                shown: box.right > edge.left + 1 && box.left < edge.right - 1,
                inside: words.left >= edge.left - 1 && words.right <= edge.right + 1,
                text: cell.textContent.trim()
              };
            })()`)) as { shown: boolean; inside: boolean; text: string };
            if (seen.shown) {
              assert.equal(
                seen.inside,
                true,
                `${day}, "${seen.text}", scrolled ${String(share)}`
              );
            }
          }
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
  /** Where everything pressable is, as the page shows it now. */
  const where = (page: Page): Promise<unknown> =>
    page.run(`JSON.stringify([...document.querySelectorAll("a[href], button")]
      .filter((one) => one.checkVisibility())
      .map((one) => { const r = one.getBoundingClientRect(); return [one.textContent.trim().slice(0, 20), r.x, r.y, r.width, r.height]; }))`);

  for (const [name, at, pressable] of [
    ["the choice", "", "a.choice"],
    ...CAMPS.map(({ name, key }) => [name, `${key}/`, GENERATE] as const)
  ]) {
    it(`${name}: nothing pressable moves when the font arrives, at 320 wide`, async () => {
      const page = await browser.page();
      await page.size(320, 640);
      await page.late(".woff2", 1500);
      // Not `goto`, which waits for the page to be loaded: that waits for the font too.
      await page.run(`location.href = ${JSON.stringify(address(at))}`);
      await page.until(
        `document.querySelector("${pressable}")?.checkVisibility() === true && [...document.fonts].some((font) => font.status === "loading")`
      );
      // The blank state's own 220 ms fade-lift is over (it is not the font arriving).
      await new Promise((resolve) => setTimeout(resolve, 400));
      const first = await where(page);
      assert.equal(
        await page.run(
          `[...document.fonts].some((font) => font.status === "loaded")`
        ),
        false,
        "the font is still on its way when it is first shown"
      );
      await page.until(
        `[...document.fonts].some((font) => font.status === "loaded")`
      );
      await new Promise((resolve) => setTimeout(resolve, 300));
      // As far as a finger can tell: a font's own widths change a button's edges by a pixel or so.
      type Boxes = [string, number, number, number, number][];
      const moved = (before: Boxes, after: Boxes): number[] =>
        before.flatMap(([, ...box], one) =>
          box.map((value, at) =>
            Math.abs(
              value -
                ((after[one]?.slice(1)[at] as number | undefined) ??
                  Number.POSITIVE_INFINITY)
            )
          )
        );
      const later = await where(page);
      assert.equal(
        (JSON.parse(String(later)) as unknown[]).length,
        (JSON.parse(String(first)) as unknown[]).length
      );
      assert.ok(
        moved(
          JSON.parse(String(first)) as Boxes,
          JSON.parse(String(later)) as Boxes
        ).every((by) => by <= 2),
        `${String(first)} then ${String(later)}`
      );
      await page.close();
    });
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
        ["phone", 375, 812]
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
        // The core takes its time arriving, so what is on screen is the building, not a finished week.
        await page.late("/engine.wasm", 6000);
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
