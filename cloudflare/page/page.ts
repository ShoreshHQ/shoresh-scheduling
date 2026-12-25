/**
 * The week screen in a browser: draws what the open week says (screens/week/open-week.ts), and passes
 * on what the person does. Which week is in the address: `?season=…&program=…&week=…`.
 */
import {
  openWeek,
  type Action,
  type OpenedState,
  type WeekState
} from "../../screens/week/open-week.ts";
import { drawChecks } from "./checks-view.ts";
import { askForSave, coreInBackground } from "./core-in-background.ts";
import { dotField } from "./dot-field.ts";
import { make, tent } from "./dom.ts";
import { fontFor, fontIn } from "./font.ts";
import { drawDay } from "./grid-view.ts";
import { opening } from "./where.ts";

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
const { records, what, files } = opening();
const core = coreInBackground(`${files}engine.wasm`, `${files}core-worker.js`);
const week = openWeek(
  records((request) => askForSave(core, request)),
  core,
  what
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

/**
 * The blank state, which loading, "not built yet" and building all share, so nothing moves between
 * them: today's (emptyState): the tent and a title over the living dot field, and under them what
 * can be done, in a place of its own that is as tall as the tallest of them.
 */
const TITLE = "Let Shoresh Propose a Schedule";

function blank(waiting: boolean, action: Node | null) {
  const slot = make("div", { class: "blank-action" }, action);
  const field = make(
    "div",
    { class: "blank" },
    make(
      "div",
      { class: "empty-state" },
      tent(),
      // While the week is read the words are there but unseen, so they take their place already.
      make(
        "p",
        {
          class: waiting ? "empty-title empty-title_waiting" : "empty-title",
          attributes: waiting ? { "aria-hidden": "true" } : {}
        },
        TITLE
      ),
      slot
    )
  );
  return { field, slot };
}

/** The week's frame: its name, rail and messages, and the room for the week (or its blank state). */
function weekFrame() {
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
  return {
    whole,
    season,
    program,
    name,
    days,
    counter,
    messages,
    notice,
    work
  };
}

function openedView(): (state: OpenedState) => HTMLElement {
  const {
    whole,
    season,
    program,
    name,
    days,
    counter,
    messages,
    notice,
    work
  } = weekFrame();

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
  const { field: start, slot: startSlot } = blank(false, null);
  const generate = button("generate", "scheduler-item_primary");
  let fielded = false;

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
      // A week not built yet shows its building in the blank state it is already in.
      const home = state.isBuilt ? messages : startSlot;
      if (!home.contains(busy)) {
        home.replaceChildren(busy);
        (state.isBuilt ? startSlot : messages).replaceChildren();
      }
      return;
    }
    if (startSlot.contains(busy)) {
      startSlot.replaceChildren();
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
    document.title = `${state.week} · ${state.season} · Shoresh`;
    days.hidden = !isBuilt;
    pills(days, state.days, day);
    checks(counter, state.checks);
    drawMessages();
    standing(notice, state.notice);
    grid(work, state.days, day, isBuilt);
    const blankNow =
      !isBuilt && (state.can.includes("generate") || state.busy !== null);
    if (blankNow) {
      if (!work.contains(start)) {
        work.replaceChildren(start);
      }
      if (!fielded) {
        fielded = true;
        dotField(start);
      }
      if (state.busy === null && !startSlot.contains(generate)) {
        startSlot.replaceChildren(generate);
      }
    } else if (!isBuilt && !work.contains(start)) {
      work.replaceChildren();
    } else if (!isBuilt) {
      // Where Generate can't be pressed now (the week is read again after something failed), its
      // place stays and the button doesn't.
      startSlot.replaceChildren();
    }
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
let loading: HTMLElement | undefined;

/** While the week is read: its frame and the blank state, with the bar where Generate will be. */
function loadingView(): HTMLElement {
  const { whole, work, season, name, days } = weekFrame();
  // No heading with nothing in it: the week's own come when it is read.
  season.hidden = true;
  name.hidden = true;
  days.hidden = true;
  const { field } = blank(
    true,
    make("div", { class: "opening" }, progress(null, "Loading"))
  );
  work.replaceChildren(field);
  // Drawn once the page has it, so the dots know where the words are.
  queueMicrotask(() => {
    dotField(field);
  });
  return whole;
}

let font: "not asked" | "asked" | "settled" = "not asked";

async function settleFont(words: string): Promise<void> {
  font = "asked";
  await fontIn(words);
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
          ? `${state.season} ${state.program} ${state.week}`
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
  } else if (state.is === "opening") {
    view = undefined;
    loading ??= loadingView();
    if (!root.contains(loading)) {
      root.replaceChildren(loading);
    }
  } else {
    view = undefined;
    root.replaceChildren(
      make(
        "div",
        { class: "piece" },
        make(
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
void fontFor("Week");
