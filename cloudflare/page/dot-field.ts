/**
 * The living dot field behind a page's centre (wiki decision 49; ADR 0015, choice 13), drawn here
 * in the page as it is in Salesforce: a faint sage dot field, whose dots near a mouse warm toward
 * forest and settle. The arithmetic and the colours' names are today's own file
 * (force-app, dotField/field.js); its styles are today's (dotField.css, read when the page is
 * built). Only the part that listens to the browser is written again, as a Lightning web component
 * can't run on a page of its own.
 *
 * Decoration only: the canvas is hidden from screen readers, takes no clicks and no focus, and no
 * dot is drawn under words or a control. It is drawn once and still for touch and for reduced motion,
 * and draws frames only while a mouse has warmed a dot, so it never competes with a Generate.
 */
import {
  DOT,
  FADE_STEPS,
  GLOW_FALLBACK,
  REACH,
  REST_FALLBACK,
  dotColour,
  layoutDots,
  rgb,
  settle,
  warm,
  type Dots,
  type Rect
} from "../../force-app/main/default/lwc/dotField/field.js";
import { make } from "./dom.ts";

const REST_TOKEN = "--scheduler-color-primary-500";
const GLOW_TOKEN = "--scheduler-color-highlight";
const MAX_DPR = 2;
const SIX_FRAMES = 0.1;

/** Puts the field behind what is already inside `host` (which dotField.css makes a field). */
export function dotField(host: HTMLElement): void {
  host.classList.add("field");
  const canvas = make("canvas", {
    class: "dots",
    attributes: { "aria-hidden": "true" }
  });
  host.prepend(canvas);
  const context = canvas.getContext("2d");
  if (context === null) {
    return;
  }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  // A mouse or trackpad: something that can hover. Touch screens get the still field.
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const live = (): boolean => !reduced.matches && fine.matches;

  const look = getComputedStyle(host);
  const rest = rgb(look.getPropertyValue(REST_TOKEN)) ?? REST_FALLBACK;
  const glow = rgb(look.getPropertyValue(GLOW_TOKEN)) ?? GLOW_FALLBACK;

  let dots: Dots = layoutDots(0, 0);
  let heat = new Float32Array(0);
  let width = 0;
  let height = 0;
  let stale = true;
  let frame = 0;
  let last = 0;
  let pointer: [number, number] | null = null;
  let around = "";
  let queued = 0;

  /** Where words and controls are, in the field's own coordinates: no dot is drawn there. */
  function clearOf(box: DOMRect): Rect[] {
    const found: Rect[] = [];
    const add = (r: DOMRect): void => {
      if (r.width > 0 && r.height > 0) {
        found.push({
          left: r.left - box.left,
          top: r.top - box.top,
          right: r.right - box.left,
          bottom: r.bottom - box.top
        });
      }
    };
    const range = document.createRange();
    const visit = (node: Node): void => {
      if (node instanceof Text) {
        if (node.textContent.trim() !== "") {
          range.selectNodeContents(node);
          add(range.getBoundingClientRect());
        }
      } else if (node instanceof Element && node !== canvas) {
        if (/^(svg|img|input|select|textarea|a|button)$/i.test(node.tagName)) {
          add(node.getBoundingClientRect());
        } else {
          node.childNodes.forEach(visit);
        }
      }
    };
    host.childNodes.forEach(visit);
    return found;
  }

  function layout(): void {
    const box = canvas.getBoundingClientRect();
    const [w, h] = [Math.round(box.width), Math.round(box.height)];
    // Where the words and controls are, as they are now: they change when a button is replaced.
    const clear = clearOf(box);
    const where = JSON.stringify(
      clear.map((r) => [r.left, r.top, r.right, r.bottom].map(Math.round))
    );
    if (!stale && w === width && h === height && where === around) {
      return;
    }
    stale = false;
    around = where;
    const dpr = Math.min(window.devicePixelRatio, MAX_DPR);
    if (w !== width || h !== height) {
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
    }
    context?.setTransform(dpr, 0, 0, dpr, 0, 0);
    [width, height] = [w, h];
    dots = layoutDots(w, h, clear);
    heat = new Float32Array(dots.count);
  }

  function draw(): void {
    if (context === null) {
      return;
    }
    context.clearRect(0, 0, width, height);
    const colour = `${String(rest[0])},${String(rest[1])},${String(rest[2])}`;
    for (let step = 1; step <= FADE_STEPS; step += 1) {
      context.beginPath();
      let any = false;
      for (let k = 0; k < dots.count; k += 1) {
        if (
          (heat[k] ?? 0) <= 0 &&
          Math.ceil((dots.fade[k] ?? 0) * FADE_STEPS) === step
        ) {
          context.moveTo((dots.x[k] ?? 0) + DOT.restRadius, dots.y[k] ?? 0);
          context.arc(
            dots.x[k] ?? 0,
            dots.y[k] ?? 0,
            DOT.restRadius,
            0,
            Math.PI * 2
          );
          any = true;
        }
      }
      if (any) {
        context.fillStyle = `rgba(${colour},${String(DOT.restAlpha * (step / FADE_STEPS))})`;
        context.fill();
      }
    }
    for (let k = 0; k < dots.count; k += 1) {
      const h = heat[k] ?? 0;
      if (h > 0) {
        const [r = 0, g = 0, b = 0] = dotColour(rest, glow, h);
        const alpha = DOT.restAlpha * (dots.fade[k] ?? 0) + DOT.warmAlpha * h;
        context.fillStyle = `rgba(${String(r)},${String(g)},${String(b)},${String(alpha)})`;
        context.beginPath();
        context.arc(
          dots.x[k] ?? 0,
          dots.y[k] ?? 0,
          DOT.restRadius + DOT.warmRadius * h,
          0,
          Math.PI * 2
        );
        context.fill();
      }
    }
  }

  const tick = (time: number): void => {
    frame = 0;
    if (!host.isConnected) {
      return;
    }
    layout();
    if (!live()) {
      // Reduced motion was turned on while a dot was warm: all are at rest at once.
      heat.fill(0);
    }
    const seconds = last === 0 ? 0 : Math.min(SIX_FRAMES, (time - last) / 1000);
    last = time;
    let warmNow = settle(heat, seconds);
    if (pointer !== null) {
      warmNow = warm(heat, dots, ...pointer) || warmNow;
    }
    pointer = null;
    draw();
    if (warmNow) {
      frame = requestAnimationFrame(tick);
    } else {
      last = 0;
    }
  };

  /** Once a frame at most, when what is inside the field has changed. */
  const changed = (): void => {
    if (queued === 0 && host.isConnected) {
      queued = requestAnimationFrame(() => {
        queued = 0;
        if (frame === 0 && host.isConnected) {
          const before = around;
          layout();
          if (around !== before) {
            draw();
          }
        }
      });
    }
  };

  /** Reduced motion turned on or off: any warm dot is at rest now, and no frame is waiting. */
  const rethink = (): void => {
    if (frame !== 0) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    last = 0;
    pointer = null;
    heat.fill(0);
    redraw();
  };

  const redraw = (): void => {
    stale = true;
    if (frame === 0 && host.isConnected) {
      layout();
      draw();
    }
  };

  const follow = ({ clientX, clientY, pointerType }: PointerEvent): void => {
    if (!host.isConnected) {
      removeEventListener("pointermove", follow);
      return;
    }
    if (!live() || document.hidden || pointerType !== "mouse") {
      return;
    }
    const box = canvas.getBoundingClientRect();
    const [x, y] = [clientX - box.left, clientY - box.top];
    if (
      x < -REACH ||
      y < -REACH ||
      x > box.width + REACH ||
      y > box.height + REACH
    ) {
      return;
    }
    pointer = [x, y];
    if (frame === 0) {
      frame = requestAnimationFrame(tick);
    }
  };

  addEventListener("pointermove", follow, { passive: true });
  new ResizeObserver(redraw).observe(host);
  reduced.addEventListener("change", rethink);
  new MutationObserver(changed).observe(host, {
    childList: true,
    subtree: true,
    characterData: true
  });
  redraw();
}
