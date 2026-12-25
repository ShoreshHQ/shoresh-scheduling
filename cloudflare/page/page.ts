/**
 * The week screen in a browser: draws what the open week says (screens/week/open-week.ts), and passes
 * on what the person does. Which week is in the address: `?season=…&program=…&week=…`.
 */
import { recordsOnTheWeb } from "../../screens/records/web.ts";
import {
  openWeek,
  type Action,
  type OpenedState,
  type WeekState
} from "../../screens/week/open-week.ts";
import { drawChecks } from "./checks-view.ts";
import { coreInBackground } from "./core-in-background.ts";
import { make } from "./dom.ts";
import { drawDay } from "./grid-view.ts";

const NAMES: Readonly<Record<Action, string>> = {
  generate: "Generate a Schedule",
  cancel: "Cancel",
  saveAgain: "Save Again",
  reload: "Reload"
};
const BUSY = { building: "Generating…", saving: "Saving…" };
/** How often a screen reader is told what a build is doing (today's 5 seconds). */
const SAY_MS = 5000;

function found(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error(`the page has no #${id}`);
  }
  return element;
}

const root = found("week");
const status = found("said");
const asked = new URLSearchParams(location.search);
const week = openWeek(
  // The page is at the base path, with a / at its end (src/page.ts).
  recordsOnTheWeb(new URL(".", location.href).href.slice(0, -1)),
  coreInBackground("engine.wasm", "core-worker.js"),
  {
    what: "week",
    season: asked.get("season") ?? "",
    program: asked.get("program") ?? "",
    week: asked.get("week") ?? ""
  }
);

function button(
  action: Action,
  look: string,
  instead?: () => void
): HTMLElement {
  return make(
    "button",
    {
      class: `scheduler-item ${look}`,
      attributes: { type: "button", "data-action": action },
      click: instead ?? ((): void => void week.do(action))
    },
    NAMES[action]
  );
}

/** Reload reads the week again, or, when only that helps, loads the whole page again. */
const reload = (needsFreshPage: boolean): HTMLElement =>
  button(
    "reload",
    "scheduler-item_primary",
    needsFreshPage
      ? (): void => {
          location.reload();
        }
      : undefined
  );

function progress(part: number | null, words: string): HTMLElement {
  const value = part === null ? null : Math.round(part * 100);
  return make(
    "div",
    {
      class: value === null ? "progress progress_moving" : "progress",
      attributes: {
        role: "progressbar",
        "aria-label": words,
        "aria-valuemin": "0",
        "aria-valuemax": "100",
        "aria-valuenow": value === null ? null : String(value)
      }
    },
    make("div", {
      class: "progress-fill",
      style: value === null ? {} : { width: `${String(value)}%` }
    })
  );
}

/** Draws again only when what it is drawn from is another one, so focus and scrolling stay. */
function redrawn<T extends readonly unknown[]>(
  draw: (...from: T) => Node | null
): (into: Element, ...from: T) => void {
  let last: T | undefined;
  return (into, ...from) => {
    if (last === undefined || from.some((one, i) => one !== last?.[i])) {
      last = from;
      into.replaceChildren(...[draw(...from)].filter((one) => one !== null));
    }
  };
}

/** The day shown stays in the address, so a reload comes back to it. */
function dayInAddress(days: OpenedState["days"]): number {
  const at = days.findIndex(({ date }) => `#${date}` === location.hash);
  return Math.max(at, 0);
}

function openedView(): (state: OpenedState) => HTMLElement {
  const season = make("h1");
  const program = make("p");
  const name = make("h2", {
    class: "scheduler-item scheduler-item_value week-name"
  });
  const days = make("div", {
    class: "mid group",
    attributes: { role: "group", "aria-label": "Day" }
  });
  const counter = make("div", { class: "side side_right" });
  const messages = make("div", { class: "messages" });
  const notice = make("div", { class: "standing" });
  const work = make("div", { class: "work" });
  const whole = make(
    "div",
    { class: "week-editor piece" },
    make("div", { class: "season" }, season, program),
    make("div", { class: "scheduler-hairline" }),
    make(
      "div",
      { class: "rail" },
      make("div", { class: "side side_left" }, name),
      days,
      counter
    ),
    make("div", { class: "scheduler-hairline" }),
    messages,
    notice,
    work
  );

  let state: OpenedState;
  let day: number | undefined;

  const pills = redrawn((shown: OpenedState["days"], current: number) => {
    const all = document.createDocumentFragment();
    all.append(
      ...shown.map(({ date, name: { date: on, long, short } }, d) =>
        make(
          "button",
          {
            class: `scheduler-item${d === current ? " scheduler-raised" : ""}`,
            attributes: {
              type: "button",
              "aria-pressed": String(d === current),
              "aria-label": `${long}, ${on}`,
              title: `${long}, ${on}`,
              "data-day": date
            },
            click: () => {
              day = d;
              history.replaceState(null, "", `#${date}`);
              draw();
              days.querySelector<HTMLElement>(`[data-day="${date}"]`)?.focus();
            }
          },
          short
        )
      )
    );
    return all;
  });
  const checks = redrawn((shown: OpenedState["checks"]) =>
    // Nothing to say when it can't be checked and nothing in it needs a look.
    shown === null || (shown.filled === null && shown.sections.length === 0)
      ? null
      : drawChecks(shown)
  );
  const grid = redrawn(
    (shown: OpenedState["days"], current: number, isBuilt: boolean) => {
      const one = shown[current];
      return isBuilt && one !== undefined ? drawDay(one) : null;
    }
  );
  const standing = redrawn((shown: OpenedState["notice"]) =>
    shown === null ? null : make("p", { class: "notice" }, shown)
  );
  const start = make(
    "div",
    { class: "start" },
    make("h3", { class: "start-title" }, "Let Shoresh Propose a Schedule"),
    button("generate", "scheduler-item_primary")
  );

  // Kept while a build goes on, so Cancel can be pressed and the bar moves smoothly.
  const bar = make("div", { class: "bar" });
  const busyText = make("span", { class: "busy-text" });
  const busyNow = make("span", { class: "busy-now" });
  const cancel = button("cancel", "scheduler-raised");
  const busy = make(
    "div",
    { class: "busy", attributes: { role: "group", tabindex: "-1" } },
    make("div", { class: "busy-row" }, bar, busyText, busyNow, cancel)
  );

  function drawMessages(): void {
    const { busy: now, can, said } = state;
    if (now !== null) {
      const words = BUSY[now.doing];
      const next = progress(now.part, words);
      const shown = bar.firstElementChild;
      if (
        shown instanceof HTMLElement &&
        shown.className === next.className &&
        shown.getAttribute("aria-label") === words
      ) {
        shown.setAttribute("aria-valuenow", next.ariaValueNow ?? "0");
        const fill = next.firstElementChild;
        if (
          fill instanceof HTMLElement &&
          shown.firstElementChild instanceof HTMLElement
        ) {
          shown.firstElementChild.style.width = fill.style.width;
        }
      } else {
        bar.replaceChildren(next);
      }
      busy.setAttribute("aria-label", words);
      busyText.textContent = words;
      busyNow.textContent = now.line ?? "";
      cancel.hidden = !can.includes("cancel");
      if (!messages.contains(busy)) {
        messages.replaceChildren(busy);
      }
      return;
    }
    if (said === null) {
      messages.replaceChildren();
      return;
    }
    messages.replaceChildren(
      said.tone === "done"
        ? make("p", { class: "notice" }, said.words)
        : make(
            "div",
            { class: "conflict", attributes: { role: "alert" } },
            make("p", {}, said.words),
            make(
              "div",
              { class: "conflict-actions" },
              can.includes("saveAgain")
                ? button("saveAgain", "scheduler-raised")
                : null,
              can.includes("reload") ? reload(said.needsFreshPage) : null
            )
          )
    );
  }

  function draw(): void {
    day ??= dayInAddress(state.days);
    const { isBuilt } = state;
    season.textContent = state.season;
    program.textContent = state.program;
    name.textContent = state.week;
    document.title = `${state.week} · Shoresh`;
    days.hidden = !isBuilt;
    pills(days, state.days, day);
    checks(counter, state.checks);
    drawMessages();
    standing(notice, state.notice);
    grid(work, state.days, day, isBuilt);
    if (!isBuilt && state.can.includes("generate")) {
      work.replaceChildren(start);
    } else if (!isBuilt && !work.contains(start)) {
      work.replaceChildren();
    }
    start.hidden = !state.can.includes("generate");
  }

  return (next) => {
    state = next;
    draw();
    return whole;
  };
}

/** Tells a screen reader what a sighted person sees change; an alert says itself. */
const announce = ((): ((state: WeekState) => void) => {
  let lastAt = -Infinity;
  let last = "";
  return (state) => {
    if (state.is !== "open") {
      return;
    }
    const { busy, said } = state;
    const words =
      busy !== null
        ? (busy.line ?? BUSY[busy.doing])
        : said?.tone === "done"
          ? said.words
          : "";
    const now = performance.now();
    if (words === last || (busy?.line != null && now - lastAt < SAY_MS)) {
      return;
    }
    last = words;
    lastAt = now;
    status.textContent = words;
  };
})();

/**
 * What had focus may have gone with what it did (Generate, once pressed): then focus goes to what the
 * person needs next, never back to the top of the page.
 */
let owesFocus = false;
function keepFocus(hadFocus: boolean): void {
  const at = document.activeElement ?? document.body;
  // One just hidden keeps focus until the browser next draws.
  const lost = at === document.body || !at.checkVisibility();
  owesFocus = lost && (owesFocus || hadFocus);
  if (!owesFocus) {
    return;
  }
  const next = [
    ".busy",
    "[data-action=saveAgain]",
    "[data-action=reload]",
    "[data-action=generate]",
    ".week-checks button"
  ]
    .map((one) => root.querySelector<HTMLElement>(one))
    .find((one) => one?.checkVisibility() === true);
  next?.focus();
}

let view: ((state: OpenedState) => HTMLElement) | undefined;

/**
 * Nothing that can be pressed is shown before the page's own font is in, or it would move under a
 * finger: a line above it wraps in one font and not in the other. A font slower than this, or one
 * that never comes, is not waited for: the system's shows, as on today's screens (ADR 0015).
 */
const FONT_MS = 3000;
const fontFor = (words: string): Promise<unknown> =>
  Promise.allSettled(
    [400, 500, 600].map((weight) =>
      document.fonts.load(`${String(weight)} 1em Inter`, words)
    )
  );
let font: "not asked" | "asked" | "settled" = "not asked";

async function settleFont(words: string): Promise<void> {
  font = "asked";
  await Promise.race([
    fontFor(words),
    new Promise((resolve) => setTimeout(resolve, FONT_MS))
  ]);
  font = "settled";
  draw();
}

function draw(): void {
  const { state } = week;
  if (state.is !== "opening" && font !== "settled") {
    if (font === "not asked") {
      // A camp's own names can need letters of their own.
      void settleFont(
        state.is === "open"
          ? `Shoresh ${state.season} ${state.program} ${state.week}`
          : state.words
      );
    }
    return;
  }
  const hadFocus = root.contains(document.activeElement);
  if (state.is === "open") {
    view ??= openedView();
    const shown = view(state);
    if (!root.contains(shown)) {
      root.replaceChildren(shown);
    }
  } else {
    view = undefined;
    root.replaceChildren(
      make(
        "div",
        { class: "piece" },
        state.is === "opening"
          ? make("div", { class: "opening" }, progress(null, "Loading"))
          : make(
              "div",
              { class: "start", attributes: { role: "alert" } },
              make("p", {}, state.words),
              reload(state.needsFreshPage)
            )
      )
    );
  }
  root.setAttribute(
    "aria-busy",
    String(state.is === "opening" || (state.is === "open" && !!state.busy))
  );
  announce(state);
  keepFocus(hadFocus);
}

// Kept whole by the browser and brought back by Back: whoever is here now may not be signed in.
addEventListener("pageshow", ({ persisted }) => {
  if (persisted) {
    location.reload();
  }
});
week.onChange(draw);
draw();
// Fetched while the week is read, so it is seldom waited for.
void fontFor("Shoresh");
