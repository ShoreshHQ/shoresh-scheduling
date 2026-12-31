/**
 * What today's html of a screen draws, worked out from the html itself and the screen's own answers, so
 * nothing in it can be left out of a comparison: its `lwc:if`, `for:each` and `{…}` as Lightning reads them.
 */
import assert from "node:assert/strict";

/** An element as drawn, or text. `has`: what a component is given. */
export type Drawn =
  | string
  | {
      readonly tag: string;
      readonly attributes: Readonly<Record<string, string>>;
      readonly has: Readonly<Record<string, unknown>>;
      readonly holds: readonly Drawn[];
    };
type Element_ = Exclude<Drawn, string>;
/** An element today's html draws, and which of the screen's own functions hears what. */
export interface Heard {
  readonly element: Element_;
  readonly handlers: Readonly<Record<string, string>>;
}
type Scope = Readonly<Record<string, unknown>>;

const isComponent = (tag: string): boolean => tag.startsWith("c-");
const saidOf = (value: unknown): string =>
  typeof value === "string" ? value : JSON.stringify(value);
const camel = (name: string): string =>
  name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/** A style says the same however it is spaced. */
const styled = (name: string, value: string): string =>
  name === "style"
    ? value
        .split(";")
        .map((one) => one.trim().replace(/:\s*/, ": "))
        .filter((one) => one !== "")
        .join("; ")
    : value;

/** Side by side texts are one, and one with nothing in it is nothing. */
const joined = (holds: readonly Drawn[]): Drawn[] =>
  holds.reduce<Drawn[]>((all, one) => {
    const last = all.at(-1);
    if (typeof one !== "string") {
      return [...all, one];
    }
    if (one === "") {
      return all;
    }
    return typeof last === "string"
      ? [...all.slice(0, -1), last + one]
      : [...all, one];
  }, []);

export function drawnFrom(
  html: Element,
  read: (name: string) => unknown
): { readonly drawn: Drawn[]; readonly heard: readonly Heard[] } {
  const heard: Heard[] = [];
  const valueOf = (expression: string, scope: Scope): unknown => {
    const [first = "", ...rest] = expression.slice(1, -1).split(".");
    return rest.reduce<unknown>(
      (value, name) => (value as Scope | null | undefined)?.[name],
      first in scope ? scope[first] : read(first)
    );
  };
  const textOf = (text: string, scope: Scope): string => {
    // The html's own lines and indents are no part of what is said; a space within a line is.
    const said = text.replace(/^\s*\n\s*|\s*\n\s*$/g, "").replace(/\s+/g, " ");
    return said.replace(/\{[^}]+\}/g, (expression) => {
      const value = valueOf(expression, scope);
      return value === null || value === undefined ? "" : saidOf(value);
    });
  };
  const elementOf = (from: Element, scope: Scope): Element_ => {
    const tag = from.localName;
    const attributes: Record<string, string> = {};
    const has: Record<string, unknown> = {};
    const handlers: Record<string, string> = {};
    for (const { name, value: written } of from.attributes) {
      const value = /^\{.+\}$/.test(written)
        ? valueOf(written, scope)
        : written === "" && isComponent(tag)
          ? // A bare name on a component is a flag that is on.
            true
          : written;
      if (name === "key") {
        continue;
      }
      if (name.startsWith("on")) {
        handlers[name.slice(2)] = written.slice(1, -1);
      } else if (isComponent(tag) && !/^(class|data-.*)$/.test(name)) {
        has[camel(name)] = value;
      } else if (value !== null && value !== undefined && value !== false) {
        attributes[name] = value === true ? "" : styled(name, saidOf(value));
      }
    }
    const element = { tag, attributes, has, holds: under(from, scope) };
    if (Object.keys(handlers).length > 0) {
      heard.push({ element, handlers });
    }
    return element;
  };
  const under = (of: ParentNode, scope: Scope): Drawn[] => {
    // Whether one of the last `lwc:if` and its `elseif`s was so.
    let isMet = false;
    return joined(
      [...of.childNodes].flatMap((node): Drawn[] => {
        if (node.nodeType === 3) {
          return [textOf(node.nodeValue ?? "", scope)];
        }
        if (node.nodeType !== 1) {
          return [];
        }
        const from = node as Element;
        if (from.localName !== "template") {
          return [elementOf(from, scope)];
        }
        const { content } = from as HTMLTemplateElement;
        const asks = (name: string): unknown => {
          const written = from.getAttribute(name);
          return written === null ? undefined : valueOf(written, scope);
        };
        if (from.hasAttribute("for:each")) {
          const item = from.getAttribute("for:item") ?? "";
          return [...(asks("for:each") as Iterable<unknown>)].flatMap((one) =>
            under(content, { ...scope, [item]: one })
          );
        }
        if (from.hasAttribute("lwc:if")) {
          isMet = Boolean(asks("lwc:if"));
          return isMet ? under(content, scope) : [];
        }
        const isNext = from.hasAttribute("lwc:elseif")
          ? Boolean(asks("lwc:elseif"))
          : from.hasAttribute("lwc:else");
        assert.ok(isNext || from.hasAttribute("lwc:elseif"), from.outerHTML);
        if (isMet || !isNext) {
          return [];
        }
        isMet = true;
        return under(content, scope);
      })
    );
  };
  return { drawn: under(html, {}), heard };
}

/** The same of a page's own elements. `given`: what each kind of component is given. */
export function drawnOn(
  at: Element,
  given: Readonly<Record<string, readonly string[]>>
): Drawn[] {
  return joined(
    [...at.childNodes].map((node): Drawn => {
      if (node.nodeType !== 1) {
        return node.nodeValue ?? "";
      }
      const from = node as Element;
      const tag = from.localName;
      const names = isComponent(tag) ? given[tag] : [];
      assert.ok(names, `what is ${tag} given?`);
      const own = from as unknown as Scope;
      return {
        tag,
        attributes: Object.fromEntries(
          [...from.attributes]
            .filter(({ name }) => !names.includes(name))
            .map(({ name, value }) => [name, styled(name, value)])
        ),
        has: Object.fromEntries(names.map((name) => [name, own[name]])),
        holds: drawnOn(from, given)
      };
    })
  );
}
