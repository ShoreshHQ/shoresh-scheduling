/**
 * A small build laid out as `npm run app:online` lays one out (pages, one folder of files named for the
 * build, the rules), made for the tests of the update that keeps the build before it. Its name is the hash of
 * its files, so it is a real build as far as the checks can tell.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nameOf } from "../app/build.ts";
import { BUILD_ID } from "../app/page/assets.ts";
import { headersFor } from "../build/trial.ts";

export const CAMPS = ["small", "blank"];
const MARKER = '<meta name="preview-of" content="open-preview" />';

/** The camps and files of a full one, which is what skills/put-trial-online/check-live.sh looks at. */
export const FULL = {
  camps: ["small", "medium", "blank"],
  files: [
    "opening.js",
    "core-worker.js",
    "file-worker.js",
    "sheetjs.js",
    "camps/blank.json",
    "files/inter-latin-400-normal.woff2"
  ]
};

/**
 * Makes `into` a build whose files say `label`; `extra` more tiny files and a file of `big` bytes make it a bigger one, `camps` are its
 * pages, `more` further files (each says its own name).
 */
export function makeBuild(
  into: string,
  label: string,
  { extra = 0, big = 0, camps = CAMPS, more = [] as readonly string[] } = {}
): string {
  const files = new Map<string, string | Uint8Array>([
    ["app.js", `import "../v/${BUILD_ID}/engine.js"; // ${label}`],
    ["engine.js", `export const label = "${label}";`],
    ["app.css", `body { content: "${label}"; }`],
    ["engine.wasm", new TextEncoder().encode(`wasm ${label}`)],
    ["camps/small.json", JSON.stringify({ build: BUILD_ID, label })],
    ["licences.txt", `licences ${label}`]
  ]);
  if (big > 0) {
    files.set("big.bin", new Uint8Array(big));
  }
  for (const file of more) {
    files.set(file, `${file} ${label}`);
  }
  for (let n = 0; n < extra; n++) {
    files.set(`more/${String(n)}.bin`, new Uint8Array([n % 256]));
  }
  const id = nameOf(files);
  rmSync(into, { recursive: true, force: true });
  const put = (file: string, content: string | Uint8Array): void => {
    mkdirSync(path.dirname(path.join(into, file)), { recursive: true });
    writeFileSync(path.join(into, file), content);
  };
  for (const [file, content] of files) {
    put(
      `v/${id}/${file}`,
      typeof content === "string" && /\.(?:js|css|html|txt|json)$/.test(file)
        ? content.replaceAll(BUILD_ID, id)
        : content
    );
  }
  put(
    "index.html",
    `<html><head>${MARKER}<script src="v/${id}/app.js"></script></head><body>${label}</body></html>`
  );
  for (const camp of camps) {
    put(
      `${camp}/index.html`,
      `<html><head><script src="../v/${id}/app.js"></script></head><body>${camp} ${label}</body></html>`
    );
  }
  put("_headers", headersFor("", camps, id));
  return id;
}
