/**
 * Draws the seats screen's name and its pickers (screens/seats/heading.ts) in the two places today's page
 * leaves for them (build.ts, CUT). The bar's own styles, and the picker every screen has, are today's still.
 */
import { createElement } from "lwc";
import RailPicker from "c/railPicker";
import type { Choice, Heading, Where } from "../../../screens/seats/heading.ts";
import type { Picked } from "../../../screens/seats/open-run.ts";
import { make } from "../../page/dom.ts";

const line = (): HTMLElement =>
  make("span", {
    class: "scheduler-rail-line",
    attributes: { role: "presentation" }
  });

/** One picker; it stays the same element while there is that choice, so the cursor stays on it. */
class Picker {
  readonly element = createElement("c-rail-picker", { is: RailPicker });

  constructor(
    of: string,
    pick: (id: string) => void,
    { isSteady = false, look = "" } = {}
  ) {
    this.element.dataset["id"] = of;
    this.element.steady = isSteady;
    if (look !== "") {
      this.element.className = look;
    }
    this.element.addEventListener("change", ({ detail }) => {
      pick(detail.value);
    });
  }
  show({ label, chosen, from }: Choice, isHeld: boolean): void {
    this.element.label = label;
    this.element.value = chosen;
    this.element.options = from.map(({ id, name }) => ({
      label: name,
      value: id
    }));
    this.element.disabled = isHeld;
  }
}

/** The pickers in one place on the page, until the page is drawn anew without it. */
class Pickers {
  readonly at: Element;
  readonly #week: Picker;
  readonly #set: Picker;
  readonly #schedule: Picker;
  readonly #setName = make("span", {
    class: "rail-word",
    attributes: { "data-id": "set-name" }
  });
  readonly #setPart = make("div", { class: "bar-part bar-gives" }, line());
  readonly #schedulePart = make("div", { class: "bar-part bar-week" }, line());

  constructor(at: HTMLElement, pick: (picked: Picked) => void) {
    this.at = at;
    this.#week = new Picker(
      "week",
      (week) => {
        pick({ week });
      },
      { isSteady: true }
    );
    this.#set = new Picker("set", (set) => {
      pick({ set });
    });
    this.#schedule = new Picker(
      "schedule",
      (schedule) => {
        pick({ schedule });
      },
      {
        look: "schedule-picker"
      }
    );
    this.#schedulePart.append(this.#schedule.element);
    // Each part is the bar's own. The bar's last part is drawn otherwise, and none of these is it.
    at.style.display = "contents";
    at.replaceChildren(
      make("div", { class: "bar-part bar-week" }, this.#week.element),
      this.#setPart,
      make("span", { attributes: { hidden: "" } })
    );
  }
  show({ week, set, schedule }: Where, isHeld: boolean): void {
    this.#week.show(week, isHeld);
    const isNamed = typeof set === "string";
    if (isNamed) {
      this.#setName.textContent = set;
    } else {
      this.#set.show(set, isHeld);
    }
    const shown = isNamed ? this.#setName : this.#set.element;
    if (shown.parentNode === null) {
      this.#setPart.replaceChildren(line(), shown);
    }
    if (schedule === null) {
      this.#schedulePart.remove();
      return;
    }
    this.#schedule.show(schedule, isHeld);
    this.#schedule.element.hoverText =
      schedule.from.find(({ id }) => id === schedule.chosen)?.name ?? null;
    if (this.#schedulePart.parentNode === null) {
      this.#setPart.after(this.#schedulePart);
    }
  }
}

/** Where today's page leaves room, found among what it has just drawn. */
export interface Room {
  querySelector: (selector: string) => HTMLElement | null;
}

export class HeadingDrawn {
  readonly #pick: (picked: Picked) => void;
  readonly #name = make("h2", {
    class: "slds-assistive-text",
    attributes: { tabindex: "-1", "data-heading": "" }
  });
  #pickers: Pickers | null = null;
  #shown = "";

  constructor(pick: (picked: Picked) => void) {
    this.#pick = pick;
  }
  /** Answers whether anything of it changed. */
  draw(room: Room, { title, where }: Heading, isHeld: boolean): boolean {
    const over = room.querySelector('[data-id="heading"]');
    const inBar = room.querySelector('[data-id="where"]');
    this.#name.textContent = title;
    if (over !== null && this.#name.parentNode !== over) {
      over.append(this.#name);
    }
    if (inBar === null || where === null) {
      this.#pickers = null;
      return false;
    }
    const shown = JSON.stringify([where, isHeld]);
    if (this.#pickers?.at === inBar && this.#shown === shown) {
      return false;
    }
    if (this.#pickers?.at !== inBar) {
      this.#pickers = new Pickers(inBar, this.#pick);
    }
    this.#shown = shown;
    this.#pickers.show(where, isHeld);
    return true;
  }
}
