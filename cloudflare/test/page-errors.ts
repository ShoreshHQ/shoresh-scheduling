/** c/errors as the page is built (app/build.ts, `script`), run here for the tests to ask. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { script } from "../app/build.ts";

type Said = (what: unknown, error?: unknown, options?: object) => unknown;

/** The build puts its imitation of shadow roots first, which only a browser can run. */
function afterImitation({ whole, from }: Awaited<ReturnType<typeof script>>) {
  const first = readFileSync(String(from.at(-1)), "utf8")
    .replace(/process\.env\.NODE_ENV/g, '"production"')
    .replace(/^export .*$/gm, "");
  const imitation = `(()=>{${first}})();\n`;
  assert.ok(whole.startsWith(imitation));
  return whole.slice(imitation.length);
}

async function built(): Promise<Record<string, Said>> {
  // In the repo: the LWC compiler looks upward from it for its settings.
  const folder = mkdtempSync(path.join(import.meta.dirname, "zz-bundled-"));
  try {
    const entry = path.join(folder, "entry.js");
    writeFileSync(
      entry,
      'import * as errors from "c/errors"; globalThis.errors = errors;'
    );
    const page: { errors?: Record<string, Said> } = {};
    runInNewContext(afterImitation(await script(entry)), page);
    assert.ok(page.errors);
    return page.errors;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export const errors = await built();
