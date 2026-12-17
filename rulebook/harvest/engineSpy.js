/**
 * The harvest's stand-in for c/engine (jest.harvest.config.js): the real engine, with every
 * generateWeek call written down (its input and result) under the test that made it.
 */
import * as real from "../../force-app/main/default/lwc/engine/engine";
import { record } from "./recorder";

export * from "../../force-app/main/default/lwc/engine/engine";

export function generateWeek(input) {
  const before = record.snapshot(input);
  const result = real.generateWeek(input);
  record.call(before, result);
  return result;
}
