/** What the page is made of, and that nobody's notice is lost on the way (app/licences.ts). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { LIVE_CORE } from "../../build/page.ts";
import { asText, partsOf } from "../licences.ts";

const REPO = path.resolve(import.meta.dirname, "../../..");
const RESOURCES = path.join(REPO, "force-app/main/default/staticresources");
const FILES: Readonly<Record<string, string>> = {
  Fonts: "Fonts",
  License: "License.txt",
  SheetJS: "SheetJS.js"
};
const IMITATION = path.join(
  REPO,
  "node_modules/@lwc/synthetic-shadow/dist/index.js"
);
const core = readFileSync(LIVE_CORE);
const parts = (more: { script?: string; core?: Uint8Array } = {}) =>
  partsOf({
    files: [IMITATION],
    script: readFileSync(IMITATION, "utf8"),
    core,
    resource: (name) => path.join(RESOURCES, FILES[name] ?? name),
    ...more
  });

describe("the licences the page gives", () => {
  it("have the notices inside others' files, and the licence each points to", () => {
    const text = asText(parts());
    assert.match(text, /The Polymer Project Authors\. All rights reserved/);
    assert.match(text, /Neither the name of Google Inc\. nor the names/);
  });

  it("have the libraries Rust's own brought into the core", () => {
    const names = parts().map(({ name }) => name);
    for (const library of [/^hashbrown /, /^dlmalloc /, /^serde_json /]) {
      assert.ok(names.some((name) => library.test(name)));
    }
    const dlmalloc = parts().find(({ name }) => name.startsWith("dlmalloc"));
    assert.match(dlmalloc?.terms ?? "", /Copyright \(c\) 2014 Alex Crichton/);
  });

  it("stop the build at a notice, or a library, they don't have", () => {
    assert.throws(
      () => parts({ script: "/*! Copyright (c) 2026 Somebody Else */" }),
      /lacks a notice: Copyright \(c\) 2026 Somebody Else/
    );
    assert.throws(
      () =>
        parts({
          core: Buffer.concat([
            core,
            Buffer.from("/cargo/registry/x/unheard-of-1.2.3/src/lib.rs")
          ])
        }),
      /unheard-of 1\.2\.3 is in the core/
    );
  });
});
