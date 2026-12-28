/** A mouse's and a finger's drags in a real Chrome, for the app's tests. */
import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

/** A finger's own events, sent as the browser gets them from the glass. */
export async function finger(page: Page) {
  const session = await page.context().newCDPSession(page);
  const send = async (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    ...at: { x: number; y: number }[]
  ): Promise<void> => {
    await session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at.map((one, id) => ({ ...one, id }))
    });
  };
  return {
    down: (at: { x: number; y: number }) => send("touchStart", at),
    move: (at: { x: number; y: number }) => send("touchMove", at),
    /** The first finger still there, and another put down. */
    second: (first: { x: number; y: number }, at: { x: number; y: number }) =>
      send("touchStart", first, at),
    up: () => send("touchEnd"),
    cancel: () => send("touchCancel"),
    /** The long press's own menu, as a browser would open it now. */
    pressLong: async ({ x, y }: { x: number; y: number }): Promise<void> => {
      for (const type of ["mousePressed", "mouseReleased"] as const) {
        await session.send("Input.dispatchMouseEvent", {
          type,
          x,
          y,
          button: "right",
          clickCount: 1
        });
      }
    }
  };
}

/** Drags one thing onto the middle of another, as a person would: a finger presses a moment first. */
export async function dragTo(
  page: Page,
  from: Locator,
  to: Locator,
  {
    byFinger = false,
    nearlyThere
  }: {
    readonly byFinger?: boolean;
    readonly nearlyThere?: () => Promise<void>;
  } = {}
): Promise<void> {
  await from.scrollIntoViewIfNeeded();
  const [a, z] = [await from.boundingBox(), await to.boundingBox()];
  assert.ok(a && z);
  const at = (part: number): { x: number; y: number } => {
    const [x, y] = [a.x + a.width / 3, a.y + a.height / 3];
    return {
      x: x + (z.x + z.width / 2 - x) * part,
      y: y + (z.y + z.height / 2 - y) * part
    };
  };
  if (!byFinger) {
    await page.mouse.move(at(0).x, at(0).y);
    await page.mouse.down();
    await page.mouse.move(at(0).x + 9, at(0).y + 9, { steps: 3 });
    await page.mouse.move(at(1).x, at(1).y, { steps: 12 });
    await page.mouse.up();
    return;
  }
  const touch = await finger(page);
  await touch.down(at(0));
  await page.waitForTimeout(600);
  for (let n = 1; n <= 12; n++) {
    await touch.move(at(n / 12));
    await page.waitForTimeout(25);
    if (n === 9) {
      await nearlyThere?.();
    }
  }
  await touch.up();
}

export interface At {
  readonly x: number;
  readonly y: number;
}

/**
 * A mouse as a hand moves it, sent as the browser gets it from the glass. Playwright's own mouse makes one
 * more move, and waits for its answer, before it lets a drag go: it never loses a drop a person does.
 */
export async function hand(page: Page) {
  const session = await page.context().newCDPSession(page);
  const send = async (
    type: "mousePressed" | "mouseReleased" | "mouseMoved",
    { x, y }: At,
    held: boolean
  ): Promise<void> => {
    await session.send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: held || type !== "mouseMoved" ? "left" : "none",
      buttons: held ? 1 : 0,
      clickCount: type === "mouseMoved" ? 0 : 1
    });
  };
  const over = async (at: At): Promise<void> => {
    await send("mouseMoved", at, false);
    await page.waitForTimeout(40);
  };
  return {
    /** A press and a release in one place, or a grab that moved too little to be a drag. */
    async click(at: At, slid = 0): Promise<void> {
      await over(at);
      await send("mousePressed", at, true);
      const end = { x: at.x + slid, y: at.y };
      if (slid > 0) {
        await send("mouseMoved", end, true);
      }
      await send("mouseReleased", end, false);
    },
    /** Pressed, moved there in steps as a hand does, and let go at once. */
    async drag(from: At, to: At, steps = 14): Promise<void> {
      await over(from);
      await send("mousePressed", from, true);
      for (let n = 1; n <= steps; n++) {
        const part = (n / steps) ** 2 * (3 - (2 * n) / steps);
        await send(
          "mouseMoved",
          {
            x: from.x + (to.x - from.x) * part,
            y: from.y + (to.y - from.y) * part
          },
          true
        );
        await page.waitForTimeout(16);
      }
      await send("mouseReleased", to, false);
    }
  };
}
