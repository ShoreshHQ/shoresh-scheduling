/**
 * What the product uses (docs/adr/0035-the-shape-of-the-codebase.md, the map): the Salesforce screens,
 * the connector and the Rust engine never take in a test, a script, the rulebook or a
 * build tool, and only the Worker's storage folder touches a camp's database. The browser bundles
 * of the online app are held to the same by cloudflare/app/build.ts (TESTS_AND_TOOLS), and the
 * Worker's own imports by cloudflare/test/uploaded.test.ts. Not checked: an import whose path is
 * built at run time (a template string, path.join).
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "../..");
const NOT_PRODUCT =
  /(^|\/)(__tests__|test|tests|jest|scripts|rulebook|bench|local|build)(\/|$)/;

function filesIn(folder, ending) {
  const at = path.join(ROOT, folder);
  return fs
    .readdirSync(at, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(ending))
    .map((file) => path.join(folder, file))
    .filter((file) => !NOT_PRODUCT.test(path.relative(folder, file)));
}

const specifiers = (code) =>
  [
    ...code.matchAll(
      /^\s*(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']|\brequire\s*\(\s*["']([^"']+)["']/gm
    )
  ].map(([, ...found]) => found.find((one) => one !== undefined) ?? "");

/** Why an LWC's import is not one a screen may make, or null. */
function lwcRefusal(spec) {
  return /^(lwc|c\/|lightning\/|@salesforce\/|\.\/)/.test(spec) &&
    !spec.includes("..")
    ? null
    : "a screen uses only lwc, c/, lightning/, @salesforce/ and its own folder";
}

/** Why the connector's import reaches what isn't product, or null. */
function connectRefusal(file, spec) {
  if (!spec.startsWith(".")) {
    return null;
  }
  const to = path.relative(ROOT, path.resolve(ROOT, path.dirname(file), spec));
  return NOT_PRODUCT.test(to) ? `the connector takes in ${to}` : null;
}

/** The engine's code with each `#[cfg(test)]` item taken out: a block to its closing brace, else to its `;`. */
function withoutTests(code) {
  let out = "";
  let at = 0;
  for (;;) {
    // At the start of a line, so a comment that names it isn't taken for it. Braces inside a
    // string or comment are counted too: none of the engine's test code has an unmatched one.
    const found = /^[ \t]*#\[cfg\(test\)\]/m.exec(code.slice(at));
    const mark = found === null ? -1 : at + found.index;
    if (mark === -1) {
      return out + code.slice(at);
    }
    out += code.slice(at, mark);
    const brace = code.indexOf("{", mark);
    const semi = code.indexOf(";", mark);
    if (semi !== -1 && (brace === -1 || semi < brace)) {
      at = semi + 1;
      continue;
    }
    let depth = 0;
    let i = brace;
    for (; i < code.length; i += 1) {
      if (code[i] === "{") depth += 1;
      if (code[i] === "}" && --depth === 0) break;
    }
    at = i + 1;
  }
}

/** The engine's reads of another file at build time, outside its tests. */
function rustReadsOutsideTests(file, code) {
  if (/(^|\/)(tests|differential)\.rs$|\/bin\//.test(file)) {
    return [];
  }
  return [
    ...withoutTests(code).matchAll(
      /include(?:_str|_bytes)?!\(\s*"([^"]+)"|#\[path\s*=\s*"([^"]+)"\]/g
    )
  ]
    .map(([, read, at]) => read ?? at)
    .filter((read) => NOT_PRODUCT.test(read));
}

/** Words that reach a camp's database in the Worker. */
const DATABASE =
  /\.sql\b|(?<![/\w])storage\b(?!\/)|\bSqlStorage\b|\bDurableObjectStorage\b|\btransactionSync\b/;

describe("the product takes in no test, script, rulebook or build tool", () => {
  it("each Salesforce screen uses only what Salesforce gives and its own files", () => {
    const wrong = filesIn("force-app/main/default/lwc", ".js").flatMap((file) =>
      specifiers(fs.readFileSync(path.join(ROOT, file), "utf8"))
        .filter((spec) => lwcRefusal(spec) !== null)
        .map((spec) => `${file}: ${spec}`)
    );
    expect(wrong).toEqual([]);
  });

  it("the connector reaches no test, script or rulebook", () => {
    const wrong = filesIn("connect", ".js").flatMap((file) =>
      specifiers(fs.readFileSync(path.join(ROOT, file), "utf8"))
        .map((spec) => connectRefusal(file, spec))
        .filter((why) => why !== null)
        .map((why) => `${file}: ${why}`)
    );
    expect(wrong).toEqual([]);
  });

  it("the engine reads no rulebook case or script outside its tests", () => {
    const wrong = filesIn("core/engine/src", ".rs").flatMap((file) =>
      rustReadsOutsideTests(
        file,
        fs.readFileSync(path.join(ROOT, file), "utf8")
      ).map((read) => `${file}: ${read}`)
    );
    expect(wrong).toEqual([]);
  });

  it("only cloudflare/src/storage touches a camp's database", () => {
    const wrong = filesIn("cloudflare/src", ".ts")
      .filter((file) => !file.startsWith("cloudflare/src/storage/"))
      .filter((file) =>
        DATABASE.test(fs.readFileSync(path.join(ROOT, file), "utf8"))
      );
    expect(wrong).toEqual([]);
  });

  it("each check refuses its mistake", () => {
    expect(lwcRefusal("../../../rulebook/js/steps.js")).not.toBeNull();
    expect(lwcRefusal("c/engine")).toBeNull();
    expect(
      connectRefusal("connect/client.js", "../scripts/org-session.js")
    ).not.toBeNull();
    expect(
      connectRefusal("connect/view/entry.js", "../../jest/stand-ins.js")
    ).not.toBeNull();
    expect(connectRefusal("connect/client.js", "./sfProcess.js")).toBeNull();
    expect(
      rustReadsOutsideTests(
        "core/engine/src/x.rs",
        'const A: &str = include_str!("../../../rulebook/cases/x.json");'
      )
    ).toHaveLength(1);
    expect(
      rustReadsOutsideTests(
        "core/engine/src/x.rs",
        '#[cfg(test)]\nmod t { const A: &str = include_str!("../../../rulebook/x.json"); }'
      )
    ).toHaveLength(0);
    expect(DATABASE.test("this.ctx.storage.sql.exec(q)")).toBe(true);
    expect(DATABASE.test("const sql = 1;")).toBe(false);
    expect(DATABASE.test("const { storage } = this.ctx;")).toBe(true);
    expect(DATABASE.test('this.ctx["storage"].get(k)')).toBe(true);
    expect(DATABASE.test('import { Camp } from "../storage/camp.ts";')).toBe(
      false
    );
    expect(DATABASE.test("localStorage.getItem(k)")).toBe(false);
    expect(lwcRefusal("./../../rulebook/x.js")).not.toBeNull();
    expect(
      rustReadsOutsideTests(
        "core/engine/src/x.rs",
        '//! Its tests are under #[cfg(test)].\nfn a() { include_str!("../../../rulebook/x.json"); }'
      )
    ).toHaveLength(1);
    expect(
      rustReadsOutsideTests(
        "core/engine/src/x.rs",
        '#[cfg(test)]\nuse a::b;\nfn product() { include!("../../../rulebook/x.rs"); }'
      )
    ).toHaveLength(1);
    expect(
      rustReadsOutsideTests(
        "core/engine/src/x.rs",
        '#[cfg(test)]\nmod t { fn a() { let b = 1; } }\n#[path = "../../scripts/x.rs"]\nmod x;'
      )
    ).toHaveLength(1);
    expect(
      specifiers(
        'import x from "a";\nimport {\n  y\n} from "b";\nconst z = require("c");\nconst w = await import("d");\n// says "from" here'
      )
    ).toEqual(["a", "b", "c", "d"]);
  });
});
