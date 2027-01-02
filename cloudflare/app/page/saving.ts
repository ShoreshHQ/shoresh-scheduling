/**
 * A save on its way to the camp. While one is, leaving the page asks first. One that takes more than a
 * second shows on the button that was pressed: what it is doing, and along its bottom edge how much has
 * been sent, then that the answer is awaited. A quick one shows nothing.
 */
import type { Saving } from "../door/web-shelf.ts";

/** A save quicker than this shows nothing new. */
const SHOWN_AFTER = 1000;
/** A press longer ago than this didn't start this save. */
const PRESSED_LATELY = 5000;

const DOING: Readonly<Record<string, string>> = {
  add: "Adding",
  assign: "Assigning",
  clear: "Clearing",
  create: "Creating",
  delete: "Deleting",
  finalize: "Finalizing",
  generate: "Generating",
  import: "Importing",
  publish: "Publishing",
  restore: "Restoring"
};

/** What a button says while its save is under way, from what it said when it was pressed. */
export const doingWords = (said: string): string =>
  DOING[said.trim().split(/\s+/)[0]?.toLowerCase() ?? ""] ?? "Saving";

interface Pressed {
  readonly button: HTMLButtonElement;
  readonly said: string;
  readonly at: number;
}

const isShown = (one: Element): boolean =>
  one.isConnected && one.getClientRects().length > 0;

/** How wide the words are in the button's own type. */
function wide(words: string, font: string): number {
  const draws = document.createElement("canvas").getContext("2d");
  if (draws === null) {
    return 0;
  }
  draws.font = font;
  return draws.measureText(words).width;
}

export function savingOn(page: Document): () => Saving {
  let pressed: Pressed | null = null;
  let under = 0;
  const ask = (event: BeforeUnloadEvent): void => {
    event.preventDefault();
  };
  const said = page.createElement("p");
  said.className = "slds-assistive-text";
  said.setAttribute("role", "status");
  page.body.append(said);

  page.addEventListener(
    "click",
    (event) => {
      const button = event
        .composedPath()
        .find((one) => one instanceof HTMLButtonElement);
      if (button === undefined) {
        return;
      }
      if (button.dataset["saying"] !== undefined) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      pressed = { button, said: button.textContent, at: Date.now() };
    },
    true
  );
  // Anything done since a press, and that press isn't what started the next save: Enter in a field
  // saves by itself, and so does a drag. A key that presses a button does so after this.
  const since = (event: Event): void => {
    const onButton = event
      .composedPath()
      .some((one) => one instanceof HTMLButtonElement);
    if (event.type !== "click" || !onButton) {
      pressed = null;
    }
  };
  for (const type of ["keydown", "input", "click", "dragstart"]) {
    page.addEventListener(type, since, true);
  }

  /** Shows it on the button, or along the top of the window when the button has gone. */
  function show(by: Pressed | null): {
    readonly at: HTMLElement;
    readonly end: () => void;
  } {
    const doing = doingWords(by?.said ?? "");
    said.textContent = doing;
    if (by === null || !isShown(by.button)) {
      const bar = page.createElement("div");
      bar.className = "saving-bar";
      bar.setAttribute("aria-hidden", "true");
      // The top of the window is outside the app, where the highlight's name is: asked of the app.
      const app = page.querySelector("c-app");
      const highlight =
        app &&
        getComputedStyle(app).getPropertyValue("--scheduler-color-highlight");
      bar.style.setProperty(
        "--saying-color",
        highlight === null || highlight === "" ? "currentColor" : highlight
      );
      page.body.append(bar);
      return {
        at: bar,
        end: () => {
          bar.remove();
          said.textContent = "";
        }
      };
    }
    const { button } = by;
    const drawn = getComputedStyle(button);
    const { style } = button;
    const was = style.cssText;
    const box = button.getBoundingClientRect();
    const needs =
      wide(doing, drawn.font) +
      parseFloat(drawn.paddingLeft) +
      parseFloat(drawn.paddingRight) +
      4;
    style.setProperty("--saying-color", drawn.color);
    style.setProperty("--saying-size", drawn.fontSize);
    // It stays where it is and as large, with room for the longer word.
    style.minWidth = `${String(Math.ceil(Math.max(box.width, needs)))}px`;
    style.minHeight = `${String(box.height)}px`;
    if (drawn.position === "static") {
      style.position = "relative";
    }
    button.dataset["saying"] = doing;
    button.setAttribute("aria-disabled", "true");
    return {
      at: button,
      end: () => {
        delete button.dataset["saying"];
        delete button.dataset["sent"];
        button.removeAttribute("aria-disabled");
        style.cssText = was;
        said.textContent = "";
      }
    };
  }

  return () => {
    const by =
      pressed !== null && Date.now() - pressed.at < PRESSED_LATELY
        ? pressed
        : null;
    under += 1;
    if (under === 1) {
      addEventListener("beforeunload", ask);
    }
    let shown: ReturnType<typeof show> | null = null;
    // Until the browser says how much has gone, no amount is claimed.
    let last: readonly [number | null, number] = [null, 0];
    const draw = (): void => {
      if (shown === null) {
        return;
      }
      const [loaded, total] = last;
      // "some": an amount the browser can't tell. "all": sent, and the answer is awaited.
      const how =
        loaded === null
          ? "some"
          : total > 0 && loaded >= total
            ? "all"
            : "part";
      shown.at.dataset["sent"] = how;
      shown.at.style.setProperty(
        "--sent",
        how === "part" && total > 0 ? String((loaded ?? 0) / total) : "0"
      );
    };
    const timer = setTimeout(() => {
      shown = show(by);
      draw();
    }, SHOWN_AFTER);
    return {
      sent: (loaded, total) => {
        last = [loaded, total];
        draw();
      },
      done: () => {
        clearTimeout(timer);
        shown?.end();
        shown = null;
        under -= 1;
        if (under === 0) {
          removeEventListener("beforeunload", ask);
        }
      }
    };
  };
}
