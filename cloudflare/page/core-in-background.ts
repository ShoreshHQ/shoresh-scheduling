/** The core as the open week wants it (screens/week/open-week.ts), in a background worker. */
import type { CoreAtWork } from "../../screens/week/open-week.ts";
import type { Heard } from "./live-core.ts";
import type { FromCore, ToCore } from "./messages.ts";

interface Asked {
  readonly heard: Heard | undefined;
  readonly resolve: (reply: string) => void;
  readonly reject: (error: Error) => void;
}

/** `wasm` and `script` are addresses. Neither is fetched before the first question. */
export function coreInBackground(wasm: string, script: string): CoreAtWork {
  let compiled: Promise<WebAssembly.Module> | undefined;
  let worker: Worker | undefined;
  let count = 0;
  let stops = 0;
  const waiting = new Map<number, Asked>();

  const send = (to: Worker, message: ToCore): void => {
    to.postMessage(message);
  };

  const stop = (): void => {
    stops += 1;
    worker?.terminate();
    worker = undefined;
    const dropped = [...waiting.values()];
    waiting.clear();
    dropped.forEach(({ reject }) => {
      reject(new Error("the core was stopped"));
    });
  };

  const start = (module: WebAssembly.Module): Worker => {
    const started = new Worker(script);
    started.addEventListener("message", ({ data }: MessageEvent<FromCore>) => {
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
    // Its script didn't load, or broke: whatever was asked would never be answered.
    started.addEventListener("error", stop);
    send(started, { module });
    return started;
  };

  return {
    ask: async (request, heard) => {
      const before = stops;
      compiled ??= WebAssembly.compileStreaming(fetch(wasm));
      let module: WebAssembly.Module;
      try {
        module = await compiled;
      } catch (error) {
        // Fetched again at the next question.
        compiled = undefined;
        throw error;
      }
      if (stops !== before) {
        throw new Error("the core was stopped");
      }
      return new Promise((resolve, reject) => {
        const to = (worker ??= start(module));
        const id = ++count;
        waiting.set(id, { heard, resolve, reject });
        send(to, { ask: id, request });
      });
    },
    stop
  };
}
