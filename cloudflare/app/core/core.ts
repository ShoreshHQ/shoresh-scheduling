/**
 * The Rust core, in a background worker: the one that builds weeks (pieces.ts) and says whether a
 * save leaves what is locked (door/shared/camp.ts). One for both, so it is fetched once. A build that is
 * cancelled stops it: a save waiting for it then asks the fresh one (`forSaves`).
 */
import { coreInBackground } from "../../page/core-in-background.ts";
import { ASSETS } from "../page/assets.ts";

export const core = coreInBackground(
  `${ASSETS}engine.wasm`,
  `${ASSETS}core-worker.js`
);
