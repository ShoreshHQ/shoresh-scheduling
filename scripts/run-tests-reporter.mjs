/**
 * A node:test reporter for scripts/run-tests.mjs: how many tests ran (not groups, not skipped or
 * todo, nor each file's own entry), passed and failed, as one line "ran N, passed N, failed N". A
 * name pattern that matched nothing ran nothing, whatever the spec reporter's own totals say; a
 * file that failed to load counts as one failed test.
 */

import { appendFileSync } from "node:fs";
import path from "node:path";

/** Where scripts/plant.mjs reads failed tests: one JSON line each (RUN_TESTS_FAILURES). */
const FAILURES = process.env.RUN_TESTS_FAILURES;

export default async function* report(source) {
  let ran = 0;
  let failed = 0;
  for await (const event of source) {
    if (event.type !== "test:pass" && event.type !== "test:fail") continue;
    const { details, skip, todo, name, nesting, file } = event.data;
    if (details?.type === "suite" || skip || todo) continue;
    // node runs each file as an entry of its own: it passes even when no test in it ran.
    // Its name is its path, from where node runs.
    const fileEntry =
      nesting === 0 && typeof file === "string" && path.resolve(name) === file;
    if (fileEntry && event.type === "test:pass") continue;
    const error = details?.error;
    // A file's entry fails too when a test in it failed: that test is already counted.
    const cause = error?.cause ?? error;
    if (fileEntry && error?.failureType === "subtestsFailed") continue;
    ran += 1;
    if (event.type === "test:fail") {
      failed += 1;
      // A test stopped because a hook before it broke never ran: it says nothing, whatever its name.
      const cancelled = error?.failureType === "cancelledByParent";
      if (FAILURES) {
        const message = String(cause?.message ?? cause ?? "");
        appendFileSync(
          FAILURES,
          `${JSON.stringify({ file, name: cancelled ? "" : name, message: cancelled ? "" : message, loadFailed: fileEntry || cancelled })}\n`
        );
      }
    }
  }
  yield `ran ${ran}, passed ${ran - failed}, failed ${failed}\n`;
}
