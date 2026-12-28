/**
 * Dragging by touch. The screens listen for the browser's drag events, which a finger gives late, or
 * not at all, depending on the browser. Here a finger held still on something draggable picks it up,
 * and from then on makes the events a mouse makes: dragstart, dragenter, dragover, dragleave, drop,
 * dragend. A finger that moves at once scrolls, and one lifted without having moved taps, however long
 * it was held, as ever. No screen knows the difference.
 */

/** Held this long without moving picks it up: sooner than any browser's own long press. */
const HOLD = 280;
/** Moving further than this first is a scroll (or a tap that slid). */
const WOBBLE = 8;
/** Within this of an edge, what is under the finger scrolls. */
const EDGE = 56;
const FASTEST = 14;

interface At {
  readonly clientX: number;
  readonly clientY: number;
}

interface Drag {
  readonly source: HTMLElement;
  /** What the finger touched (the source, or something in it): the browser's later events go there. */
  readonly touched: Element;
  readonly carried: DataTransfer;
  readonly shown: HTMLElement;
  readonly offset: { readonly x: number; readonly y: number };
  at: At;
  over: Element | null;
  /** The last dragover was taken (preventDefault): letting go here drops. */
  taken: boolean;
  /** The screen has been told (dragstart). Picked up and put down where it was is a slow tap. */
  moved: boolean;
}

/** The innermost thing at a point: each component's own root is asked in turn. */
function innermost(
  document: Document,
  { clientX, clientY }: At
): Element | null {
  let found = document.elementFromPoint(clientX, clientY);
  for (;;) {
    const inside = found?.shadowRoot?.elementFromPoint(clientX, clientY);
    if (!inside || inside === found) {
      return found;
    }
    found = inside;
  }
}

/** How far to scroll, this near an edge (none away from both). */
function pull(at: number, start: number, end: number): number {
  const past = Math.min(0, at - start - EDGE) + Math.max(0, at - end + EDGE);
  return (Math.max(-EDGE, Math.min(EDGE, past)) / EDGE) * FASTEST;
}

/** Near the edge of what scrolls under the finger, that scrolls, or else the page. Whether any did. */
function scrollUnder(under: Element | null, at: At): boolean {
  const page = document.scrollingElement;
  let one = under;
  while (one) {
    const looks = getComputedStyle(one);
    const box =
      one === page
        ? {
            left: 0,
            top: 0,
            right: window.innerWidth,
            bottom: window.innerHeight
          }
        : one.getBoundingClientRect();
    const scrolls = (overflow: string): boolean =>
      one === page || overflow === "auto" || overflow === "scroll";
    const { scrollLeft, scrollTop } = one;
    one.scrollBy({
      left: scrolls(looks.overflowX)
        ? pull(
            at.clientX,
            Math.max(0, box.left),
            Math.min(window.innerWidth, box.right)
          )
        : 0,
      top: scrolls(looks.overflowY)
        ? pull(
            at.clientY,
            Math.max(0, box.top),
            Math.min(window.innerHeight, box.bottom)
          )
        : 0,
      behavior: "instant"
    });
    if (one.scrollLeft !== scrollLeft || one.scrollTop !== scrollTop) {
      return true;
    }
    const root = one.getRootNode();
    one =
      one.assignedSlot ??
      one.parentElement ??
      (root instanceof ShadowRoot ? root.host : null);
  }
  return false;
}

/** What moves under the finger: a copy in the look it has now. */
function copyOf(source: HTMLElement): HTMLElement {
  const looks = getComputedStyle(source);
  const box = source.getBoundingClientRect();
  const copy = source.ownerDocument.createElement("div");
  copy.className = "dragged";
  copy.setAttribute("aria-hidden", "true");
  copy.textContent = source.innerText.trim().split("\n")[0] ?? "";
  for (const name of [
    "background-color",
    "border",
    "border-radius",
    "color",
    "font"
  ]) {
    copy.style.setProperty(name, looks.getPropertyValue(name));
  }
  copy.style.width = `${String(box.width)}px`;
  copy.style.height = `${String(Math.min(box.height, 72))}px`;
  return copy;
}

export function dragByTouch(document: Document): void {
  let holding: ReturnType<typeof setTimeout> | undefined;
  let drag: Drag | undefined;
  let scrolling = 0;

  const send = (
    kind: string,
    to: Element,
    one: Drag,
    related?: Element | null
  ) => {
    const { clientX, clientY } = one.at;
    const event = new DragEvent(kind, {
      bubbles: true,
      composed: true,
      cancelable: kind !== "dragleave" && kind !== "dragend",
      dataTransfer: one.carried,
      clientX,
      clientY,
      relatedTarget: related ?? null
    });
    to.dispatchEvent(event);
    return event.defaultPrevented;
  };

  const place = (one: Drag): void => {
    one.shown.style.translate = `${String(one.at.clientX - one.offset.x)}px ${String(one.at.clientY - one.offset.y)}px`;
  };

  /** What the finger is over now hears so; what it left does too. */
  const look = (one: Drag): void => {
    const now = innermost(document, one.at);
    const before = one.over;
    if (now !== before) {
      one.over = now;
      if (now) {
        send("dragenter", now, one, before);
      }
      if (before?.isConnected) {
        send("dragleave", before, one, now);
      }
    }
    one.taken = now !== null && send("dragover", now, one);
  };

  const end = (drop: boolean): void => {
    clearTimeout(holding);
    const one = drag;
    if (!one) {
      return;
    }
    drag = undefined;
    cancelAnimationFrame(scrolling);
    one.shown.remove();
    if (!one.moved) {
      return;
    }
    if (one.over) {
      send(drop && one.taken ? "drop" : "dragleave", one.over, one);
    }
    // What listens on the dragged element itself hears it, as with a mouse. A cell drawn away from under
    // the finger can't pass the end up the page, so what is under the finger now does that.
    send("dragend", one.source, one);
    if (!one.source.isConnected) {
      const under = [one.over, innermost(document, one.at)].find(
        (it) => it?.isConnected
      );
      if (under) {
        send("dragend", under, one);
      }
    }
  };

  const scroll = (): void => {
    if (!drag) {
      return;
    }
    // The browser sends a finger's later events to the element it began on, and sends none once that
    // element has left the page (the week drawn again): the drag ends with its cell, or with what
    // was touched in it, finger still down.
    if (!drag.source.isConnected || !drag.touched.isConnected) {
      end(false);
      return;
    }
    if (scrollUnder(drag.over, drag.at)) {
      look(drag);
    }
    scrolling = requestAnimationFrame(scroll);
  };

  const pickUp = (source: HTMLElement, touched: Element, at: At): void => {
    const box = source.getBoundingClientRect();
    const one: Drag = {
      source,
      touched,
      carried: new DataTransfer(),
      shown: copyOf(source),
      offset: { x: at.clientX - box.left, y: at.clientY - box.top },
      at,
      over: null,
      taken: false,
      moved: false
    };
    drag = one;
    document.body.append(one.shown);
    place(one);
    scrolling = requestAnimationFrame(scroll);
  };

  /**
   * It moves: only now does the screen hear of a drag, so one put down where it was is a tap and
   * nothing else. False when a screen refuses the drag, as one may with a mouse.
   */
  const start = (one: Drag): boolean => {
    if (send("dragstart", one.source, one)) {
      end(false);
      return false;
    }
    one.moved = true;
    return true;
  };

  document.addEventListener(
    "touchstart",
    (event) => {
      end(false);
      const [touch] = event.touches;
      if (event.touches.length !== 1 || !touch) {
        return;
      }
      const path = event
        .composedPath()
        .filter((one): one is HTMLElement => one instanceof HTMLElement);
      const source = path.find(
        (one) =>
          one.draggable &&
          !(one instanceof HTMLAnchorElement) &&
          !(one instanceof HTMLImageElement)
      );
      // Something that takes the finger for itself (a cell's stretching handle) says so in its style.
      const own = path
        .slice(0, source ? path.indexOf(source) : 0)
        .some((one) => getComputedStyle(one).touchAction === "none");
      const finger = event.target;
      // The innermost thing touched, inside any component: where the browser sends the finger's events.
      const touched = event.composedPath()[0];
      if (!source || own || !finger || !(touched instanceof Element)) {
        return;
      }
      const first = { clientX: touch.clientX, clientY: touch.clientY };
      holding = setTimeout(() => {
        pickUp(source, touched, first);
      }, HOLD);
      // On what was touched, and only while it is: elsewhere the browser scrolls without asking us.
      // Taken off one by one: a Lightning element's addEventListener takes no options, so a signal
      // would leave them there, each answering every later finger for its own old tile.
      const listening: (readonly [string, (event: Event) => void])[] = [];
      const listen = (
        kind: string,
        heard: (event: TouchEvent) => void
      ): void => {
        const listener = (event: Event): void => {
          heard(event as TouchEvent);
        };
        listening.push([kind, listener]);
        finger.addEventListener(kind, listener);
      };
      const stop = (): void => {
        for (const [kind, listener] of listening.splice(0)) {
          finger.removeEventListener(kind, listener);
        }
      };
      const isAway = ({ clientX, clientY }: At): boolean =>
        Math.hypot(clientX - first.clientX, clientY - first.clientY) > WOBBLE;
      listen("touchmove", (moved) => {
        const [now] = moved.touches;
        if (!now || moved.touches.length > 1) {
          end(false);
          stop();
        } else if (drag) {
          moved.preventDefault();
          if (!drag.moved && isAway(now) && !start(drag)) {
            return;
          }
          drag.at = { clientX: now.clientX, clientY: now.clientY };
          place(drag);
          if (drag.moved) {
            look(drag);
          }
        } else if (isAway(now)) {
          clearTimeout(holding);
          stop();
        }
      });
      listen("touchend", (ended) => {
        const tapped = drag?.moved === false;
        if (drag) {
          // No click of the browser's own follows a drag, or a long hold.
          ended.preventDefault();
        }
        end(!tapped);
        stop();
        if (tapped) {
          // What was touched, not `finger`: seen from the page that is the whole app, and a click on it
          // reaches no tile and no cell. One press (detail), as the browser says of a quick tap.
          touched.dispatchEvent(
            new MouseEvent("click", {
              bubbles: true,
              composed: true,
              cancelable: true,
              detail: 1,
              ...first
            })
          );
        }
      });
      listen("touchcancel", () => {
        end(false);
        stop();
      });
    },
    { capture: true, passive: true }
  );

  // While a finger drags, the browser's own long press (its menu, its drag, its selection) waits.
  for (const kind of ["contextmenu", "dragstart", "selectstart"]) {
    window.addEventListener(
      kind,
      (event) => {
        if (drag && event.isTrusted) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      },
      { capture: true }
    );
  }
  window.addEventListener(
    "keydown",
    (event) => {
      if (drag && event.key === "Escape") {
        end(false);
      }
    },
    { capture: true }
  );
}
