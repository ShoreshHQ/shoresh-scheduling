#!/usr/bin/env node
/**
 * No component found or styled by its `c-` tag. In an org without a namespace our components are
 * drawn as `<c-week-editor>`, but once the package is installed with its `HereComesThe` namespace
 * Salesforce draws them under the namespace (`<herecomesthe-week-editor>`; Salesforce's "Use
 * Components From a Managed Package"). A component that finds a child with
 * `querySelector("c-week-editor")`, `closest`, `matches`, a tagName comparison or a `c-` name in
 * any selector it builds finds nothing in a camp's org, and a stylesheet rule naming `c-lock` may
 * not apply there. Find a child by a `data-id` on it (or a ref), and style it by a class.
 *
 * What counts: a `c-name` written whole (not part of another name such as `slds-c-button`, any
 * case, since tagName is upper case):
 * - in LWC JavaScript: any string, template text or regular expression, and any of them that
 *   ends in `c-` (a tag built from text: `"c-" + name`, `` `c-${name}` ``); comments never count;
 * - in any stylesheet under force-app (components' and the page-wide static resources'), outside
 *   comments.
 * Templates (`<c-week-editor>` in a component's .html) are how the platform is told what to draw,
 * and stay as they are. Not scanned: tests (`__tests__`), and the connector's source (connect/),
 * whose pages are built outside Salesforce, where the tag is always `c-`. A selector written
 * into a template's attribute is not read either.
 * The namespaced Jest run (jest/namespaced-transformer.js) draws components under the namespace's
 * tag, so a lookup this misses still fails there.
 *
 * Usage: node scripts/tag-lookups.js   (exit 1, listing each one, if any is found)
 */
const fs = require("node:fs");
const path = require("node:path");
const { parse } = require("@babel/parser");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = "force-app";
const TAG = /(?<![\w-])c-[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?![\w-])/gi;
// A tag built from text: a string or template text that ends in `c-` ("c-" + name, `c-${name}`).
const BUILT = /(?<![\w-])c-$/i;

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  // In name order, so every machine lists them the same way.
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        return entry.name === "__tests__" ? [] : walk(full);
      }
      return [full];
    });
}

/** Each hit as { line, text } in an LWC JavaScript file's strings and template text. */
function scanJs(source) {
  const ast = parse(source, {
    sourceType: "module",
    plugins: ["decorators-legacy", "classProperties"],
    tokens: true
  });
  const hits = [];
  for (const token of ast.tokens) {
    // Babel lists comments among the tokens too (type "CommentLine" / "CommentBlock"); names
    // (identifiers) can't hold a hyphen. Strings and template text have a string value, regular
    // expressions { pattern, flags }.
    const comment =
      typeof token.type === "string" && token.type.startsWith("Comment");
    const name = token.type && token.type.label === "name";
    const text =
      token.value && typeof token.value.pattern === "string"
        ? token.value.pattern
        : token.value;
    if (!comment && !name && typeof text === "string") {
      for (const match of text.match(TAG) || []) {
        hits.push({ line: token.loc.start.line, text: match });
      }
      if (BUILT.test(text)) {
        hits.push({ line: token.loc.start.line, text: text.slice(-2) });
      }
    }
  }
  return hits;
}

/** Each hit as { line, text } in a stylesheet, comments left out (their lines kept). */
function scanCss(source) {
  const bare = source.replace(/\/\*[\s\S]*?\*\//g, (comment) =>
    comment.replace(/[^\n]/g, " ")
  );
  const hits = [];
  bare.split("\n").forEach((text, index) => {
    for (const match of text.match(TAG) || []) {
      hits.push({ line: index + 1, text: match });
    }
  });
  return hits;
}

/** [{ file, line, text }] for every `c-` tag lookup or selector under force-app. */
function check(root = ROOT) {
  return walk(path.join(root, SOURCE))
    .map((full) => path.relative(root, full).split(path.sep).join("/"))
    .flatMap((file) => {
      const inLwc = file.split("/").includes("lwc");
      const source = () => fs.readFileSync(path.join(root, file), "utf8");
      if (inLwc && file.endsWith(".js")) {
        return scanJs(source()).map((hit) => ({ file, ...hit }));
      }
      if (file.endsWith(".css")) {
        return scanCss(source()).map((hit) => ({ file, ...hit }));
      }
      return [];
    });
}

function main() {
  const hits = check();
  if (hits.length) {
    console.error(
      "Tag lookup check failed: once installed, the package draws our components as <herecomesthe-name>, not <c-name>, so these find or style nothing in a camp's org. Find a child by a data-id on it (or a ref), and style it by a class."
    );
    for (const { file, line, text } of hits) {
      console.error(`  ${file}:${line}  ${text}`);
    }
    return 1;
  }
  console.log(
    "Tag lookup check passed: no component JavaScript or stylesheet finds or styles a component by its c- tag."
  );
  return 0;
}

module.exports = { check, scanJs, scanCss };

if (require.main === module) {
  process.exitCode = main();
}
