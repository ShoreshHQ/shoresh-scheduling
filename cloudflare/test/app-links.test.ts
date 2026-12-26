/** A page the app opens can't reach back into the app: every way it opens one says noopener. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { it } from "node:test";

const HERE = path.resolve(import.meta.dirname, "..");
const FOLDERS = [
  "../force-app/main/default/lwc",
  "../screens",
  "app/door",
  "app/lwc",
  "app/page",
  "app/words",
  "page",
  "trial",
  "build"
];
const TAG = /<(?:a|area|form)\b[^>]*>/g;
const OPENS =
  /\bopen\(\s*[^)]*["'`]_blank["'`][^)]*\)|\bwindow\s*\.\s*open\([^)]*\)/g;

/** What in this code opens a window, or a tab, without it. */
const without = (code: string): string[] =>
  [
    ...(code.match(TAG) ?? []).filter((one) => /\btarget\s*=/.test(one)),
    ...(code.match(OPENS) ?? [])
  ].filter((one) => !/noopener|target=["']_self["']/.test(one));

it("says noopener wherever it opens a window", () => {
  const files = FOLDERS.flatMap((folder) =>
    readdirSync(path.join(HERE, folder), {
      recursive: true,
      encoding: "utf8"
    })
      .filter(
        (name) =>
          /\.(?:js|ts|html)$/.test(name) && !/__tests__|^built\//.test(name)
      )
      .map((name) => path.join(HERE, folder, name))
  );
  const found = files.flatMap((file) =>
    without(readFileSync(file, "utf8")).map(
      (one) => `${path.relative(HERE, file)}: ${one}`
    )
  );
  assert.ok(files.length > 200);
  assert.deepEqual(found, []);
});

it("and one that doesn't is caught", () => {
  for (const code of [
    '<a href="x" target="_blank">',
    '<a\n  href={url}\n  target="_blank"\n  rel="noreferrer">',
    "<a href=x target={where}>",
    'window.open(url, "_blank")',
    "window.open(url)"
  ]) {
    assert.equal(without(code).length, 1, code);
  }
  for (const code of [
    '<a href="x" target="_blank" rel="noopener noreferrer">',
    'window.open(url, "_blank", "noopener")',
    '<a href="x">'
  ]) {
    assert.deepEqual(without(code), [], code);
  }
});
