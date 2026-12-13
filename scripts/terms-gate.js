#!/usr/bin/env node
/**
 * The terms gate can't be skipped (docs/protocol/core.md CORE-6.36; API-1.184, API-4.13). Until a
 * Salesforce admin has accepted Shoresh's terms, nothing in Shoresh runs: TermsGate.require()
 * refuses. This proves every way into Shoresh's Apex asks it first:
 *
 * - every @AuraEnabled method (what a screen calls, and what anyone signed in could call by hand)
 *   starts with `TermsGate.require();`, except the few that must work before the terms are
 *   accepted (EXEMPT: reading and accepting the terms, and keeping a support code);
 * - every web address (@RestResource) answers through one of the doors (AgentRequest.answer,
 *   IncomingDoors.byWeb, OutgoingDoors.byWeb), and every Flow action (@InvocableMethod) through
 *   IncomingDoors.byFlow or OutgoingDoors.bySend;
 * - and each door's method asks TermsGate.require() (DOORS), IncomingDoors through IncomingBatch.run.
 *
 * Regular expressions over the code with comments and strings blanked, not a parser.
 *
 * Usage: node scripts/terms-gate.js   (exit 1, listing each one, if any is found)
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const CLASSES = "force-app/main/default/classes";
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
  { file: "OutgoingDoors.cls", method: "byWeb", count: 1 },
  { file: "OutgoingDoors.cls", method: "send", count: 1 }
];
const WEB_DOORS =
  /\b(AgentRequest\s*\.\s*answer|IncomingDoors\s*\.\s*byWeb|OutgoingDoors\s*\.\s*byWeb)\s*\(/;
const FLOW_DOORS =
  /\b(IncomingDoors\s*\.\s*byFlow|OutgoingDoors\s*\.\s*bySend)\s*\(/;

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

// An annotated method: the annotation, any others, modifiers, its type and name, then "(".
const method = (annotation) =>
  new RegExp(
    `${annotation}\\s*(?:\\([^)]*\\))?\\s*(?:@\\w+\\s*(?:\\([^)]*\\))?\\s*)*(?:(?:public|global|private|protected|static|override|virtual|webservice)\\s+)+[\\w.<>,\\s]+?\\s+(\\w+)\\s*\\(`,
    "gi"
  );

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
    for (const m of methodsOf(code, "@AuraEnabled")) {
      if (EXEMPT.has(`${name}.${m.name}`)) continue;
      if (!GATE.test(m.body)) {
        misses.push({
          cls: name,
          line: m.line,
          why: `${name}.${m.name} doesn't start with TermsGate.require();`
        });
      }
    }
    if (/@RestResource\b/i.test(code)) {
      for (const verb of [
        "HttpGet",
        "HttpPost",
        "HttpPut",
        "HttpPatch",
        "HttpDelete"
      ]) {
        for (const m of methodsOf(code, `@${verb}`)) {
          if (!WEB_DOORS.test(m.body)) {
            misses.push({
              cls: name,
              line: m.line,
              why: `${name}.${m.name} answers its web address without AgentRequest.answer, IncomingDoors.byWeb or OutgoingDoors.byWeb`
            });
          }
        }
      }
    }
    for (const m of methodsOf(code, "@InvocableMethod")) {
      if (!FLOW_DOORS.test(m.body)) {
        misses.push({
          cls: name,
          line: m.line,
          why: `${name}.${m.name} answers its Flow action without IncomingDoors.byFlow or OutgoingDoors.bySend`
        });
      }
    }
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

function scan(root = ROOT) {
  const dir = path.join(root, CLASSES);
  return scanSources(
    fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".cls"))
      .sort()
      .map((f) => ({
        name: f.replace(/\.cls$/, ""),
        source: fs.readFileSync(path.join(dir, f), "utf8")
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
      console.error(`  ${CLASSES}/${m.cls}.cls line ${m.line}: ${m.why}`);
    }
    return 1;
  }
  console.log(
    "Terms gate check passed: every screen action, web address and Flow action asks TermsGate.require() first."
  );
  return 0;
}

module.exports = { scan, scanSources, EXEMPT };

if (require.main === module) {
  process.exitCode = main();
}
