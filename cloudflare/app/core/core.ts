/**
 * The Rust core, in a background worker: the one that builds weeks (pieces.ts) and says whether a
 * save leaves what is locked (door/camp.ts). One for both, so it is fetched once. A build that is
 * cancelled stops it: a save waiting for it then isn't kept, and says no answer came.
 */
import { coreInBackground } from "../../page/core-in-background.ts";

export const core = coreInBackground("../engine.wasm", "../core-worker.js");
