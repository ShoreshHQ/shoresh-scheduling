/**
 * A node:test reporter for scripts/run-tests.mjs: how many tests ran (not groups, not skipped or
 * todo, nor each file's own entry), passed and failed, as one line "ran N, passed N, failed N". A
 * name pattern that matched nothing ran nothing, whatever the spec reporter's own totals say; a
 * file that failed to load counts as one failed test.
 */

import path from "node:path";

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
    ran += 1;
    if (event.type === "test:fail") failed += 1;
  }
  yield `ran ${ran}, passed ${ran - failed}, failed ${failed}\n`;
}
