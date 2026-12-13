#!/usr/bin/env node
/**
 * The terms gate can't be skipped (docs/protocol/core.md CORE-6.36; API-1.184, API-4.13). Until a
 * Salesforce admin has accepted Shoresh's terms, nothing in Shoresh runs: TermsGate.require()
 * refuses. This proves every way into Shoresh's Apex asks it first:
 *
 * - every @AuraEnabled, @RemoteAction and webservice method (what a screen calls, and what anyone
 *   signed in could call by hand) starts with `TermsGate.require();`, except the few that must
 *   work before the terms are accepted (EXEMPT: reading and accepting the terms, and keeping a
 *   support code);
 * - every web address (@HttpGet, @HttpPost...) has as its first statement a call to one of the
 *   doors (AgentRequest.answer, IncomingDoors.byWeb, OutgoingDoors.byWeb), and every Flow action
 *   (@InvocableMethod) a call to IncomingDoors.byFlow or OutgoingDoors.bySend;
 * - and each door's method asks TermsGate.require() (DOORS), IncomingDoors.byFlow through
 *   IncomingBatch.run.
 *
 * Every .cls under force-app is read. Regular expressions over the code with comments and strings
 * blanked, not a parser: so each annotated method is also counted another way, and the check
 * fails if the two counts differ (a method the pattern couldn't read is never passed unseen).
 *
 * Usage: node scripts/terms-gate.js   (exit 1, listing each one, if any is found)
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SOURCES = "force-app";
const GATE = /^\s*TermsGate\s*\.\s*require\s*\(\s*\)\s*;/;

// Methods a screen calls before the terms are accepted, and why.
const EXEMPT = new Map([
  ["TermsGate.state", "shows the terms, or the waiting line"],
  ["TermsGate.accept", "accepts them"],
  [
    "ErrorCodes.keepFromScreen",
    "keeps a support code for any screen, the terms' own too"
  ]
]);

// The doors every web address and Flow action answers through, and the method in each that asks.
const DOORS = [
  { file: "AgentRequest.cls", method: "answer", count: 2 },
  { file: "IncomingBatch.cls", method: "run", count: 1 },
  { file: "IncomingDoors.cls", method: "byWeb", count: 1 },
  { file: "OutgoingDoors.cls", method: "byWeb", count: 1 },
  { file: "OutgoingDoors.cls", method: "send", count: 1 }
];
// A door call as a method's first statement, its result returned or not.
const WEB_DOORS =
  /^\s*(?:return\s+)?(?:AgentRequest\s*\.\s*answer|IncomingDoors\s*\.\s*byWeb|OutgoingDoors\s*\.\s*byWeb)\s*\(/;
const FLOW_DOORS =
  /^\s*(?:return\s+)?(?:IncomingDoors\s*\.\s*byFlow|OutgoingDoors\s*\.\s*bySend)\s*\(/;
const SCREEN = ["@AuraEnabled", "@RemoteAction", "webservice"];
const WEB = ["@HttpGet", "@HttpPost", "@HttpPut", "@HttpPatch", "@HttpDelete"];
const FLOW = ["@InvocableMethod"];

/** The source with comments and string insides blanked, every character in its place. */
function codeOf(source) {
  const out = source.split("");
  const blank = (k) => {
    if (out[k] !== "\n") out[k] = " ";
  };
  let i = 0;
  const n = source.length;
  while (i < n) {
    const c = source[i];
    const d = source[i + 1];
    if (c === "/" && d === "/") {
      while (i < n && source[i] !== "\n") blank(i++);
    } else if (c === "/" && d === "*") {
      const end = source.indexOf("*/", i + 2);
      const to = end < 0 ? n : end + 2;
      while (i < to) blank(i++);
    } else if (c === "'") {
      i += 1;
      while (i < n && source[i] !== "'") {
        if (source[i] === "\\") blank(i++);
        blank(i++);
      }
      i += 1;
    } else {
      i += 1;
    }
  }
  return out.join("");
}

function lineAt(code, at) {
  return code.slice(0, at).split("\n").length;
}

/** The body of the method whose parameter list opens at `paren`: { open, close } braces. */
function bodyAfter(code, paren) {
  let depth = 0;
  let i = paren;
  for (; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")" && --depth === 0) break;
  }
  const open = code.indexOf("{", i);
  depth = 0;
  for (let j = open; j < code.length; j++) {
    if (code[j] === "{") depth++;
    else if (code[j] === "}" && --depth === 0) return { open, close: j };
  }
  return { open, close: code.length };
}

// An annotated method: the annotation, any others, modifiers, its type (arrays and generics
// too) and name, then "(". `webservice` is a modifier, so it starts the modifiers instead.
const method = (annotation) =>
  new RegExp(
    annotation === "webservice"
      ? `\\bwebservice\\s+(?:(?:public|global|private|protected|static|override|virtual)\\s+)*[\\w.<>,\\[\\]\\s]+?\\s+(\\w+)\\s*\\(`
      : `${annotation}\\b\\s*(?:\\([^)]*\\))?\\s*(?:@\\w+\\s*(?:\\([^)]*\\))?\\s*)*(?:(?:public|global|private|protected|static|override|virtual|webservice)\\s+)+[\\w.<>,\\[\\]\\s]+?\\s+(\\w+)\\s*\\(`,
    "gi"
  );

/**
 * How many methods carry the annotation, counted without the pattern above: each use of it
 * whose declaration (past its own arguments and any other annotations) reaches "(" before
 * ";", "=" or "{". A property (`@AuraEnabled public String name;`) doesn't count.
 */
function annotatedMethods(code, annotation) {
  const word =
    annotation === "webservice"
      ? /\bwebservice\b/gi
      : new RegExp(`${annotation}\\b`, "gi");
  let count = 0;
  for (const m of code.matchAll(word)) {
    let i = m.index + m[0].length;
    for (;;) {
      while (/\s/.test(code[i] || "")) i++;
      if (code[i] === "(") {
        let depth = 0;
        for (; i < code.length; i++) {
          if (code[i] === "(") depth++;
          else if (code[i] === ")" && --depth === 0) break;
        }
        i++;
      } else if (code[i] === "@") {
        i++;
        while (/\w/.test(code[i] || "")) i++;
      } else break;
    }
    const rest = code.slice(i).search(/[(;={]/);
    if (rest >= 0 && code[i + rest] === "(") count++;
  }
  return count;
}

/** Each annotated method of one class: [{ name, line, body }]. */
function methodsOf(code, annotation) {
  const found = [];
  for (const m of code.matchAll(method(annotation))) {
    const paren = m.index + m[0].length - 1;
    const { open, close } = bodyAfter(code, paren);
    found.push({
      name: m[1],
      line: lineAt(code, m.index),
      body: code.slice(open + 1, close)
    });
  }
  return found;
}

/**
 * Every way in that doesn't ask the gate, in the given classes ([{ name, source }]):
 * [{ cls, line, why }].
 */
function scanSources(classes) {
  const misses = [];
  const byFile = new Map();
  for (const { name, source } of classes) {
    const code = codeOf(source);
    byFile.set(`${name}.cls`, code);
    const check = (annotations, passes, why) => {
      for (const annotation of annotations) {
        const methods = methodsOf(code, annotation);
        const counted = annotatedMethods(code, annotation);
        if (methods.length !== counted) {
          misses.push({
            cls: name,
            line: 0,
            why: `${name} has ${counted} ${annotation} method(s), but the check could read ${methods.length}`
          });
        }
        for (const m of methods) {
          if (!passes(m)) {
            misses.push({ cls: name, line: m.line, why: why(m) });
          }
        }
      }
    };
    check(
      SCREEN,
      (m) => EXEMPT.has(`${name}.${m.name}`) || GATE.test(m.body),
      (m) => `${name}.${m.name} doesn't start with TermsGate.require();`
    );
    check(
      WEB,
      (m) => WEB_DOORS.test(m.body),
      (m) =>
        `${name}.${m.name} doesn't start by answering its web address through AgentRequest.answer, IncomingDoors.byWeb or OutgoingDoors.byWeb`
    );
    check(
      FLOW,
      (m) => FLOW_DOORS.test(m.body),
      (m) =>
        `${name}.${m.name} doesn't start by answering its Flow action through IncomingDoors.byFlow or OutgoingDoors.bySend`
    );
  }
  for (const door of DOORS) {
    const code = byFile.get(door.file);
    if (!code) {
      misses.push({ cls: door.file, line: 0, why: `${door.file} is missing` });
      continue;
    }
    const named = [
      ...code.matchAll(
        new RegExp(`[\\w<>.,\\s]+\\s+${door.method}\\s*\\([^)]*\\)\\s*\\{`, "g")
      )
    ].map((m) => {
      const { open, close } = bodyAfter(code, m.index + m[0].indexOf("("));
      return { line: lineAt(code, m.index), body: code.slice(open + 1, close) };
    });
    const asking = named.filter((m) =>
      /\bTermsGate\s*\.\s*require\s*\(\s*\)\s*;/.test(m.body)
    );
    if (named.length < door.count || asking.length < named.length) {
      misses.push({
        cls: door.file.replace(/\.cls$/, ""),
        line: (named.find((m) => !asking.includes(m)) || { line: 0 }).line,
        why: `every ${door.method} in ${door.file} must ask TermsGate.require() (${asking.length} of ${Math.max(named.length, door.count)} do)`
      });
    }
  }
  return misses;
}

/** Every .cls file under dir, sorted, as paths relative to root. */
function classFiles(root, dir) {
  const found = [];
  for (const entry of fs.readdirSync(path.join(root, dir), {
    withFileTypes: true
  })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...classFiles(root, rel));
    else if (entry.name.endsWith(".cls")) found.push(rel);
  }
  return found.sort();
}

function scan(root = ROOT) {
  return scanSources(
    classFiles(root, SOURCES).map((rel) => ({
      name: path.basename(rel, ".cls"),
      file: rel,
      source: fs.readFileSync(path.join(root, rel), "utf8")
    }))
  );
}

function main() {
  const misses = scan();
  if (misses.length) {
    console.error(
      "Terms gate check failed (CORE-6.36): until Shoresh's terms are accepted nothing may run, so every way into Shoresh's Apex asks TermsGate.require() first."
    );
    for (const m of misses) {
      console.error(`  ${m.cls}.cls line ${m.line}: ${m.why}`);
    }
    return 1;
  }
  console.log(
    "Terms gate check passed: every screen action, web address and Flow action asks TermsGate.require() first."
  );
  return 0;
}

module.exports = { scan, scanSources, classFiles, EXEMPT };

if (require.main === module) {
  process.exitCode = main();
}
