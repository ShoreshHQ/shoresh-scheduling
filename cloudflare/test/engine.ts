/** The same core the Worker runs, here in Node: what a browser asks it before and after a save. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import {
  generateRequest,
  saveOf,
  whyOfBuilt,
  type BuiltWeek
} from "../../screens/records/generate.ts";
import type {
  BuiltWeekSave,
  Notes,
  OpenedWeek
} from "../../screens/records/records.ts";
import { Core, startEngine } from "../src/core/core.ts";

const WASM = path.resolve(
  import.meta.dirname,
  "../../core/target/wasm32-unknown-unknown/release/engine.wasm"
);
// At once, not at the first ask: a door answers "Disconnected or Canceled" for a core it can't load.
(
  createRequire(import.meta.url)(
    "../../skills/helper-brief/engine-here.js"
  ) as (file: string) => void
)(WASM);
export const wasm = (): WebAssembly.Module =>
  new WebAssembly.Module(readFileSync(WASM));
const core = new Core(() => startEngine(wasm()));

/** The core's reply, whole. */
export function replyTo(ask: string): string {
  return new TextDecoder().decode(core.ask(new TextEncoder().encode(ask)).json);
}

/** The core's answer; throws when it refuses. */
export function answerTo(ask: string): unknown {
  const reply = JSON.parse(replyTo(ask)) as { answer?: unknown };
  if (reply.answer === undefined) {
    throw new Error(`the core refused: ${JSON.stringify(reply)}`);
  }
  return reply.answer;
}

/** What a browser does: builds the week it opened, asks why, and makes the save of it. */
export function generated(opened: OpenedWeek, option: number): BuiltWeekSave {
  const built = answerTo(generateRequest(opened, option)) as BuiltWeek;
  const { notes } = answerTo(whyOfBuilt(opened, option, built)) as {
    notes: Notes | null;
  };
  return saveOf(opened, option, built, notes);
}
