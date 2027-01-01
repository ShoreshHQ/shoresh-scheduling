/**
 * The page in a real browser, through the real Worker and its records: what a camp person sees and
 * does, what it says when something goes wrong, and that nothing of it is there without a sign-in.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { BuiltWeekSave, CampWeek } from "../../screens/records/records.ts";
import { startBrowser, type Browser, type Page } from "../local/browser.ts";
import type { LocalCamp } from "../local/camp.ts";
import type { Statement } from "../local/tables.ts";
import { benchCamp, campOf, campToTry } from "../local/made-up.ts";
import { otherProgramsOf } from "../local/other-programs.ts";
import { OWNER } from "../local/server.ts";
import { isEachWordCapitalized } from "../../scripts/wording-rule.js";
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

/** The text in each group's cells, block by block. How many electives a set has isn't the week's. */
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
      return (here[0]?.text ?? "").replace(/ \(\d+\)$/, "");
    })
  );
}

/** The same, straight from the rows the core gave. Nothing placed is "". */
function given(day: BuiltWeekSave["days"][number]): string[][] {
  return day.rows.map((row) => {
    let before = "";
    return row.split(",").map((cell) => {
      before =
        cell === "^" ? before : (day.items[Number(cell) - 1]?.name ?? "");
      return before;
    });
  });
}

async function sameAsTheCore(page: Page, change: BuiltWeekSave): Promise<void> {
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

async function builtFrom(
  local: LocalCamp,
  camp: CampWeek
): Promise<BuiltWeekSave> {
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
      /Summer 2026[^]*Week 1[^]*Let Shoresh Propose a Schedule[^]*Generate a Schedule/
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
          return "why" in one ||
            one.camp.activities.length === 0 ||
            // The camp's tables hold nothing published (records.test.ts).
            otherProgramsOf(one.camp)?.published.length !== 0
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

  it("setup changed since it was built: the week stays, and each change is said", async () => {
    const camp = benchCamp("small");
    const { local, open } = await put(camp);
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await generate(page);
    const before = await dayShown(page);
    const off = (field: string, id: string): Statement => ({
      query: `INSERT INTO "weekException" ("id", "season", "week", "${field}") VALUES (?, ?, ?, ?)`,
      values: [`off-${id}`, camp.season.id, camp.week.id, id]
    });
    const [first, ...others] = camp.activities.map(({ id }) => id);
    assert.ok(first !== undefined);
    await local.run(off("activity", first));
    await page.reload();
    await ready(page);
    assert.deepEqual(await dayShown(page), before);
    await page.click(".week-checks button");
    assert.match(
      await page.text(".week-checks"),
      new RegExp(`to look at[^]*${first}: Not running this week`)
    );
    assert.equal(await page.run("document.querySelector('.notice')"), null);
    await local.run(...others.map((id) => off("activity", id)));
    await page.reload();
    await ready(page);
    assert.deepEqual(await dayShown(page), before, "the week is still there");
    assert.equal(
      await page.text(".notice"),
      "This week's checks couldn't be worked out. No activities run this week."
    );
    assert.equal(await page.run(`document.querySelector("${GENERATE}")`), null);
    assert.match(await page.text(".week-checks"), /^\d+ to look at/);
    assert.deepEqual(page.complaints, []);
  });

  it("a week never built offers to build it, whatever is set in it", async () => {
    const camp = benchCamp("small");
    const [day, ...rest] = camp.schedule.days;
    assert.ok(day);
    const { open } = await put({
      ...camp,
      fixedActivities: [
        { id: "lunch", name: "Lunch", location: null, sortOrder: null }
      ],
      schedule: {
        ...camp.schedule,
        days: [
          {
            ...day,
            items: [{ kind: "F", id: "lunch", name: "Lunch" }],
            rows: day.groups.map(() => ",,1,,")
          },
          ...rest
        ]
      }
    });
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    assert.deepEqual(await dayShown(page), []);
  });

  it("shows names just as they are, whatever is in them", async () => {
    const camp = campToTry();
    const marked = (name: string): string =>
      `<img src=x onerror="window.ran=1"><b>${name}</b>&amp;`;
    const all = <T extends { readonly name: string }>(
      records: readonly T[]
    ): T[] => records.map((one) => ({ ...one, name: marked(one.name) }));
    // Two of one name, so their division is shown too.
    const groups = all(camp.groups).map((group, _, [first = group]) => ({
      ...group,
      name: first.name
    }));
    const [first] = groups;
    assert.ok(first);
    const { open } = await put({
      ...camp,
      season: { ...camp.season, name: marked("Summer") },
      program: { ...camp.program, name: marked("Main") },
      week: { ...camp.week, name: marked("Week") },
      divisions: all(camp.divisions),
      groups,
      timeBlocks: all(camp.timeBlocks),
      activities: all(camp.activities),
      schedule: {
        ...camp.schedule,
        days: camp.schedule.days.map((day) => ({
          ...day,
          blocks: all(day.blocks),
          groups: day.groups.map((group) => ({ ...group, name: first.name }))
        }))
      }
    });
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await generate(page);
    await page.click(".week-checks button");
    const { made, words } = (await page.run(`({
      made: document.querySelectorAll("img, .cell b, .head b, .row-head b, h1 b, h2 b, .notice b, li b").length,
      words: {
        season: document.querySelector("h1").textContent,
        program: document.querySelector(".season p").textContent,
        week: document.querySelector("h2").textContent,
        notice: document.querySelector(".notice").textContent,
        group: document.querySelector(".head:not(.corner)").textContent,
        division: document.querySelector(".head-line:last-child").textContent,
        block: document.querySelector(".row-head").textContent,
        activity: document.querySelector(".cell_activity .cell-name").textContent,
        title: document.title
      }
    })`)) as { made: number; words: Record<string, string> };
    assert.equal(made, 0, "a name became part of the page");
    for (const [what, text] of Object.entries(words)) {
      assert.match(text, /<img src=x onerror="window\.ran=1"><b>/, what);
      assert.match(text, /<\/b>&amp;/, what);
    }
    assert.equal(await page.run("window.ran"), undefined);
    assert.deepEqual(page.complaints, []);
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
    assert.equal(
      await page.run("document.activeElement.dataset.action"),
      "generate",
      "focus goes to what can be done next"
    );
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

  for (const file of ["/engine.wasm", "/core-worker.js"]) {
    it(`${file} never comes: says so, and Reload opens it`, async () => {
      const { open } = await put(benchCamp("small"));
      const page = await open();
      await ready(page);
      await page.first(HURRIED);
      await page.trouble(file, "waits for ever");
      await page.reload();
      await page.until("document.querySelector('[role=alert]') !== null", 10);
      assert.match(
        await page.text("[role=alert]"),
        /^Shoresh didn't answer, so the week couldn't be opened\./
      );
      await page.click(RELOAD);
      await page.until(`document.querySelector("${GENERATE}") !== null`);
      await generate(page);
    });
  }

  /** Stopped part way: the background worker is ended, and the next Generate needs a new one. */
  async function cancelled(): Promise<Page> {
    const { open } = await put(benchCamp("large"));
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await page.click(GENERATE);
    await page.until("document.querySelector('.progress')?.ariaValueNow > 0");
    await page.click("[data-action=cancel]");
    await page.until("document.querySelector('.notice') !== null");
    return page;
  }

  it("the background worker doesn't load after Cancel: says so, and it can be tried again", async () => {
    const page = await cancelled();
    await page.trouble("/core-worker.js", "never gets there");
    await page.click(GENERATE);
    await page.until("document.querySelector('[role=alert]') !== null", 10);
    assert.match(
      await page.text("[role=alert]"),
      /^Week 1 wasn't generated\. Shoresh didn't answer\. Check your connection and try again\.\s+Reload$/
    );
    await generate(page);
  });

  it("while the week is read again after that, Generate is not there to press, and comes back after", async () => {
    const page = await cancelled();
    await page.trouble("/core-worker.js", "never gets there");
    await page.click(GENERATE);
    await page.until("document.querySelector('[role=alert]') !== null", 10);
    await page.late("/records/read", 1500);
    await page.click(RELOAD);
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(
      await page.run(
        `document.querySelector("${GENERATE}")?.checkVisibility() ?? false`
      ),
      false,
      "nothing to press while it is read"
    );
    await page.until(
      `document.querySelector("${GENERATE}")?.checkVisibility() === true`,
      10
    );
    await generate(page);
  });

  it("while the week is read, no heading or group stands empty for a screen reader, and the bar is still read", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await page.late("/records/read", 2500);
    await page.run("window.isBefore = true; location.reload()");
    await page.until(
      "!window.isBefore && document.querySelector('.progress') !== null",
      10
    );
    // Whatever a screen reader would meet: not hidden, not display: none.
    const empty =
      await page.run(`[...document.querySelectorAll("main h1, main h2, main h3, main [role=group]")]
      .filter((one) => one.checkVisibility() && !one.closest("[aria-hidden=true]") && one.textContent.trim() === "" && !one.hasAttribute("aria-label") || one.matches("[role=group]") && one.checkVisibility() && one.textContent.trim() === "")
      .map((one) => one.outerHTML.slice(0, 80))`);
    assert.deepEqual(empty, []);
    assert.ok(
      await page.run(
        "document.querySelector('.progress')?.checkVisibility() === true && document.querySelector('.progress').closest('[aria-hidden=true]') === null"
      ),
      "the bar is read"
    );
    await page.until(`document.querySelector("${GENERATE}") !== null`, 10);
    await generate(page);
  });

  it("the background worker breaks while it builds: says so, and it can be tried again", async () => {
    const { open } = await put(benchCamp("large"));
    const page = await open();
    await page.first(`{
      const Real = Worker;
      window.workers = [];
      window.Worker = class extends Real {
        constructor(...all) {
          super(...all);
          workers.push(this);
        }
        terminate() {
          this.isEnded = true;
          super.terminate();
        }
      };
    }`);
    await page.reload();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await page.click(GENERATE);
    await page.until("document.querySelector('.progress')?.ariaValueNow > 0");
    // What a browser tells the page of a worker that fails outside its own answers.
    await page.run(`workers.at(-1).dispatchEvent(new ErrorEvent("error"))`);
    await page.until("document.querySelector('[role=alert]') !== null", 10);
    assert.equal(
      await page.text("[role=alert]"),
      "Week 1 wasn't generated. Try again."
    );
    assert.equal(await page.run("workers.every((one) => one.isEnded)"), true);
    await generate(page);
    assert.equal(await page.run("workers.length"), 2);
  });

  it("the sign-in ends after Cancel: Generate says so, and Reload loads the page again", async () => {
    const page = await cancelled();
    await page.headers({});
    await page.click(GENERATE);
    await page.until("document.querySelector('[role=alert]') !== null", 10);
    assert.match(
      await page.text("[role=alert]"),
      /^Week 1 wasn't generated\. Sign in to use Shoresh\./
    );
    await page.click(RELOAD);
    // The new page is there, not only the old one gone: between the two there is nothing to read.
    await page.until(
      "document.querySelector('#week') === null && document.querySelector('main') !== null"
    );
    assert.match(await page.text(), /Sign in to use Shoresh\./);
  });

  it("Back after signing out shows nothing of the week", async () => {
    const { open } = await put(campToTry());
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await generate(page);
    await page.goto(`${place.server().url}/files/OFL-Inter.txt`);
    await page.headers({});
    await page.run("history.back()");
    await page.until("document.querySelector('main') !== null");
    assert.match(await page.text(), /^Sign in to use Shoresh\./);
    assert.equal(await page.run("document.querySelector('.cell')"), null);
  });

  it("a page the browser kept whole is read again when it comes back", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await ready(page);
    await page.run(`(() => {
      window.isKept = true;
      dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    })()`);
    await page.until("window.isKept === undefined", 10);
  });

  for (const trouble of ["never gets there", "reply lost"] as const) {
    it(`no answer to the save, which ${trouble}: can't tell, and Save Again settles it (CORE-6.25)`, async () => {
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
    // The new page is there, not only the old one gone: between the two there is nothing to read.
    await page.until(
      "document.querySelector('#week') === null && document.querySelector('main') !== null"
    );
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
    assert.equal(await focused(), "Generate a Schedule");
    await page.press("Enter");
    await page.until("document.querySelector('.notice') !== null");
    assert.match(String(await focused()), /^\d+ of \d+ placed/);
    // The checks open and close, and close again when focus moves on.
    await page.press("Enter");
    const open_ = (): Promise<unknown> =>
      page.run("!document.querySelector('#checks').hidden");
    assert.equal(await open_(), true);
    const says = (): Promise<unknown> =>
      page.run("document.querySelector('.week-checks button').ariaExpanded");
    assert.equal(await says(), "true");
    await page.press("Escape");
    assert.equal(await open_(), false);
    assert.equal(await says(), "false");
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

  it("says what a long build is doing, at most every 5 seconds", async () => {
    const { open } = await put(benchCamp("large"));
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    assert.equal(
      await page.run("document.querySelector('#said').getAttribute('role')"),
      "status"
    );
    await page.run(`(() => {
      window.said = [];
      window.lines = new Set();
      const status = document.querySelector("#said");
      new MutationObserver(() => {
        said.push([performance.now(), status.textContent]);
      }).observe(status, { childList: true });
      new MutationObserver(() => {
        lines.add(document.querySelector(".busy-now")?.textContent ?? "");
      }).observe(document.querySelector("main"), { childList: true, subtree: true });
    })()`);
    await page.click(GENERATE);
    await page.until(
      "document.querySelector('.progress')?.ariaValueNow > 0 && document.activeElement.className === 'busy'"
    );
    assert.deepEqual(
      await page.run(`(() => {
        const { ariaLabel, role } = document.activeElement;
        const fill = getComputedStyle(document.querySelector(".progress-fill"));
        const words = getComputedStyle(document.querySelector(".busy-text"));
        return [role, ariaLabel, fill.backgroundColor, words.fontFamily.split(",")[0]];
      })()`),
      ["group", "Generating…", "rgb(31, 102, 81)", "Inter"]
    );
    await page.until("document.querySelector('.notice') !== null");
    const said = (await page.run("window.said")) as [number, string][];
    const lines = (await page.run("[...window.lines]")) as string[];
    // On screen at once, but said only if it is still so 5 seconds after the last thing said.
    assert.ok(
      lines.some((line) => line !== ""),
      "it said on screen what it was doing"
    );
    assert.equal(said[0]?.[1], "Generating…");
    assert.equal(said.at(-1)?.[1], await page.text(".notice"));
    said.forEach(([at, words], i) => {
      const before = said[i - 1]?.[0] ?? -Infinity;
      assert.ok(
        !lines.includes(words) || at - before >= 4900,
        `"${words}" came ${String(at - before)} ms after what was said before`
      );
    });
  });

  it("the grid says its rows, and how much each cell covers", async () => {
    const { open } = await put(campToTry());
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await generate(page);
    const heads = (await page.run(
      "[...document.querySelectorAll('[role=rowheader]')].map((head) => head.querySelector('.assistive-text')?.textContent)"
    )) as string[];
    assert.deepEqual(heads.slice(0, 2), [
      "Period 1, 8:00 AM – 8:45 AM",
      "Period 2, 9:00 AM – 9:45 AM"
    ]);
    const cells =
      (await page.run(`[...document.querySelectorAll(".cell")].map((cell) => [
      cell.getAttribute("aria-rowspan"), cell.style.gridRow.split(" span ")[1],
      cell.getAttribute("aria-colspan") ?? "1", cell.style.gridColumn.split(" span ")[1]
    ])`)) as string[][];
    for (const [rows, tall, columns, wide] of cells) {
      assert.equal(rows, tall);
      assert.equal(columns, wide);
    }
    assert.ok(
      cells.some(([rows]) => Number(rows) > 1),
      "one runs over two"
    );
    assert.ok(
      cells.some(([, , columns]) => Number(columns) > 1),
      "one is wide"
    );
  });

  it("headings, buttons and titles capitalize each word but the small ones", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    const names = async (): Promise<string[]> =>
      (await page.run(`[...document.querySelectorAll(".empty-title, [data-action]")]
        .filter((one) => one.checkVisibility())
        .map((one) => one.ariaLabel ?? one.textContent)`)) as string[];
    const seen = new Set(await names());
    await page.trouble("/records/save", "reply lost");
    await page.click(GENERATE);
    await page.until("document.querySelector('[role=alert]') !== null");
    (await names()).forEach((name) => seen.add(name));
    // The rule is scripts/wording-rule.js, held once; here the page's own names are read against it.
    assert.ok(seen.size >= 4, [...seen].join(" | "));
    for (const name of seen) {
      assert.ok(isEachWordCapitalized(name), name);
    }
    for (const found of [
      /^Let Shoresh Propose/i,
      /^Generate a Schedule$/i,
      /^Save Again$/i,
      /^Reload$/i
    ]) {
      assert.ok(
        [...seen].some((name) => found.test(name)),
        `${found.source} is on the page`
      );
    }
    await page.headers({});
    await page.goto(place.server().url);
    assert.equal(await page.run("document.title"), "Not Opened · Shoresh");
  });

  it("how many are placed is said once, by the button; the list has a name of its own", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await generate(page);
    await page.click(".week-checks button");
    const named = (await page.run(`[...document.querySelectorAll(
      ".week-checks, .week-checks [role], .week-checks [aria-label], .week-checks button"
    )].filter((one) => one.role !== null || one.ariaLabel !== null || one.tagName === "BUTTON")
      .map((one) => [one.role ?? one.tagName, one.ariaLabel])`)) as [
      string,
      string | null
    ][];
    assert.equal(named.length, 2, JSON.stringify(named));
    const [button, list] = named;
    assert.equal(button?.[0], "BUTTON");
    assert.match(button[1] ?? "", /^\d+ of \d+ placed/);
    assert.deepEqual(list, ["region", "Checks"]);
  });

  it("the checks leave nothing listening once they are closed", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await page.first(`(() => {
      window.listening = 0;
      const { addEventListener: on, removeEventListener: off } = document;
      document.addEventListener = (type, ...rest) => {
        listening += type === "pointerdown" ? 1 : 0;
        on.call(document, type, ...rest);
      };
      document.removeEventListener = (type, ...rest) => {
        listening -= type === "pointerdown" ? 1 : 0;
        off.call(document, type, ...rest);
      };
    })()`);
    await page.reload();
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await generate(page);
    assert.equal(await page.run("window.listening"), 0);
    await page.click(".week-checks button");
    assert.equal(await page.run("window.listening"), 1);
    // Pressing anywhere else closes them.
    await page.click("h1");
    assert.equal(
      await page.run("document.querySelector('#checks').hidden"),
      true
    );
    assert.equal(await page.run("window.listening"), 0);
  });

  for (const colours of ["none", "active"] as const) {
    it(`focus can be seen on everything it reaches${colours === "active" ? ", in high contrast too" : ""}`, async () => {
      const { open } = await put(campToTry());
      const page = await open();
      await page.prefers("forced-colors", colours);
      await page.until(`document.querySelector("${GENERATE}") !== null`);
      /** What has focus, and whether a ring shows it: a shadow doesn't, in high contrast. */
      const focus = async (): Promise<string> => {
        const [name, isSeen] = (await page.run(`(() => {
          const at = document.activeElement;
          const { boxShadow, outlineStyle, outlineWidth } = getComputedStyle(at);
          const ring = outlineStyle !== "none" && parseFloat(outlineWidth) >= 2;
          return [at.className, ring || boxShadow.includes("rgb(31, 102, 81)")];
        })()`)) as [string, boolean];
        assert.ok(isSeen, `focus can't be seen on "${name}"`);
        return name;
      };
      await page.press("Tab");
      assert.match(await focus(), /scheduler-item_primary/);
      await page.press("Enter");
      await page.until("document.querySelector('.notice') !== null");
      await page.press("Enter");
      const reached = [await focus()];
      for (let i = 0; i < 2; i++) {
        await page.press("Tab");
        reached.push(await focus());
      }
      assert.deepEqual(reached.slice(1), ["list", "frame-scroll"]);
    });
  }

  it("in high contrast, what is placed, Open and not at camp look different, and the legend matches", async () => {
    const { open } = await put(campToTry());
    const page = await open();
    await page.prefers("forced-colors", "active");
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    await generate(page);
    const looks = (await page.run(`(() => {
      const look = (element) => {
        const { backgroundImage, outlineStyle } = getComputedStyle(element);
        return backgroundImage === "none" ? outlineStyle : "hatched";
      };
      const cell = document.querySelector(".cell_activity");
      const placed = look(cell.firstElementChild);
      const away = look(document.querySelector(".cell_away .cell-inner"));
      // Open, whether or not this day has one.
      cell.classList.replace("cell_activity", "cell_open");
      return {
        placed, away, open: look(cell.firstElementChild),
        legend: look(document.querySelector(".legend-mark_away"))
      };
    })()`)) as Record<string, string>;
    assert.deepEqual(looks, {
      placed: "solid",
      open: "dotted",
      away: "hatched",
      legend: "hatched"
    });
  });

  for (const [when, trouble] of [
    ["comes late", "comes late"],
    ["never comes", "waits for ever"],
    ["fails outright", "never gets there"]
  ] as const) {
    it(`nothing to press moves under a finger when the page's font ${when}`, async () => {
      const { open } = await put(benchCamp("small"));
      const page = await open();
      await page.size(768, 1024);
      // A stand-in so wide (half as big again) that the heading wraps in it, and not in the page's own.
      await page.first(`window.tops = [];
        addEventListener("DOMContentLoaded", () => {
          const wide = new CSSStyleSheet();
          wide.replaceSync("@font-face { font-family: wide-stand-in; src: local('Courier New'), local('Liberation Mono'), local('DejaVu Sans Mono'); size-adjust: 150% } body, button { font-family: Inter, 'Courier New', monospace } .empty-title { font-family: Inter, wide-stand-in !important; font-size: 16px !important }");
          document.adoptedStyleSheets = [wide];
        });
        // Not by frames: a tab that Chrome takes for hidden draws none.
        setInterval(() => {
          const one = document.querySelector("${GENERATE}");
          // Where it is laid out, not where the blank state's 220 ms fade-lift has it.
          const place = (e) => (e ? e.offsetTop + place(e.offsetParent) : 0);
          const top = one?.checkVisibility() ? place(one) : undefined;
          if (top !== undefined && top !== tops.at(-1)) tops.push(top);
        }, 5);`);
      for (let i = 0; i < 3; i++) {
        await page.trouble(".woff2", trouble);
      }
      // Not when all of it is loaded: a font that never comes holds that up for ever.
      await page.run("window.isBefore = true; location.reload()");
      await page.until(
        `!window.isBefore && document.querySelector("${GENERATE}") !== null`,
        10
      );
      await page.until("tops.length > 0");
      await page.run("new Promise((resolve) => setTimeout(resolve, 600))");
      assert.equal(((await page.run("tops")) as number[]).length, 1);
      const isTwoLines = await page.run(
        "document.querySelector('.blank .empty-title').getBoundingClientRect().height > 30"
      );
      if (trouble !== "never gets there") {
        assert.equal(isTwoLines, trouble === "waits for ever");
      }
      await generate(page);
    });
  }

  it("a font that arrives after the wait is over moves nothing: the page has the system's by then", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await page.size(768, 1024);
    await page.first(`window.boxes = [];
      setInterval(() => {
        const one = document.querySelector("${GENERATE}");
        if (!one?.checkVisibility()) return;
        const { left, width } = one.getBoundingClientRect();
        const place = (e) => (e ? e.offsetTop + place(e.offsetParent) : 0);
        const box = [place(one), left, width].join("|");
        if (box !== boxes.at(-1)) boxes.push(box);
      }, 5);`);
    // Longer than the 3 seconds it is waited for.
    await page.late(".woff2", 4500);
    await page.run("window.isBefore = true; location.reload()");
    await page.until(
      `!window.isBefore && document.querySelector("${GENERATE}")?.checkVisibility() === true`,
      10
    );
    await page.until(
      "[...document.fonts].some((font) => font.status === 'loaded')",
      10
    );
    await page.run("new Promise((resolve) => setTimeout(resolve, 500))");
    assert.equal(((await page.run("boxes")) as string[]).length, 1);
    assert.equal(
      await page.run(
        "getComputedStyle(document.documentElement).getPropertyValue('--scheduler-font-sans').includes('Inter')"
      ),
      false
    );
    await generate(page);
  });

  it("a press that lands on something else is told, not lost", async () => {
    const { open } = await put(benchCamp("small"));
    const page = await open();
    await ready(page);
    await page.run(`(() => {
      const cover = document.createElement("div");
      cover.id = "cover";
      cover.style.cssText = "position: fixed; inset: 0";
      document.body.append(cover);
    })()`);
    await assert.rejects(page.click(GENERATE), /landed on .*id=.*cover/);
  });

  it("the longest names a camp can have wrap, on the narrowest screen", async () => {
    const camp = benchCamp("small");
    const { open } = await put({
      ...camp,
      season: { ...camp.season, name: "S".repeat(255) },
      program: { ...camp.program, name: "P".repeat(255) },
      week: { ...camp.week, name: "W".repeat(255) }
    });
    const page = await open();
    await page.size(768, 1024);
    await page.until(`document.querySelector("${GENERATE}") !== null`);
    assert.deepEqual(await page.run(PROBLEMS), []);
    await generate(page);
    assert.deepEqual(await page.run(PROBLEMS), []);
    // Whole, not cut off.
    assert.deepEqual(
      await page.run(
        "['h1', '.season p', 'h2', '.notice'].filter((one) => { const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.querySelector(one); return scrollWidth > clientWidth + 1 || scrollHeight > clientHeight + 1; })"
      ),
      []
    );
  });

  for (const [name, width, height] of [
    ["a desk", 1280, 800],
    ["the narrowest screen", 768, 1024]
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
      // The last group can be scrolled to, with the times still in sight.
      const [times, last] = (await page.run(`(() => {
        const scroll = document.querySelector(".frame-scroll");
        scroll.scrollLeft = scroll.scrollWidth;
        const left = (selector) => document.querySelector(selector).getBoundingClientRect();
        const heads = document.querySelectorAll(".head");
        return [left(".row-head").left, heads[heads.length - 1].getBoundingClientRect().right];
      })()`)) as [number, number];
      assert.ok(last <= width, "the last group is in sight");
      assert.ok(times >= 0, "the times are in sight");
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
