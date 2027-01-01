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
function drawing(name: string, ...paths: readonly string[]): SVGElement {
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
