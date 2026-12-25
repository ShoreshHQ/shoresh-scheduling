#!/usr/bin/env node
/**
 * The old name stays out of internal names (rename of 2026-12-05). "Shoresh" is the product's
 * visible name, kept on screens, in Salesforce Setup, in the connector's words and in prose; it
 * is no longer part of any internal name (a class, component, resource, permission set, token,
 * variable, file or folder). This reads every tracked file's text and every tracked path, in any
 * case, and fails on any "shoresh" that is neither:
 *
 * - the visible word in a sentence: "Shoresh" or "Shoresh's", capital S, with no letter, digit,
 *   _, -, /, \, ., $ or @ joined to it on either side (a "." after it only ends a sentence), and
 *   not a whole value by itself ('Shoresh', "Shoresh", >Shoresh< outside Markdown, which is how
 *   the old namespace or app name would be written in code); or
 * - covered by an entry in scripts/old-name-allowlist.json: a path (a glob: * within a folder,
 *   ** across folders), the exact text that may stay there (or anyText: true, for a file kept as
 *   written, such as the decision records), why, and its bucket from the rename inventory (D:
 *   must stay, such as the org alias shoresh-test or the GitHub org; C1: the visible name in a
 *   form the rule above can't tell from an internal name, such as a label or a dialog title;
 *   C2: prose).
 *
 * An entry that covers nothing fails too, so the list only shrinks as spots go away. A pull
 * request may not add an entry unless its description says so (scripts/old-name-allowlist-guard.js,
 * run from the base branch in CI). This file, its test and the list are exempt from the scan, so
 * a change to the rule itself is for review to read, like a workflow change.
 *
 * Usage: node scripts/old-name.js   (exit 1, naming each file, line and text, if any is found)
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const ALLOWLIST = "scripts/old-name-allowlist.json";
const WORD = /shoresh/gi;

/** A path glob as a regular expression: ** crosses folders, * stays within one. */
function globToRegExp(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      out += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (c === "*") {
      out += "[^/]*";
    } else {
      out += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${out}$`);
}

/**
 * Whether the match at `at` in `text` is the visible word in a sentence. `wholeValues`: whether a
 * value that is the word alone ('Shoresh', >Shoresh<) counts against it (everywhere but Markdown).
 */
function visibleWord(text, at, wholeValues = true) {
  if (text.slice(at, at + 7) !== "Shoresh") return false;
  if (wholeValues) {
    const pair = `${text[at - 1] || ""}${text[at + 7] || ""}`;
    if (["''", '""', "``", "><"].includes(pair)) return false;
  }
  // An escape in a string (\n, \t, \r) before it, or (\', \n, \", \t, \r) after it, is
  // the word in a sentence too.
  const escapedBefore = /\\[nrt]$/.test(text.slice(Math.max(0, at - 2), at));
  const before = at > 0 ? text[at - 1] : "";
  // A regular expression's first word (/Shoresh asks first/), not a folder (~/Dev/Shoresh/).
  const startsPattern = before === "/" && text[at + 7] === " ";
  if (!escapedBefore && !startsPattern && /[A-Za-z0-9_\-/\\.$@]/.test(before))
    return false;
  let end = at + 7;
  if (/^(['’]|\\')s(?![A-Za-z0-9])/.test(text.slice(end))) {
    end += text[end] === "\\" ? 3 : 2;
  }
  const after = text[end] || "";
  if (/^\\[nrt"'.]/.test(text.slice(end))) return true;
  if (/[A-Za-z0-9_\-/\\]/.test(after)) return false;
  // A "." that ends a sentence, not one that joins a file name (Shoresh.mcpb).
  if (after === "." && /[A-Za-z0-9_]/.test(text[end + 1] || "")) return false;
  return true;
}

/** The allowlist's entries, each with its path pattern ready. */
function readAllowlist(root = ROOT) {
  const file = path.join(root, ALLOWLIST);
  if (!fs.existsSync(file)) return [];
  return JSON.parse(fs.readFileSync(file, "utf8")).map((entry) => {
    if (!entry.anyText && !(typeof entry.text === "string" && entry.text))
      throw new Error(
        `${ALLOWLIST}: the entry for ${entry.path} needs its text (or anyText: true)`
      );
    return { ...entry, pattern: globToRegExp(entry.path) };
  });
}

/** [{ start, end, entry }] for each place an entry's text sits in this line. */
function covered(line, entries) {
  const spans = [];
  for (const entry of entries) {
    // A whole folder kept as written (decision records are history).
    if (entry.anyText) {
      spans.push({ start: 0, end: line.length, entry });
      continue;
    }
    let from = 0;
    for (;;) {
      const at = line.indexOf(entry.text, from);
      if (at < 0) break;
      spans.push({ start: at, end: at + entry.text.length, entry });
      from = at + 1;
    }
  }
  return spans;
}

/**
 * Every "shoresh" in these files' paths and text that isn't allowed: [{ file, line, text }]
 * (line 0 for the path itself), and the allowlist entries that cover nothing.
 */
function check(files, readText, allowlist) {
  const found = [];
  const used = new Set();
  for (const file of files) {
    const entries = allowlist.filter((e) => e.pattern.test(file));
    const wholeValues = !file.endsWith(".md");
    const scan = (text, lineNumber) => {
      const spans = covered(text, entries);
      for (const m of text.matchAll(WORD)) {
        if (lineNumber > 0 && visibleWord(text, m.index, wholeValues)) continue;
        const span = spans.find(
          (s) => s.start <= m.index && m.index + 7 <= s.end
        );
        if (span) {
          used.add(span.entry);
          continue;
        }
        const start = Math.max(0, m.index - 30);
        found.push({
          file,
          line: lineNumber,
          text: text.slice(start, m.index + 37).trim()
        });
      }
    };
    scan(file, 0);
    const text = readText(file);
    if (text === null) continue;
    text.split("\n").forEach((line, i) => scan(line, i + 1));
  }
  const unused = allowlist.filter((e) => !used.has(e));
  return { found, unused };
}

/** Every tracked file's path; its text, or null for one that isn't text. */
function trackedFiles(root = ROOT) {
  return (
    execFileSync("git", ["ls-files", "-z"], {
      cwd: root,
      encoding: "utf8"
    })
      .split("\0")
      .filter(Boolean)
      // lstat, not existsSync: a link that points nowhere is still a file git keeps.
      .filter((f) =>
        fs.lstatSync(path.join(root, f), { throwIfNoEntry: false })
      )
  );
}

function textOf(root = ROOT) {
  return (file) => {
    const full = path.join(root, file);
    // A link's own text is where it points, as git keeps it; what it points to is its own file.
    if (fs.lstatSync(full).isSymbolicLink()) return fs.readlinkSync(full);
    const buffer = fs.readFileSync(full);
    return buffer.includes(0) ? null : buffer.toString("utf8");
  };
}

function main() {
  const { found, unused } = check(trackedFiles(), textOf(), readAllowlist());
  if (found.length || unused.length) {
    if (found.length) {
      console.error(
        `Old-name check failed: "shoresh" is in ${found.length} internal name(s). The visible word Shoresh may stay; an internal name must not carry it (rename of 2026-12-05).`
      );
      for (const f of found) {
        console.error(
          `  ${f.file}${f.line ? `:${f.line}` : " (path)"}: ${f.text}`
        );
      }
    }
    if (unused.length) {
      console.error(
        `Old-name check failed: ${unused.length} entry(ies) in ${ALLOWLIST} cover nothing now. Take them out.`
      );
      for (const e of unused) console.error(`  ${e.path}: ${e.text}`);
    }
    return 1;
  }
  console.log(
    'Old-name check passed: "shoresh" is only the visible word or on the allowlist.'
  );
  return 0;
}

if (require.main === module) process.exitCode = main();

module.exports = {
  check,
  trackedFiles,
  textOf,
  visibleWord,
  globToRegExp,
  readAllowlist
};
