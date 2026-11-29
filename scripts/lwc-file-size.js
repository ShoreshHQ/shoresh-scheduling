#!/usr/bin/env node
/**
 * No component JavaScript file near Salesforce's size limit. Salesforce refuses any one
 * JavaScript file of a Lightning web component over 128 KB (131,072 bytes), shared modules
 * included, and only the org checks it: Jest and the linters never see it, so a file that grows
 * past it fails the next deploy (or the package version) with no warning before. This fails at
 * 120,000 bytes, leaving room to split the file (quality review 2026-11-29: Camp Setup's file was
 * 129,995 bytes). Tests (`__tests__`, which .forceignore keeps out of the org) don't count.
 *
 * Usage: node scripts/lwc-file-size.js   (exit 1, naming each file and its size, if any is over)
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = "force-app";
const LIMIT = 120000;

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

/** [{ file, bytes }] for every component .js file over the limit. */
function check(root = ROOT, limit = LIMIT) {
  return walk(path.join(root, SOURCE))
    .map((full) => path.relative(root, full).split(path.sep).join("/"))
    .filter((file) => file.endsWith(".js") && file.split("/").includes("lwc"))
    .map((file) => ({ file, bytes: fs.statSync(path.join(root, file)).size }))
    .filter(({ bytes }) => bytes > limit);
}

function main() {
  const over = check();
  if (over.length) {
    console.error(
      `Component file size check failed: Salesforce refuses a component JavaScript file over 131,072 bytes, and this check stops at ${LIMIT.toLocaleString("en-US")}.`
    );
    for (const { file, bytes } of over) {
      console.error(
        `  ${file} is ${bytes.toLocaleString("en-US")} bytes. Move part of it into a module of its own.`
      );
    }
    return 1;
  }
  console.log(
    `Component file size check passed: every component JavaScript file is ${LIMIT.toLocaleString("en-US")} bytes or less.`
  );
  return 0;
}

module.exports = { check, LIMIT };

if (require.main === module) {
  process.exitCode = main();
}
