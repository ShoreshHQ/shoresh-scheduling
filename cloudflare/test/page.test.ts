/**
 * The page in a real browser, through the real Worker and its records: what a camp person sees and
 * does, what it says when something goes wrong, and that nothing of it is there without a sign-in.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { CampWeek, Change } from "../../screens/records/records.ts";
import { startBrowser, type Browser, type Page } from "../local/browser.ts";
import type { LocalCamp } from "../local/camp.ts";
import { benchCamp, campOf, campToTry } from "../local/made-up.ts";
import { OWNER } from "../local/server.ts";
import { generated } from "./engine.ts";
import { startPlace, weekOf, type Place } from "./place.ts";
import { weekCases, workCounts } from "./rulebook.ts";

const GENERATE = "[data-action=generate]";
const RELOAD = "[data-action=reload]";

let place: Place;
let browser: Browser;
before(async () => {
  place = await startPlace();
  browser = await startBrowser();
});
after(async () => {
  // The Worker stops even if the browser won't, or the test would wait for it.
  try {
    await browser.stop();
  } finally {
    await place.stop();
  }
});

const addressOf = (camp: CampWeek, base = place.server().url): string => {
  const { season, program, week } = weekOf(camp);
  return `${base}/?${new URLSearchParams({ season, program, week }).toString()}`;
};

let made = 0;
/** A camp of its own, and how to open its week as someone signed in. */
async function put(
  camp: CampWeek
): Promise<{ local: LocalCamp; open: (as?: string) => Promise<Page> }> {
  // Which camp a page asks about goes in a header, as place.ts's own do.
  const name = `page-${String(++made)}`;
  const local = place.campNamed(name);
  await local.put(camp);
  return {
    local,
    open: async (as = OWNER) => {
      const page = await browser.page();
      await page.headers({
        "x-local-camp": name,
        "cf-access-jwt-assertion": place.server().access.signIn(as)
      });
      await page.goto(addressOf(camp));
      return page;
    }
  };
}

const ready = (page: Page): Promise<void> =>
  page.until("document.querySelector('main')?.ariaBusy === 'false'");

async function generate(page: Page): Promise<void> {
  await page.click(GENERATE);
  await page.until("document.querySelector('.notice') !== null");
}

interface Seen {
  /** From 0, and how many it covers: where the grid puts it. */
  readonly row: number;
  readonly rows: number;
  readonly column: number;
  readonly columns: number;
  readonly text: string;
  readonly locked: boolean;
}

/** The day on the screen, read off the page. */
async function dayShown(page: Page): Promise<Seen[]> {
  return (await page.run(`[...document.querySelectorAll(".cell")].map((cell) => {
    const at = (name) => {
      const [from, over] = cell.style[name].split(" / span ").map(Number);
      return [from, over];
    };
    const [row, rows] = at("gridRow");
    const [column, columns] = at("gridColumn");
    return {
      row: row - 1, rows, column: column - 2, columns,
      text: cell.querySelector(".cell-name")?.textContent ?? cell.querySelector(".cell-inner > .assistive-text")?.textContent,
      locked: cell.classList.contains("cell_locked")
    };
  })`)) as Seen[];
}

/** The text in each group's cells, block by block, from the grid's cells. */
function spread(day: Seen[], groups: number, blocks: number): string[][] {
  return Array.from({ length: groups }, (_, g) =>
    Array.from({ length: blocks }, (_unused, b) => {
      const here = day.filter(
        (cell) =>
          cell.row <= b &&
          b < cell.row + cell.rows &&
          cell.column <= g &&
          g < cell.column + cell.columns
      );
      assert.equal(here.length, 1, "exactly one cell is in each place");
      return here[0]?.text ?? "";
    })
  );
}

/** The same, straight from the rows the core gave. Nothing placed is "". */
function given(day: Change["days"][number]): string[][] {
  return day.rows.map((row) => {
    let before = "";
    return row.split(",").map((cell) => {
      before =
        cell === "^" ? before : (day.items[Number(cell) - 1]?.name ?? "");
      return before;
    });
  });
}

async function sameAsTheCore(page: Page, change: Change): Promise<void> {
  for (const day of change.days) {
    await page.click(`[data-day="${day.date}"]`);
    const want = given(day);
    const seen = spread(
      await dayShown(page),
      want.length,
      want[0]?.length ?? 0
    );
    assert.deepEqual(
      seen.map((row, g) =>
        row.map((text, b) =>
          want[g]?.[b] === "" &&
          ["Open", "Not at camp", "Locked empty"].includes(text)
            ? ""
            : text
        )
      ),
      want,
      day.date
    );
  }
}

async function builtFrom(local: LocalCamp, camp: CampWeek): Promise<Change> {
  const read = await local.records.read(weekOf(camp));
  assert.ok("answer" in read);
  return generated(read.answer, 1);
}

describe("opening a week and generating it", () => {
  it("open, Generate, reload: the same week, exactly as the core built it", async () => {
    const camp = campToTry();
    const { local, open } = await put(camp);
    const want = await builtFrom(local, camp);
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    assert.match(
      await page.text(),
      /Summer 2026[^]*Week 1[^]*Let Shoresh propose one/
    );
    await generate(page);
    assert.match(
      await page.text(".notice"),
      /^Week 1 generated\. \d+ of \d+ placed\.$/
    );
    await sameAsTheCore(page, want);
    assert.equal(await page.run(`document.querySelector("${GENERATE}")`), null);
    await page.reload();
    await ready(page);
    await sameAsTheCore(page, want);
    // The day chosen is still the one shown.
    const last = want.days.at(-1)?.date ?? "";
    assert.equal(
      await page.run(
        "document.querySelector('[data-day][aria-pressed=true]').dataset.day"
      ),
      last
    );
    assert.deepEqual(page.complaints, []);
  });

  it("does the same when it lives at /try, opened without the last /", async () => {
    const at = await startPlace("/try");
    try {
      const camp = benchCamp("small");
      const local = at.campNamed("try");
      await local.put(camp);
      const want = await builtFrom(local, camp);
      const page = await browser.page();
      await page.headers({
        "x-local-camp": "try",
        "cf-access-jwt-assertion": at.server().access.signIn(OWNER)
      });
      await page.goto(
        addressOf(camp, `${at.server().url}/try`).replace("/?", "?")
      );
      await page.until(`document.querySelector("${GENERATE}") !== null`);
      await generate(page);
      await page.reload();
      await ready(page);
      await sameAsTheCore(page, want);
      assert.equal(await page.run("location.pathname"), "/try/");
      assert.deepEqual(page.complaints, []);
    } finally {
      await at.stop();
    }
  });

  it("shows several of the rulebook's weeks as the core gave them", async () => {
    const work = workCounts();
    // Long activities, set times, electives, trades, a search and groups away.
    const files = [
      "core.json",
      "electives.json",
      "protocolPlace.json",
      "search.json",
      "trade.json",
      "whenItRuns.json"
    ];
    for (const file of files) {
      const camp = weekCases(file, work)
        .flatMap(({ ask }) => {
          const asked = JSON.parse(ask) as { camp: Record<string, unknown> };
          const one = campOf(asked.camp);
          return "why" in one || one.camp.activities.length === 0
            ? []
            : [one.camp];
        })
        // The fullest the file has.
        .sort(
          (a, b) =>
            b.groups.length * b.activities.length -
            a.groups.length * a.activities.length
        )[0];
      assert.ok(camp, file);
      const { local, open } = await put(camp);
      const want = await builtFrom(local, camp);
      const page = await open();
      await page.until(`document.querySelector("${GENERATE}") !== null`);
      await generate(page);
      await sameAsTheCore(page, want);
    }
  });

  it("tells a lock, a set time, a cell kept empty and a group away apart", async () => {
    const { open } = await put(campToTry());
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await generate(page);
    const looks = (await page.run(`Object.fromEntries(
      ["cell_locked.cell_activity", "cell_set-time", "cell_locked-empty", "cell_away"].map((look) => {
        const cell = document.querySelector(".cell." + look);
        return [look, cell && [cell.textContent, cell.querySelector("svg") !== null]];
      })
    )`)) as Record<string, [string, boolean] | null>;
    assert.deepEqual(looks, {
      "cell_locked.cell_activity": ["Locked Swim", true],
      "cell_set-time": ["Lunch", true],
      "cell_locked-empty": ["Locked empty", true],
      cell_away: ["Not at camp", false]
    });
  });

  it("Cancel stops a long build, and the page never stops answering meanwhile", async () => {
    const { local, open } = await put(benchCamp("large"));
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await page.run(`(() => {
      let last = performance.now();
      window.longest = 0;
      const tick = (now) => {
        window.longest = Math.max(window.longest, now - last);
        last = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame((now) => { last = now; requestAnimationFrame(tick); });
    })()`);
    await page.click(GENERATE);
    await page.until(
      "document.querySelector('.progress')?.ariaValueNow > 0 && document.querySelector('.busy-now').textContent !== ''"
    );
    assert.ok(
      Number(
        await page.run(
          "document.querySelector('.busy .progress').getBoundingClientRect().width"
        )
      ) > 100,
      "the bar can be seen"
    );
    // What it was working on is ended, not left running where nobody sees it.
    await page.run(`(() => {
      const end = Worker.prototype.terminate;
      Worker.prototype.terminate = function () {
        window.ended = true;
        return end.call(this);
      };
    })()`);
    await page.click("[data-action=cancel]");
    await page.until("window.ended === true");
    await page.until("document.querySelector('.notice') !== null");
    assert.equal(await page.text(".notice"), "Stopped. Week 1 wasn't changed.");
    const longest = Number(await page.run("window.longest"));
    assert.ok(longest < 500, `a frame took ${String(longest)} ms`);
    const read = await local.records.read(weekOf(benchCamp("large")));
    assert.ok("answer" in read);
    assert.equal(read.answer.schedule.option, null);
    // And it can be generated after all.
    await generate(page);
  });
});

describe("when something is in the way", () => {
  it("the week changed since it was opened: nothing is written over, and Reload shows it", async () => {
    const camp = benchCamp("small");
    const { local, open } = await put(camp);
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    // Someone else's week: built the same, with its first group's day emptied.
    const theirs = await builtFrom(local, camp);
    const [first, ...others] = theirs.days;
    assert.ok(first);
    const [row = "", ...rows] = first.rows;
    const change = {
      ...theirs,
      days: [{ ...first, rows: [row.replace(/[^,]/g, ""), ...rows] }, ...others]
    };
    assert.ok("answer" in (await local.records.save(change)));
    await page.click(GENERATE);
    await page.until("document.querySelector('[role=alert]') !== null");
    assert.match(
      await page.text("[role=alert]"),
      /^Someone else changed this schedule since you opened it\.\s+Reload$/
    );
    assert.equal(
      await page.run("document.activeElement.dataset.action"),
      "reload"
    );
    await page.click(RELOAD);
    await page.until("document.querySelector('.notice') !== null");
    await sameAsTheCore(page, change);
  });

  it("setup changed since it was opened: says so", async () => {
    const camp = benchCamp("small");
    const { local, open } = await put(camp);
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await local.run({
      query: `UPDATE "season" SET "revision" = "revision" || '!' WHERE "id" = ?`,
      values: [camp.season.id]
    });
    await page.click(GENERATE);
    await page.until("document.querySelector('[role=alert]') !== null");
    assert.match(
      await page.text("[role=alert]"),
      /^Setup changed since you opened this week\./
    );
  });

  it("no answer when it opens: says so, and Reload opens it", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await ready(page);
    await page.trouble("/records/read", "never gets there");
    await page.reload();
    await page.until("document.querySelector('[role=alert]') !== null");
    assert.match(
      await page.text("[role=alert]"),
      /^Shoresh didn't answer, so the week couldn't be opened\./
    );
    await page.click(RELOAD);
    await page.until(`document.querySelector("${GENERATE}") !== null`);
  });

  for (const trouble of ["never gets there", "reply lost"] as const) {
    it(`no answer to the save, which ${trouble}: can't tell, and Save again settles it`, async () => {
      const camp = benchCamp("small");
      const { local, open } = await put(camp);
      const want = await builtFrom(local, camp);
      const page = await open();
      await page.until(`document.querySelector("${GENERATE}") !== null`);
      await page.trouble("/records/save", trouble);
      await page.click(GENERATE);
      await page.until("document.querySelector('[role=alert]') !== null");
      assert.match(
        await page.text("[role=alert]"),
        /^Shoresh can't tell whether Week 1 was saved\./
      );
      await page.click("[data-action=saveAgain]");
      await page.until("document.querySelector('.notice') !== null");
      await page.reload();
      await ready(page);
      await sameAsTheCore(page, want);
    });
  }

  it("the sign-in ends while it is open: says so, and Reload loads the page again", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await page.headers({});
    await page.click(GENERATE);
    await page.until("document.querySelector('[role=alert]') !== null");
    assert.match(
      await page.text("[role=alert]"),
      /^Week 1 isn't saved\. Sign in to use Shoresh\./
    );
    await page.click(RELOAD);
    await page.until("document.querySelector('#week') === null");
    assert.match(await page.text(), /Sign in to use Shoresh\./);
  });

  it("not signed in, or not on the list: a plain page that says so, and nothing else", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open("stranger@camp.example");
    assert.equal(
      await page.text("main h1"),
      "You're signed in, but you don't have access to Shoresh. Ask whoever looks after Shoresh at your camp to add you."
    );
    await page.headers({});
    await page.reload();
    assert.equal(
      await page.text("main h1"),
      "Sign in to use Shoresh. If you just did, reload the page."
    );
    assert.equal(await page.run("document.scripts.length"), 0);
    // Its one style is let through: the words are in the middle, in Shoresh's type.
    assert.equal(
      await page.run(
        "getComputedStyle(document.querySelector('main')).textAlign"
      ),
      "center"
    );
  });

  it("an address with no week in it: says so", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await page.goto(`${place.server().url}/`);
    await page.until("document.querySelector('[role=alert]') !== null");
    assert.match(
      await page.text("[role=alert]"),
      /^That week isn't in Shoresh\./
    );
  });
});

describe("the page's own policy", () => {
  it("stops scripts and styles written into it, and asking anyone else", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await ready(page);
    const tried = (await page.run(`(async () => {
      const stopped = [];
      document.addEventListener("securitypolicyviolation", (event) =>
        stopped.push(event.effectiveDirective));
      const script = document.createElement("script");
      script.textContent = "window.ran = true";
      document.body.append(script);
      const markup = document.createElement("div");
      markup.innerHTML = '<img src="x" onerror="window.ran = true"><b style="color:red">b</b>';
      document.body.append(markup);
      const link = document.createElement("a");
      link.href = "javascript:window.ran = true";
      document.body.append(link);
      link.click();
      const asked = await fetch("https://elsewhere.example/").then(() => "answered", () => "stopped");
      await new Promise((resolve) => setTimeout(resolve, 200));
      return { stopped: [...new Set(stopped)].sort(), ran: window.ran === true, asked };
    })()`)) as { stopped: string[]; ran: boolean; asked: string };
    assert.equal(tried.ran, false);
    assert.equal(tried.asked, "stopped");
    for (const directive of [
      "connect-src",
      "img-src",
      "script-src-elem",
      "style-src-attr"
    ]) {
      assert.ok(tried.stopped.includes(directive), directive);
    }
  });
});

describe("everyone can use it", () => {
  it("a message coming or going never moves the week", async () => {
    const camp = benchCamp("small");
    const { open } = await put(camp);
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await generate(page);
    const top = (): Promise<unknown> =>
      page.run("document.querySelector('.cell').getBoundingClientRect().top");
    const withNotice = await top();
    await page.reload();
    await page.until("document.querySelector('.cell') !== null");
    assert.equal(await page.run("document.querySelector('.notice')"), null);
    assert.equal(await top(), withNotice);
    const other = await put(camp);
    const second = await other.open();
    await second.until(`document.querySelector("${GENERATE}") !== null`);
    await second.trouble("/records/save", "never gets there");
    await second.click(GENERATE);
    await second.until("document.querySelector('[role=alert]') !== null");
    assert.equal(
      await second.run(
        "document.querySelector('.cell').getBoundingClientRect().top"
      ),
      withNotice
    );
  });

  it("by keyboard alone, with focus never lost", async () => {
    const { open } = await put(campToTry());
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    const focused = (): Promise<unknown> =>
      page.run(
        "document.activeElement.getAttribute('aria-label') ?? document.activeElement.innerText"
      );
    await page.press("Tab");
    assert.equal(await focused(), "Generate a schedule");
    await page.press("Enter");
    await page.until("document.querySelector('.notice') !== null");
    assert.match(String(await focused()), /^\d+ of \d+ placed/);
    // The checks open and close, and close again when focus moves on.
    await page.press("Enter");
    const open_ = (): Promise<unknown> =>
      page.run("!document.querySelector('#checks').hidden");
    assert.equal(await open_(), true);
    await page.press("Escape");
    assert.equal(await open_(), false);
    assert.match(String(await focused()), /placed/);
    await page.press("Enter");
    await page.press("Tab");
    await page.press("Tab");
    assert.equal(await open_(), false);
    // Then the grid, which scrolls by the arrows.
    assert.equal(await focused(), "Monday, Jul 6");
    // Back over the counter to the days.
    await page.press("Tab", true);
    await page.press("Tab", true);
    assert.equal(await focused(), "Friday, Jul 10");
    await page.press("Enter");
    assert.equal(await focused(), "Friday, Jul 10");
    assert.equal(
      await page.run("document.querySelector('[role=table]').ariaLabel"),
      "Friday, Jul 10"
    );
  });

  it("says out loud what changed, once", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await generate(page);
    assert.equal(
      await page.run("document.querySelector('#said').textContent"),
      await page.text(".notice")
    );
  });

  for (const [name, width, height] of [
    ["a desk", 1280, 800],
    ["a phone", 375, 812],
    ["a small phone, or 400% zoom", 320, 640]
  ] as const) {
    it(`on ${name}: nothing cut off, big enough to press, dark enough to read, and named`, async () => {
      const { open } = await put(campToTry());
      const page = await open();
      await page.size(width, height);
      const check = async (): Promise<void> => {
        assert.deepEqual(await page.run(PROBLEMS), []);
      };
      await page.until(`document.querySelector("${GENERATE}") !== null`);
      await check();
      await generate(page);
      await check();
      await page.click(".week-checks button");
      await check();
      await page.press("Escape");
      // The last group can be scrolled to, with the times still in sight on a phone.
      const [times, last] = (await page.run(`(() => {
        const scroll = document.querySelector(".frame-scroll");
        scroll.scrollLeft = scroll.scrollWidth;
        const left = (selector) => document.querySelector(selector).getBoundingClientRect();
        const heads = document.querySelectorAll(".head");
        return [left(".row-head").left, heads[heads.length - 1].getBoundingClientRect().right];
      })()`)) as [number, number];
      assert.ok(last <= width, "the last group is in sight");
      if (width <= 640) {
        assert.ok(times >= 0, "the times are in sight");
      }
    });
  }
});

/**
 * What is wrong with what is on the screen, by WCAG 2.2 AA: text under 4.5 to 1 against what is
 * behind it (1.4.3), a button under 24 by 24 (2.5.8) or without a name (4.1.2), the page itself
 * scrolling sideways (1.4.10), and an id used twice.
 */
const PROBLEMS = `(() => {
  const problems = [];
  const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  const over = (colours) => {
    canvas.clearRect(0, 0, 1, 1);
    for (const colour of colours) {
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
    }
    return [...canvas.getImageData(0, 0, 1, 1).data];
  };
  const light = ([r, g, b]) => {
    const [x, y, z] = [r, g, b].map((v) => v / 255).map((v) =>
      v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const seen = (element) => element.checkVisibility({ visibilityProperty: true })
    && !element.closest(".assistive-text");
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const element = walker.currentNode.parentElement;
    if (walker.currentNode.data.trim() === "" || !seen(element)) continue;
    const behind = [];
    for (let at = element; at; at = at.parentElement) {
      behind.unshift(getComputedStyle(at).backgroundColor);
    }
    const back = ["white", ...behind];
    const [a, b] = [light(over(back)), light(over([...back, getComputedStyle(element).color]))];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) {
      problems.push(ratio.toFixed(2) + " to 1: " + walker.currentNode.data);
    }
  }
  for (const button of document.querySelectorAll("button")) {
    if (!seen(button)) continue;
    const { width, height } = button.getBoundingClientRect();
    if (width < 24 || height < 24) problems.push("small: " + button.innerText);
    if ((button.ariaLabel ?? button.innerText).trim() === "") problems.push("a button with no name");
  }
  if (document.documentElement.scrollWidth > innerWidth) {
    problems.push("the page scrolls sideways: " + document.documentElement.scrollWidth);
  }
  const ids = [...document.querySelectorAll("[id]")].map(({ id }) => id);
  if (new Set(ids).size !== ids.length) problems.push("an id used twice");
  return [...new Set(problems)];
})()`;
