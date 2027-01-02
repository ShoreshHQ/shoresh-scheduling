/** The core as the open week wants it (screens/week/open-week.ts), in a background worker. */
import { refused, type Failure } from "../../screens/records/failure.ts";
import { whyNotSent } from "../../screens/records/not-sent.ts";
import { UPDATED } from "../../screens/week/failures.ts";
import {
  CoreNotStarted,
  type CoreAtWork
} from "../../screens/week/open-week.ts";
import type { Heard } from "./live-core.ts";
import type { FromCore, ToCore } from "./messages.ts";

interface Asked {
  readonly heard: Heard | undefined;
  readonly resolve: (reply: string) => void;
  readonly reject: (error: Error) => void;
}

/** It was stopped (Cancel) or broke before it answered. Asked again, a fresh one answers. */
class CoreStopped extends Error {
  constructor() {
    super("the core was stopped");
  }
}

/** A worker, and when it can be asked. */
interface Started {
  readonly worker: Worker;
  readonly ready: Promise<unknown>;
  /** Ends it, and says why to whoever waits for it. */
  readonly end: (why: Error) => void;
}

/**
 * The longest its file, and then its worker, may take to come, and the longest a save waits in all:
 * time for a slow line, but never for ever.
 */
export const WAIT_MS = 60_000;

const noAnswer: Failure = { kind: "noAnswer" };

/** One of Shoresh's own files. `redirect`: a sign-in that ended is seen, not followed. */
async function file(address: string): Promise<Response> {
  const reply = await fetch(address, {
    redirect: "manual",
    signal: AbortSignal.timeout(WAIT_MS)
  }).catch(() => {
    throw new CoreNotStarted(noAnswer);
  });
  // This page's own file, named for its build: gone only once an update has taken that build away.
  if (reply.status === 404) {
    throw new CoreNotStarted(refused("appUpdated", { words: UPDATED }).failure);
  }
  if (!reply.ok) {
    throw new CoreNotStarted(await whyNotSent(reply));
  }
  return reply;
}

async function compile(wasm: string): Promise<WebAssembly.Module> {
  const reply = await file(wasm);
  try {
    return await WebAssembly.compileStreaming(reply);
  } catch {
    // Cut off part way, or too slow.
    throw new CoreNotStarted(noAnswer);
  }
}

/** Why a worker's script didn't load. The browser doesn't say, so it is asked for again. */
async function whyNotLoaded(script: string): Promise<CoreNotStarted> {
  try {
    await file(script);
  } catch (error) {
    if (error instanceof CoreNotStarted) {
      return error;
    }
  }
  return new CoreNotStarted(noAnswer);
}

/** One core, given out in the two ways it is asked, so that nobody has to know which to choose. */
export interface CoreInBackground {
  /** For building a week, which a person may cancel: that stops the core for everyone waiting. */
  readonly forBuilds: CoreAtWork;
  /**
   * For a save. It isn't what was cancelled, and its question changes nothing, so when the core is
   * stopped it is asked once more, of the fresh one. Not answered in `WAIT_MS`, it is refused and the
   * core stopped, so that the next question gets a fresh one.
   */
  readonly forSaves: (request: string) => Promise<string>;
  /**
   * Begins fetching the core's file (and its worker's script) now, asking nothing, so that a person's
   * first build or save finds them on the way. A question waits for whatever is left of the download,
   * inside its own time. Where it doesn't come, nothing is said and it is fetched again at the first
   * question.
   */
  readonly warm: () => void;
}

/** `wasm` and `script` are addresses. Neither is fetched before the first question. */
export function coreInBackground(
  wasm: string,
  script: string
): CoreInBackground {
  let compiled: Promise<WebAssembly.Module> | undefined;
  let warmedScript: Promise<undefined> | undefined;
  let current: Started | undefined;
  let count = 0;
  let stops = 0;
  const waiting = new Map<number, Asked>();

  const send = (to: Worker, message: ToCore): void => {
    to.postMessage(message);
  };

  const stop = (): void => {
    stops += 1;
    const why = new CoreStopped();
    current?.end(why);
    current = undefined;
    const dropped = [...waiting.values()];
    waiting.clear();
    dropped.forEach(({ reject }) => {
      reject(why);
    });
  };

  const start = (module: WebAssembly.Module): Started => {
    const worker = new Worker(script);
    let isReady = false;
    const {
      promise: ready,
      resolve,
      reject
    } = Promise.withResolvers<undefined>();
    const end = (why: Error): void => {
      clearTimeout(late);
      worker.terminate();
      reject(why);
    };
    const notStarted = (why: Error): void => {
      if (current === started) {
        current = undefined;
      }
      end(why);
    };
    const late = setTimeout(() => {
      notStarted(new CoreNotStarted(noAnswer));
    }, WAIT_MS);
    const started = { worker, ready, end };
    worker.addEventListener("message", ({ data }: MessageEvent<FromCore>) => {
      if ("started" in data) {
        clearTimeout(late);
        isReady = true;
        resolve(undefined);
        return;
      }
      if ("heard" in data) {
        waiting.get(data.heard)?.heard?.(data.part, data.now);
        return;
      }
      const id = "answered" in data ? data.answered : data.failed;
      const asked = waiting.get(id);
      waiting.delete(id);
      if ("answered" in data) {
        asked?.resolve(data.reply);
      } else {
        asked?.reject(new Error("the core could not answer"));
      }
    });
    worker.addEventListener("error", () => {
      if (isReady) {
        // It broke: whatever was asked would never be answered.
        stop();
      } else {
        void whyNotLoaded(script).then(notStarted);
      }
    });
    send(worker, { module });
    return started;
  };

  const ask: CoreAtWork["ask"] = async (request, heard) => {
    const before = stops;
    const dropIfStopped = (): void => {
      if (stops !== before) {
        throw new CoreStopped();
      }
    };
    compiled ??= compile(wasm);
    let module: WebAssembly.Module;
    try {
      module = await compiled;
    } catch (error) {
      // Fetched again at the next question.
      compiled = undefined;
      throw error;
    }
    dropIfStopped();
    const { ready, worker } = (current ??= start(module));
    await ready;
    dropIfStopped();
    return new Promise((resolve, reject) => {
      const id = ++count;
      waiting.set(id, { heard, resolve, reject });
      send(worker, { ask: id, request });
    });
  };

  return {
    warm: () => {
      // Its worker's script too: a tab left open across a deploy may find the old folder gone.
      warmedScript ??= file(script).then(
        () => undefined,
        () => undefined
      );
      compiled ??= compile(wasm);
      const warming = compiled;
      warming.catch(() => {
        if (compiled === warming) {
          compiled = undefined;
        }
      });
    },
    forBuilds: { ask, stop },
    forSaves: (request) => {
      let isLate = false;
      return new Promise((resolve, reject) => {
        const late = setTimeout(() => {
          isLate = true;
          reject(new Error("the core didn't answer in time"));
          stop();
        }, WAIT_MS);
        ask(request)
          .catch((error: unknown) => {
            if (error instanceof CoreStopped && !isLate) {
              return ask(request);
            }
            throw error;
          })
          .then(resolve, reject)
          .finally(() => {
            clearTimeout(late);
          });
      });
    }
  };
}
