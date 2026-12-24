/**
 * The core in a browser: the copy built with `live` (core/engine/src/wasm.rs), which says how a
 * Generate is going as it goes. It holds up whatever runs it until it has answered, so the page runs
 * it in a background worker (core-worker.ts).
 */
import { Core, startEngine, type Engine } from "../src/core.ts";

/** Told how far a Generate is, 0 to 1, and what it is doing now, as JSON, when that is due. */
export type Heard = (part: number, now: string | null) => void;

/** How often the bar moves, and how often its line changes, so it can be read (today's 300 ms). */
const PART_MS = 50;
const LINE_MS = 300;

export interface LiveCore {
  /** The core's reply, whole; it throws when a fresh core can't answer either. */
  readonly ask: (request: string, heard?: Heard) => string;
}

export function liveCore(
  module: WebAssembly.Module,
  clock: () => number = () => performance.now()
): LiveCore {
  let heard: Heard | undefined;
  let part = 0;
  let toldPart = -Infinity;
  let toldLine = -Infinity;
  let engine: Engine | undefined;
  const screen = {
    at: (now: number): number => {
      part = now;
      const time = clock();
      if (heard === undefined || time - toldPart < PART_MS) {
        return 0;
      }
      toldPart = time;
      if (time - toldLine >= LINE_MS) {
        toldLine = time;
        return 1;
      }
      heard(part, null);
      return 0;
    },
    now: (place: number, length: number): void => {
      if (engine !== undefined) {
        const text = new Uint8Array(engine.memory.buffer, place, length);
        heard?.(part, new TextDecoder().decode(text));
      }
    }
  };
  const core = new Core(() => (engine = startEngine(module, { screen })));
  return {
    ask: (request, listener) => {
      heard = listener;
      toldPart = toldLine = -Infinity;
      try {
        const { json } = core.ask(new TextEncoder().encode(request));
        return new TextDecoder().decode(json);
      } finally {
        heard = undefined;
      }
    }
  };
}
