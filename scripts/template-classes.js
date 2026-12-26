#!/usr/bin/env node
/**
 * Every class a template names is one its own stylesheets define. A component's styles don't reach
 * into another's, so a class whose rule was deleted, or whose shared sheet was never imported, does
 * nothing and nobody is told: the end-of-season Clear lost its whole layout when `.rail` and `.side`
 * went from the seats screen's stylesheet and its template still named them (2026-12-25).
 *
 * What counts as defined: the stylesheet beside the template, every sheet it imports (`@import
 * "c/tokens"`, and what those import), and a static resource stylesheet the component's script
 * imports (`@salesforce/resourceUrl/Table`). `slds-*` is Salesforce's own, so it always counts.
 * A class that only a script or a test finds has no style: it is listed in template-classes.json
 * with the reason, and an entry that is no longer needed fails too.
 *
 * Not read: `class={name}`, whose words are worked out in the component's script.
 *
 * Usage: node scripts/template-classes.js   (exit 1, listing each one; part of `npm run lint`)
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const LWC = "force-app/main/default/lwc";
const RESOURCES = "force-app/main/default/staticresources";
const LISTED = "scripts/template-classes.json";

const read = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
/** A comment made blank, its lines kept. */
const blank = (comment) => comment.replace(/[^\n]/g, " ");

/** The classes a stylesheet's rules name, and the shared sheets it imports. */
function readCss(source) {
  const bare = source.replace(/\/\*[\s\S]*?\*\//g, blank);
  const imports = [...bare.matchAll(/@import\s+["']c\/(\w+)["']/g)];
  // What is in quotes is an address or a word to show, never a class.
  const rules = bare.replace(/"[^"]*"|'[^']*'/g, "");
  return {
    classes: [...rules.matchAll(/\.(-?[a-z_][\w-]*)/gi)].map(
      ([, name]) => name
    ),
    imports: imports.map(([, name]) => name)
  };
}

/** Each class written in a template as { line, name }. */
function readTemplate(source) {
  const bare = source.replace(/<!--[\s\S]*?-->/g, blank);
  return [...bare.matchAll(/\sclass="([^"]*)"/g)].flatMap((found) => {
    const line = bare.slice(0, found.index + 1).split("\n").length;
    const names = found[1].split(/\s+/).filter(Boolean);
    return names.map((name) => ({ line, name }));
  });
}

/** Every class a sheet of a component gives, its imports' too. */
function definedIn(lwc, component, sheet = component, seen = new Set()) {
  const file = path.join(lwc, component, `${sheet}.css`);
  if (seen.has(file)) return [];
  seen.add(file);
  const { classes, imports } = readCss(read(file));
  return [
    ...classes,
    ...imports.flatMap((name) => definedIn(lwc, name, name, seen))
  ];
}

/** Every class of the static stylesheets a component's script loads onto the page. */
function loadedBy(root, component) {
  const script = read(path.join(root, LWC, component, `${component}.js`));
  return [
    ...script.matchAll(/["']@salesforce\/resourceUrl\/(\w+)["']/g)
  ].flatMap(
    ([, name]) =>
      readCss(read(path.join(root, RESOURCES, `${name}.css`))).classes
  );
}

/** { missing: [{ file, line, name }], stale: [entry], unexplained: [entry] } */
function check(
  root = ROOT,
  listed = JSON.parse(read(path.join(ROOT, LISTED)))
) {
  const lwc = path.join(root, LWC);
  const used = new Set();
  const missing = [];
  for (const component of fs.readdirSync(lwc).sort()) {
    const folder = path.join(lwc, component);
    const templates = fs.statSync(folder).isDirectory()
      ? fs.readdirSync(folder).filter((name) => name.endsWith(".html"))
      : [];
    for (const template of templates.sort()) {
      const defined = new Set([
        ...definedIn(lwc, component, path.basename(template, ".html")),
        ...loadedBy(root, component)
      ]);
      const file = `${LWC}/${component}/${template}`;
      for (const { line, name } of readTemplate(read(path.join(root, file)))) {
        const entry = `${component} .${name}`;
        if (!defined.has(name) && !name.startsWith("slds-")) {
          if (entry in listed) used.add(entry);
          else missing.push({ file, line, name });
        }
      }
    }
  }
  const entries = Object.keys(listed);
  return {
    missing,
    stale: entries.filter((entry) => !used.has(entry)),
    unexplained: entries.filter((entry) => !String(listed[entry]).trim())
  };
}

function main() {
  const { missing, stale, unexplained } = check();
  for (const { file, line, name } of missing) {
    console.error(
      `${file}:${line}  .${name} is in no stylesheet this template loads. Style it, import the sheet that does, or take it out; one only a script or test finds goes in ${LISTED} with the reason.`
    );
  }
  for (const entry of stale) {
    console.error(`${LISTED}: "${entry}" is no longer needed. Take it out.`);
  }
  for (const entry of unexplained) {
    console.error(`${LISTED}: "${entry}" has no reason.`);
  }
  if (missing.length + stale.length + unexplained.length) return 1;
  console.log(
    "Template class check passed: every class a template names is styled, or listed with the reason."
  );
  return 0;
}

module.exports = { check, readCss, readTemplate };

if (require.main === module) {
  process.exitCode = main();
}
