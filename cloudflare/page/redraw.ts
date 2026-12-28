/**
 * Draws what a place holds, and draws it again: a part that is still there stays the same element, so the
 * cursor, how far it is scrolled and what is open in it stay too. A part is still there when one with its
 * `key` is, or, with no key, one of its kind in the same place.
 */
export interface Part {
  /** An html tag, or what makes a component. */
  readonly is: keyof HTMLElementTagNameMap | (() => HTMLElement | SVGElement);
  readonly key?: string;
  /** Null leaves one out. */
  readonly attributes?: Readonly<Record<string, string | null>>;
  /** Put on the element itself: a component's own. */
  readonly has?: Readonly<Record<string, unknown>>;
  /** By the event's name. */
  readonly on?: Readonly<Record<string, (event: Event) => void>>;
  readonly holds?: readonly Held[];
}
/** Text; null is nothing. */
export type Held = Part | string | null;

interface Made {
  readonly id: string;
  readonly node: Node;
}
/** What each element was last drawn as. Read here, never off the page, which Lightning answers in part. */
const drawn = new WeakMap<Element, Part>();
const inside = new WeakMap<Element, readonly Made[]>();

function idOf(held: Part | string, at: number): string {
  if (typeof held === "string") {
    return `${String(at)} text`;
  }
  const kind = typeof held.is === "string" ? held.is : "component";
  return held.key === undefined
    ? `${String(at)} ${kind}`
    : `key ${kind} ${held.key}`;
}

function made(held: Part | string): Node {
  if (typeof held === "string") {
    return document.createTextNode(held);
  }
  const element =
    typeof held.is === "string" ? document.createElement(held.is) : held.is();
  // Whoever hears it is asked for then: the part may have been drawn again since.
  for (const name of Object.keys(held.on ?? {})) {
    element.addEventListener(name, (event) => {
      drawn.get(element)?.on?.[name]?.(event);
    });
  }
  return element;
}

function update(node: Node, held: Part | string): void {
  if (typeof held === "string") {
    if (node.nodeValue !== held) {
      node.nodeValue = held;
    }
    return;
  }
  const element = node as HTMLElement;
  const was = drawn.get(element);
  drawn.set(element, held);
  const attributes = held.attributes ?? {};
  for (const name of Object.keys({ ...was?.attributes, ...attributes })) {
    const value = attributes[name] ?? null;
    if (value === (was?.attributes?.[name] ?? null)) {
      continue;
    }
    if (value === null) {
      element.removeAttribute(name);
    } else {
      element.setAttribute(name, value);
    }
  }
  for (const [name, value] of Object.entries(held.has ?? {})) {
    if (was?.has?.[name] !== value) {
      Object.assign(element, { [name]: value });
    }
  }
  if (held.holds !== undefined) {
    redraw(element, held.holds);
  }
}

export function redraw(at: Element, holds: readonly Held[]): void {
  const before = new Map((inside.get(at) ?? []).map((one) => [one.id, one]));
  const now = holds.flatMap((held, i) => {
    if (held === null) {
      return [];
    }
    const id = idOf(held, i);
    return [{ id, held, node: before.get(id)?.node ?? made(held) }];
  });
  const stays = new Set(now.map(({ node }) => node));
  const there = [...before.values()].flatMap(({ node }) => {
    if (stays.has(node)) {
      return [node];
    }
    at.removeChild(node);
    return [];
  });
  now.forEach(({ node, held }, i) => {
    // First, as a component draws itself the moment it is on the page.
    update(node, held);
    if (there[i] !== node) {
      at.insertBefore(node, there[i] ?? null);
      const from = there.indexOf(node, i);
      if (from !== -1) {
        there.splice(from, 1);
      }
      there.splice(i, 0, node);
    }
  });
  inside.set(at, now);
}
