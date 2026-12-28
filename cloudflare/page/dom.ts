/** Makes elements. Styles are set one by one, never as text, so the page needs no inline styles. */
type Child = Node | string | null;

export interface Props {
  readonly class?: string;
  /** Attributes, `aria-` ones too; null leaves one out. */
  readonly attributes?: Readonly<Record<string, string | null>>;
  readonly style?: Readonly<Record<string, string>>;
  readonly click?: () => void;
}

function fill(
  element: Element,
  props: Props,
  children: readonly Child[]
): void {
  if (props.class !== undefined) {
    element.setAttribute("class", props.class);
  }
  for (const [name, value] of Object.entries(props.attributes ?? {})) {
    if (value !== null) {
      element.setAttribute(name, value);
    }
  }
  if (props.click !== undefined) {
    element.addEventListener("click", props.click);
  }
  element.append(...children.filter((child) => child !== null));
}

export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: readonly Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  fill(element, props, children);
  for (const [name, value] of Object.entries(props.style ?? {})) {
    element.style.setProperty(name, value);
  }
  return element;
}

/** A line drawing of today's screens, 12 by 12; it says nothing, so words go beside it. */
export function drawing(name: string, ...paths: readonly string[]): SVGElement {
  const at = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(at, "svg");
  fill(
    svg,
    {
      class: name,
      attributes: {
        viewBox: "0 0 12 12",
        "aria-hidden": "true",
        focusable: "false"
      }
    },
    paths.map((d) => {
      const path = document.createElementNS(at, "path");
      path.setAttribute("d", d);
      return path;
    })
  );
  return svg;
}

/** One of the bar's own drawings, 16 by 16; it says nothing either. */
export function glyph(name: string, ...paths: readonly string[]): SVGElement {
  const svg = drawing(name, ...paths);
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.removeAttribute("focusable");
  return svg;
}

/** Words only a screen reader says. */
export function unseen(words: string): HTMLElement {
  return make("span", { class: "assistive-text" }, words);
}

/**
 * Today's tent: the blank state's one picture (force-app, emptyState.html), 24 by 24 and drawn
 * in the text colour. It says nothing, so the words go beside it.
 */
export function tent(): SVGElement {
  const at = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(at, "svg");
  fill(
    svg,
    {
      class: "empty-icon",
      attributes: {
        viewBox: "0 0 24 24",
        width: "40",
        height: "40",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.5",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "aria-hidden": "true",
        focusable: "false"
      }
    },
    [
      "M12 4 2.5 20h19L12 4z",
      "M12 11.5 8.5 20M12 11.5l3.5 8.5",
      "M10.5 3 12 4l1.5-1"
    ].map((d) => {
      const path = document.createElementNS(at, "path");
      path.setAttribute("d", d);
      return path;
    })
  );
  return svg;
}
