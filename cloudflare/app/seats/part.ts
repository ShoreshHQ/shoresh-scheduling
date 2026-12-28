/** An element as the seats screen draws it (cloudflare/page/redraw.ts). */
import type { Held, Part } from "../../page/redraw.ts";

type Kind = keyof HTMLElementTagNameMap;
/** `looks`: its class. */
export const part = (
  is: Kind,
  looks: string,
  holds: readonly Held[] = [],
  attributes: Readonly<Record<string, string | null>> = {}
): Part => ({
  is,
  attributes: looks === "" ? attributes : { class: looks, ...attributes },
  holds
});
export const keyed = (key: string, one: Part): Part => ({ ...one, key });
export const UNSEEN = { "aria-hidden": "true" };
