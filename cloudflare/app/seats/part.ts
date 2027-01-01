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

/** Where something is still coming: its shapes in grey, which say nothing themselves (page.css). */
export const waitingBlocks = (looks: string, count: number): Part =>
  part(
    "div",
    `seats-waiting ${looks}`,
    Array.from({ length: count }, () => part("span", "seats-waiting-block")),
    { ...UNSEEN, "data-id": "waiting" }
  );

/** Said once, by a screen reader, while it waits: the place stays on the page so the change is heard. */
export const saysWaiting = (words: string): Part =>
  keyed(
    "says-waiting",
    part("p", "slds-assistive-text", [words], { role: "status" })
  );

/** What couldn't be read says so where it would be, with a way to ask again. */
export const couldNotRead = (again: () => void): Part =>
  keyed(
    "not-read",
    part(
      "div",
      "seats-not-read",
      [
        part("p", "", ["Couldn't be read"]),
        {
          ...part("button", "scheduler-item", ["Try Again"], {
            type: "button",
            "data-id": "try-again"
          }),
          on: { click: again }
        }
      ],
      { "data-id": "not-read" }
    )
  );
