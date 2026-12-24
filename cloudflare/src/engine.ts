/** The Rust core, one for everything this Worker runs. */
import engine from "../../core/target/wasm32-unknown-unknown/release/engine.wasm";
import { Core, startEngine } from "./core.ts";

export const core = new Core(() => startEngine(engine));
