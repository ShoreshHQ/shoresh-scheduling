/**
 * Jest transformer for the namespaced run (jest.namespaced.config.js). Once the package is
 * installed with its namespace, Salesforce draws our components as `<herecomesthe-week-editor>`,
 * not `<c-week-editor>` (the `c` a template writes stands for the package's own namespace), so a
 * component that finds a child by its `c-` tag finds nothing in a camp's org. This run draws them
 * the same way:
 *
 * - a template (.html, a test-only page's too) makes each of our components under the
 *   namespace's tag;
 * - a test, or a test helper (jest/), finds and makes them by that tag too (its `c-` names are
 *   rewritten), since a test may know how the package is drawn;
 * - a component's own JavaScript and CSS are left exactly as written.
 *
 * So `this.template.querySelector("c-week-editor")` in a component finds nothing here and its
 * tests fail, as it would in a camp's org; `[data-id="week-editor"]` or a ref still works.
 * Everything else is the usual LWC transformer.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const lwcTransformer = require("@lwc/jest-transformer");

// The tag prefix the package's components have once installed: the namespace, as a tag says it.
const TAG_PREFIX = "herecomesthe-";
const ROOT = path.resolve(__dirname, "..");
const COMPONENT_FOLDERS = [
  path.join(ROOT, "force-app/main/default/lwc"),
  path.join(ROOT, "jest/fixtures/lwc")
];

/** weekEditor -> week-editor: how LWC names a component's tag. */
function kebab(name) {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

// Our components' tag names without the namespace ("week-editor"), longest first.
const NAMES = COMPONENT_FOLDERS.flatMap((folder) =>
  fs.existsSync(folder)
    ? fs
        .readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("__"))
        .map((entry) => kebab(entry.name))
    : []
).sort((a, b) => b.length - a.length);
const OWN_SOURCE = fs.readFileSync(__filename, "utf8");
const ALTERNATIVES = NAMES.map((name) => name.replace(/-/g, "\\-")).join("|");

// In a template's compiled code: a component made by its tag, `api_custom_element("c-lock", ...`.
const COMPILED_TAG = new RegExp(`"c-(${ALTERNATIVES})"`, "g");
// In a test: any of our tags, whole (`c-lock`, `<c-lock>`, `c-lock[data-id=...]`), never part of
// another word (`slds-c-button`, `c-locker`).
// tagName says it in upper case (`C-ROOTS-HAND`), and is rewritten in the same case.
const TEST_TAG = new RegExp(`(?<![\\w-])c-(${ALTERNATIVES})(?![\\w-])`, "gi");

/** A test file, or a helper only tests load (jest/...), rather than shipped component code. */
function isTestSide(filePath) {
  const file = filePath.split(path.sep).join("/");
  return file.includes("/__tests__/") || file.startsWith(`${ROOT}/jest/`);
}

function process(src, filePath, options) {
  // A test-only page's template (jest/fixtures) is drawn as any template is, below.
  if (isTestSide(filePath) && !filePath.endsWith(".html")) {
    return lwcTransformer.process(
      src.replace(TEST_TAG, (tag, name) =>
        tag === tag.toUpperCase()
          ? `${TAG_PREFIX}${name}`.toUpperCase()
          : `${TAG_PREFIX}${name}`
      ),
      filePath,
      options
    );
  }
  const result = lwcTransformer.process(src, filePath, options);
  if (!filePath.endsWith(".html")) {
    return result;
  }
  const code = typeof result === "string" ? result : result.code;
  const drawn = code.replace(COMPILED_TAG, `"${TAG_PREFIX}$1"`);
  return typeof result === "string" ? drawn : { ...result, code: drawn };
}

function getCacheKey(sourceText, sourcePath, transformOptions) {
  return (
    crypto
      .createHash("md5")
      .update(
        lwcTransformer.getCacheKey(sourceText, sourcePath, transformOptions)
      )
      // This file's own text too: Jest keeps transformed files until their key changes.
      .update(OWN_SOURCE)
      .update(NAMES.join(","))
      .digest("hex")
  );
}

module.exports = { process, getCacheKey };
module.exports.TAG_PREFIX = TAG_PREFIX;
