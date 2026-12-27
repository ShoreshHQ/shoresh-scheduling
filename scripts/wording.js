#!/usr/bin/env node
/**
 * One wording rule for every heading, button, tab and menu item (Greg, 2026-12-26: "one wording
 * rule, held in one file and checked by a machine"). The rule is scripts/wording-rule.js; this reads
 * the screens' templates and scripts, names each word that breaks it, and fails if there is one.
 * Nothing is let off by a list of old offenders: a true exception is named in
 * scripts/wording-exceptions.json with its reason, and one that matches nothing fails.
 *
 * Read in the templates (the same files scripts/style-drift.js reads):
 * - the text of a heading (h1 to h6, role="heading"), a button, a tab, a menu item
 *   (role="tab", role="menuitem") and a summary;
 * - the label of a lightning-button, lightning-button-menu, lightning-menu-item, lightning-tab and
 *   our own menu buttons (c-rail-pop, c-rail-sub, c-rail-picker, c-print-menu, c-publish-menu),
 *   the alternative-text of a lightning-button-icon, and the aria-label of a button, tab, menu item or
 *   heading: what a person who can't see it hears says what the button says.
 * Read in the scripts: a string written as a property whose name a template shows as a button, tab,
 * menu item or heading (`label: "Rainy Day…"`, `closeLabel = "Close"`), unless it sits in an object
 * that is a combobox option or a table column (it has a value or a fieldName beside it).
 *
 * Not found (the blind spots): words built while the app runs (`Assign ${t.p("Seats")}`: a camp's
 * own words, so the browser walks check what is on screen, cloudflare/app/test/chrome.ts); a string a
 * script builds from pieces or passes through a function; a script literal bound to a name no
 * template shows as a button, heading, tab or menu item; text a person's data brings. A text of
 * more than eight words, or ending in a full stop, a question mark or a colon, is a sentence and
 * is not read: sentences, messages, check lines and counts are not under the rule.
 *
 * Usage: node scripts/wording.js           (fails on any offender)
 *        node scripts/wording.js --labels  (every name found, as JSON: connect's test reads these)
 */
const fs = require("node:fs");
const path = require("node:path");
const parser = require("@babel/parser");
const { wordingProblems, wordingSuggestion } = require("./wording-rule.js");
const { filesInScope } = require("./style-drift.js");

const ROOT = path.resolve(__dirname, "..");
const EXCEPTIONS = "scripts/wording-exceptions.json";

const TEXT_TAGS = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "summary",
  "button"
]);
// Elements whose label (or alternative-text) is the visible name of a button, tab or menu item.
const LABEL_TAGS = new Set([
  "lightning-button",
  "lightning-button-menu",
  "lightning-menu-item",
  "lightning-tab",
  // Our own menu, submenu and picker buttons: the label is the word on the button.
  "c-rail-pop",
  "c-rail-sub",
  "c-rail-picker",
  "c-print-menu",
  "c-publish-menu"
]);
const ROLES = new Set(["tab", "menuitem", "heading", "button"]);
// A property or variable that holds a name for a person to read: label, closeLabel, heading, title.
const NAMING_KEY = /^(label|heading|title)$|[a-z](Label|Heading|Title)$/;
// A table that holds names for a person to read, written in capitals: ACTION_LABEL, TAB_LABELS.
// A property bound to an attribute is read too, unless its name is too plain to say it holds a button's
// word (a camp's name, a sentence): `name`, `text`, `said`, `words`.
const TOO_PLAIN = /^(name|text|said|words?|weeks|value|description|note)$/;
// Keys that hold a sentence or a tooltip, not the name of a button or heading, when made at run time.
const SAID_NOT_NAMED = /title|words|spoken|summary|said/i;
// A constant for one such name: GENERATE_LABEL, FINALIZE_LABEL.
const LABEL_CONSTANT = /^[A-Z][A-Z_]*_LABEL$|^NOT_IMPORTED$/;
const LABEL_TABLE = /^[A-Z][A-Z_]*LABELS?$/;
// Functions that answer a table of names for a person to read: every string in it is a name.
const NAME_FUNCTIONS = new Set(["screenLabels"]);
// Calls whose argument (counting from 0) is the name of a menu row: item(action, label).
const NAME_CALLS = { item: 1 };
const SPLITTING = /<\/?(?:template|lwc:[\w-]+)\b[^>]*>/g;

/**
 * A sentence is not under the rule, and nor is a note in brackets ("(removed)"): more than eight
 * words, or (for a heading, not a button, a tab or a menu item) one that ends in a full stop, a
 * question mark, an exclamation mark or a colon (an ellipsis, "Copy Day To…" and "Rainy Day...",
 * is not an ending). A button says what it does: "save the thing." is a button that breaks the rule,
 * not a sentence, so for one the ending alone excuses nothing.
 */
function isSentence(text, asButton = false) {
  const bare = text.replace(/(…|\.\.\.)$/, "");
  return (
    text.split(/\s+/).length > 8 ||
    (!asButton && /[.?:!]$/.test(bare)) ||
    /^\(.*\)$/.test(text)
  );
}

const ENTITIES = { amp: "&", nbsp: " ", hellip: "…", rarr: "→", larr: "←" };
function decode(text) {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all);
}

const TAG = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|\{[^}]*\}|[^>"'{])*)>/g;
const ATTRIBUTE = /([\w:.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(\{[^}]*\})))?/g;

function attributesOf(source) {
  const out = {};
  for (const m of source.matchAll(ATTRIBUTE)) {
    out[m[1]] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return out;
}

const lineAt = (text, index) => text.slice(0, index).split("\n").length;

/**
 * Every name a template gives a heading, button, tab or menu item: { line, kind, text } where kind
 * says how it is written ("text", "label", "aria-label", "alternative-text") and text is what is
 * static of it. `bound` collects the property names a template fills a name from.
 */
function namesInTemplate(
  html,
  bound = new Set(),
  attributeBound = new Set(),
  headingBound = new Set()
) {
  const out = [];
  const clean = html.replace(/<!--[\s\S]*?-->/g, (c) =>
    c.replace(/[^\n]/g, " ")
  );
  const tags = [...clean.matchAll(TAG)].map((m) => ({
    close: m[1] === "/",
    name: m[2].toLowerCase(),
    attrs: m[1] === "/" ? {} : attributesOf(m[3]),
    selfClosing: m[3].trimEnd().endsWith("/"),
    start: m.index,
    end: m.index + m[0].length
  }));
  const add = (index, kind, raw, heading = false) => {
    const asButton = !heading;
    for (const m of raw.matchAll(/\{([^}]*)\}/g)) {
      const last = /([A-Za-z_$][\w$]*)\s*$/.exec(m[1]);
      if (last !== null) {
        bound.add(last[1]);
        // Shown in a heading, so it is the heading's words and not a tooltip or a sentence.
        if (heading) headingBound.add(last[1]);
        // A label, alternative-text or aria-label attribute fills its name from this property.
        if (kind !== "text") attributeBound.add(last[1]);
      }
    }
    const text = decode(raw).replace(/\s+/g, " ").trim();
    if (text !== "" && !isSentence(text, asButton)) {
      out.push({ line: lineAt(clean, index), kind, text });
    }
  };
  tags.forEach((tag, at) => {
    if (tag.close) return;
    const { name, attrs } = tag;
    // Whatever tag it is on, a label, alternative-text or aria-label bound to a property is a name.
    const attributesNamed = ["label", "aria-label", "alternative-text"];
    // An icon button's tooltip says what the button is, as its alternative text does.
    if (name === "lightning-button-icon") attributesNamed.push("title");
    for (const attribute of attributesNamed) {
      for (const m of (attrs[attribute] ?? "").matchAll(/\{([^}]*)\}/g)) {
        const last = /([A-Za-z_$][\w$]*)\s*$/.exec(m[1]);
        if (last !== null) attributeBound.add(last[1]);
      }
    }
    const role = attrs["role"];
    const named =
      TEXT_TAGS.has(name) ||
      (role !== undefined && ROLES.has(role)) ||
      // The rail's title word, drawn beside the heading that screen readers read instead.
      (attrs["class"] ?? "").split(/\s+/).includes("scheduler-item_value") ||
      // A link made to act as a button: styled as one, or given a click of its own.
      (name === "a" &&
        (/button/.test(attrs["class"] ?? "") ||
          attrs["onclick"] !== undefined));
    if (named && !tag.selfClosing) {
      let depth = 1;
      let end = clean.length;
      for (const next of tags.slice(at + 1)) {
        if (next.name !== name) continue;
        depth += next.close ? -1 : next.selfClosing ? 0 : 1;
        if (depth === 0) {
          end = next.start;
          break;
        }
      }
      const inner = clean
        .slice(tag.end, end)
        .replace(SPLITTING, "\u0001")
        .replace(/<[^>]*>/g, " ");
      for (const piece of inner.split("\u0001")) {
        const first = piece.trim().split(/\s+/)[0] ?? "";
        const at = first === "" ? -1 : clean.indexOf(first, tag.end);
        add(
          at < 0 || at > end ? tag.end : at,
          "text",
          piece,
          /^h[1-6]$/.test(name) || role === "heading"
        );
      }
    }
    if (LABEL_TAGS.has(name) && attrs["label"] !== undefined) {
      add(tag.start, "label", attrs["label"]);
    }
    if (
      name === "lightning-button-icon" &&
      attrs["alternative-text"] !== undefined
    ) {
      add(tag.start, "alternative-text", attrs["alternative-text"]);
    }
    if (name === "lightning-button-icon" && attrs["title"] !== undefined) {
      add(tag.start, "title", attrs["title"]);
    }
    if (
      attrs["aria-label"] !== undefined &&
      (named || LABEL_TAGS.has(name) || name === "lightning-button-icon")
    ) {
      add(
        tag.start,
        "aria-label",
        attrs["aria-label"],
        /^h[1-6]$/.test(name) || role === "heading"
      );
    }
  });
  return out;
}

/** A string literal's value, or null when it is not one (a template's parts stand as {x}). */
function literal(node) {
  if (node === null || node === undefined) return null;
  // `Close ${name} details`.trim() and .replace(/\s+/g, " ") only tidy the spaces.
  if (
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    ["trim", "replace"].includes(node.callee.property?.name)
  ) {
    return literal(node.callee.object);
  }
  if (node.type === "StringLiteral") return node.value;
  if (node.type === "TemplateLiteral") {
    // What is made while the app runs stands as {x}: `Close ${name} details` is "Close {x} details",
    // and the words around it are judged.
    return node.quasis.map((part) => part.value.cooked).join("{x}");
  }
  return null;
}

/** Every string a script writes under a name in `keys`: { line, kind: the name, text }. */
function namesInScript(source, keys, options = [], headingKeys = new Set()) {
  const out = [];
  let ast;
  try {
    ast = parser.parse(source, {
      sourceType: "module",
      plugins: [
        "decorators-legacy",
        "classProperties",
        "classPrivateProperties"
      ]
    });
  } catch {
    return out;
  }
  const take = (node, key, value, into = out) => {
    // A ternary says one of two words: read both.
    if (
      value !== null &&
      value !== undefined &&
      value.type === "ConditionalExpression"
    ) {
      take(node, key, value.consequent, into);
      take(node, key, value.alternate, into);
      return;
    }
    const text = literal(value);
    if (text === null) return;
    // Words made while the app runs are read only where a key says it names a button or a heading: a
    // title is a tooltip and a *Words, summary or spoken line is a sentence about what is there,
    // unless a template shows that very key in a heading (newSeasonTitle, a guide step's title).
    if (
      text.includes("{x}") &&
      SAID_NOT_NAMED.test(key) &&
      // (a bare `title` is too plain: a hundred tooltips are called that)
      !(key !== "title" && headingKeys.has(key))
    ) {
      return;
    }
    const clean = text.replace(/\s+/g, " ").trim();
    // A selector the code looks a screen up by ('[data-id="x"]') is not words.
    if (/^\[[\w-]+=.*\]$/.test(clean)) return;
    // A heading, a title or a spoken line may be a line of words; a label, a button's word, may not.
    const asButton = !(SAID_NOT_NAMED.test(key) || /heading/i.test(key));
    if (clean !== "" && !isSentence(clean, asButton)) {
      into.push({ line: node.loc.start.line, kind: key, text: clean });
    }
  };
  let inTable = false;
  const visit = (node) => {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node.type !== "string") return;
    if (
      node.type === "FunctionDeclaration" &&
      NAME_FUNCTIONS.has(node.id?.name) &&
      !inTable
    ) {
      // A function that answers a table of names: every string in it is a name.
      inTable = true;
      for (const statement of node.body.body) {
        if (
          statement.type === "ReturnStatement" &&
          statement.argument?.type === "ObjectExpression"
        ) {
          for (const p of statement.argument.properties)
            take(p, node.id.name, p.value);
        }
      }
      inTable = false;
    }
    if (
      node.type === "CallExpression" &&
      NAME_CALLS[node.callee?.name] !== undefined
    ) {
      // A menu's row made by a helper: item("FillOpen", "Fill The Open Cells").
      take(
        node,
        node.callee.name,
        node.arguments[NAME_CALLS[node.callee.name]]
      );
    }
    if (node.type === "ObjectExpression") {
      const names = node.properties.map((p) => p.key?.name ?? p.key?.value);
      // A combobox option or a table column is a value or a field, not a button.
      // A menu row has a value too, and a dataId for the walks: that one is a button.
      const isOption =
        (names.includes("value") && !names.includes("dataId")) ||
        names.includes("fieldName");
      node.properties.forEach((p) => {
        const key = p.key?.name ?? p.key?.value;
        if (p.type === "ObjectProperty" && keys.has(key)) {
          // An answer to a question (a value beside it) is not a screen's button name: kept apart.
          take(p, key, p.value, isOption && key === "label" ? options : out);
        }
      });
    } else if (node.type === "ClassProperty" && keys.has(node.key?.name)) {
      take(node, node.key.name, node.value);
    } else if (
      node.type === "ClassMethod" &&
      node.kind === "get" &&
      keys.has(node.key?.name)
    ) {
      for (const statement of node.body.body) {
        if (statement.type === "ReturnStatement")
          take(statement, node.key.name, statement.argument);
      }
    } else if (
      node.type === "AssignmentExpression" &&
      node.left.type === "MemberExpression" &&
      keys.has(node.left.property?.name)
    ) {
      take(node, node.left.property.name, node.right);
    } else if (node.type === "VariableDeclarator" && keys.has(node.id?.name)) {
      take(node, node.id.name, node.init);
    } else if (
      node.type === "VariableDeclarator" &&
      LABEL_CONSTANT.test(node.id?.name ?? "") &&
      node.init?.type !== "ObjectExpression"
    ) {
      // One word for a button, written once: FINALIZE_LABEL = "Finalize".
      take(node, node.id.name, node.init);
    } else if (
      node.type === "VariableDeclarator" &&
      LABEL_TABLE.test(node.id?.name ?? "") &&
      node.init?.type === "ObjectExpression"
    ) {
      // A table of labels (ACTION_LABEL): every string in it is a name.
      for (const p of node.init.properties) take(p, node.id.name, p.value);
    }
    for (const child of Object.values(node)) {
      if (child !== null && typeof child === "object") visit(child);
    }
  };
  visit(ast.program);
  return out;
}

/** Every name the screens give, with its file: { file, line, kind, text, problems }. */
function scanAll(root = ROOT) {
  const { templates, scripts } = filesInScope(root);
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  const bound = new Set();
  const attributeBound = new Set();
  const headingBound = new Set();
  const found = [];
  const options = [];
  for (const file of templates) {
    for (const name of namesInTemplate(
      read(file),
      bound,
      attributeBound,
      headingBound
    ))
      found.push({ file, ...name });
  }
  // Only a name that says what it is for: a bare `name` or `text` is far too often a camp's word.
  const keys = new Set(
    [...bound].filter(
      (key) =>
        NAMING_KEY.test(key) ||
        (attributeBound.has(key) && !TOO_PLAIN.test(key))
    )
  );
  // A word a template shows in a heading is that heading's name, whatever the key is called: read in the
  // scripts beside that template (a bare `reason` or `count` elsewhere is not a heading's).
  const headingKeysIn = new Map();
  for (const file of templates) {
    const mine = new Set();
    namesInTemplate(read(file), new Set(), new Set(), mine);
    const folder = path.dirname(file);
    headingKeysIn.set(
      folder,
      new Set([...(headingKeysIn.get(folder) ?? []), ...mine])
    );
  }
  for (const file of scripts) {
    const own = [...(headingKeysIn.get(path.dirname(file)) ?? [])].filter(
      (key) => !TOO_PLAIN.test(key)
    );
    const here = new Set([...keys, ...own]);
    for (const name of namesInScript(read(file), here, options, headingBound))
      found.push({ file, ...name });
  }
  for (const one of found) one.problems = wordingProblems(one.text);
  return { found, options, scanned: [...templates, ...scripts] };
}

module.exports = {
  namesInTemplate,
  namesInScript,
  scanAll,
  judge,
  readExceptions,
  isSentence,
  main
};

/** The exceptions: [{ file, text, why }], each a text that stays as it is, and why. */
function readExceptions(root = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(root, EXCEPTIONS), "utf8"));
}

/**
 * What fails: each name that breaks the rule and is not an exception, and each exception that
 * covers nothing (or has no reason), so the list only shrinks.
 */
function judge(found, exceptions) {
  const used = new Set();
  const problems = [];
  for (const one of found) {
    if (one.problems.length === 0) continue;
    const at = exceptions.findIndex(
      (e) => e.file === one.file && e.text === one.text
    );
    if (at >= 0) {
      used.add(at);
      continue;
    }
    problems.push(
      `${one.file}:${one.line} ${one.kind} ${JSON.stringify(one.text)}: ${one.problems.join(" ")} (write ${JSON.stringify(wordingSuggestion(one.text))})`
    );
  }
  exceptions.forEach((e, i) => {
    if (typeof e.why !== "string" || e.why.trim() === "") {
      problems.push(
        `${EXCEPTIONS}: ${JSON.stringify(e.text)} in ${e.file} has no reason.`
      );
    } else if (!used.has(i)) {
      problems.push(
        `${EXCEPTIONS}: ${JSON.stringify(e.text)} in ${e.file} covers nothing now. Take it off.`
      );
    }
  });
  return problems;
}

function main(argv = process.argv.slice(2)) {
  const { found, scanned } = scanAll();
  if (argv.includes("--labels")) {
    console.log(
      JSON.stringify(
        found.map(({ problems, ...one }) => one),
        null,
        2
      )
    );
    return 0;
  }
  const problems = judge(found, readExceptions());
  if (problems.length) {
    console.error(
      `Wording check failed (${problems.length}). Headings, buttons, tabs and menu items capitalize each word but the small ones (scripts/wording-rule.js):`
    );
    for (const p of problems) console.error(`  ${p}`);
    return 1;
  }
  console.log(
    `Wording check passed: ${found.length} names in ${scanned.length} files follow the rule.`
  );
  return 0;
}

if (require.main === module) process.exitCode = main();
