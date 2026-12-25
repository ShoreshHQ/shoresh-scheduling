/** The background worker the core runs in, so building a week never holds the page up. */
import { liveCore, type LiveCore } from "./live-core.ts";
import type { FromCore, ToCore } from "./messages.ts";

const say = (message: FromCore): void => {
  self.postMessage(message);
};

let core: LiveCore | undefined;

self.addEventListener("message", ({ data }: MessageEvent<ToCore>) => {
  if ("module" in data) {
    core = liveCore(data.module);
    say({ started: true });
    return;
  }
  try {
    if (core === undefined) {
      throw new Error("asked before the core was given");
    }
    const reply = core.ask(data.request, (part, now) => {
      say({ heard: data.ask, part, now });
    });
    say({ answered: data.ask, reply });
  } catch {
    say({ failed: data.ask });
  }
});
