#!/usr/bin/env node
/**
 * A sentence is held word for word by one test (Greg, 2026-12-31: tests that fail when only a
 * message's wording changes). The test about those words holds it; every other test takes it from
 * the code that owns it, or checks the fact behind it: a kind, a status, the data, what was sent.
 *
 * Read: every JavaScript and TypeScript test and its helpers (__tests__/, test/, jest/, *.test.*)
 * and every Apex test class. A sentence is a string of four words or more (a plain regular
 * expression counts as its text; pieces joined with + count as one string). It is held where an
 * assertion compares it, or anywhere else when the product says it (a table of expected sentences, a
 * stand-in's copy of a refusal). Test names and assertions' own failure messages are not read.
 * A sentence in a helper or constant at the top of a file is held by every test that names it.
 *
 * scripts/held-words-list.json lists the sentences that more tests held when the check came in,
 * with how many. It only shrinks: a new sentence or one more test fails, and so does a number
 * that is no longer true (--shrink lowers it) or a list grown past origin/main's.
 *
 * A part of a sentence counts with the whole when it is itself four words or more, and a last full
 * stop makes no difference.
 *
 * Not found: a part of a sentence shorter than four words ("nothing was changed"), a regular expression with a pattern in it, a sentence compared with
 * its parts built apart (expect(text).toContain(name) then the rest), and Rust's tests.
 *
 * Usage: node scripts/held-words.js            (fails on any offender)
 *        node scripts/held-words.js --list     (every sentence more than one test holds, as JSON)
 *        node scripts/held-words.js --shrink   (lowers the list to what is true now; never raises)
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const parser = require("@babel/parser");

const ROOT = path.resolve(__dirname, "..");
const LIST = "scripts/held-words-list.json";
const HOLE = "\u0000";

const CODE = /\.([cm]?[jt]s|html|cls|rs|sh)$/;
const TESTISH =
  /(^|\/)(__tests__|test|jest-mocks)\/|^jest\/|\.test\.[cm]?[jt]s$|Test\.cls$/;
const isTest = (f) => TESTISH.test(f) && /\.([cm]?[jt]s|cls)$/.test(f);
const isProduct = (f) =>
  CODE.test(f) && !TESTISH.test(f) && !/^docs\/|\/staticresources\//.test(f);

const norm = (s) => s.replace(/\s+/g, " ").trim();
const isSentence = (s) =>
  norm(s.replaceAll(HOLE, " "))
    .split(" ")
    .filter((w) => /[A-Za-z]/.test(w)).length >= 4;

/** A script's tree. */
const parse = (source, file) =>
  parser.parse(source, {
    sourceType: "unambiguous",
    errorRecovery: true,
    plugins: [/ts$/.test(file) ? "typescript" : "jsx", "decorators-legacy"]
  });

/** Every node, with the nodes above it. */
function walk(node, visit, above = []) {
  visit(node, above);
  above.push(node);
  for (const key in node) {
    if (/Comments$/.test(key)) continue;
    for (const child of [node[key]].flat()) {
      if (child && typeof child.type === "string") walk(child, visit, above);
    }
  }
  above.pop();
}

const isString = (n) =>
  n.type === "StringLiteral" || n.type === "TemplateLiteral";
const isJoin = (n) => n?.type === "BinaryExpression" && n.operator === "+";

/** A string's text, its filled-in parts as holes. */
function textOf(n) {
  if (n.type === "StringLiteral") return n.value;
  if (n.type === "TemplateLiteral") {
    return n.quasis
      .map(
        (q, i) =>
          (q.value.cooked ?? q.value.raw) +
          (i < n.expressions.length ? textOf(n.expressions[i]) : "")
      )
      .join("");
  }
  return isJoin(n) ? textOf(n.left) + textOf(n.right) : HOLE;
}

/** A regular expression that is only words: its words; otherwise null. */
function regexText(pattern) {
  const bare = pattern.replace(/^\^|\$$/g, "").replace(/[.?]$/, "");
  if (/(^|[^\\])(\\\\)*[.*+?()[\]{}|^$]|\\[A-Za-z0-9]/.test(bare)) return null;
  return pattern.replace(/^\^|\$$/g, "").replace(/\\(.)/g, "$1");
}

function calleeName(n) {
  if (n?.type === "Identifier") return n.name;
  if (n?.type === "MemberExpression") {
    return `${calleeName(n.object)}.${n.property.name ?? ""}`;
  }
  return n?.type === "CallExpression" ? `${calleeName(n.callee)}()` : "";
}

const TEST_CALL = /^(t\.)?(test|it)(\.\w+)*(\(\))?$/;
const NAMING_CALL = /^(t\.)?(test|it|describe|suite)(\.\w+)*(\(\))?$/;

/** What a string is where it stands: "name" and "message" are not read. */
function roleOf(node, above) {
  let child = node;
  for (let i = above.length - 1; i >= 0; i--) {
    const call = above[i];
    if (call.type === "CallExpression") {
      const name = calleeName(call.callee);
      const at = call.arguments.indexOf(child);
      if (at === 0 && NAMING_CALL.test(name)) return "name";
      if (/^assert(\.\w+)*$/.test(name)) {
        const message = /^assert(\.ok|\.fail)?$/.test(name) ? 1 : 2;
        return at >= message ? "message" : "assert";
      }
      if (/^expect(\(\))?(\.|$)/.test(name)) return "assert";
    }
    child = call;
  }
  return "other";
}

/** The sentences a script holds: { line, text, role, units }. */
function heldInScript(source, file) {
  const ast = parse(source, file);
  const tests = []; // { start, end, line }
  const named = new Map(); // a name used in a test -> the tests (their lines)
  const found = [];
  walk(ast.program, (n, above) => {
    if (
      n.type === "CallExpression" &&
      TEST_CALL.test(calleeName(n.callee)) &&
      n.arguments.length > 1
    ) {
      tests.push({ start: n.start, end: n.end, line: n.loc.start.line });
    }
    if (n.type === "Identifier" && tests.length) {
      const test = tests.findLast((t) => t.start <= n.start && n.end <= t.end);
      if (test) {
        if (!named.has(n.name)) named.set(n.name, new Set());
        named.get(n.name).add(test.line);
      }
    }
    const regex = n.type === "RegExpLiteral" ? regexText(n.pattern) : null;
    if (!(isString(n) || isJoin(n) || regex !== null)) return;
    if (isJoin(above.at(-1))) return;
    const text = norm(regex ?? textOf(n));
    if (!isSentence(text)) return;
    const role = roleOf(n, above);
    if (role === "name" || role === "message") return;
    const test = tests.findLast((t) => t.start <= n.start && n.end <= t.end);
    // The declaration at the top of the file that holds it, if it is outside every test.
    const top = above[1]?.type?.startsWith("Export")
      ? above[1].declaration
      : above[1];
    const owner =
      top?.id?.name ?? top?.declarations?.find((d) => d.id?.name)?.id.name;
    found.push({ line: n.loc.start.line, text, role, test, owner });
  });
  return found.map(({ line, text, role, test, owner }) => {
    const users = test ? [test.line] : [...(named.get(owner) ?? [])];
    const units = users.length
      ? users.map((l) => `${file}:${l}`)
      : [`${file}:${line}`];
    return { file, line, text, role, units };
  });
}

/** An Apex test class's sentences, read a token at a time. */
function heldInApex(source, file) {
  const tokens =
    /\/\/.*|\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\.)*'|@?\w+(?:\s*\.\s*\w+)*|\S/g;
  const found = [];
  const open = []; // calls: { name, argument }
  let previous = "";
  let method = null;
  let isTestMethod = false;
  let joined = false;
  for (const match of source.matchAll(tokens)) {
    const token = match[0];
    if (token.startsWith("//") || token.startsWith("/*")) continue;
    if (/^@istest$/i.test(token) || /^testmethod$/i.test(token)) {
      isTestMethod = true;
    }
    if (token === "(") {
      open.push({ name: previous, argument: 0 });
      if (isTestMethod && open.length === 1) {
        method = source.slice(0, match.index).split("\n").length;
        isTestMethod = false;
      }
    } else if (token === ")") open.pop();
    else if (token === "," && open.length) open.at(-1).argument++;
    if (token.startsWith("'")) {
      const text = token.slice(1, -1).replace(/\\(.)/g, "$1");
      const line = source.slice(0, match.index).split("\n").length;
      if (joined && previous === "+" && found.length) {
        found.at(-1).text += text;
      } else {
        const call = open.findLast((c) => /assert/i.test(c.name));
        let role = call ? "assert" : "other";
        const name = call?.name.replace(/\s/g, "") ?? "";
        const message = /(isTrue|isFalse|isNull|isNotNull|fail|\.assert)$/i;
        if (call && call.argument >= (message.test(name) ? 1 : 2)) {
          role = "message";
        }
        const units = [`${file}:${method ?? line}`];
        found.push({ file, line, text, role, units });
      }
      joined = true;
    } else if (token !== "+") joined = false;
    previous = token;
  }
  return found
    .map((f) => ({ ...f, text: norm(f.text) }))
    .filter((f) => f.role !== "message" && isSentence(f.text));
}

/** Every string the product writes: [file, text]. */
function productStrings(files, read) {
  const out = [];
  for (const file of files.filter(isProduct)) {
    const source = read(file);
    const add = (text) => out.push([file, text]);
    if (/[jt]s$/.test(file)) {
      walk(parse(source, file).program, (n, above) => {
        if ((isString(n) || isJoin(n)) && !isJoin(above.at(-1))) add(textOf(n));
      });
    } else if (file.endsWith(".html")) {
      const bare = source.replace(/<!--[\s\S]*?-->/g, "");
      for (const t of bare.split(/<[^>]*>/)) add(t.replace(/\{[^}]*\}/g, HOLE));
      for (const m of bare.matchAll(/="([^"{]+)"/g)) add(m[1]);
    } else if (file.endsWith(".cls")) {
      const code = source
        .replace(/^\s*\/\/.*$|\/\*[\s\S]*?\*\//gm, "")
        .replace(/'\s*\+\s*'/g, "");
      for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) {
        add(m[1].replace(/\\(.)/g, "$1"));
      }
    } else {
      const code = source
        .replace(/\\\n\s*/g, "")
        .replace(file.endsWith(".sh") ? /^\s*#.*$/gm : /^\s*\/\/.*$/gm, "");
      for (const m of code.matchAll(/"((?:[^"\\]|\\[\s\S])*)"/g)) {
        add(m[1].replace(/\\"/g, '"').replace(/\$\{?\w+\}?|\{[^}]*\}/g, HOLE));
      }
    }
  }
  return out
    .map(([file, text]) => [file, norm(text)])
    .filter(([, text]) => text.includes(" "));
}

/** A function answering which product file says a sentence, or null. */
function ownerFinder(strings) {
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = strings
    .filter(([, s]) => s.includes(HOLE))
    .map(([file, s]) => ({ file, parts: s.split(HOLE) }))
    .filter(
      ({ parts }) =>
        (parts.join(" ").match(/\S*[A-Za-z]{2}\S*/g) ?? []).length >= 3
    )
    .map(({ file, parts }) => ({
      file,
      long: parts.reduce((a, b) => (b.length > a.length ? b : a)),
      re: new RegExp(`^${parts.map(escape).join(".*?")}$`)
    }));
  return (text) => {
    const long = text
      .split(HOLE)
      .reduce((a, b) => (b.length > a.length ? b : a))
      .trim();
    if (long.split(" ").length >= 3) {
      const said = strings.find(([, s]) => s.includes(long));
      if (said) return said[0];
    }
    const made = patterns.find((p) => text.includes(p.long) && p.re.test(text));
    return made ? made.file : null;
  };
}

/** The words without their last full stop: "X." and "X" are one sentence. */
const keyOf = (text) => text.replace(/[.!?…]+$/, "");

/**
 * Every sentence held by more than one test: Map sentence -> { owner, places, tests }. A test that
 * holds a longer sentence holds the shorter one inside it too: a change to those words fails both.
 */
function repeats(files, read) {
  const owner = ownerFinder(productStrings(files, read));
  const all = new Map();
  for (const file of files.filter(isTest)) {
    const held = file.endsWith(".cls") ? heldInApex : heldInScript;
    for (const item of held(read(file), file)) {
      const key = keyOf(item.text);
      if (!all.has(key)) all.set(key, []);
      all.get(key).push(item);
    }
  }
  const held = [...all]
    .map(([key, places]) => ({ key, places, from: owner(key) }))
    .filter(
      (h) => h.from !== null || h.places.some((p) => p.role === "assert")
    );
  const out = new Map();
  for (const { key, from } of held) {
    const within = held
      .filter((h) => h.key.includes(key))
      .flatMap((h) => h.places);
    const tests = new Set(within.flatMap((p) => p.units)).size;
    if (tests > 1) out.set(key, { owner: from, places: within, tests });
  }
  return out;
}

const shown = (text) => JSON.stringify(text.replaceAll(HOLE, "${…}"));

/** What is wrong with the tests, given the list and the list as main has it (or null). */
function problems(found, list, base) {
  const out = [];
  for (const [text, { owner, places, tests }] of found) {
    if (tests <= (list[text] ?? 1)) continue;
    const where = places.map((p) => `    ${p.file}:${p.line}`).join("\n");
    const from = owner
      ? `take it from the code that owns it (${owner}: export it if it isn't)`
      : "build it from the code that makes it";
    out.push(
      `${shown(text)} is held word for word by ${tests} tests (allowed ${list[text] ?? 1}):\n${where}\n` +
        `  Keep it in the one test about these words. In the others, check the fact (the kind, ` +
        `status, data or request) or ${from}.`
    );
  }
  for (const [text, allowed] of Object.entries(list)) {
    const tests = found.get(text)?.tests ?? 1;
    if (tests < allowed) {
      out.push(
        `${shown(text)} is listed for ${allowed} tests and ${tests} hold it now: run node scripts/held-words.js --shrink`
      );
    }
    if (base && allowed > (base[text] ?? 1)) {
      out.push(
        `${shown(text)}: ${LIST} only shrinks, and allows ${allowed} where main allows ${base[text] ?? 1}.`
      );
    }
  }
  return out;
}

const git = (root, ...args) =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "ignore"]
  });

/** The list where this branch left main; null where there is none (or a shallow clone). */
function baseList(root) {
  try {
    const base = git(root, "merge-base", "HEAD", "origin/main").trim();
    return JSON.parse(git(root, "show", `${base}:${LIST}`));
  } catch {
    return null;
  }
}

function main(argv = process.argv.slice(2), root = ROOT) {
  const files = git(root, "ls-files", "-co", "--exclude-standard")
    .split("\n")
    .filter((f) => f && fs.existsSync(path.join(root, f)));
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  const found = repeats(files, read);
  if (argv[0] === "--list") {
    const all = [...found].map(([text, f]) => ({
      text,
      owner: f.owner,
      tests: f.tests,
      places: f.places.map((p) => `${p.file}:${p.line}`)
    }));
    console.log(JSON.stringify(all, null, 1));
    return 0;
  }
  const file = path.join(root, LIST);
  let list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : null;
  if (argv[0] === "--shrink") {
    // With no list yet, what is true now is the start.
    const entries =
      list ?? Object.fromEntries([...found.keys()].map((t) => [t]));
    const next = {};
    for (const [text, allowed] of Object.entries(entries)) {
      const tests = found.get(text)?.tests ?? 1;
      if (tests > 1) next[text] = Math.min(allowed ?? tests, tests);
    }
    const sorted = Object.fromEntries(Object.entries(next).sort());
    fs.writeFileSync(file, `${JSON.stringify(sorted, null, 2)}\n`);
    list = sorted;
  }
  const bad = problems(found, list ?? {}, baseList(root));
  if (bad.length) {
    console.error(
      `${bad.join("\n")}\nHeld words check failed: ${bad.length} to fix.`
    );
    return 1;
  }
  console.log(
    `Held words check passed: no new sentence held by two tests (${Object.keys(list ?? {}).length} listed).`
  );
  return 0;
}

if (require.main === module) process.exitCode = main();

module.exports = {
  heldInScript,
  heldInApex,
  repeats,
  problems,
  regexText,
  main,
  LIST
};
