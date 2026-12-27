/**
 * Two pieces the repo's small rule checkers share: the file walk and the line number.
 * Each checker keeps its own rule and its own message.
 */
const fs = require("node:fs");
const path = require("node:path");

/**
 * Every file under `dir` (none if it is missing), in name order so every machine lists them the
 * same way. A folder named in `skip` is left out whole, wherever it sits.
 */
function walk(dir, { skip = [] } = {}) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (!entry.isDirectory()) return [full];
      return skip.includes(entry.name) ? [] : walk(full, { skip });
    });
}

/** The 1-based line of the character at index `at` in `code`. */
function lineAt(code, at) {
  return code.slice(0, at).split("\n").length;
}

module.exports = { walk, lineAt };
