#!/usr/bin/env node
/**
 * Lightning-input check. When a screen sends an object to an @AuraEnabled method (a parameter
 * typed as one of our classes), Salesforce fills only the class's properties
 * (`@AuraEnabled public String x { get; set; }`); a plain field (`@AuraEnabled public String x;`)
 * arrives empty, with no error. Apex tests call the method directly and Jest mocks it, so only a
 * real browser shows it: every "Update to match setup" was refused as "Someone else changed this
 * week since" because SetupMatch.Ask's revisions arrived empty (real-browser check, 2026-10-20).
 *
 * This finds every class an @AuraEnabled method takes (and the classes those take, through
 * their @AuraEnabled members) and lists each @AuraEnabled member of them that is a plain field.
 * What a method only sends back is not checked: fields serialize. A field the server never reads
 * back opts out with a comment on one of the three lines above it saying why:
 * `// apex-aura-inputs-ok: shown to the screen only`. Regular expressions over the
 * code with comments and strings blanked (scripts/apex-name-clash.js), not a parser.
 *
 * It also checks the names a screen sends (CI-3, docs/ci-setup.md): every call a screen makes to
 * an Apex method it imports (`getDraft({ programId, weekId })`, or `@wire`'s parameters) must send
 * exactly the method's parameter names, or the parameter arrives empty with no error. A call
 * whose Apex function is handed on (an adapter, a helper) or given a variable can't be read, nor
 * what a `...spread` holds; none may be left in a screen (a test fails on any), so each is spelled
 * out where it is handed on, or a comment above it says why it is right as it is (opt out the same
 * way, above the call). And the step before an adapter's wrapper (`weekAdapter.js`:
 * `publish: ({ scheduleId, seenRevisions, seenPublishedId }) => publish({...})`) is checked too:
 * every `adapter.publish({...})` call must send each name a wrapper of that name takes, and no
 * name none of them takes.
 *
 * And it checks the types a screen sends (CI-7, docs/ci-setup.md; ADR 0009 rule 8): no
 * @AuraEnabled method may take a parameter whose type is an inner class (`SetupMatch.Ask ask`, or
 * `Ask ask` inside SetupMatch). With the package's namespace Salesforce can't find such a method
 * when a screen calls it: every call fails as "An internal server error has occurred" before a
 * line of it runs, even with the parameter left empty (the org's log names the method `null`;
 * real-browser check in the namespaced test org, 2026-12-08). A top-level class works, and so does
 * a list of an inner class (`List<SlotEdits.Edit>`, sent filled). A map holding one
 * (`Map<String, X.Y>`) or a list of lists of one failed too ("No apex action available"), so any
 * other type that names an inner class (a Set's, unmeasured, among them) fails the check.
 *
 * Usage: node scripts/apex-aura-inputs.js   (exit 1, listing each one, if any is found)
 */
const fs = require("node:fs");
const path = require("node:path");
const { codeOf, walk } = require("./apex-name-clash");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = "force-app";
const MODS =
  "(?:(?:public|global|private|protected|static|transient|final|virtual|override)\\s+)*";
// @AuraEnabled, its arguments, and any other annotations after it (`@SuppressWarnings('...')`).
const ANNOTATION =
  "@AuraEnabled\\s*(?:\\([^)]*\\))?\\s*(?:@\\w+\\s*(?:\\([^)]*\\))?\\s*)*";
const TYPE = "([A-Za-z_][\\w.]*(?:\\s*<[\\w.<>,\\s]*>)?)";
// An @AuraEnabled member: a method ("("), a property ("{") or a field (";" or "=").
const MEMBER = new RegExp(
  `${ANNOTATION}${MODS}${TYPE}\\s+([A-Za-z_]\\w*)\\s*([(;={])`,
  "gi"
);
const OPT_OUT = /apex-aura-inputs-ok:\s*\S/;
const CLASS_DECL = /\bclass\s+([A-Za-z_]\w*)[^{;]*\{/gi;

function lineAt(code, at) {
  return code.slice(0, at).split("\n").length;
}

/** The index of the brace that closes the one at `open`. */
function closing(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0) return i;
  }
  return code.length;
}

/** The names a type mentions: `List<SlotEdits.Edit>` → ["List", "SlotEdits.Edit"]. */
function typeNames(type) {
  return type.match(/[A-Za-z_][\w.]*/g) || [];
}

/** The parameters of a parameter list, each as written (`Id scheduleId`, `SetupMatch.Ask ask`). */
function parameters(list) {
  const params = [];
  let depth = 0;
  let current = "";
  for (const c of list) {
    if (c === "<") depth++;
    if (c === ">") depth--;
    if (c === "," && depth === 0) {
      params.push(current);
      current = "";
    } else {
      current += c;
    }
  }
  if (current.trim()) params.push(current);
  return params.map((p) => p.trim().replace(/^final\s+/i, ""));
}

/** The parameter types of a parameter list (`Id scheduleId, SetupMatch.Ask ask`). */
function parameterTypes(list) {
  return parameters(list).map((p) => p.replace(/\s+[A-Za-z_]\w*$/, ""));
}

/** The parameter names of a parameter list: `Id scheduleId, SetupMatch.Ask ask` → scheduleId, ask. */
function parameterNames(list) {
  return parameters(list).map((p) => /([A-Za-z_]\w*)$/.exec(p)[1]);
}

/**
 * Every class in one file: [{ name ("Outer" or "Outer.Inner"), outer, members }], members being
 * its own @AuraEnabled members [{ name, type, kind: method|property|field, line, params }].
 */
function classesOf(source, fileName) {
  const code = codeOf(source, false);
  const outerName = fileName.replace(/\.cls$/, "");
  const found = [];
  for (const m of code.matchAll(CLASS_DECL)) {
    const open = m.index + m[0].length - 1;
    found.push({ name: m[1], open, close: closing(code, open) });
  }
  if (!found.length) return [];
  const [outer, ...inner] = found;
  return found.map((c) => {
    const isOuter = c === outer;
    let body = code.slice(c.open + 1, c.close);
    if (isOuter) {
      // The outer class's own members: its inner classes' bodies blanked.
      for (const i of inner) {
        const from = i.open + 1 - (c.open + 1);
        const to = i.close - (c.open + 1);
        body =
          body.slice(0, from) +
          body.slice(from, to).replace(/[^\n]/g, " ") +
          body.slice(to);
      }
    }
    const members = [];
    for (const mm of body.matchAll(MEMBER)) {
      const end = mm[3];
      const at = c.open + 1 + mm.index;
      let params = [];
      let paramNames = [];
      if (end === "(") {
        const start = at + mm[0].length;
        const list = code.slice(start, code.indexOf(")", start));
        params = parameterTypes(list);
        paramNames = parameterNames(list);
      }
      members.push({
        name: mm[2],
        type: mm[1],
        kind: end === "(" ? "method" : end === "{" ? "property" : "field",
        line: lineAt(code, at + mm[0].lastIndexOf(mm[2])),
        params,
        paramNames
      });
    }
    return {
      name: isOuter ? outerName : `${outerName}.${c.name}`,
      outer: outerName,
      members
    };
  });
}

/** { "force-app/...": [{ line, name }] }: plain fields of classes a Lightning call sends. */
function scanSources(files) {
  const byName = new Map();
  for (const { rel, source } of files) {
    const base = path.basename(rel);
    const lines = source.split("\n");
    for (const c of classesOf(source, base)) {
      byName.set(c.name.toLowerCase(), { ...c, rel, lines });
    }
  }
  // A type name as written inside `outer`: its own inner class, or a class of its own.
  const resolve = (name, outer) => {
    const lower = name.toLowerCase();
    const inner = `${outer}.${name}`.toLowerCase();
    if (!lower.includes(".") && byName.has(inner)) return inner;
    return byName.has(lower) ? lower : null;
  };
  const queue = [];
  for (const c of byName.values()) {
    for (const m of c.members.filter((x) => x.kind === "method")) {
      for (const type of m.params) {
        for (const n of typeNames(type)) {
          const r = resolve(n, c.outer);
          if (r) queue.push(r);
        }
      }
    }
  }
  const inputs = new Set();
  while (queue.length) {
    const name = queue.pop();
    if (inputs.has(name)) continue;
    inputs.add(name);
    const c = byName.get(name);
    for (const m of c.members.filter((x) => x.kind !== "method")) {
      for (const n of typeNames(m.type)) {
        const r = resolve(n, c.outer);
        if (r) queue.push(r);
      }
    }
  }
  const result = {};
  for (const name of [...inputs].sort()) {
    const c = byName.get(name);
    const optedOut = (m) =>
      c.lines
        .slice(Math.max(0, m.line - 4), m.line)
        .some((l) => OPT_OUT.test(l));
    for (const m of c.members.filter(
      (x) => x.kind === "field" && !optedOut(x)
    )) {
      (result[c.rel] = result[c.rel] || []).push({
        line: m.line,
        name: `${c.name}.${m.name}`
      });
    }
  }
  for (const hits of Object.values(result))
    hits.sort((a, b) => a.line - b.line);
  return result;
}

/**
 * CI-7: { "force-app/...": [{ line, name, param, type }] } for every @AuraEnabled method of a
 * top-level class that takes a parameter typed as an inner class, ours (`SetupMatch.Ask ask`, or
 * `Ask ask` in SetupMatch itself, or with the namespace written in front), or any type naming one
 * other than a plain list of it: `List<SlotEdits.Edit>` reaches Apex, and so does an inner class a
 * top-level class holds; `Map<String, X.Y>` and `List<List<X.Y>>` don't.
 */
function scanInnerParams(files) {
  const inner = new Set();
  const outers = [];
  for (const { rel, source } of files) {
    const classes = classesOf(source, path.basename(rel));
    if (!classes.length) continue;
    classes
      .filter((c) => c.name.includes("."))
      .forEach((c) => inner.add(c.name.toLowerCase()));
    outers.push({ rel, outer: classes[0] });
  }
  const result = {};
  for (const { rel, outer } of outers) {
    for (const m of outer.members.filter((x) => x.kind === "method")) {
      const isInner = (name) => {
        const lower = name.toLowerCase().replace(/^herecomesthe\./, "");
        return lower.includes(".")
          ? inner.has(lower)
          : inner.has(`${outer.name}.${lower}`.toLowerCase());
      };
      m.params.forEach((type, i) => {
        const bare = type.replace(/\s+/g, "");
        // A plain list of an inner class arrives; anything else naming one doesn't.
        if (/^List<[A-Za-z_][\w.]*>$/i.test(bare)) return;
        if ((bare.match(/[A-Za-z_][\w.]*/g) || []).some(isInner)) {
          (result[rel] = result[rel] || []).push({
            line: m.line,
            name: `${outer.name}.${m.name}`,
            param: m.paramNames[i],
            type: bare
          });
        }
      });
    }
  }
  return result;
}

/**
 * JavaScript with comments blanked and the insides of strings, template literals and regular
 * expressions blanked (quotes kept), every character in its place, so positions match the source.
 * A template literal's `${...}` is code again. Not a parser: enough to find calls and their keys.
 */
function jsCode(source) {
  const out = source.split("");
  const blankAt = (i) => {
    if (out[i] !== "\n") out[i] = " ";
  };
  // What each open `${` or `{` returns to: "template" or "code".
  const stack = [];
  let last = ""; // the last character of code that wasn't a space, to tell a regex from division
  let i = 0;
  const n = source.length;
  const template = () => {
    // Inside a template literal, from just after the backtick or a `}` that closed `${`.
    while (i < n) {
      const c = source[i];
      if (c === "\\") {
        blankAt(i);
        blankAt(i + 1);
        i += 2;
      } else if (c === "`") {
        i += 1;
        last = "`";
        return;
      } else if (c === "$" && source[i + 1] === "{") {
        stack.push("template");
        i += 2;
        last = "{";
        return;
      } else {
        blankAt(i);
        i += 1;
      }
    }
  };
  while (i < n) {
    const c = source[i];
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      while (i < n && source[i] !== "\n") blankAt(i++);
    } else if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const to = end < 0 ? n : end + 2;
      while (i < to) blankAt(i++);
    } else if (c === '"' || c === "'") {
      i += 1;
      while (i < n && source[i] !== c && source[i] !== "\n") {
        if (source[i] === "\\") blankAt(i++);
        blankAt(i++);
      }
      i += 1;
      last = c;
    } else if (c === "`") {
      i += 1;
      template();
    } else if (c === "/" && (last === "" || /[(,=:[!&|?{};]/.test(last))) {
      // A regular expression literal.
      i += 1;
      let inClass = false;
      while (i < n && source[i] !== "\n") {
        const r = source[i];
        if (r === "\\") {
          blankAt(i++);
        } else if (r === "[") {
          inClass = true;
        } else if (r === "]") {
          inClass = false;
        } else if (r === "/" && !inClass) {
          break;
        }
        blankAt(i++);
      }
      i += 1;
      last = "/";
    } else {
      if (c === "{") stack.push("code");
      if (c === "}") {
        if (stack.pop() === "template") {
          i += 1;
          template();
          continue;
        }
      }
      if (!/\s/.test(c)) last = c;
      i += 1;
    }
  }
  return out.join("");
}

/** The index of the bracket that closes the one at `open` in jsCode output, or -1. */
function closingBracket(code, open) {
  const pairs = { "(": ")", "[": "]", "{": "}" };
  const stack = [];
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (pairs[c]) stack.push(pairs[c]);
    else if (c === ")" || c === "]" || c === "}") {
      if (stack.pop() !== c) return -1;
      if (!stack.length) return i;
    }
  }
  return -1;
}

/**
 * The keys of an object literal whose `{` is at `open`: { keys, spread }. A key is a name
 * (`scheduleId: x`, shorthand `scheduleId`) or a quoted name; `...rest` sets spread, and a
 * computed key (`[k]: v`) counts as a spread too, since it can't be read.
 */
function objectKeys(code, source, open) {
  const close = closingBracket(code, open);
  if (close < 0) return null;
  const keys = [];
  let spread = false;
  let depth = 0;
  let start = open + 1;
  const take = (from, to) => {
    const text = code.slice(from, to);
    const lead = text.search(/\S/);
    if (lead < 0) return;
    const at = from + lead;
    const body = code.slice(at, to);
    if (body.startsWith("...") || body.startsWith("[")) {
      spread = true;
      return;
    }
    const quoted = /^(["'])\s*\1/.exec(body);
    if (quoted) {
      keys.push(source.slice(at + 1, at + quoted[0].length - 1));
      return;
    }
    const name = /^([A-Za-z_$][\w$]*)/.exec(body);
    if (name) keys.push(name[1]);
    else spread = true;
  };
  for (let i = open + 1; i < close; i++) {
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      take(start, i);
      start = i + 1;
    }
  }
  take(start, close);
  return { keys, spread };
}

const APEX_IMPORT =
  /import\s+([A-Za-z_$][\w$]*)\s+from\s+["']@salesforce\/apex\/(\w+)\.(\w+)["']/g;

/**
 * Every call a screen makes to an Apex method it imports, in one JavaScript file:
 * [{ apex: "Class.method", line, keys, spread }] for a call with an object literal (or `@wire`'s
 * parameters), keys [] for a call with no argument, and { apex, line, unchecked } where the
 * function is called with something else or handed on (an adapter, a helper): those can't be read.
 */
function callsIn(source) {
  const code = jsCode(source);
  const calls = [];
  for (const m of source.matchAll(APEX_IMPORT)) {
    const [statement, local, cls, method] = m;
    const apex = `${cls}.${method}`;
    const uses = new RegExp(
      `(?<![\\w$.])${local.replace(/\$/g, "\\$")}(?![\\w$])`,
      "g"
    );
    for (const u of code.matchAll(uses)) {
      if (u.index >= m.index && u.index < m.index + statement.length) continue;
      const line = lineAt(code, u.index);
      const after = code.slice(u.index + local.length);
      const before = code.slice(0, u.index);
      // An object's key of the same name (`restoreVersion: async (...) => ...`) is not a use.
      if (/[{,]\s*$/.test(before) && /^\s*:/.test(after)) continue;
      const wire = /@wire\s*\(\s*$/.test(before);
      let argAt = -1;
      if (wire) {
        const comma = /^\s*(,|\))/.exec(after);
        if (comma && comma[1] === ")") {
          calls.push({ apex, line, keys: [], spread: false });
          continue;
        }
        if (comma) argAt = u.index + local.length + comma[0].length;
      } else {
        const paren = /^\s*\(/.exec(after);
        if (paren) argAt = u.index + local.length + paren[0].length;
      }
      if (argAt < 0) {
        calls.push({ apex, line, unchecked: "handed on" });
        continue;
      }
      const rest = code.slice(argAt);
      const lead = rest.search(/\S/);
      const first = rest[lead];
      if (!wire && first === ")") {
        calls.push({ apex, line, keys: [], spread: false });
      } else if (first === "{") {
        const found = objectKeys(code, source, argAt + lead);
        if (found) calls.push({ apex, line, ...found });
        else
          calls.push({
            apex,
            line,
            unchecked: "called with an object it couldn't read"
          });
      } else {
        calls.push({ apex, line, unchecked: "called with a variable" });
      }
    }
  }
  return calls;
}

/**
 * Screen-to-Apex parameter names (CI-3, docs/ci-setup.md). Salesforce matches what a screen
 * sends to an @AuraEnabled method by key name: a key that isn't one of the method's parameter
 * names is dropped with no error, and the parameter arrives empty. Jest mocks the call and Apex
 * tests call the method directly, so neither sees it. Returns
 * { mismatches: { rel: [{ line, apex, why }] }, unchecked: [{ rel, line, apex, why }] }.
 * A call that is right as it is opts out with a comment on one of the three lines above it:
 * `// apex-aura-inputs-ok: <why>`.
 */
function scanCalls(apexFiles, jsFiles) {
  const methods = new Map();
  for (const { rel, source } of apexFiles) {
    const base = path.basename(rel);
    const [outer] = classesOf(source, base);
    if (!outer) continue;
    for (const m of outer.members.filter((x) => x.kind === "method")) {
      methods.set(`${outer.name}.${m.name}`, m.paramNames);
    }
  }
  const mismatches = {};
  const unchecked = [];
  for (const { rel, source } of jsFiles) {
    const lines = source.split("\n");
    for (const call of callsIn(source)) {
      const optedOut = lines
        .slice(Math.max(0, call.line - 4), call.line)
        .some((l) => OPT_OUT.test(l));
      if (optedOut) continue;
      if (call.unchecked) {
        unchecked.push({
          rel,
          line: call.line,
          apex: call.apex,
          why: call.unchecked
        });
        continue;
      }
      const params = methods.get(call.apex);
      const add = (why) =>
        (mismatches[rel] = mismatches[rel] || []).push({
          line: call.line,
          apex: call.apex,
          why
        });
      if (!params) {
        add("no @AuraEnabled method of that name");
        continue;
      }
      const unknown = call.keys.filter((k) => !params.includes(k));
      const missing = call.spread
        ? []
        : params.filter((p) => !call.keys.includes(p));
      if (unknown.length) {
        add(
          `sends ${unknown.join(", ")}, which ${call.apex} doesn't take (its parameters: ${params.join(", ") || "none"})`
        );
      } else if (missing.length) {
        add(
          `doesn't send ${missing.join(", ")}: ${missing.length === 1 ? "it arrives" : "they arrive"} empty`
        );
      } else if (call.spread) {
        // The names beside a spread are checked; what the spread holds can't be read.
        unchecked.push({
          rel,
          line: call.line,
          apex: call.apex,
          why: "sends a ...spread"
        });
      }
    }
  }
  return { mismatches, unchecked };
}

const ADAPTER_FILE = /(^|\/)weekAdapter\.js$/;

/**
 * An adapter file's wrappers, `name: ({ a, b }) =>` or `name: async ({ a, b }) =>`: Map name ->
 * the names it takes (a renamed one, `{ versionId: id }`, by the name sent).
 */
function wrappersIn(source) {
  const code = jsCode(source);
  const wrappers = new Map();
  const head = /([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?\(\s*\{/g;
  for (const m of code.matchAll(head)) {
    const open = m.index + m[0].length - 1;
    const close = closingBracket(code, open);
    if (close < 0 || !/^\s*\)\s*=>/.test(code.slice(close + 1))) continue;
    const found = objectKeys(code, source, open);
    if (found) wrappers.set(m[1], found.keys);
  }
  return wrappers;
}

/** Each `adapter.name({ ... })` call in a file: [{ name, line, keys, spread }]. */
function adapterCallsIn(source) {
  const code = jsCode(source);
  const calls = [];
  const call = /(?<![\w$])adapter\s*\.\s*([A-Za-z_$][\w$]*)\s*\(\s*\{/g;
  for (const m of code.matchAll(call)) {
    const found = objectKeys(code, source, m.index + m[0].length - 1);
    if (found) {
      calls.push({ name: m[1], line: lineAt(code, m.index), ...found });
    }
  }
  return calls;
}

/**
 * CI-3, the step before the wrappers: what a screen sends an adapter's wrapper. Returns
 * { rel: [{ line, apex, why }] } for every call that leaves out a name a wrapper of that name
 * takes (it would reach Apex empty) or sends one none of them takes.
 */
function scanAdapters(jsFiles) {
  const wrappers = new Map();
  for (const { rel, source } of jsFiles.filter((f) =>
    ADAPTER_FILE.test(f.rel)
  )) {
    for (const [name, keys] of wrappersIn(source)) {
      if (!wrappers.has(name)) wrappers.set(name, []);
      wrappers.get(name).push({ rel, keys });
    }
  }
  const mismatches = {};
  for (const { rel, source } of jsFiles) {
    if (ADAPTER_FILE.test(rel)) continue;
    for (const call of adapterCallsIn(source)) {
      const takers = wrappers.get(call.name);
      if (!takers) continue;
      const add = (why) =>
        (mismatches[rel] = mismatches[rel] || []).push({
          line: call.line,
          apex: `adapter.${call.name}`,
          why
        });
      const taken = new Set(takers.flatMap((w) => w.keys));
      const unknown = call.keys.filter((k) => !taken.has(k));
      if (unknown.length) {
        add(
          `sends ${unknown.join(", ")}, which no adapter's ${call.name} takes`
        );
      }
      if (call.spread) continue;
      for (const w of takers) {
        const missing = w.keys.filter((k) => !call.keys.includes(k));
        if (missing.length) {
          add(
            `doesn't send ${missing.join(", ")}, which ${w.rel}'s ${call.name} takes`
          );
        }
      }
    }
  }
  return mismatches;
}

function readSources(root, dir, test) {
  return walk(path.join(root, dir))
    .filter(test)
    .sort()
    .map((full) => ({
      rel: path.relative(root, full).split(path.sep).join("/"),
      source: fs.readFileSync(full, "utf8")
    }));
}

/** scanCalls and scanAdapters over this repository's classes and screens (not their tests). */
function scanScreens(root = ROOT) {
  const screens = readSources(
    root,
    path.join(SOURCE, "main/default/lwc"),
    (f) => f.endsWith(".js") && !/[\\/]__tests__[\\/]/.test(f)
  );
  return {
    ...scanCalls(
      readSources(root, SOURCE, (f) => f.endsWith(".cls")),
      screens
    ),
    adapterMismatches: scanAdapters(screens)
  };
}

function scan(root = ROOT) {
  const files = walk(path.join(root, SOURCE))
    .filter((f) => f.endsWith(".cls"))
    .sort()
    .map((full) => ({
      rel: path.relative(root, full).split(path.sep).join("/"),
      source: fs.readFileSync(full, "utf8")
    }));
  return scanSources(files);
}

/** scanInnerParams over this repository's classes. */
function scanParams(root = ROOT) {
  return scanInnerParams(readSources(root, SOURCE, (f) => f.endsWith(".cls")));
}

function main() {
  let failed = 0;
  const innerParams = scanParams();
  const paramFiles = Object.keys(innerParams);
  if (paramFiles.length) {
    console.error(
      "Screen-to-Apex types check failed (CI-7): with the namespace, Salesforce can't find an @AuraEnabled method that takes an inner class, and every call to it fails as an internal server error. Make each parameter's type a top-level class (ADR 0009 rule 8)."
    );
    for (const file of paramFiles) {
      console.error(`  ${file}`);
      for (const h of innerParams[file]) {
        console.error(
          `    line ${h.line}: ${h.name} takes ${h.type} ${h.param}`
        );
      }
    }
    failed = 1;
  } else {
    console.log(
      "Screen-to-Apex types check passed: no @AuraEnabled method takes an inner class."
    );
  }
  const hits = scan();
  const files = Object.keys(hits);
  if (files.length) {
    console.error(
      "Lightning-input check failed: a screen sends these classes to Apex, and Salesforce leaves a plain field empty. Make each a property: @AuraEnabled public Type name { get; set; }"
    );
    for (const file of files) {
      console.error(`  ${file}`);
      for (const h of hits[file]) {
        console.error(`    line ${h.line}: ${h.name}`);
      }
    }
    failed = 1;
  } else {
    console.log(
      "Lightning-input check passed: every class a screen sends to Apex has properties, not plain fields."
    );
  }
  const { mismatches, unchecked, adapterMismatches } = scanScreens();
  for (const [rel, list] of Object.entries(adapterMismatches)) {
    (mismatches[rel] = mismatches[rel] || []).push(...list);
  }
  const callFiles = Object.keys(mismatches);
  if (callFiles.length) {
    console.error(
      "Screen-to-Apex names check failed (CI-3): Salesforce matches what a screen sends by name, and a name the method doesn't take arrives as nothing. Use the Apex method's parameter names."
    );
    for (const file of callFiles) {
      console.error(`  ${file}`);
      for (const h of mismatches[file]) {
        console.error(`    line ${h.line}: ${h.apex} ${h.why}`);
      }
    }
    failed = 1;
  } else {
    console.log(
      "Screen-to-Apex names check passed: every call a screen makes sends exactly the Apex method's parameter names."
    );
  }
  if (unchecked.length) {
    console.error(
      "Screen-to-Apex names check failed (CI-3): these calls can't be read (the Apex function is handed on or called with a variable, or the call sends a ...spread). Spell each out with the method's parameter names where it is handed on, or say above it why it is right as it is (// apex-aura-inputs-ok: <why>):"
    );
    for (const u of unchecked) {
      console.error(`  ${u.rel} line ${u.line}: ${u.apex} (${u.why})`);
    }
    failed = 1;
  }
  return failed;
}

module.exports = {
  scan,
  scanSources,
  classesOf,
  scanCalls,
  scanScreens,
  scanAdapters,
  scanInnerParams,
  scanParams,
  callsIn,
  jsCode
};

if (require.main === module) {
  process.exitCode = main();
}
