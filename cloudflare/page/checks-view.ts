/**
 * The week's counter and the list under it, as today's screens show them
 * (force-app/main/default/lwc/weekChecks and railPop), with their class names and so their styles.
 */
import type {
  CheckLine,
  Checks,
  CheckSection
} from "../../screens/week/checks.ts";
import { drawing, make } from "./dom.ts";

const lookMark = (): HTMLElement =>
  make("span", {
    class: "scheduler-look-mark mark",
    attributes: { "aria-hidden": "true" }
  });

const number = (value: number): HTMLElement => make("b", {}, String(value));

function count({ words, number: value, end }: CheckLine): HTMLElement {
  return make(
    "p",
    { class: "scheduler-pop-row" },
    make("span", {}, words),
    " ",
    make(
      "span",
      { class: "scheduler-pop-end" },
      value === undefined ? null : number(value),
      " ",
      end === undefined ? null : make("span", {}, end)
    )
  );
}

function line(
  { words, end }: CheckLine,
  kind: CheckSection["kind"]
): HTMLElement {
  return make(
    "li",
    { class: "line" },
    end === undefined
      ? make("p", { class: "scheduler-pop-row look-row note" }, words)
      : make(
          "p",
          { class: "scheduler-pop-row note" },
          make("span", { class: "name" }, words),
          " ",
          make(
            "span",
            { class: "scheduler-pop-end" },
            kind === "over" ? lookMark() : null,
            make("span", {}, end)
          )
        )
  );
}

function section(shown: CheckSection): HTMLElement[] {
  const id = `checks-${shown.kind}`;
  return [
    make("div", { class: "scheduler-pop-divider" }),
    make(
      "p",
      { class: "scheduler-pop-row scheduler-pop-head", attributes: { id } },
      shown.count === null ? null : number(shown.count),
      " ",
      make("span", {}, shown.heading)
    ),
    make(
      "ul",
      { attributes: { "aria-labelledby": id } },
      ...shown.lines.map((one) => line(one, shown.kind))
    )
  ];
}

function howFull({
  placed,
  total,
  stillNeeded
}: NonNullable<Checks["filled"]>): (HTMLElement | null)[] {
  const share = total === 0 ? 0 : (100 * placed) / total;
  return [
    make(
      "div",
      { class: "bar", attributes: { "aria-hidden": "true" } },
      make("span", {
        class: "bar-fill",
        style: { width: `${String(share)}%` }
      })
    ),
    stillNeeded > 0
      ? make(
          "p",
          { class: "scheduler-pop-row" },
          number(stillNeeded),
          " ",
          make("span", {}, "still needed")
        )
      : null
  ];
}

export function drawChecks(checks: Checks): HTMLElement {
  const { counts, filled, sections } = checks;
  const needsLook = sections.length > 0;
  const words =
    filled === null
      ? sections
          .map(({ count: n, heading }) => `${String(n)} ${heading}`)
          .join(", ")
      : `${String(filled.placed)} of ${String(filled.total)} placed`;
  const button = make(
    "button",
    {
      class: "scheduler-item",
      attributes: {
        type: "button",
        "aria-expanded": "false",
        "aria-controls": "checks",
        "aria-label":
          needsLook && filled !== null ? `${words}, needs a look` : words
      }
    },
    needsLook ? lookMark() : null,
    ...(filled === null
      ? [make("span", { class: "label" }, words)]
      : [
          number(filled.placed),
          make("span", { class: "label" }, `of ${String(filled.total)} placed`)
        ]),
    drawing("scheduler-chevron", "M3 4.5 6 7.5l3-3")
  );
  const pop = make(
    "div",
    {
      class: "scheduler-pop pop pop_right",
      attributes: {
        id: "checks",
        hidden: ""
      }
    },
    make(
      "div",
      {
        class: "list",
        // The button has just said how many are placed.
        attributes: { tabindex: "0", role: "region", "aria-label": "Checks" }
      },
      ...(filled === null ? [] : howFull(filled)),
      ...counts.map(count),
      ...sections.flatMap(section)
    )
  );
  const whole = make("div", { class: "week-checks rail-pop" }, button, pop);
  const isOpen = (): boolean => !pop.hasAttribute("hidden");
  const pressedElsewhere = ({ target }: PointerEvent): void => {
    if (target instanceof Node && !whole.contains(target)) {
      open(false);
    }
  };
  const open = (is: boolean): void => {
    pop.toggleAttribute("hidden", !is);
    button.setAttribute("aria-expanded", String(is));
    button.classList.toggle("scheduler-raised", is);
    // Only while it is open: the page outlives this list, which is drawn anew.
    if (is) {
      document.addEventListener("pointerdown", pressedElsewhere);
    } else {
      document.removeEventListener("pointerdown", pressedElsewhere);
    }
  };
  button.addEventListener("click", () => {
    open(!isOpen());
  });
  whole.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) {
      open(false);
      button.focus();
    }
  });
  // It closes when the person goes on to something else, by pointer or by keyboard.
  whole.addEventListener("focusout", ({ relatedTarget }) => {
    if (relatedTarget instanceof Node && !whole.contains(relatedTarget)) {
      open(false);
    }
  });
  return whole;
}
