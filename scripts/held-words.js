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
 * A sentence in a constant, wherever it is declared (a describe, a test helper file, an Apex
 * field), returned by a function or getter, or compared inside a helper, is held by every test that
 * uses it, directly or through another. A stand-in that only puts words inside pretend data doesn't
 * count every test that runs it, until its answer is compared in an assertion. Words imported from
 * the product's own code are not a test's words, and pass.
 *
 * scripts/held-words-list.json lists the sentences that more tests held when the check came in,
 * with how many. It only shrinks: a new sentence or one more test fails, and so does a number
 * that is no longer true (--shrink lowers it) or a list grown past origin/main's. Where
 * origin/main can't be read, the check fails.
 * To rebuild it (only while main has no list): rm scripts/held-words-list.json && node scripts/held-words.js --shrink
 *
 * A part of a sentence counts with the whole when it is itself four words or more, and a last full
 * stop makes no difference.
 *
 * Not found: a part of a sentence shorter than four words ("nothing was changed"), a regular
 * expression with a pattern in it, a sentence built from parts held apart, words a function hands on
 * other than by returning them (a callback, an argument, data compared only after it is kept in a
 * variable), and Rust's tests.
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
        const short = /^assert(\.ok)?$/.test(name) ? 1 : 2;
        const message = name === "assert.fail" ? 0 : short;
        return at >= message ? "message" : "assert";
      }
      if (/^expect(\(\))?(\.|$)/.test(name)) return "assert";
    }
    child = call;
  }
  return "other";
}

/**
 * Who uses a declared name: the tests that do, and the other declarations that do. Exported names
 * are kept by file, so a test that imports one counts like a test in the file that declares it.
 */
function graph() {
  const modules = new Map();
  // `compared`: the tests and helpers that put what this gives into an assertion.
  const uses = () => ({ tests: new Set(), users: new Set() });
  const declared = () => ({ ...uses(), compared: uses() });
  const at = (file, name) => {
    if (!modules.has(file)) modules.set(file, new Map());
    const names = modules.get(file);
    if (!names.has(name)) names.set(name, declared());
    return names.get(name);
  };
  return { modules, declared, at, stars: [] };
}

/** Once every file is read: what a whole module or `export *` passes on. */
function join({ modules, at, stars }) {
  for (let more = true; more;) {
    more = false;
    for (const [to, from] of stars) {
      for (const [name, outer] of modules.get(to) ?? []) {
        if (name === "*") continue;
        const inner = at(from, name);
        more ||= !inner.users.has(outer);
        inner.users.add(outer);
      }
    }
  }
  for (const names of modules.values()) {
    const all = names.get("*");
    const whole = names.get("module");
    if (whole && names.has("default")) whole.users.add(names.get("default"));
    for (const [name, one] of names) {
      if (all && name !== "*") one.users.add(all);
    }
  }
}

function testsUsing(binding, seen = new Set(), tests = new Set()) {
  if (seen.has(binding)) return tests;
  seen.add(binding);
  for (const t of binding.tests) tests.add(t);
  for (const user of binding.users) testsUsing(user, seen, tests);
  return tests;
}

/** Who compares what a declaration gives, there or through what passes it on. */
function testsComparing(binding, seen = new Set(), tests = new Set()) {
  if (seen.has(binding)) return tests;
  seen.add(binding);
  for (const t of testsUsing(binding.compared)) tests.add(t);
  for (const user of binding.users) testsComparing(user, seen, tests);
  return tests;
}

const isFunction = (n) => /Function|Method/.test(n.type) && Boolean(n.params);
const isScope = (n) =>
  isFunction(n) ||
  /^(Program|BlockStatement|For\w*Statement|CatchClause|SwitchStatement|StaticBlock)$/.test(
    n.type
  );

/** The names a declaration's pattern binds. */
function idsIn(n) {
  if (!n) return [];
  if (n.type === "Identifier") return [n];
  if (n.type === "ObjectPattern") {
    return n.properties.flatMap((p) => idsIn(p.value ?? p.argument));
  }
  if (n.type === "ArrayPattern") return n.elements.flatMap(idsIn);
  return idsIn(n.left ?? n.argument ?? n.parameter);
}

const nameOf = (n) => n?.name ?? n?.value;

/** The path a require() or import() asks for, or null. */
function required(n) {
  const call = n?.type === "AwaitExpression" ? n.argument : n;
  if (call?.type === "ImportExpression") return call.source.value ?? null;
  const callee = call?.callee;
  const loads =
    call?.type === "CallExpression" &&
    (callee.type === "Import" || callee.name === "require");
  return loads ? (call.arguments[0]?.value ?? null) : null;
}

/** The test file an import names, or null (the product's own code is not a test's). */
function moduleAt(from, spec, has) {
  const alias = /^test-support\/(.*)$/.exec(spec);
  if (!alias && !spec.startsWith(".")) return null;
  const to = alias
    ? `jest/${alias[1]}`
    : path.posix.join(path.posix.dirname(from), spec);
  const typed = to.replace(/\.js$/, ".ts");
  const tried = [to, typed, `${to}.js`, `${to}.ts`, `${to}.mjs`];
  return [...tried, `${to}/index.js`].find(has) ?? null;
}

/** "exports.x" or "module.exports": the name being exported, or null. */
function commonExport(n) {
  if (n.type !== "MemberExpression") return null;
  if (n.object.name === "module" && nameOf(n.property) === "exports") {
    return "module";
  }
  const object =
    n.object.name === "exports" ||
    (n.object.type === "MemberExpression" &&
      commonExport(n.object) === "module");
  return object ? nameOf(n.property) : null;
}

/** A value that is handed on as it is by what is around it. */
const HANDS_ON =
  /^(TemplateLiteral|ConditionalExpression|LogicalExpression|AwaitExpression|ParenthesizedExpression|TS(As|Satisfies|NonNull)Expression)$/;

/**
 * Is the last node of the path what its function returns? Itself, a part of it, or what calling
 * it or a method on it gives (`() => one()`, `() => TABLE.key`, `() => "…".trim()`).
 */
function returned(path_) {
  for (let i = path_.length - 1; i > 0; i--) {
    const child = path_[i];
    const parent = path_[i - 1];
    if (parent.type === "ReturnStatement") return true;
    if (parent.type === "ArrowFunctionExpression") return parent.body === child;
    const passes =
      (HANDS_ON.test(parent.type) && parent.test !== child) ||
      isJoin(parent) ||
      parent.callee === child ||
      parent.object === child;
    if (!passes) return false;
  }
  return false;
}

/** Is what the last node gives put into an assertion itself, not handed to something else first? */
function compares(path_) {
  for (let i = path_.length - 1; i > 0; i--) {
    const child = path_[i];
    const parent = path_[i - 1];
    if (parent.type === "CallExpression" && parent.callee !== child) {
      return /^(assert(\.\w+)*$|expect(\(\))?(\.|$))/.test(
        calleeName(parent.callee)
      );
    }
    const passes =
      HANDS_ON.test(parent.type) ||
      parent.callee === child ||
      parent.object === child ||
      /^(BinaryExpression|ObjectExpression|ObjectProperty|ArrayExpression|SpreadElement)$/.test(
        parent.type
      );
    if (!passes) return false;
  }
  return false;
}

/** A key written out in the code, or null. */
const keyWritten = (key, computed) =>
  key.type === "StringLiteral" || (!computed && key.type === "Identifier")
    ? nameOf(key)
    : null;

/** An identifier that reads a name, not one that only spells it (a property, a declaration). */
function isUse(n, parent) {
  if (/Member(Expression)?$/.test(parent.type)) {
    return n !== parent.property || parent.computed;
  }
  if (parent.key === n) return parent.computed === true;
  if (/^(Import|Export)\w*Specifier$/.test(parent.type)) return false;
  return !(parent.type === "AssignmentExpression" && parent.left === n);
}

/** The sentences a script holds: { file, line, text, role, test or owners }. */
function scriptSentences(source, file, g, has) {
  const ast = parse(source, file);
  const scopes = new Map(); // a scope's node -> name -> the declaration
  const declarations = new Set();
  const from = (spec) => moduleAt(file, spec, has);
  const declare = (scope, id, binding) => {
    if (!scopes.has(scope)) scopes.set(scope, new Map());
    scopes.get(scope).set(id.name, binding);
    declarations.add(id);
  };
  const resolve = (name, above) => {
    for (let i = above.length - 1; i >= 0; i--) {
      const binding = scopes.get(above[i])?.get(name);
      if (binding) return binding;
    }
    return null;
  };

  // First what is declared where, since a name can be used above its declaration.
  walk(ast.program, (n, above) => {
    const scope = above.findLast(isScope) ?? n;
    if (n.type === "VariableDeclarator") {
      const spec = required(n.init);
      const target = spec === null ? null : from(spec);
      const kind = above.at(-1).kind;
      const where =
        kind === "var"
          ? above.findLast((a) => isFunction(a) || a.type === "Program")
          : scope;
      if (target && n.id.type === "Identifier") {
        declare(where, n.id, { ...g.declared(), namespace: target });
      } else if (target && n.id.type === "ObjectPattern") {
        for (const p of n.id.properties) {
          for (const id of idsIn(p.value)) {
            declare(where, id, g.at(target, nameOf(p.key)));
          }
        }
      } else if (
        n.id.type === "Identifier" &&
        n.init?.type === "ObjectExpression"
      ) {
        // A table: each entry is used by whoever takes it, or takes the whole.
        const table = { ...g.declared(), entries: new Map() };
        for (const p of n.init.properties) {
          const key = p.key && keyWritten(p.key, p.computed);
          if (key === null || key === undefined) continue;
          const entry = g.declared();
          entry.users.add(table);
          table.entries.set(key, entry);
        }
        declare(where, n.id, table);
      } else {
        for (const id of idsIn(n.id)) declare(where, id, g.declared());
      }
    } else if (n.type === "ImportDeclaration") {
      const target = from(n.source.value);
      for (const s of n.specifiers) {
        if (!target) declare(scope, s.local, g.declared());
        else if (s.type === "ImportNamespaceSpecifier") {
          declare(scope, s.local, { ...g.declared(), namespace: target });
        } else {
          const name = s.imported ? nameOf(s.imported) : "default";
          declare(scope, s.local, g.at(target, name));
        }
      }
    } else if (n.type === "CatchClause") {
      for (const id of idsIn(n.param)) declare(n, id, g.declared());
    }
    if (isFunction(n)) {
      for (const id of n.params.flatMap(idsIn)) declare(n, id, g.declared());
    }
    if (n.id && /^(Function|Class)/.test(n.type)) {
      const own = /Expression$/.test(n.type);
      declare(own ? n : scope, n.id, g.declared());
    }
  });

  /**
   * The declarations a position is part of, each with whether every user of it, however far, uses
   * what is there (`deep`): so for a constant's value, what a function returns and what a helper
   * compares. Else it is a stand-in's own words: see `testsHolding`.
   */
  const ownersAt = (node, above) => {
    const path_ = [...above, node];
    const compared = roleOf(node, above) === "assert";
    const owners = [];
    path_.forEach((a, i) => {
      const outer = path_.slice(0, i);
      // Every function from the declaration down hands it on by returning it.
      const functions = path_.flatMap((f, k) =>
        k >= i && isFunction(f) ? [k] : []
      );
      const given = functions.every((k, at) => {
        const inner = functions[at + 1];
        return returned(inner ? path_.slice(0, inner + 1) : path_);
      });
      const deep = compared || given;
      const add = (binding) => {
        if (binding) owners.push({ binding, deep });
      };
      if (a.type === "VariableDeclarator") {
        const table = a.id.name && resolve(a.id.name, path_);
        const property = path_[i + 2];
        const key =
          property?.key && keyWritten(property.key, property.computed);
        const entry = table?.entries?.get(key);
        if (entry) add(entry);
        else for (const id of idsIn(a.id)) add(resolve(id.name, path_));
      } else if (a.id && /^(Function|Class)Declaration$/.test(a.type)) {
        add(resolve(a.id.name, outer));
      } else if (a.type === "ExportDefaultDeclaration") {
        add(g.at(file, "default"));
      } else if (a.type === "AssignmentExpression") {
        const name = commonExport(a.left);
        const property = path_[i + 2];
        if (
          name === "module" &&
          /^Object(Property|Method)$/.test(property?.type)
        ) {
          add(g.at(file, nameOf(property.key)));
        } else if (name) add(g.at(file, name));
        else add(resolve(a.left.name, path_));
      }
    });
    return owners;
  };

  /** What this file exports, and under what name. */
  const exported = (n, above) => {
    const give = (local, name) =>
      resolve(local, [...above, n])?.users.add(g.at(file, name));
    if (n.type === "ExportNamedDeclaration") {
      const d = n.declaration;
      const ids = d?.declarations?.flatMap((v) => idsIn(v.id)) ?? [d?.id];
      for (const id of ids.filter(Boolean)) give(id.name, id.name);
      const target = n.source && from(n.source.value);
      for (const s of n.specifiers) {
        const name = nameOf(s.exported);
        if (!n.source) give(s.local.name, name);
        else if (target && s.local) {
          g.at(target, nameOf(s.local)).users.add(g.at(file, name));
        }
      }
    } else if (n.type === "ExportAllDeclaration") {
      const target = from(n.source.value);
      if (target) g.stars.push([file, target]);
    } else if (n.type === "ExportDefaultDeclaration") {
      const name = n.declaration.name ?? n.declaration.id?.name;
      if (name) give(name, "default");
    } else if (n.type === "AssignmentExpression") {
      const name = commonExport(n.left);
      if (!name) return;
      if (n.right.type === "Identifier") give(n.right.name, name);
      if (name === "module" && n.right.type === "ObjectExpression") {
        for (const p of n.right.properties) {
          if (p.value?.type === "Identifier") give(p.value.name, nameOf(p.key));
        }
      }
    }
  };

  const found = [];
  const calls = new Map(); // a call -> the test it is, or null (asked once for each)
  const testOf = (a) => {
    if (a.type !== "CallExpression") return null;
    if (!calls.has(a)) {
      const is = a.arguments.length > 1 && TEST_CALL.test(calleeName(a.callee));
      calls.set(a, is ? `${file}:${a.loc.start.line}` : null);
    }
    return calls.get(a);
  };
  walk(ast.program, (n, above) => {
    exported(n, above);
    let test = null;
    for (let i = 0; !test && i < above.length; i++) test = testOf(above[i]);
    if (
      n.type === "Identifier" &&
      above.length &&
      !declarations.has(n) &&
      isUse(n, above.at(-1))
    ) {
      let binding = resolve(n.name, above);
      if (binding?.namespace) {
        const parent = above.at(-1);
        const member = parent.object === n ? nameOf(parent.property) : null;
        binding = g.at(binding.namespace, member ?? "*");
      }
      const parent = above.at(-1);
      if (binding?.entries && parent.object === n) {
        const key = keyWritten(parent.property, parent.computed);
        binding = binding.entries.get(key) ?? binding;
      }
      if (binding) {
        const asserted =
          roleOf(n, above) === "assert" && compares([...above, n]);
        if (test) {
          binding.tests.add(test);
          if (asserted) binding.compared.tests.add(test);
        } else {
          for (const { binding: user, deep } of ownersAt(n, above)) {
            if (user === binding) continue;
            if (deep) binding.users.add(user);
            if (asserted) binding.compared.users.add(user);
          }
        }
      }
    }
    const regex = n.type === "RegExpLiteral" ? regexText(n.pattern) : null;
    if (!(isString(n) || isJoin(n) || regex !== null)) return;
    if (isJoin(above.at(-1))) return;
    const text = norm(regex ?? textOf(n));
    if (!isSentence(text)) return;
    const role = roleOf(n, above);
    if (role === "name" || role === "message") return;
    const owners = test ? [] : ownersAt(n, above);
    found.push({ file, line: n.loc.start.line, text, role, test, owners });
  });
  return found;
}

const apexClass = (file) => path.posix.basename(file, ".cls").toLowerCase();

/** An Apex test class's sentences and who uses its members, read a token at a time. */
function apexSentences(source, file, g, classes) {
  const tokens =
    /\/\/.*|\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\.)*'|@?\w+(?:\s*\.\s*\w+)*|\S/g;
  const own = apexClass(file);
  const found = [];
  const open = []; // calls: { name, argument }
  let depth = 0; // braces: 1 is the class's own members
  let member = null; // { name, test, field }
  let previous = "";
  let isTestMethod = false;
  let joined = false;
  let isReturn = false; // in a `return` statement, short of any `new` (data)
  for (const match of source.matchAll(tokens)) {
    const token = match[0];
    if (token.startsWith("//") || token.startsWith("/*")) continue;
    const line = () => source.slice(0, match.index).split("\n").length;
    if (/^@istest$/i.test(token) || /^testmethod$/i.test(token)) {
      isTestMethod = true;
    }
    const names = !member && depth === 1 && !open.length;
    if (/^return$/i.test(token)) isReturn = true;
    else if (token === ";" || /^new$/i.test(token)) isReturn = false;
    if (names && /^[(=;{]$/.test(token) && !previous.startsWith("@")) {
      // `property` has accessors: it ends at its closing brace, as a method does.
      const property = token === "{";
      member = { name: previous.toLowerCase(), field: token !== "(", property };
      if (token === "(" && isTestMethod) member.test = `${file}:${line()}`;
    }
    if (token === "(") open.push({ name: previous, argument: 0 });
    else if (token === ")") open.pop();
    else if (token === "," && open.length) open.at(-1).argument++;
    else if (token === "{") depth++;
    else if (token === "}") depth--;
    const ended =
      depth === 1 &&
      !open.length &&
      (token === ";" ||
        (token === "}" && member && (!member.field || member.property)));
    if (ended || (token === "{" && depth === 1)) {
      member = null;
      isTestMethod = false;
    }
    if (member && /^[A-Za-z_]/.test(token)) {
      const parts = token.toLowerCase().split(/\s*\.\s*/);
      const outer = parts.length > 1 && classes.has(parts[0]);
      const inner = outer || parts[0] === "this" ? parts[1] : parts[0];
      const used = g.at(`apex:${outer ? parts[0] : own}`, inner);
      const here = g.at(`apex:${own}`, member.name);
      const compared = /assert/i.test(open.at(-1)?.name ?? "");
      // `return NAME;` or `return name();`, not something read off a local of the same name.
      const given =
        isReturn && parts.length === (outer || parts[0] === "this" ? 2 : 1);
      if (member.test) {
        used.tests.add(member.test);
        if (compared) used.compared.tests.add(member.test);
      } else if (used !== here) {
        if (member.field || compared || given) used.users.add(here);
        if (compared) used.compared.users.add(here);
      }
    }
    if (token.startsWith("'")) {
      const text = token.slice(1, -1).replace(/\\(.)/g, "$1");
      if (joined && previous === "+" && found.length) {
        found.at(-1).text += text;
      } else {
        const call = open.findLast((c) => /assert/i.test(c.name));
        let role = call ? "assert" : "other";
        const name = call?.name.replace(/\s/g, "") ?? "";
        const message = /(isTrue|isFalse|isNull|isNotNull|\.assert)$/i;
        const first = /\.fail$/i.test(name) ? 0 : message.test(name) ? 1 : 2;
        if (call && call.argument >= first) {
          role = "message";
        }
        // As in a script: a field's value and a helper's comparison reach every user.
        const deep = member?.field || role === "assert" || isReturn;
        const owners =
          member && !member.test
            ? [{ binding: g.at(`apex:${own}`, member.name), deep }]
            : [];
        const test = member?.test;
        found.push({ file, line: line(), text, role, test, owners });
      }
      joined = true;
    } else if (token !== "+") joined = false;
    previous = token;
  }
  return found
    .map((f) => ({ ...f, text: norm(f.text) }))
    .filter((f) => f.role !== "message" && isSentence(f.text));
}

/** The tests a declaration's words count for: all its users, or only those comparing them. */
const testsHolding = ({ binding, deep }) =>
  deep ? testsUsing(binding) : testsComparing(binding);

/** Every sentence the tests and their helpers hold, each with the tests that hold it. */
function heldIn(files, read) {
  const g = graph();
  const tests = files.filter(isTest);
  const known = new Set(tests);
  const classes = new Set(
    tests.filter((f) => f.endsWith(".cls")).map(apexClass)
  );
  const found = tests.flatMap((file) =>
    file.endsWith(".cls")
      ? apexSentences(read(file), file, g, classes)
      : scriptSentences(read(file), file, g, (f) => known.has(f))
  );
  join(g);
  return found.map(({ file, line, text, role, test, owners }) => {
    const users = test
      ? [test]
      : [...new Set(owners.flatMap((o) => [...testsHolding(o)]))];
    const units = users.length ? users : [`${file}:${line}`];
    return { file, line, text, role, units };
  });
}

const heldInScript = (source, file) => heldIn([file], () => source);
const heldInApex = heldInScript;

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
  for (const item of heldIn(files, read)) {
    const key = keyOf(item.text);
    if (!all.has(key)) all.set(key, []);
    all.get(key).push(item);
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
        `${shown(text)}: ${LIST} only shrinks, and allows ${allowed} where main allows ${base[text] ?? 1}. ` +
          `Undo your edit to the list and fix the test: check the fact, or take the words from the code that owns them.`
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

/** A fault to say in one line, without a stack. */
class Unread extends Error {}

/** A list's text as sentence -> how many tests; `fix` says what to do when it is not that. */
function readList(text, fix) {
  try {
    const list = JSON.parse(text);
    const counts = Object.values(list);
    if (!Array.isArray(list) && counts.every(Number.isInteger)) return list;
  } catch {
    // Said below.
  }
  throw new Unread(fix);
}

/** The list where this branch left main; null only where main has none there. */
function baseList(root) {
  let text = null;
  try {
    const base = git(root, "merge-base", "HEAD", "origin/main").trim();
    if (git(root, "ls-tree", base, "--", LIST)) {
      text = git(root, "show", `${base}:${LIST}`);
    }
  } catch {
    throw new Unread(
      `Held words check failed: origin/main can't be read here, so the list can't be shown to have only shrunk. ` +
        `Run git fetch origin main (in CI, check out with fetch-depth: 0).`
    );
  }
  return text === null
    ? null
    : readList(
        text,
        `Held words check failed: main's ${LIST} can't be read; fix it on main.`
      );
}

function check(argv, root) {
  // A set: a file in a merge clash is listed once for each side.
  const files = [
    ...new Set(git(root, "ls-files", "-co", "--exclude-standard").split("\n"))
  ].filter((f) => f && fs.existsSync(path.join(root, f)));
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
  let list = fs.existsSync(file)
    ? readList(
        fs.readFileSync(file, "utf8"),
        `Held words check failed: ${LIST} can't be read (clash markers or broken JSON): keep either side, then run node scripts/held-words.js --shrink.`
      )
    : null;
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

function main(argv = process.argv.slice(2), root = ROOT) {
  try {
    return check(argv, root);
  } catch (error) {
    if (!(error instanceof Unread)) throw error;
    console.error(error.message);
    return 1;
  }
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
